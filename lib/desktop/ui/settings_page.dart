import 'dart:async';

import 'package:flutter/material.dart';

import '../../cast/cast.dart';
import '../desktop_controller.dart';
import '../desktop_settings.dart';
import 'desktop_theme.dart';

class SettingsPage extends StatelessWidget {
  final DesktopController c;
  const SettingsPage({super.key, required this.c});

  @override
  Widget build(BuildContext context) {
    final s = c.settings;
    return LayoutBuilder(builder: (context, box) {
      final pad = (box.maxWidth * .03).clamp(20.0, 48.0);
      final twoColumns = box.maxWidth >= 1100;
      final display = _Section(
        icon: Icons.tv_rounded,
        title: 'Display',
        children: [
          _Toggle('Start games in full screen', 'Press F11 any time to switch. Esc pauses the game.', s.startFullscreen,
              (v) => c.update((s) => s.startFullscreen = v, reconfigure: false)),
          const SizedBox(height: 14),
          Row(children: [
            const Expanded(child: SectionLabel('Play games on')),
            TextButton.icon(onPressed: c.refreshDisplays, icon: const Icon(Icons.refresh_rounded, size: 18), label: const Text('Refresh')),
          ]),
          _DisplayOption(
            icon: Icons.desktop_windows_rounded,
            title: 'This window',
            detail: 'Play where Motion Games is open',
            selected: s.gameDisplay == null || !c.displays.any((d) => d.device == s.gameDisplay && !d.current),
            onTap: () => c.update((s) => s.gameDisplay = null, reconfigure: false),
          ),
          for (final d in c.displays.where((d) => !d.current))
            _DisplayOption(
              icon: d.isTv ? Icons.tv_rounded : Icons.monitor_rounded,
              title: d.name.isNotEmpty ? d.name : 'Display ${d.index}',
              detail: '${d.width}×${d.height}${d.connection == 'hdmi' ? ' · HDMI' : ''} · full screen there, controls stay here',
              selected: s.gameDisplay == d.device,
              onTap: () => c.update((s) => s.gameDisplay = d.device, reconfigure: false),
            ),
          if (c.displays.where((d) => !d.current).isEmpty)
            const Padding(
              padding: EdgeInsets.only(top: 6),
              child: Text('Connect a TV or monitor (for example over HDMI) to play on the big screen while this screen keeps the controls.',
                  style: TextStyle(color: Ui.muted, fontWeight: FontWeight.w700, fontSize: 13)),
            ),
          const SizedBox(height: 16),
          CastSection(c: c),
        ],
      );
      final graphics = _Section(
        icon: Icons.auto_awesome_rounded,
        title: 'Graphics & performance',
        children: [
          const SectionLabel('Quality'),
          SegmentedButton<GraphicsQuality>(
            showSelectedIcon: false,
            segments: const [
              ButtonSegment(value: GraphicsQuality.low, label: Text('Light')),
              ButtonSegment(value: GraphicsQuality.balanced, label: Text('Balanced')),
              ButtonSegment(value: GraphicsQuality.high, label: Text('Sharp')),
            ],
            selected: {s.graphics},
            onSelectionChanged: (v) => c.update((s) => s.graphics = v.first, reconfigure: false),
          ),
          const SizedBox(height: 6),
          const Text('Applies from the next game. Light suits older laptops.', style: TextStyle(color: Ui.muted, fontSize: 13, fontWeight: FontWeight.w700)),
          const SizedBox(height: 16),
          const SectionLabel('Priority'),
          SegmentedButton<String>(
            showSelectedIcon: false,
            segments: const [
              ButtonSegment(value: 'sync', label: Text('Responsive motion')),
              ButtonSegment(value: 'worker', label: Text('Smoother graphics')),
            ],
            selected: {s.pipeline},
            onSelectionChanged: (v) => c.update((s) => s.pipeline = v.first, reconfigure: false),
          ),
          const SizedBox(height: 6),
          const Text(
            'Responsive motion reads your moves on every camera frame. Smoother graphics draws more frames but, on built-in graphics chips, reads moves less often.',
            style: TextStyle(color: Ui.muted, fontSize: 13, fontWeight: FontWeight.w700),
          ),
        ],
      );
      final sound = _Section(icon: Icons.music_note_rounded, title: 'Sound', children: [
        _Toggle('Music', null, s.music, (v) => c.update((s) => s.music = v)),
        _Toggle('Sound effects', null, s.effects, (v) => c.update((s) => s.effects = v)),
      ]);
      final play = _Section(icon: Icons.sports_esports_rounded, title: 'While playing', children: [
        _Toggle('Show camera preview', 'A small mirrored preview in the corner of the game.', s.showPip, (v) => c.update((s) => s.showPip = v)),
        _Toggle('Show body outline', 'Draw the tracked skeleton on camera previews.', s.showSkeleton, (v) => c.update((s) => s.showSkeleton = v)),
        _Toggle('Pause when switching windows', 'Stops the match if Motion Games loses focus.', s.pauseOnBlur, (v) => c.update((s) => s.pauseOnBlur = v)),
      ]);
      final privacy = _Section(icon: Icons.privacy_tip_rounded, title: 'Privacy', children: const [
        Text(
          'Camera images are processed on this computer only. Nothing is recorded, stored or uploaded. The camera turns off when you leave a game or the camera setup.',
          style: TextStyle(color: Ui.soft, fontWeight: FontWeight.w700, fontSize: 14, height: 1.4),
        ),
      ]);
      final developer = _Section(icon: Icons.developer_mode_rounded, title: 'Developer', children: [
        _Toggle('Developer tools', 'Adds the Diagnostics page and an in-game performance overlay.', s.developer, (v) => c.update((s) => s.developer = v)),
      ]);
      final left = [display, graphics];
      final right = [play, sound, privacy, developer];
      return SingleChildScrollView(
        padding: EdgeInsets.all(pad),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 1240),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const Text('Settings', style: TextStyle(fontSize: 34, fontWeight: FontWeight.w900)),
              SizedBox(height: pad * .6),
              if (twoColumns)
                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Expanded(child: Column(children: _spaced(left))),
                  SizedBox(width: pad * .7),
                  Expanded(child: Column(children: _spaced(right))),
                ])
              else
                Column(children: _spaced([...left, ...right])),
            ]),
          ),
        ),
      );
    });
  }

  List<Widget> _spaced(List<Widget> items) => [
        for (var i = 0; i < items.length; i++) ...[if (i > 0) const SizedBox(height: 18), items[i]],
      ];
}

