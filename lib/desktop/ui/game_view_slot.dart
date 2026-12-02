import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';

import '../desktop_controller.dart';
import 'desktop_theme.dart';

/// Reserves space for the native game view (a WebView2 child window drawn above Flutter) and keeps
/// it positioned over this widget. Flutter cannot paint over the native view, so the slot holds a
/// placeholder that is visible only while the view loads or is unavailable.
class GameViewSlot extends StatefulWidget {
  final DesktopController c;
  final Widget placeholder;
  const GameViewSlot({super.key, required this.c, required this.placeholder});
  @override
  State<GameViewSlot> createState() => _GameViewSlotState();
}

class _GameViewSlotState extends State<GameViewSlot> {
  Rect? _last;

  void _report() {
    if (!mounted) return;
    final box = context.findRenderObject() as RenderBox?;
    if (box == null || !box.hasSize || !box.attached) return;
    // Physical pixels of the real window (UiScale changes the logical canvas, not the window).
    final dpr = View.of(context).devicePixelRatio;
    // Map both corners: the slot may sit inside a scaled canvas, so local size != window size.
    final rect = Rect.fromPoints(box.localToGlobal(Offset.zero) * dpr, box.localToGlobal(box.size.bottomRight(Offset.zero)) * dpr);
    final snapped = Rect.fromLTRB(rect.left.roundToDouble(), rect.top.roundToDouble(), rect.right.roundToDouble(), rect.bottom.roundToDouble());
    if (snapped != _last) {
      _last = snapped;
      widget.c.setSlot(snapped);
    }
  }

  @override
  void dispose() {
    widget.c.setSlot(null);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // Re-measure after every layout: window resizes, DPI changes and panel reflows all move the slot.
    SchedulerBinding.instance.addPostFrameCallback((_) => _report());
    return ClipRRect(
      borderRadius: BorderRadius.circular(Ui.radius),
      child: ColoredBox(color: Colors.black, child: widget.placeholder),
    );
  }
}
