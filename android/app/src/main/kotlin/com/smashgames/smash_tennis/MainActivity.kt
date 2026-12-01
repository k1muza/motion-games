package com.smashgames.smash_tennis

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.SystemClock
import android.util.Size
import android.view.View
import android.view.WindowManager
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.common.StandardMessageCodec
import io.flutter.plugin.platform.PlatformView
import io.flutter.plugin.platform.PlatformViewFactory
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : FlutterFragmentActivity() {
    private val executor = Executors.newSingleThreadExecutor()
    private var sink: EventChannel.EventSink? = null
    private var previewView: PreviewView? = null
    private var provider: ProcessCameraProvider? = null
    private var task: PoseLandmarker? = null
    @Volatile private var generation = 0
    @Volatile private var running = false
    private var pendingPermission: MethodChannel.Result? = null
    private var pendingFront = true
    private var pendingGpu = true

    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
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
        MethodChannel(engine.dartExecutor.binaryMessenger, "smash/camera").setMethodCallHandler { call, result ->
            when (call.method) {
                "start" -> {
                    val front = call.argument<Boolean>("front") ?: true
                    val gpu = call.argument<Boolean>("gpu") ?: true
                    if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                        if (pendingPermission != null) { result.error("busy", "Permission pending", null); return@setMethodCallHandler }
                        pendingPermission = result; pendingFront = front; pendingGpu = gpu
                        requestPermissions(arrayOf(Manifest.permission.CAMERA), 42)
                    } else startCamera(front, gpu, result)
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
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) startCamera(pendingFront, pendingGpu, result)
            else result.error("permission", "Camera permission denied", null)
        }
    }

    private fun emit(value: Map<String, Any>) { runOnUiThread { sink?.success(value) } }

    private fun startCamera(front: Boolean, gpu: Boolean, result: MethodChannel.Result) {
        val view = previewView ?: run { result.error("preview", "Camera preview not ready", null); return }
        stopCamera()
        val id = ++generation
        val inFlight = AtomicBoolean(false)
        executor.execute {
            if (id != generation) { runOnUiThread { result.error("cancelled", "Camera start cancelled", null) }; return@execute }
            try {
                fun create(useGpu: Boolean): PoseLandmarker {
                    val base = BaseOptions.builder().setModelAssetPath("pose_landmarker_lite.task")
                        .setDelegate(if (useGpu) Delegate.GPU else Delegate.CPU).build()
                    val options = PoseLandmarker.PoseLandmarkerOptions.builder().setBaseOptions(base)
                        .setRunningMode(RunningMode.LIVE_STREAM).setNumPoses(1)
                        .setMinPoseDetectionConfidence(0.5f).setMinPosePresenceConfidence(0.5f)
                        .setMinTrackingConfidence(0.45f)
                        .setResultListener { pose, image ->
                            inFlight.set(false)
                            if (id == generation && running) {
                                val points = pose.landmarks().firstOrNull()?.map { listOf(it.x().toDouble(), it.y().toDouble(), it.z().toDouble(), it.visibility().orElse(0f).toDouble()) } ?: emptyList()
                                val now = SystemClock.uptimeMillis()
                                emit(mapOf("type" to "pose", "timestamp" to pose.timestampMs(), "latency" to (now - pose.timestampMs()),
                                    "width" to image.width, "height" to image.height, "points" to points))
                            }
                        }
                        .setErrorListener { error -> inFlight.set(false); if (id == generation) emit(mapOf("type" to "error", "message" to (error.message ?: "Pose inference error"))) }
                        .build()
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
                        val preview = Preview.Builder().build().also { it.setSurfaceProvider(view.surfaceProvider) }
                        val analysis = ImageAnalysis.Builder().setTargetResolution(Size(480, 360))
                            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                            .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888).build()
                        var lastTimestamp = 0L
                        analysis.setAnalyzer(executor) { frame ->
                            if (!running || id != generation || !inFlight.compareAndSet(false, true)) { frame.close(); return@setAnalyzer }
                            try {
                                val bitmap = frame.toBitmap()
                                val degrees = frame.imageInfo.rotationDegrees.toFloat()
                                val rotated = if (degrees == 0f) bitmap else Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, Matrix().apply { postRotate(degrees) }, true)
                                if (rotated !== bitmap) bitmap.recycle()
                                val stamp = maxOf(lastTimestamp + 1, SystemClock.uptimeMillis())
                                lastTimestamp = stamp
                                task?.detectAsync(BitmapImageBuilder(rotated).build(), stamp) ?: inFlight.set(false)
                            } catch (e: Exception) {
                                inFlight.set(false); emit(mapOf("type" to "error", "message" to (e.message ?: "Frame error")))
                            } finally { frame.close() }
                        }
                        cp.unbindAll()
                        cp.bindToLifecycle(this, if (front) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
                        running = true
                        emit(mapOf("type" to "status", "delegate" to delegate))
                        result.success(delegate)
                    } catch (e: Exception) { stopCamera(); result.error("camera", e.message, null) }
                }, ContextCompat.getMainExecutor(this))
            } catch (e: Exception) { runOnUiThread { stopCamera(); result.error("model", e.message, null) } }
        }
    }

    private fun stopCamera() {
        generation++; running = false
        provider?.unbindAll(); provider = null
        executor.execute { task?.close(); task = null }
    }
    override fun onPause() { super.onPause(); stopCamera(); emit(mapOf("type" to "stopped")) }
    override fun onDestroy() { stopCamera(); executor.shutdown(); super.onDestroy() }
}
