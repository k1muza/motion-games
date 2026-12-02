#include "desktop_host.h"

#include <ShlObj.h>
#include <ShellScalingApi.h>
#include <flutter/standard_method_codec.h>
#include <shellapi.h>

#include <map>
#include <vector>

using flutter::EncodableList;
using flutter::EncodableMap;
using flutter::EncodableValue;

namespace {

constexpr wchar_t kGameWindowClass[] = L"MotionGamesGameWindow";

std::wstring Widen(const std::string& s) {
  if (s.empty()) return {};
  int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
  std::wstring out(n, L'\0');
  MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), n);
  return out;
}

std::string Narrow(const std::wstring& s) {
  if (s.empty()) return {};
  int n = WideCharToMultiByte(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0, nullptr, nullptr);
  std::string out(n, '\0');
  WideCharToMultiByte(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), n, nullptr, nullptr);
  return out;
}

const EncodableValue* Arg(const EncodableValue* args, const char* key) {
  if (!args) return nullptr;
  const auto* map = std::get_if<EncodableMap>(args);
  if (!map) return nullptr;
  auto it = map->find(EncodableValue(key));
  return it == map->end() ? nullptr : &it->second;
}

std::string StringArg(const EncodableValue* args, const char* key, const std::string& fallback = "") {
  const auto* v = Arg(args, key);
  if (v) {
    if (const auto* s = std::get_if<std::string>(v)) return *s;
  }
  return fallback;
}

bool BoolArg(const EncodableValue* args, const char* key, bool fallback = false) {
  const auto* v = Arg(args, key);
  if (v) {
    if (const auto* b = std::get_if<bool>(v)) return *b;
  }
  return fallback;
}

double NumberArg(const EncodableValue* args, const char* key, double fallback = 0) {
  const auto* v = Arg(args, key);
  if (!v) return fallback;
  if (const auto* d = std::get_if<double>(v)) return *d;
  if (const auto* i = std::get_if<int32_t>(v)) return *i;
  if (const auto* l = std::get_if<int64_t>(v)) return static_cast<double>(*l);
  return fallback;
}

std::wstring ExecutableDirectory() {
  wchar_t path[MAX_PATH];
  DWORD n = GetModuleFileNameW(nullptr, path, MAX_PATH);
  std::wstring full(path, n);
  return full.substr(0, full.find_last_of(L"\\/"));
}

std::wstring UserDataFolder() {
  PWSTR local = nullptr;
  std::wstring folder;
  if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &local))) {
    folder = std::wstring(local) + L"\\MotionGames\\WebView2";
  } else {
    folder = ExecutableDirectory() + L"\\WebView2";
  }
  CoTaskMemFree(local);
  return folder;
}

struct DisplayName {
  std::wstring name;
  std::string connection;
};

// GDI device name (\\.\DISPLAY2) -> monitor's own name ("LG TV SSCR2") and connection type.
std::map<std::wstring, DisplayName> FriendlyNames() {
  std::map<std::wstring, DisplayName> names;
  UINT32 path_count = 0, mode_count = 0;
  if (GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &path_count, &mode_count) != ERROR_SUCCESS) return names;
  std::vector<DISPLAYCONFIG_PATH_INFO> paths(path_count);
  std::vector<DISPLAYCONFIG_MODE_INFO> modes(mode_count);
  if (QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &path_count, paths.data(), &mode_count, modes.data(), nullptr) !=
      ERROR_SUCCESS)
    return names;
  for (UINT32 i = 0; i < path_count; i++) {
    DISPLAYCONFIG_SOURCE_DEVICE_NAME source{};
    source.header.type = DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
    source.header.size = sizeof(source);
    source.header.adapterId = paths[i].sourceInfo.adapterId;
    source.header.id = paths[i].sourceInfo.id;
    DISPLAYCONFIG_TARGET_DEVICE_NAME target{};
    target.header.type = DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
    target.header.size = sizeof(target);
    target.header.adapterId = paths[i].targetInfo.adapterId;
    target.header.id = paths[i].targetInfo.id;
    if (DisplayConfigGetDeviceInfo(&source.header) != ERROR_SUCCESS ||
        DisplayConfigGetDeviceInfo(&target.header) != ERROR_SUCCESS)
      continue;
    std::string connection;
    switch (paths[i].targetInfo.outputTechnology) {
      case DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL:
      case DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED:
      case DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EMBEDDED:
        connection = "internal";
        break;
      case DISPLAYCONFIG_OUTPUT_TECHNOLOGY_HDMI:
        connection = "hdmi";
        break;
      case DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EXTERNAL:
        connection = "displayport";
        break;
      case DISPLAYCONFIG_OUTPUT_TECHNOLOGY_MIRACAST:
        connection = "wireless";
        break;
      default:
        connection = "other";
    }
    names[source.viewGdiDeviceName] = {target.monitorFriendlyDeviceName, connection};
  }
  return names;
}

