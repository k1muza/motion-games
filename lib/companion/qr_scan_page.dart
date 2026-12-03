import 'dart:async';

import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../ui/theme.dart';

class CompanionQrScanPage extends StatefulWidget {
  const CompanionQrScanPage({super.key});

  @override
  State<CompanionQrScanPage> createState() => _CompanionQrScanPageState();
}

class _CompanionQrScanPageState extends State<CompanionQrScanPage> {
  final MobileScannerController _scanner = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
    formats: const [BarcodeFormat.qrCode],
  );
  bool _accepted = false;

  void _onDetect(BarcodeCapture capture) {
    if (_accepted) return;
    final values = capture.barcodes
        .map((barcode) => barcode.rawValue)
        .whereType<String>()
        .toList(growable: false);
    if (values.isEmpty) return;
    final value = values.first;
    _accepted = true;
    Navigator.of(context).pop(value);
  }

  @override
  void dispose() {
    unawaited(_scanner.dispose());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Palette.bgBottom,
    appBar: AppBar(title: const Text('Scan console QR')),
    body: AppBackground(
      child: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            children: [
              Expanded(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(24),
                  child: MobileScanner(
                    controller: _scanner,
                    onDetect: _onDetect,
                  ),
                ),
              ),
              const SizedBox(height: 18),
              const Text(
                'Point your camera at the controller code shown on the console.',
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: Palette.text,
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 10),
              const Text(
                'The link is checked before the companion opens it.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Palette.muted),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}
