import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../app_controller.dart';
import '../games.dart' hide games;
import '../games.dart' as game_catalog show games;

import '../companion/companion_page.dart';
import '../companion/wake_lock.dart';
import 'menu_button.dart';
import 'cast_panel.dart';
import 'motion_page.dart';
import 'restart_button.dart';
import 'theme.dart';
import 'touch_page.dart';

// The desktop + companion flow is the supported golf setup.
final games = game_catalog.games.where((g) => g.id != 'golf').toList(growable: false);

/// Artwork for the home screen, keyed by game id.
const _cardArt = {
  'tennis': 'assets/images/card_tennis.png',
  'fight': 'assets/images/card_fight.png',
  'bowling': 'assets/images/card_bowling.png',
};
const _bannerArt = {
  'tennis': 'assets/images/banner_tennis.jpg',
  'fight': 'assets/images/banner_fight.jpg',
  'bowling': 'assets/images/banner_bowling.jpg',
};
const _sheetColor = Color(0xff0a1f3d);
const _glowBlue = Color(0xff38bdf8);

class HomePage extends StatefulWidget {
  final AppController c;
  const HomePage({super.key, required this.c});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  AppController get c => widget.c;
  late final PageController _pages = PageController(
    viewportFraction: .86,
    initialPage: _indexOf(c.game.id),
  );

