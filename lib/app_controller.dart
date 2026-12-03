import 'dart:async';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'display_server.dart';
import 'cast/cast.dart';
import 'cast/cast_discovery.dart';
import 'cast/cast_session_io.dart';
import 'cast/cast_store.dart';
import 'duel_tracker.dart';
import 'games.dart';
import 'guard_engine.dart';
import 'motion/motion_profile.dart';
import 'pose_engine.dart';

enum ControlMode { none, motion, touch }

/// App-wide state: the TV display server plus whichever input source is active.
/// Only one source (camera motion or touch) drives the display at a time.
class AppController extends ChangeNotifier with WidgetsBindingObserver {
  static const _camera = MethodChannel('smash/camera'), _events = EventChannel('smash/pose');

  final engine = PoseEngine(), guardEngine = GuardEngine(), server = DisplayServer();

  /// Same-camera duel (Little Knights): a second person tracked by the same phone controls player 2.
  final engine2 = PoseEngine(), guardEngine2 = GuardEngine(), duelTracker = DuelTracker();
  static const duelGames = {'fight'};
  bool duel = false;
  bool get supportsDuel => duelGames.contains(server.game);
  bool get duelActive => duel && supportsDuel;
  Motion motion2 = const Motion();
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
      if (mode == ControlMode.motion && running && _clock.elapsedMilliseconds - _lastFrame > 450 && (motion.tracked || motion2.tracked)) {
        engine.lost();
        guardEngine.reset();
        engine2.lost();
        guardEngine2.reset();
        motion = Motion(calibrated: engine.calibrated);
        motion2 = Motion(calibrated: engine2.calibrated);
        _sendIdle(calibrated: engine.calibrated, calibrated2: engine2.calibrated);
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
    // Per-game recognition shared with the Windows app (lib/motion/motion_profile.dart).
    MotionProfile.forGame(game.id, assisted: assisted).applyTo(engine);
    // Two-person tracking drops a player for a frame or two at a time and each person is smaller in
    // the frame (noisier): hold positions through drop-outs and smooth movement a little more.
    engine.holdMs = duelActive ? duelHoldMs : 0;
    engine.smoothing = duelActive ? .10 : .055;
    _syncEngine2();
  }

  static const duelHoldMs = 450;

  // Player 2 shares player 1's settings. Two people cannot share one sword-hand choice, so a duel
  // accepts slashes from either arm.
  void _syncEngine2() {
    engine2
      ..requirePosition = engine.requirePosition
      ..anyHand = engine.anyHand || duelActive
      ..fastConfirm = engine.fastConfirm
      ..anyDirection = engine.anyDirection
      ..rearmMs = engine.rearmMs
      ..holdMs = engine.holdMs
      ..smoothing = engine.smoothing
      ..rightHand = engine.rightHand
      ..mirror = engine.mirror
      ..depth = engine.depth
      ..movementSensitivity = engine.movementSensitivity
      ..swingSensitivity = engine.swingSensitivity;
    duelTracker.mirror = engine.mirror;
  }

  /// No tracked body. In a duel player 2's slot stays present, so the TV keeps CPU control off.
  void _sendIdle({bool calibrated = false, bool calibrated2 = false}) => server.motion(
      tracked: false, calibrated: calibrated, x: 0,
      p2: duelActive ? (tracked: false, calibrated: calibrated2, x: 0.0, swing: null, swingAge: 0, guard: false) : null);

  int get _poseCount => duelActive ? 2 : 1;

