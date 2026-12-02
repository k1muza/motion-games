#include "cast_discovery.h"

#include <flutter/standard_method_codec.h>
#include <windns.h>

#include <memory>
#include <mutex>
#include <set>
#include <vector>

namespace {

constexpr UINT kDiscoveryMessage = WM_APP + 0x43;  // 'C'
constexpr wchar_t kServiceType[] = L"_googlecast._tcp.local";

std::string Utf8(const wchar_t* text) {
  if (!text || !*text) return {};
  const int length = WideCharToMultiByte(CP_UTF8, 0, text, -1, nullptr, 0, nullptr, nullptr);
  if (length <= 1) return {};
  std::string out(length - 1, '\0');
  WideCharToMultiByte(CP_UTF8, 0, text, -1, out.data(), length, nullptr, nullptr);
  return out;
}

struct Found {
  std::wstring instance;
  bool lost = false;
  flutter::EncodableMap device;
};

// One DnsServiceBrowse. Windows keeps referring to the request (its callback pointer) and to the
// cancel handle after DnsServiceBrowse returns, up to and during DnsServiceBrowseCancel, which
// invokes the callback one last time. Both must therefore outlive the call: they used to be locals
// of Start(), and cancelling a browse then called through a dangling callback pointer (crash at 0x0).
struct BrowseOp {
  DNS_SERVICE_BROWSE_REQUEST request{};
  DNS_SERVICE_CANCEL cancel{};
};

// Shared with DNS callbacks, which can still arrive after a browse is cancelled. Lives for the
// whole process so a late callback never touches freed memory; |window| is cleared on shutdown.
struct Shared {
  std::mutex mutex;
  HWND window = nullptr;
  bool active = false;
  unsigned generation = 0;
  BrowseOp* browse = nullptr;
  // Every browse started, kept for the life of the process: a cancelled browse may still be
  // referenced by Windows. A few hundred bytes per search.
  std::vector<std::unique_ptr<BrowseOp>> browses;
  std::set<std::wstring> resolving;
  std::vector<Found> found;
};
Shared& shared() {
  static Shared* instance = new Shared();
  return *instance;
}

// Owned by the pending DnsServiceResolve and freed by its callback. The request and cancel handle
// live here (not on the caller's stack) for the same reason as BrowseOp.
struct ResolveContext {
  std::wstring instance;
  unsigned generation;
  DNS_SERVICE_RESOLVE_REQUEST request{};
  DNS_SERVICE_CANCEL cancel{};
};

void Post(Found found, unsigned generation) {
  Shared& s = shared();
  HWND window;
  {
    std::lock_guard<std::mutex> lock(s.mutex);
    if (!s.active || generation != s.generation || !s.window) return;
    s.found.push_back(std::move(found));
    window = s.window;
  }
  PostMessage(window, kDiscoveryMessage, 0, 0);
}

VOID WINAPI OnResolved(DWORD status, PVOID context, PDNS_SERVICE_INSTANCE instance) {
  std::unique_ptr<ResolveContext> ctx(static_cast<ResolveContext*>(context));
  {
    std::lock_guard<std::mutex> lock(shared().mutex);
    shared().resolving.erase(ctx->instance);
  }
  if (status != ERROR_SUCCESS || !instance) {
    if (instance) DnsServiceFreeInstance(instance);
    return;
  }
  if (instance->ip4Address && instance->wPort) {
    const IP4_ADDRESS ip = *instance->ip4Address;  // Network byte order.
    char host[16];
    snprintf(host, sizeof(host), "%u.%u.%u.%u", ip & 0xff, (ip >> 8) & 0xff, (ip >> 16) & 0xff, (ip >> 24) & 0xff);
    std::map<std::string, std::string> txt;
    for (DWORD i = 0; i < instance->dwPropertyCount; i++) {
      if (instance->keys && instance->keys[i]) txt[Utf8(instance->keys[i])] = instance->values ? Utf8(instance->values[i]) : "";
    }
    // Instance names look like "Chromecast-0123abcd._googlecast._tcp.local".
    std::string service = Utf8(ctx->instance.c_str());
    if (const auto dot = service.find("._googlecast"); dot != std::string::npos) service.resize(dot);
    Found found;
    found.instance = ctx->instance;
    found.device = {
        {flutter::EncodableValue("id"), flutter::EncodableValue(txt.count("id") && !txt["id"].empty() ? txt["id"] : service)},
        {flutter::EncodableValue("name"), flutter::EncodableValue(txt.count("fn") && !txt["fn"].empty() ? txt["fn"] : service)},
        {flutter::EncodableValue("model"), flutter::EncodableValue(txt.count("md") ? txt["md"] : "")},
        {flutter::EncodableValue("host"), flutter::EncodableValue(std::string(host))},
        {flutter::EncodableValue("port"), flutter::EncodableValue(static_cast<int>(instance->wPort))},
    };
    if (txt.count("ca")) {
      try {
        found.device[flutter::EncodableValue("ca")] = flutter::EncodableValue(std::stoi(txt["ca"]));
      } catch (...) {
      }
    }
    Post(std::move(found), ctx->generation);
  }
  DnsServiceFreeInstance(instance);
}

void Resolve(const std::wstring& name, unsigned generation) {
  {
    std::lock_guard<std::mutex> lock(shared().mutex);
    if (!shared().active || generation != shared().generation || !shared().resolving.insert(name).second) return;
  }
  auto* ctx = new ResolveContext{name, generation};
  ctx->request.Version = DNS_QUERY_REQUEST_VERSION1;
  ctx->request.InterfaceIndex = 0;
  ctx->request.QueryName = const_cast<PWSTR>(ctx->instance.c_str());
  ctx->request.pResolveCompletionCallback = OnResolved;
  ctx->request.pQueryContext = ctx;
  if (DnsServiceResolve(&ctx->request, &ctx->cancel) != DNS_REQUEST_PENDING) {
    std::lock_guard<std::mutex> lock(shared().mutex);
    shared().resolving.erase(name);
    delete ctx;
  }
}

VOID WINAPI OnBrowse(DWORD status, PVOID context, PDNS_RECORD records) {
  const auto generation = static_cast<unsigned>(reinterpret_cast<uintptr_t>(context));
  if (status == ERROR_SUCCESS) {
    for (PDNS_RECORD r = records; r; r = r->pNext) {
      if (r->wType != DNS_TYPE_PTR || !r->Data.PTR.pNameHost) continue;
      const std::wstring name(r->Data.PTR.pNameHost);
      if (r->dwTtl == 0) {  // Goodbye packet: the receiver left the network.
        Found lost;
        lost.instance = name;
        lost.lost = true;
        Post(std::move(lost), generation);
      } else {
        Resolve(name, generation);
      }
    }
  }
  if (records) DnsRecordListFree(records, DnsFreeRecordList);
}

}  // namespace

