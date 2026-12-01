import 'package:flutter/material.dart';
import '../app_controller.dart';
import 'theme.dart';

/// Restarts the current game on the TV after a confirmation. Disabled when no TV is connected.
class RestartButton extends StatelessWidget {
  final AppController c;
  final bool compact;
  const RestartButton({super.key, required this.c, this.compact = true});

  Future<void> _confirm(BuildContext context) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: const Color(0xff0f2f3b),
        icon: const Icon(Icons.restart_alt_rounded, color: Palette.warm, size: 32),
        title: Text('Restart ${c.game.title}?'),
        content: const Text('The current match and score will be reset on the TV.', textAlign: TextAlign.center),
        actionsAlignment: MainAxisAlignment.center,
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Restart')),
        ],
      ),
    );
    if (ok != true || !context.mounted) return;
    final sent = c.restartGame();
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: Text(sent ? '${c.game.title} restarted' : 'No TV connected'),
      duration: const Duration(seconds: 2),
    ));
  }

  @override
  Widget build(BuildContext context) {
    final enabled = c.server.connected;
    if (compact) {
      return IconButton.filledTonal(
        tooltip: 'Restart game',
        onPressed: enabled ? () => _confirm(context) : null,
        icon: const Icon(Icons.restart_alt_rounded),
        style: IconButton.styleFrom(backgroundColor: Palette.card),
      );
    }
    return OutlinedButton.icon(
      onPressed: enabled ? () => _confirm(context) : null,
      icon: const Icon(Icons.restart_alt_rounded),
      label: const Text('Restart'),
    );
  }
}
