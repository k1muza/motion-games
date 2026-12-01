import 'dart:async';
import 'package:flutter/material.dart';
import '../cast/cast.dart';
import 'theme.dart';

class CastPanel extends StatefulWidget {
  const CastPanel({super.key, required this.controller});
  final CastController controller;
  @override
  State<CastPanel> createState() => _CastPanelState();
}
class _CastPanelState extends State<CastPanel> {
  CastController get c => widget.controller;
  bool _scanHeld = false;
  @override
  void initState() {
    super.initState();
    if (castAppId.isNotEmpty) WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _scanHeld = true;
      c.startScan();
    });
  }
  @override
  void dispose() {
    // Avoid notifying the enclosing bottom sheet while Flutter is unmounting it.
    final controller = c;
    if (_scanHeld) scheduleMicrotask(controller.stopScan);
    super.dispose();
  }
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable:c,
    builder:(context,_) => GlassCard(child:Column(
      crossAxisAlignment:CrossAxisAlignment.stretch,
      mainAxisSize:MainAxisSize.min,
      children:[
        Text(castAppId==dashCastAppId?'Cast with DashCast':'Google Cast',style:const TextStyle(fontSize:18,fontWeight:FontWeight.w800)),
        const SizedBox(height:8),
        if(castAppId.isEmpty)
          const Text('Google Cast is not configured in this build. Use the TV browser below.')
        else ...[
          Text(castAppId==dashCastAppId?'Choose your TV on the same Wi-Fi. DashCast opens the local game page; no custom receiver setup needed.':'Choose a Chromecast or TV with Google Cast on the same Wi-Fi.',style:const TextStyle(color:Palette.muted)),
          if(c.error!=null) Padding(padding:const EdgeInsets.symmetric(vertical:8),child:Text(c.error!,style:const TextStyle(color:Palette.warm))),
          if(c.status!=CastStatus.idle) ...[
            ListTile(contentPadding:EdgeInsets.zero,leading:const Icon(Icons.cast_connected),
              title:Text(c.device?.name??'TV'),subtitle:Text(switch(c.status){
                CastStatus.connecting=>'Opening TV display…',CastStatus.connected=>'Casting',CastStatus.reconnecting=>'Reconnecting…',CastStatus.idle=>'Disconnected'})),
            OutlinedButton.icon(onPressed:() async {await c.disconnect();},icon:const Icon(Icons.stop_circle_outlined),label:const Text('Stop casting')),
          ] else ...[
            if(c.devices.isEmpty) const Padding(padding:EdgeInsets.symmetric(vertical:12),child:Row(children:[
              SizedBox(width:20,height:20,child:CircularProgressIndicator(strokeWidth:2)),SizedBox(width:12),Expanded(child:Text('Looking for TVs…'))])),
            for(final d in c.devices) ListTile(contentPadding:EdgeInsets.zero,leading:const Icon(Icons.cast),title:Text(d.name),subtitle:d.model.isEmpty?null:Text(d.model),onTap:() async {await c.connect(d);}),
          ]
        ]
      ])));
}