  static int _indexOf(String id) =>
      games.indexWhere((g) => g.id == id).clamp(0, games.length - 1);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    for (final path in [..._cardArt.values, ..._bannerArt.values]) {
      precacheImage(AssetImage(path), context);
    }
  }

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  Future<void> _openMotion() async {
    final navigator = Navigator.of(context);
    c.enterMotion();
    await CompanionWakeLock.setEnabled(true);
    try {
      if (!mounted) return;
      await navigator.push(_route(MotionPage(c: c)));
    } finally {
      await c.leaveMotion();
      await CompanionWakeLock.setEnabled(false);
    }
  }

  Future<void> _openTouch() async {
    final navigator = Navigator.of(context);
    c.enterTouch();
    await CompanionWakeLock.setEnabled(true);
    try {
      if (!mounted) return;
      await navigator.push(_route(TouchPage(c: c)));
    } finally {
      c.leaveTouch();
      await CompanionWakeLock.setEnabled(false);
    }
  }

  void _showPlay() => _showSheet(
    context,
    title: 'How do you want to play?',
    builder: (sheet) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (c.supportsDuel) ...[
          _PlayersPicker(c: c),
          const SizedBox(height: 14),
        ],
        if (c.game.id == 'bowling') ...[
          ListenableBuilder(
            listenable: c,
            builder: (_, _) => Column(
              children: [
                DropdownButtonFormField<int>(
                  initialValue: c.bowlingPlayers,
                  decoration: const InputDecoration(labelText: 'Players'),
                  items: [
                    for (final n in [1, 2, 3, 4])
                      DropdownMenuItem(value: n, child: Text('$n')),
                  ],
                  onChanged: (v) => c.setBowlingOptions(players: v),
                ),
                DropdownButtonFormField<int>(
                  initialValue: c.bowlingFrames,
                  decoration: const InputDecoration(labelText: 'Frames'),
                  items: const [
                    DropdownMenuItem(value: 3, child: Text('3 · Quick game')),
                    DropdownMenuItem(value: 10, child: Text('10 · Full game')),
                  ],
                  onChanged: (v) => c.setBowlingOptions(frames: v),
                ),
                for (var i = 0; i < c.bowlingPlayers; i++) ...[
                  DropdownButtonFormField<String>(
                    key: ValueKey('bowler-$i'),
                    initialValue: c.bowlingCharacters[i],
                    decoration: InputDecoration(
                      labelText: 'Player ${i + 1} bowler',
                    ),
                    items: const [
                      DropdownMenuItem(value: 'muku', child: Text('Muku')),
                      DropdownMenuItem(value: 'jemima', child: Text('Jemima')),
                    ],
                    onChanged: (v) =>
                        c.setBowlingOptions(player: i, character: v),
                  ),
                  DropdownButtonFormField<String>(
                    key: ValueKey('difficulty-$i'),
                    initialValue: c.bowlingModes[i],
                    decoration: InputDecoration(
                      labelText: 'Player ${i + 1} difficulty',
                    ),
                    items: const [
                      DropdownMenuItem(
                        value: 'little',
                        child: Text('Little Bowlers'),
                      ),
                      DropdownMenuItem(
                        value: 'family',
                        child: Text('Family Arcade'),
                      ),
                      DropdownMenuItem(
                        value: 'pro',
                        child: Text('Pro Bowling'),
                      ),
                    ],
                    onChanged: (v) =>
                        c.setBowlingOptions(player: i, difficulty: v),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 14),
        ],
        if (c.game.hasPlayStyles) ...[
          _PlayStylePicker(c: c),
          const SizedBox(height: 14),
        ],
        Row(
          children: [
            Expanded(
              child: _ModeCard(
                icon: Icons.accessibility_new_rounded,
                title: 'Motion',
                subtitle: 'Play with your body using the camera',
                colors: const [Color(0xff3ee6b8), Color(0xff0ea5e9)],
                onTap: () {
                  Navigator.of(sheet).pop();
                  _openMotion();
                },
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: _ModeCard(
                icon: Icons.touch_app_rounded,
                title: 'Touch',
                subtitle: 'Use your phone as a controller',
                colors: const [Color(0xffffc857), Color(0xfff97316)],
                onTap: () {
                  Navigator.of(sheet).pop();
                  _openTouch();
                },
              ),
            ),
          ],
        ),
      ],
    ),
  );

  void _showHowToPlay() => _showSheet(
    context,
    title: 'How to play ${c.game.title}',
    banner: _bannerArt[c.game.id],
    builder: (_) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Tip(
          icon: Icons.accessibility_new_rounded,
          title: 'Motion',
          text: c.motionHint,
        ),
        const SizedBox(height: 10),
        _Tip(icon: Icons.touch_app_rounded, title: 'Touch', text: c.touchHint),
        const SizedBox(height: 10),
        const _Tip(
          icon: Icons.tv_rounded,
          title: 'On the TV',
          text:
              'Open the address shown on this phone in your TV or laptop browser, on the same Wi-Fi.',
        ),
        const SizedBox(height: 14),
        const Text(
          'Keep clear of furniture and use gentle movements.',
          textAlign: TextAlign.center,
          style: TextStyle(color: Palette.muted, fontSize: 12),
        ),
      ],
    ),
  );

  void _showMultiplayer() => _showSheet(
    context,
    title: 'Play together',
    builder: (_) => const Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Tip(
          icon: Icons.shield_outlined,
          title: 'Little Knights',
          text:
              'Duel a friend on one camera: choose "2 Players" under Play Game and stand side by side, apart. '
              'Left is the Axe knight, right is the Sword knight. Or press "Use keyboard P2" on the TV.',
        ),
        SizedBox(height: 10),
        _Tip(
          icon: Icons.sports_mma,
          title: 'KayKit Brawl',
          text:
              'Box a friend on one camera the same way: choose "2 Players" under Play Game. '
              'The left person is player 1. There is no CPU opponent with two players.',
        ),
        SizedBox(height: 10),
        _Tip(
          icon: Icons.sports_tennis,
          title: 'Smash Tennis',
          text:
              'Rally against the CPU and take turns to beat each other\'s best rally.',
        ),
      ],
    ),
  );

  void _showTv() => _showSheet(
    context,
    title: 'Cast to TV',
    builder: (_) => ListenableBuilder(
      listenable: c,
      builder: (_, _) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          CastPanel(controller: c.cast),
          const SizedBox(height: 16),
          const SectionLabel('TV browser (offline)'),
          if (c.server.castReserved)
            const Text(
              'Stop casting before connecting a TV browser.',
              style: TextStyle(color: Palette.muted),
            )
          else ...[
            _TvCard(c: c),
            const SizedBox(height: 12),
            _SecureTvCard(c: c),
          ],
        ],
      ),
    ),
  );

  void _showSettings() => _showSheet(
    context,
    title: 'Settings',
    builder: (sheet) => ListenableBuilder(
      listenable: c,
      builder: (_, _) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const SectionLabel('TV connection'),
          OutlinedButton.icon(
            onPressed: () {
              Navigator.of(sheet).pop();
              _showTv();
            },
            icon: const Icon(Icons.cast),
            label: const Text('Cast to TV'),
          ),
          if (!c.server.castReserved) ...[
            _TvCard(c: c),
            const SizedBox(height: 12),
            _SecureTvCard(c: c),
          ],
          const SizedBox(height: 14),
          const Text(
            'Choose Family or Advanced tennis under Play Game. Camera and tracking options are on the Motion screen.',
            textAlign: TextAlign.center,
            style: TextStyle(color: Palette.muted, fontSize: 12),
          ),
        ],
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: c,
      builder: (context, _) => Scaffold(
        backgroundColor: Palette.bgBottom,
        body: Stack(
          fit: StackFit.expand,
          children: [
            Image.asset(
              'assets/images/home_bg.jpg',
              fit: BoxFit.cover,
              alignment: const Alignment(.15, 0),
            ),
            const DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  stops: [0, .22, .55, 1],
                  colors: [
                    Color(0x99061a33),
                    Color(0x00061a33),
                    Color(0x22061a33),
                    Color(0xee061a33),
                  ],
                ),
              ),
            ),
            SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: OrientationBuilder(
                  builder: (context, orientation) =>
                      orientation == Orientation.landscape
                      ? _landscape()
                      : _portrait(),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _portrait() => Column(
    children: [
      Align(alignment: Alignment.centerRight, child: _tvPill()),
      _logo(130),
      Expanded(child: _carousel()),
      const SizedBox(height: 6),
      _PageDots(count: games.length, index: _indexOf(c.game.id)),
      const SizedBox(height: 6),
      _tagline(),
      if (!c.server.connected) _TvHint(c: c, onTap: _showTv),
      const SizedBox(height: 4),
      _buttons(),
    ],
  );

  // A landscape phone is too short for the stacked layout: games on the left, menu on the right.
  Widget _landscape() => Row(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Expanded(
        flex: 11,
        child: Column(
          children: [
            Expanded(child: _carousel()),
            const SizedBox(height: 4),
            _PageDots(count: games.length, index: _indexOf(c.game.id)),
            const SizedBox(height: 4),
            _tagline(),
          ],
        ),
      ),
      const SizedBox(width: 12),
      Expanded(
        flex: 9,
        child: Column(
          children: [
            Row(
              children: [
                Expanded(child: _logo(80)),
                const SizedBox(width: 8),
                _tvPill(),
              ],
            ),
            if (!c.server.connected) _TvHint(c: c, onTap: _showTv),
            Expanded(child: _buttons()),
          ],
        ),
      ),
    ],
  );

  Widget _tvPill() => GestureDetector(
    onTap: _showTv,
    child: StatusPill(
      label: c.server.connected ? 'TV on' : 'Cast to TV',
      color: c.server.connected ? Palette.accent : Palette.warm,
      icon: c.server.connected ? Icons.cast_connected : Icons.cast,
    ),
  );

  Widget _logo(double maxHeight) => Semantics(
    header: true,
    label: 'Motion Games',
    child: ConstrainedBox(
      constraints: BoxConstraints(maxHeight: maxHeight),
      child: AspectRatio(
        aspectRatio: 3,
        child: Image.asset(
          'assets/images/logo.png',
          fit: BoxFit.contain,
          excludeFromSemantics: true,
        ),
      ),
    ),
  );

  Widget _tagline() => AnimatedSwitcher(
    duration: const Duration(milliseconds: 200),
    child: Text(
      c.game.tagline,
      key: ValueKey(c.game.id),
      style: const TextStyle(
        fontSize: 15,
        fontWeight: FontWeight.w700,
        shadows: [Shadow(color: Colors.black87, blurRadius: 8)],
      ),
    ),
  );

  Widget _carousel() => PageView.builder(
    controller: _pages,
    itemCount: games.length,
    onPageChanged: (i) => c.selectGame(games[i].id),
    itemBuilder: (context, i) => AnimatedBuilder(
      animation: _pages,
      builder: (context, child) {
        final page = _pages.hasClients && _pages.position.haveDimensions
            ? _pages.page!
            : _pages.initialPage.toDouble();
        final t = (1 - (page - i).abs()).clamp(0.0, 1.0);
        return Opacity(
          opacity: .55 + .45 * t,
          child: Transform.scale(scale: .84 + .16 * t, child: child),
        );
      },
      child: _GameCard(
        game: games[i],
        onTap: () {
          if (_indexOf(c.game.id) == i) {
            _showPlay();
          } else {
            _pages.animateToPage(
              i,
              duration: const Duration(milliseconds: 350),
              curve: Curves.easeOutCubic,
            );
          }
        },
      ),
    ),
  );

  Widget _buttons() => LayoutBuilder(
    builder: (context, box) {
      // The stack is about .52 × its width tall (plus padding); shrink it to fit a short landscape screen.
      final fitHeight = box.maxHeight.isFinite
          ? (box.maxHeight - 16) / .52
          : double.infinity;
      final w = box.maxWidth
          .clamp(0.0, 440.0)
          .clamp(0.0, fitHeight.clamp(0.0, double.infinity))
          .toDouble();
      final small = w * .44;
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            MenuButton.primary(
              label: 'Play Game',
              icon: const Icon(Icons.play_arrow_rounded),
              width: w * .74,
              onPressed: _showPlay,
            ),
            SizedBox(height: w * .055),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                MenuButton(
                  label: 'How to Play',
                  icon: const QuestionIcon(),
                  width: small,
                  onPressed: _showHowToPlay,
                ),
                SizedBox(width: w * .05),
                MenuButton(
                  label: 'Multiplayer',
                  icon: const Icon(Icons.groups_outlined),
                  iconScale: 1.3,
                  width: small,
                  onPressed: _showMultiplayer,
                ),
              ],
            ),
            SizedBox(height: w * .045),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                MenuButton(
                  label: 'Companion',
                  icon: const Icon(Icons.sports_esports_rounded),
                  width: small,
                  onPressed: () => Navigator.of(context).push<void>(
                    MaterialPageRoute(
                      builder: (_) => const CompanionPage(),
                    ),
                  ),
                ),
                SizedBox(width: w * .05),
                MenuButton(
                  label: 'Settings',
                  icon: const Icon(Icons.settings_rounded),
                  width: small,
                  onPressed: _showSettings,
                ),
              ],
            ),
          ],
        ),
      );
    },
  );
}

