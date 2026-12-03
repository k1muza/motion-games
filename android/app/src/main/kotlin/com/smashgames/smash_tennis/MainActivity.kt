package com.smashgames.smash_tennis

import android.Manifest
import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.hardware.camera2.CaptureRequest
import android.net.wifi.WifiManager
import android.os.Build
import android.os.SystemClock
import android.util.Range
import android.util.Size
import androidx.camera.camera2.interop.Camera2Interop
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import android.view.View
import android.view.WindowManager
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarkerResult
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.common.StandardMessageCodec
import io.flutter.plugin.platform.PlatformView
import io.flutter.plugin.platform.PlatformViewFactory
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.io.File

class MainActivity : FlutterFragmentActivity() {
    private var castDiscovery: CastDiscovery? = null
    private val executor = Executors.newSingleThreadExecutor()
    private val tlsExecutor = Executors.newSingleThreadExecutor()
    private var sink: EventChannel.EventSink? = null
    private var previewView: PreviewView? = null
    private var provider: ProcessCameraProvider? = null
    private var task: PoseLandmarker? = null
    @Volatile private var generation = 0
    @Volatile private var running = false
    private var pendingPermission: MethodChannel.Result? = null
    private var pendingFront = true
    private var pendingGpu = true
    private data class CameraExperiment(val width: Int = 480, val preview: Boolean = true, val video: Boolean = false, val fixedFps: Boolean = true, val poses: Int = 1)
    private var pendingExperiment = CameraExperiment()
    private var wifiLock: WifiManager.WifiLock? = null
    private var motionSensors: MotionSensorBridge? = null

