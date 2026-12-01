Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
Name "风物琴师 · Genshin MIDI Player"
OutFile "${OUTPUT_FILE}"
InstallDir "$PROGRAMFILES64\GenshinMidiPlayer"
InstallDirRegKey HKLM "Software\GenshinMidiPlayer" "InstallDir"
RequestExecutionLevel admin
SetCompressor /SOLID zlib
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductName" "Genshin MIDI Player"
VIAddVersionKey /LANG=1033 "FileDescription" "Genshin MIDI Player Setup"
VIAddVersionKey /LANG=1033 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "LegalCopyright" "luqing233"
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"
Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "This application requires Windows x64."
    Abort
  ${EndIf}
  SetRegView 64
FunctionEnd
Section "Application"
  SetShellVarContext all
  SetOutPath "$INSTDIR"
  File /r "${SOURCE_DIR}\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\Genshin MIDI Player"
  CreateShortcut "$SMPROGRAMS\Genshin MIDI Player\风物琴师.lnk" "$INSTDIR\GenshinMidiPlayer.exe"
  WriteRegStr HKLM "Software\GenshinMidiPlayer" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\GenshinMidiPlayer" "DisplayName" "风物琴师 · Genshin MIDI Player"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\GenshinMidiPlayer" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\GenshinMidiPlayer" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\GenshinMidiPlayer" "Publisher" "luqing233"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\GenshinMidiPlayer" "DisplayIcon" "$INSTDIR\GenshinMidiPlayer.exe"
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\GenshinMidiPlayer" "NoModify" 1
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\GenshinMidiPlayer" "NoRepair" 1
SectionEnd
Section "Uninstall"
  SetRegView 64
  SetShellVarContext all
  ; Only delete shipped files. User-added files and settings are preserved.
  !include "${UNINSTALL_FILES}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Genshin MIDI Player\风物琴师.lnk"
  RMDir "$SMPROGRAMS\Genshin MIDI Player"
  DeleteRegKey HKLM "Software\GenshinMidiPlayer"
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\GenshinMidiPlayer"
SectionEnd