Route<void> _route(Widget page) => PageRouteBuilder<void>(
  transitionDuration: const Duration(milliseconds: 260),
  reverseTransitionDuration: const Duration(milliseconds: 200),
  pageBuilder: (_, _, _) => page,
  transitionsBuilder: (_, a, _, child) => FadeTransition(
    opacity: CurvedAnimation(parent: a, curve: Curves.easeOut),
    child: SlideTransition(
      position: Tween(
        begin: const Offset(0, .04),
        end: Offset.zero,
      ).animate(CurvedAnimation(parent: a, curve: Curves.easeOutCubic)),
      child: child,
    ),
  ),
);

/// Navy bottom sheet matching the button art, with an optional game banner on top.
Future<void> _showSheet(
  BuildContext context, {
  required String title,
  String? banner,
  required WidgetBuilder builder,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: _sheetColor,
    clipBehavior: Clip.antiAlias,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      side: BorderSide(color: Color(0x6638bdf8), width: 1.5),
    ),
    builder: (sheet) => SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(sheet).height * .85,
        ),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (banner != null)
                Stack(
                  children: [
                    AspectRatio(
                      aspectRatio: 16 / 9,
                      child: Image.asset(banner, fit: BoxFit.cover),
                    ),
                    const Positioned.fill(
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            begin: Alignment.topCenter,
                            end: Alignment.bottomCenter,
                            stops: [.6, 1],
                            colors: [Color(0x000a1f3d), _sheetColor],
                          ),
                        ),
                      ),
                    ),
                  ],
                )
              else
                Center(
                  child: Container(
                    margin: const EdgeInsets.only(top: 10),
                    width: 42,
                    height: 5,
                    decoration: BoxDecoration(
                      color: Colors.white24,
                      borderRadius: BorderRadius.circular(9),
                    ),
                  ),
                ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 14, 20, 20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      title,
                      style: const TextStyle(
                        fontSize: 21,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 16),
                    builder(sheet),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

class _GameCard extends StatelessWidget {
  final GameInfo game;
  final VoidCallback onTap;
  const _GameCard({required this.game, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: game.title,
      child: GestureDetector(
        onTap: onTap,
        child: Center(
          child: AspectRatio(
            aspectRatio: 4 / 3,
            child: Image.asset(
              _cardArt[game.id]!,
              fit: BoxFit.contain,
              excludeFromSemantics: true,
            ),
          ),
        ),
      ),
    );
  }
}

class _PageDots extends StatelessWidget {
  final int count, index;
  const _PageDots({required this.count, required this.index});

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (var i = 0; i < count; i++)
          AnimatedContainer(
            duration: const Duration(milliseconds: 220),
            margin: const EdgeInsets.symmetric(horizontal: 4),
            width: i == index ? 26 : 9,
            height: 9,
            decoration: BoxDecoration(
              color: i == index
                  ? Palette.warm
                  : Colors.white.withValues(alpha: .55),
              borderRadius: BorderRadius.circular(9),
              boxShadow: i == index
                  ? [
                      BoxShadow(
                        color: Palette.warm.withValues(alpha: .7),
                        blurRadius: 10,
                      ),
                    ]
                  : const [],
            ),
          ),
      ],
    );
  }
}