class _Section extends StatelessWidget {
  final IconData icon;
  final String title;
  final List<Widget> children;
  const _Section({required this.icon, required this.title, required this.children});
  @override
  Widget build(BuildContext context) => Panel(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Icon(icon, color: Ui.cyan),
            const SizedBox(width: 10),
            Text(title, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900)),
          ]),
          const SizedBox(height: 14),
          ...children,
        ]),
      );
}

class _Toggle extends StatelessWidget {
  final String title;
  final String? detail;
  final bool value;
  final ValueChanged<bool> onChanged;
  const _Toggle(this.title, this.detail, this.value, this.onChanged);
  @override
  Widget build(BuildContext context) => MergeSemantics(
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: () => onChanged(!value),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                  if (detail != null)
                    Text(detail!, style: const TextStyle(color: Ui.muted, fontWeight: FontWeight.w700, fontSize: 13)),
                ]),
              ),
              const SizedBox(width: 12),
              Switch(value: value, onChanged: onChanged),
            ]),
          ),
        ),
      );
}

class _DisplayOption extends StatelessWidget {
  final IconData icon;
  final String title, detail;
  final bool selected;
  final VoidCallback onTap;

  /// A visible call to action (e.g. "Cast"), so a choice that starts something does not read as a label.
  final String? action;
  const _DisplayOption({required this.icon, required this.title, required this.detail, required this.selected, required this.onTap, this.action});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Semantics(
          selected: selected,
          button: true,
          child: InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: onTap,
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 150),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(14),
                color: selected ? Ui.cyan.withValues(alpha: .14) : Colors.black.withValues(alpha: .2),
                border: Border.all(color: selected ? Ui.cyan : Ui.lineSoft, width: selected ? 2 : 1.5),
              ),
              child: Row(children: [
                Icon(icon, color: selected ? Ui.cyan : Ui.soft, size: 28),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(title, style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16)),
                    Text(detail, style: const TextStyle(color: Ui.muted, fontWeight: FontWeight.w700, fontSize: 13)),
                  ]),
                ),
                if (selected) const Icon(Icons.check_circle_rounded, color: Ui.cyan),
                if (!selected && action != null)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                    decoration: BoxDecoration(color: Ui.cyan, borderRadius: BorderRadius.circular(99)),
                    child: Text(action!, style: const TextStyle(color: Color(0xff0b2233), fontWeight: FontWeight.w900, fontSize: 14)),
                  ),
              ]),
            ),
          ),
        ),
      );
}

/// Google Cast: the TV loads the games from this computer over Wi-Fi; motion stays on this PC.
/// Looking for devices starts the local display server, so Windows may ask to allow network access.
/// Shown in Settings › Display and, from the game setup panel, in a dialog.
class CastSection extends StatefulWidget {
  final DesktopController c;
  const CastSection({super.key, required this.c});
  @override
  State<CastSection> createState() => _CastSectionState();
}

class _CastSectionState extends State<CastSection> {
  CastController? _scanning;
  Timer? _searchEnds;

  /// How long one search for TVs runs. A search that never ends reads as "stuck loading".
  static const searchFor = Duration(seconds: 15);

