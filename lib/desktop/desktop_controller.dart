import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:ui' show Rect;

import 'package:flutter/foundation.dart';

import '../cast/cast.dart';
import '../cast/cast_discovery.dart';
import '../cast/cast_session_io.dart';
import '../cast/cast_store.dart';
import '../display_server.dart';
import '../display_tls.dart';
import '../pad_hub.dart';
import 'catalog.dart';
import 'desktop_settings.dart';
import 'platform/desktop_platform.dart';

enum EngineState { starting, ready, failed }

enum CameraState { off, starting, running, error, lost }

/// Where the embedded game view is shown.
enum ViewPlacement {
  /// Hidden behind Flutter (library, settings).
  hidden,

  /// Inside a rectangle reported by a [GameViewSlot] (camera setup, diagnostics).
  slot,

  /// Fills the window (gameplay).
  fill,
}

class CameraDevice {
  final String id, label;
  const CameraDevice(this.id, this.label);
}

/// Latest recognizer status from the pose pipeline (about 6 per second).
class TrackingStatus {
  final bool tracked, calibrated, guard, guardPending, stalled;
  final double progress, wristSpeed, threshold;
  final String move, guardDecision, moveReason, decision;
  final double? moveSignal, moveEntry;
  final int waiting;
  final Map<int, double> visibility;
  const TrackingStatus({
    this.tracked = false,
    this.calibrated = false,
    this.guard = false,
    this.guardPending = false,
    this.stalled = false,
    this.progress = 0,
    this.wristSpeed = 0,
    this.threshold = 2.4,
    this.move = 'neutral',
    this.guardDecision = '',
    this.moveReason = '',
    this.decision = '',
    this.moveSignal,
    this.moveEntry,
    this.waiting = 0,
    this.visibility = const {},
  });

  factory TrackingStatus.fromMessage(Map<String, dynamic> m) {
    double n(String k, [double f = 0]) => (m[k] as num?)?.toDouble() ?? f;
    final vis = <int, double>{};
    final raw = m['visibility'];
    if (raw is Map) {
      raw.forEach((k, v) {
        final i = int.tryParse('$k');
        if (i != null && v is num) vis[i] = v.toDouble();
      });
    }
    return TrackingStatus(
      tracked: m['tracked'] == true,
      calibrated: m['calibrated'] == true,
      guard: m['guard'] == true,
      guardPending: m['guardPending'] == true,
      stalled: m['stalled'] == true,
      progress: n('progress'),
      wristSpeed: n('wristSpeed'),
      threshold: n('threshold', 2.4),
      move: m['move'] as String? ?? 'neutral',
      guardDecision: m['guardDecision'] as String? ?? '',
      moveReason: m['moveReason'] as String? ?? '',
      decision: m['decision'] as String? ?? '',
      moveSignal: (m['moveSignal'] as num?)?.toDouble(),
      moveEntry: (m['moveEntry'] as num?)?.toDouble(),
      waiting: (m['waiting'] as num?)?.toInt() ?? 0,
      visibility: vis,
    );
  }

  /// Required upper-body joints for webcam combat play: nose, shoulders, elbows, wrists.
  static const upperBody = [0, 11, 12, 13, 14, 15, 16];
  bool visible(int joint) => (visibility[joint] ?? 0) >= .55;
  int get visibleUpperBody => upperBody.where(visible).length;
}

/// One second of pipeline performance, as reported by the game page.
class PerfSample {
  final DateTime at;
  final double poseFps,
      inferMs,
      inferP95,
      recognitionMs,
      maxGapMs,
      renderFps,
      worstFrameMs;
  final int longFrames;
  final double? deliverMs, attackMs, heapMb;
  final String delegate, pipeline;
  final int width, height;
  const PerfSample({
    required this.at,
    required this.poseFps,
    required this.inferMs,
    required this.inferP95,
    required this.recognitionMs,
    required this.maxGapMs,
    required this.renderFps,
    required this.worstFrameMs,
    required this.longFrames,
    required this.delegate,
    required this.pipeline,
    required this.width,
    required this.height,
    this.deliverMs,
    this.attackMs,
    this.heapMb,
  });

  factory PerfSample.fromMessage(Map<String, dynamic> m) {
    final p = (m['pose'] as Map?) ?? const {},
        r = (m['render'] as Map?) ?? const {},
        l = (m['latency'] as Map?) ?? const {};
    double n(Map map, String k) => (map[k] as num?)?.toDouble() ?? 0;
    return PerfSample(
      at: DateTime.now(),
      poseFps: n(p, 'poseFps'),
      inferMs: n(p, 'inferMs'),
      inferP95: n(p, 'inferP95'),
      recognitionMs: n(p, 'recognitionMs'),
      maxGapMs: n(p, 'maxGapMs'),
      renderFps: n(r, 'fps'),
      worstFrameMs: n(r, 'worstMs'),
      longFrames: (r['longFrames'] as num?)?.toInt() ?? 0,
      delegate: p['delegate'] as String? ?? '—',
      pipeline: p['pipeline'] as String? ?? 'sync',
      width: (p['width'] as num?)?.toInt() ?? 0,
      height: (p['height'] as num?)?.toInt() ?? 0,
      deliverMs: (l['deliverMs'] as num?)?.toDouble(),
      attackMs: (l['attackMs'] as num?)?.toDouble(),
      heapMb: (l['heapMb'] as num?)?.toDouble(),
    );
  }
}

class GestureCounts {
  int attacks = 0, blocked = 0, shields = 0, advances = 0, retreats = 0;
  void clear() => attacks = blocked = shields = advances = retreats = 0;
}

class LogEntry {
  final DateTime at;
  final String text;
  const LogEntry(this.at, this.text);
}

/// State for the Windows desktop app. All platform access goes through [DesktopPlatform]; game
/// rules, assets and recognizers are the ones the phone app uses.
class DesktopController extends ChangeNotifier {
  final DesktopPlatform platform;
  final SettingsStore store;
  final DesktopSettings settings;
  StreamSubscription<PlatformEvent>? _sub;
  Timer? _saveTimer;

