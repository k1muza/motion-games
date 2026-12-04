import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../cast/cast.dart';
import 'catalog.dart';
import 'desktop_controller.dart';
import 'ui/camera_setup_page.dart';
import 'ui/desktop_theme.dart';
import 'ui/diagnostics_page.dart';
import 'ui/game_view_slot.dart';
import 'ui/library_page.dart';
import 'ui/settings_page.dart';

/// Windows desktop app. Shares game rules, assets, recognizers and per-game configuration with the
/// phone app; the shell, camera pipeline and display handling are desktop-specific.
class DesktopApp extends StatelessWidget {
  final DesktopController controller;
  final Section initialSection;
  const DesktopApp({super.key, required this.controller, this.initialSection = Section.games});
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Motion Games',
        debugShowCheckedModeBanner: false,
        theme: buildDesktopTheme(),
        home: DesktopShell(c: controller, initialSection: initialSection),
      );
}

enum Section { games, camera, settings, diagnostics }

/// Developer and support launch arguments, e.g. `motion_games.exe --section=camera --play=fight`.
/// `--practice` plays combat games without damage, round clock or an active opponent (scripted
/// recognition runs). `--tv` starts the TV connection at launch; with `--play`, the game waits up to
/// 30 s for a Cast TV or TV browser to connect.
class DesktopLaunchOptions {
  final Section section;
  final String? play, perfLog;
  final bool practice, tv;
  const DesktopLaunchOptions({this.section = Section.games, this.play, this.perfLog, this.practice = false, this.tv = false});
  static DesktopLaunchOptions parse(List<String> args) {
    String? value(String key) {
      for (final a in args) {
        if (a.startsWith('--$key=')) return a.substring(key.length + 3);
      }
      return null;
    }

    return DesktopLaunchOptions(
      section: Section.values.firstWhere((s) => s.name == value('section'), orElse: () => Section.games),
      play: value('play'),
      perfLog: value('perf-log'),
      practice: args.contains('--practice'),
      tv: args.contains('--tv'),
    );
  }
}

class DesktopShell extends StatefulWidget {
  final DesktopController c;
  final Section initialSection;
  const DesktopShell({super.key, required this.c, this.initialSection = Section.games});
  @override
  State<DesktopShell> createState() => _DesktopShellState();
}

class _DesktopShellState extends State<DesktopShell> {
  late Section section = widget.initialSection;

  void go(Section s) => setState(() => section = s);

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.c,
      builder: (context, _) {
        final c = widget.c;
        if (section == Section.diagnostics && !c.settings.developer) section = Section.games;
        return CallbackShortcuts(
          bindings: {
            const SingleActivator(LogicalKeyboardKey.f11): c.toggleFullscreen,
            const SingleActivator(LogicalKeyboardKey.bracketRight): () => _step(c, 1),
            const SingleActivator(LogicalKeyboardKey.bracketLeft): () => _step(c, -1),
            const SingleActivator(LogicalKeyboardKey.enter, control: true): () {
              if (section == Section.games && c.playing == null) c.play();
            },
            const SingleActivator(LogicalKeyboardKey.escape): () {
              if (c.playingOn != null || c.castPlaying) c.setPaused(!c.paused);
            },
          },
          child: Focus(
            autofocus: true,
            child: Scaffold(
              body: UiScale(child: Stack(fit: StackFit.expand, children: [
                _Backdrop(c: c, dim: section != Section.games),
                if (c.playing != null && c.playingOn == null && !c.castPlaying)
                  _Launching(c: c)
                else if (c.playing != null)
                  _PlayingElsewhere(c: c)
                else
                  Row(children: [
                    _NavRail(c: c, section: section, onSelect: go),
                    Expanded(child: _content(c)),
                  ]),
              ])),
            ),
          ),
        );
      },
    );
  }

  /// [ and ] browse the library from anywhere in the menus.
  void _step(DesktopController c, int step) {
    if (c.playing != null) return;
    final i = desktopGames.indexOf(c.selected);
    c.select(desktopGames[(i + step + desktopGames.length) % desktopGames.length]);
    if (section != Section.games) go(Section.games);
  }

  Widget _content(DesktopController c) {
    if (c.engine == EngineState.failed && section != Section.settings) return _EngineFailure(c: c);
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 220),
      child: KeyedSubtree(
        key: ValueKey(section),
        child: switch (section) {
          Section.games => LibraryPage(c: c, onSetupCamera: () => go(Section.camera)),
          Section.camera => CameraSetupPage(c: c, onDone: () => go(Section.games)),
          Section.settings => SettingsPage(c: c),
          Section.diagnostics => DiagnosticsPage(c: c),
        },
      ),
    );
  }
}