  /// Track two people with the one camera so a second player controls the other knight.
  Future<void> setDuel(bool value) async {
    if (value == duel) return;
    final before = _poseCount;
    duel = value;
    _configureEngine();
    notifyListeners();
    if (_poseCount != before) await _restartCamera();
    if (!running) _sendIdle();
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
    engine2.lost();
    guardEngine2.reset();
    swings = 0;
    touchX = 0;
    touchZ = 0;
    touchGuard = false;
    final poses = _poseCount;
    server.selectGame(id);
    final before = engine.requirePosition;
    _configureEngine();
    // Duels are Little Knights only: switching game changes how many people the camera tracks.
    if (running && _poseCount != poses) {
      unawaited(_restartCamera());
    } else if (running && engine.requirePosition != before) {
      calibrate();
    }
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
  bool get live => motion.calibrated && motion.tracked && (!duelActive || (motion2.calibrated && motion2.tracked));

  String get motionStatus {
    if (starting) return 'Starting camera…';
    if (!running) return error.isNotEmpty ? 'Camera stopped' : 'Camera off';
    final left = calibrationSecondsLeft;
    if (left > 0) return duelActive ? 'Both players into position · ${left}s' : 'Get into position · ${left}s';
    if (duelActive) {
      String player(Motion m) => !m.tracked ? 'step into frame' : !m.calibrated ? 'hold still ${(m.progress * 100).round()}%' : 'ready';
      if (!live) return 'Left: ${player(motion)} · Right: ${player(motion2)}';
      return server.connected ? 'Both live · duel on TV' : 'Both calibrated · connect your TV';
    }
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
        final duelling = duelActive;
        final split = duelling ? duelTracker.split(f) : null;
        final f1 = split?[0] ?? f;
        motion = engine.update(f1, allowCalibration: now >= calibrationAt);
        frame = f;
        void count(Motion m) {
          if (m.swing == null) return;
          swings++;
          lastSwingLag = m.swingLagMs;
          lastSwingDetect = m.swingDetectMs;
          swingDetectAvg = swingDetectAvg == 0 ? lastSwingDetect.toDouble() : swingDetectAvg * .8 + lastSwingDetect * .2;
        }
        count(motion);
        // While a player's position is held through a tracking drop-out, keep their shield as it was.
        final guard = _guard1 = game.hasGuard &&
            (engine.holding ? _guard1 : guardEngine.update(f1, rightHand: engine.rightHand, tracked: motion.tracked && motion.calibrated));
        ({bool tracked, bool calibrated, double x, double? swing, int swingAge, bool guard})? p2;
        if (split != null) {
          motion2 = engine2.update(split[1], allowCalibration: now >= calibrationAt);
          count(motion2);
          final guard2 = _guard2 = engine2.holding
              ? _guard2
              : guardEngine2.update(split[1], rightHand: engine2.rightHand, tracked: motion2.tracked && motion2.calibrated);
          p2 = (tracked: motion2.tracked, calibrated: motion2.calibrated, x: motion2.x, swing: motion2.swing,
              swingAge: motion2.swingLagMs + (_clock.elapsedMilliseconds - now), guard: guard2);
        }
        server.motion(
            tracked: motion.tracked,
            calibrated: motion.calibrated,
            x: motion.x,
            z: game.hasDepth && engine.depth ? motion.z : null,
            swing: motion.swing,
            swingAge: motion.swingLagMs + (_clock.elapsedMilliseconds - now),
            guard: guard,
            p2: p2);
        if (now - _lastUi >= 80 || motion.swing != null || motion2.swing != null) {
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
        _resetPlayers();
        if (mode == ControlMode.motion) _sendIdle();
        notifyListeners();
        break;
    }
  }

  bool _guard1 = false, _guard2 = false;

  void _resetPlayers() {
    _guard1 = _guard2 = false;
    engine.reset();
    guardEngine.reset();
    engine2.reset();
    guardEngine2.reset();
    duelTracker.reset();
    motion = const Motion();
    motion2 = const Motion();
  }

  Future<void> startCamera() async {
    if (starting || !previewReady) return;
    starting = true;
    error = '';
    notifyListeners();
    try {
      perf = {};
      delegate = await _camera.invokeMethod<String>('start', {'front': front, 'gpu': gpu, 'width': cameraWidth, 'preview': cameraPreview, 'video': videoMode, 'fixedFps': fixedFps, 'poses': _poseCount}) ?? 'CPU';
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
    _resetPlayers();
    frame = null;
    if (mode == ControlMode.motion) _sendIdle();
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
    _resetPlayers();
    // Family play has no position baseline to capture, only a moment to step back from the phone.
    calibrationAt = _clock.elapsedMilliseconds + (assisted ? 1500 : 5000);
    _lastFrame = _clock.elapsedMilliseconds;
    _sendIdle();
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
    _syncEngine2();
    if (running) calibrate();
    notifyListeners();
  }

  void setDepth(bool value) {
    engine.depth = value;
    _syncEngine2();
    notifyListeners();
  }

  void setMovementSensitivity(double v) {
    engine.movementSensitivity = v;
    _syncEngine2();
    notifyListeners();
  }

  void setSwingSensitivity(double v) {
    engine.swingSensitivity = v;
    _syncEngine2();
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
      _resetPlayers();
      if (mode == ControlMode.touch) {
        server.motion(tracked: false, calibrated: false, x: 0);
      } else {
        _sendIdle();
      }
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