  /// Developer option (`--perf-log=FILE`): appends one JSON line per second of pipeline performance.
  final String? perfLogPath;
  IOSink? _perfLog;

  /// Developer practice mode (`--practice`): no damage, no round clock, passive opponent.
  final bool practice;

  /// Port of the local server for the TV and phone controllers (tests use 0 for any free port).
  final int serverPort;

  DesktopController({
    required this.platform,
    required this.store,
    this.perfLogPath,
    this.practice = false,
    this.serverPort = 8787,
  }) : settings = store.load() {
    if (perfLogPath != null)
      _perfLog = File(perfLogPath!).openWrite(mode: FileMode.append);
    selected = desktopGameById(settings.lastGame);
    _sub = platform.events.listen(_onPlatform);
    _initPhones();
  }

  // ---------------------------------------------------------------- State
  EngineState engine = EngineState.starting;
  String engineError = '', engineErrorCode = '';
  bool hostReady = false;
  String modelState = 'loading', delegate = '—';
  CameraState camera = CameraState.off;
  String cameraLabel = '', cameraError = '', cameraErrorCode = '';
  int cameraWidth = 0, cameraHeight = 0;
  List<CameraDevice> devices = const [];
  TrackingStatus status = const TrackingStatus();
  final counts = GestureCounts();

  /// Increments on each recognised gesture, so widgets can flash without polling.
  int attackPulse = 0, blockPulse = 0, shieldPulse = 0;
  final perf = <PerfSample>[];
  final log = <LogEntry>[];
  late DesktopGame selected;

  /// The game being played, or null in the menus.
  DesktopGame? playing;
  bool paused = false, gameReady = false;
  bool fullscreen = false, _fullscreenForGame = false;
  DisplayInfo? playingOn;
  List<DisplayInfo> displays = const [];
  ViewPlacement placement = ViewPlacement.hidden;
  Rect? _slot;
  bool _cameraWanted = false, _suspended = false;

  bool get cameraReady => camera == CameraState.running;
  PerfSample? get latestPerf => perf.isEmpty ? null : perf.last;

  // ---------------------------------------------------------------- Startup
  Future<void> start() async {
    engine = EngineState.starting;
    notifyListeners();
    final query = settings.pipeline == 'worker' ? '?pipeline=worker' : '';
    final result = await platform.createView(
      'desktop/play.html$query',
      developer: kDebugMode || settings.developer,
    );
    if (!result.ok) {
      engine = EngineState.failed;
      engineErrorCode = result.code;
      engineError = result.message;
      _log('Game view failed: ${result.code} ${result.message}');
    } else {
      engine = EngineState.ready;
    }
    unawaited(refreshDisplays());
    _syncPhones();
    notifyListeners();
  }

  Future<void> retryEngine() => start();

  // ---------------------------------------------------------------- Page protocol
  void _onPlatform(PlatformEvent e) {
    switch (e) {
      case ViewMessage(:final message):
        _onPage(message);
      case ViewCrashed(:final kind):
        _log('Game view process ended ($kind); reloading');
        hostReady = false;
        camera = CameraState.off;
        if (playing != null) unawaited(exitGame());
        unawaited(start());
      case FullscreenChanged(:final fullscreen):
        this.fullscreen = fullscreen;
        notifyListeners();
      case MinimizedChanged(:final minimized):
        // Phones keep working with the window minimised; only the webcam needs it open.
        if (minimized &&
            playing != null &&
            playingOn == null &&
            (p1Camera || !castPlaying)) {
          // Casting too: a minimised window stops the camera page, so tracking would stop anyway.
          setPaused(
            true,
            reason: castPlaying
                ? 'Paused: keep Motion Games open on this computer while casting; it tracks your movement.'
                : 'Paused while the window was minimised.',
          );
        }
      case DisplaysChanged():
        unawaited(refreshDisplays());
      case GameWindowClosed():
        playingOn = null;
        if (playing != null) unawaited(exitGame());
      case PowerChanged(:final suspended):
        _onPower(suspended);
    }
  }

