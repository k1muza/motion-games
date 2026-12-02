import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';

/// A connected display, as reported by Windows.
class DisplayInfo {
  final String device, name, connection;
  final int index, x, y, width, height;
  final bool primary, current;
  final double scale;
  const DisplayInfo({
    required this.device,
    required this.name,
    required this.index,
    required this.connection,
    required this.primary,
    required this.current,
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    required this.scale,
  });

  factory DisplayInfo.fromMap(Map<dynamic, dynamic> m) => DisplayInfo(
        device: m['device'] as String? ?? '',
        name: m['name'] as String? ?? '',
        index: (m['index'] as num?)?.toInt() ?? 0,
        connection: m['connection'] as String? ?? 'other',
        primary: m['primary'] == true,
        current: m['current'] == true,
        x: (m['x'] as num?)?.toInt() ?? 0,
        y: (m['y'] as num?)?.toInt() ?? 0,
        width: (m['width'] as num?)?.toInt() ?? 0,
        height: (m['height'] as num?)?.toInt() ?? 0,
        scale: (m['scale'] as num?)?.toDouble() ?? 1,
      );

  bool get isTv => connection == 'hdmi' || name.toLowerCase().contains('tv');
  String get label {
    final base = name.isNotEmpty ? name : connection == 'internal' ? 'Built-in display' : 'Display $index';
    return '$base · $width×$height';
  }
}

/// Result of creating the embedded game view.
class ViewStartResult {
  final bool ok;
  final String code, message;
  const ViewStartResult(this.ok, [this.code = '', this.message = '']);
}

/// Events raised by the platform (game page messages, window and display changes).
sealed class PlatformEvent {}

class ViewMessage extends PlatformEvent {
  final Map<String, dynamic> message;
  ViewMessage(this.message);
}

class ViewCrashed extends PlatformEvent {
  final String kind;
  ViewCrashed(this.kind);
}

class FullscreenChanged extends PlatformEvent {
  final bool fullscreen;
  FullscreenChanged(this.fullscreen);
}

class MinimizedChanged extends PlatformEvent {
  final bool minimized;
  MinimizedChanged(this.minimized);
}

class DisplaysChanged extends PlatformEvent {}

class GameWindowClosed extends PlatformEvent {}

class PowerChanged extends PlatformEvent {
  final bool suspended;
  PowerChanged(this.suspended);
}

/// Windows services used by the desktop shell. Isolates platform specifics from app state so
/// the controller and UI can be tested with [FakeDesktopPlatform].
abstract class DesktopPlatform {
  Stream<PlatformEvent> get events;
  Future<ViewStartResult> createView(String path, {bool developer = false});
  Future<void> navigate(String path);

  /// [rect] is in physical pixels relative to the window's client area. [fill] keeps the view
  /// sized to the whole client area natively (gameplay), so window resizes never lag.
  Future<void> setViewBounds({required Rect rect, required bool visible, bool fill = false});
  Future<void> post(Map<String, Object?> message);
  Future<void> focusView();
  Future<void> focusFlutter();
  Future<bool> setFullscreen(bool enabled);
  Future<List<DisplayInfo>> displays();
  Future<bool> openGameWindow(String device);
  Future<void> closeGameWindow();
  Future<void> openExternal(String url);
}

class MethodChannelDesktopPlatform implements DesktopPlatform {
  static const _channel = MethodChannel('motion/desktop');
  final _events = StreamController<PlatformEvent>.broadcast();

  MethodChannelDesktopPlatform() {
    _channel.setMethodCallHandler((call) async {
      switch (call.method) {
        case 'view.message':
          try {
            final decoded = jsonDecode(call.arguments as String);
            if (decoded is Map<String, dynamic>) _events.add(ViewMessage(decoded));
          } catch (_) {}
        case 'view.crashed':
          _events.add(ViewCrashed(call.arguments as String? ?? 'renderer'));
        case 'window.fullscreen':
          _events.add(FullscreenChanged(call.arguments == true));
        case 'window.minimized':
          _events.add(MinimizedChanged(call.arguments == true));
        case 'displays.changed':
          _events.add(DisplaysChanged());
        case 'gameWindow.closed':
          _events.add(GameWindowClosed());
        case 'power':
          _events.add(PowerChanged(call.arguments == 'suspend'));
      }
      return null;
    });
  }