    // Wi-Fi power saving batches packets and causes latency spikes on the display link.
    private fun holdWifi(on: Boolean) {
        if (on) {
            if (wifiLock?.isHeld == true) return
            val wifi = applicationContext.getSystemService(WIFI_SERVICE) as? WifiManager ?: return
            @Suppress("DEPRECATION")
            val mode = if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF
            wifiLock = try { wifi.createWifiLock(mode, "motion-games:display").apply { setReferenceCounted(false); acquire() } } catch (_: Exception) { null }
        } else {
            try { wifiLock?.takeIf { it.isHeld }?.release() } catch (_: Exception) {}
            wifiLock = null
        }
    }

    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        castDiscovery = CastDiscovery(this, engine.dartExecutor.binaryMessenger)
        motionSensors = MotionSensorBridge(this, engine.dartExecutor.binaryMessenger)
        MethodChannel(engine.dartExecutor.binaryMessenger, "companion/lab_haptics").setMethodCallHandler { call, result ->
            val kind = call.argument<String>("kind")
            if (call.method != "cue" || kind !in listOf("ready", "captured", "release", "lock")) {
                result.notImplemented()
                return@setMethodCallHandler
            }
            val vibrator = getSystemService(android.os.Vibrator::class.java)
            val pattern = when (kind) {
                "ready" -> longArrayOf(0, 70)
                "release" -> longArrayOf(0, 140)
                "lock" -> longArrayOf(0, 35)
                else -> longArrayOf(0, 65, 100, 65)
            }
            val timestamp = SystemClock.elapsedRealtimeNanos().toString()
            try {
                val available = vibrator?.hasVibrator() == true
                if (available && vibrator != null) {
                    if (Build.VERSION.SDK_INT >= 26) {
                        vibrator.vibrate(android.os.VibrationEffect.createWaveform(pattern, -1))
                    } else {
                        @Suppress("DEPRECATION")
                        vibrator.vibrate(pattern, -1)
                    }
                }
                result.success(mapOf(
                    "timestampNs" to timestamp,
                    "durationMs" to pattern.sum(),
                    "available" to available,
                ))
            } catch (error: Exception) {
                // Keep visual cues available on devices without usable vibration.
                result.success(mapOf("timestampNs" to timestamp, "durationMs" to 0, "available" to false))
            }
        }
        MethodChannel(engine.dartExecutor.binaryMessenger, "companion/files").setMethodCallHandler { call, result ->
            if (call.method != "shareJson") {
                result.notImplemented()
                return@setMethodCallHandler
            }
            val name = call.argument<String>("name")
            val contents = call.argument<String>("contents")
            if (name == null || !Regex("^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\\.json$").matches(name) || contents == null) {
                result.error("INVALID_EXPORT", "The JSON export details are invalid.", null)
                return@setMethodCallHandler
            }
            if (contents.toByteArray(Charsets.UTF_8).size > 16 * 1024 * 1024) {
                result.error("EXPORT_TOO_LARGE", "The JSON export exceeds the 16 MB limit.", null)
                return@setMethodCallHandler
            }
            try {
                val directory = File(cacheDir, "motion-exports").apply { mkdirs() }
                val cutoff = System.currentTimeMillis() - 24 * 60 * 60 * 1000L
                directory.listFiles()?.filter { it.lastModified() < cutoff }?.forEach { it.delete() }
                val file = File(directory, name)
                file.writeText(contents, Charsets.UTF_8)
                val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
                val share = Intent(Intent.ACTION_SEND).apply {
                    type = "application/json"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    putExtra(Intent.EXTRA_SUBJECT, name)
                    clipData = ClipData.newUri(contentResolver, name, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                startActivity(Intent.createChooser(share, "Export motion recording"))
                result.success(null)
            } catch (error: Exception) {
                result.error("EXPORT_FAILED", error.message ?: "Could not share the JSON export.", null)
            }
        }
        MethodChannel(engine.dartExecutor.binaryMessenger, "companion/wake_lock").setMethodCallHandler { call, result ->
            if (call.method != "setEnabled") {
                result.notImplemented()
                return@setMethodCallHandler
            }
            if (call.argument<Boolean>("enabled") == true) {
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
            result.success(null)
        }
        engine.platformViewsController.registry.registerViewFactory("smash/preview",
            object : PlatformViewFactory(StandardMessageCodec.INSTANCE) {
                override fun create(context: android.content.Context, id: Int, args: Any?): PlatformView {
                    val view = PreviewView(context).apply {
                        implementationMode = PreviewView.ImplementationMode.COMPATIBLE
                        scaleType = PreviewView.ScaleType.FIT_CENTER
                    }
                    previewView = view
                    return object : PlatformView {
                        override fun getView(): View = view
                        override fun dispose() { if (previewView === view) { stopCamera(); previewView = null } }
                    }
                }
            })
        EventChannel(engine.dartExecutor.binaryMessenger, "smash/pose").setStreamHandler(object : EventChannel.StreamHandler {
            override fun onListen(arguments: Any?, events: EventChannel.EventSink?) { sink = events }
            override fun onCancel(arguments: Any?) { sink = null; stopCamera() }
        })
        // Small key-value store for app settings (e.g. the TV pairing code), kept across launches.
        val prefs = getSharedPreferences("motion_games", MODE_PRIVATE)
        MethodChannel(engine.dartExecutor.binaryMessenger, "motion/settings").setMethodCallHandler { call, result ->
            val key = call.argument<String>("key")
            when {
                key == null -> result.error("key", "Missing key", null)
                call.method == "getString" -> result.success(prefs.getString(key, null))
                call.method == "setString" -> { prefs.edit().putString(key, call.argument<String>("value")).apply(); result.success(null) }
                else -> result.notImplemented()
            }
        }
        val tls = DisplayTls(applicationContext)
        MethodChannel(engine.dartExecutor.binaryMessenger, "motion/display_tls").setMethodCallHandler { call, result ->
            if (call.method != "issue") { result.notImplemented(); return@setMethodCallHandler }
            val ips = call.argument<List<String>>("addresses") ?: emptyList()
            tlsExecutor.execute {
                try {
                    val issued = tls.issue(ips)
                    runOnUiThread { result.success(issued) }
                } catch (e: Exception) {
                    runOnUiThread { result.error("display_tls", e.message ?: "Certificate generation failed", null) }
                }
            }
        }
        MethodChannel(engine.dartExecutor.binaryMessenger, "smash/camera").setMethodCallHandler { call, result ->
            when (call.method) {
                "start" -> {
                    val front = call.argument<Boolean>("front") ?: true
                    val gpu = call.argument<Boolean>("gpu") ?: true
                    val width = call.argument<Int>("width") ?: 480
                    val experiment = CameraExperiment(if (width in listOf(320, 480, 640)) width else 480, call.argument<Boolean>("preview") ?: true, call.argument<Boolean>("video") ?: false, call.argument<Boolean>("fixedFps") ?: true, (call.argument<Int>("poses") ?: 1).coerceIn(1, 2))
                    if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                        if (pendingPermission != null) { result.error("busy", "Permission pending", null); return@setMethodCallHandler }
                        pendingPermission = result; pendingFront = front; pendingGpu = gpu; pendingExperiment = experiment
                        requestPermissions(arrayOf(Manifest.permission.CAMERA), 42)
                    } else startCamera(front, gpu, experiment, result)
                }
                "stop" -> { stopCamera(); result.success(null) }
                else -> result.notImplemented()
            }
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 42) {
            val result = pendingPermission ?: return
            pendingPermission = null
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) startCamera(pendingFront, pendingGpu, pendingExperiment, result)
            else result.error("permission", "Camera permission denied", null)
        }
    }