  void _onPage(Map<String, dynamic> m) {
    switch (m['type']) {
      case 'hostReady':
        hostReady = true;
        _sendConfig();
        _post({'type': 'devices'});
        if (_cameraWanted) _startCameraNow();
        if (playing != null) _sendPlay(playing!);
      case 'model':
        modelState = m['state'] as String? ?? 'loading';
        delegate = m['delegate'] as String? ?? delegate;
        if (modelState == 'error') _log('Pose model error: ${m['message']}');
        if (modelState == 'ready')
          _log(
            'Pose model ready · ${m['delegate']} · ${m['pipeline'] ?? 'sync'} · ${m['loadMs']} ms',
          );
      case 'devices':
        devices = [
          for (final d in (m['devices'] as List? ?? const []))
            if (d is Map)
              CameraDevice(
                d['id'] as String? ?? '',
                d['label'] as String? ?? 'Camera',
              ),
        ];
      case 'camera':
        _onCamera(m);
      case 'status':
        status = TrackingStatus.fromMessage(m);
      case 'event':
        _onGestureEvent(m);
        _perfLog?.writeln(
          jsonEncode({
            't': DateTime.now().toIso8601String(),
            'event': m['kind'],
            ...m,
          }),
        );
      case 'perf':
        perf.add(PerfSample.fromMessage(m));
        _perfLog?.writeln(
          jsonEncode({
            't': DateTime.now().toIso8601String(),
            'playing': playing?.id,
            'tracked': status.tracked,
            ...m,
          }),
        );
        if (perf.length > 1800) perf.removeAt(0);
      case 'tv':
        if (m['packet'] case final Map<String, dynamic> p) _relayToTv(p);
        return; // ~30 per second; nothing on screen depends on them.
      case 'mirror':
        if (mirrorPlaying && m['data'] is Map)
          _tv?.mirror(Map<String, dynamic>.from(m['data'] as Map));
        return; // ~30 per second.
      case 'telemetry':
        _onTelemetry(m['data']);
        return;
      case 'golfState':
        if (playing?.id == 'golf' && m['state'] is Map) {
          _localGolfState = Map<String, dynamic>.from(m['state'] as Map);
          _pushPadState();
        }
        return;
      case 'bowlingState':
        final raw = m['state'];
        if (raw is Map && playing?.id == 'bowling') {
          _localBowlingPhase = raw['phase'] as String? ?? 'idle';
          _localBowlingMode =
              const ['little', 'family', 'pro'].contains(raw['mode'])
              ? raw['mode'] as String
              : 'family';
          _localBowlingEpoch = (raw['epoch'] as num?)?.toInt() ?? -1;
          _localBowlingPlayer = ((raw['player'] as num?)?.toInt() ?? 0)
              .clamp(0, 3)
              .toInt();
          _localBowlingMatchEpoch = (raw['matchEpoch'] as num?)?.toInt() ?? -1;
          _localBowlingTurnEpoch =
              (raw['turnEpoch'] as num?)?.toInt() ?? _localBowlingEpoch;
          _localBowlingReady =
              raw['ready'] == true && _localBowlingPhase == 'aim' && !paused;
          _pushPadState();
        }
        return;
      case 'gameReady':
        gameReady = true;
        _log('Game ready: ${m['game']}');
      case 'paused':
        paused = m['paused'] == true;
        // Resuming without the TV that showed Player 2's view is the explicit choice to carry on here.
        if (!paused && mirrorPlaying && !tvReady) _leaveMirror();
        if (mirrorPlaying) _tv?.pause(paused);
      case 'resetSession':
        unawaited(resetSession());
      case 'exit':
        unawaited(exitGame());
      case 'toggleFullscreen':
        unawaited(toggleFullscreen());
      case 'error':
        _log('Error (${m['stage']}): ${m['message']}');
      case 'log':
        _log('${m['message']}');
    }
    notifyListeners();
  }

  void _onCamera(Map<String, dynamic> m) {
    final state = m['state'];
    switch (state) {
      case 'starting':
        camera = CameraState.starting;
      case 'running':
        camera = CameraState.running;
        cameraLabel = m['label'] as String? ?? '';
        cameraWidth = (m['width'] as num?)?.toInt() ?? 0;
        cameraHeight = (m['height'] as num?)?.toInt() ?? 0;
        cameraError = '';
        final id = m['id'] as String?;
        if (id != null && id != settings.cameraId) {
          settings.cameraId = id;
          _save();
        }
        _log('Camera running: $cameraLabel ${cameraWidth}x$cameraHeight');
      case 'stopped':
        camera = CameraState.off;
      case 'lost':
        camera = CameraState.lost;
        cameraError = m['message'] as String? ?? 'Camera disconnected.';
        _log('Camera lost: $cameraError');
      case 'error':
        camera = CameraState.error;
        cameraError = m['message'] as String? ?? 'Camera error.';
        cameraErrorCode = m['code'] as String? ?? 'error';
        _log('Camera error ($cameraErrorCode): $cameraError');
    }
  }

  void _onGestureEvent(Map<String, dynamic> m) {
    switch (m['kind']) {
      case 'attack':
        counts.attacks++;
        attackPulse++;
        _log(
          'Attack · power ${(((m['power'] as num?) ?? 0) * 100).round()}% · confirmed in ${m['detectMs']} ms',
        );
      case 'blocked':
        counts.blocked++;
        blockPulse++;
        _log('Attack held back · shield raised');
      case 'shield':
        counts.shields++;
        shieldPulse++;
        _log('Shield raised');
      case 'shieldDown':
        _log('Shield lowered');
      case 'advance':
        counts.advances++;
        _log('Advance');
      case 'retreat':
        counts.retreats++;
        _log('Retreat');
      case 'neutral':
        _log('Movement stopped');
      case 'tracked':
        _log('Player found');
      case 'lost':
        _log('Player out of view');
      case 'calibrated':
        _log('Calibrated');
    }
  }

  void _log(String text) {
    log.add(LogEntry(DateTime.now(), text));
    if (log.length > 300) log.removeAt(0);
    _perfLog?.writeln(
      jsonEncode({'t': DateTime.now().toIso8601String(), 'log': text}),
    );
  }

  void _post(Map<String, Object?> m) {
    if (engine == EngineState.ready) unawaited(platform.post(m));
  }

  Map<String, Object?> get _motionSettings {
    final g = playing ?? selected;
    return {
      'game': g.id,
      'assisted': g.id == 'tennis' && settings.tennisStyle == 'family',
      'rightHand': settings.rightHand,
      'swingSensitivity': settings.swingSensitivity,
      'movementSensitivity': settings.movementSensitivity,
      'movementControl': settings.movementControl,
      'relativeMode': settings.relativeMode,
      'suppressMovement': settings.suppressMovement,
      // No camera picture-in-picture when Player 1 plays from a phone: the webcam is off.
      'pip': settings.showPip && !usesPhone(g, 0),
      'skeleton': settings.showSkeleton,
      'diagnostics': settings.developer,
      'music': settings.music,
      'effects': settings.effects,
      'pauseOnBlur': settings.pauseOnBlur,
    };
  }

  void _sendConfig() =>
      _post({'type': 'configure', 'settings': _motionSettings});

  /// Query passed to the game page: render scale, antialiasing and frame cap per quality preset.
  String get _graphicsQuery => switch (settings.graphics) {
    GraphicsQuality.high => '',
    GraphicsQuality.balanced => 'scale=0.85',
    GraphicsQuality.low => 'scale=0.6&aa=0',
  };

