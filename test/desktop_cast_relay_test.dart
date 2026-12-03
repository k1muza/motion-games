// Windows Google Cast: the desktop host recognises motion in its own page and the app relays its
// packets to the TV through DisplayServer (relayMotion, pause, clearGame).
import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/display_server.dart';

void main() {
  DisplayServer attached(List<Map<String, dynamic>> received) {
    final server = DisplayServer();
    server.reserveCast();
    server.attachCast(received.add);
    return server;
  }

  test('relayed motion keeps movement, renumbers swings and only guards while live', () {
    final received = <Map<String, dynamic>>[];
    final server = attached(received)..selectGame('fight');
    final revision = server.revision;
    server.relayMotion({'tracked': true, 'calibrated': true, 'x': .4, 'guard': true, 'move': 'advance', 'shot': {'id': 57, 'power': .9, 'stroke': 'auto', 'age': 30}});
    final m = received.last;
    expect(m['type'], 'motion');
    expect(m['game'], 'fight');
    expect(m['revision'], revision);
    expect(m['move'], 'advance');
    expect(m['guard'], true);
    expect(m['shot']['power'], .9);
    expect(m['shot']['age'], 30);
    final firstId = m['shot']['id'] as int;
    server.relayMotion({'tracked': true, 'calibrated': true, 'x': .4, 'shot': {'id': 3, 'power': .5}});
    expect(received.last['shot']['id'], firstId + 1, reason: 'the server, not the host page, numbers swings');
    // Not calibrated: no guard and no swing reach the TV.
    server.relayMotion({'tracked': true, 'calibrated': false, 'x': 0, 'guard': true, 'shot': {'id': 4, 'power': 1}});
    expect(received.last['guard'], false);
    expect(received.last.containsKey('shot'), false);
  });

  test('a reconnecting TV gets the game and the pause, but never a stale swing', () {
    final received = <Map<String, dynamic>>[];
    final server = attached(received)..selectGame('fight');
    server.relayMotion({'tracked': true, 'calibrated': true, 'x': .1, 'shot': {'id': 1, 'power': 1}});
    server.pause(true);
    expect(received.last, {'type': 'pause', 'game': 'fight', 'paused': true});
    received.clear();
    server.detachCast();
    server.attachCast(received.add);
    expect(received.first['game'], 'fight');
    expect(received.where((p) => p['type'] == 'motion').single.containsKey('shot'), false);
    expect(received.last, {'type': 'pause', 'game': 'fight', 'paused': true});
    server.pause(false);
    expect(received.last['paused'], false);
  });

  test('leaving the game returns the TV to its waiting screen', () {
    final received = <Map<String, dynamic>>[];
    final server = attached(received)..selectGame('bowling');
    final revision = server.revision;
    server.clearGame();
    expect(received.last['type'], 'game');
    expect(received.last['game'], isNull);
    expect(server.revision, revision + 1);
    expect(server.gameSelected, false);
    // Playing again selects the game afresh, even the same one.
    server.selectGame('bowling');
    expect(received.last['game'], 'bowling');
  });
}
