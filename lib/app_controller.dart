import 'dart:async';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'display_server.dart';
import 'games.dart';
import 'guard_engine.dart';
import 'pose_engine.dart';

enum ControlMode { none, motion, touch }

/// App-wide state: the TV display server plus whichever input source is active.
/// Only one source (camera motion or touch) drives the display at a time.
class AppController extends ChangeNotifier with WidgetsBindingObserver {
  static const _camera = MethodChannel('smash/camera'), _events = EventChannel('smash/pose');

  final engine = PoseEngine(), guardEngine = GuardEngine(), server = DisplayServer();
  final _clock = Stopwatch()..start();
  StreamSubscription<dynamic>? _sub;
  Timer? _watchdog, _touchTimer;

  ControlMode mode = ControlMode.none;

  // Display server
  bool serverStarting = false;
  String serverError = '';

  // Camera / motion
  bool front = true, gpu = true, starting = false, running = false, previewReady = false;
  String delegate = '—', error = '';
  int calibrationAt = 0, _lastFrame = 0, _lastUi = 0, _fpsCount = 0, _fpsStart = 0;
  double fps = 0, latency = 0;
  int cameraWidth = 480;
  bool cameraPreview = true, videoMode = false, fixedFps = true;
  Map<String, dynamic> perf = {};
  String get perfSummary {
    String v(String key) => (perf[key] as num?)?.toStringAsFixed(1) ?? '—';
    return 'Delegate: $delegate | ${front ? 'front' : 'rear'} | requested ${cameraWidth}x${cameraWidth * 3 ~/ 4} | actual ${perf['width'] ?? '—'}x${perf['height'] ?? '—'} | model input ${perf['inputWidth'] ?? '—'}x${perf['inputHeight'] ?? '—'} | preview $cameraPreview | VIDEO $videoMode | fixed 30 FPS $fixedFps\n'
        'Window ${v('windowSeconds')} s | analyzer ${v('cameraFps')} FPS | submitted ${v('submittedFps')} FPS | native ${v('nativePoseFps')} FPS | valid ${v('validPoseFps')} FPS | Dart ${fps.toStringAsFixed(1)} FPS\n'
        'Prep ${v('prepMs')} ms | inference ${v('inferenceMs')} ms | p95 ${v('p95Ms')} ms | busy drops ${perf['busyDrops'] ?? '—'} | errors ${perf['errors'] ?? '—'} | TV RTT ${server.displayRtt ?? '—'} ms';
  }
  Motion motion = const Motion();
  PoseFrame? frame;

  // Touch
  double touchX = 0, touchZ = 0;
  bool touchGuard = false;

  int swings = 0;

  AppController() {
    WidgetsBinding.instance.addObserver(this);
    server.addListener(notifyListeners);
    _sub = _events.receiveBroadcastStream().listen(_onEvent, onError: (Object e) {
      error = e.toString();
      notifyListeners();
    });
    _watchdog = Timer.periodic(const Duration(milliseconds: 150), (_) {
      if (mode == ControlMode.motion && running && _clock.elapsedMilliseconds - _lastFrame > 450 && motion.tracked) {
        engine.lost();
        guardEngine.reset();
        motion = Motion(calibrated: engine.calibrated);
        server.motion(tracked: false, calibrated: engine.calibrated, x: 0);
        notifyListeners();
      }
    });
    startServer();
  }

  GameInfo get game => gameById(server.game);

  // ---------------------------------------------------------------- Display server

  static const _settings = MethodChannel('motion/settings');
  static const _codeKey = 'pairingCode';
  bool _codeLoaded = false;

  /// Reuses the saved pairing code so a TV only pairs once; saves a fresh one on first launch.
  Future<void> _loadPairingCode() async {
    if (_codeLoaded) return;
    _codeLoaded = true;
    try {
      final saved = await _settings.invokeMethod<String>('getString', {'key': _codeKey});
      if (saved != null && DisplayServer.isValidToken(saved)) {
        server.token = saved;
      } else {
        await _settings.invokeMethod<void>('setString', {'key': _codeKey, 'value': server.token});
      }
    } catch (_) {
      // No native storage (e.g. tests): keep the generated code for this session.
    }
  }

  /// Issues a new pairing code. Any connected TV is disconnected and must pair again.
  Future<void> newPairingCode() async {
    final code = DisplayServer.generateToken();
    try {
      await _settings.invokeMethod<void>('setString', {'key': _codeKey, 'value': code});
    } catch (_) {}
    await server.changeToken(code);
  }