struct MonitorEntry {
  HMONITOR handle;
  MONITORINFOEXW info;
};

std::vector<MonitorEntry> Monitors() {
  std::vector<MonitorEntry> monitors;
  EnumDisplayMonitors(
      nullptr, nullptr,
      [](HMONITOR monitor, HDC, LPRECT, LPARAM data) -> BOOL {
        MonitorEntry entry{monitor, {}};
        entry.info.cbSize = sizeof(MONITORINFOEXW);
        if (GetMonitorInfoW(monitor, &entry.info)) reinterpret_cast<std::vector<MonitorEntry>*>(data)->push_back(entry);
        return TRUE;
      },
      reinterpret_cast<LPARAM>(&monitors));
  return monitors;
}

}  // namespace

DesktopHost::DesktopHost(flutter::BinaryMessenger* messenger, HWND window) : window_(window) {
  channel_ = std::make_unique<flutter::MethodChannel<EncodableValue>>(messenger, "motion/desktop",
                                                                     &flutter::StandardMethodCodec::GetInstance());
  channel_->SetMethodCallHandler([this](const auto& call, auto result) { OnMethodCall(call, std::move(result)); });
}

DesktopHost::~DesktopHost() {
  channel_->SetMethodCallHandler(nullptr);
  CloseGameWindow(false);
  view_.reset();
}

void DesktopHost::Emit(const std::string& method, EncodableValue arguments) {
  channel_->InvokeMethod(method, std::make_unique<EncodableValue>(std::move(arguments)));
}

void DesktopHost::OnMethodCall(const flutter::MethodCall<EncodableValue>& call, Result result) {
  const std::string& method = call.method_name();
  const EncodableValue* args = call.arguments();
  if (method == "view.create") {
    CreateView(Widen(StringArg(args, "path", "desktop/play.html")), BoolArg(args, "developer"), std::move(result));
    return;
  }
  if (method == "view.navigate") {
    if (view_) view_->Navigate(Widen(StringArg(args, "path")));
    result->Success();
    return;
  }
  if (method == "view.bounds") {
    fill_ = BoolArg(args, "fill");
    visible_ = BoolArg(args, "visible", true);
    bounds_ = RECT{static_cast<LONG>(NumberArg(args, "x")), static_cast<LONG>(NumberArg(args, "y")),
                   static_cast<LONG>(NumberArg(args, "x") + NumberArg(args, "width")),
                   static_cast<LONG>(NumberArg(args, "y") + NumberArg(args, "height"))};
    ApplyViewBounds();
    result->Success();
    return;
  }
  if (method == "view.post") {
    if (view_) view_->PostJson(StringArg(args, "json"));
    result->Success();
    return;
  }
  if (method == "view.focus") {
    if (view_ && view_->visible()) view_->Focus();
    result->Success();
    return;
  }
  if (method == "window.focusFlutter") {
    HWND child = GetWindow(window_, GW_CHILD);
    // The Flutter view is the window's first child that is not the game view.
    while (child && view_ && child == view_->container()) child = GetWindow(child, GW_HWNDNEXT);
    if (child) SetFocus(child);
    result->Success();
    return;
  }
  if (method == "window.fullscreen") {
    SetFullscreen(BoolArg(args, "enabled"));
    result->Success(EncodableValue(fullscreen_));
    return;
  }
  if (method == "window.isFullscreen") {
    result->Success(EncodableValue(fullscreen_));
    return;
  }
  if (method == "displays.list") {
    result->Success(ListDisplays());
    return;
  }
  if (method == "gameWindow.open") {
    result->Success(EncodableValue(OpenGameWindow(Widen(StringArg(args, "device")))));
    return;
  }
  if (method == "gameWindow.close") {
    CloseGameWindow(false);
    result->Success();
    return;
  }
  if (method == "openExternal") {
    const std::string url = StringArg(args, "url");
    // Only well-known https help pages (e.g. the WebView2 Runtime download).
    if (url.rfind("https://", 0) == 0) ShellExecuteW(nullptr, L"open", Widen(url).c_str(), nullptr, nullptr, SW_SHOWNORMAL);
    result->Success();
    return;
  }
  result->NotImplemented();
}

