#ifndef RUNNER_CAST_DISCOVERY_H_
#define RUNNER_CAST_DISCOVERY_H_

#include <flutter/binary_messenger.h>
#include <flutter/encodable_value.h>
#include <flutter/method_channel.h>
#include <windows.h>

#include <map>
#include <memory>
#include <optional>
#include <string>

// Finds Google Cast receivers (_googlecast._tcp) with the DNS-SD browser built into Windows 10+
// (DnsServiceBrowse / DnsServiceResolve) and reports them to Dart on "motion_games/cast_discovery"
// as `devices` calls carrying the whole list, exactly like CastDiscovery.kt on Android, so
// lib/cast/cast_discovery.dart and the Dart Cast protocol are shared unchanged.
//
// DNS callbacks arrive on thread-pool threads; results are queued and handed to the platform
// thread with a window message (Flutter channels must be used on the platform thread).
class CastDiscovery {
 public:
  CastDiscovery(flutter::BinaryMessenger* messenger, HWND window);
  ~CastDiscovery();

  std::optional<LRESULT> HandleMessage(HWND hwnd, UINT message, WPARAM wparam, LPARAM lparam);

 private:
  void Start();
  void Stop();
  void Publish();

  HWND window_;
  std::unique_ptr<flutter::MethodChannel<flutter::EncodableValue>> channel_;
  bool browsing_ = false;
  // By DNS-SD instance name.
  std::map<std::wstring, flutter::EncodableMap> devices_;
};

#endif  // RUNNER_CAST_DISCOVERY_H_
