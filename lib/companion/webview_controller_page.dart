import 'dart:async';

import 'package:flutter/material.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../ui/theme.dart';
import 'certificate_pin.dart';
import 'controller_bridge.dart';
import 'controller_link.dart';
import 'diagnostics_page.dart';
import 'motion_platform.dart';

class CompanionWebControllerPage extends StatefulWidget {
  const CompanionWebControllerPage({super.key, required this.link});
  final ControllerLink link;

  @override
  State<CompanionWebControllerPage> createState() =>
      _CompanionWebControllerPageState();
}

class _CompanionWebControllerPageState
    extends State<CompanionWebControllerPage> {
  late final WebViewController _webView = WebViewController();
  late final MotionCapabilityService _motion = MotionCapabilityService(
    onLifecycleEvent: (type) => _bridge.sendLifecycle(type),
  );
  late final ControllerBridgeDispatcher _bridge = ControllerBridgeDispatcher(
    webView: _webView,
    link: widget.link,
    motion: _motion,
  );
  int _progress = 0;
  bool _webReady = false;
  String _status = 'Preparing secure controller…';
  String? _pageError;

  @override
  void initState() {
    super.initState();
    unawaited(_prepareWebView());
  }

  Future<void> _prepareWebView() async {
    try {
      await _webView.setJavaScriptMode(JavaScriptMode.unrestricted);
      await _webView.setBackgroundColor(Palette.bgBottom);
      await _webView.addJavaScriptChannel(
        'ControllerNative',
        onMessageReceived: (message) => unawaited(_bridge.handle(message)),
      );
      await _webView.setNavigationDelegate(
        NavigationDelegate(
          onProgress: (value) {
            if (mounted) {
              setState(() => _progress = value.clamp(0, 100).toInt());
            }
          },
          onNavigationRequest: (request) {
            final uri = Uri.tryParse(request.url);
            if (uri == null ||
                !request.isMainFrame ||
                !widget.link.allowsMainFrame(uri)) {
              if (mounted) {
                setState(
                  () => _status =
                      'Blocked a page outside this controller session.',
                );
              }
              return NavigationDecision.prevent;
            }
            return NavigationDecision.navigate;
          },
          onSslAuthError: (error) => unawaited(_handleSslAuthError(error)),
          onPageStarted: (url) {
            _bridge.documentStarted(url);
            if (mounted) {
              setState(() {
                _status = 'Loading controller page…';
                _progress = 0;
                _pageError = null;
              });
            }
          },
          onPageFinished: (url) {
            _bridge.documentFinished(url);
            if (mounted) {
              setState(() {
                _status = 'Controller page ready';
                _progress = 100;
              });
            }
          },
          onWebResourceError: (error) {
            if (error.isForMainFrame == false || !mounted) return;
            setState(() {
              _pageError = error.description;
              _status = error.errorCode == -11
                  ? 'The controller certificate was rejected.'
                  : 'Could not load this controller page.';
            });
          },
        ),
      );
      if (!mounted) return;
      setState(() {
        _webReady = true;
        _status = 'Connecting to ${widget.link.uri.host}…';
      });
      await _webView.loadRequest(widget.link.uri);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _pageError = error.toString();
        _status = 'Could not open this controller.';
      });
    }
  }

  Future<void> _handleSslAuthError(SslAuthError error) async {
    final pin = widget.link.certificateFingerprint;
    final platformError = error.platform;
    final requestUri = platformError is AndroidSslAuthError
        ? Uri.tryParse(platformError.url)
        : null;
    final certificate = error.certificate?.data;
    final allowed =
        pin != null &&
        requestUri != null &&
        widget.link.allowsMainFrame(requestUri) &&
        certificate != null &&
        CertificatePin.matches(
          certificateDer: certificate,
          expectedSha256: pin,
        );
    if (allowed) {
      _bridge.certificatePinVerified();
      await error.proceed();
      return;
    }
    await error.cancel();
    if (mounted) {
      setState(() {
        _status = 'The controller certificate does not match this pairing QR.';
        _pageError = 'The secure pairing could not verify the console.';
      });
    }
  }

  Future<void> _openDiagnostics() => Navigator.of(context).push<void>(
    MaterialPageRoute(
      builder: (_) => CompanionDiagnosticsPage(service: _motion),
    ),
  );

  @override
  void dispose() {
    unawaited(_bridge.close());
    _motion.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Palette.bgBottom,
    body: Stack(
      fit: StackFit.expand,
      children: [
        if (_webReady)
          WebViewWidget(controller: _webView)
        else
          const Center(child: CircularProgressIndicator()),
        if (_progress < 100)
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: LinearProgressIndicator(
              value: _progress == 0 ? null : _progress / 100,
              minHeight: 2,
            ),
          ),
        SafeArea(
          child: Align(
            alignment: Alignment.topCenter,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(10, 8, 10, 0),
              child: Material(
                color: const Color(0xdd071722),
                borderRadius: BorderRadius.circular(16),
                child: Row(
                  children: [
                    IconButton(
                      tooltip: 'Return to controller selection',
                      onPressed: () => Navigator.of(context).pop(),
                      icon: const Icon(Icons.arrow_back_rounded),
                    ),
                    const SizedBox(width: 2),
                    const Icon(
                      Icons.link_rounded,
                      color: Palette.accent,
                      size: 18,
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            widget.link.uri.host,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontWeight: FontWeight.w800,
                              fontSize: 13,
                            ),
                          ),
                          Text(
                            _status,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: Palette.muted,
                              fontSize: 11,
                            ),
                          ),
                        ],
                      ),
                    ),
                    ListenableBuilder(
                      listenable: _motion,
                      builder: (context, _) => Padding(
                        padding: const EdgeInsets.only(right: 2),
                        child: Icon(
                          _motion.active
                              ? Icons.sensors_rounded
                              : Icons.sensors_off_rounded,
                          color: _motion.active
                              ? Palette.accent
                              : Palette.muted,
                          size: 19,
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: 'Motion diagnostics',
                      onPressed: _openDiagnostics,
                      icon: const Icon(Icons.monitor_heart_outlined),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        if (_pageError != null)
          Positioned.fill(
            child: ColoredBox(
              color: const Color(0xee06121a),
              child: SafeArea(
                child: Center(
                  child: Padding(
                    padding: const EdgeInsets.all(26),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.cloud_off_rounded,
                          size: 42,
                          color: Palette.warm,
                        ),
                        const SizedBox(height: 14),
                        Text(
                          _status,
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            fontSize: 19,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          _pageError!,
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: Palette.muted),
                        ),
                        const SizedBox(height: 18),
                        FilledButton.icon(
                          onPressed: () => Navigator.of(context).pop(),
                          icon: const Icon(Icons.arrow_back_rounded),
                          label: const Text('Return to pairing'),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    ),
  );
}
