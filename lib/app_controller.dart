import 'dart:async';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'display_server.dart';
import 'cast/cast.dart';
import 'cast/cast_discovery.dart';
import 'cast/cast_session_io.dart';
import 'cast/cast_store.dart';
import 'games.dart';
import 'guard_engine.dart';
import 'pose_engine.dart';

enum ControlMode { none, motion, touch }

/// App-wide state: the TV display server plus whichever input source is active.
/// Only one source (camera motion or touch) drives the display at a time.
class AppController extends ChangeNotifier with WidgetsBindingObserver {
  static const _camera = MethodChannel('smash/camera'), _events = EventChannel('smash/pose');

  final engine = PoseEngine(), guardEngine = GuardEngine(), server = DisplayServer();
  final _castStore = CastSessionStore();
  late final IoCastController cast = IoCastController(feed: server, discovery: PlatformCastDiscovery(), store: _castStore);
  Future<void> _recoverCast() async {
    await _castStore.load();
    if (!_disposed && cast.status == CastStatus.idle && !server.browserConnected) await cast.recoverLastSession();
  }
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
        'Prep ${v('prepMs')} ms | inference ${v('inferenceMs')} ms | p95 ${v('p95Ms')} ms | busy drops ${perf['busyDrops'] ?? '—'} | errors ${perf['errors'] ?? '—'} | TV RTT ${server.displayRtt ?? '—'} ms\n'
        'Sensor→analyzer ${v('sensorMs')} ms | capture→result ${v('ageMs')} ms | swing confirm avg ${swingDetectAvg.round()} ms | last swing pipeline $lastSwingLag ms';
  }
  Motion motion = const Motion();
  PoseFrame? frame;

  // Touch
  double touchX = 0, touchZ = 0;
  bool touchGuard = false;

  int swings = 0;

  // Tennis play style: 'family' (automatic positioning, assisted timing, upper-body calibration)
  // or 'advanced' (manual movement and racket timing). Level is the CPU difficulty: easy/normal/hard.
  String tennisStyle = 'family', tennisLevel = 'easy';
  static const tennisLevels = ['easy', 'normal', 'hard'];
  int bowlingPlayers = 1;
  int bowlingFrames = 3;
  final bowlingModes = ['little','little','family','family'];
  final bowlingCharacters = ['muku','jemima','muku','jemima'];
  double bowlingAim = -.009, bowlingPower = .72, bowlingHook = 0;
  void setBowlingOptions({int? players, int? frames, String? difficulty, int? player, String? character}) {
    if (players != null) bowlingPlayers = players.clamp(1, 4).toInt();
    if (frames == 3 || frames == 10) bowlingFrames = frames!;
    if (player != null && player >= 0 && player < 4 && difficulty != null && ['little','family','pro'].contains(difficulty)) bowlingModes[player] = difficulty;
    if (player != null && player >= 0 && player < 4 && ['muku','jemima'].contains(character)) bowlingCharacters[player] = character!;
    server.setOptions('bowling', {'players':bowlingPlayers,'modes':List.of(bowlingModes),'characters':List.of(bowlingCharacters),'frames':bowlingFrames});
    notifyListeners();
  }
  Map<String,double>? get _bowlingInput => game.id == 'bowling' ? {'x':touchX,'angle':bowlingAim,'power':bowlingPower,'spin':bowlingHook} : null;
  void setBowlingAim({double? angle, double? power, double? hook}) {
    if(angle!=null) bowlingAim=angle;
    if(power!=null) bowlingPower=power;
    if(hook!=null) bowlingHook=hook;
    if(mode==ControlMode.touch) _sendTouch();
    notifyListeners();
  }

  /// True when the current game is played in its assisted Family style.
  bool get assisted => game.hasPlayStyles && tennisStyle == 'family';
  String get motionHint => game.hasPlayStyles && !assisted ? game.manualMotionHint! : game.motionHint;
  String get touchHint => game.hasPlayStyles && !assisted ? game.manualTouchHint! : game.touchHint;

  // Swing diagnostics: phone-side detection delay and pipeline age of the last swing.
  int lastSwingLag = 0, lastSwingDetect = 0;
  double swingDetectAvg = 0;

  AppController() {
    WidgetsBinding.instance.addObserver(this);
    server.addListener(notifyListeners);
    cast.addListener(notifyListeners);
    if (castAppId.isNotEmpty) unawaited(_recoverCast());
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
    _configureEngine();
    server.setOptions('tennis', _tennisOptions);
    setBowlingOptions();
    startServer();
  }

  Map<String, Object> get _tennisOptions => {'style': tennisStyle, 'level': tennisLevel};

  // Family play needs only the upper body and accepts either arm; Advanced keeps full-body position play.
  // Little Knights accepts sword slashes in any direction and repeated swings without a pause.
  void _configureEngine() {
    final fight = game.hasGuard;
    engine.requirePosition = !assisted;
    engine.anyHand = assisted;
    engine.fastConfirm = assisted || fight || game.id == 'bowling';
    engine.anyDirection = fight || game.id == 'bowling';
    engine.rearmMs = assisted ? 900 : fight || game.id == 'bowling' ? 600 : null;
  }

  void setTennisStyle(String style) {
    if (!['family', 'advanced'].contains(style) || style == tennisStyle) return;
    tennisStyle = style;
    _configureEngine();
    server.setOptions('tennis', _tennisOptions);
    if (running) calibrate();
    notifyListeners();
  }

  void setTennisLevel(String level) {
    if (!tennisLevels.contains(level) || level == tennisLevel) return;
    tennisLevel = level;
    server.setOptions('tennis', _tennisOptions);
    notifyListeners();
  }

  GameInfo get game => gameById(server.game);

  // ---------------------------------------------------------------- Display server

  Future<void> startServer() async {
    if (serverStarting) return;
    serverStarting = true;
    serverError = '';
    notifyListeners();
    try {
      await server.start();
    } catch (e) {
      serverError = 'Could not start the TV connection: $e';
    } finally {
      serverStarting = false;
      notifyListeners();
    }
  }

  /// Until a game is selected the TV shows a waiting screen.
  void selectGame(String id) {
    if (server.gameSelected && id == server.game) return;
    engine.lost();
    guardEngine.reset();
    swings = 0;
    touchX = 0;
    touchZ = 0;
    touchGuard = false;
    server.selectGame(id);
    final before = engine.requirePosition;
    _configureEngine();
    if (running && engine.requirePosition != before) calibrate();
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

  // Starting to play counts as choosing the game shown on the phone, so the TV never stays on its waiting screen.
  void _ensureGameSelected() {
    if (!server.gameSelected) selectGame(server.game);
  }

  void enterMotion() {
    if (mode == ControlMode.touch) leaveTouch();
    _ensureGameSelected();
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
    if (!motion.tracked) return engine.requirePosition ? 'Show both shoulders and hips' : 'Face the camera · show your shoulders';
    if (!motion.calibrated) return engine.requirePosition ? 'Hold still · ${(motion.progress * 100).round()}%' : 'Found you…';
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
        if (motion.swing != null) {
          swings++;
          lastSwingLag = motion.swingLagMs;
          lastSwingDetect = motion.swingDetectMs;
          swingDetectAvg = swingDetectAvg == 0 ? lastSwingDetect.toDouble() : swingDetectAvg * .8 + lastSwingDetect * .2;
        }
        final guard = game.hasGuard &&
            guardEngine.update(f, rightHand: engine.rightHand, tracked: motion.tracked && motion.calibrated);
        server.motion(
            tracked: motion.tracked,
            calibrated: motion.calibrated,
            x: motion.x,
            z: game.hasDepth && engine.depth ? motion.z : null,
            swing: motion.swing,
            swingAge: motion.swingLagMs + (_clock.elapsedMilliseconds - now),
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
    // Family play has no position baseline to capture, only a moment to step back from the phone.
    calibrationAt = _clock.elapsedMilliseconds + (assisted ? 1500 : 5000);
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
    _ensureGameSelected();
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

  void _sendTouch() => server.motion(tracked: true, calibrated: true, x: touchX, z: _touchDepth, guard: touchGuard, bowling: _bowlingInput);

  void setTouchPosition(double x, double z) {
    touchX = x;
    touchZ = z;
    _sendTouch();
    if(game.id == 'bowling') notifyListeners();
  }

  void setTouchGuard(bool value) {
    if (value == touchGuard) return;
    touchGuard = value;
    _sendTouch();
  }

  void touchAction({double power = .7, String stroke = 'auto'}) {
    if (mode != ControlMode.touch) return;
    swings++;
    server.motion(tracked: true, calibrated: true, x: touchX, z: _touchDepth, swing: game.id == 'bowling' ? bowlingPower : power, stroke: stroke, guard: touchGuard, bowling: _bowlingInput);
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
      unawaited(server.refreshSecure());
      if (castAppId.isNotEmpty) unawaited(cast.resumeFromBackground());
      if (mode == ControlMode.touch && _touchTimer == null) _startTouchStream();
      if (mode == ControlMode.motion && previewReady && !running) startCamera();
    }
  }

  // Async work (e.g. the display server starting) may finish after dispose; ignore its notifications.
  bool _disposed = false;
  @override
  void notifyListeners() {
    if (!_disposed) super.notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    WidgetsBinding.instance.removeObserver(this);
    _watchdog?.cancel();
    _touchTimer?.cancel();
    _sub?.cancel();
    cast.removeListener(notifyListeners);
    cast.dispose();
    server.removeListener(notifyListeners);
    unawaited(server.stop());
    super.dispose();
  }
}
