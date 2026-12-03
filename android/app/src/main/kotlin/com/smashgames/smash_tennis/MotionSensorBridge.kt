package com.smashgames.smash_tennis

import android.app.Activity
import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

/** Native, timestamped inertial sensor access for the companion WebView bridge. */
internal class MotionSensorBridge(
    private val activity: Activity,
    messenger: BinaryMessenger,
) : MethodChannel.MethodCallHandler, EventChannel.StreamHandler, SensorEventListener {
    private val manager = activity.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val thread = HandlerThread("companion-motion-sensors").apply { start() }
    private val sensorHandler = Handler(thread.looper)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val methodChannel = MethodChannel(messenger, "companion/motion")
    private val eventChannel = EventChannel(messenger, "companion/motion/events")

    @Volatile private var sink: EventChannel.EventSink? = null
    @Volatile private var active = false
    @Volatile private var generation = 0
    @Volatile private var requestedHz = DEFAULT_RATE_HZ
    @Volatile private var selected = emptyMap<Int, String>()
    private val queue = ArrayList<QueuedSample>(MAX_QUEUED_SAMPLES)
    private var droppedSamples = 0

    private data class QueuedSample(
        val sensor: String,
        val timestampNs: Long,
        val values: List<Double>,
        val receivedAtNs: Long,
    )

    init {
        methodChannel.setMethodCallHandler(this)
        eventChannel.setStreamHandler(this)
    }

    override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
        sink = events
    }

    override fun onCancel(arguments: Any?) {
        sink = null
        stopSensors()
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "capabilities" -> result.success(capabilities())
            "start" -> startSensors(call, result)
            "stop" -> {
                stopSensors()
                result.success(null)
            }
            else -> result.notImplemented()
        }
    }

    private fun sensor(type: Int) = manager.getDefaultSensor(type)

    private fun capabilities(): Map<String, Any> {
        val accelerometer = sensor(Sensor.TYPE_ACCELEROMETER)
        val gyroscope = sensor(Sensor.TYPE_GYROSCOPE)
        val linearAcceleration = sensor(Sensor.TYPE_LINEAR_ACCELERATION)
        val gameRotation = sensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
        val rotation = sensor(Sensor.TYPE_ROTATION_VECTOR)
        fun describe(value: Sensor?): Map<String, Any>? = value?.let {
            mapOf(
                "name" to it.name,
                "vendor" to it.vendor,
                "minDelayUs" to it.minDelay,
                "maxRange" to it.maximumRange.toDouble(),
                "resolution" to it.resolution.toDouble(),
            )
        }
        return mapOf(
            "platform" to "android",
            "nativeTimestamps" to true,
            "monotonicClock" to "SensorEvent.timestamp / elapsedRealtimeNanos",
            "accelerometer" to (describe(accelerometer) ?: false),
            "gyroscope" to (describe(gyroscope) ?: false),
            "linearAcceleration" to (describe(linearAcceleration) ?: false),
            "orientation" to (describe(gameRotation ?: rotation) ?: false),
            "orientationSensor" to when {
                gameRotation != null -> "gameRotationVector"
                rotation != null -> "rotationVector"
                else -> "unavailable"
            },
            "orientationReference" to "device-relative quaternion; heading is not guaranteed",
            "coordinateFrame" to "Android device sensor axes; not rotated for display orientation",
            "supportedSampleRateRangeHz" to mapOf("min" to MIN_RATE_HZ, "maxRequested" to MAX_RATE_HZ),
            "runtimePermissionRequired" to false,
        )
    }

    private fun startSensors(call: MethodCall, result: MethodChannel.Result) {
        if (sink == null) {
            result.error("listener_required", "Listen to the motion event stream before starting sensors.", null)
            return
        }
        val requested = call.argument<Int>("sampleRate") ?: DEFAULT_RATE_HZ
        if (requested !in MIN_RATE_HZ..MAX_RATE_HZ) {
            result.error("invalid_sample_rate", "sampleRate must be between $MIN_RATE_HZ and $MAX_RATE_HZ Hz.", null)
            return
        }
        val requestedSensors = call.argument<Map<String, Boolean>>("sensors") ?: emptyMap()
        val candidates = linkedMapOf<Int, String>()
        if (requestedSensors["accelerometer"] == true) candidates[Sensor.TYPE_ACCELEROMETER] = "accelerometer"
        if (requestedSensors["gyroscope"] == true) candidates[Sensor.TYPE_GYROSCOPE] = "gyroscope"
        if (requestedSensors["linearAcceleration"] == true) candidates[Sensor.TYPE_LINEAR_ACCELERATION] = "linearAcceleration"
        if (requestedSensors["orientation"] == true) {
            val orientationType = if (sensor(Sensor.TYPE_GAME_ROTATION_VECTOR) != null) {
                Sensor.TYPE_GAME_ROTATION_VECTOR
            } else {
                Sensor.TYPE_ROTATION_VECTOR
            }
            if (sensor(orientationType) != null) candidates[orientationType] = "orientation"
        }
        if (candidates.isEmpty()) {
            result.error("no_sensors_requested", "Select at least one available motion sensor.", null)
            return
        }

        stopSensors()
        val id = ++generation
        requestedHz = requested
        synchronized(queue) {
            droppedSamples = 0
            queue.clear()
        }
        val periodUs = 1_000_000 / requestedHz
        val started = linkedMapOf<Int, String>()
        for ((type, name) in candidates) {
            val platformSensor = sensor(type) ?: continue
            if (manager.registerListener(this, platformSensor, periodUs, 0, sensorHandler)) {
                started[type] = name
            }
        }
        if (started.isEmpty()) {
            result.error("sensor_unavailable", "None of the requested sensors are available on this device.", null)
            return
        }
        selected = started
        active = true
        scheduleFlush(id)
        result.success(
            mapOf(
                "activeSensors" to started.values.toList(),
                "requestedSampleRateHz" to requestedHz,
                "batchIntervalMs" to FLUSH_INTERVAL_MS,
                "queueCapacitySamples" to MAX_QUEUED_SAMPLES,
            ),
        )
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (!active) return
        val name = selected[event.sensor.type] ?: return
        val values = if (event.sensor.type == Sensor.TYPE_GAME_ROTATION_VECTOR ||
            event.sensor.type == Sensor.TYPE_ROTATION_VECTOR
        ) {
            val q = FloatArray(4)
            SensorManager.getQuaternionFromVector(q, event.values)
            listOf(q[1].toDouble(), q[2].toDouble(), q[3].toDouble(), q[0].toDouble())
        } else {
            event.values.take(3).map { it.toDouble() }
        }
        synchronized(queue) {
            if (queue.size >= MAX_QUEUED_SAMPLES) {
                queue.removeAt(0)
                droppedSamples++
            }
            queue.add(
                QueuedSample(
                    sensor = name,
                    timestampNs = event.timestamp,
                    values = values,
                    receivedAtNs = SystemClock.elapsedRealtimeNanos(),
                ),
            )
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private fun scheduleFlush(id: Int) {
        sensorHandler.postDelayed({
            if (!active || id != generation) return@postDelayed
            flush(id)
            scheduleFlush(id)
        }, FLUSH_INTERVAL_MS)
    }

    private fun flush(id: Int) {
        val (copied, dropped) = synchronized(queue) {
            if (queue.isEmpty()) return
            val samples = queue.toList()
            queue.clear()
            val lost = droppedSamples
            droppedSamples = 0
            samples to lost
        }
        val flushedAtNs = SystemClock.elapsedRealtimeNanos()
        val batch = mapOf(
            "type" to "batch",
            "requestedSampleRateHz" to requestedHz,
            "droppedSinceLastBatch" to dropped,
            "samples" to copied.map { sample ->
                val base = mutableMapOf<String, Any>(
                    "sensor" to sample.sensor,
                    "timestampNs" to sample.timestampNs,
                    "queueAgeUs" to ((sample.receivedAtNs - sample.timestampNs).coerceAtLeast(0L) / 1_000),
                    "nativeBatchAgeUs" to ((flushedAtNs - sample.receivedAtNs).coerceAtLeast(0L) / 1_000),
                )
                when (sample.sensor) {
                    "orientation" -> {
                        base["x"] = sample.values[0]
                        base["y"] = sample.values[1]
                        base["z"] = sample.values[2]
                        base["w"] = sample.values[3]
                    }
                    else -> {
                        base["x"] = sample.values[0]
                        base["y"] = sample.values[1]
                        base["z"] = sample.values[2]
                    }
                }
                base
            },
        )
        val currentSink = sink ?: return
        mainHandler.post {
            if (active && generation == id && sink === currentSink) currentSink.success(batch)
        }
    }

    private fun stopSensors() {
        generation++
        active = false
        manager.unregisterListener(this)
        selected = emptyMap()
        synchronized(queue) { queue.clear() }
        sensorHandler.removeCallbacksAndMessages(null)
    }

    fun dispose() {
        stopSensors()
        methodChannel.setMethodCallHandler(null)
        eventChannel.setStreamHandler(null)
        thread.quitSafely()
    }

    companion object {
        private const val MIN_RATE_HZ = 15
        private const val DEFAULT_RATE_HZ = 100
        private const val MAX_RATE_HZ = 200
        private const val FLUSH_INTERVAL_MS = 20L
        private const val MAX_QUEUED_SAMPLES = 64
    }
}
