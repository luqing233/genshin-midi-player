#if Ver < EncodeVer(6, 7, 0)
  #error Inno Setup 6.7 or later is required.
#endif

[Setup]
AppId=GenshinMidiPlayer
AppName=风物琴师 · Genshin MIDI Player
AppVersion={#Version}
AppPublisher=luqing233
VersionInfoVersion={#Version}.0
DefaultDirName={reg:HKLM\Software\GenshinMidiPlayer,InstallDir|{autopf}\GenshinMidiPlayer}
DisableDirPage=no
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern dynamic windows11
ShowLanguageDialog=no
SetupIconFile=..\desktop\Assets\WindLyre.ico
UninstallDisplayIcon={app}\GenshinMidiPlayer.exe
OutputDir={#OutputDirectory}
OutputBaseFilename=GenshinMidiPlayer-{#Version}-win-x64-Setup
Compression=zip
SolidCompression=yes
RestartApplications=no

[Languages]
Name: "zhcn"; MessagesFile: "ChineseSimplified.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{commonprograms}\Genshin MIDI Player\风物琴师"; Filename: "{app}\GenshinMidiPlayer.exe"
Name: "{commondesktop}\风物琴师"; Filename: "{app}\GenshinMidiPlayer.exe"; Tasks: desktopicon

[Registry]
Root: HKLM; Subkey: "Software\GenshinMidiPlayer"; ValueType: string; ValueName: "InstallDir"; ValueData: "{app}"; Flags: uninsdeletevalue uninsdeletekeyifempty
Root: HKLM; Subkey: "Software\GenshinMidiPlayer"; ValueType: dword; ValueName: "DesktopShortcut"; ValueData: "1"; Tasks: desktopicon; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\GenshinMidiPlayer"; ValueType: dword; ValueName: "DesktopShortcut"; ValueData: "0"; Tasks: not desktopicon; Flags: uninsdeletevalue

[InstallDelete]
Type: files; Name: "{commondesktop}\风物琴师.lnk"; Tasks: not desktopicon; Check: HadDesktopShortcut

[Code]
const
  ProductKey = 'Software\GenshinMidiPlayer';
  LegacyEntry = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\GenshinMidiPlayer';

function HadDesktopShortcut: Boolean;
var
  Owned: Cardinal;
begin
  Result := RegQueryDWordValue(HKLM, ProductKey, 'DesktopShortcut', Owned) and (Owned = 1);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  OldDir: String;
begin
  Result := '';
  if RegQueryStringValue(HKLM, ProductKey, 'InstallDir', OldDir) and
     (CompareText(RemoveBackslashUnlessRoot(OldDir), RemoveBackslashUnlessRoot(WizardDirValue)) <> 0) then
    if ActiveLanguage = 'zhcn' then
      Result := '请使用已有的安装目录进行升级：' + OldDir
    else
      Result := 'To upgrade, select the existing installation directory: ' + OldDir;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  LegacyCommand, LegacyExe: String;
begin
  if CurStep = ssPostInstall then begin
    LegacyExe := ExpandConstant('{app}\Uninstall.exe');
    if RegQueryStringValue(HKLM, LegacyEntry, 'UninstallString', LegacyCommand) and
       (CompareText(RemoveQuotes(LegacyCommand), LegacyExe) = 0) then begin
      DeleteFile(LegacyExe);
      DeleteFile(ExpandConstant('{app}\GenshinMidiPlayer.pdb'));
      RegDeleteKeyIncludingSubkeys(HKLM, LegacyEntry);
    end;
  end;
end;
