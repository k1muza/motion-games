// Google Cast for the game display: shared types and the interface the UI uses.
// The implementation (cast_session_io.dart) speaks the Cast v2 protocol from
// Dart; devices are found by the small native discovery channels in
// MainActivity.kt and AppDelegate.swift. See docs/CAST.md.
import 'package:flutter/foundation.dart';

/// DashCast opens the phone-hosted display without a registered custom app.
const dashCastAppId = '84912283';
const dashCastNamespace = 'urn:x-cast:com.madmod.dashcast';

/// An optional registered custom receiver overrides the DashCast default.
const castAppId = String.fromEnvironment('CAST_APP_ID', defaultValue: dashCastAppId);

/// DashCast's documented URL command. Never refresh an in-progress match.
Map<String, Object> dashCastLoad(String url) => {
  'url': url, 'force': true, 'reload': false, 'reload_time': 0,
};

/// Custom message namespace shared with cast_receiver/receiver.js.
const motionCastNamespace = 'urn:x-cast:com.motiongames.display';

/// A Cast receiver found on the local network.
@immutable
class CastDevice {
  const CastDevice({
    required this.id,
    required this.name,
    required this.host,
    required this.port,
    this.model = '',
    this.video = true,
  });

  /// Stable device ID (the mDNS `id` TXT record), kept across IP changes.
  final String id;
  final String name;
  final String model;
  final String host;
  final int port;

  /// False for audio-only devices such as speakers.
  final bool video;

  factory CastDevice.fromJson(Map<String, Object?> j) => CastDevice(
    id: j['id'] as String,
    name: j['name'] as String? ?? 'TV',
    model: j['model'] as String? ?? '',
    host: j['host'] as String,
    port: (j['port'] as num?)?.toInt() ?? 8009,
    video: j['video'] as bool? ?? true,
  );

  Map<String, Object?> toJson() => {
    'id': id,
    'name': name,
    'model': model,
    'host': host,
    'port': port,
    'video': video,
  };

  CastDevice withAddress(String host, int port) => CastDevice(
    id: id,
    name: name,
    model: model,
    host: host,
    port: port,
    video: video,
  );

  @override
  bool operator ==(Object other) =>
      other is CastDevice &&
      other.id == id &&
      other.name == name &&
      other.model == model &&
      other.host == host &&
      other.port == port &&
      other.video == video;

  @override
  int get hashCode => Object.hash(id, name, model, host, port, video);

  @override
  String toString() => 'CastDevice($name, $host:$port)';
}

enum CastStatus {
  /// Not casting.
  idle,

  /// Opening the receiver on the TV.
  connecting,

  /// The TV shows the game display and follows the game.
  connected,

  /// The connection dropped; retrying in the background. The TV keeps the
  /// last map on screen with a "reconnecting" note.
  reconnecting,
}

/// Google Cast state for the "Cast to TV" sheet.
abstract class CastController extends ChangeNotifier {
  /// Cast receivers that can show video, sorted by name.
  List<CastDevice> get devices;

  /// True while the sheet (or a reconnect) is looking for devices.
  bool get scanning;

  /// The device being cast to, if any.
  CastDevice? get device;
  CastStatus get status;

  /// Why the last attempt failed or casting ended, for the user.
  String? get error;

  /// Device discovery runs while at least one caller holds a scan.
  void startScan();

  /// Releases one discovery hold. Set [notify] to false during widget teardown.
  void stopScan({bool notify = true});

  /// Opens the game display on [device], joining it if already running there.
  Future<void> connect(CastDevice device);

  /// Stops the receiver on the TV and ends casting.
  Future<void> disconnect();

  /// Re-checks the connection after the OS suspended the app.
  Future<void> resumeFromBackground();

  /// Rejoins the TV this phone was casting to before the app restarted, if
  /// the game display is still open there. Never launches anything new.
  Future<void> recoverLastSession();
}