    private fun emit(value: Map<String, Any>) { runOnUiThread { sink?.success(value) } }

    // Windowed instrumentation. Analyzer delivery rate is not the sensor's raw FPS:
    // CameraX can drop frames before the analyzer. In-flight drops are counted separately.
    private class PoseStats {
        private var start = 0L
        private var frames = 0
        private var drops = 0
        private var submitted = 0
        private var completed = 0
        private var valid = 0
        private var errors = 0
        private var width = 0
        private var height = 0
        private var inputWidth = 0
        private var inputHeight = 0
        private var prepSum = 0.0
        private var sensorSum = 0.0
        private var sensorCount = 0
        private var ageSum = 0.0
        private val inference = mutableListOf<Double>()
        @Synchronized fun frame(w: Int, h: Int) {
            if (start == 0L) start = SystemClock.elapsedRealtime()
            frames++; width = w; height = h
        }
        @Synchronized fun drop() { drops++ }
        @Synchronized fun submit(prepMs: Double, w: Int, h: Int) { submitted++; prepSum += prepMs; inputWidth = w; inputHeight = h }
        @Synchronized fun result(ms: Double, hasPose: Boolean, age: Double) {
            completed++; if (hasPose) valid++; inference.add(ms); ageSum += age
        }
        @Synchronized fun sensor(ms: Double) { sensorSum += ms; sensorCount++ }
        @Synchronized fun error() { errors++ }
        @Synchronized fun snapshot(): Map<String, Any>? {
            val now = SystemClock.elapsedRealtime()
            if (start == 0L || now - start < 5000) return null
            val elapsed = (now - start) / 1000.0
            val ordered = inference.sorted()
            val p95 = if (ordered.isEmpty()) 0.0 else ordered[(kotlin.math.ceil(ordered.size * .95).toInt() - 1).coerceIn(0, ordered.lastIndex)]
            val report = mapOf<String, Any>(
                "type" to "perf", "windowSeconds" to elapsed, "cameraFps" to frames / elapsed,
                "submittedFps" to submitted / elapsed, "nativePoseFps" to completed / elapsed,
                "validPoseFps" to valid / elapsed, "busyDrops" to drops, "errors" to errors,
                "width" to width, "height" to height, "inputWidth" to inputWidth, "inputHeight" to inputHeight,
                "prepMs" to (if (submitted == 0) 0.0 else prepSum / submitted),
                "inferenceMs" to (if (ordered.isEmpty()) 0.0 else ordered.average()), "p95Ms" to p95,
                // Sensor exposure to analyzer callback (when the sensor clock is usable), and capture to result.
                "sensorMs" to (if (sensorCount == 0) -1.0 else sensorSum / sensorCount),
                "ageMs" to (if (completed == 0) 0.0 else ageSum / completed))
            start = now; frames = 0; drops = 0; submitted = 0; completed = 0; valid = 0; errors = 0
            prepSum = 0.0; sensorSum = 0.0; sensorCount = 0; ageSum = 0.0; inference.clear()
            return report
        }
    }

