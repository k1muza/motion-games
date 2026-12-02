; Motion Games installer (Inno Setup 6). Built by tools\windows\package_windows.ps1.
; Per-user install (no administrator rights needed); installs the WebView2 Runtime if missing.
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef BundleDir
  #define BundleDir "..\..\build\dist\MotionGames"
#endif

[Setup]
AppId={{7E4C3B2A-5D1F-4C8B-9A6E-2F0D8C1B4A97}
AppName=Motion Games
AppVersion={#AppVersion}
AppPublisher=Motion Games
DefaultDirName={localappdata}\Programs\Motion Games
DefaultGroupName=Motion Games
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=MotionGames-{#AppVersion}-setup
SetupIconFile=..\..\windows\runner\resources\app_icon.ico
UninstallDisplayIcon={app}\motion_games.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern

[Files]
Source: "{#BundleDir}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
; Optional: place Microsoft's Evergreen bootstrapper here to install WebView2 on older Windows 10.
Source: "MicrosoftEdgeWebview2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall skipifsourcedoesntexist; Check: NeedsWebView2

[Icons]
Name: "{autoprograms}\Motion Games"; Filename: "{app}\motion_games.exe"
Name: "{autodesktop}\Motion Games"; Filename: "{app}\motion_games.exe"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"

[Run]
Filename: "{tmp}\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "Installing Microsoft Edge WebView2..."; Check: NeedsWebView2; Flags: skipifdoesntexist
Filename: "{app}\motion_games.exe"; Description: "Start Motion Games"; Flags: nowait postinstall skipifsilent

[Code]
function NeedsWebView2: Boolean;
var Version: String;
begin
  Result := not (RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) or
                 RegQueryStringValue(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version))
            or (Version = '') or (Version = '0.0.0.0');
end;
