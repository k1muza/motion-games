import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Desktop design tokens. Same identity as the TV shell and phone buttons (navy panels, cyan glow
/// rims, gold primary actions, Nunito), sized for mouse, keyboard and viewing from the sofa.
class Ui {
  static const navy = Color(0xff061a33);
  static const navyDeep = Color(0xff03101f);
  static const panel = Color(0xe6081a34);
  static const panelSolid = Color(0xff0a2142);
  static const line = Color(0x8c38bdf8);
  static const lineSoft = Color(0x3338bdf8);
  static const cyan = Color(0xff38c8ff);
  static const gold = Color(0xffffcd1f);
  static const goldDeep = Color(0xfff7b500);
  static const text = Colors.white;
  static const soft = Color(0xffbfe3f7);
  static const muted = Color(0xff8fb3cc);
  static const good = Color(0xff4ade80);
  static const warn = Color(0xffffc65a);
  static const bad = Color(0xffff7a7a);
  static const radius = 18.0;
}

ThemeData buildDesktopTheme() {
  final scheme = ColorScheme.fromSeed(seedColor: Ui.cyan, brightness: Brightness.dark).copyWith(
    primary: Ui.cyan,
    secondary: Ui.gold,
    surface: Ui.panelSolid,
    onSurface: Ui.text,
  );
  final base = ThemeData(useMaterial3: true, brightness: Brightness.dark, colorScheme: scheme, fontFamily: 'Nunito');
  return base.copyWith(
    scaffoldBackgroundColor: Ui.navy,
    textTheme: base.textTheme.apply(bodyColor: Ui.text, displayColor: Ui.text),
    focusColor: Ui.gold.withValues(alpha: .25),
    hoverColor: Colors.white.withValues(alpha: .06),
    tooltipTheme: TooltipThemeData(
      decoration: BoxDecoration(color: Ui.panelSolid, borderRadius: BorderRadius.circular(8), border: Border.all(color: Ui.line)),
      textStyle: const TextStyle(color: Ui.text, fontWeight: FontWeight.w700, fontSize: 13),
      waitDuration: const Duration(milliseconds: 500),
    ),
    sliderTheme: base.sliderTheme.copyWith(
      activeTrackColor: Ui.cyan,
      thumbColor: Colors.white,
      inactiveTrackColor: Colors.white12,
      overlayColor: Ui.cyan.withValues(alpha: .18),
      trackHeight: 5,
      valueIndicatorColor: Ui.panelSolid,
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Ui.navy : Ui.soft),
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Ui.cyan : Colors.white12),
      trackOutlineColor: WidgetStateProperty.all(Colors.transparent),
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: ButtonStyle(
        backgroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Ui.cyan.withValues(alpha: .22) : Colors.transparent),
        foregroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : Ui.soft),
        side: WidgetStateProperty.all(const BorderSide(color: Ui.lineSoft)),
        textStyle: WidgetStateProperty.all(const TextStyle(fontWeight: FontWeight.w800, fontSize: 14, fontFamily: 'Nunito')),
        padding: WidgetStateProperty.all(const EdgeInsets.symmetric(horizontal: 12, vertical: 12)),
        overlayColor: WidgetStateProperty.all(Colors.white.withValues(alpha: .06)),
      ),
    ),
    dropdownMenuTheme: const DropdownMenuThemeData(textStyle: TextStyle(fontWeight: FontWeight.w700, fontFamily: 'Nunito')),
    scrollbarTheme: ScrollbarThemeData(thumbColor: WidgetStateProperty.all(Colors.white24), radius: const Radius.circular(8)),
  );
}

/// Glowing pill button (primary gold / secondary navy-cyan) with hover, focus and pressed states.
class GlowButton extends StatefulWidget {
  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;
  final bool primary;
  final double height;
  final bool autofocus;
  final FocusNode? focusNode;
  final String? shortcut;
  const GlowButton({
    super.key,
    required this.label,
    this.icon,
    this.onPressed,
    this.primary = false,
    this.height = 52,
    this.autofocus = false,
    this.focusNode,
    this.shortcut,
  });

  @override
  State<GlowButton> createState() => _GlowButtonState();
}

class _GlowButtonState extends State<GlowButton> {
  bool _hover = false, _focus = false, _down = false;

