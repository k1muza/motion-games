import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../app_controller.dart';
import '../games.dart';
import 'restart_button.dart';
import 'theme.dart';

/// Landscape on-screen controller: slide pad to move, big buttons for actions.
/// Uses raw pointer events (not tap gestures) so input fires on finger-down with no gesture delay.
class TouchPage extends StatefulWidget {
  final AppController c;
  const TouchPage({super.key, required this.c});
  @override
  State<TouchPage> createState() => _TouchPageState();
}

class _TouchPageState extends State<TouchPage> {
  @override
  void initState() {
    super.initState();
    SystemChrome.setPreferredOrientations([DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight]);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  }

  @override
  void dispose() {
    SystemChrome.setPreferredOrientations([]);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.c;
    return ListenableBuilder(
      listenable: c,
      builder: (context, _) {
        final game = c.game;
        return Scaffold(
          backgroundColor: Colors.transparent,
          body: AppBackground(
            glow: game.colors.first,
            child: SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 16),
                child: Column(children: [
                  PageHeader(
                    title: game.title,
                    subtitle: c.touchHint,
                    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                      StatusPill(label: '${c.swings} ${game.hasGuard ? 'attacks' : 'swings'}', color: Palette.muted, icon: game.actionIcon),
                      const SizedBox(width: 8),
                      StatusPill(
                        label: c.server.connected ? 'TV on' : 'No TV',
                        color: c.server.connected ? Palette.accent : Palette.warm,
                        icon: c.server.connected ? Icons.tv_rounded : Icons.tv_off_rounded,
                      ),
                      const SizedBox(width: 8),
                      RestartButton(c: c),
                    ]),
                  ),
                  const SizedBox(height: 14),
                  Expanded(
                    child: game.id == 'bowling' ? _BowlingControls(c:c) : Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                      // Family play moves the player automatically, so the pad would only distract.
                      if (!c.assisted) ...[
                        Expanded(flex: 3, child: _MovePad(key: ValueKey(game.id), game: game, onMove: c.setTouchPosition)),
                        const SizedBox(width: 20),
                      ],
                      Expanded(flex: 2, child: _Actions(c: c, game: game)),
                    ]),
                  ),
                ]),
              ),
            ),
          ),
        );
      },
    );
  }
}

/// Position pad. Absolute: the thumb's place on the pad is the player's place on the court.
/// Games with depth get a 2D mini-court (top = net); others slide horizontally only.
class _MovePad extends StatefulWidget {
  final GameInfo game;
  final void Function(double x, double z) onMove;
  const _MovePad({super.key, required this.game, required this.onMove});
  @override
  State<_MovePad> createState() => _MovePadState();
}

class _MovePadState extends State<_MovePad> {
  static const thumb = 92.0;
  late double fx = _frac(0, widget.game.minX, widget.game.maxX);
  late double fz = widget.game.hasDepth ? _frac(0, widget.game.minZ!, widget.game.maxZ!) : .5;
  int? pointer;

  static double _frac(double v, double min, double max) => (v - min) / (max - min);

  void _update(Offset pos, Size size) {
    final g = widget.game;
    final nx = ((pos.dx - thumb / 2) / (size.width - thumb)).clamp(0.0, 1.0);
    final nz = g.hasDepth ? (1 - (pos.dy - thumb / 2) / (size.height - thumb)).clamp(0.0, 1.0) : .5;
    setState(() {
      fx = nx;
      fz = nz;
    });
    widget.onMove(g.minX + nx * (g.maxX - g.minX), g.hasDepth ? g.minZ! + nz * (g.maxZ! - g.minZ!) : 0);
  }

  void _release(PointerEvent e) {
    if (e.pointer == pointer) setState(() => pointer = null);
  }