  Future<void> startServer() async {
    if (serverStarting) return;
    serverStarting = true;
    serverError = '';
    notifyListeners();
    try {
      await _loadPairingCode();
      await server.start();
    } catch (e) {
      serverError = 'Could not start the TV connection: $e';
    } finally {
      serverStarting = false;
      notifyListeners();
    }
  }

  void selectGame(String id) {
    if (id == server.game) return;
    engine.lost();
    guardEngine.reset();
    swings = 0;
    touchX = 0;
    touchZ = 0;
    touchGuard = false;
    server.selectGame(id);
    notifyListeners();
  }

  bool restartGame() {
    final sent = server.restart();
    if (sent) {
      swings = 0;
      notifyListeners();
    }
    return sent;
  }

  // ---------------------------------------------------------------- Motion control

  void enterMotion() {
    if (mode == ControlMode.touch) leaveTouch();
    mode = ControlMode.motion;
    swings = 0;
    notifyListeners();
  }

  Future<void> leaveMotion() async {
    previewReady = false;
    await stopCamera();
    if (mode == ControlMode.motion) mode = ControlMode.none;
    notifyListeners();
  }

  void previewCreated() {
    previewReady = true;
    if (mode == ControlMode.motion && !running) startCamera();
  }

  int get calibrationSecondsLeft => ((calibrationAt - _clock.elapsedMilliseconds) / 1000).ceil().clamp(0, 5);
  bool get live => motion.calibrated && motion.tracked;

  String get motionStatus {
    if (starting) return 'Starting camera…';
    if (!running) return error.isNotEmpty ? 'Camera stopped' : 'Camera off';
    final left = calibrationSecondsLeft;
    if (left > 0) return 'Get into position · ${left}s';
    if (!motion.tracked) return 'Show both shoulders and hips';
    if (!motion.calibrated) return 'Hold still · ${(motion.progress * 100).round()}%';
    return server.connected ? 'Live · playing on TV' : 'Calibrated · connect your TV';
  }

  void _onEvent(dynamic raw) {
    if (raw is! Map) return;
    switch (raw['type']) {
      case 'pose':
        if (!running || mode != ControlMode.motion) return;
        final f = PoseFrame.fromMap(raw), now = _clock.elapsedMilliseconds;
        _lastFrame = now;
        _fpsCount++;
        if (now - _fpsStart >= 1000) {
          fps = _fpsCount * 1000 / (now - _fpsStart);
          _fpsStart = now;
          _fpsCount = 0;
        }
        latency = latency == 0 ? f.latency.toDouble() : latency * .85 + f.latency * .15;
        motion = engine.update(f, allowCalibration: now >= calibrationAt);
        frame = f;
        if (motion.swing != null) swings++;
        final guard = server.game == 'fight' &&
            guardEngine.update(f, rightHand: engine.rightHand, tracked: motion.tracked && motion.calibrated);
        server.motion(
            tracked: motion.tracked,
            calibrated: motion.calibrated,
            x: motion.x,
            z: game.hasDepth && engine.depth ? motion.z : null,
            swing: motion.swing,
            guard: guard);
        if (now - _lastUi >= 80 || motion.swing != null) {
          _lastUi = now;
          notifyListeners();
        }
        break;
      case 'perf':
        if (running && mode == ControlMode.motion) {
          perf = Map<String, dynamic>.from(raw);
          notifyListeners();
        }
        break;
      case 'status':
        delegate = raw['delegate'].toString();
        notifyListeners();
        break;
      case 'error':
        error = raw['message'].toString();
        notifyListeners();
        break;
      case 'stopped':
        running = false;
        motion = const Motion();
        engine.reset();
        if (mode == ControlMode.motion) server.motion(tracked: false, calibrated: false, x: 0);
        notifyListeners();
        break;
    }
  }

  Future<void> startCamera() async {
    if (starting || !previewReady) return;
    starting = true;
    error = '';
    notifyListeners();
    try {
      perf = {};
      delegate = await _camera.invokeMethod<String>('start', {'front': front, 'gpu': gpu, 'width': cameraWidth, 'preview': cameraPreview, 'video': videoMode, 'fixedFps': fixedFps}) ?? 'CPU';
      running = true;
      _fpsStart = _clock.elapsedMilliseconds;
      _fpsCount = 0;
      latency = 0;
      fps = 0;
      calibrate();
    } on PlatformException catch (e) {
      error = e.message ?? e.code;
      running = false;
    } finally {
      starting = false;
      notifyListeners();
    }
  }

  Future<void> stopCamera() async {
    final wasRunning = running;
    running = false;
    engine.reset();
    guardEngine.reset();
    frame = null;
    motion = const Motion();
    if (mode == ControlMode.motion) server.motion(tracked: false, calibrated: false, x: 0);
    if (wasRunning) {
      try {
        await _camera.invokeMethod<void>('stop');
      } catch (_) {}
    }
    notifyListeners();
  }

