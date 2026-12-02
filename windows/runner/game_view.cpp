#include "game_view.h"

#include <WebView2EnvironmentOptions.h>

#include <cstdlib>
#include <string>

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;

namespace {

constexpr wchar_t kContainerClass[] = L"MotionGamesViewHost";

std::string Narrow(const std::wstring& wide) {
  if (wide.empty()) return {};
  int size = WideCharToMultiByte(CP_UTF8, 0, wide.data(), static_cast<int>(wide.size()), nullptr, 0, nullptr, nullptr);
  std::string out(size, '\0');
  WideCharToMultiByte(CP_UTF8, 0, wide.data(), static_cast<int>(wide.size()), out.data(), size, nullptr, nullptr);
  return out;
}

std::wstring Widen(const std::string& narrow) {
  if (narrow.empty()) return {};
  int size = MultiByteToWideChar(CP_UTF8, 0, narrow.data(), static_cast<int>(narrow.size()), nullptr, 0);
  std::wstring out(size, L'\0');
  MultiByteToWideChar(CP_UTF8, 0, narrow.data(), static_cast<int>(narrow.size()), out.data(), size);
  return out;
}

std::string HResultText(HRESULT hr) {
  char buffer[32];
  snprintf(buffer, sizeof(buffer), "0x%08lX", static_cast<unsigned long>(hr));
  return buffer;
}

std::wstring Origin() { return std::wstring(L"https://") + GameView::kHost + L"/"; }

}  // namespace

GameView::GameView(HWND parent) : parent_(parent) {
  WNDCLASSW wc{};
  if (!GetClassInfoW(GetModuleHandle(nullptr), kContainerClass, &wc)) {
    wc.lpfnWndProc = ContainerProc;
    wc.hInstance = GetModuleHandle(nullptr);
    wc.lpszClassName = kContainerClass;
    wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
    wc.hbrBackground = CreateSolidBrush(RGB(6, 26, 51));
    RegisterClassW(&wc);
  }
  container_ = CreateWindowExW(0, kContainerClass, L"", WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS, 0, 0, 1, 1,
                               parent_, nullptr, GetModuleHandle(nullptr), nullptr);
  SetWindowLongPtr(container_, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(this));
}

GameView::~GameView() {
  if (controller_) controller_->Close();
  controller_ = nullptr;
  webview_ = nullptr;
  environment_ = nullptr;
  if (container_) DestroyWindow(container_);
}

LRESULT CALLBACK GameView::ContainerProc(HWND hwnd, UINT message, WPARAM wparam, LPARAM lparam) {
  auto* self = reinterpret_cast<GameView*>(GetWindowLongPtr(hwnd, GWLP_USERDATA));
  if (self && message == WM_SIZE) self->ResizeToContainer();
  return DefWindowProc(hwnd, message, wparam, lparam);
}

void GameView::ResizeToContainer() {
  if (!controller_) return;
  RECT client;
  GetClientRect(container_, &client);
  controller_->put_Bounds(client);
}