/// Compact "open this on your TV" strip shown on the home screen until a TV connects.
class _TvHint extends StatelessWidget {
  final AppController c;
  final VoidCallback onTap;
  const _TvHint({required this.c, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final url = c.server.url;
    final text = c.serverStarting
        ? 'Starting TV connection…'
        : c.serverError.isNotEmpty || url == null
        ? 'Connect this phone to Wi-Fi to play on a TV'
        : 'On your TV, open $url';
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Material(
        color: _sheetColor.withValues(alpha: .82),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(99),
          side: const BorderSide(color: Color(0x6638bdf8)),
        ),
        child: InkWell(
          customBorder: const StadiumBorder(),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.tv_rounded, size: 16, color: _glowBlue),
                const SizedBox(width: 8),
                Flexible(
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(
                      text,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Tip extends StatelessWidget {
  final IconData icon;
  final String title, text;
  const _Tip({required this.icon, required this.title, required this.text});

  @override
  Widget build(BuildContext context) {
    return GlassCard(
      padding: const EdgeInsets.all(14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: _glowBlue.withValues(alpha: .16),
              shape: BoxShape.circle,
            ),
            child: Icon(icon, color: _glowBlue, size: 20),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: const TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 15,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  text,
                  style: const TextStyle(
                    color: Palette.muted,
                    fontSize: 13,
                    height: 1.35,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _TvCard extends StatelessWidget {
  final AppController c;
  const _TvCard({required this.c});

  @override
  Widget build(BuildContext context) {
    final s = c.server;
    if (c.serverStarting) {
      return const GlassCard(
        child: Row(
          children: [
            SizedBox(
              width: 22,
              height: 22,
              child: CircularProgressIndicator(strokeWidth: 2.5),
            ),
            SizedBox(width: 14),
            Expanded(child: Text('Starting TV connection…')),
          ],
        ),
      );
    }
    if (c.serverError.isNotEmpty || s.url == null) {
      return GlassCard(
        borderColor: Palette.warm.withValues(alpha: .4),
        child: Row(
          children: [
            const Icon(Icons.wifi_off_rounded, color: Palette.warm),
            const SizedBox(width: 14),
            Expanded(
              child: Text(
                c.serverError.isNotEmpty
                    ? c.serverError
                    : 'Connect this phone to Wi-Fi to play on a TV.',
                style: const TextStyle(fontSize: 13),
              ),
            ),
            TextButton(
              onPressed: () async {
                await s.stop();
                await c.startServer();
              },
              child: const Text('Retry'),
            ),
          ],
        ),
      );
    }
    if (s.connected) {
      return GlassCard(
        borderColor: Palette.accent.withValues(alpha: .45),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Palette.accent.withValues(alpha: .18),
                shape: BoxShape.circle,
              ),
              child: const Icon(Icons.check_rounded, color: Palette.accent),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'TV connected',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
                  ),
                  Text(
                    !s.gameSelected
                        ? 'Waiting · choose a game'
                        : s.displayRtt == null
                        ? 'Showing ${c.game.title}'
                        : 'Showing ${c.game.title} · ${s.displayRtt} ms delay',
                    style: const TextStyle(color: Palette.muted, fontSize: 13),
                  ),
                ],
              ),
            ),
            RestartButton(c: c, compact: false),
          ],
        ),
      );
    }
    return GlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.tv_rounded, color: Palette.muted, size: 20),
              SizedBox(width: 10),
              Expanded(
                child: Text(
                  'On your TV or laptop browser, open',
                  style: TextStyle(color: Palette.muted, fontSize: 13),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          _Copyable(
            text: s.url!,
            style: const TextStyle(
              fontSize: 22,
              fontWeight: FontWeight.w800,
              color: Palette.accent,
            ),
          ),
          const SizedBox(height: 10),
          const Text(
            'Same Wi-Fi on both devices. The TV connects automatically, no code needed.',
            style: TextStyle(color: Palette.muted, fontSize: 12),
          ),
        ],
      ),
    );
  }
}