  Map<String, Object?> _options(DesktopGame g) => switch (g.id) {
    // A phone Player 1 cannot position the player by hand, so plays Family.
    'tennis' => {
      'style': usesPhone(g, 0) ? 'family' : settings.tennisStyle,
      'level': settings.tennisLevel,
      if (mirrorPlaying) 'mirror': true,
    },
    'fight' =>
      practice ? {'cpu': false, 'practice': true} : {'cpu': settings.fightCpu},
    // Every bowler plays the chosen mode; the two bowlers alternate, starting with Player 1's pick.
    'bowling' => {
      'players': settings.bowlingPlayers,
      'frames': settings.bowlingFrames,
      'modes': List.filled(settings.bowlingPlayers, settings.bowlingMode),
      'characters': [
        for (var i = 0; i < settings.bowlingPlayers; i++)
          DesktopSettings.bowlingCharacters[(DesktopSettings.bowlingCharacters
                      .indexOf(settings.bowlingCharacter) +
                  i) %
              2],
      ],
      // The bowlers on screen throw with the same hand the camera watches.
      'hand': settings.rightHand ? 'right' : 'left',
    },
    _ => const {},
  };

  // ---------------------------------------------------------------- View placement
  /// Called by [GameViewSlot] with its rectangle in physical pixels.
  void setSlot(Rect? rect) {
    _slot = rect;
    if (placement == ViewPlacement.slot) _applyPlacement();
  }

  void _setPlacement(ViewPlacement p, {String? view}) {
    placement = p;
    if (view != null) _post({'type': 'view', 'view': view});
    _applyPlacement();
    notifyListeners();
  }

  void _applyPlacement() {
    if (engine != EngineState.ready) return;
    switch (placement) {
      case ViewPlacement.hidden:
        unawaited(platform.setViewBounds(rect: Rect.zero, visible: false));
        unawaited(platform.focusFlutter());
      case ViewPlacement.slot:
        final r = _slot;
        unawaited(
          platform.setViewBounds(
            rect: r ?? Rect.zero,
            visible: r != null && !r.isEmpty,
          ),
        );
      case ViewPlacement.fill:
        unawaited(
          platform
              .setViewBounds(rect: Rect.zero, visible: true, fill: true)
              .then((_) => platform.focusView()),
        );
    }
  }

  // ---------------------------------------------------------------- Camera
  void _startCameraNow() => _post({
    'type': 'camera',
    'action': 'start',
    'deviceId': settings.cameraId,
  });

  void startCamera() {
    _cameraWanted = true;
    if (camera != CameraState.running && camera != CameraState.starting)
      _startCameraNow();
  }

  void stopCamera() {
    _cameraWanted = false;
    _post({'type': 'camera', 'action': 'stop'});
  }

  void selectCamera(String id) {
    settings.cameraId = id;
    _save();
    _cameraWanted = true;
    _post({'type': 'camera', 'action': 'start', 'deviceId': id});
    notifyListeners();
  }

  void refreshDevices() => _post({'type': 'devices'});

  void calibrate({int delayMs = 800}) {
    counts.clear();
    _post({'type': 'calibrate', 'delayMs': delayMs});
    notifyListeners();
  }

  void clearCounts() {
    counts.clear();
    notifyListeners();
  }

  // ---------------------------------------------------------------- Screens using the camera
  /// Camera setup and diagnostics show the live preview inside a [GameViewSlot].
  void enterCameraView() {
    _setPlacement(ViewPlacement.slot, view: 'setup');
    _sendConfig();
    startCamera();
  }

  void leaveCameraView() {
    if (playing != null) return;
    _setPlacement(ViewPlacement.hidden, view: 'idle');
    stopCamera();
  }

  // ---------------------------------------------------------------- Library and sessions
  void select(DesktopGame g) {
    if (selected == g) return;
    selected = g;
    settings.lastGame = g.id;
    _save();
    _sendConfig();
    _syncPhones();
    notifyListeners();
  }

  void _sendPlay(DesktopGame g) {
    _post({
      'type': 'play',
      'game': g.id,
      'options': _options(g),
      'settings': _motionSettings,
      'depth':
          g.id == 'tennis' &&
          settings.tennisStyle == 'advanced' &&
          !usesPhone(g, 0),
      'quality': _graphicsQuery,
      'calibrateMs': usesPhone(g, 0) ? 0 : 3000,
      'remote': castPlaying,
      'pads': [usesPhone(g, 0), usesPhone(g, 1)],
    });
    // The host keeps each phone's state; send it now in case the phones connected before Play.
    for (final i in [0, 1]) {
      if (usesPhone(g, i)) _sendPad(i);
    }
  }

  Future<void> play([DesktopGame? game]) async {
    _localGolfState = const {};
    final g = game ?? selected;
    selected = g;
    playing = g;
    paused = false;
    gameReady = false;
    counts.clear();
    settings.lastGame = g.id;
    _save();
    _post({'type': 'quality', 'query': _graphicsQuery});
    // Smash Tennis with a phone Player 2 and a TV: the match runs here, from Player 1's end, and the TV
    // shows it from Player 2's end. Every other game on a TV runs there, as before.
    mirrorPlaying = tvReady && g.id == 'tennis' && usesPhone(g, 1);
    castPlaying = tvReady && !mirrorPlaying;
    _sendPlay(g);
    if (usesPhone(g, 0)) {
      stopCamera();
    } else {
      startCamera();
    }
    if (mirrorPlaying) {
      _tv?.selectGame('tennis', view: 'p2');
      _tvLost = false;
      _checkTv();
    }
    _pushPadState();
    _padBeat?.cancel();
    if (castPlaying) {
      // The TV renders the game; this window keeps the controls, and a live camera preview when
      // Player 1 uses the webcam. Without the camera the host page is not shown at all.
      playingOn = null;
      _setPlacement(
        p1Camera ? ViewPlacement.slot : ViewPlacement.hidden,
        view: 'play',
      );
      if (phonesWanted) {
        // A hidden page's timers are throttled, so this app keeps the phones' input fresh on the TV.
        _padBeat = Timer.periodic(const Duration(milliseconds: 250), (_) {
          final g = playing;
          if (g == null || !castPlaying) return;
          for (final i in [0, 1]) {
            if (usesPhone(g, i)) _sendPad(i);
          }
        });
      }
      _log('Playing ${g.title} on $tvName');
      notifyListeners();
      return;
    }
    final target = await _gameDisplay();
    if (target != null && await platform.openGameWindow(target.device)) {
      playingOn = target;
      _setPlacement(ViewPlacement.fill, view: 'play');
    } else {
      playingOn = null;
      _setPlacement(ViewPlacement.fill, view: 'play');
      if (settings.startFullscreen && !fullscreen) {
        _fullscreenForGame = await platform.setFullscreen(true);
      }
    }
    _log(
      'Playing ${g.title}${playingOn != null ? ' on ${playingOn!.label}' : ''}',
    );
    notifyListeners();
  }