void DesktopHost::CreateView(const std::wstring& path, bool developer, Result result) {
  if (view_ && view_->ready()) {
    view_->Navigate(path);
    result->Success(EncodableValue(EncodableMap{{EncodableValue("ok"), EncodableValue(true)}}));
    return;
  }
  view_ = std::make_unique<GameView>(window_);
  view_->set_message_handler([this](const std::string& json) {
    Emit("view.message", EncodableValue(json));
  });
  view_->set_crash_handler([this](const std::string& kind) { Emit("view.crashed", EncodableValue(kind)); });
  const std::wstring assets = ExecutableDirectory() + L"\\data\\flutter_assets\\assets\\display";
  std::shared_ptr<flutter::MethodResult<EncodableValue>> pending(result.release());
  view_->Create(assets, UserDataFolder(), path, developer, [this, pending](const std::string& code, const std::string& error) {
    if (code.empty()) {
      ApplyViewBounds();
      pending->Success(EncodableValue(EncodableMap{{EncodableValue("ok"), EncodableValue(true)}}));
    } else {
      pending->Success(EncodableValue(EncodableMap{{EncodableValue("ok"), EncodableValue(false)},
                                                   {EncodableValue("code"), EncodableValue(code)},
                                                   {EncodableValue("message"), EncodableValue(error)}}));
    }
  });
}

void DesktopHost::ApplyViewBounds() {
  if (!view_) return;
  if (game_window_) {
    // While playing on another display the view fills the game window; the main window shows controls.
    RECT client;
    GetClientRect(game_window_, &client);
    view_->SetBounds(client);
    view_->SetVisible(true);
    return;
  }
  RECT rect = bounds_;
  if (fill_) GetClientRect(window_, &rect);
  const bool empty = rect.right <= rect.left || rect.bottom <= rect.top;
  if (!empty) view_->SetBounds(rect);
  view_->SetVisible(visible_ && !empty);
}