class _SecureTvCard extends StatelessWidget {
  const _SecureTvCard({required this.c});
  final AppController c;
  @override
  Widget build(BuildContext context) {
    final s = c.server;
    final state = switch (s.wakeLockStatus) {
      'active' => 'Screen wake lock active',
      'insecure' => 'HTTP connection · wake lock unavailable',
      'unsupported' => 'TV browser does not support wake lock',
      'denied' => 'TV browser refused wake lock',
      'released' => 'Wake lock released · retrying when visible',
      'pending' => 'Requesting screen wake lock…',
      _ => 'Waiting for secure TV browser',
    };
    return GlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.lock_outline, color: Palette.accent),
              SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Secure TV · Keep screen awake',
                  style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            state,
            style: TextStyle(
              color: s.wakeLockStatus == 'active'
                  ? Palette.accent
                  : Palette.muted,
            ),
          ),
          if (s.tlsStarting)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 8),
              child: LinearProgressIndicator(),
            ),
          if (s.tlsError != null)
            Text(
              s.tlsError!,
              style: const TextStyle(color: Palette.warm, fontSize: 12),
            ),
          if (s.setupUrl != null &&
              s.secureUrl != null &&
              s.caFingerprint != null) ...[
            const SizedBox(height: 10),
            const Text(
              'One-time setup: open this address on your TV, get the CA certificate and install it in TV settings.',
            ),
            _Copyable(
              text: s.setupUrl!,
              style: const TextStyle(
                color: Palette.accent,
                fontSize: 18,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 8),
            const Text(
              'SHA-256 fingerprint · verify before trusting',
              style: TextStyle(color: Palette.muted, fontSize: 12),
            ),
            SelectableText(
              s.caFingerprint!,
              style: const TextStyle(fontSize: 12),
            ),
            const SizedBox(height: 8),
            const Text('After setup, close the HTTP gameplay tab and open:'),
            _Copyable(
              text: s.secureUrl!,
              style: const TextStyle(
                color: Palette.accent,
                fontSize: 18,
                fontWeight: FontWeight.w800,
              ),
            ),
          ],
          const SizedBox(height: 8),
          const Text(
            'Never ignore certificate warnings. Some TV sleep timers override browser wake locks.',
            style: TextStyle(color: Palette.muted, fontSize: 12),
          ),
          if (!s.tlsStarting)
            TextButton.icon(
              onPressed: () => s.refreshSecure(force: true),
              icon: const Icon(Icons.refresh),
              label: const Text('Refresh secure address'),
            ),
        ],
      ),
    );
  }
}

