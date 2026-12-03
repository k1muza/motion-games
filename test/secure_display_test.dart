import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:motion_games/display_server.dart';
import 'package:motion_games/display_tls.dart';

bool get hasOpenSsl {
  try { return Process.runSync('openssl', ['version'], runInShell:true).exitCode == 0; }
  catch (_) { return false; }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test('trusted HTTPS and WSS share the host, only the public CA is downloadable', () async {
    HttpOverrides.global = null;
    final temp = await Directory.systemTemp.createTemp('motion-tls-test-');
    final clients = <HttpClient>[];
    WebSocket? socket;
    StreamIterator<dynamic>? reader;
    DisplayServer? host;
    try {
      Future<void> openssl(List<String> args) async {
        final r = await Process.run('openssl',args,workingDirectory:temp.path,runInShell:true);
        if(r.exitCode != 0) throw StateError('OpenSSL fixture generation failed: ${r.stderr}');
      }
      // A self-contained config: with the system openssl.cnf, OpenSSL 1.1.1
      // appends -addext extensions to v3_ca's, producing an invalid root with
      // duplicate Basic Constraints. The name constraints mirror DisplayTls.kt
      // (adding IP subtrees makes BoringSSL reject the chain outright).
      await File('${temp.path}/ca.cnf').writeAsString('[req]\ndistinguished_name=dn\nx509_extensions=v3_ca\nprompt=no\n'
        '[dn]\nCN=Motion test CA\n[v3_ca]\nbasicConstraints=critical,CA:TRUE,pathlen:0\n'
        'keyUsage=critical,keyCertSign,cRLSign\nsubjectKeyIdentifier=hash\n'
        'nameConstraints=critical,permitted;DNS:invalid\n');
      await openssl(['req','-x509','-config','ca.cnf','-newkey','rsa:2048','-nodes','-sha256','-days','2',
        '-keyout','root.key','-out','root.pem']);
      await openssl(['req','-new','-config','ca.cnf','-newkey','rsa:2048','-nodes','-subj','/CN=Motion test leaf',
        '-keyout','leaf.key','-out','leaf.csr']);
      await File('${temp.path}/leaf.ext').writeAsString('basicConstraints=critical,CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:127.0.0.1\n');
      await openssl(['x509','-req','-in','leaf.csr','-CA','root.pem','-CAkey','root.key','-CAcreateserial',
        '-days','1','-sha256','-extfile','leaf.ext','-out','leaf.pem']);
      await openssl(['x509','-in','root.pem','-outform','DER','-out','root.crt']);
      final rootPem=await File('${temp.path}/root.pem').readAsBytes();
      final rootDer=await File('${temp.path}/root.crt').readAsBytes();
      final leaf=await File('${temp.path}/leaf.pem').readAsBytes();
      final key=await File('${temp.path}/leaf.key').readAsBytes();
      final tls=SecurityContext(withTrustedRoots:false)
        ..useCertificateChainBytes([...leaf,...rootPem])
        ..usePrivateKeyBytes(key);
      final server=DisplayServer(tlsIssuer:(_) async => DisplayTlsMaterial(context:tls,
          ca:Uint8List.fromList(rootDer),fingerprint:'TEST-FINGERPRINT',
          expiresAt:DateTime.now().add(const Duration(days:2)).millisecondsSinceEpoch));
      host=server;
      await server.start(port:0,securePort:0);
      // Off Android the secure listener starts in the background.
      await Future.doWhile(() async {
        if (server.secureUrl != null || !server.tlsStarting) return false;
        await Future<void>.delayed(const Duration(milliseconds: 10));
        return true;
      }).timeout(const Duration(seconds: 10));
      expect(server.tlsError,isNull);
      expect(server.secureUrl,isNotNull);
      final http='http://127.0.0.1:${Uri.parse(server.url!).port}';
      final https='https://127.0.0.1:${Uri.parse(server.secureUrl!).port}';
      final wss='wss://127.0.0.1:${Uri.parse(server.secureUrl!).port}/stream';
      final plain=HttpClient(); clients.add(plain);
      Future<HttpClientResponse> get(HttpClient client,String url) async => (await client.getUrl(Uri.parse(url))).close();
      final setup=await get(plain,'$http/setup');
      expect(setup.statusCode,200);
      expect(await setup.transform(utf8.decoder).join(),contains('TEST-FINGERPRINT'));
      final cert=await get(plain,'$http/motion-games-ca.crt');
      expect(cert.statusCode,200);
      expect(cert.headers.value('content-type'),contains('application/x-x509-ca-cert'));
      expect(await cert.fold<List<int>>([], (a,b)=>a..addAll(b)),rootDer);
      for(final path in ['/root.key','/leaf.key','/motion-games-ca.key']) {
        final response=await get(plain,'$http$path');
        expect(response.statusCode,404);
        await response.drain<void>();
      }
      final untrusted=HttpClient(context:SecurityContext(withTrustedRoots:false));clients.add(untrusted);
      await expectLater(get(untrusted,https),throwsA(anything));
      final trust=SecurityContext(withTrustedRoots:false)..setTrustedCertificatesBytes(rootPem);
      final trusted=HttpClient(context:trust);clients.add(trusted);
      final page=await get(trusted,https);
      expect(page.statusCode,200);
      expect(await page.transform(utf8.decoder).join(),contains('Motion Games'));
      await expectLater(WebSocket.connect(wss,headers:{'Origin':http},customClient:trusted),throwsA(anything));
      socket=await WebSocket.connect(wss,headers:{'Origin':https},customClient:trusted);
      reader=StreamIterator<dynamic>(socket);
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current as String)['type'],'game');
      expect(server.displaySecure,true);
      socket.add(jsonEncode({'type':'wakeLock','status':'active'}));
      await Future.doWhile(() async { await Future<void>.delayed(const Duration(milliseconds:10));return server.wakeLockStatus!='active'; }).timeout(const Duration(seconds:2));
      await expectLater(WebSocket.connect('$http/stream'.replaceFirst('http:','ws:'),headers:{'Origin':http}),throwsA(anything));
      server.selectGame('tennis');
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current as String)['game'],'tennis');
      expect(await reader.moveNext(),true);
      server.motion(tracked:true,calibrated:true,x:.5,swing:.7);
      expect(await reader.moveNext(),true);
      expect(jsonDecode(reader.current as String)['shot']['power'],.7);
    } finally {
      await reader?.cancel();
      await socket?.close();
      for(final c in clients)c.close(force:true);
      await host?.stop();
      await temp.delete(recursive:true);
    }
  },skip:hasOpenSsl?false:'Install OpenSSL for HTTPS fixture generation',timeout:const Timeout(Duration(seconds:45)));
}