  Future<DisplayInfo?> _gameDisplay() async {
    final device = settings.gameDisplay;
    if (device == null) return null;
    await refreshDisplays();
    for (final d in displays) {
      // Playing "on" the display the app is already on is the same as playing in the window.
      if (d.device == device && !d.current) return d;
    }
    return null;
  }

  Future<void> exitGame() async {
    if (playing == null) return;
    _post({'type': 'exitGame'});
    playing = null;
    paused = false;
    gameReady = false;
    if (castPlaying || mirrorPlaying)
      _tv?.clearGame(); // The TV returns to its waiting screen.
    _padBeat?.cancel();
    _padBeat = null;
    castPlaying = false;
    mirrorPlaying = false;
    _tvLost = false;
    _setAudioOnTv(false);
    stopCamera();
    _pushPadState();
    if (playingOn != null) {
      playingOn = null;
      await platform.closeGameWindow();
    }
    if (_fullscreenForGame) {
      _fullscreenForGame = false;
      await platform.setFullscreen(false);
    }
    _setPlacement(ViewPlacement.hidden, view: 'idle');
    notifyListeners();
  }

  void setPaused(bool value, {String? reason}) {
    if (playing == null) return;
    _post({'type': 'pause', 'paused': value, 'reason': ?reason});
    paused = value;
    notifyListeners();
  }

  void restartMatch() => _post({'type': 'restart'});

  /// Recover the console without restarting the app or changing saved settings.
  Future<void> resetSession() async {
    _pads.resetPairing();
    _localBowlingReady = false;
    _localBowlingPhase = 'idle';
    _localBowlingEpoch = _localBowlingMatchEpoch = _localBowlingTurnEpoch = -1;
    _localBowlingPlayer = 0;
    if (playing != null) {
      await exitGame();
    } else {
      // Recover even when the shell thinks it is already home.
      _post({'type': 'exitGame'});
      _padBeat?.cancel();
      _padBeat = null;
      paused = false;
      gameReady = false;
      castPlaying = false;
      mirrorPlaying = false;
      _tvLost = false;
      _setAudioOnTv(false);
      stopCamera();
      if (playingOn != null) {
        playingOn = null;
        await platform.closeGameWindow();
      }
      if (_fullscreenForGame) {
        _fullscreenForGame = false;
        await platform.setFullscreen(false);
      }
      _setPlacement(ViewPlacement.hidden, view: 'idle');
    }
    if (_tv?.gameSelected == true) _tv?.clearGame();
    counts.clear();
    _syncPhones();
    notifyListeners();
  }

  Future<void> toggleFullscreen() async {
    if (playingOn != null) return;
    final next = !fullscreen;
    await platform.setFullscreen(next);
    if (playing != null) _fullscreenForGame = next;
  }

  void _onPower(bool suspended) {
    _suspended = suspended;
    if (suspended) {
      if (playing != null)
        setPaused(true, reason: 'Paused while the computer was asleep.');
      _post({'type': 'camera', 'action': 'stop'});
    } else if (_cameraWanted) {
      // Cameras often need a moment after resume before they can be reopened.
      Future.delayed(const Duration(seconds: 2), () {
        if (!_suspended && _cameraWanted) _startCameraNow();
      });
    }
  }

  // ---------------------------------------------------------------- Google Cast
  // The TV loads the shared display shell and games from [DisplayServer] (HTTP on the LAN) through
  // DashCast, exactly as from the Android phone (docs/CAST.md). Pose recognition stays in this app;
  // the host page sends its game packets here while casting and they are relayed to the TV.
  DisplayServer? _tv;
  IoCastController? cast;
  String castError = '';

  /// True while the game is being played on a Cast TV.
  bool castPlaying = false;

  /// A Cast TV is connected and showing the display.
  bool get castReady =>
      cast?.device != null && cast!.status == CastStatus.connected;

  /// A TV is ready (Google Cast, or a TV's web browser opened at [tvUrl]): Play sends the game there.
  bool get tvReady => castReady || (_tv?.browserConnected ?? false);
  String get tvName => castReady ? cast!.device!.name : 'TV browser';

  /// Address a TV's web browser can open instead of casting.
  String? get tvUrl => _tv?.url;

  /// The local display server (HTTP on port 8787), shared by the TV connection and phone controllers.
  /// Starting it is what makes Windows ask, once, to allow network access.
  Future<DisplayServer?>? _starting;
  Future<DisplayServer?> _ensureServer({required String purpose}) async {
    if (_tv != null) return _tv;
    final pending = _starting ??= _startServer(purpose);
    try {
      return await pending;
    } finally {
      if (identical(_starting, pending)) _starting = null;
    }
  }

  Future<DisplayServer?> _startServer(String purpose) async {
    final server = DisplayServer(
      tlsIssuer: Platform.isWindows && serverPort != 0
          ? DisplayTlsMaterial.issuePinnedSelfSigned
          : null,
    );
    try {
      await server.start(port: serverPort);
    } catch (e) {
      final error =
          'Could not start the $purpose on this computer (port 8787 may be in use): $e';
      _log(error);
      if (purpose == 'TV connection') {
        castError = error;
      } else {
        phoneError = error;
      }
      notifyListeners();
      return null;
    }
    server.pads = _pads;
    _tv = server;
    server.addListener(_onServerChanged);
    _log('Local server ready at ${server.url ?? 'no private network address'}');
    return server;
  }

