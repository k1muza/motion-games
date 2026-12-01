// Assemble the same display engine and assets as the offline browser display.
// Host the output at the root of a dedicated HTTPS origin. No upload is performed.
import 'dart:io';
const sdk = 'https://www.gstatic.com/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js';
void main(List<String> args) {
  final out = Directory(args.isEmpty ? 'build/cast_receiver' : args.single);
  if (out.existsSync() && out.listSync().isNotEmpty) {
    stderr.writeln('Output must be an empty directory: ${out.path}');
    exitCode = 1;
    return;
  }
  out.createSync(recursive: true);
  void copyTree(String from, String to) {
    final src = Directory(from);
    for (final file in src.listSync(recursive:true,followLinks:false).whereType<File>()) {
      final relative = file.path.substring(src.path.length+1);
      if (relative.split(Platform.pathSeparator).any((p)=>p.startsWith('.'))) continue;
      final dest = File('${out.path}/$to$relative');
      dest.parent.createSync(recursive:true);
      file.copySync(dest.path);
    }
  }
  copyTree('assets/display','');
  copyTree('assets/images','images/');
  File('cast_receiver/receiver.js').copySync('${out.path}/receiver.js');
  final page = File('${out.path}/index.html');
  final html = page.readAsStringSync();
  const marker = '<script type="module" src="/shell.js"></script>';
  if (!html.contains(marker)) throw StateError('Display shell entry point changed');
  page.writeAsStringSync(html.replaceFirst(marker,
    '<script src="$sdk"></script>\n<script src="/receiver.js"></script>\n$marker'));
  stdout.writeln('Cast receiver built at ${out.path}. Publish only to an authorised HTTPS host.');
}