  @override
  Widget build(BuildContext context) {
    final enabled = widget.onPressed != null;
    final h = widget.height;
    final p = widget.primary;
    final lit = enabled && (_hover || _focus);
    final glow = p ? const Color(0xffffb000) : Ui.cyan;
    final fill = p
        ? const [Color(0xffffe766), Ui.gold, Ui.goldDeep]
        : const [Color(0xff164a8a), Color(0xff0d3168), Color(0xff0a2452)];
    final rim = p ? const [Color(0xfffff6a8), Color(0xffffd23a), Color(0xfff2a900)] : const [Color(0xff9beaff), Ui.cyan, Color(0xff1aa3e8)];
    final fg = p ? const Color(0xff0d141c) : Colors.white;
    return Semantics(
      button: true,
      enabled: enabled,
      label: widget.label,
      excludeSemantics: true,
      child: FocusableActionDetector(
        enabled: enabled,
        autofocus: widget.autofocus,
        focusNode: widget.focusNode,
        mouseCursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
        onShowHoverHighlight: (v) => setState(() => _hover = v),
        onShowFocusHighlight: (v) => setState(() => _focus = v),
        actions: {ActivateIntent: CallbackAction<ActivateIntent>(onInvoke: (_) => widget.onPressed?.call())},
        shortcuts: const {SingleActivator(LogicalKeyboardKey.enter): ActivateIntent(), SingleActivator(LogicalKeyboardKey.space): ActivateIntent()},
        child: GestureDetector(
          onTapDown: enabled ? (_) => setState(() => _down = true) : null,
          onTapCancel: () => setState(() => _down = false),
          onTapUp: enabled
              ? (_) {
                  setState(() => _down = false);
                  widget.onPressed?.call();
                }
              : null,
          child: AnimatedScale(
            scale: _down ? .96 : lit ? 1.03 : 1,
            duration: const Duration(milliseconds: 110),
            child: AnimatedOpacity(
              opacity: enabled ? 1 : .45,
              duration: const Duration(milliseconds: 150),
              child: Container(
                height: h,
                padding: EdgeInsets.all(h * .055),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(h),
                  gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: rim),
                  boxShadow: [
                    BoxShadow(color: glow.withValues(alpha: lit ? .75 : .38), blurRadius: lit ? h * .55 : h * .32),
                  ],
                ),
                child: Container(
                  padding: EdgeInsets.symmetric(horizontal: h * .42),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(h),
                    gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: fill),
                    border: _focus ? Border.all(color: Colors.white, width: 2.5) : null,
                  ),
                  child: LayoutBuilder(builder: (context, box) => Row(mainAxisSize: MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, children: [
                    if (widget.icon != null) ...[Icon(widget.icon, color: fg, size: h * .46), SizedBox(width: h * .18)],
                    Flexible(
                      child: Text(widget.label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: fg,
                            fontWeight: FontWeight.w900,
                            fontSize: h * .36,
                            letterSpacing: .2,
                            shadows: p ? null : const [Shadow(color: Color(0x99000000), offset: Offset(0, 2), blurRadius: 4)],
                          )),
                    ),
                    // The key hint is a bonus: dropped when the button is narrow.
                    if (widget.shortcut != null && box.maxWidth > h * 6.2) ...[
                      SizedBox(width: h * .2),
                      KeyCap(widget.shortcut!, dark: p, size: h * .3),
                    ],
                  ])),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A keyboard key hint, e.g. [Enter].
class KeyCap extends StatelessWidget {
  final String label;
  final bool dark;
  final double size;
  const KeyCap(this.label, {super.key, this.dark = false, this.size = 13});
  @override
  Widget build(BuildContext context) => Container(
        padding: EdgeInsets.symmetric(horizontal: size * .5, vertical: size * .12),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(size * .4),
          color: dark ? const Color(0x1a000000) : Colors.white.withValues(alpha: .1),
          border: Border.all(color: dark ? const Color(0x55000000) : Colors.white38),
        ),
        child: Text(label,
            style: TextStyle(fontSize: size, fontWeight: FontWeight.w900, color: dark ? const Color(0xff0d141c) : Colors.white)),
      );
}

/// Translucent navy panel with a soft cyan rim.
class Panel extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final Color? border;
  final double radius;
  const Panel({super.key, required this.child, this.padding = const EdgeInsets.all(20), this.border, this.radius = Ui.radius});
  @override
  Widget build(BuildContext context) => Container(
        padding: padding,
        decoration: BoxDecoration(
          color: Ui.panel,
          borderRadius: BorderRadius.circular(radius),
          border: Border.all(color: border ?? Ui.lineSoft, width: 1.5),
          boxShadow: const [BoxShadow(color: Color(0x55000000), blurRadius: 24, offset: Offset(0, 10))],
        ),
        child: child,
      );
}

class SectionLabel extends StatelessWidget {
  final String text;
  const SectionLabel(this.text, {super.key});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Text(text.toUpperCase(),
            style: const TextStyle(color: Ui.muted, fontWeight: FontWeight.w900, fontSize: 12, letterSpacing: 1.4)),
      );
}

class TagChip extends StatelessWidget {
  final String label;
  final IconData? icon;
  final Color color;
  const TagChip(this.label, {super.key, this.icon, this.color = Ui.soft});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(
          color: Colors.black.withValues(alpha: .32),
          borderRadius: BorderRadius.circular(99),
          border: Border.all(color: Colors.white24),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (icon != null) ...[Icon(icon, size: 16, color: color), const SizedBox(width: 6)],
          Flexible(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: color, fontWeight: FontWeight.w800, fontSize: 13.5))),
        ]),
      );
}

/// Status dot + label used for camera and tracking readiness.
class StatusLine extends StatelessWidget {
  final Color color;
  final String label;
  final String? detail;
  const StatusLine({super.key, required this.color, required this.label, this.detail});
  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        Container(
          width: 10,
          height: 10,
          decoration: BoxDecoration(color: color, shape: BoxShape.circle, boxShadow: [BoxShadow(color: color.withValues(alpha: .6), blurRadius: 8)]),
        ),
        const SizedBox(width: 10),
        Flexible(
          child: Text.rich(
            TextSpan(children: [
              TextSpan(text: label, style: const TextStyle(fontWeight: FontWeight.w800)),
              if (detail != null) TextSpan(text: '  $detail', style: const TextStyle(color: Ui.muted, fontWeight: FontWeight.w600)),
            ]),
            overflow: TextOverflow.ellipsis,
          ),
        ),
      ]);
}
