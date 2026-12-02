import 'dart:io' show Platform;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'app_controller.dart';
import 'desktop/catalog.dart';
import 'desktop/desktop_app.dart';
import 'desktop/desktop_controller.dart';
import 'desktop/desktop_settings.dart';
import 'desktop/platform/desktop_platform.dart';
import 'ui/home_page.dart';
import 'ui/theme.dart';

void main(List<String> args) {
  WidgetsFlutterBinding.ensureInitialized();
  // The only platform branch in the app: Windows gets the desktop shell (webcam, local play,
  // displays); everything else keeps the phone controller with the TV display.
  if (!kIsWeb && Platform.isWindows) {
    final launch = DesktopLaunchOptions.parse(args);
    final controller = DesktopController(
        platform: MethodChannelDesktopPlatform(), store: SettingsStore.standard(), perfLogPath: launch.perfLog, practice: launch.practice);
    runApp(DesktopApp(controller: controller, initialSection: launch.section));
    controller.start().then((_) async {
      if (launch.tv && await controller.enableCast() != null && launch.play != null) {
        for (var i = 0; i < 300 && !controller.tvReady; i++) {
          await Future<void>.delayed(const Duration(milliseconds: 100));
        }
      }
      if (launch.play != null) controller.play(desktopGameById(launch.play!));
    });
    return;
  }
  runApp(MotionGamesApp(controller: AppController()));
}

class MotionGamesApp extends StatelessWidget {
  final AppController controller;
  const MotionGamesApp({super.key, required this.controller});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Motion Games',
        debugShowCheckedModeBanner: false,
        theme: buildTheme(),
        home: HomePage(c: controller),
      );
}
