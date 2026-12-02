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
  bool fightCpu = true, brawlCpu = true;
  String brawlP1 = 'Barbarian', brawlP2 = 'Rogue';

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
        'brawlCpu': brawlCpu,
        'brawlP1': brawlP1,
        'brawlP2': brawlP2,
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
    s.movementControl = pick('movementControl', 'relative', (v) => ['relative', 'position'].contains(v));
    s.relativeMode = pick('relativeMode', 'shoulders', (v) => ['shoulders', 'torso', 'side'].contains(v));
    s.suppressMovement = pick('suppressMovement', true);
    s.showPip = pick('showPip', true);
    s.showSkeleton = pick('showSkeleton', true);
    s.music = pick('music', true);
    s.effects = pick('effects', true);
    s.startFullscreen = pick('startFullscreen', true);
    s.pauseOnBlur = pick('pauseOnBlur', true);
    s.gameDisplay = pick<String?>('gameDisplay', null);
    s.pipeline = pick('pipeline', 'sync', (v) => ['sync', 'worker'].contains(v));
    s.graphics = GraphicsQuality.values.firstWhere((g) => g.name == j['graphics'], orElse: () => GraphicsQuality.balanced);
    s.developer = pick('developer', false);
    s.setupDone = pick('setupDone', false);
    s.lastGame = pick('lastGame', 'fight', (v) => ['tennis', 'fight', 'brawl'].contains(v));
    s.tennisStyle = pick('tennisStyle', 'family', (v) => ['family', 'advanced'].contains(v));
    s.tennisLevel = pick('tennisLevel', 'easy', (v) => ['easy', 'normal', 'hard'].contains(v));
    s.fightCpu = pick('fightCpu', true);
    s.brawlCpu = pick('brawlCpu', true);
    s.brawlP1 = pick('brawlP1', 'Barbarian');
    s.brawlP2 = pick('brawlP2', 'Rogue');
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
    return SettingsStore(appData == null ? null : File('$appData\\MotionGames\\settings.json'));
  }

  DesktopSettings load() {
    final f = file;
    if (f == null || !f.existsSync()) return DesktopSettings();
    try {
      final decoded = jsonDecode(f.readAsStringSync());
      return decoded is Map<String, dynamic> ? DesktopSettings.fromJson(decoded) : DesktopSettings();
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
      await tmp.writeAsString(const JsonEncoder.withIndent('  ').convert(s.toJson()));
      await tmp.rename(f.path);
    } catch (_) {
      // Settings are a convenience; failing to save must never interrupt play.
    }
  }
}
