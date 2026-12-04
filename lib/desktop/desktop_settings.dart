import 'dart:convert';
import 'dart:io';

/// Graphics presets. Integrated GPUs share their time between game rendering and pose inference,
/// so lighter presets also keep motion tracking responsive.
enum GraphicsQuality { high, balanced, low }

/// User preferences for the desktop app. Persisted as JSON; unknown or invalid values fall back to
/// defaults so an old or hand-edited file never prevents the app from starting.
class DesktopSettings {
  String? cameraId;
  bool rightHand = true;
  double swingSensitivity = 1, movementSensitivity = 1;
  String movementControl = 'relative'; // relative | position
  String relativeMode = 'shoulders'; // shoulders | torso | side
  bool suppressMovement = true;
  bool showPip = true, showSkeleton = true;
  bool music = true, effects = true;
  bool startFullscreen = true;
  bool pauseOnBlur = true;

  /// Windows device name of the preferred gameplay display, or null for the app window.
  String? gameDisplay;
  String pipeline = 'sync'; // sync | worker
  GraphicsQuality graphics = GraphicsQuality.balanced;
  bool developer = false;
  bool setupDone = false;
  String lastGame = 'fight';

  // Per-game session options.
  String tennisStyle = 'family', tennisLevel = 'easy';

  /// Sunset Strike: bowlers taking turns, their play mode, game length and Player 1's bowler.
  int bowlingPlayers = 1, bowlingFrames = 3;
  String bowlingMode = 'little', bowlingCharacter = 'muku';
  static const bowlingModes = ['little', 'family', 'pro'],
      bowlingCharacters = ['muku', 'jemima'];

  /// How Player 1 plays: `camera` (this computer's webcam) or `phone` (a browser phone controller).
  String p1Control = 'camera';

  /// Who Player 2 is, per game: `cpu`, `keyboard` (Little Knights) or `phone`.
  String tennisOpponent = 'cpu', fightOpponent = 'cpu';

  static const opponentsFor = {
    'tennis': ['cpu', 'phone'],
    'fight': ['cpu', 'keyboard', 'phone'],
  };

  String opponent(String game) => switch (game) {
    'tennis' => tennisOpponent,
    // Bowlers take turns at the one camera (or phone): there is no Player 2 opponent.
    'bowling' || 'golf' => 'none',
    _ => fightOpponent,
  };

  void setOpponent(String game, String value) {
    if (!(opponentsFor[game] ?? const []).contains(value)) return;
    switch (game) {
      case 'tennis':
        tennisOpponent = value;
      default:
        fightOpponent = value;
    }
  }

  bool get fightCpu => fightOpponent == 'cpu';
  set fightCpu(bool v) => fightOpponent = v ? 'cpu' : 'keyboard';

  Map<String, Object?> toJson() => {
    'cameraId': cameraId,
    'rightHand': rightHand,
    'swingSensitivity': swingSensitivity,
    'movementSensitivity': movementSensitivity,
    'movementControl': movementControl,
    'relativeMode': relativeMode,
    'suppressMovement': suppressMovement,
    'showPip': showPip,
    'showSkeleton': showSkeleton,
    'music': music,
    'effects': effects,
    'startFullscreen': startFullscreen,
    'pauseOnBlur': pauseOnBlur,
    'gameDisplay': gameDisplay,
    'pipeline': pipeline,
    'graphics': graphics.name,
    'developer': developer,
    'setupDone': setupDone,
    'lastGame': lastGame,
    'tennisStyle': tennisStyle,
    'tennisLevel': tennisLevel,
    'fightCpu': fightCpu,
    'p1Control': p1Control,
    'tennisOpponent': tennisOpponent,
    'fightOpponent': fightOpponent,
    'bowlingPlayers': bowlingPlayers,
    'bowlingFrames': bowlingFrames,
    'bowlingMode': bowlingMode,
    'bowlingCharacter': bowlingCharacter,
  };

