import 'package:flutter/material.dart';

/// Static description of each game for the controller UI.
class GameInfo {
  final String id, title, tagline, motionHint, touchHint, actionLabel;
  final IconData icon, actionIcon;
  final List<Color> colors;

  /// Range of the `x` position target the display expects. Positive moves right on screen.
  final double minX, maxX;

  /// Court depth range (0 = start line, positive = toward the net). Null when the game has no depth.
  final double? minZ, maxZ;
  final bool hasGuard;
  bool get hasDepth => minZ != null && maxZ != null;

  /// Games offering an assisted Family style (automatic positioning) and a manual Advanced style.
  /// [motionHint]/[touchHint] describe Family play; these describe Advanced play.
  final String? manualMotionHint, manualTouchHint;
  bool get hasPlayStyles => manualMotionHint != null;

  const GameInfo({
    required this.id,
    required this.title,
    required this.tagline,
    required this.motionHint,
    required this.touchHint,
    required this.actionLabel,
    required this.icon,
    required this.actionIcon,
    required this.colors,
    required this.minX,
    required this.maxX,
    this.minZ,
    this.maxZ,
    this.hasGuard = false,
    this.manualMotionHint,
    this.manualTouchHint,
  });
}

const games = <GameInfo>[
  GameInfo(
    id: 'tennis',
    title: 'Smash Tennis',
    tagline: 'Rally on an island court',
    motionHint:
        'Stand facing the TV and swing your arm when the ring closes on the ball. Your player runs to the ball for you.',
    touchHint:
        'Tap SWING when the ring closes on the ball · your player runs for you',
    manualMotionHint:
        'Side-step to move. Step toward the camera to approach the net. Swing your arm to hit or serve.',
    manualTouchHint: 'Drag around the court · tap SWING to hit or serve',
    actionLabel: 'SWING',
    icon: Icons.sports_tennis,
    actionIcon: Icons.sports_tennis,
    colors: [Color(0xff34d399), Color(0xff0e7490)],
    minX: -1,
    maxX: 1,
    minZ: -.24,
    maxZ: 1.1,
  ),
  GameInfo(
    id: 'fight',
    title: 'Little Knights',
    tagline: 'Sword and shield duels',
    motionHint:
        'Side-step to move. Swing your sword hand to attack. Raise your free hand near your chest to guard.',
    touchHint: 'Slide to move · ATTACK to strike · hold GUARD to block',
    actionLabel: 'ATTACK',
    icon: Icons.shield_outlined,
    actionIcon: Icons.flash_on,
    colors: [Color(0xffff8a4c), Color(0xff9333ea)],
    minX: -.25,
    maxX: 1.15,
    hasGuard: true,
  ),
  GameInfo(
    id: 'bowling',
    title: 'Sunset Strike',
    tagline: 'Family arcade bowling',
    motionHint:
        'Side-step to position your bowler. Swing your arm gently to bowl. Camera swing detection is experimental.',
    touchHint: 'Choose position, aim, power and hook, then tap BOWL.',
    actionLabel: 'BOWL',
    icon: Icons.sports_baseball,
    actionIcon: Icons.sports_baseball,
    colors: [Color(0xffffc66d), Color(0xff246268)],
    minX: -.43,
    maxX: .43,
  ),
  GameInfo(
    id: 'golf',
    title: 'Adventure Golf',
    tagline: 'Explore 26 miniature golf holes',
    motionHint:
        'Hold the phone with its top pointing down and screen toward the TV. Turn to aim, then make a gentle putting stroke.',
    touchHint: 'Aim, choose power and tap PUTT.',
    actionLabel: 'PUTT',
    icon: Icons.sports_golf,
    actionIcon: Icons.sports_golf,
    colors: [Color(0xff6dd59a), Color(0xff236c48)],
    minX: -1,
    maxX: 1,
  ),
];

GameInfo gameById(String id) =>
    games.firstWhere((g) => g.id == id, orElse: () => games.first);
