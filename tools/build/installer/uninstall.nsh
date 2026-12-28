; What the pane had Windows do goes with it: starting it to sync, and coming back to it after Microsoft's sign-in page (apps/windows/main.js). An update keeps both.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "study.pane"
    DeleteRegKey HKCU "Software\Classes\msal4207a0e2-a0a3-4e2b-8bf5-628398b72dfc"
  ${endIf}
!macroend
