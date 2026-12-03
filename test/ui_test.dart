import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/app_controller.dart';
import 'package:motion_games/main.dart';
import 'package:motion_games/ui/touch_page.dart';

void main() {
  setUp(() => HttpOverrides.global = null);

  testWidgets('home page shows game cards and menu buttons; swiping picks a game and Play offers both modes', (tester) async {
    tester.view.physicalSize = const Size(1080, 2340);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final c = AppController();
    await tester.pumpWidget(MotionGamesApp(controller: c));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.bySemanticsLabel('Smash Tennis'), findsOneWidget);
    expect(find.bySemanticsLabel('Little Knights'), findsOneWidget);
    for (final label in ['Play Game', 'How to Play', 'Multiplayer', 'Companion', 'Settings']) {
      expect(find.bySemanticsLabel(label), findsOneWidget);
    }
    expect(tester.takeException(), isNull);
    await tester.fling(find.byType(PageView), const Offset(-300, 0), 1000);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    expect(c.server.game, 'fight');
    await tester.tap(find.bySemanticsLabel('Play Game'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('Motion'), findsOneWidget);
    expect(find.text('Touch'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    c.dispose();
  });

  for (final size in [const Size(2340, 1080), const Size(1920, 1080), const Size(1600, 720)]) {
    testWidgets('home page fits a landscape phone (${size.width.round()}x${size.height.round()})', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = size.height > 1000 ? 3 : 2;
      addTearDown(tester.view.reset);
      final c = AppController();
      await tester.pumpWidget(MotionGamesApp(controller: c));
      await tester.pump(const Duration(milliseconds: 300));
      expect(tester.takeException(), isNull);
      for (final label in ['Play Game', 'How to Play', 'Multiplayer', 'Settings', 'Smash Tennis']) {
        expect(find.bySemanticsLabel(label), findsOneWidget);
      }
      await tester.tap(find.bySemanticsLabel('Play Game'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      expect(tester.takeException(), isNull);
      expect(find.text('Motion'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      c.dispose();
    });
  }

  testWidgets('Companion is available from the main menu and offers shared QR scanning', (tester) async {
    tester.view.physicalSize = const Size(1080, 2340);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final c = AppController();
    await tester.pumpWidget(MotionGamesApp(controller: c));
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.bySemanticsLabel('Companion'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('Companion controller'), findsOneWidget);
    expect(find.text('Scan console QR code'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    c.dispose();
  });

  testWidgets('Play sheet offers Family and Advanced tennis; Little Knights has no style choice', (tester) async {
    tester.view.physicalSize = const Size(1080, 2340);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final c = AppController();
    c.selectGame('tennis');
    await tester.pumpWidget(MotionGamesApp(controller: c));
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.bySemanticsLabel('Play Game'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('Family'), findsOneWidget);
    await tester.tap(find.text('Advanced'));
    await tester.pump();
    expect(c.tennisStyle, 'advanced');
    expect(c.engine.requirePosition, true);
    expect(find.text('Move around the court and time your shots yourself.'), findsOneWidget);
    await tester.tap(find.text('Family'));
    await tester.pump();
    expect(c.tennisStyle, 'family');
    await tester.pumpWidget(const SizedBox());
    c.dispose();
  });

  testWidgets('players are chosen on the home Play sheet for duel games, not for tennis', (tester) async {
    tester.view.physicalSize = const Size(1080, 2340);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final c = AppController();
    c.selectGame('fight');
    await tester.pumpWidget(MotionGamesApp(controller: c));
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.bySemanticsLabel('Play Game'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('1 Player'), findsOneWidget);
    expect(c.duel, false);
    await tester.tap(find.text('2 Players'));
    await tester.pump();
    expect(c.duel, true);
    expect(c.duelActive, true);
    await tester.tap(find.text('1 Player'));
    await tester.pump();
    expect(c.duel, false);
    await tester.pumpWidget(const SizedBox());
    c.dispose();

    final t = AppController();
    t.selectGame('tennis');
    await tester.pumpWidget(MotionGamesApp(controller: t));
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.bySemanticsLabel('Play Game'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('2 Players'), findsNothing);
    await tester.pumpWidget(const SizedBox());
    t.dispose();
  });

  test('tennis play style configures the pose engine; Little Knights keeps full-body tracking', () {
    final c = AppController();
    expect(c.tennisStyle, 'family');
    c.selectGame('tennis');
    expect(c.assisted, true);
    expect(c.engine.requirePosition, false);
    expect(c.engine.anyHand, true);
    expect(c.motionHint, contains('runs to the ball'));
    c.setTennisStyle('advanced');
    expect(c.engine.requirePosition, true);
    expect(c.engine.anyHand, false);
    expect(c.motionHint, contains('Side-step'));
    c.setTennisStyle('family');
    c.selectGame('fight');
    expect(c.assisted, false);
    expect(c.engine.requirePosition, true);
    expect(c.engine.anyHand, false);
    expect(c.engine.fastConfirm, true);
    expect(c.engine.anyDirection, true);
    expect(c.engine.rearmMs, 600);
    c.selectGame('tennis');
    expect(c.engine.anyDirection, false);
    c.dispose();
  });

  test('two-player duel applies to Little Knights only', () async {
    final c = AppController();
    await c.setDuel(true);
    for (final (game, duel) in [('fight', true), ('bowling', false), ('tennis', false)]) {
      c.selectGame(game);
      expect(c.supportsDuel, duel, reason: game);
      expect(c.duelActive, duel, reason: game);
    }
    c.selectGame('fight');
    // Player 2 copies player 1's combat tuning and accepts either arm.
    expect(c.engine2.anyDirection, true);
    expect(c.engine2.rearmMs, c.engine.rearmMs);
    expect(c.engine2.anyHand, true);
    c.dispose();
  });

  for (final game in ['tennis', 'fight', 'bowling']) {
    testWidgets('touch controller lays out in landscape and sends actions ($game)', (tester) async {
      tester.view.physicalSize = const Size(2340, 1080);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      final c = AppController();
      c.selectGame(game);
      c.enterTouch();
      await tester.pumpWidget(MaterialApp(home: TouchPage(c: c)));
      await tester.pump();
      final label = game == 'tennis' ? 'SWING' : game == 'bowling' ? 'BOWL' : 'ATTACK';
      await tester.tap(find.text(label));
      await tester.pump();
      expect(c.swings, 1);
      if (game == 'bowling') {
        expect(find.text('Aim'), findsOneWidget);
        expect(find.text('Hook'), findsOneWidget);
        expect(tester.takeException(), isNull);
        c.leaveTouch();
        await tester.pumpWidget(const SizedBox());
        c.dispose();
        return;
      }
      if (game == 'tennis') {
        // Family play (default) moves the player automatically, so there is no movement pad.
        expect(find.text('NET'), findsNothing);
        c.setTennisStyle('advanced');
        await tester.pump();
      }
      await tester.tap(find.text(game == 'tennis' ? 'NET' : 'SLIDE TO MOVE'));
      await tester.pump();
      if (game == 'tennis') expect(c.touchZ, greaterThan(.8));
      if (game != 'tennis') {
        final gesture = await tester.startGesture(tester.getCenter(find.text('GUARD')));
        await tester.pump();
        expect(c.touchGuard, true);
        await gesture.up();
        await tester.pump();
        expect(c.touchGuard, false);
      }
      c.leaveTouch();
      await tester.pumpWidget(const SizedBox());
      c.dispose();
    });
  }
}
