#define AppName "Académia"
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef AppSourceDir
  #define AppSourceDir "..\..\release\win-unpacked"
#endif

[Setup]
AppId={{8C60E7F8-9BE4-4A87-A2F0-2A4B695A9B26}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Académia
DefaultDirName={localappdata}\Programs\Academia
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
UninstallDisplayIcon={app}\academia.exe
SetupIconFile=..\..\electron\icons\icon.ico
OutputBaseFilename=academia-{#AppVersion}-win-amd64-setup
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "french"; MessagesFile: "compiler:Languages\French.isl"

[Tasks]
Name: "desktopicon"; Description: "Créer un raccourci sur le Bureau"; GroupDescription: "Raccourcis supplémentaires :"; Flags: unchecked

[Files]
Source: "{#AppSourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\academia.exe"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\academia.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\academia.exe"; Description: "Lancer Académia"; Flags: nowait postinstall skipifsilent
