import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Glowing pill buttons matching the home-screen artwork (design/play.png, design/settings.png, ...).
/// The TV shell draws the same buttons in CSS (`.mg-btn` in assets/display/index.html).
enum MenuButtonStyle { primary, secondary }

class MenuButton extends StatefulWidget {
  final String label;
  final Widget icon;
  final MenuButtonStyle style;
  final double width;
  final VoidCallback onPressed;

  /// Enlarges glyphs that sit small in their icon box (e.g. the group outline).
  final double iconScale;

  const MenuButton({
    super.key,
    required this.label,
    required this.icon,
    required this.width,
    required this.onPressed,
    this.style = MenuButtonStyle.secondary,
    this.iconScale = 1,
  });

  /// Yellow "Play Game" style.
  const MenuButton.primary({super.key, required this.label, required this.icon, required this.width, required this.onPressed, this.iconScale = 1})
      : style = MenuButtonStyle.primary;

  @override
  State<MenuButton> createState() => _MenuButtonState();
}

class _Look {
  final List<Color> rim, fill;
  final Color glow, text, innerEdge;
  final List<Shadow> textShadow;
  const _Look({required this.rim, required this.fill, required this.glow, required this.text, required this.innerEdge, required this.textShadow});
}

const _primary = _Look(
  rim: [Color(0xfffff6a8), Color(0xffffd23a), Color(0xfff2a900)],
  fill: [Color(0xffffe766), Color(0xffffcd1f), Color(0xfff7b500)],
  glow: Color(0xffffb000),
  text: Color(0xff0d141c),
  innerEdge: Color(0x66fff8c4),
  textShadow: [Shadow(color: Color(0x40ffffff), offset: Offset(0, 1))],
);

const _secondary = _Look(
  rim: [Color(0xff9beaff), Color(0xff38c8ff), Color(0xff1aa3e8)],
  fill: [Color(0xff164a8a), Color(0xff0d3168), Color(0xff0a2452)],
  glow: Color(0xff1fc0ff),
  text: Colors.white,
  innerEdge: Color(0x5559b8ff),
  textShadow: [Shadow(color: Color(0x99000000), offset: Offset(0, 2), blurRadius: 4)],
);

class _MenuButtonState extends State<MenuButton> {
  bool _down = false;
  bool _focused = false;

  void _set(bool v) => setState(() => _down = v);

  @override
  Widget build(BuildContext context) {
    final look = widget.style == MenuButtonStyle.primary ? _primary : _secondary;
    final primary = widget.style == MenuButtonStyle.primary;
    final height = widget.width / (primary ? 4.1 : 3.7);
    final rim = (height * .07).clamp(2.0, 4.0);
    final fontSize = height * (primary ? .45 : .41);
    final glowStrength = _focused ? 1.0 : .7;

    return Semantics(
      button: true,
      label: widget.label,
      excludeSemantics: true,
      child: AnimatedScale(
        scale: _down ? .94 : 1,
        duration: const Duration(milliseconds: 110),
        curve: Curves.easeOut,
        child: Container(
          width: widget.width,
          height: height,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(height / 2),
            gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: look.rim),
            boxShadow: [
              BoxShadow(color: look.glow.withValues(alpha: .75 * glowStrength), blurRadius: height * .45, spreadRadius: height * .02),
              BoxShadow(color: look.glow.withValues(alpha: .35 * glowStrength), blurRadius: height * .9),
            ],
          ),
          padding: EdgeInsets.all(rim),
          child: Material(
            shape: StadiumBorder(side: BorderSide(color: look.innerEdge, width: 1)),
            clipBehavior: Clip.antiAlias,
            color: Colors.transparent,
            child: Ink(
              decoration: BoxDecoration(
                gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, stops: const [0, .55, 1], colors: look.fill),
              ),
              child: InkWell(
                customBorder: const StadiumBorder(),
                splashColor: Colors.white.withValues(alpha: .18),
                highlightColor: Colors.white.withValues(alpha: .06),
                onFocusChange: (v) => setState(() => _focused = v),
                onTapDown: (_) => _set(true),
                onTapCancel: () => _set(false),
                onTapUp: (_) => _set(false),
                onTap: () {
                  HapticFeedback.selectionClick();
                  widget.onPressed();
                },
                child: Stack(children: [
                  // Soft sheen over the upper half, like the rendered buttons.
                  Positioned.fill(
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          begin: Alignment.topCenter,
                          end: Alignment.bottomCenter,
                          stops: const [0, .5],
                          colors: [Colors.white.withValues(alpha: primary ? .22 : .10), Colors.white.withValues(alpha: 0)],
                        ),
                      ),
                    ),
                  ),
                  Center(
                    child: Padding(
                      padding: EdgeInsets.symmetric(horizontal: height * .3),
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: IconTheme(
                          data: IconThemeData(color: look.text, size: fontSize * (primary ? 1.9 : 1.4) * widget.iconScale, shadows: look.textShadow),
                          child: Row(mainAxisSize: MainAxisSize.min, children: [
                            widget.icon,
                            SizedBox(width: fontSize * .45),
                            Text(
                              widget.label,
                              maxLines: 1,
                              style: TextStyle(
                                fontFamily: 'Nunito',
                                fontVariations: const [FontVariation('wght', 850)],
                                fontWeight: FontWeight.w800,
                                fontSize: fontSize,
                                height: 1.1,
                                color: look.text,
                                shadows: look.textShadow,
                              ),
                            ),
                          ]),
                        ),
                      ),
                    ),
                  ),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// White disc with a navy question mark, as on the "How to Play" button.
class QuestionIcon extends StatelessWidget {
  const QuestionIcon({super.key});

  @override
  Widget build(BuildContext context) {
    final size = IconTheme.of(context).size ?? 24;
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: const BoxDecoration(
        shape: BoxShape.circle,
        gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Colors.white, Color(0xffdfe9f5)]),
        boxShadow: [BoxShadow(color: Color(0x66000000), blurRadius: 4, offset: Offset(0, 2))],
      ),
      child: Text('?',
          style: TextStyle(
            fontFamily: 'Nunito',
            fontVariations: const [FontVariation('wght', 900)],
            fontWeight: FontWeight.w900,
            fontSize: size * .78,
            height: 1,
            color: const Color(0xff0b2a5c),
          )),
    );
  }
}
