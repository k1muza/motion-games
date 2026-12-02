import 'package:flutter/material.dart';
import 'package:qr/qr.dart';

/// A QR code for [data], dark modules on a white card with the quiet zone scanners need.
class QrView extends StatelessWidget {
  final String data;
  final double size;
  const QrView({super.key, required this.data, this.size = 132});

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'QR code for $data',
      child: Container(
        width: size,
        height: size,
        padding: EdgeInsets.all(size * .06),
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(10)),
        child: CustomPaint(painter: _QrPainter(QrImage(QrCode.fromData(data: data, errorCorrectLevel: QrErrorCorrectLevel.M)))),
      ),
    );
  }
}

class _QrPainter extends CustomPainter {
  final QrImage qr;
  _QrPainter(this.qr);

  @override
  void paint(Canvas canvas, Size size) {
    final n = qr.moduleCount, cell = size.shortestSide / n;
    final paint = Paint()..color = const Color(0xff0b2233);
    final path = Path();
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        // Slight overlap avoids hairline seams between modules when scaled.
        if (qr.isDark(y, x)) path.addRect(Rect.fromLTWH(x * cell, y * cell, cell + .5, cell + .5));
      }
    }
    canvas.drawPath(path, paint);
  }

  @override
  bool shouldRepaint(_QrPainter old) => old.qr != qr;
}