  /// Stops the local server once neither the TV nor a phone controller needs it.
  Future<void> _releaseServerIfIdle() async {
    final tv = _tv;
    if (tv == null ||
        cast != null ||
        phonesWanted ||
        (playing != null && (castPlaying || mirrorPlaying)))
      return;
    tv.removeListener(_onServerChanged);
    _pads.closeAll();
    await tv.stop();
    _tv = null;
    _log('Local server stopped');
    notifyListeners();
  }

  /// Starts the local display server and the Cast controller. Called when the player first looks for
  /// Cast devices.
  Future<IoCastController?> enableCast() async {
    if (cast != null) return cast;
    castError = '';
    final server = await _ensureServer(purpose: 'TV connection');
    if (server == null) return null;
    if (cast != null) return cast;
    cast = IoCastController(
      feed: server,
      discovery: PlatformCastDiscovery(),
      store: CastSessionStore(persist: false),
    )..addListener(_onCastChanged);
    _log(
      'TV connection ready at ${server.url ?? 'no private network address'}',
    );
    _pushPadState();
    notifyListeners();
    return cast;
  }

  /// Turns the TV connection off again: stops casting, closes the local server (and its port) unless a
  /// phone controller still uses it, and returns to playing on this computer. Ends a game on the TV.
  Future<void> disableCast() async {
    final c = cast;
    if (c == null) return;
    if ((castPlaying || mirrorPlaying) && playing != null) await exitGame();
    c.removeListener(_onCastChanged);
    if (c.status != CastStatus.idle) await c.disconnect();
    c.dispose();
    cast = null;
    _lastCastStatus = null;
    _log('TV connection turned off');
    await _releaseServerIfIdle();
    notifyListeners();
  }

  CastStatus? _lastCastStatus;
  void _onCastChanged() {
    final c = cast!;
    if (c.status != _lastCastStatus) {
      final was = _lastCastStatus;
      _lastCastStatus = c.status;
      _log(
        'Cast: ${c.status.name}${c.device != null ? ' · ${c.device!.name}' : ''}${c.error != null ? ' · ${c.error}' : ''}',
      );
      // The TV went away for good: end the session here rather than play to nobody.
      // (Only a Cast session that was up; a TV browser connection never has a Cast status.)
      final dropped =
          was == CastStatus.connected || was == CastStatus.reconnecting;
      if (c.status == CastStatus.idle &&
          dropped &&
          castPlaying &&
          playing != null)
        unawaited(exitGame());
    }
    _checkTv();
    notifyListeners();
  }

  void _onServerChanged() {
    _checkTv();
    _pushPadState();
    notifyListeners();
  }

  // While the TV shows Player 2's view it is a required display (product spec 6.2) and, when its
  // audio runs, the only audio renderer (spec 7). Losing it pauses the match; the player can reconnect
  // the TV, or resume to carry on with both players on this screen.
  bool _tvLost = false, _audioOnTv = false;

  void _checkTv() {
    if (!mirrorPlaying || playing == null) return;
    final present = tvReady;
    _setAudioOnTv(present && _tv?.displayAudio == 'running');
    if (!present && !_tvLost) {
      _tvLost = true;
      _log('TV showing Player 2’s view disconnected; match paused');
      setPaused(
        true,
        reason:
            'The TV showing Player 2’s view disconnected. Reconnect it to carry on, or choose Resume to play on with both players on this screen.',
      );
    } else if (present && _tvLost) {
      _tvLost = false;
      _log('TV showing Player 2’s view reconnected');
    }
  }

  void _setAudioOnTv(bool value) {
    if (value == _audioOnTv) return;
    _audioOnTv = value;
    _post({'type': 'audioOwner', 'tv': value});
  }

  /// Ends Player 2's TV view: Player 2's cue returns to this screen and this computer plays the audio.
  void _leaveMirror() {
    final g = playing;
    if (g == null || !mirrorPlaying) return;
    mirrorPlaying = false;
    _tvLost = false;
    _setAudioOnTv(false);
    _tv?.clearGame();
    _post({'type': 'options', 'game': g.id, 'options': _options(g)});
    _log('Playing on with both players on this screen');
    _pushPadState();
  }

  // ---------------------------------------------------------------- Phone controllers
  // Either player can use a phone's web browser as a touch controller: Player 1 instead of the webcam
  // (Settings › Player 1 controls), Player 2 instead of the CPU or keyboard. The phone scans a QR code
  // for its player and loads the controller page from the local server; there is nothing to install.

  final PadHub _pads = PadHub();
  String phoneError = '';
  int _padShot = 0;
  Map<String, dynamic> _localGolfState = const {};
  bool _localBowlingReady = false;
  String _localBowlingMode = 'family', _localBowlingPhase = 'idle';
  int _localBowlingEpoch = -1;
  int _localBowlingPlayer = 0,
      _localBowlingMatchEpoch = -1,
      _localBowlingTurnEpoch = -1;

  /// Snapshots on the TV run this far behind the match (MIRROR_DELAY in the tennis game).
  static const mirrorDelayMs = 60;

  /// True when [player] (0 or 1) plays [g] from a phone.
  bool usesPhone(DesktopGame g, int player) => player == 0
      ? (g.id == 'golf' || settings.p1Control == 'phone')
      : settings.opponent(g.id) == 'phone';

  /// Player 1 plays the current (or selected) game with the webcam.
  bool get p1Camera => !usesPhone(playing ?? selected, 0);

  Timer? _padBeat;

  bool get phonesWanted {
    final g = playing ?? selected;
    return usesPhone(g, 0) || usesPhone(g, 1);
  }

  /// The address [player]'s phone opens (shown as a QR code), once the local server is running.
  String? phoneUrl(int player) => _tv?.padUrl(player);
  bool get phonePairingTlsStarting => _tv?.tlsStarting ?? false;
  String? get phonePairingTlsError => _tv?.tlsError;
  bool phoneConnected(int player) => _pads.slots[player].connected;

