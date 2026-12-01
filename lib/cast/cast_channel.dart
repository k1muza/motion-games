// Cast v2 transport: length-prefixed protobuf `CastMessage` frames over TLS
// to port 8009, JSON payloads on named namespaces. Only the parts a sender
// needs: connection, heartbeat, receiver control and one custom namespace.
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';

const nsConnection = 'urn:x-cast:com.google.cast.tp.connection';
const nsHeartbeat = 'urn:x-cast:com.google.cast.tp.heartbeat';
const nsReceiver = 'urn:x-cast:com.google.cast.receiver';
const platformReceiverId = 'receiver-0';

/// One `CastMessage` (cast_channel.proto). Only UTF-8 payloads are produced;
/// binary payloads (device auth) are decoded but otherwise ignored.
@immutable
class CastMessage {
  const CastMessage({
    required this.source,
    required this.destination,
    required this.namespace,
    this.payload = '',
    this.binary = false,
  });

  final String source;
  final String destination;
  final String namespace;
  final String payload;
  final bool binary;

  /// The JSON payload, or null when it is not a JSON object.
  Map<String, dynamic>? get json {
    if (binary) return null;
    try {
      final v = jsonDecode(payload);
      return v is Map<String, dynamic> ? v : null;
    } on FormatException {
      return null;
    }
  }

  /// Encodes the message with its 4-byte big-endian length prefix.
  Uint8List frame() {
    final b = BytesBuilder(copy: false);
    void varint(int v) {
      while (v >= 0x80) {
        b.addByte((v & 0x7F) | 0x80);
        v >>= 7;
      }
      b.addByte(v);
    }

    void str(int field, String s) {
      final bytes = utf8.encode(s);
      varint(field << 3 | 2);
      varint(bytes.length);
      b.add(bytes);
    }

    varint(1 << 3); // protocol_version = CASTV2_1_0 (0)
    varint(0);
    str(2, source);
    str(3, destination);
    str(4, namespace);
    varint(5 << 3); // payload_type = STRING (0)
    varint(0);
    str(6, payload);
    final body = b.takeBytes();
    final out = Uint8List(4 + body.length);
    ByteData.sublistView(out).setUint32(0, body.length);
    out.setRange(4, out.length, body);
    return out;
  }

  /// Decodes one message body (without the length prefix).
  static CastMessage decode(Uint8List body) {
    var i = 0;
    int varint() {
      var result = 0, shift = 0;
      while (true) {
        if (i >= body.length) throw const FormatException('truncated varint');
        final byte = body[i++];
        result |= (byte & 0x7F) << shift;
        if (byte < 0x80) return result;
        shift += 7;
        if (shift > 35) throw const FormatException('varint too long');
      }
    }

    var source = '', destination = '', namespace = '', payload = '';
    var binary = false;
    while (i < body.length) {
      final key = varint();
      final field = key >> 3, wire = key & 7;
      switch (wire) {
        case 0:
          final v = varint();
          if (field == 5) binary = v == 1;
        case 1:
          i += 8;
        case 5:
          i += 4;
        case 2:
          final len = varint();
          if (len < 0 || i + len > body.length) {
            throw const FormatException('truncated field');
          }
          final bytes = Uint8List.sublistView(body, i, i + len);
          i += len;
          switch (field) {
            case 2:
              source = utf8.decode(bytes, allowMalformed: true);
            case 3:
              destination = utf8.decode(bytes, allowMalformed: true);
            case 4:
              namespace = utf8.decode(bytes, allowMalformed: true);
            case 6:
              payload = utf8.decode(bytes, allowMalformed: true);
          }
        default:
          throw FormatException('unsupported wire type $wire');
      }
      if (i > body.length) throw const FormatException('truncated message');
    }
    return CastMessage(
      source: source,
      destination: destination,
      namespace: namespace,
      payload: payload,
      binary: binary,
    );
  }
}

/// Splits a byte stream into [CastMessage]s, across arbitrary chunking.
class CastFrameDecoder {
  /// Cast caps messages at 64 KiB; anything larger is a broken stream.
  static const maxFrame = 64 * 1024;

  final _buffer = BytesBuilder(copy: true);

  List<CastMessage> add(List<int> chunk) {
    _buffer.add(chunk);
    final out = <CastMessage>[];
    var bytes = _buffer.takeBytes();
    var offset = 0;
    while (bytes.length - offset >= 4) {
      final len = ByteData.sublistView(bytes, offset).getUint32(0);
      if (len > maxFrame) throw FormatException('frame too large ($len)');
      if (bytes.length - offset - 4 < len) break;
      out.add(
        CastMessage.decode(
          Uint8List.sublistView(bytes, offset + 4, offset + 4 + len),
        ),
      );
      offset += 4 + len;
    }
    if (offset < bytes.length) {
      _buffer.add(Uint8List.sublistView(bytes, offset));
    }
    return out;
  }
}

class CastRequestException implements Exception {
  CastRequestException(this.type, [this.reason]);
  final String type;
  final String? reason;
  @override
  String toString() =>
      'CastRequestException($type${reason == null ? '' : ', $reason'})';
}

/// Opens the socket to a device. Real devices use TLS with a self-signed
/// certificate; tests pass a plain socket.
typedef CastConnector = Future<Socket> Function(String host, int port);

Future<Socket> secureCastConnector(String host, int port) =>
    SecureSocket.connect(
      host,
      port,
      timeout: const Duration(seconds: 8),
      // Cast devices present a self-signed certificate. Trusted LAN only. The device certificate is not authenticated here;
      // never send credentials, camera frames or raw landmarks.
      onBadCertificate: (_) => true,
    );

