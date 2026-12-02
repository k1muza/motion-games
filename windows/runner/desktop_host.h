#ifndef RUNNER_DESKTOP_HOST_H_
#define RUNNER_DESKTOP_HOST_H_

#include <flutter/binary_messenger.h>
#include <flutter/encodable_value.h>
#include <flutter/method_channel.h>
#include <windows.h>

#include <memory>
#include <optional>
#include <string>

#include "game_view.h"

// Windows platform services for the desktop shell, on the "motion/desktop" method channel:
// the embedded game view, borderless full screen, display enumeration and a full-screen
// game window on another display (e.g. a TV over HDMI). Dart: lib/desktop/platform/desktop_platform.dart.
class DesktopHost {
 public:
  DesktopHost(flutter::BinaryMessenger* messenger, HWND window);
  ~DesktopHost();

  // Called from the top-level window procedure before Flutter handles the message.
  std::optional<LRESULT> HandleMessage(HWND hwnd, UINT message, WPARAM wparam, LPARAM lparam);

 private:
  using Result = std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>>;
  void OnMethodCall(const flutter::MethodCall<flutter::EncodableValue>& call, Result result);
  void Emit(const std::string& method, flutter::EncodableValue arguments = flutter::EncodableValue());
  void CreateView(const std::wstring& path, bool developer, Result result);
  void SetFullscreen(bool enabled);
  flutter::EncodableValue ListDisplays();
  bool OpenGameWindow(const std::wstring& device);
  void CloseGameWindow(bool notify);
  void ApplyViewBounds();
  static LRESULT CALLBACK GameWindowProc(HWND hwnd, UINT message, WPARAM wparam, LPARAM lparam);

  HWND window_;
  std::unique_ptr<flutter::MethodChannel<flutter::EncodableValue>> channel_;
  std::unique_ptr<GameView> view_;
  // Bounds in the main window's client area; |fill_| tracks the whole client area natively so
  // resizes never lag behind a round trip to Dart.
  RECT bounds_{0, 0, 0, 0};
  bool fill_ = false, visible_ = false;
  bool fullscreen_ = false;
  WINDOWPLACEMENT placement_{sizeof(WINDOWPLACEMENT)};
  LONG_PTR style_ = 0;
  HWND game_window_ = nullptr;
  std::wstring game_device_;
};

#endif  // RUNNER_DESKTOP_HOST_H_