  /// This computer's addresses a phone might reach, best guess first; the QR codes use [phoneAddress].
  List<String> get phoneAddresses => _tv?.addresses ?? const [];
  String? get phoneAddress => _tv?.host;

  /// Shows QR codes for the next address (a phone that cannot load the page may be on another network
  /// than the one guessed, e.g. the PC's own hotspot). Player codes stay valid on every address.
  void tryNextPhoneAddress() {
    final tv = _tv, all = phoneAddresses;
    if (tv == null || all.length < 2) return;
    tv.preferredAddress =
        all[(all.indexOf(tv.host ?? all.first) + 1) % all.length];
    _log('Phone address now ${tv.preferredAddress}');
    notifyListeners();
  }

  bool get phoneServerStarting => _starting != null;

  /// True while Smash Tennis runs here and the TV shows it from Player 2's end.
  bool mirrorPlaying = false;

  void _initPhones() {
    _pads.onInput = (player) {
      _sendPad(player);
      notifyListeners();
    };
    _pads.onAction = _onPadAction;
    _pads.addListener(notifyListeners);
  }

  /// Starts the local server when a phone controller is chosen, and keeps the phones' screens current.
  void _syncPhones() {
    if (phonesWanted) {
      phoneError = '';
      // Wi-Fi changes and adapters coming and going change which address a phone can reach.
      final tv = _tv;
      if (tv != null) unawaited(tv.refreshAddresses());
      if (_tv == null) {
        unawaited(
          _ensureServer(purpose: 'phone controller').then((_) {
            _pushPadState();
            notifyListeners();
          }),
        );
      }
    } else if (playing == null) {
      unawaited(_releaseServerIfIdle());
    }
    _pushPadState();
  }

  void _pushPadState() {
    final g = playing ?? selected;
    final remoteBowlingState =
        _tv?.gameSelected == true && _tv?.game == 'bowling';
    final mode = remoteBowlingState ? _tv!.bowlingMode : _localBowlingMode;
    final phase = remoteBowlingState ? _tv!.bowlingPhase : _localBowlingPhase;
    final epoch = remoteBowlingState ? _tv!.bowlingEpoch : _localBowlingEpoch;
    final activePlayer = remoteBowlingState
        ? _tv!.bowlingPlayer
        : _localBowlingPlayer;
    final matchEpoch = remoteBowlingState
        ? _tv!.bowlingMatchEpoch
        : _localBowlingMatchEpoch;
    final turnEpoch = remoteBowlingState
        ? _tv!.bowlingTurnEpoch
        : _localBowlingTurnEpoch;
    final phoneSlots = g.id == 'bowling'
        ? [
            for (var i = 0; i < 2; i++)
              if (usesPhone(g, i)) i,
          ]
        : const <int>[];
    final controllerMode = phoneSlots.length > 1
        ? 'separate'
        : phoneSlots.length == 1
        ? 'shared'
        : 'camera';
    final controllerSlot = phoneSlots.length == 1 ? phoneSlots.single : -1;
    final ready =
        playing?.id == 'bowling' &&
        !paused &&
        (remoteBowlingState ? _tv!.bowlingReady : _localBowlingReady);
    String screen(int player) =>
        (castPlaying || (mirrorPlaying && player == 1)) ? 'tv' : 'computer';
    _pads.setState({
      'game': g.id,
      'title': g.title,
      'playing': playing != null,
      'inUse': [usesPhone(g, 0), usesPhone(g, 1)],
      'screens': [screen(0), screen(1)],
      'golf': g.id == 'golf' && playing?.id == 'golf' && !paused
          ? (castPlaying ? _tv?.golfState ?? const {} : _localGolfState)
          : const {},
      'bowlingReady': ready,
      'bowlingMode': mode,
      'bowlingPhase': phase,
      'bowlingEpoch': epoch,
      'bowlingPlayer': activePlayer,
      'bowlingMatchEpoch': matchEpoch,
      'bowlingTurnEpoch': turnEpoch,
      'bowlingControllerMode': controllerMode,
      'bowlingControllerSlot': controllerSlot,
    });
  }

  void _sendPad(
    int player, {
    Map<String, Object?>? shot,
    Map<String, Object?>? advance,
    Map<String, Object?>? bowlingContext,
  }) {
    final s = _pads.slots[player];
    _post({
      'type': 'pad',
      'player': player,
      'connected': s.connected,
      'move': s.move,
      'guard': s.guard,
      'golf': s.golf,
      'bowling': s.bowling,
      'shot': ?shot,
      'advance': ?advance,
      'bowlingContext': ?bowlingContext,
    });
  }