  @override
  Stream<PlatformEvent> get events => _events.stream;

  @override
  Future<ViewStartResult> createView(String path, {bool developer = false}) async {
    try {
      final r = await _channel.invokeMapMethod<String, dynamic>('view.create', {'path': path, 'developer': developer});
      if (r?['ok'] == true) return const ViewStartResult(true);
      return ViewStartResult(false, r?['code'] as String? ?? 'error', r?['message'] as String? ?? 'Unknown error');
    } on PlatformException catch (e) {
      return ViewStartResult(false, e.code, e.message ?? '');
    } on MissingPluginException {
      return const ViewStartResult(false, 'unsupported', 'The game view is only available on Windows.');
    }
  }

  @override
  Future<void> navigate(String path) => _channel.invokeMethod('view.navigate', {'path': path});

  @override
  Future<void> setViewBounds({required Rect rect, required bool visible, bool fill = false}) =>
      _channel.invokeMethod('view.bounds', {
        'x': rect.left.roundToDouble(),
        'y': rect.top.roundToDouble(),
        'width': rect.width.roundToDouble(),
        'height': rect.height.roundToDouble(),
        'visible': visible,
        'fill': fill,
      });

  @override
  Future<void> post(Map<String, Object?> message) => _channel.invokeMethod('view.post', {'json': jsonEncode(message)});

  @override
  Future<void> focusView() => _channel.invokeMethod('view.focus');

  @override
  Future<void> focusFlutter() => _channel.invokeMethod('window.focusFlutter');

  @override
  Future<bool> setFullscreen(bool enabled) async =>
      await _channel.invokeMethod<bool>('window.fullscreen', {'enabled': enabled}) ?? false;

  @override
  Future<List<DisplayInfo>> displays() async {
    final list = await _channel.invokeListMethod<dynamic>('displays.list') ?? const [];
    return [for (final m in list) DisplayInfo.fromMap(m as Map)];
  }

  @override
  Future<bool> openGameWindow(String device) async =>
      await _channel.invokeMethod<bool>('gameWindow.open', {'device': device}) ?? false;

  @override
  Future<void> closeGameWindow() => _channel.invokeMethod('gameWindow.close');

  @override
  Future<void> openExternal(String url) => _channel.invokeMethod('openExternal', {'url': url});
}

/// In-memory platform for widget tests and non-Windows previews. Records posted messages and lets
/// tests inject page messages.
class FakeDesktopPlatform implements DesktopPlatform {
  final _events = StreamController<PlatformEvent>.broadcast();
  final posted = <Map<String, Object?>>[];
  Rect? bounds;
  bool visible = false, fill = false, fullscreen = false, gameWindow = false;
  List<DisplayInfo> fakeDisplays = const [
    DisplayInfo(device: r'\\.\DISPLAY1', name: '', index: 1, connection: 'internal', primary: true, current: true,
        x: 0, y: 0, width: 1920, height: 1080, scale: 1.25),
  ];

  void emit(PlatformEvent e) => _events.add(e);
  void page(Map<String, dynamic> message) => _events.add(ViewMessage(message));

  @override
  Stream<PlatformEvent> get events => _events.stream;
  @override
  Future<ViewStartResult> createView(String path, {bool developer = false}) async => const ViewStartResult(true);
  @override
  Future<void> navigate(String path) async {}
  @override
  Future<void> setViewBounds({required Rect rect, required bool visible, bool fill = false}) async {
    bounds = rect;
    this.visible = visible;
    this.fill = fill;
  }

  @override
  Future<void> post(Map<String, Object?> message) async => posted.add(message);
  @override
  Future<void> focusView() async {}
  @override
  Future<void> focusFlutter() async {}
  @override
  Future<bool> setFullscreen(bool enabled) async {
    fullscreen = enabled;
    _events.add(FullscreenChanged(enabled));
    return enabled;
  }

  @override
  Future<List<DisplayInfo>> displays() async => fakeDisplays;
  @override
  Future<bool> openGameWindow(String device) async => gameWindow = true;
  @override
  Future<void> closeGameWindow() async => gameWindow = false;
  @override
  Future<void> openExternal(String url) async {}
}
