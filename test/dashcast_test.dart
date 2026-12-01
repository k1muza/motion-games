import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/cast/cast.dart';

void main() {
  test('normal build uses the published DashCast ID and namespace', () {
    expect(dashCastAppId,'84912283');
    expect(dashCastNamespace,'urn:x-cast:com.madmod.dashcast');
  });
  test('URL command loads once without reloading the match', () {
    const url='http://192.168.1.20:8787/?dash=session';
    expect(dashCastLoad(url), {'url':url,'force':true,'reload':false,'reload_time':0});
  });
}
