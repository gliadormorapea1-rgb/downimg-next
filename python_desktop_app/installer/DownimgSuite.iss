#define AppName "Downimg Suite"
#define AppVersion "1.1.0"
#define AppPublisher "Downimg Suite"

[Setup]
AppId={{7D59D6B7-3F1E-49C4-93E4-DA3A4B5E1101}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={localappdata}\\Programs\\Downimg Suite
DefaultGroupName={#AppName}
OutputDir=..\dist\installer
OutputBaseFilename=DownimgSuite-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64
PrivilegesRequired=lowest
DisableProgramGroupPage=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create desktop shortcuts for both tools"; GroupDescription: "Additional shortcuts:"; Flags: unchecked

[Files]
Source: "..\dist\DownimgNext\*"; DestDir: "{app}\DownimgNext"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\dist\MediaHarvester\*"; DestDir: "{app}\MediaHarvester"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\DownimgNext"; Filename: "{app}\DownimgNext\DownimgNext.exe"; WorkingDir: "{app}\DownimgNext"
Name: "{group}\MediaHarvester"; Filename: "{app}\MediaHarvester\MediaHarvester.exe"; WorkingDir: "{app}\MediaHarvester"
Name: "{autodesktop}\DownimgNext"; Filename: "{app}\DownimgNext\DownimgNext.exe"; WorkingDir: "{app}\DownimgNext"; Tasks: desktopicon
Name: "{autodesktop}\MediaHarvester"; Filename: "{app}\MediaHarvester\MediaHarvester.exe"; WorkingDir: "{app}\MediaHarvester"; Tasks: desktopicon

; Deliberately no [Run] section: installation never starts either application.
; No auto-start, scheduled task, service, or background agent is registered.