/// Resolution-independent menus: the layout is designed for 1280x720 logical pixels and scaled
/// uniformly (0.85x for small windows up to 2x for large monitors and TVs), so a 1080p or 4K
/// screen shows the same composition with proportionally larger text instead of tiny UI in a
/// sea of space. Window resizes still reflow the layout within the scaled canvas.
class UiScale extends StatelessWidget {
  static const design = Size(1280, 720);
  final Widget child;
  const UiScale({super.key, required this.child});

  static double factorFor(Size size) =>
      (size.width / design.width < size.height / design.height ? size.width / design.width : size.height / design.height)
          .clamp(.85, 2.0);

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (context, box) {
      final size = box.biggest;
      final s = factorFor(size);
      final inner = Size(size.width / s, size.height / s);
      final mq = MediaQuery.of(context);
      return SizedBox.fromSize(
        size: size,
        child: FittedBox(
          fit: BoxFit.fill,
          alignment: Alignment.topLeft,
          child: SizedBox.fromSize(
            size: inner,
            child: MediaQuery(
              data: mq.copyWith(size: inner, devicePixelRatio: mq.devicePixelRatio * s),
              child: child,
            ),
          ),
        ),
      );
    });
  }
}

/// Game artwork, crisp on the right and progressively blurred toward the left, where the title and
/// instructions sit. Banner artwork often carries its own logo top-left; blurring keeps its colour
/// and mood without a second, competing title.
class _FeatheredArt extends StatelessWidget {
  final String asset;
  const _FeatheredArt({required this.asset});
  @override
  Widget build(BuildContext context) {
    Widget image() => Image.asset(asset, fit: BoxFit.cover, width: double.infinity, height: double.infinity, cacheWidth: 1600);
    return Stack(fit: StackFit.expand, children: [
      image(),
      ShaderMask(
        blendMode: BlendMode.dstIn,
        shaderCallback: (r) => const LinearGradient(
          colors: [Colors.white, Colors.white, Colors.transparent],
          stops: [0, .4, .62],
        ).createShader(r),
        child: ImageFiltered(imageFilter: ui.ImageFilter.blur(sigmaX: 18, sigmaY: 18, tileMode: TileMode.clamp), child: image()),
      ),
    ]);
  }
}

/// The selected game's artwork behind the menus, darkened where text sits.
class _Backdrop extends StatelessWidget {
  final DesktopController c;
  final bool dim;
  const _Backdrop({required this.c, required this.dim});
  @override
  Widget build(BuildContext context) {
    return Stack(fit: StackFit.expand, children: [
      const ColoredBox(color: Ui.navy),
      AnimatedSwitcher(
        duration: const Duration(milliseconds: 450),
        child: RepaintBoundary(key: ValueKey(c.selected.id), child: _FeatheredArt(asset: c.selected.banner)),
      ),
      AnimatedContainer(
        duration: const Duration(milliseconds: 300),
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.centerLeft,
            end: Alignment.centerRight,
            colors: dim
                ? const [Color(0xf2061a33), Color(0xf0061a33)]
                : const [Color(0xf5061a33), Color(0xc8061a33), Color(0x55061a33), Color(0xb8061a33)],
            stops: dim ? null : const [0, .42, .66, 1],
          ),
        ),
      ),
      if (!dim)
        const DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [Color(0x66061a33), Color(0x00061a33), Color(0x00061a33), Color(0xf0061a33)],
              stops: [0, .2, .62, 1],
            ),
          ),
        ),
    ]);
  }
}

class _NavRail extends StatelessWidget {
  final DesktopController c;
  final Section section;
  final ValueChanged<Section> onSelect;
  const _NavRail({required this.c, required this.section, required this.onSelect});
  @override
  Widget build(BuildContext context) {
    final h = MediaQuery.sizeOf(context).height;
    final item = h < 680 ? 66.0 : 76.0;
    return Container(
      width: 96,
      decoration: const BoxDecoration(
        color: Color(0xcc03101f),
        border: Border(right: BorderSide(color: Ui.lineSoft, width: 1.5)),
      ),
      child: FocusTraversalGroup(
        child: Column(children: [
          SizedBox(height: h < 680 ? 14 : 24),
          _RailItem(icon: Icons.sports_esports_rounded, label: 'Games', selected: section == Section.games, height: item, onTap: () => onSelect(Section.games)),
          _RailItem(
            icon: Icons.videocam_rounded,
            label: 'Camera',
            selected: section == Section.camera,
            height: item,
            badge: !c.settings.setupDone,
            onTap: () => onSelect(Section.camera),
          ),
          _RailItem(icon: Icons.settings_rounded, label: 'Settings', selected: section == Section.settings, height: item, onTap: () => onSelect(Section.settings)),
          if (c.settings.developer)
            _RailItem(icon: Icons.insights_rounded, label: 'Diagnostics', selected: section == Section.diagnostics, height: item, onTap: () => onSelect(Section.diagnostics)),
          const Spacer(),
          _RailItem(
            icon: c.fullscreen ? Icons.fullscreen_exit_rounded : Icons.fullscreen_rounded,
            label: c.fullscreen ? 'Window' : 'Full screen',
            selected: false,
            height: item,
            tooltip: 'F11',
            onTap: c.toggleFullscreen,
          ),
          const SizedBox(height: 14),
        ]),
      ),
    );
  }
}