    @androidx.annotation.OptIn(markerClass = [ExperimentalCamera2Interop::class])
    private fun startCamera(front: Boolean, gpu: Boolean, experiment: CameraExperiment, result: MethodChannel.Result) {
        val view = previewView ?: run { result.error("preview", "Camera preview not ready", null); return }
        stopCamera()
        val id = ++generation
        val inFlight = AtomicBoolean(false)
        val stats = PoseStats()
        // Capture time (uptime ms) of the frame currently in MediaPipe; one frame in flight at a time.
        // From the sensor timestamp when its clock base can be identified, otherwise the analyzer entry.
        var capturedAt = 0L
        var sensorClock = false
        fun deliverPose(pose: PoseLandmarkerResult, width: Int, height: Int) {
            val now = SystemClock.uptimeMillis()
            val all = pose.landmarks()
            val landmarks = all.firstOrNull()
            val duration = (now - pose.timestampMs()).coerceAtLeast(0L)
            val age = (now - capturedAt).coerceAtMost(2000L).coerceAtLeast(duration)
            stats.result(duration.toDouble(), !landmarks.isNullOrEmpty(), age.toDouble())
            if (id != generation || !running) return
            fun convert(l: List<NormalizedLandmark>) =
                l.map { listOf(it.x().toDouble(), it.y().toDouble(), it.z().toDouble(), it.visibility().orElse(0f).toDouble()) }
            val points = landmarks?.let(::convert) ?: emptyList()
            // Two-player tracking: any further people, in MediaPipe's order. Dart assigns them to players.
            val others = all.drop(1).map(::convert)
            emit(mapOf("others" to others, "type" to "pose", "timestamp" to pose.timestampMs(), "latency" to duration, "age" to age, "sensorAge" to sensorClock,
                "width" to width, "height" to height, "points" to points))
        }
        fun reportStats() {
            if (id == generation && running) stats.snapshot()?.let { emit(it) }
        }
        executor.execute {
            if (id != generation) { runOnUiThread { result.error("cancelled", "Camera start cancelled", null) }; return@execute }
            try {
                fun create(useGpu: Boolean): PoseLandmarker {
                    val base = BaseOptions.builder().setModelAssetPath("pose_landmarker_lite.task")
                        .setDelegate(if (useGpu) Delegate.GPU else Delegate.CPU).build()
                    val builder = PoseLandmarker.PoseLandmarkerOptions.builder().setBaseOptions(base)
                        .setRunningMode(if (experiment.video) RunningMode.VIDEO else RunningMode.LIVE_STREAM).setNumPoses(experiment.poses)
                        .setMinPoseDetectionConfidence(0.5f).setMinPosePresenceConfidence(0.5f)
                        .setMinTrackingConfidence(0.45f)
                    if (!experiment.video) {
                        builder.setResultListener { pose, image ->
                            try { deliverPose(pose, image.width, image.height) }
                            finally { inFlight.set(false) }
                        }
                        builder.setErrorListener { error ->
                            stats.error(); inFlight.set(false)
                            if (id == generation) emit(mapOf("type" to "error", "message" to (error.message ?: "Pose inference error")))
                        }
                    }
                    val options = builder.build()
                    return PoseLandmarker.createFromOptions(this, options)
                }
                var delegate = if (gpu) "GPU" else "CPU"
                task = try { create(gpu) } catch (e: Exception) {
                    if (!gpu) throw e
                    delegate = "CPU"; create(false)
                }
                if (id != generation) { task?.close(); task = null; runOnUiThread { result.error("cancelled", "Camera start cancelled", null) }; return@execute }
                val future = ProcessCameraProvider.getInstance(this)
                future.addListener({
                    if (id != generation) { result.error("cancelled", "Camera start cancelled", null); return@addListener }
                    try {
                        val cp = future.get(); provider = cp
                        // Pin auto-exposure to 30 fps: in dim rooms cameras otherwise drop to ~15 fps,
                        // doubling frame interval and adding motion blur to fast swings.
                        val fps = Range(30, 30)
                        val previewBuilder = Preview.Builder()
                        if (experiment.fixedFps) Camera2Interop.Extender(previewBuilder).setCaptureRequestOption(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, fps)
                        val preview = if (experiment.preview) previewBuilder.build().also { it.setSurfaceProvider(view.surfaceProvider) } else null
                        // Prefer small 4:3 analysis streams rather than the deprecated target-resolution hint.
                        val resolutionSelector = ResolutionSelector.Builder()
                            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                            .setResolutionStrategy(ResolutionStrategy(Size(experiment.width, experiment.width * 3 / 4),
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
                            .build()
                        val analysisBuilder = ImageAnalysis.Builder().setResolutionSelector(resolutionSelector)
                            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                            .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                        if (experiment.fixedFps) Camera2Interop.Extender(analysisBuilder).setCaptureRequestOption(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, fps)
                        val analysis = analysisBuilder.build()
                        var lastTimestamp = 0L
                        // Reused frame buffers. Safe because inFlight allows only one frame in MediaPipe at a time.
                        var source: Bitmap? = null
                        var upright: Bitmap? = null
                        val rotation = Matrix()
                        val resizePaint = Paint(Paint.FILTER_BITMAP_FLAG)
                        analysis.setAnalyzer(executor) { frame ->
                            if (!running || id != generation) { frame.close(); return@setAnalyzer }
                            stats.frame(frame.width, frame.height)
                            if (!inFlight.compareAndSet(false, true)) {
                                stats.drop(); frame.close(); reportStats(); return@setAnalyzer
                            }
                            val prepStart = SystemClock.elapsedRealtimeNanos()
                            // Sensor timestamps use either the realtime or the monotonic clock depending on the device.
                            val sensorNs = frame.imageInfo.timestamp
                            val sensorDelay = listOf(prepStart - sensorNs, System.nanoTime() - sensorNs)
                                .map { it / 1_000_000.0 }.firstOrNull { it in 0.0..400.0 }
                            if (sensorDelay != null) stats.sensor(sensorDelay)
                            sensorClock = sensorDelay != null
                            capturedAt = SystemClock.uptimeMillis() - (sensorDelay?.toLong() ?: 0L)
                            try {
                                val plane = frame.planes[0]
                                val bitmap = if (plane.pixelStride == 4 && plane.rowStride == frame.width * 4) {
                                    val b = source?.takeIf { it.width == frame.width && it.height == frame.height }
                                        ?: Bitmap.createBitmap(frame.width, frame.height, Bitmap.Config.ARGB_8888).also { source = it }
                                    plane.buffer.rewind(); b.copyPixelsFromBuffer(plane.buffer); b
                                } else frame.toBitmap()
                                val degrees = frame.imageInfo.rotationDegrees
                                // CameraX can still choose a larger stream. Bound the actual MediaPipe input
                                // by long-edge length, preserving field of view and aspect ratio. Combine
                                // rotation and scaling in one draw into a reused output bitmap.
                                val w = if (degrees % 180 == 0) bitmap.width else bitmap.height
                                val h = if (degrees % 180 == 0) bitmap.height else bitmap.width
                                val scale = minOf(1f, experiment.width.toFloat() / maxOf(w, h))
                                val outW = maxOf(1, kotlin.math.round(w * scale).toInt())
                                val outH = maxOf(1, kotlin.math.round(h * scale).toInt())
                                val rotated = if (degrees == 0 && outW == w && outH == h) bitmap else {
                                    val out = upright?.takeIf { it.width == outW && it.height == outH }
                                        ?: Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888).also { upright = it }
                                    rotation.reset()
                                    rotation.postRotate(degrees.toFloat(), bitmap.width / 2f, bitmap.height / 2f)
                                    rotation.postTranslate((w - bitmap.width) / 2f, (h - bitmap.height) / 2f)
                                    rotation.postScale(outW.toFloat() / w, outH.toFloat() / h)
                                    Canvas(out).drawBitmap(bitmap, rotation, resizePaint)
                                    out
                                }
                                val input = BitmapImageBuilder(rotated).build()
                                val stamp = maxOf(lastTimestamp + 1, SystemClock.uptimeMillis())
                                lastTimestamp = stamp
                                stats.submit((SystemClock.elapsedRealtimeNanos() - prepStart) / 1_000_000.0, rotated.width, rotated.height)
                                val landmarker = task
                                if (landmarker == null) {
                                    inFlight.set(false)
                                } else if (experiment.video) {
                                    // CameraX KEEP_ONLY_LATEST alone schedules the next frame; no async flow limiter.
                                    val pose = landmarker.detectForVideo(input, stamp)
                                    deliverPose(pose, rotated.width, rotated.height)
                                    inFlight.set(false)
                                } else {
                                    landmarker.detectAsync(input, stamp)
                                }
                            } catch (e: Exception) {
                                stats.error(); inFlight.set(false); emit(mapOf("type" to "error", "message" to (e.message ?: "Frame error")))
                            } finally { frame.close(); reportStats() }
                        }
                        cp.unbindAll()
                        val selector = if (front) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
                        if (preview == null) cp.bindToLifecycle(this, selector, analysis)
                        else cp.bindToLifecycle(this, selector, preview, analysis)
                        running = true
                        holdWifi(true)
                        emit(mapOf("type" to "status", "delegate" to delegate))
                        result.success(delegate)
                    } catch (e: Exception) { stopCamera(); result.error("camera", e.message, null) }
                }, ContextCompat.getMainExecutor(this))
            } catch (e: Exception) { runOnUiThread { stopCamera(); result.error("model", e.message, null) } }
        }
    }

    private fun stopCamera() {
        generation++; running = false
        holdWifi(false)
        provider?.unbindAll(); provider = null
        executor.execute { task?.close(); task = null }
    }
    override fun onPause() { super.onPause(); stopCamera(); emit(mapOf("type" to "stopped")) }
    override fun cleanUpFlutterEngine(engine: FlutterEngine) {
        castDiscovery?.dispose(); castDiscovery = null
        super.cleanUpFlutterEngine(engine)
    }
    override fun onDestroy() {
        motionSensors?.dispose(); motionSensors = null
        stopCamera(); executor.shutdown(); tlsExecutor.shutdown(); super.onDestroy()
    }
}