void DesktopHost::SetFullscreen(bool enabled) {
  if (enabled == fullscreen_) return;
  if (enabled) {
    placement_.length = sizeof(WINDOWPLACEMENT);
    GetWindowPlacement(window_, &placement_);
    style_ = GetWindowLongPtr(window_, GWL_STYLE);
    MONITORINFO info{sizeof(MONITORINFO)};
    GetMonitorInfo(MonitorFromWindow(window_, MONITOR_DEFAULTTONEAREST), &info);
    SetWindowLongPtr(window_, GWL_STYLE, (style_ & ~WS_OVERLAPPEDWINDOW) | WS_POPUP);
    SetWindowPos(window_, HWND_TOP, info.rcMonitor.left, info.rcMonitor.top, info.rcMonitor.right - info.rcMonitor.left,
                 info.rcMonitor.bottom - info.rcMonitor.top, SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
  } else {
    SetWindowLongPtr(window_, GWL_STYLE, style_);
    SetWindowPlacement(window_, &placement_);
    SetWindowPos(window_, nullptr, 0, 0, 0, 0,
                 SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
  }
  fullscreen_ = enabled;
  Emit("window.fullscreen", EncodableValue(enabled));
}

EncodableValue DesktopHost::ListDisplays() {
  const auto names = FriendlyNames();
  HMONITOR current = MonitorFromWindow(window_, MONITOR_DEFAULTTONEAREST);
  EncodableList list;
  int index = 0;
  for (const auto& m : Monitors()) {
    index++;
    UINT dpi_x = 96, dpi_y = 96;
    GetDpiForMonitor(m.handle, MDT_EFFECTIVE_DPI, &dpi_x, &dpi_y);
    const auto found = names.find(m.info.szDevice);
    std::wstring name = found != names.end() && !found->second.name.empty() ? found->second.name : L"";
    const RECT& r = m.info.rcMonitor;
    list.push_back(EncodableValue(EncodableMap{
        {EncodableValue("device"), EncodableValue(Narrow(m.info.szDevice))},
        {EncodableValue("name"), EncodableValue(Narrow(name))},
        {EncodableValue("index"), EncodableValue(index)},
        {EncodableValue("connection"), EncodableValue(found != names.end() ? found->second.connection : "other")},
        {EncodableValue("primary"), EncodableValue((m.info.dwFlags & MONITORINFOF_PRIMARY) != 0)},
        {EncodableValue("current"), EncodableValue(m.handle == current)},
        {EncodableValue("x"), EncodableValue(static_cast<int>(r.left))},
        {EncodableValue("y"), EncodableValue(static_cast<int>(r.top))},
        {EncodableValue("width"), EncodableValue(static_cast<int>(r.right - r.left))},
        {EncodableValue("height"), EncodableValue(static_cast<int>(r.bottom - r.top))},
        {EncodableValue("scale"), EncodableValue(dpi_x / 96.0)},
    }));
  }
  return EncodableValue(list);
}

bool DesktopHost::OpenGameWindow(const std::wstring& device) {
  if (!view_ || !view_->ready()) return false;
  const MonitorEntry* target = nullptr;
  auto monitors = Monitors();
  for (const auto& m : monitors) {
    if (device == m.info.szDevice) target = &m;
  }
  if (!target) return false;
  WNDCLASSW wc{};
  if (!GetClassInfoW(GetModuleHandle(nullptr), kGameWindowClass, &wc)) {
    wc.lpfnWndProc = GameWindowProc;
    wc.hInstance = GetModuleHandle(nullptr);
    wc.lpszClassName = kGameWindowClass;
    wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
    wc.hbrBackground = CreateSolidBrush(RGB(6, 26, 51));
    wc.hIcon = LoadIcon(GetModuleHandle(nullptr), MAKEINTRESOURCE(101));
    RegisterClassW(&wc);
  }
  const RECT& r = target->info.rcMonitor;
  if (!game_window_) {
    game_window_ = CreateWindowExW(WS_EX_APPWINDOW, kGameWindowClass, L"Motion Games — Game", WS_POPUP | WS_CLIPCHILDREN,
                                   r.left, r.top, r.right - r.left, r.bottom - r.top, nullptr, nullptr,
                                   GetModuleHandle(nullptr), nullptr);
    if (!game_window_) return false;
    SetWindowLongPtr(game_window_, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(this));
  } else {
    SetWindowPos(game_window_, HWND_TOP, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOACTIVATE);
  }
  game_device_ = device;
  ShowWindow(game_window_, SW_SHOW);
  RECT client;
  GetClientRect(game_window_, &client);
  view_->Reparent(game_window_, client);
  view_->SetVisible(true);
  SetForegroundWindow(game_window_);
  view_->Focus();
  return true;
}

void DesktopHost::CloseGameWindow(bool notify) {
  if (!game_window_) return;
  HWND closing = game_window_;
  game_window_ = nullptr;
  game_device_.clear();
  if (view_) {
    RECT none{0, 0, 0, 0};
    view_->Reparent(window_, none);
    ApplyViewBounds();
  }
  DestroyWindow(closing);
  if (notify) Emit("gameWindow.closed");
}

LRESULT CALLBACK DesktopHost::GameWindowProc(HWND hwnd, UINT message, WPARAM wparam, LPARAM lparam) {
  auto* self = reinterpret_cast<DesktopHost*>(GetWindowLongPtr(hwnd, GWLP_USERDATA));
  if (self) {
    switch (message) {
      case WM_SIZE:
        if (self->view_ && self->game_window_ == hwnd) {
          RECT client;
          GetClientRect(hwnd, &client);
          self->view_->SetBounds(client);
        }
        return 0;
      case WM_MOVE:
        if (self->view_) self->view_->NotifyParentMoved();
        return 0;
      case WM_ACTIVATE:
        if (LOWORD(wparam) != WA_INACTIVE && self->view_) self->view_->Focus();
        return 0;
      case WM_CLOSE:
        // Alt+F4 on the TV returns the game to the main window instead of quitting.
        self->CloseGameWindow(true);
        return 0;
    }
  }
  return DefWindowProc(hwnd, message, wparam, lparam);
}

std::optional<LRESULT> DesktopHost::HandleMessage(HWND hwnd, UINT message, WPARAM wparam, LPARAM lparam) {
  switch (message) {
    case WM_SIZE:
      if (wparam == SIZE_MINIMIZED) {
        Emit("window.minimized", EncodableValue(true));
      } else {
        if (wparam == SIZE_RESTORED || wparam == SIZE_MAXIMIZED) Emit("window.minimized", EncodableValue(false));
        if (fill_ && !game_window_) ApplyViewBounds();
      }
      break;
    case WM_MOVE:
      if (view_) view_->NotifyParentMoved();
      break;
    case WM_GETMINMAXINFO: {
      // Keep the library layout above its smallest designed size (960x600 at 100% scaling).
      const UINT dpi = GetDpiForWindow(hwnd);
      auto* info = reinterpret_cast<MINMAXINFO*>(lparam);
      info->ptMinTrackSize.x = MulDiv(960, dpi, 96);
      info->ptMinTrackSize.y = MulDiv(600, dpi, 96);
      return 0;
    }
    case WM_DISPLAYCHANGE: {
      if (game_window_) {
        bool present = false;
        for (const auto& m : Monitors()) present = present || game_device_ == m.info.szDevice;
        if (!present) CloseGameWindow(true);
      }
      Emit("displays.changed");
      break;
    }
    case WM_POWERBROADCAST:
      if (wparam == PBT_APMSUSPEND) Emit("power", EncodableValue("suspend"));
      if (wparam == PBT_APMRESUMEAUTOMATIC) Emit("power", EncodableValue("resume"));
      break;
  }
  return std::nullopt;
}
