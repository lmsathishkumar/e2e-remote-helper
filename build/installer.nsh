; =====================================================================
; e2e Remote Helper - NSIS installer hook
; Version    : 1.0.0  (30-Dec-2026)
; Changelog  :
;   1.0.0 30-Dec-2026  Registers e2e-watchdog.exe to start with Windows
;                      (current user only, no admin rights needed - same
;                      as the app's own "Start with Windows") and starts
;                      it right away; removed again on uninstall.
; =====================================================================

!macro customInstall
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "e2eRemoteHelperWatchdog" '"$INSTDIR\resources\e2e-watchdog.exe"'
  Exec '"$INSTDIR\resources\e2e-watchdog.exe"'
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "e2eRemoteHelperWatchdog"
!macroend
