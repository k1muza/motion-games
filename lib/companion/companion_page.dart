import 'package:flutter/material.dart';

import '../ui/theme.dart';
import 'controller_link.dart';
import 'diagnostics_page.dart';
import 'motion_lab_page.dart';
import 'qr_scan_page.dart';
import 'webview_controller_page.dart';

class CompanionPage extends StatefulWidget {
  const CompanionPage({super.key});

  @override
  State<CompanionPage> createState() => _CompanionPageState();
}

class _CompanionPageState extends State<CompanionPage> {
  final TextEditingController _url = TextEditingController();
  String? _error;
  bool _opening = false;

  @override
  void dispose() {
    _url.dispose();
    super.dispose();
  }

  Future<void> _scan() async {
    final value = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => const CompanionQrScanPage()),
    );
    if (value == null || !mounted) return;
    _url.text = value;
    await _connect(value);
  }

  Future<void> _connect([String? value]) async {
    setState(() {
      _error = null;
      _opening = true;
    });
    try {
      final link = ControllerLink.parse(value ?? _url.text);
      if (!mounted) return;
      await Navigator.of(context).push<void>(
        MaterialPageRoute(
          builder: (_) => CompanionWebControllerPage(link: link),
        ),
      );
    } on FormatException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Palette.bgBottom,
    appBar: AppBar(
      title: const Text('Companion controller'),
      actions: [
        IconButton(
          tooltip: 'Motion diagnostics',
          onPressed: () => Navigator.of(context).push<void>(
            MaterialPageRoute(builder: (_) => const CompanionDiagnosticsPage()),
          ),
          icon: const Icon(Icons.monitor_heart_outlined),
        ),
      ],
    ),
    body: AppBackground(
      child: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 560),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
              children: [
                const SizedBox(height: 8),
                Container(
                  width: 82,
                  height: 82,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: Palette.accent.withValues(alpha: .14),
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: Palette.accent.withValues(alpha: .45),
                    ),
                  ),
                  child: const Icon(
                    Icons.sports_esports_rounded,
                    size: 42,
                    color: Palette.accent,
                  ),
                ),
                const SizedBox(height: 18),
                const Text(
                  'Your phone, your controller',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 25, fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 8),
                const Text(
                  'Scan the same player QR used by a phone browser. Companion opens that controller securely and adds native controls when the page supports them.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Palette.muted, height: 1.4),
                ),
                const SizedBox(height: 22),
                FilledButton.icon(
                  onPressed: _opening ? null : _scan,
                  icon: const Icon(Icons.qr_code_scanner_rounded),
                  label: const Text('Scan console QR code'),
                ),
                const SizedBox(height: 12),
                OutlinedButton.icon(
                  onPressed: _opening
                      ? null
                      : () => Navigator.of(context).push<void>(
                          MaterialPageRoute(
                            builder: (_) => const MotionLabPage(),
                          ),
                        ),
                  icon: const Icon(Icons.science_outlined),
                  label: const Text('Bowling Motion Lab · offline'),
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: _opening
                      ? null
                      : () => Navigator.of(context).push<void>(
                          MaterialPageRoute(
                            builder: (_) => const MotionLabPage(golf: true),
                          ),
                        ),
                  icon: const Icon(Icons.sports_golf),
                  label: const Text('Golf Motion Playground · offline'),
                ),
                const SizedBox(height: 18),
                const Row(
                  children: [
                    Expanded(child: Divider()),
                    Padding(
                      padding: EdgeInsets.symmetric(horizontal: 12),
                      child: Text(
                        'OR ENTER LINK',
                        style: TextStyle(
                          color: Palette.muted,
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    Expanded(child: Divider()),
                  ],
                ),
                const SizedBox(height: 14),
                TextField(
                  controller: _url,
                  keyboardType: TextInputType.url,
                  textInputAction: TextInputAction.go,
                  autocorrect: false,
                  enableSuggestions: false,
                  onSubmitted: _connect,
                  decoration: const InputDecoration(
                    labelText: 'Console controller URL',
                    hintText: 'http://console:8787/pad?k=…&fp=…&sp=…',
                    prefixIcon: Icon(Icons.link_rounded),
                    border: OutlineInputBorder(),
                  ),
                ),
                if (_error != null) ...[
                  const SizedBox(height: 10),
                  Text(
                    _error!,
                    style: const TextStyle(color: Palette.danger),
                    textAlign: TextAlign.center,
                  ),
                ],
                const SizedBox(height: 12),
                OutlinedButton.icon(
                  onPressed: _opening ? null : _connect,
                  icon: const Icon(Icons.arrow_forward_rounded),
                  label: Text(_opening ? 'Opening…' : 'Open controller'),
                ),
                const SizedBox(height: 20),
                const GlassCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Local browser option',
                        style: TextStyle(fontWeight: FontWeight.w800),
                      ),
                      SizedBox(height: 6),
                      Text(
                        'The console shows one QR per player. A browser uses its touch controls; Companion securely opens the same pairing link and enables available native capabilities.',
                        style: TextStyle(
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
          ),
        ),
      ),
    ),
  );
}