void GameView::Create(const std::wstring& asset_root, const std::wstring& user_data_folder,
                      const std::wstring& path_and_query, bool developer, ReadyHandler on_ready) {
  asset_root_ = asset_root;
  on_ready_ = std::move(on_ready);
  auto options = Microsoft::WRL::Make<CoreWebView2EnvironmentOptions>();
  // Games start music and effects without a click; camera frames never leave the machine.
  std::wstring args = L"--autoplay-policy=no-user-gesture-required";
  // Test hook (fake camera, GPU flags): MOTION_GAMES_BROWSER_ARGS is appended verbatim.
  wchar_t extra[2048];
  DWORD extra_len = GetEnvironmentVariableW(L"MOTION_GAMES_BROWSER_ARGS", extra, 2048);
  if (extra_len > 0 && extra_len < 2048) args += L" " + std::wstring(extra, extra_len);
  options->put_AdditionalBrowserArguments(args.c_str());
  std::wstring target = path_and_query;
  HRESULT hr = CreateCoreWebView2EnvironmentWithOptions(
      nullptr, user_data_folder.c_str(), options.Get(),
      Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
          [this, target, developer](HRESULT result, ICoreWebView2Environment* environment) -> HRESULT {
            if (FAILED(result) || !environment) {
              if (on_ready_) on_ready_("environment", "WebView2 could not start (" + HResultText(result) + ").");
              return S_OK;
            }
            environment_ = environment;
            environment_->CreateCoreWebView2Controller(
                container_, Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
                                [this, target, developer](HRESULT r, ICoreWebView2Controller* controller) -> HRESULT {
                                  if (FAILED(r) || !controller) {
                                    if (on_ready_) on_ready_("controller", "The game view could not be created (" + HResultText(r) + ").");
                                    return S_OK;
                                  }
                                  OnControllerCreated(controller, developer);
                                  Navigate(target);
                                  if (on_ready_) on_ready_("", "");
                                  return S_OK;
                                })
                                .Get());
            return S_OK;
          })
          .Get());
  if (FAILED(hr) && on_ready_) {
    // HRESULT_FROM_WIN32(ERROR_FILE_NOT_FOUND): no WebView2 Runtime installed.
    const bool missing = hr == HRESULT_FROM_WIN32(ERROR_FILE_NOT_FOUND);
    on_ready_(missing ? "runtime_missing" : "environment",
              missing ? "The Microsoft Edge WebView2 Runtime is not installed."
                      : "WebView2 could not start (" + HResultText(hr) + ").");
  }
}

