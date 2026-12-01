import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../app_controller.dart';
import '../games.dart';
import 'motion_page.dart';
import 'restart_button.dart';
import 'theme.dart';
import 'touch_page.dart';

class HomePage extends StatelessWidget {
  final AppController c;
  const HomePage({super.key, required this.c});

  Future<void> _openMotion(BuildContext context) async {
    c.enterMotion();
    await Navigator.of(context).push(_route(MotionPage(c: c)));
    await c.leaveMotion();
  }

  Future<void> _openTouch(BuildContext context) async {
    c.enterTouch();
    await Navigator.of(context).push(_route(TouchPage(c: c)));
    c.leaveTouch();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: c,
      builder: (context, _) => Scaffold(
        backgroundColor: Colors.transparent,
        body: AppBackground(
          glow: c.game.colors.first,
          child: SafeArea(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 32),
              children: [
                _Header(connected: c.server.connected),
                const SizedBox(height: 28),
                const SectionLabel('Choose a game'),
                Row(children: [
                  for (final g in games) ...[
                    if (g != games.first) const SizedBox(width: 12),
                    Expanded(child: _GameCard(game: g, selected: c.server.game == g.id, onTap: () => c.selectGame(g.id))),
                  ],
                ]),
                const SizedBox(height: 28),
                const SectionLabel('Connect your TV'),
                _TvCard(c: c),
                const SizedBox(height: 28),
                const SectionLabel('How do you want to play?'),
                Row(children: [
                  Expanded(
                    child: _ModeCard(
                      icon: Icons.accessibility_new_rounded,
                      title: 'Motion',
                      subtitle: 'Play with your body using the camera',
                      colors: const [Color(0xff3ee6b8), Color(0xff0ea5e9)],
                      onTap: () => _openMotion(context),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: _ModeCard(
                      icon: Icons.touch_app_rounded,
                      title: 'Touch',
                      subtitle: 'Use your phone as a controller',
                      colors: const [Color(0xffffc857), Color(0xfff97316)],
                      onTap: () => _openTouch(context),
                    ),
                  ),
                ]),
                const SizedBox(height: 22),
                const Center(
                  child: Text('Keep clear of furniture and use gentle movements.',
                      textAlign: TextAlign.center, style: TextStyle(color: Palette.muted, fontSize: 12)),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

Route<void> _route(Widget page) => PageRouteBuilder<void>(
      transitionDuration: const Duration(milliseconds: 260),
      reverseTransitionDuration: const Duration(milliseconds: 200),
      pageBuilder: (_, _, _) => page,
      transitionsBuilder: (_, a, _, child) => FadeTransition(
        opacity: CurvedAnimation(parent: a, curve: Curves.easeOut),
        child: SlideTransition(
          position: Tween(begin: const Offset(0, .04), end: Offset.zero).animate(CurvedAnimation(parent: a, curve: Curves.easeOutCubic)),
          child: child,
        ),
      ),
    );

class _Header extends StatelessWidget {
  final bool connected;
  const _Header({required this.connected});

  @override
  Widget build(BuildContext context) {
    return Row(children: [
      Container(
        width: 48,
        height: 48,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(15),
          gradient: const LinearGradient(colors: [Palette.accent, Color(0xff0ea5e9)]),
          boxShadow: [BoxShadow(color: Palette.accent.withValues(alpha: .35), blurRadius: 18)],
        ),
        child: const Icon(Icons.sports_esports_rounded, color: Color(0xff04241c), size: 28),
      ),
      const SizedBox(width: 14),
      const Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('MOTION GAMES', style: TextStyle(color: Palette.accent, fontSize: 12, fontWeight: FontWeight.w800, letterSpacing: 2)),
          SizedBox(height: 2),
          Text('Ready to play?', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800)),
        ]),
      ),
      StatusPill(
        label: connected ? 'TV on' : 'No TV',
        color: connected ? Palette.accent : Palette.warm,
        icon: connected ? Icons.tv_rounded : Icons.tv_off_rounded,
      ),
    ]);
  }
}

class _GameCard extends StatelessWidget {
  final GameInfo game;
  final bool selected;
  final VoidCallback onTap;
  const _GameCard({required this.game, required this.selected, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return AnimatedScale(
      scale: selected ? 1 : .96,
      duration: const Duration(milliseconds: 200),
      child: AnimatedOpacity(
        opacity: selected ? 1 : .6,
        duration: const Duration(milliseconds: 200),
        child: GestureDetector(
          onTap: onTap,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 200),
            height: 200,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(24),
              gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: game.colors),
              border: Border.all(color: selected ? Colors.white : Colors.transparent, width: 2.5),
              boxShadow: selected ? [BoxShadow(color: game.colors.first.withValues(alpha: .45), blurRadius: 24, offset: const Offset(0, 8))] : const [],
            ),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(22),
              child: Stack(children: [
                Positioned(right: -26, bottom: -26, child: Icon(game.icon, size: 130, color: Colors.white.withValues(alpha: .16))),
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Container(
                        padding: const EdgeInsets.all(9),
                        decoration: BoxDecoration(color: Colors.white.withValues(alpha: .22), shape: BoxShape.circle),
                        child: Icon(game.icon, color: Colors.white, size: 24),
                      ),
                      const Spacer(),
                      AnimatedSwitcher(
                        duration: const Duration(milliseconds: 200),
                        child: selected
                            ? const Icon(Icons.check_circle_rounded, color: Colors.white, key: ValueKey(true))
                            : const SizedBox(key: ValueKey(false)),
                      ),
                    ]),
                    const Spacer(),
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerLeft,
                      child: Text(game.title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Colors.white)),
                    ),
                    const SizedBox(height: 3),
                    Text(game.tagline,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 12, color: Colors.white.withValues(alpha: .85))),
                  ]),
                ),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

