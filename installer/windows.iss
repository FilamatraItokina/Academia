# Script Inno Setup 6 pour générer l'installeur Windows (.exe) d'Académia
# Prérequis : exécuter d'abord scripts\build_windows.ps1 (PyInstaller -> dist\Academia)

#define MyAppName "Académia — Gestion Scolaire"
#define MyAppShortName "Academia"
#define MyAppVersion "2.0.0"
#define MyAppPublisher "Académia"
#define MyAppExeName "Academia.exe"

[Setup]
AppId={{8D6B4F7A-9C1E-4A2B-8D70-6C912A0F3B12}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppShortName}
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
OutputDir=..\dist\installers
OutputBaseFilename=Academia_Setup_{#MyAppVersion}_Windows
SetupIconFile=..\assets\icons\icon.ico
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest

[Languages]
Name: "french"; MessagesFile: "compiler:Languages\French.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\dist\Academia\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#MyAppName}}"; Flags: nowait postinstall skipifsilent