void GameView::OnControllerCreated(ICoreWebView2Controller* controller, bool developer) {
  controller_ = controller;
  controller_->get_CoreWebView2(&webview_);
  ComPtr<ICoreWebView2Controller2> controller2;
  if (SUCCEEDED(controller_.As(&controller2))) {
    controller2->put_DefaultBackgroundColor(COREWEBVIEW2_COLOR{255, 6, 26, 51});
  }
  ComPtr<ICoreWebView2Settings> settings;
  webview_->get_Settings(&settings);
  settings->put_IsStatusBarEnabled(FALSE);
  settings->put_AreDefaultContextMenusEnabled(developer);
  settings->put_AreDevToolsEnabled(developer);
  settings->put_IsZoomControlEnabled(FALSE);
  settings->put_IsBuiltInErrorPageEnabled(TRUE);
  ComPtr<ICoreWebView2Settings3> settings3;
  if (SUCCEEDED(settings.As(&settings3))) settings3->put_AreBrowserAcceleratorKeysEnabled(developer);
  ComPtr<ICoreWebView2Settings4> settings4;
  if (SUCCEEDED(settings.As(&settings4))) {
    settings4->put_IsGeneralAutofillEnabled(FALSE);
    settings4->put_IsPasswordAutosaveEnabled(FALSE);
  }
  ComPtr<ICoreWebView2Settings5> settings5;
  if (SUCCEEDED(settings.As(&settings5))) settings5->put_IsPinchZoomEnabled(FALSE);
  ComPtr<ICoreWebView2Settings6> settings6;
  if (SUCCEEDED(settings.As(&settings6))) settings6->put_IsSwipeNavigationEnabled(FALSE);

  // Local game files are served from disk through a virtual HTTPS origin: a secure context for
  // camera access, with no local HTTP server, open port or firewall prompt.
  ComPtr<ICoreWebView2_3> webview3;
  if (SUCCEEDED(webview_.As(&webview3))) {
    webview3->SetVirtualHostNameToFolderMapping(kHost, asset_root_.c_str(), COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY_CORS);
  }

  // Camera only, only for the game origin. Everything else (microphone, location...) is refused.
  webview_->add_PermissionRequested(
      Callback<ICoreWebView2PermissionRequestedEventHandler>(
          [](ICoreWebView2*, ICoreWebView2PermissionRequestedEventArgs* args) -> HRESULT {
            COREWEBVIEW2_PERMISSION_KIND kind;
            args->get_PermissionKind(&kind);
            LPWSTR uri = nullptr;
            args->get_Uri(&uri);
            const bool ours = uri && std::wstring(uri).rfind(Origin(), 0) == 0;
            CoTaskMemFree(uri);
            const bool allow = ours && (kind == COREWEBVIEW2_PERMISSION_KIND_CAMERA ||
                                        kind == COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY ||
                                        kind == COREWEBVIEW2_PERMISSION_KIND_WINDOW_MANAGEMENT);
            args->put_State(allow ? COREWEBVIEW2_PERMISSION_STATE_ALLOW : COREWEBVIEW2_PERMISSION_STATE_DENY);
            return S_OK;
          })
          .Get(),
      nullptr);

  // The game view never leaves the local origin and never opens popups.
  webview_->add_NavigationStarting(
      Callback<ICoreWebView2NavigationStartingEventHandler>(
          [](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) -> HRESULT {
            LPWSTR uri = nullptr;
            args->get_Uri(&uri);
            const std::wstring target = uri ? uri : L"";
            CoTaskMemFree(uri);
            if (target.rfind(Origin(), 0) != 0 && target != L"about:blank") args->put_Cancel(TRUE);
            return S_OK;
          })
          .Get(),
      nullptr);
  webview_->add_NewWindowRequested(
      Callback<ICoreWebView2NewWindowRequestedEventHandler>(
          [](ICoreWebView2*, ICoreWebView2NewWindowRequestedEventArgs* args) -> HRESULT {
            args->put_Handled(TRUE);
            return S_OK;
          })
          .Get(),
      nullptr);

  webview_->add_WebMessageReceived(
      Callback<ICoreWebView2WebMessageReceivedEventHandler>(
          [this](ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs* args) -> HRESULT {
            LPWSTR source = nullptr;
            args->get_Source(&source);
            const bool ours = source && std::wstring(source).rfind(Origin(), 0) == 0;
            CoTaskMemFree(source);
            if (!ours) return S_OK;
            LPWSTR json = nullptr;
            if (SUCCEEDED(args->get_WebMessageAsJson(&json)) && json) {
              if (on_message_) on_message_(Narrow(json));
              CoTaskMemFree(json);
            }
            return S_OK;
          })
          .Get(),
      nullptr);

  webview_->add_ProcessFailed(
      Callback<ICoreWebView2ProcessFailedEventHandler>(
          [this](ICoreWebView2*, ICoreWebView2ProcessFailedEventArgs* args) -> HRESULT {
            COREWEBVIEW2_PROCESS_FAILED_KIND kind;
            args->get_ProcessFailedKind(&kind);
            std::string name = kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED ? "browser"
                               : kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE ? "unresponsive"
                               : kind == COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED ? "gpu"
                                                                                                    : "renderer";
            if (on_crash_) on_crash_(name);
            return S_OK;
          })
          .Get(),
      nullptr);

  controller_->put_IsVisible(visible_ ? TRUE : FALSE);
  ResizeToContainer();
}

void GameView::Navigate(const std::wstring& path_and_query) {
  if (!webview_) return;
  std::wstring path = path_and_query;
  if (!path.empty() && path[0] == L'/') path = path.substr(1);
  webview_->Navigate((Origin() + path).c_str());
}

void GameView::SetBounds(const RECT& rect) {
  SetWindowPos(container_, HWND_TOP, rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top,
               SWP_NOACTIVATE);
  ResizeToContainer();
}

void GameView::SetVisible(bool visible) {
  visible_ = visible;
  ShowWindow(container_, visible ? SW_SHOWNA : SW_HIDE);
  if (visible) SetWindowPos(container_, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
  // Hidden WebViews are throttled by the runtime, saving power while menus are shown.
  if (controller_) controller_->put_IsVisible(visible ? TRUE : FALSE);
}

void GameView::Reparent(HWND parent, const RECT& rect) {
  parent_ = parent;
  SetParent(container_, parent);
  SetBounds(rect);
  NotifyParentMoved();
}

void GameView::PostJson(const std::string& json) {
  if (webview_) webview_->PostWebMessageAsJson(Widen(json).c_str());
}

void GameView::Focus() {
  if (controller_) controller_->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
}

void GameView::NotifyParentMoved() {
  if (controller_) controller_->NotifyParentWindowPositionChanged();
}
