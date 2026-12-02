Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
Name "小菲桌宠"
OutFile "${SETUP}"
InstallDir "$LOCALAPPDATA\Programs\XiaofeiDesktop"
RequestExecutionLevel user
SetCompressor /FINAL zlib
SetDatablockOptimize on
Icon "${PAYLOAD}\runtime\pet.ico"
UninstallIcon "${PAYLOAD}\runtime\pet.ico"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\XiaofeiDesktop"
!define RUNKEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define MUI_FINISHPAGE_RUN "$INSTDIR\小菲桌宠.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动小菲桌宠"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

!macro RequireClosed
  SetRegView 64
  SetShellVarContext current
  retry:
    System::Call 'kernel32::OpenMutexW(i 0x100000, i 0, w "Local\BigFishDesktop.Standalone") p.r0'
    StrCmp $0 0 ready
    System::Call 'kernel32::CloseHandle(p r0)'
    MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "请从托盘退出小菲桌宠，然后点击重试。" /SD IDCANCEL IDRETRY retry
    SetErrorLevel 2
    Abort
  ready:
!macroend
Function .onInit
  !insertmacro RequireClosed
FunctionEnd
Function un.onInit
  !insertmacro RequireClosed
FunctionEnd

!macro RetireSoloDance outfit
  !define SOLODIR "$INSTDIR\runtime\pet\runtime\electron-helper\fei-motion\${outfit}"
  Delete "${SOLODIR}\follow.json"
  Delete "${SOLODIR}\follow.webm"
  Delete "${SOLODIR}\follow-chorus.json"
  Delete "${SOLODIR}\follow-chorus.webm"
  !undef SOLODIR
!macroend

Section
  SetOutPath "$INSTDIR"
  Delete "$INSTDIR\runtime\pet\runtime\electron-helper\playroom\main.cjs"
  Delete "$INSTDIR\runtime\pet\runtime\electron-helper\playroom\preload.cjs"
  Delete "$INSTDIR\runtime\pet\runtime\electron-helper\playroom\index.html"
  Delete "$INSTDIR\runtime\pet\runtime\electron-helper\playroom\room.css"
  Delete "$INSTDIR\runtime\pet\runtime\electron-helper\playroom\room.js"
  RMDir "$INSTDIR\runtime\pet\runtime\electron-helper\playroom"
  File /r "${PAYLOAD}\*.*"
  !insertmacro RetireSoloDance "detective"
  !insertmacro RetireSoloDance "1883"
  !insertmacro RetireSoloDance "idol"
  !insertmacro RetireSoloDance "bunny"
  ReadRegStr $4 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BigFishDesktop" "InstallLocation"
  ReadRegStr $5 HKCU "${RUNKEY}" "BigFishDesktop"
  WriteUninstaller "$INSTDIR\卸载小菲桌宠.exe"
  CreateShortCut "$SMPROGRAMS\小菲桌宠.lnk" "$INSTDIR\小菲桌宠.exe" "" "$INSTDIR\runtime\pet.ico"
  CreateShortCut "$DESKTOP\塔菲桌宠.lnk" "$INSTDIR\小菲桌宠.exe" "" "$INSTDIR\runtime\pet.ico"
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  ReadRegStr $1 HKCU "${RUNKEY}" "XiaofeiDesktop"
  ; A previous installation can have login startup explicitly turned off.
  ${If} $1 != ""
    WriteRegStr HKCU "${RUNKEY}" "XiaofeiDesktop" '"$INSTDIR\小菲桌宠.exe"'
  ${ElseIf} $5 != ""
    WriteRegStr HKCU "${RUNKEY}" "XiaofeiDesktop" '"$INSTDIR\小菲桌宠.exe"'
  ${ElseIf} $0 == ""
  ${AndIf} $4 == ""
    ReadEnvStr $2 USERPROFILE
    IfFileExists "$2\.bigfish-desktop\dsh-pet\main-config.jsonc" +2 0
    WriteRegStr HKCU "${RUNKEY}" "XiaofeiDesktop" '"$INSTDIR\小菲桌宠.exe"'
  ${EndIf}
  WriteRegStr HKCU "${KEY}" "DisplayName" "小菲桌宠"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${APPVERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\小菲桌宠.exe"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\卸载小菲桌宠.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\卸载小菲桌宠.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  ${If} $4 == "$LOCALAPPDATA\Programs\BigFishDesktop"
  ${AndIf} ${FileExists} "$4\卸载大肥鱼桌宠.exe"
    ExecWait '"$4\卸载大肥鱼桌宠.exe" /S _?=$4' $6
    ${If} $6 == 0
      Delete "$4\卸载大肥鱼桌宠.exe"
      RMDir "$4"
    ${EndIf}
  ${EndIf}
SectionEnd

Section "Uninstall"
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  StrCmp $0 "$INSTDIR" 0 files
  Delete "$SMPROGRAMS\小菲桌宠.lnk"
  Delete "$DESKTOP\塔菲桌宠.lnk"
  ReadRegStr $1 HKCU "${RUNKEY}" "XiaofeiDesktop"
  ${If} $1 == '"$INSTDIR\小菲桌宠.exe"'
  ${OrIf} $1 == "$INSTDIR\小菲桌宠.exe"
    DeleteRegValue HKCU "${RUNKEY}" "XiaofeiDesktop"
  ${EndIf}
  DeleteRegKey HKCU "${KEY}"
  files:
  !include "${OWNED_FILES}"
  Delete "$INSTDIR\卸载小菲桌宠.exe"
  RMDir "$INSTDIR"
SectionEnd