CastDiscovery::CastDiscovery(flutter::BinaryMessenger* messenger, HWND window) : window_(window) {
  channel_ = std::make_unique<flutter::MethodChannel<flutter::EncodableValue>>(
      messenger, "motion_games/cast_discovery", &flutter::StandardMethodCodec::GetInstance());
  channel_->SetMethodCallHandler([this](const auto& call, auto result) {
    if (call.method_name() == "start") {
      Start();
      result->Success();
    } else if (call.method_name() == "stop") {
      Stop();
      result->Success();
    } else {
      result->NotImplemented();
    }
  });
  std::lock_guard<std::mutex> lock(shared().mutex);
  shared().window = window;
}

CastDiscovery::~CastDiscovery() {
  Stop();
  std::lock_guard<std::mutex> lock(shared().mutex);
  shared().window = nullptr;
}

void CastDiscovery::Start() {
  if (browsing_) return;
  devices_.clear();
  Publish();
  unsigned generation;
  {
    std::lock_guard<std::mutex> lock(shared().mutex);
    generation = ++shared().generation;
    shared().active = true;
    shared().found.clear();
    shared().resolving.clear();
  }
  BrowseOp* op;
  {
    std::lock_guard<std::mutex> lock(shared().mutex);
    shared().browses.push_back(std::make_unique<BrowseOp>());
    op = shared().browses.back().get();
  }
  op->request.Version = DNS_QUERY_REQUEST_VERSION1;
  op->request.InterfaceIndex = 0;
  op->request.QueryName = const_cast<PWSTR>(kServiceType);
  op->request.pBrowseCallback = OnBrowse;
  op->request.pQueryContext = reinterpret_cast<PVOID>(static_cast<uintptr_t>(generation));
  if (DnsServiceBrowse(&op->request, &op->cancel) == DNS_REQUEST_PENDING) {
    std::lock_guard<std::mutex> lock(shared().mutex);
    shared().browse = op;
    browsing_ = true;
  } else {
    std::lock_guard<std::mutex> lock(shared().mutex);
    shared().active = false;
  }
}

void CastDiscovery::Stop() {
  if (!browsing_) return;
  browsing_ = false;
  BrowseOp* op;
  {
    std::lock_guard<std::mutex> lock(shared().mutex);
    shared().active = false;
    shared().found.clear();
    op = shared().browse;
    shared().browse = nullptr;
  }
  // The same cancel handle Windows filled in, not a copy. The mutex is not held: Windows calls
  // OnBrowse (which takes it) from inside this call.
  if (op) DnsServiceBrowseCancel(&op->cancel);
  devices_.clear();
}

void CastDiscovery::Publish() {
  flutter::EncodableList list;
  for (const auto& [name, device] : devices_) list.emplace_back(device);
  channel_->InvokeMethod("devices", std::make_unique<flutter::EncodableValue>(std::move(list)));
}

std::optional<LRESULT> CastDiscovery::HandleMessage(HWND, UINT message, WPARAM, LPARAM) {
  if (message != kDiscoveryMessage) return std::nullopt;
  std::vector<Found> found;
  {
    std::lock_guard<std::mutex> lock(shared().mutex);
    found.swap(shared().found);
  }
  if (!browsing_ || found.empty()) return 0;
  bool changed = false;
  for (auto& f : found) {
    if (f.lost) {
      changed |= devices_.erase(f.instance) > 0;
    } else {
      auto it = devices_.find(f.instance);
      if (it == devices_.end() || it->second != f.device) {
        devices_[f.instance] = std::move(f.device);
        changed = true;
      }
    }
  }
  if (changed) Publish();
  return 0;
}