  @override
  Widget build(BuildContext context) {
    final g = widget.game, colors = g.colors;
    return LayoutBuilder(builder: (context, cons) {
      final size = cons.biggest, uw = size.width - thumb, uh = size.height - thumb;
      final homeX = _frac(0, g.minX, g.maxX);
      final homeZ = g.hasDepth ? _frac(0, g.minZ!, g.maxZ!) : .5;
      final active = pointer != null;
      return Listener(
        behavior: HitTestBehavior.opaque,
        onPointerDown: (e) {
          if (pointer != null) return;
          pointer = e.pointer;
          _update(e.localPosition, size);
        },
        onPointerMove: (e) {
          if (e.pointer == pointer) _update(e.localPosition, size);
        },
        onPointerUp: _release,
        onPointerCancel: _release,
        child: Container(
          decoration: BoxDecoration(
            color: Palette.card,
            borderRadius: BorderRadius.circular(30),
            border: Border.all(color: active ? colors.first.withValues(alpha: .6) : Palette.cardBorder, width: 1.5),
          ),
          child: Stack(children: [
            if (g.hasDepth)
              Positioned.fill(
                child: CustomPaint(painter: _CourtPainter(color: colors.first, inset: thumb / 2, baseline: 1 - homeZ)),
              )
            else
              Positioned(
                left: thumb / 2,
                right: thumb / 2,
                top: size.height / 2 - 5,
                height: 10,
                child: Container(
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(99),
                    gradient: LinearGradient(colors: [colors.first.withValues(alpha: .15), colors.last.withValues(alpha: .4), colors.first.withValues(alpha: .15)]),
                  ),
                ),
              ),
            Positioned(
              top: 14,
              left: 0,
              right: 0,
              child: Text(g.hasDepth ? 'NET' : 'SLIDE TO MOVE',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Palette.muted, fontSize: 12, fontWeight: FontWeight.w800, letterSpacing: 2)),
            ),
            // Start position marker
            Positioned(
              left: thumb / 2 + homeX * uw - 7,
              top: thumb / 2 + (1 - homeZ) * uh - 7,
              child: Container(
                width: 14,
                height: 14,
                decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: Colors.white38, width: 2)),
              ),
            ),
            Positioned(
              left: fx * uw,
              top: (1 - fz) * uh,
              child: AnimatedScale(
                scale: active ? 1.08 : 1,
                duration: const Duration(milliseconds: 120),
                child: Container(
                  width: thumb,
                  height: thumb,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: colors),
                    border: Border.all(color: Colors.white.withValues(alpha: .85), width: 3),
                    boxShadow: [BoxShadow(color: colors.first.withValues(alpha: active ? .7 : .4), blurRadius: active ? 30 : 18)],
                  ),
                  child: const Icon(Icons.directions_run_rounded, color: Colors.white, size: 40),
                ),
              ),
            ),
          ]),
        ),
      );
    });
  }
}

/// Mini half-court: net at the top, baseline at the start position, centre line.
class _CourtPainter extends CustomPainter {
  final Color color;
  final double inset, baseline;
  _CourtPainter({required this.color, required this.inset, required this.baseline});

  @override
  void paint(Canvas canvas, Size size) {
    final r = Rect.fromLTRB(inset, inset, size.width - inset, size.height - inset);
    final line = Paint()
      ..color = Colors.white24
      ..strokeWidth = 2
      ..style = PaintingStyle.stroke;
    final baseY = r.top + baseline * r.height;
    canvas.drawRect(Rect.fromLTRB(r.left, r.top, r.right, baseY), Paint()..color = color.withValues(alpha: .08));
    canvas.drawRect(Rect.fromLTRB(r.left, r.top, r.right, baseY), line);
    final service = r.top + (baseY - r.top) * .45;
    canvas.drawLine(Offset(r.left, service), Offset(r.right, service), line);
    canvas.drawLine(Offset(r.center.dx, r.top), Offset(r.center.dx, service), line);
    canvas.drawLine(Offset(r.left - 6, r.top), Offset(r.right + 6, r.top), Paint()
      ..color = Colors.white60
      ..strokeWidth = 4);
  }

  @override
  bool shouldRepaint(covariant _CourtPainter old) => old.color != color || old.baseline != baseline;
}

