Unicode True
; The public app stands beside a private one: its own folder, shortcuts and entry in the list of installed apps.
; windows-installer.mjs defines PUBLIC from the update channel of the app.
!ifdef PUBLIC
  !define FOLDER "Mogup Public"
!else
  !define FOLDER "Mogup"
!endif
Name "Mogup"
OutFile "dist/Mogup-Setup-x64.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\${FOLDER}"
Icon "../tauri-metal/icons/icon.ico"
SetCompressor /SOLID zlib
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Mogup"
VIAddVersionKey "FileDescription" "Mogup Editor Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Mogup"
AutoCloseWindow true
; A file that cannot be replaced stops the installation, it is never skipped.
AllowSkipFiles off
!include "x64.nsh"

; Windows does not let anyone write to a running program. Mode "a" opens the file without changing it.
!macro StopIfOpen
  IfFileExists "$INSTDIR\Mogup.exe" 0 free
  again:
  ClearErrors
  FileOpen $0 "$INSTDIR\Mogup.exe" a
  IfErrors 0 close
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Mogup is open. Close Mogup and press Retry." /SD IDCANCEL IDRETRY again
  SetErrorLevel 2
  Quit
  close:
  FileClose $0
  free:
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "Mogup requires 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
  ; Keep installation and removal confined to a dedicated per-user directory.
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${FOLDER}"
  !insertmacro StopIfOpen
FunctionEnd

Function un.onInit
  !insertmacro StopIfOpen
FunctionEnd

Section
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  SetOverwrite on
  ; makensis on Windows does not find these paths with forward slashes.
  !ifdef NSIS_WIN32_MAKENSIS
    File /r "dist\Mogup-win32-x64\*"
  !else
    File /r "dist/Mogup-win32-x64/*"
  !endif
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  !ifdef PUBLIC
    ; The public app is called Mogup too, unless the private one is here: then Mogup.lnk is not ours.
    Delete "$SMPROGRAMS\Mogup Public.lnk"
    Delete "$DESKTOP\Mogup Public.lnk"
    StrCpy $0 "Mogup"
    IfFileExists "$LOCALAPPDATA\Programs\Mogup\Mogup.exe" 0 +2
    StrCpy $0 "Mogup Public"
    CreateShortcut "$SMPROGRAMS\$0.lnk" "$INSTDIR\Mogup.exe"
    CreateShortcut "$DESKTOP\$0.lnk" "$INSTDIR\Mogup.exe"
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${FOLDER}" "DisplayName" "$0"
  !else
    CreateShortcut "$SMPROGRAMS\Mogup.lnk" "$INSTDIR\Mogup.exe"
    CreateShortcut "$DESKTOP\Mogup.lnk" "$INSTDIR\Mogup.exe"
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${FOLDER}" "DisplayName" "Mogup"
  !endif
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${FOLDER}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${FOLDER}" "Publisher" "Icons8 LLC"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${FOLDER}" "DisplayIcon" "$INSTDIR\Mogup.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${FOLDER}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  IfSilent +2
  Exec '"$INSTDIR\Mogup.exe"'
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  StrCmp $INSTDIR "$LOCALAPPDATA\Programs\${FOLDER}" 0 done
  !ifdef PUBLIC
    Delete "$SMPROGRAMS\Mogup Public.lnk"
    Delete "$DESKTOP\Mogup Public.lnk"
    ; With the private app here these two are its own.
    IfFileExists "$LOCALAPPDATA\Programs\Mogup\Mogup.exe" +3
  !endif
  Delete "$SMPROGRAMS\Mogup.lnk"
  Delete "$DESKTOP\Mogup.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${FOLDER}"
  !ifdef NSIS_WIN32_MAKENSIS
    !include "dist\remove-files.nsh"
  !else
    !include "dist/remove-files.nsh"
  !endif
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  done:
SectionEnd
