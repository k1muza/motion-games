#include <flutter/dart_project.h>
#include <flutter/flutter_view_controller.h>
#include <windows.h>

#include <algorithm>

#include "flutter_window.h"
#include "utils.h"

int APIENTRY wWinMain(_In_ HINSTANCE instance, _In_opt_ HINSTANCE prev,
                      _In_ wchar_t *command_line, _In_ int show_command) {
  // Attach to console when present (e.g., 'flutter run') or create a
  // new console when running with a debugger.
  if (!::AttachConsole(ATTACH_PARENT_PROCESS) && ::IsDebuggerPresent()) {
    CreateAndAttachConsole();
  }

  // Initialize COM, so that it is available for use in the library and/or
  // plugins.
  ::CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

  flutter::DartProject project(L"data");

  std::vector<std::string> command_line_arguments =
      GetCommandLineArguments();

  project.set_dart_entrypoint_arguments(std::move(command_line_arguments));

  FlutterWindow window(project);
  // Open centred on the primary display at up to 1440x900 (logical), never larger than 90% of
  // the work area, so laptops and TVs both get a comfortable first window.
  RECT work;
  SystemParametersInfo(SPI_GETWORKAREA, 0, &work, 0);
  const POINT primary{0, 0};
  const double scale = FlutterDesktopGetDpiForMonitor(MonitorFromPoint(primary, MONITOR_DEFAULTTOPRIMARY)) / 96.0;
  const double work_w = (work.right - work.left) / scale, work_h = (work.bottom - work.top) / scale;
  const unsigned int width = static_cast<unsigned int>(std::min(1440.0, work_w * .9));
  const unsigned int height = static_cast<unsigned int>(std::min(900.0, work_h * .9));
  Win32Window::Point origin(static_cast<unsigned int>(work.left / scale + (work_w - width) / 2),
                            static_cast<unsigned int>(work.top / scale + (work_h - height) / 2));
  Win32Window::Size size(width, height);
  if (!window.Create(L"Motion Games", origin, size)) {
    return EXIT_FAILURE;
  }
  window.SetQuitOnClose(true);

  ::MSG msg;
  while (::GetMessage(&msg, nullptr, 0, 0)) {
    ::TranslateMessage(&msg);
    ::DispatchMessage(&msg);
  }

  ::CoUninitialize();
  return EXIT_SUCCESS;
}