class _RailItem extends StatefulWidget {
  final IconData icon;
  final String label;
  final bool selected, badge;
  final double height;
  final String? tooltip;
  final VoidCallback onTap;
  const _RailItem({required this.icon, required this.label, required this.selected, required this.height, required this.onTap, this.badge = false, this.tooltip});
  @override
  State<_RailItem> createState() => _RailItemState();
}

class _RailItemState extends State<_RailItem> {
  bool _hover = false, _focus = false;
  @override
  Widget build(BuildContext context) {
    final sel = widget.selected;
    final item = Semantics(
      button: true,
      selected: sel,
      label: widget.label,
      excludeSemantics: true,
      child: FocusableActionDetector(
        mouseCursor: SystemMouseCursors.click,
        onShowHoverHighlight: (v) => setState(() => _hover = v),
        onShowFocusHighlight: (v) => setState(() => _focus = v),
        actions: {ActivateIntent: CallbackAction<ActivateIntent>(onInvoke: (_) => widget.onTap())},
        child: GestureDetector(
          onTap: widget.onTap,
          child: Container(
            height: widget.height,
            margin: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              color: sel ? Ui.cyan.withValues(alpha: .18) : _hover ? Colors.white.withValues(alpha: .07) : Colors.transparent,
              border: Border.all(color: _focus ? Colors.white : sel ? Ui.line : Colors.transparent, width: _focus ? 2 : 1.5),
            ),
            child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
              Stack(clipBehavior: Clip.none, children: [
                Icon(widget.icon, size: 28, color: sel ? Ui.cyan : Ui.soft),
                if (widget.badge)
                  Positioned(
                    right: -3,
                    top: -2,
                    child: Container(width: 10, height: 10, decoration: const BoxDecoration(color: Ui.gold, shape: BoxShape.circle)),
                  ),
              ]),
              const SizedBox(height: 4),
              Text(widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: sel ? Colors.white : Ui.soft)),
            ]),
          ),
        ),
      ),
    );
    return widget.tooltip == null ? item : Tooltip(message: widget.tooltip!, child: item);
  }
}

/// Shown behind the game view while it loads (the native view covers it once visible).
class _Launching extends StatelessWidget {
  final DesktopController c;
  const _Launching({required this.c});
  @override
  Widget build(BuildContext context) => ColoredBox(
        color: Ui.navy,
        child: Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const SizedBox(width: 44, height: 44, child: CircularProgressIndicator(strokeWidth: 4, color: Ui.gold)),
            const SizedBox(height: 18),
            Text('Starting ${c.playing?.title ?? ''}…', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
            const SizedBox(height: 18),
            GlowButton(label: 'RESET', icon: Icons.restart_alt_rounded, onPressed: c.resetSession),
          ]),
        ),
      );
}

