import 'package:flutter/material.dart';
import 'app_controller.dart';
import 'ui/home_page.dart';
import 'ui/theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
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