  static DesktopSettings fromJson(Map<String, dynamic> j) {
    final s = DesktopSettings();
    T pick<T>(String key, T fallback, [bool Function(T)? valid]) {
      final v = j[key];
      if (v is T && (valid == null || valid(v))) return v;
      return fallback;
    }

    double number(String key, double fallback, double min, double max) {
      final v = j[key];
      return v is num && v.isFinite ? v.toDouble().clamp(min, max) : fallback;
    }

    s.cameraId = pick<String?>('cameraId', null);
    s.rightHand = pick('rightHand', true);
    s.swingSensitivity = number('swingSensitivity', 1, .6, 1.4);
    s.movementSensitivity = number('movementSensitivity', 1, .5, 1.5);
    s.movementControl = pick(
      'movementControl',
      'relative',
      (v) => ['relative', 'position'].contains(v),
    );
    s.relativeMode = pick(
      'relativeMode',
      'shoulders',
      (v) => ['shoulders', 'torso', 'side'].contains(v),
    );
    s.suppressMovement = pick('suppressMovement', true);
    s.showPip = pick('showPip', true);
    s.showSkeleton = pick('showSkeleton', true);
    s.music = pick('music', true);
    s.effects = pick('effects', true);
    s.startFullscreen = pick('startFullscreen', true);
    s.pauseOnBlur = pick('pauseOnBlur', true);
    s.gameDisplay = pick<String?>('gameDisplay', null);
    s.pipeline = pick(
      'pipeline',
      'sync',
      (v) => ['sync', 'worker'].contains(v),
    );
    s.graphics = GraphicsQuality.values.firstWhere(
      (g) => g.name == j['graphics'],
      orElse: () => GraphicsQuality.balanced,
    );
    s.developer = pick('developer', false);
    s.setupDone = pick('setupDone', false);
    s.lastGame = pick(
      'lastGame',
      'fight',
      (v) => ['tennis', 'fight', 'bowling', 'golf'].contains(v),
    );
    s.tennisStyle = pick(
      'tennisStyle',
      'family',
      (v) => ['family', 'advanced'].contains(v),
    );
    s.tennisLevel = pick(
      'tennisLevel',
      'easy',
      (v) => ['easy', 'normal', 'hard'].contains(v),
    );
    // Settings files from before phone controllers only have fightCpu.
    s.fightOpponent = pick(
      'fightOpponent',
      pick('fightCpu', true) ? 'cpu' : 'keyboard',
      (v) => opponentsFor['fight']!.contains(v),
    );
    s.tennisOpponent = pick(
      'tennisOpponent',
      'cpu',
      (v) => opponentsFor['tennis']!.contains(v),
    );
    s.p1Control = pick(
      'p1Control',
      'camera',
      (v) => ['camera', 'phone'].contains(v),
    );
    s.bowlingPlayers = pick('bowlingPlayers', 1, (v) => v >= 1 && v <= 4);
    s.bowlingFrames = pick('bowlingFrames', 3, (v) => v == 3 || v == 10);
    s.bowlingMode = pick('bowlingMode', 'little', bowlingModes.contains);
    s.bowlingCharacter = pick(
      'bowlingCharacter',
      'muku',
      bowlingCharacters.contains,
    );
    return s;
  }
}

/// Reads and writes [DesktopSettings]. Writes are debounced and atomic (temp file + rename).
class SettingsStore {
  final File? file;
  SettingsStore(this.file);

  /// %APPDATA%\MotionGames\settings.json on Windows; in-memory elsewhere.
  factory SettingsStore.standard() {
    final appData = Platform.environment['APPDATA'];
    return SettingsStore(
      appData == null ? null : File('$appData\\MotionGames\\settings.json'),
    );
  }

  DesktopSettings load() {
    final f = file;
    if (f == null || !f.existsSync()) return DesktopSettings();
    try {
      final decoded = jsonDecode(f.readAsStringSync());
      return decoded is Map<String, dynamic>
          ? DesktopSettings.fromJson(decoded)
          : DesktopSettings();
    } catch (_) {
      return DesktopSettings();
    }
  }

  Future<void> save(DesktopSettings s) async {
    final f = file;
    if (f == null) return;
    try {
      await f.parent.create(recursive: true);
      final tmp = File('${f.path}.tmp');
      await tmp.writeAsString(
        const JsonEncoder.withIndent('  ').convert(s.toJson()),
      );
      await tmp.rename(f.path);
    } catch (_) {
      // Settings are a convenience; failing to save must never interrupt play.
    }
  }
}
