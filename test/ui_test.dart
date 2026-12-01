import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/app_controller.dart';
import 'package:motion_games/main.dart';
import 'package:motion_games/ui/touch_page.dart';

void main() {
  setUp(() => HttpOverrides.global = null);

  testWidgets('home page renders game, TV and play-mode sections on a phone', (tester) async {
    tester.view.physicalSize = const Size(1080, 2340);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final c = AppController();
    await tester.pumpWidget(MotionGamesApp(controller: c));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Smash Tennis'), findsOneWidget);
    expect(find.text('Little Knights'), findsOneWidget);
    expect(find.text('Motion'), findsOneWidget);
    expect(find.text('Touch'), findsOneWidget);
    await tester.tap(find.text('Little Knights'));
    await tester.pump();
    expect(c.server.game, 'fight');
    await tester.pumpWidget(const SizedBox());
    c.dispose();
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
    expect(c.engine.fastConfirm, false);
    c.dispose();
  });

  for (final game in ['tennis', 'fight']) {
    testWidgets('touch controller lays out in landscape and sends actions ($game)', (tester) async {
      tester.view.physicalSize = const Size(2340, 1080);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      final c = AppController();
      c.selectGame(game);
      c.enterTouch();
      await tester.pumpWidget(MaterialApp(home: TouchPage(c: c)));
      await tester.pump();
      final label = game == 'tennis' ? 'SWING' : 'ATTACK';
      await tester.tap(find.text(label));
      await tester.pump();
      expect(c.swings, 1);
      if (game == 'tennis') {
        // Family play (default) moves the player automatically, so there is no movement pad.
        expect(find.text('NET'), findsNothing);
        c.setTennisStyle('advanced');
        await tester.pump();
      }
      await tester.tap(find.text(game == 'tennis' ? 'NET' : 'SLIDE TO MOVE'));
      await tester.pump();
      if (game == 'tennis') expect(c.touchZ, greaterThan(.8));
      if (game == 'fight') {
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