class _TvCard extends StatelessWidget {
  final AppController c;
  const _TvCard({required this.c});

  Future<void> _confirmNewCode(BuildContext context) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: const Color(0xff0f2f3b),
        icon: const Icon(Icons.key_rounded, color: Palette.warm, size: 32),
        title: const Text('Create a new pairing code?'),
        content: const Text('Every TV paired with the current code will need the new code to connect again.', textAlign: TextAlign.center),
        actionsAlignment: MainAxisAlignment.center,
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('New code')),
        ],
      ),
    );
    if (ok == true) await c.newPairingCode();
  }

  @override
  Widget build(BuildContext context) {
    final s = c.server;
    if (c.serverStarting) {
      return const GlassCard(child: Row(children: [
        SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)),
        SizedBox(width: 14),
        Expanded(child: Text('Starting TV connection…')),
      ]));
    }
    if (c.serverError.isNotEmpty || s.url == null) {
      return GlassCard(
        borderColor: Palette.warm.withValues(alpha: .4),
        child: Row(children: [
          const Icon(Icons.wifi_off_rounded, color: Palette.warm),
          const SizedBox(width: 14),
          Expanded(
            child: Text(c.serverError.isNotEmpty ? c.serverError : 'Connect this phone to Wi-Fi to play on a TV.',
                style: const TextStyle(fontSize: 13)),
          ),
          TextButton(onPressed: () async {
            await s.stop();
            await c.startServer();
          }, child: const Text('Retry')),
        ]),
      );
    }
    if (s.connected) {
      return GlassCard(
        borderColor: Palette.accent.withValues(alpha: .45),
        child: Row(children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: Palette.accent.withValues(alpha: .18), shape: BoxShape.circle),
            child: const Icon(Icons.check_rounded, color: Palette.accent),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('TV connected', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
              Text(s.displayRtt == null ? 'Showing ${c.game.title}' : 'Showing ${c.game.title} · ${s.displayRtt} ms delay',
                  style: const TextStyle(color: Palette.muted, fontSize: 13)),
            ]),
          ),
          RestartButton(c: c, compact: false),
        ]),
      );
    }
    return GlassCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Row(children: [
          Icon(Icons.tv_rounded, color: Palette.muted, size: 20),
          SizedBox(width: 10),
          Expanded(child: Text('On your TV or laptop browser, open', style: TextStyle(color: Palette.muted, fontSize: 13))),
        ]),
        const SizedBox(height: 8),
        _Copyable(text: s.url!, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Palette.accent)),
        const SizedBox(height: 14),
        const Text('then enter the pairing code', style: TextStyle(color: Palette.muted, fontSize: 13)),
        const SizedBox(height: 6),
        _Copyable(
          text: formatCode(s.token),
          copyText: s.token,
          style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: 6, fontFeatures: [FontFeature.tabularFigures()]),
        ),
        const SizedBox(height: 10),
        Row(children: [
          const Expanded(
            child: Text('Same Wi-Fi on both devices. The TV remembers this code, so you only pair once.',
                style: TextStyle(color: Palette.muted, fontSize: 12)),
          ),
          TextButton.icon(
            onPressed: () => _confirmNewCode(context),
            icon: const Icon(Icons.refresh_rounded, size: 18),
            label: const Text('New code'),
          ),
        ]),
      ]),
    );
  }
}

class _Copyable extends StatelessWidget {
  final String text;
  final String? copyText;
  final TextStyle style;
  const _Copyable({required this.text, required this.style, this.copyText});

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(8),
      onLongPress: () {
        Clipboard.setData(ClipboardData(text: copyText ?? text));
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Copied'), duration: Duration(seconds: 1)));
      },
      child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(text, style: style)),
    );
  }
}

class _ModeCard extends StatelessWidget {
  final IconData icon;
  final String title, subtitle;
  final List<Color> colors;
  final VoidCallback onTap;
  const _ModeCard({required this.icon, required this.title, required this.subtitle, required this.colors, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return GlassCard(
      onTap: onTap,
      padding: const EdgeInsets.all(16),
      child: SizedBox(
        height: 160,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            width: 52,
            height: 52,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              gradient: LinearGradient(colors: colors),
              boxShadow: [BoxShadow(color: colors.first.withValues(alpha: .35), blurRadius: 16)],
            ),
            child: Icon(icon, color: const Color(0xff1a1a1a), size: 28),
          ),
          const Spacer(),
          Row(children: [
            Expanded(
              child: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
            ),
            const Icon(Icons.arrow_forward_rounded, size: 20, color: Palette.muted),
          ]),
          const SizedBox(height: 4),
          Text(subtitle, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Palette.muted, fontSize: 12.5)),
        ]),
      ),
    );
  }
}