/// The game is full screen on another display (e.g. a TV); this window keeps the controls.
class _PlayingElsewhere extends StatelessWidget {
  final DesktopController c;
  const _PlayingElsewhere({required this.c});
  @override
  Widget build(BuildContext context) {
    final g = c.playing!, d = c.playingOn, tv = c.castPlaying;
    final s = c.status;
    final name = tv ? c.tvName : (d!.name.isNotEmpty ? d.name : 'Display ${d.index}');
    final reconnecting = c.castPlaying && c.cast?.status == CastStatus.reconnecting;
    final camera = c.p1Camera;
    final controls = Panel(
          border: Ui.line,
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              Icon(tv ? Icons.cast_connected_rounded : d!.isTv ? Icons.tv_rounded : Icons.monitor_rounded, color: Ui.cyan, size: 34),
              const SizedBox(width: 14),
              Expanded(
                child: Text('Playing on $name', style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900)),
              ),
            ]),
            const SizedBox(height: 6),
            Text(g.title, style: const TextStyle(color: Ui.soft, fontSize: 18, fontWeight: FontWeight.w700)),
            const SizedBox(height: 20),
            // One line per player, for the control each one chose.
            if (camera)
              StatusLine(
                color: !c.cameraReady ? Ui.bad : s.tracked && s.calibrated ? Ui.good : Ui.warn,
                label: !c.cameraReady
                    ? (c.cameraError.isEmpty ? 'Camera starting…' : c.cameraError)
                    : s.tracked
                        ? (s.calibrated ? 'Tracking you' : 'Calibrating…')
                        : 'Step into the camera’s view',
              )
            else
              _PhoneLine(c: c, player: 0),
            const SizedBox(height: 8),
            switch (c.settings.opponent(g.id)) {
              'phone' => _PhoneLine(c: c, player: 1),
              'keyboard' => const StatusLine(color: Ui.cyan, label: 'Player 2 · keyboard'),
              _ => const StatusLine(color: Ui.cyan, label: 'Player 2 · computer'),
            },
            if (reconnecting) ...[const SizedBox(height: 8), const StatusLine(color: Ui.warn, label: 'Reconnecting to the TV…')],
            if (c.paused) ...[const SizedBox(height: 8), const StatusLine(color: Ui.gold, label: 'Paused')],
            const SizedBox(height: 24),
            Wrap(spacing: 12, runSpacing: 12, children: [
              GlowButton(
                label: c.paused ? 'Resume' : 'Pause',
                icon: c.paused ? Icons.play_arrow_rounded : Icons.pause_rounded,
                primary: true,
                autofocus: true,
                onPressed: () => c.setPaused(!c.paused),
              ),
              if (camera) GlowButton(label: 'Recalibrate', icon: Icons.my_location_rounded, onPressed: () => c.calibrate(delayMs: 3000)),
              GlowButton(label: 'Restart match', icon: Icons.replay_rounded, onPressed: c.restartMatch),
              GlowButton(label: 'Exit game', icon: Icons.logout_rounded, onPressed: c.exitGame),
              GlowButton(label: 'RESET', icon: Icons.restart_alt_rounded, onPressed: c.resetSession),
            ]),
            const SizedBox(height: 18),
            Text(
                tv && camera
                    ? 'Esc pauses · Stay where the camera can see you; the game plays on the TV.'
                    : tv
                    ? 'Esc pauses · Play with the phone; the game plays on the TV. Keep this app running.'
                    : 'Esc pauses · Alt+F4 on the game screen returns the game to this window.',
                style: const TextStyle(color: Ui.muted, fontWeight: FontWeight.w700)),
          ]),
        );
    // The camera preview is only shown while the webcam plays.
    if (!tv || !camera) {
      return Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 640), child: controls));
    }
    // Casting: the camera page must stay on screen to keep tracking, so it is shown as a preview.
    return Padding(
      padding: const EdgeInsets.all(32),
      child: Row(children: [
        Expanded(
          child: Center(
            child: AspectRatio(
              aspectRatio: c.cameraWidth > 0 && c.cameraHeight > 0 ? c.cameraWidth / c.cameraHeight : 4 / 3,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(18),
                child: GameViewSlot(c: c, placeholder: const ColoredBox(color: Colors.black)),
              ),
            ),
          ),
        ),
        const SizedBox(width: 28),
        SizedBox(width: 520, child: controls),
      ]),
    );
  }
}

/// Where a phone player's controller stands during a game.
class _PhoneLine extends StatelessWidget {
  final DesktopController c;
  final int player;
  const _PhoneLine({required this.c, required this.player});
  @override
  Widget build(BuildContext context) {
    final ok = c.phoneConnected(player);
    return StatusLine(
      color: ok ? Ui.good : Ui.bad,
      label: ok ? 'Player ${player + 1} · phone connected' : 'Player ${player + 1} · phone disconnected',
      detail: ok ? null : 'reopen the page on the phone',
    );
  }
}

class _EngineFailure extends StatelessWidget {
  final DesktopController c;
  const _EngineFailure({required this.c});
  @override
  Widget build(BuildContext context) {
    final missing = c.engineErrorCode == 'runtime_missing';
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 620),
        child: Panel(
          border: Ui.line,
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Icons.extension_off_rounded, size: 40, color: Ui.warn),
            const SizedBox(height: 12),
            Text(missing ? 'One more thing to install' : 'The game engine could not start',
                style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900)),
            const SizedBox(height: 8),
            Text(
              missing
                  ? 'Motion Games uses Microsoft Edge WebView2 to run its 3D games and camera tracking. It is built into Windows 11 and most Windows 10 PCs, but is missing here. Install it (free, from Microsoft), then press Try again.'
                  : c.engineError,
              style: const TextStyle(color: Ui.soft, fontWeight: FontWeight.w700, fontSize: 15, height: 1.4),
            ),
            const SizedBox(height: 22),
            Wrap(spacing: 12, runSpacing: 12, children: [
              if (missing)
                GlowButton(
                  label: 'Get WebView2',
                  icon: Icons.open_in_new_rounded,
                  primary: true,
                  onPressed: () => c.platform.openExternal('https://go.microsoft.com/fwlink/p/?LinkId=2124703'),
                ),
              GlowButton(label: 'Try again', icon: Icons.refresh_rounded, primary: !missing, onPressed: c.retryEngine),
            ]),
          ]),
        ),
      ),
    );
  }
}