  void _onPadAction(PadAction a) {
    final g = playing;
    if (g == null || paused || !usesPhone(g, a.player)) return;
    if (g.id != 'golf' && a.action.startsWith('golf')) return;
    if (g.id == 'golf') {
      final state = castPlaying ? _tv?.golfState ?? const {} : _localGolfState;
      final controls = _pads.slots[a.player].golf;
      final expected = switch (state['phase']) {
        'preview' => 'golfStart',
        'aim' => 'golfPutt',
        'complete' => 'golfNext',
        _ => '',
      };
      if (a.player != 0 ||
          expected != a.action ||
          controls['epoch'] != state['epoch'])
        return;
      _sendPad(
        a.player,
        shot: {
          'id': ++_padShot,
          'stroke': a.action,
          'power': controls['power'],
          'golfEpoch': controls['epoch'],
        },
      );
      return;
    }
    if (g.id == 'bowling') {
      final remoteBowlingState =
          _tv?.gameSelected == true && _tv?.game == 'bowling';
      final phase = remoteBowlingState ? _tv!.bowlingPhase : _localBowlingPhase;
      final mode = remoteBowlingState ? _tv!.bowlingMode : _localBowlingMode;
      final activePlayer = remoteBowlingState
          ? _tv!.bowlingPlayer
          : _localBowlingPlayer;
      final matchEpoch = remoteBowlingState
          ? _tv!.bowlingMatchEpoch
          : _localBowlingMatchEpoch;
      final turnEpoch = remoteBowlingState
          ? _tv!.bowlingTurnEpoch
          : _localBowlingTurnEpoch;
      final phoneSlots = [
        for (var i = 0; i < 2; i++)
          if (usesPhone(g, i)) i,
      ];
      if (phoneSlots.isEmpty) return;
      final expectedSlot = phoneSlots.length == 1
          ? phoneSlots.single
          : activePlayer % 2;
      if (a.player != expectedSlot || matchEpoch < 0 || turnEpoch < 0) return;
      final deliveryId = a.deliveryId;
      if (deliveryId == null ||
          deliveryId < 0 ||
          deliveryId > 9007199254740991 ||
          a.matchEpoch != matchEpoch ||
          a.matchPlayer != activePlayer ||
          a.turnEpoch != turnEpoch ||
          a.controllerSlot != a.player) {
        return;
      }
      final context = <String, Object?>{
        'phase': phase,
        'mode': mode,
        'player': activePlayer,
        'matchEpoch': matchEpoch,
        'turnEpoch': turnEpoch,
        'ready': remoteBowlingState ? _tv!.bowlingReady : _localBowlingReady,
      };
      if (a.action == 'bowlAdvance') {
        if (phase != 'result' || mode != 'pro') return;
        _sendPad(
          a.player,
          advance: {
            'id': deliveryId,
            'deliveryId': deliveryId,
            'player': activePlayer,
            'matchEpoch': matchEpoch,
            'turnEpoch': turnEpoch,
            'controllerSlot': a.player,
            'source': 'phone',
          },
          bowlingContext: context,
        );
        return;
      }
      final ready = remoteBowlingState ? _tv!.bowlingReady : _localBowlingReady;
      if (phase != 'aim' || !ready) return;
      final age = a.player == 1 && mirrorPlaying
          ? mirrorDelayMs +
                17 +
                ((_tv?.displayRtt ?? 40) / 2).round().clamp(0, 100)
          : 0;
      final stroke =
          const {'swing': 'auto', 'attack': 'auto'}[a.action] ?? a.action;
      _sendPad(
        a.player,
        shot: {
          'id': deliveryId,
          'deliveryId': deliveryId,
          'player': activePlayer,
          'matchEpoch': matchEpoch,
          'turnEpoch': turnEpoch,
          'controllerSlot': a.player,
          'source': 'phone',
          'releaseAgeMs': a.estimatedReleaseAgeMs == null
              ? null
              : (a.estimatedReleaseAgeMs! + a.netMs + age).clamp(0, 2000),
          'stroke': stroke,
          'power': a.power,
          'age': age,
          'net': a.netMs,
        },
        bowlingContext: context,
      );
      return;
    }
    // Player 2 reacts to the TV picture, which trails the match by the snapshot delay and the TV link.
    // Bounded: RTT/2 is an estimate, not a measured one-way delay (spec 8.1).
    final age = a.player == 1 && mirrorPlaying
        ? mirrorDelayMs +
              17 +
              ((_tv?.displayRtt ?? 40) / 2).round().clamp(0, 100)
        : 0;
    final stroke =
        const {'swing': 'auto', 'attack': 'auto'}[a.action] ?? a.action;
    _sendPad(
      a.player,
      shot: {
        'id': ++_padShot,
        'stroke': stroke,
        'power': a.power,
        'age': age,
        'net': a.netMs,
      },
    );
  }

  /// Tells a phone player how the game judged their swing (Smash Tennis Family play).
  void _onTelemetry(Object? data) {
    final g = playing;
    if (data is! Map || g == null) return;
    final player = data['player'], verdict = data['verdict'];
    if (player is int &&
        (player == 0 || player == 1) &&
        verdict is String &&
        usesPhone(g, player)) {
      _pads.feedback(player, verdict);
    }
  }

  void _relayToTv(Map<String, dynamic> p) {
    final tv = _tv;
    if (tv == null || !castPlaying) return;
    switch (p['type']) {
      case 'game':
        final id = p['game'];
        if (id is String) {
          tv.selectGame(id);
        } else {
          tv.clearGame();
        }
      case 'options':
        final id = p['game'], options = p['options'];
        if (id is String && options is Map) {
          tv.setOptions(id, {
            for (final e in options.entries)
              if (e.value != null) '${e.key}': e.value as Object,
          });
        }
      case 'motion':
        tv.relayMotion(p);
      case 'pause':
        tv.pause(p['paused'] == true);
      case 'restart':
        tv.restart();
    }
  }

  // ---------------------------------------------------------------- Displays
  Future<void> refreshDisplays() async {
    try {
      displays = await platform.displays();
    } catch (_) {
      displays = const [];
    }
    notifyListeners();
  }

  // ---------------------------------------------------------------- Settings
  void update(
    void Function(DesktopSettings s) change, {
    bool reconfigure = true,
  }) {
    final pipeline = settings.pipeline;
    change(settings);
    _save();
    if (reconfigure) _sendConfig();
    _syncPhones();
    if (pipeline != settings.pipeline && engine == EngineState.ready) {
      // The pipeline is chosen when the page loads.
      hostReady = false;
      camera = CameraState.off;
      unawaited(
        platform.navigate(
          'desktop/play.html${settings.pipeline == 'worker' ? '?pipeline=worker' : ''}',
        ),
      );
    }
    notifyListeners();
  }

  void _save() {
    _saveTimer?.cancel();
    _saveTimer = Timer(
      const Duration(milliseconds: 400),
      () => store.save(settings),
    );
  }

  bool _disposed = false;

  /// Server start and stop finish asynchronously and may complete after the app has closed.
  @override
  void notifyListeners() {
    if (!_disposed) super.notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    cast?.removeListener(_onCastChanged);
    cast?.dispose();
    _pads.removeListener(notifyListeners);
    _pads.dispose();
    unawaited(_tv?.stop());
    _saveTimer?.cancel();
    _padBeat?.cancel();
    store.save(settings);
    _sub?.cancel();
    _perfLog?.close();
    super.dispose();
  }
}
