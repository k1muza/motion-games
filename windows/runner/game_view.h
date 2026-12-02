#ifndef RUNNER_GAME_VIEW_H_
#define RUNNER_GAME_VIEW_H_

#include <windows.h>
#include <wrl.h>

#include <WebView2.h>

#include <functional>
#include <string>

// Hosts the game page in a WebView2 controller inside its own child window.
//
// The WebView renders directly into a native child window (no texture copies through
// Flutter), so 3D rendering and camera inference keep full browser performance. The
// container can be moved between the main window and a full-screen game window on
// another display without reloading the page or restarting the camera.
class GameView {
 public:
  // |json| is the message the page posted with window.chrome.webview.postMessage.
  using MessageHandler = std::function<void(const std::string& json)>;
  // Called once creation finishes. |error| is empty on success.
  using ReadyHandler = std::function<void(const std::string& code, const std::string& error)>;
  using CrashHandler = std::function<void(const std::string& kind)>;

  static constexpr wchar_t kHost[] = L"motiongames.example";

  explicit GameView(HWND parent);
  ~GameView();
  GameView(const GameView&) = delete;
  GameView& operator=(const GameView&) = delete;

  // Maps https://motiongames.example/ to |asset_root| and navigates to |path_and_query|.
  void Create(const std::wstring& asset_root, const std::wstring& user_data_folder,
              const std::wstring& path_and_query, bool developer, ReadyHandler on_ready);
  void Navigate(const std::wstring& path_and_query);
  // |rect| is in the parent's client coordinates (physical pixels).
  void SetBounds(const RECT& rect);
  void SetVisible(bool visible);
  void Reparent(HWND parent, const RECT& rect);
  void PostJson(const std::string& json);
  void Focus();
  void NotifyParentMoved();

  HWND container() const { return container_; }
  HWND parent() const { return parent_; }
  bool ready() const { return controller_ != nullptr; }
  bool visible() const { return visible_; }

  void set_message_handler(MessageHandler handler) { on_message_ = std::move(handler); }
  void set_crash_handler(CrashHandler handler) { on_crash_ = std::move(handler); }

 private:
  static LRESULT CALLBACK ContainerProc(HWND hwnd, UINT message, WPARAM wparam, LPARAM lparam);
  void OnControllerCreated(ICoreWebView2Controller* controller, bool developer);
  void ResizeToContainer();

  HWND parent_ = nullptr;
  HWND container_ = nullptr;
  bool visible_ = false;
  std::wstring asset_root_;
  ReadyHandler on_ready_;
  MessageHandler on_message_;
  CrashHandler on_crash_;
  Microsoft::WRL::ComPtr<ICoreWebView2Environment> environment_;
  Microsoft::WRL::ComPtr<ICoreWebView2Controller> controller_;
  Microsoft::WRL::ComPtr<ICoreWebView2> webview_;
};

#endif  // RUNNER_GAME_VIEW_H_