/// One connection to a Cast device. Answers heartbeats, detects silent
/// links, and matches receiver requests to responses by `requestId`.
class CastChannel {
  CastChannel._(
    this._socket, {
    required this.senderId,
    required Duration pingEvery,
    required Duration deadAfter,
  }) : _deadAfter = deadAfter {
    _lastHeard = DateTime.now();
    _sub = _socket.listen(
      _onData,
      onError: (Object e) => _close('connection error: $e'),
      onDone: () => _close('connection closed by the device'),
      cancelOnError: true,
    );
    _ping = Timer.periodic(pingEvery, (_) => _heartbeat());
  }

  static Future<CastChannel> open(
    String host,
    int port, {
    CastConnector connector = secureCastConnector,
    String? senderId,
    Duration pingEvery = const Duration(seconds: 5),
    Duration deadAfter = const Duration(seconds: 16),
    Duration timeout = const Duration(seconds: 8),
  }) async {
    final socket = await connector(host, port).timeout(timeout);
    try { socket.setOption(SocketOption.tcpNoDelay, true); } catch (_) { /* Best effort. */ }
    final channel = CastChannel._(
      socket,
      senderId:
          senderId ??
          'sender-mg${DateTime.now().microsecondsSinceEpoch % 1000000}',
      pingEvery: pingEvery,
      deadAfter: deadAfter,
    );
    channel.send(platformReceiverId, nsConnection, {'type': 'CONNECT'});
    return channel;
  }

  final Socket _socket;
  InternetAddress get localAddress => _socket.address;
  final String senderId;
  final Duration _deadAfter;
  final _decoder = CastFrameDecoder();
  final _messages = StreamController<CastMessage>.broadcast(sync: true);
  final _pending = <int, Completer<Map<String, dynamic>>>{};
  final _closed = Completer<String>();
  late final StreamSubscription<Uint8List> _sub;
  late final Timer _ping;
  late DateTime _lastHeard;
  var _nextRequest = 1;

  /// Every message addressed to this sender (or broadcast).
  Stream<CastMessage> get messages => _messages.stream;

  /// Completes with the reason once the link is gone.
  Future<String> get closed => _closed.future;
  bool get isClosed => _closed.isCompleted;

  void send(String destination, String namespace, Map<String, Object?> json) =>
      sendRaw(destination, namespace, jsonEncode(json));

  void sendRaw(String destination, String namespace, String payload) {
    if (isClosed) return;
    try {
      _socket.add(
        CastMessage(
          source: senderId,
          destination: destination,
          namespace: namespace,
          payload: payload,
        ).frame(),
      );
    } catch (e) {
      _close('send failed: $e');
    }
  }

  /// Sends a request with a fresh `requestId` and waits for the reply with
  /// the same ID. Error replies (`LAUNCH_ERROR`, `INVALID_REQUEST`, ...)
  /// throw [CastRequestException].
  Future<Map<String, dynamic>> request(
    String destination,
    String namespace,
    Map<String, Object?> json, {
    Duration timeout = const Duration(seconds: 10),
  }) {
    if (isClosed) return Future.error(CastRequestException('CLOSED'));
    final id = _nextRequest++;
    final done = Completer<Map<String, dynamic>>();
    _pending[id] = done;
    send(destination, namespace, {...json, 'requestId': id});
    return done.future.timeout(
      timeout,
      onTimeout: () {
        _pending.remove(id);
        throw CastRequestException('TIMEOUT');
      },
    );
  }

  void _onData(Uint8List chunk) {
    _lastHeard = DateTime.now();
    final List<CastMessage> batch;
    try {
      batch = _decoder.add(chunk);
    } on FormatException catch (e) {
      _close('bad data from the device: ${e.message}');
      return;
    }
    for (final m in batch) {
      if (isClosed) return;
      if (m.destination != senderId && m.destination != '*') continue;
      final json = m.json;
      if (m.namespace == nsHeartbeat) {
        if (json?['type'] == 'PING') {
          send(m.source, nsHeartbeat, {'type': 'PONG'});
        }
        continue;
      }
      if (m.namespace == nsConnection &&
          json?['type'] == 'CLOSE' &&
          m.source == platformReceiverId) {
        _close('the device closed the connection');
        return;
      }
      final id = json?['requestId'];
      if (id is int && id > 0) {
        final waiter = _pending.remove(id);
        if (waiter != null) {
          final type = json!['type'];
          if (type is String &&
              (type.endsWith('_ERROR') || type == 'INVALID_REQUEST')) {
            waiter.completeError(
              CastRequestException(type, json['reason'] as String?),
            );
          } else {
            waiter.complete(json);
          }
        }
      }
      _messages.add(m);
    }
  }

  void _heartbeat() {
    if (isClosed) return;
    if (DateTime.now().difference(_lastHeard) > _deadAfter) {
      _close('the device stopped responding');
      return;
    }
    send(platformReceiverId, nsHeartbeat, {'type': 'PING'});
  }

  /// Politely closes virtual connections, then the socket.
  Future<void> close({List<String> connections = const []}) async {
    if (isClosed) return;
    for (final c in [...connections, platformReceiverId]) {
      send(c, nsConnection, {'type': 'CLOSE'});
    }
    try {
      await _socket.flush().timeout(const Duration(seconds: 1));
    } catch (_) {}
    _close('closed by the app');
  }

  void _close(String reason) {
    if (isClosed) return;
    _closed.complete(reason);
    _ping.cancel();
    for (final w in _pending.values) {
      w.completeError(CastRequestException('CLOSED', reason));
    }
    _pending.clear();
    unawaited(_sub.cancel());
    _socket.destroy();
    unawaited(_messages.close());
  }
}