class _Actions extends StatelessWidget {
  final AppController c;
  final GameInfo game;
  const _Actions({required this.c, required this.game});

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (context, cons) {
      if (!game.hasGuard) {
        final size = (cons.maxHeight * .8).clamp(120.0, 230.0).toDouble();
        return Center(
          child: _ActionButton(size: size, label: game.actionLabel, icon: game.actionIcon, colors: game.colors, onDown: c.touchAction),
        );
      }
      final big = (cons.maxHeight * .55).clamp(110.0, 190.0).toDouble();
      final small = (cons.maxHeight * .34).clamp(80.0, 120.0).toDouble();
      return Column(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
        _ActionButton(size: big, label: game.actionLabel, icon: game.actionIcon, colors: game.colors, onDown: c.touchAction),
        _ActionButton(
          size: small,
          label: 'GUARD',
          icon: Icons.shield_rounded,
          colors: const [Color(0xff60a5fa), Color(0xff1e40af)],
          onDown: () => c.setTouchGuard(true),
          onUp: () => c.setTouchGuard(false),
        ),
      ]);
    });
  }
}

class _ActionButton extends StatefulWidget {
  final double size;
  final String label;
  final IconData icon;
  final List<Color> colors;
  final VoidCallback onDown;
  final VoidCallback? onUp;
  const _ActionButton({required this.size, required this.label, required this.icon, required this.colors, required this.onDown, this.onUp});
  @override
  State<_ActionButton> createState() => _ActionButtonState();
}

class _ActionButtonState extends State<_ActionButton> {
  int? pointer;

  void _up(PointerEvent e) {
    if (e.pointer != pointer) return;
    setState(() => pointer = null);
    widget.onUp?.call();
  }

  @override
  Widget build(BuildContext context) {
    final pressed = pointer != null, s = widget.size;
    return Listener(
      onPointerDown: (e) {
        if (pointer != null) return;
        setState(() => pointer = e.pointer);
        widget.onDown();
        HapticFeedback.lightImpact();
      },
      onPointerUp: _up,
      onPointerCancel: _up,
      child: AnimatedScale(
        scale: pressed ? .9 : 1,
        duration: const Duration(milliseconds: 90),
        child: Container(
          width: s,
          height: s,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: widget.colors),
            border: Border.all(color: Colors.white.withValues(alpha: pressed ? 1 : .7), width: 3),
            boxShadow: [BoxShadow(color: widget.colors.first.withValues(alpha: pressed ? .8 : .45), blurRadius: pressed ? 36 : 22)],
          ),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
            Icon(widget.icon, color: Colors.white, size: s * .3),
            SizedBox(height: s * .03),
            Text(widget.label, style: TextStyle(color: Colors.white, fontWeight: FontWeight.w900, letterSpacing: 2, fontSize: (s * .1).clamp(12.0, 22.0).toDouble())),
          ]),
        ),
      ),
    );
  }
}

class _BowlingControls extends StatelessWidget {
  final AppController c;
  const _BowlingControls({required this.c});
  @override
  Widget build(BuildContext context) {
    Widget slider(String label,double v,double min,double max,ValueChanged<double> change) => Row(children:[SizedBox(width:84,child:Text(label)),Expanded(child:Slider(value:v.clamp(min,max).toDouble(),min:min,max:max,onChanged:change)),SizedBox(width:50,child:Text(label=='Aim'?'${(v*57.2958).toStringAsFixed(1)}°':'${(v*100).round()}'))]);
    return Row(children:[Expanded(flex:3,child:SingleChildScrollView(child:Column(children:[
      slider('Position',c.touchX,-.43,.43,(v)=>c.setTouchPosition(v,0)),
      slider('Aim',c.bowlingAim,-.065,.065,(v)=>c.setBowlingAim(angle:v)),
      slider('Power',c.bowlingPower,0,1,(v)=>c.setBowlingAim(power:v)),
      slider('Hook',c.bowlingHook,-1,1,(v)=>c.setBowlingAim(hook:v)),
    ]))),const SizedBox(width:16),Expanded(flex:2,child:Center(child:_ActionButton(size:145,label:'BOWL',icon:Icons.sports_baseball,colors:c.game.colors,onDown:c.touchAction)))]);
  }
}