class _Copyable extends StatelessWidget {
  final String text;
  final TextStyle style;
  const _Copyable({required this.text, required this.style});

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(8),
      onLongPress: () {
        Clipboard.setData(ClipboardData(text: text));
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Copied'),
            duration: Duration(seconds: 1),
          ),
        );
      },
      child: FittedBox(
        fit: BoxFit.scaleDown,
        alignment: Alignment.centerLeft,
        child: Text(text, style: style),
      ),
    );
  }
}

/// Family (player runs to the ball automatically) or Advanced (move and time shots yourself).
/// Applies to both Motion and Touch play; also available on the Motion screen.
class _PlayStylePicker extends StatelessWidget {
  final AppController c;
  const _PlayStylePicker({required this.c});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: c,
      builder: (context, _) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SegmentedButton<String>(
            showSelectedIcon: false,
            segments: const [
              ButtonSegment(
                value: 'family',
                icon: Icon(Icons.family_restroom_rounded),
                label: Text('Family'),
              ),
              ButtonSegment(
                value: 'advanced',
                icon: Icon(Icons.directions_run_rounded),
                label: Text('Advanced'),
              ),
            ],
            selected: {c.tennisStyle},
            onSelectionChanged: (v) => c.setTennisStyle(v.first),
          ),
          const SizedBox(height: 8),
          Text(
            c.assisted
                ? 'Your player runs to the ball. Just swing when the ring closes.'
                : 'Move around the court and time your shots yourself.',
            textAlign: TextAlign.center,
            style: const TextStyle(color: Palette.muted, fontSize: 12.5),
          ),
        ],
      ),
    );
  }
}