  Future<void> _restartCamera() async {
    if (starting) return;
    final wasRunning = running;
    if (wasRunning) await stopCamera();
    if (wasRunning) await startCamera();
  }

  void calibrate() {
    engine.reset();
    guardEngine.reset();
    motion = const Motion();
    calibrationAt = _clock.elapsedMilliseconds + 5000;
    _lastFrame = _clock.elapsedMilliseconds;
    server.motion(tracked: false, calibrated: false, x: 0);
    notifyListeners();
  }

  Future<void> setFront(bool value) async {
    if (value == front) return;
    front = value;
    engine.mirror = true;
    notifyListeners();
    await _restartCamera();
  }

  Future<void> setGpu(bool value) async {
    if (value == gpu) return;
    gpu = value;
    notifyListeners();
    await _restartCamera();
  }

  Future<void> setCameraWidth(int value) async {
    if (starting || value == cameraWidth || ![320, 480, 640].contains(value)) return;
    cameraWidth = value; perf = {}; notifyListeners();
    await _restartCamera();
  }
  Future<void> setCameraPreview(bool value) async {
    if (starting || value == cameraPreview) return;
    cameraPreview = value; perf = {}; notifyListeners();
    await _restartCamera();
  }
  Future<void> setVideoMode(bool value) async {
    if (starting || value == videoMode) return;
    videoMode = value; perf = {}; notifyListeners();
    await _restartCamera();
  }
  Future<void> setFixedFps(bool value) async {
    if (starting || value == fixedFps) return;
    fixedFps = value; perf = {}; notifyListeners();
    await _restartCamera();
  }

  void setRightHand(bool value) {
    engine.rightHand = value;
    if (running) calibrate();
    notifyListeners();
  }

  void setDepth(bool value) {
    engine.depth = value;
    notifyListeners();
  }

  void setMovementSensitivity(double v) {
    engine.movementSensitivity = v;
    notifyListeners();
  }

  void setSwingSensitivity(double v) {
    engine.swingSensitivity = v;
    notifyListeners();
  }

  // ---------------------------------------------------------------- Touch control

  void enterTouch() {
    if (mode == ControlMode.motion) unawaited(leaveMotion());
    mode = ControlMode.touch;
    touchX = 0;
    touchZ = 0;
    touchGuard = false;
    swings = 0;
    _startTouchStream();
    notifyListeners();
  }

  void leaveTouch() {
    _touchTimer?.cancel();
    _touchTimer = null;
    touchGuard = false;
    if (mode == ControlMode.touch) {
      mode = ControlMode.none;
      server.motion(tracked: false, calibrated: false, x: 0);
    }
    notifyListeners();
  }

  // The display marks input stale after 700 ms of silence, so touch state is resent continuously.
  void _startTouchStream() {
    _touchTimer?.cancel();
    _touchTimer = Timer.periodic(const Duration(milliseconds: 50), (_) => _sendTouch());
    _sendTouch();
  }

  double? get _touchDepth => game.hasDepth ? touchZ : null;

  void _sendTouch() => server.motion(tracked: true, calibrated: true, x: touchX, z: _touchDepth, guard: touchGuard);

  void setTouchPosition(double x, double z) {
    touchX = x;
    touchZ = z;
    _sendTouch();
  }

  void setTouchGuard(bool value) {
    if (value == touchGuard) return;
    touchGuard = value;
    _sendTouch();
  }

  void touchAction({double power = .7}) {
    if (mode != ControlMode.touch) return;
    swings++;
    server.motion(tracked: true, calibrated: true, x: touchX, z: _touchDepth, swing: power, guard: touchGuard);
    notifyListeners();
  }

  // ---------------------------------------------------------------- Lifecycle

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.detached) {
      if (mode == ControlMode.touch) {
        _touchTimer?.cancel();
        _touchTimer = null;
      }
      running = false;
      engine.reset();
      guardEngine.reset();
      motion = const Motion();
      server.motion(tracked: false, calibrated: false, x: 0);
      notifyListeners();
    } else if (state == AppLifecycleState.resumed) {
      if (mode == ControlMode.touch && _touchTimer == null) _startTouchStream();
      if (mode == ControlMode.motion && previewReady && !running) startCamera();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _watchdog?.cancel();
    _touchTimer?.cancel();
    _sub?.cancel();
    server.removeListener(notifyListeners);
    unawaited(server.stop());
    super.dispose();
  }
}
