import 'package:flutter/material.dart';

class Palette {
  static const bgTop = Color(0xff0c3a4a);
  static const bgBottom = Color(0xff050f17);
  static const card = Color(0x14ffffff);
  static const cardBorder = Color(0x1fffffff);
  static const accent = Color(0xff3ee6b8);
  static const warm = Color(0xffffc857);
  static const danger = Color(0xffff6b6b);
  static const text = Color(0xfff3fbfa);
  static const muted = Color(0xff9ec3c4);
}

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(seedColor: Palette.accent, brightness: Brightness.dark).copyWith(
    primary: Palette.accent,
    onPrimary: const Color(0xff04241c),
    secondary: Palette.warm,
    surface: const Color(0xff0d2a35),
  );
  final base = ThemeData(useMaterial3: true, brightness: Brightness.dark, colorScheme: scheme);
  return base.copyWith(
    scaffoldBackgroundColor: Palette.bgBottom,
    textTheme: base.textTheme.apply(bodyColor: Palette.text, displayColor: Palette.text),
    sliderTheme: base.sliderTheme.copyWith(
      activeTrackColor: Palette.accent,
      thumbColor: Palette.accent,
      inactiveTrackColor: Colors.white12,
      overlayColor: Palette.accent.withValues(alpha: .15),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        textStyle: const TextStyle(fontWeight: FontWeight.w700),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: Palette.text,
        side: const BorderSide(color: Palette.cardBorder),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: SegmentedButton.styleFrom(
        selectedBackgroundColor: Palette.accent.withValues(alpha: .22),
        selectedForegroundColor: Palette.accent,
        side: const BorderSide(color: Palette.cardBorder),
      ),
    ),
  );
}

/// Deep teal gradient with soft glows used behind every page.
class AppBackground extends StatelessWidget {
  final Widget child;
  final Color glow;
  const AppBackground({super.key, required this.child, this.glow = Palette.accent});

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Palette.bgTop, Palette.bgBottom],
        ),
      ),
      child: Stack(children: [
        Positioned(top: -120, right: -80, child: _Glow(color: glow, size: 320)),
        Positioned(bottom: -160, left: -120, child: _Glow(color: const Color(0xff2563eb), size: 380)),
        Positioned.fill(child: child),
      ]),
    );
  }
}

class _Glow extends StatelessWidget {
  final Color color;
  final double size;
  const _Glow({required this.color, required this.size});
  @override
  Widget build(BuildContext context) => IgnorePointer(
        child: Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: RadialGradient(colors: [color.withValues(alpha: .22), color.withValues(alpha: 0)]),
          ),
        ),
      );
}

/// Translucent rounded panel.
class GlassCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final Color? borderColor;
  const GlassCard({super.key, required this.child, this.padding = const EdgeInsets.all(18), this.onTap, this.borderColor});

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(22);
    return Material(
      color: Palette.card,
      shape: RoundedRectangleBorder(borderRadius: radius, side: BorderSide(color: borderColor ?? Palette.cardBorder)),
      clipBehavior: Clip.antiAlias,
      child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)),
    );
  }
}

class StatusPill extends StatelessWidget {
  final String label;
  final Color color;
  final IconData? icon;
  const StatusPill({super.key, required this.label, required this.color, this.icon});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
      decoration: BoxDecoration(
        color: color.withValues(alpha: .16),
        borderRadius: BorderRadius.circular(99),
        border: Border.all(color: color.withValues(alpha: .45)),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (icon != null) Icon(icon, size: 15, color: color) else _Dot(color: color),
        const SizedBox(width: 7),
        Text(label, style: TextStyle(color: color, fontWeight: FontWeight.w700, fontSize: 12.5)),
      ]),
    );
  }
}

class _Dot extends StatelessWidget {
  final Color color;
  const _Dot({required this.color});
  @override
  Widget build(BuildContext context) => Container(
        width: 8,
        height: 8,
        decoration: BoxDecoration(color: color, shape: BoxShape.circle, boxShadow: [BoxShadow(color: color, blurRadius: 6)]),
      );
}

class SectionLabel extends StatelessWidget {
  final String text;
  const SectionLabel(this.text, {super.key});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(left: 4, bottom: 10),
        child: Text(text.toUpperCase(),
            style: const TextStyle(color: Palette.muted, fontSize: 12, fontWeight: FontWeight.w800, letterSpacing: 1.6)),
      );
}

/// Back button + title row used at the top of sub-pages.
class PageHeader extends StatelessWidget {
  final String title, subtitle;
  final Widget? trailing;
  const PageHeader({super.key, required this.title, required this.subtitle, this.trailing});

  @override
  Widget build(BuildContext context) {
    return Row(children: [
      IconButton.filledTonal(
        onPressed: () => Navigator.of(context).maybePop(),
        icon: const Icon(Icons.arrow_back_rounded),
        style: IconButton.styleFrom(backgroundColor: Palette.card),
      ),
      const SizedBox(width: 12),
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
          Text(subtitle, style: const TextStyle(color: Palette.muted, fontSize: 13)),
        ]),
      ),
      ?trailing,
    ]);
  }
}

String formatCode(String code) => code.length == 8 ? '${code.substring(0, 4)} ${code.substring(4)}' : code;