/// One player against the CPU, or two people sharing the phone camera (duel games only).
class _PlayersPicker extends StatelessWidget {
  final AppController c;
  const _PlayersPicker({required this.c});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: c,
      builder: (context, _) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SegmentedButton<bool>(
            showSelectedIcon: false,
            segments: const [
              ButtonSegment(
                value: false,
                icon: Icon(Icons.person_rounded),
                label: Text('1 Player'),
              ),
              ButtonSegment(
                value: true,
                icon: Icon(Icons.people_alt_rounded),
                label: Text('2 Players'),
              ),
            ],
            selected: {c.duel},
            onSelectionChanged: c.starting ? null : (v) => c.setDuel(v.first),
          ),
          const SizedBox(height: 8),
          Text(
            c.duel
                ? 'Both stand in front of the camera, side by side and apart. The left person is player 1. Motion play only.'
                : 'Play against the CPU.',
            textAlign: TextAlign.center,
            style: const TextStyle(color: Palette.muted, fontSize: 12.5),
          ),
        ],
      ),
    );
  }
}

class _ModeCard extends StatelessWidget {
  final IconData icon;
  final String title, subtitle;
  final List<Color> colors;
  final VoidCallback onTap;
  const _ModeCard({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.colors,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return GlassCard(
      onTap: onTap,
      padding: const EdgeInsets.all(16),
      child: SizedBox(
        height: 160,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 52,
              height: 52,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(16),
                gradient: LinearGradient(colors: colors),
                boxShadow: [
                  BoxShadow(
                    color: colors.first.withValues(alpha: .35),
                    blurRadius: 16,
                  ),
                ],
              ),
              child: Icon(icon, color: const Color(0xff1a1a1a), size: 28),
            ),
            const Spacer(),
            Row(
              children: [
                Expanded(
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 19,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                const Icon(
                  Icons.arrow_forward_rounded,
                  size: 20,
                  color: Palette.muted,
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              subtitle,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Palette.muted, fontSize: 12.5),
            ),
          ],
        ),
      ),
    );
  }
}
