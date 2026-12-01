package com.smashgames.smash_tennis

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.net.Inet4Address

/**
 * Finds Google Cast receivers (`_googlecast._tcp`) with Android's built-in
 * DNS-SD browser and reports them to Dart (lib/cast/cast_discovery.dart)
 * as `devices` calls carrying the full list. The Cast protocol itself runs in
 * Dart, so no Cast SDK is needed.
 */
class CastDiscovery(context: Context, messenger: BinaryMessenger) :
    MethodChannel.MethodCallHandler {

    private val nsd = context.applicationContext.getSystemService(Context.NSD_SERVICE) as NsdManager
    private val channel = MethodChannel(messenger, CHANNEL)
    private val main = Handler(Looper.getMainLooper())
    private var listener: NsdManager.DiscoveryListener? = null

    // NsdManager resolves one service at a time on older Android versions.
    private val queue = ArrayDeque<NsdServiceInfo>()
    private var resolving = false
    private val devices = LinkedHashMap<String, Map<String, Any>>() // by service name

    init {
        channel.setMethodCallHandler(this)
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "start" -> { start(); result.success(null) }
            "stop" -> { stop(); result.success(null) }
            else -> result.notImplemented()
        }
    }

    private fun start() {
        if (listener != null) return
        devices.clear()
        publish()
        val l = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) {}
            override fun onDiscoveryStopped(serviceType: String) {}
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                main.post { if (listener === this) listener = null }
            }
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
            override fun onServiceFound(info: NsdServiceInfo) {
                main.post {
                    if (listener !== this) return@post
                    queue.removeAll { it.serviceName == info.serviceName }
                    queue.addLast(info)
                    resolveNext()
                }
            }
            override fun onServiceLost(info: NsdServiceInfo) {
                main.post {
                    if (listener !== this) return@post
                    queue.removeAll { it.serviceName == info.serviceName }
                    if (devices.remove(info.serviceName) != null) publish()
                }
            }
        }
        listener = l
        try {
            nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, l)
        } catch (e: Exception) {
            listener = null
        }
    }

    private fun stop() {
        val l = listener ?: return
        listener = null
        queue.clear()
        devices.clear()
        try {
            nsd.stopServiceDiscovery(l)
        } catch (e: Exception) {
            // Already stopped (e.g. Wi-Fi went away).
        }
    }

    @Suppress("DEPRECATION") // resolveService works on every supported API level.
    private fun resolveNext() {
        if (resolving || listener == null) return
        val next = queue.removeFirstOrNull() ?: return
        resolving = true
        val active = listener
        nsd.resolveService(next, object : NsdManager.ResolveListener {
            override fun onResolveFailed(info: NsdServiceInfo, errorCode: Int) {
                main.post {
                    resolving = false
                    if (errorCode == NsdManager.FAILURE_ALREADY_ACTIVE && listener === active) {
                        queue.addLast(info)
                        main.postDelayed({ resolveNext() }, 300)
                    } else {
                        resolveNext()
                    }
                }
            }

            override fun onServiceResolved(info: NsdServiceInfo) {
                main.post {
                    resolving = false
                    if (listener === active) {
                        toDevice(info)?.let {
                            devices[info.serviceName] = it
                            publish()
                        }
                    }
                    resolveNext()
                }
            }
        })
    }

    @Suppress("DEPRECATION")
    private fun toDevice(info: NsdServiceInfo): Map<String, Any>? {
        val host = if (Build.VERSION.SDK_INT >= 34) {
            info.hostAddresses.firstOrNull { it is Inet4Address }?.hostAddress
        } else {
            (info.host as? Inet4Address)?.hostAddress
        } ?: return null
        val txt = info.attributes
        fun text(key: String) = txt[key]?.let { String(it, Charsets.UTF_8) }
        val device = hashMapOf<String, Any>(
            "id" to (text("id") ?: info.serviceName),
            "name" to (text("fn") ?: info.serviceName),
            "model" to (text("md") ?: ""),
            "host" to host,
            "port" to info.port,
        )
        text("ca")?.toIntOrNull()?.let { device["ca"] = it }
        return device
    }

    private fun publish() {
        channel.invokeMethod("devices", devices.values.toList())
    }

    fun dispose() {
        stop()
        channel.setMethodCallHandler(null)
    }

    companion object {
        const val CHANNEL = "motion_games/cast_discovery"
        const val SERVICE_TYPE = "_googlecast._tcp"
    }
}