  @override
  void initState() {
    super.initState();
    final cast = widget.c.cast;
    if (cast != null) _scan(cast);
  }

  void _scan(CastController cast) {
    if (_scanning != null) return;
    _scanning = cast..startScan();
    _searchEnds?.cancel();
    _searchEnds = Timer(searchFor, _stopSearch);
  }

  void _stopSearch() {
    _searchEnds?.cancel();
    _searchEnds = null;
    _scanning?.stopScan();
    _scanning = null;
    if (mounted) setState(() {});
  }

  Future<void> _enable() async {
    final cast = await widget.c.enableCast();
    if (cast != null && mounted) setState(() => _scan(cast));
  }

  @override
  void dispose() {
    _searchEnds?.cancel();
    _scanning?.stopScan(notify: false);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.c, cast = c.cast;
    const note = TextStyle(color: Ui.muted, fontWeight: FontWeight.w700, fontSize: 13);
    final children = <Widget>[
      const SectionLabel('Cast to a TV (Google Cast)'),
    ];
    if (cast == null) {
      children
        ..add(const Text(
            'For Chromecast and TVs with Google Cast on the same Wi-Fi. The TV shows the game (in two-player Smash Tennis, Player 2’s view); your camera and controls stay on this computer. '
            'Windows may ask once to allow Motion Games on your private network.',
            style: note))
        ..add(const SizedBox(height: 10))
        ..add(Align(
          alignment: Alignment.centerLeft,
          child: GlowButton(label: 'Find Cast devices', icon: Icons.cast_rounded, onPressed: _enable),
        ));
      if (c.castError.isNotEmpty) children.add(Padding(padding: const EdgeInsets.only(top: 8), child: Text(c.castError, style: const TextStyle(color: Ui.bad, fontWeight: FontWeight.w700))));
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children);
    }
    final active = cast.device;
    if (active != null && cast.status != CastStatus.idle) {
      final label = switch (cast.status) {
        CastStatus.connecting => 'Opening the game display on the TV… this can take up to 30 seconds.',
        CastStatus.reconnecting => 'Reconnecting…',
        _ => c.castPlaying ? 'Playing on the TV' : 'Connected · press Play and the game opens on the TV',
      };
      children.add(_DisplayOption(
        icon: Icons.cast_connected_rounded,
        title: active.name,
        detail: label,
        selected: true,
        onTap: () {},
      ));
      children.add(Align(
        alignment: Alignment.centerLeft,
        child: GlowButton(
          label: cast.status == CastStatus.connecting ? 'Cancel' : 'Stop casting',
          icon: Icons.cancel_presentation_rounded,
          onPressed: cast.disconnect,
        ),
      ));
    } else {
      final devices = cast.devices, searching = _scanning != null;
      if (devices.isNotEmpty) {
        children.add(const Padding(
          padding: EdgeInsets.only(bottom: 8),
          child: Text('Choose your TV to start casting:', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
        ));
      }
      for (final d in devices) {
        children.add(_DisplayOption(
          icon: Icons.cast_rounded,
          title: d.name,
          detail: '${d.model.isNotEmpty ? '${d.model} · ' : ''}${d.host}',
          selected: false,
          action: 'Cast',
          onTap: () {
            _stopSearch();
            cast.connect(d);
          },
        ));
      }
      children.add(Row(children: [
        if (searching) ...[
          const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
          const SizedBox(width: 10),
          const Expanded(child: Text('Searching for TVs on this Wi-Fi…', style: note)),
        ] else ...[
          Expanded(
            child: Text(devices.isEmpty ? 'No Cast TVs found. Check the TV is on and on the same Wi-Fi.' : 'Not listed? Check the TV is on and on the same Wi-Fi.', style: note),
          ),
          TextButton.icon(
            onPressed: () => setState(() => _scan(cast)),
            icon: const Icon(Icons.refresh_rounded, size: 18),
            label: const Text('Search again'),
          ),
        ],
      ]));
    }
    final url = c.tvUrl;
    if (url != null && !c.castReady) {
      children.add(Padding(
        padding: const EdgeInsets.only(top: 8),
        child: SelectableText(
            c.tvReady ? 'A TV browser is connected · press Play and the game opens there.' : 'No Cast? Open $url in the TV’s web browser instead.',
            style: note),
      ));
    }
    final error = cast.error;
    if (error != null && error.isNotEmpty) {
      children.add(Padding(padding: const EdgeInsets.only(top: 8), child: Text(error, style: const TextStyle(color: Ui.warn, fontWeight: FontWeight.w700, fontSize: 13))));
    }
    children.add(Align(
      alignment: Alignment.centerLeft,
      child: TextButton.icon(
        onPressed: () {
          _stopSearch();
          c.disableCast();
        },
        icon: const Icon(Icons.power_settings_new_rounded, size: 18),
        label: const Text('Turn off TV connection · play on this computer'),
      ),
    ));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children);
  }
}
