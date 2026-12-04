import 'package:flutter/material.dart';

import '../games.dart';

/// One step of a game's control instructions on the desktop.
class ControlHint {
  final IconData icon;
  final String action, how;
  const ControlHint(this.icon, this.action, this.how);
}

/// Desktop presentation of a game: artwork, webcam instructions and camera needs. Gameplay rules,
/// assets and recognition settings stay shared with the phone app ([GameInfo], MotionProfile).
class DesktopGame {
  final GameInfo info;
  final String banner, card, genre;
  final Color accent;

  /// What the camera must see. Combat games only need the upper body on a webcam.
  final String framing;
  final List<String> tags;
  final List<ControlHint> controls;

  /// Second-player keyboard keys, when the game supports a local keyboard opponent.
  final String? keyboardPlayer2;
  const DesktopGame({
    required this.info,
    required this.banner,
    required this.card,
    required this.genre,
    required this.accent,
    required this.framing,
    required this.tags,
    required this.controls,
    this.keyboardPlayer2,
  });

  String get id => info.id;
  String get title => info.title;
  String get tagline => info.tagline;
}

final desktopGames = <DesktopGame>[
  DesktopGame(
    info: gameById('fight'),
    banner: 'assets/images/banner_fight.jpg',
    card: 'assets/images/card_fight.png',
    genre: 'Sword & shield duel',
    accent: const Color(0xffff8a4c),
    framing: 'Head, shoulders and both hands',
    tags: const ['Upper body', '1–2 players', 'Sit or stand'],
    controls: const [
      ControlHint(
        Icons.flash_on_rounded,
        'Attack',
        'Swing your sword hand in any direction.',
      ),
      ControlHint(
        Icons.shield_rounded,
        'Shield',
        'Raise your other hand in front of your chest and hold.',
      ),
      ControlHint(
        Icons.swap_horiz_rounded,
        'Advance / retreat',
        'Lean or step toward the screen to advance, back to retreat. Return to your start spot to stop.',
      ),
    ],
    keyboardPlayer2: '← → move · ↑ attack · ↓ shield · / dodge',
  ),
  DesktopGame(
    info: gameById('tennis'),
    banner: 'assets/images/banner_tennis.jpg',
    card: 'assets/images/card_tennis.png',
    genre: 'Island tennis',
    accent: const Color(0xff34d399),
    framing: 'Head, shoulders and swinging arm',
    tags: const ['Upper body', 'Family or Advanced', '3 CPU levels'],
    controls: const [
      ControlHint(
        Icons.sports_tennis_rounded,
        'Swing',
        'Swing your arm when the ring closes on the ball. Your player runs for you.',
      ),
      ControlHint(
        Icons.directions_walk_rounded,
        'Advanced play',
        'Side-step to move and step toward the camera to approach the net (full body in view).',
      ),
    ],
  ),
  DesktopGame(
    info: gameById('bowling'),
    banner: 'assets/images/banner_bowling.jpg',
    card: 'assets/images/card_bowling.png',
    genre: 'Family bowling',
    accent: const Color(0xffffc66d),
    framing: 'Shoulders, hips and swinging arm',
    tags: const ['Take turns', '1–4 bowlers', 'Bumpers for little ones'],
    controls: const [
      ControlHint(
        Icons.swap_horiz_rounded,
        'Line up',
        'Side-step to move your bowler across the lane.',
      ),
      ControlHint(
        Icons.sports_baseball,
        'Bowl',
        'Swing your arm forward gently. A bigger swing rolls the ball harder. Camera swing detection is experimental.',
      ),
      ControlHint(
        Icons.smartphone_rounded,
        'Or use a phone',
        'Choose Phone for Player 1 to aim, set power and hook, then tap BOWL.',
      ),
    ],
  ),
  DesktopGame(
    info: gameById('golf'),
    banner: 'assets/images/banner_golf.jpg',
    card: 'assets/images/adventure_golf_title.png',
    genre: 'Adventure miniature golf',
    accent: const Color(0xff6dd59a),
    framing: 'Phone controller · no camera required',
    tags: const ['26 holes', 'Motion or touch', 'Precision putting'],
    controls: const [
      ControlHint(
        Icons.explore,
        'Aim',
        'Point the top of the phone downward, screen facing the TV. Turn left or right.',
      ),
      ControlHint(
        Icons.sports_golf,
        'Putt',
        'Move the phone gently back and then forward through the starting position.',
      ),
      ControlHint(
        Icons.touch_app,
        'Touch',
        'Use the phone sliders to aim and set power.',
      ),
    ],
  ),
];

DesktopGame desktopGameById(String id) => desktopGames.firstWhere(
  (g) => g.id == id,
  orElse: () => desktopGames.first,
);
