import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../catalog.dart';
import '../desktop_controller.dart';
import 'desktop_theme.dart';
import 'qr_view.dart';
import 'settings_page.dart' show CastSection;

/// Game library: the selected game's artwork fills the window; title, how-to-play, session options
/// and Play sit together so a game can be chosen, configured and started without changing screens.
class LibraryPage extends StatelessWidget {
  final DesktopController c;
  final VoidCallback onSetupCamera;
  const LibraryPage({super.key, required this.c, required this.onSetupCamera});

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, box) {
        final w = box.maxWidth, h = box.maxHeight;
        final pad = (w * .035).clamp(20.0, 56.0);
        final shelfH = (h * .2).clamp(112.0, 230.0);
        final panelW = (w * .32).clamp(330.0, 460.0);
        final narrow = w < 1060;
        return Shortcuts(
          shortcuts: const {
            SingleActivator(LogicalKeyboardKey.enter, control: true):
                _PlayIntent(),
          },
          child: Actions(
            actions: {
              _PlayIntent: CallbackAction<_PlayIntent>(
                onInvoke: (_) => c.play(),
              ),
            },
            child: Padding(
              padding: EdgeInsets.fromLTRB(pad, pad * .7, pad, pad * .6),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _TopBar(c: c, onSetupCamera: onSetupCamera),
                  SizedBox(height: pad * .5),
                  Expanded(
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Expanded(
                          child: _GameIntro(
                            game: c.selected,
                            compact: narrow || h < 700,
                            // Phones still to join: their codes take the place of the instructions.
                            replacement: _waitingForPhones(c)
                                ? _JoinCard(c: c, compact: narrow || h < 700)
                                : null,
                          ),
                        ),
                        SizedBox(width: pad * .8),
                        SizedBox(
                          width: panelW,
                          child: SessionPanel(c: c),
                        ),
                      ],
                    ),
                  ),
                  SizedBox(height: pad * .5),
                  SizedBox(
                    height: shelfH,
                    child: _Shelf(c: c, height: shelfH),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

class _PlayIntent extends Intent {
  const _PlayIntent();
}

class _TopBar extends StatelessWidget {
  final DesktopController c;
  final VoidCallback onSetupCamera;
  const _TopBar({required this.c, required this.onSetupCamera});
  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 56,
      child: Row(
        children: [
          Image.asset(
            'assets/images/logo.png',
            height: 56,
            cacheHeight: 112,
            filterQuality: FilterQuality.medium,
            semanticLabel: 'Motion Games',
          ),
          const Spacer(),
          Tooltip(
            message: 'Exit all games and reset all controllers',
            child: OutlinedButton.icon(
              key: const Key('home-session-reset'),
              onPressed: c.resetSession,
              icon: const Icon(Icons.restart_alt_rounded),
              label: const Text('RESET'),
              style: OutlinedButton.styleFrom(foregroundColor: Ui.cyan),
            ),
          ),
          const SizedBox(width: 12),
          _CameraBadge(c: c, onTap: onSetupCamera),
        ],
      ),
    );
  }
}

class _CameraBadge extends StatefulWidget {
  final DesktopController c;
  final VoidCallback onTap;
  const _CameraBadge({required this.c, required this.onTap});
  @override
  State<_CameraBadge> createState() => _CameraBadgeState();
}

class _CameraBadgeState extends State<_CameraBadge> {
  bool _hover = false;
  @override
  Widget build(BuildContext context) {
    final c = widget.c;
    final (color, label) = switch (c.engine) {
      EngineState.failed => (Ui.bad, 'Motion tracking unavailable'),
      EngineState.starting => (Ui.warn, 'Starting motion tracking…'),
      EngineState.ready =>
        c.modelState == 'ready'
            ? (c.settings.setupDone || c.settings.p1Control == 'phone'
                  ? (Ui.good, 'Motion ready · ${c.delegate}')
                  : (Ui.warn, 'Set up your camera'))
            : c.modelState == 'error'
            ? (Ui.bad, 'Pose model failed')
            : (Ui.warn, 'Loading pose model…'),
    };
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: Tooltip(
        message: 'Camera & motion setup',
        child: GestureDetector(
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 150),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            decoration: BoxDecoration(
              color: _hover ? Ui.panelSolid : Ui.panel,
              borderRadius: BorderRadius.circular(99),
              border: Border.all(
                color: _hover ? Ui.line : Ui.lineSoft,
                width: 1.5,
              ),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.videocam_rounded, size: 20, color: Ui.soft),
                const SizedBox(width: 10),
                ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 320),
                  child: StatusLine(color: color, label: label),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _GameIntro extends StatelessWidget {
  final DesktopGame game;
  final bool compact;
  final Widget? replacement;
  const _GameIntro({
    required this.game,
    required this.compact,
    this.replacement,
  });
  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, box) {
        // Scale the hero type with both dimensions so short windows keep room for instructions.
        final titleSize = math
            .min(box.maxWidth * .085, box.maxHeight * .13)
            .clamp(34.0, 84.0);
        final roomy = box.maxHeight > 430;
        return AnimatedSwitcher(
          duration: const Duration(milliseconds: 260),
          transitionBuilder: (child, a) => FadeTransition(
            opacity: a,
            child: SlideTransition(
              position: Tween(
                begin: const Offset(-.02, 0),
                end: Offset.zero,
              ).animate(a),
              child: child,
            ),
          ),
          child: Column(
            key: ValueKey('${game.id}${replacement != null}'),
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                game.genre.toUpperCase(),
                style: TextStyle(
                  color: game.accent,
                  fontWeight: FontWeight.w900,
                  letterSpacing: 2,
                  fontSize: 15,
                  shadows: _shadow,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                game.title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: titleSize,
                  height: 1.05,
                  fontWeight: FontWeight.w900,
                  shadows: _shadow,
                ),
              ),
              if (roomy) ...[
                const SizedBox(height: 4),
                Text(
                  game.tagline,
                  style: TextStyle(
                    fontSize: (titleSize * .32).clamp(16, 24),
                    color: Ui.soft,
                    fontWeight: FontWeight.w700,
                    shadows: _shadow,
                  ),
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [for (final t in game.tags) TagChip(t)],
                ),
              ],
              SizedBox(height: roomy ? 18 : 10),
              Flexible(
                child:
                    replacement ??
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 580),
                      child: Panel(
                        padding: EdgeInsets.fromLTRB(
                          18,
                          compact ? 12 : 16,
                          18,
                          compact ? 12 : 16,
                        ),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const SectionLabel('How to play'),
                            Flexible(
                              child: _ScrollArea(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    for (final hint in game.controls)
                                      Padding(
                                        padding: EdgeInsets.symmetric(
                                          vertical: compact ? 4 : 6,
                                        ),
                                        child: Row(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Container(
                                              width: 34,
                                              height: 34,
                                              decoration: BoxDecoration(
                                                color: game.accent.withValues(
                                                  alpha: .18,
                                                ),
                                                borderRadius:
                                                    BorderRadius.circular(10),
                                              ),
                                              child: Icon(
                                                hint.icon,
                                                color: game.accent,
                                                size: 20,
                                              ),
                                            ),
                                            const SizedBox(width: 14),
                                            Expanded(
                                              child: Padding(
                                                padding: const EdgeInsets.only(
                                                  top: 6,
                                                ),
                                                child: Text.rich(
                                                  TextSpan(
                                                    children: [
                                                      TextSpan(
                                                        text:
                                                            '${hint.action}  ',
                                                        style: const TextStyle(
                                                          fontWeight:
                                                              FontWeight.w900,
                                                          fontSize: 16,
                                                        ),
                                                      ),
                                                      TextSpan(
                                                        text: hint.how,
                                                        style: const TextStyle(
                                                          color: Ui.soft,
                                                          fontWeight:
                                                              FontWeight.w600,
                                                          fontSize: 15,
                                                          height: 1.3,
                                                        ),
                                                      ),
                                                    ],
                                                  ),
                                                ),
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                    const SizedBox(height: 6),
                                    Row(
                                      children: [
                                        const Icon(
                                          Icons.center_focus_strong_rounded,
                                          size: 18,
                                          color: Ui.muted,
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Text(
                                            'Camera needs to see: ${game.framing}',
                                            style: const TextStyle(
                                              color: Ui.muted,
                                              fontWeight: FontWeight.w700,
                                              fontSize: 13.5,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
              ),
            ],
          ),
        );
      },
    );
  }
}

const _shadow = [
  Shadow(color: Color(0xcc000000), blurRadius: 18, offset: Offset(0, 2)),
];

/// Session options for the selected game, readiness and the Play button.
class SessionPanel extends StatelessWidget {
  final DesktopController c;
  const SessionPanel({super.key, required this.c});

  @override
  Widget build(BuildContext context) {
    final g = c.selected, s = c.settings;
    final canPlay = c.engine == EngineState.ready && c.modelState != 'error';
    return Align(
      alignment: Alignment.topCenter,
      child: Panel(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
        border: Ui.line,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Game setup',
              style: TextStyle(fontSize: 19, fontWeight: FontWeight.w900),
            ),
            const SizedBox(height: 12),
            Flexible(
              child: _ScrollArea(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    ..._options(g, s),
                    if (g.keyboardPlayer2 != null &&
                        s.opponent(g.id) == 'keyboard') ...[
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          const Icon(
                            Icons.keyboard_rounded,
                            size: 18,
                            color: Ui.muted,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              'Player 2: ${g.keyboardPlayer2}',
                              style: const TextStyle(
                                color: Ui.muted,
                                fontWeight: FontWeight.w700,
                                fontSize: 13,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ),
            const SizedBox(height: 10),
            _TvRow(c: c),
            const SizedBox(height: 10),
            _Readiness(c: c),
            const SizedBox(height: 14),
            GlowButton(
              label: 'Play',
              icon: Icons.play_arrow_rounded,
              primary: true,
              height: 60,
              shortcut: 'Ctrl+Enter',
              onPressed: canPlay ? () => c.play() : null,
            ),
          ],
        ),
      ),
    );
  }

  List<Widget> _options(DesktopGame g, dynamic s) {
    Widget field(String label, Widget child) => Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [SectionLabel(label), child],
      ),
    );
    Widget choice<T>(
      T value,
      Map<T, String> options,
      ValueChanged<T> onChanged,
    ) => SegmentedButton<T>(
      showSelectedIcon: false,
      segments: [
        for (final e in options.entries)
          ButtonSegment(
            value: e.key,
            label: Text(e.value, overflow: TextOverflow.ellipsis),
          ),
      ],
      selected: {value},
      onSelectionChanged: (v) => onChanged(v.first),
    );
    final p1Phone = c.usesPhone(c.selected, 0);
    final controls = [
      if (c.selected.id != 'golf')
        field(
          'Player 1',
          choice(c.settings.p1Control, const {
            'camera': 'Camera',
            'phone': 'Phone',
          }, (v) => c.update((s) => s.p1Control = v)),
        ),
      Transform.translate(
        offset: const Offset(0, -8),
        child: p1Phone
            ? _PhoneStatus(c: c, player: 0)
            : const _ControlHint('Play by moving in front of the webcam'),
      ),
    ];
    Widget opponent(Map<String, String> labels) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          field(
            'Player 2',
            choice(
              c.settings.opponent(g.id),
              labels,
              (v) => c.update((s) => s.setOpponent(g.id, v)),
            ),
          ),
          Transform.translate(
            offset: const Offset(0, -8),
            child: switch (c.settings.opponent(g.id)) {
              'phone' => _PhoneStatus(c: c, player: 1),
              // Key presses reach the game only in this window; a TV has no keyboard of its own.
              'keyboard' when c.tvReady => const _ControlHint(
                'The keyboard works only when the game is on this computer. Choose Phone to play on the TV.',
                warn: true,
              ),
              'keyboard' => const _ControlHint(
                'Arrow keys move · ↑ attacks · ↓ shields',
              ),
              _ => const _ControlHint('The computer plays Player 2'),
            },
          ),
        ],
      );
    }

    final hand = field(
      'Sword / swing hand',
      choice(c.settings.rightHand, const {
        true: 'Right',
        false: 'Left',
      }, (v) => c.update((s) => s.rightHand = v)),
    );
    switch (g.id) {
      case 'tennis':
        final versus = c.settings.tennisOpponent == 'phone';
        return [
          ...controls,
          opponent(const {'cpu': 'Computer', 'phone': 'Phone'}),
          if (!p1Phone)
            field(
              'Play style',
              choice(c.settings.tennisStyle, const {
                'family': 'Family',
                'advanced': 'Advanced',
              }, (v) => c.update((s) => s.tennisStyle = v)),
            ),
          field(
            versus ? 'Timing' : 'CPU level',
            choice(c.settings.tennisLevel, const {
              'easy': 'Easy',
              'normal': 'Normal',
              'hard': 'Hard',
            }, (v) => c.update((s) => s.tennisLevel = v)),
          ),
          Text(
            p1Phone
                ? 'Your player runs to the ball. Tap Swing on your phone when the ring closes on it.'
                : c.settings.tennisStyle == 'family'
                ? 'Family: your player runs to the ball. Swing when the ring closes on it. Either arm works.'
                : 'Advanced: you move your player. Stand back so your hips are in view.',
            style: const TextStyle(
              color: Ui.muted,
              fontWeight: FontWeight.w700,
              fontSize: 13,
            ),
          ),
        ];
      case 'bowling':
        final mode = c.settings.bowlingMode;
        return [
          ...controls,
          field(
            'Bowlers',
            choice(
              c.settings.bowlingPlayers,
              const {1: '1', 2: '2', 3: '3', 4: '4'},
              (v) => c.update((s) => s.bowlingPlayers = v),
            ),
          ),
          field(
            'Mode',
            choice(mode, const {
              'little': 'Little',
              'family': 'Family',
              'pro': 'Pro',
            }, (v) => c.update((s) => s.bowlingMode = v)),
          ),
          field(
            'Game length',
            choice(c.settings.bowlingFrames, const {
              3: '3 frames',
              10: '10 frames',
            }, (v) => c.update((s) => s.bowlingFrames = v)),
          ),
          field(
            'First bowler',
            choice(
              c.settings.bowlingCharacter,
              const {'muku': 'Muku', 'jemima': 'Jemima'},
              (v) => c.update((s) => s.bowlingCharacter = v),
            ),
          ),
          if (!p1Phone) hand,
          Text(
            switch (mode) {
              'little' =>
                'Little: bumpers on, gentle aim help and steadier power. Bowlers take turns.',
              'family' =>
                'Family: bumpers on and a light assist. Bowlers take turns.',
              _ =>
                'Pro: no bumpers or assist. A swing also moves on to the next frame.',
            },
            style: const TextStyle(
              color: Ui.muted,
              fontWeight: FontWeight.w700,
              fontSize: 13,
            ),
          ),
        ];
      case 'golf':
        return [
          ...controls,
          const Text(
            'Use the companion app for motion putting, or open the phone controller in a browser for touch.',
            style: TextStyle(color: Ui.muted),
          ),
        ];
      default:
        return [
          ...controls,
          opponent(const {
            'cpu': 'Computer',
            'keyboard': 'Keyboard',
            'phone': 'Phone',
          }),
          if (!p1Phone) hand,
        ];
    }
  }
}

class _PortraitButton extends StatefulWidget {
  final String asset, label;
  final bool selected;
  final double size;
  final VoidCallback onTap;
  const _PortraitButton({
    required this.asset,
    required this.selected,
    required this.size,
    required this.onTap,
    required this.label,
  });
  @override
  State<_PortraitButton> createState() => _PortraitButtonState();
}

class _PortraitButtonState extends State<_PortraitButton> {
  bool _hover = false, _focus = false;
  @override
  Widget build(BuildContext context) {
    final lit = widget.selected || _hover || _focus;
    return Semantics(
      button: true,
      selected: widget.selected,
      label: widget.label,
      child: FocusableActionDetector(
        mouseCursor: SystemMouseCursors.click,
        onShowHoverHighlight: (v) => setState(() => _hover = v),
        onShowFocusHighlight: (v) => setState(() => _focus = v),
        actions: {
          ActivateIntent: CallbackAction<ActivateIntent>(
            onInvoke: (_) => widget.onTap(),
          ),
        },
        child: GestureDetector(
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 140),
            width: widget.size,
            height: widget.size,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              border: Border.all(
                color: widget.selected
                    ? Ui.gold
                    : _focus
                    ? Colors.white
                    : lit
                    ? Ui.line
                    : Colors.white24,
                width: widget.selected || _focus ? 3 : 2,
              ),
              boxShadow: widget.selected
                  ? [
                      BoxShadow(
                        color: Ui.gold.withValues(alpha: .5),
                        blurRadius: 12,
                      ),
                    ]
                  : null,
            ),
            child: ClipOval(
              child: Opacity(
                opacity: lit ? 1 : .7,
                child: Image.asset(
                  widget.asset,
                  fit: BoxFit.cover,
                  cacheWidth: 128,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// True while the selected game uses a phone for a player whose phone has not joined yet.
bool _waitingForPhones(DesktopController c) =>
    [0, 1].any((i) => c.usesPhone(c.selected, i) && !c.phoneConnected(i));

const _playerColors = [Color(0xffff9b80), Color(0xff7fe6a8)];

/// Joining as a phone controller, in the wide area beside the setup panel: one large QR code per
/// player that uses a phone, side by side. Each QR works in a browser or Companion.
class _JoinCard extends StatelessWidget {
  final DesktopController c;
  final bool compact;
  const _JoinCard({required this.c, required this.compact});

  @override
  Widget build(BuildContext context) {
    final players = [
      for (final i in [0, 1])
        if (c.usesPhone(c.selected, i)) i,
    ];
    const note = TextStyle(
      color: Ui.soft,
      fontWeight: FontWeight.w700,
      fontSize: 14,
      height: 1.3,
    );
    final ready = c.phoneUrl(0) != null || c.phoneUrl(1) != null;
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 640),
      child: Panel(
        padding: EdgeInsets.fromLTRB(
          20,
          compact ? 12 : 16,
          20,
          compact ? 10 : 14,
        ),
        child: LayoutBuilder(
          builder: (context, box) {
            // The codes take what the card can give them: two side by side, scannable from a sofa.
            // Height left for the codes after the parts shown: label, sentence (dropped when short), player
            // badge and status under each code, and the other-address link.
            final tileW =
                (box.maxWidth - 16 * (players.length - 1)) / players.length;
            final tall = !box.maxHeight.isFinite || box.maxHeight > 330;
            final address = ready && c.phoneAddresses.length > 1;
            final overhead =
                26 +
                (tall ? 62 : 6) +
                38 +
                10 +
                8 +
                24 +
                (address ? 40 : 0) +
                12;
            final fromHeight = box.maxHeight.isFinite
                ? box.maxHeight - overhead
                : 220.0;
            final qr = math.min(tileW - 24, fromHeight).clamp(72.0, 220.0);
            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SectionLabel('Join with your phone'),
                if (tall || !ready)
                  Text(
                    ready
                        ? 'Scan the same QR in a browser for touch controls or in Companion for native motion. Keep the phone on this Wi-Fi.'
                        : c.phoneError.isNotEmpty
                        ? c.phoneError
                        : c.phonePairingTlsError != null
                        ? c.phonePairingTlsError!
                        : c.phonePairingTlsStarting
                        ? 'Preparing the shared pairing QR…'
                        : c.phoneServerStarting
                        ? 'Starting… If Windows asks, allow Motion Games on private networks.'
                        : 'Connect this computer to Wi-Fi or a home network.',
                    style: note.copyWith(
                      color: c.phoneError.isNotEmpty ? Ui.bad : Ui.soft,
                    ),
                  ),
                SizedBox(height: tall ? 14 : 4),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    for (final (n, i) in players.indexed) ...[
                      if (n > 0) const SizedBox(width: 16),
                      Expanded(
                        child: _JoinTile(
                          key: ValueKey(i),
                          c: c,
                          player: i,
                          qr: qr,
                        ),
                      ),
                    ],
                  ],
                ),
                if (address)
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton.icon(
                      onPressed: c.tryNextPhoneAddress,
                      icon: const Icon(Icons.swap_horiz_rounded, size: 18),
                      style: TextButton.styleFrom(
                        foregroundColor: Ui.cyan,
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                      ),
                      label: Text(
                        'Page not loading? Try another address (now ${c.phoneAddress})',
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 13,
                        ),
                      ),
                    ),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _JoinTile extends StatelessWidget {
  final DesktopController c;
  final int player;
  final double qr;
  const _JoinTile({
    super.key,
    required this.c,
    required this.player,
    required this.qr,
  });

  @override
  Widget build(BuildContext context) {
    final c = this.c;
    final player = this.player;
    final url = c.phoneUrl(player);
    final connected = c.phoneConnected(player), color = _playerColors[player];
    return Column(
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              decoration: BoxDecoration(
                color: color,
                borderRadius: BorderRadius.circular(99),
              ),
              child: Text(
                'PLAYER ${player + 1}',
                style: const TextStyle(
                  color: Color(0xff0b2233),
                  fontWeight: FontWeight.w900,
                  fontSize: 13,
                  letterSpacing: 1,
                ),
              ),
            ),
            if (url != null && !connected)
              IconButton(
                tooltip: 'Copy link',
                visualDensity: VisualDensity.compact,
                icon: const Icon(Icons.link_rounded, size: 20, color: Ui.muted),
                onPressed: () {
                  Clipboard.setData(ClipboardData(text: url));
                  ScaffoldMessenger.maybeOf(context)?.showSnackBar(
                    SnackBar(content: Text('Player ${player + 1} link copied')),
                  );
                },
              ),
          ],
        ),
        const SizedBox(height: 10),
        SizedBox(
          width: qr,
          height: qr,
          child: connected
              ? DecoratedBox(
                  decoration: BoxDecoration(
                    color: Ui.good.withValues(alpha: .12),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: Ui.good, width: 2),
                  ),
                  child: const Center(
                    child: Icon(
                      Icons.smartphone_rounded,
                      color: Ui.good,
                      size: 48,
                    ),
                  ),
                )
              : url == null
              ? DecoratedBox(
                  decoration: BoxDecoration(
                    color: const Color(0x14ffffff),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: const Center(
                    child: SizedBox(
                      width: 28,
                      height: 28,
                      child: CircularProgressIndicator(strokeWidth: 3),
                    ),
                  ),
                )
              : QrView(data: url, size: qr),
        ),
        const SizedBox(height: 8),
        StatusLine(
          color: connected
              ? Ui.good
              : c.phonePairingTlsError != null
              ? Ui.bad
              : Ui.warn,
          label: connected
              ? 'Phone connected'
              : url == null
              ? c.phonePairingTlsError ??
                    (c.phonePairingTlsStarting
                        ? 'Preparing shared pairing QR'
                        : 'Secure pairing unavailable')
              : 'Scan with browser or Companion',
        ),
      ],
    );
  }
}

/// One line under a player's choice in the setup panel saying what that choice means.
class _ControlHint extends StatelessWidget {
  final String text;
  final bool warn;
  const _ControlHint(this.text, {this.warn = false});
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 6),
    child: Text(
      text,
      style: TextStyle(
        color: warn ? Ui.warn : Ui.muted,
        fontWeight: FontWeight.w700,
        fontSize: 13,
      ),
    ),
  );
}

/// One line under a player's choice in the setup panel: where that player's phone stands.
class _PhoneStatus extends StatelessWidget {
  final DesktopController c;
  final int player;
  const _PhoneStatus({required this.c, required this.player});
  @override
  Widget build(BuildContext context) {
    final connected = c.phoneConnected(player);
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: StatusLine(
        color: connected ? Ui.good : Ui.warn,
        label: connected ? 'Phone connected' : 'Scan the code on the left',
      ),
    );
  }
}

/// Where to play: the TV connection, reachable from game setup (the same controls as Settings › Display).
class _TvRow extends StatelessWidget {
  final DesktopController c;
  const _TvRow({required this.c});

  void _open(BuildContext context) => showDialog<void>(
    context: context,
    builder: (context) => Dialog(
      backgroundColor: Colors.transparent,
      insetPadding: const EdgeInsets.all(40),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 560),
        child: Panel(
          border: Ui.line,
          child: ListenableBuilder(
            listenable: c,
            builder: (context, _) => SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  CastSection(c: c),
                  const SizedBox(height: 12),
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton(
                      onPressed: () => Navigator.of(context).pop(),
                      child: const Text('Done'),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final needed = c.selected.id == 'tennis' && c.usesPhone(c.selected, 1);
    final String label;
    if (c.tvReady) {
      label = needed ? 'TV: Player 2’s view' : 'TV: ${c.tvName}';
    } else {
      label = needed ? 'No TV · one shared screen' : 'No TV connected';
    }
    return Row(
      children: [
        Icon(
          c.tvReady ? Icons.cast_connected_rounded : Icons.cast_rounded,
          size: 18,
          color: c.tvReady ? Ui.good : Ui.muted,
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            label,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              color: Ui.muted,
              fontWeight: FontWeight.w700,
              fontSize: 13,
            ),
          ),
        ),
        TextButton(
          onPressed: () => _open(context),
          style: TextButton.styleFrom(
            foregroundColor: Ui.cyan,
            minimumSize: const Size(0, 32),
          ),
          child: Text(
            c.tvReady ? 'TV settings' : 'Cast to TV',
            style: const TextStyle(fontWeight: FontWeight.w800),
          ),
        ),
      ],
    );
  }
}

class _Readiness extends StatelessWidget {
  final DesktopController c;
  const _Readiness({required this.c});
  @override
  Widget build(BuildContext context) {
    if (c.engine == EngineState.failed) {
      return const StatusLine(
        color: Ui.bad,
        label: 'Motion tracking unavailable',
        detail: 'see Camera',
      );
    }
    if (c.modelState == 'error') {
      return const StatusLine(
        color: Ui.bad,
        label: 'Pose model failed to load',
      );
    }
    final display = c.settings.gameDisplay == null
        ? null
        : c.displays
              .where((d) => d.device == c.settings.gameDisplay && !d.current)
              .firstOrNull;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Phone players' status sits under their choice above; only the camera needs a line here.
        if (!c.usesPhone(c.selected, 0)) ...[
          StatusLine(
            color: c.settings.setupDone ? Ui.good : Ui.warn,
            label: c.settings.setupDone
                ? 'Camera set up'
                : 'Camera setup recommended',
          ),
          const SizedBox(height: 8),
        ],
        StatusLine(
          color: Ui.cyan,
          label:
              c.tvReady &&
                  c.selected.id == 'tennis' &&
                  c.usesPhone(c.selected, 1)
              ? 'Plays here · Player 2 view on ${c.tvName}'
              : c.tvReady
              ? 'Plays on ${c.tvName}'
              : display != null
              ? 'Plays on ${display.name.isNotEmpty ? display.name : 'Display ${display.index}'}'
              : c.settings.startFullscreen
              ? 'Plays full screen'
              : 'Plays in this window',
        ),
      ],
    );
  }
}

class _Shelf extends StatelessWidget {
  final DesktopController c;
  final double height;
  const _Shelf({required this.c, required this.height});
  @override
  Widget build(BuildContext context) {
    final cardH = height - 30;
    final cardW = cardH * 4 / 3;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            const Text(
              'GAMES',
              style: TextStyle(
                fontWeight: FontWeight.w900,
                letterSpacing: 1.6,
                fontSize: 13,
                color: Ui.soft,
              ),
            ),
            const SizedBox(width: 10),
            Text(
              '${desktopGames.length} available',
              style: const TextStyle(
                color: Ui.muted,
                fontWeight: FontWeight.w700,
                fontSize: 13,
              ),
            ),
            const Spacer(),
            const KeyCap('['),
            const SizedBox(width: 4),
            const KeyCap(']'),
            const SizedBox(width: 8),
            const Text(
              'switch game',
              style: TextStyle(
                color: Ui.muted,
                fontWeight: FontWeight.w700,
                fontSize: 13,
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Expanded(
          child: FocusTraversalGroup(
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              clipBehavior: Clip.none,
              itemCount: desktopGames.length + 1,
              separatorBuilder: (_, _) => const SizedBox(width: 18),
              itemBuilder: (context, i) {
                if (i == desktopGames.length) {
                  return _ComingSoon(width: cardW, height: cardH);
                }
                final g = desktopGames[i];
                return _GameCard(
                  game: g,
                  width: cardW,
                  height: cardH,
                  selected: g == c.selected,
                  onSelect: () => c.select(g),
                  onPlay: () => c.play(g),
                );
              },
            ),
          ),
        ),
      ],
    );
  }
}

class _GameCard extends StatefulWidget {
  final DesktopGame game;
  final double width, height;
  final bool selected;
  final VoidCallback onSelect, onPlay;
  const _GameCard({
    required this.game,
    required this.width,
    required this.height,
    required this.selected,
    required this.onSelect,
    required this.onPlay,
  });
  @override
  State<_GameCard> createState() => _GameCardState();
}

class _GameCardState extends State<_GameCard> {
  bool _hover = false, _focus = false;
  @override
  Widget build(BuildContext context) {
    final lit = _hover || _focus;
    final sel = widget.selected;
    return Semantics(
      button: true,
      selected: sel,
      label: widget.game.title,
      child: FocusableActionDetector(
        mouseCursor: SystemMouseCursors.click,
        onShowHoverHighlight: (v) => setState(() => _hover = v),
        onShowFocusHighlight: (v) {
          setState(() => _focus = v);
          if (v) widget.onSelect();
        },
        actions: {
          ActivateIntent: CallbackAction<ActivateIntent>(
            onInvoke: (_) => widget.onPlay(),
          ),
        },
        child: GestureDetector(
          onTap: widget.onSelect,
          onDoubleTap: widget.onPlay,
          child: AnimatedScale(
            scale: sel
                ? 1.0
                : lit
                ? .97
                : .92,
            duration: const Duration(milliseconds: 160),
            child: AnimatedOpacity(
              opacity: sel || lit ? 1 : .72,
              duration: const Duration(milliseconds: 160),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 160),
                width: widget.width,
                height: widget.height,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(widget.height * .1),
                  border: _focus
                      ? Border.all(color: Colors.white, width: 2.5)
                      : null,
                ),
                child: Stack(
                  fit: StackFit.expand,
                  clipBehavior: Clip.none,
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(widget.height * .1),
                      child: Image.asset(
                        widget.game.card,
                        fit: BoxFit.contain,
                        cacheWidth: (widget.width * 2).round(),
                        semanticLabel: widget.game.title,
                      ),
                    ),
                    if (sel)
                      Positioned(
                        left: widget.width * .3,
                        right: widget.width * .3,
                        bottom: -10,
                        height: 5,
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            color: Ui.gold,
                            borderRadius: BorderRadius.circular(3),
                            boxShadow: [
                              BoxShadow(
                                color: Ui.gold.withValues(alpha: .8),
                                blurRadius: 10,
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ComingSoon extends StatelessWidget {
  final double width, height;
  const _ComingSoon({required this.width, required this.height});
  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.symmetric(
      vertical: height * .1,
      horizontal: width * .04,
    ),
    child: Container(
      width: width * .92,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(height * .1),
        border: Border.all(color: Colors.white24, width: 2),
        color: Colors.black.withValues(alpha: .25),
      ),
      child: const FittedBox(
        fit: BoxFit.scaleDown,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.auto_awesome_rounded, color: Ui.muted, size: 28),
            SizedBox(height: 6),
            Text(
              'More games\ncoming soon',
              textAlign: TextAlign.center,
              style: TextStyle(color: Ui.muted, fontWeight: FontWeight.w800),
            ),
          ],
        ),
      ),
    ),
  );
}

/// Scrollable area with a visible scrollbar whenever its content does not fit.
class _ScrollArea extends StatefulWidget {
  final Widget child;
  const _ScrollArea({required this.child});
  @override
  State<_ScrollArea> createState() => _ScrollAreaState();
}

class _ScrollAreaState extends State<_ScrollArea> {
  final _controller = ScrollController();
  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scrollbar(
    controller: _controller,
    thumbVisibility: true,
    child: SingleChildScrollView(
      controller: _controller,
      padding: const EdgeInsets.only(right: 12),
      child: widget.child,
    ),
  );
}
