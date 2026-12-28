; Extra choices for the Windows setup program.
; Silent installs (/S) can pass /NODESKTOP and /STARTUP.
!include nsDialogs.nsh
!include LogicLib.nsh
!include FileFunc.nsh

!define QB_RUN "Software\Microsoft\Windows\CurrentVersion\Run"

!ifndef BUILD_UNINSTALLER
  Var QbDesktop
  Var QbStartup
  Var QbDesktopBox
  Var QbStartupBox

  !macro customInit
    StrCpy $QbDesktop "1"
    StrCpy $QbStartup "0"
    ReadRegStr $R0 HKCU "${QB_RUN}" "QuadBasket"
    ${if} $R0 != ""
      StrCpy $QbStartup "1"
    ${endif}
    ${GetParameters} $R0
    ClearErrors
    ${GetOptions} $R0 "/NODESKTOP" $R1
    ${ifNot} ${Errors}
      StrCpy $QbDesktop "0"
    ${endif}
    ClearErrors
    ${GetOptions} $R0 "/STARTUP" $R1
    ${ifNot} ${Errors}
      StrCpy $QbStartup "1"
    ${endif}
  !macroend

  !macro customPageAfterChangeDir
    Function QbOptionsShow
      ${if} ${isUpdated}
        Abort
      ${endif}
      !insertmacro MUI_HEADER_TEXT "Options" "Choose how QuadBasket is set up on this computer."
      nsDialogs::Create 1018
      Pop $0
      ${NSD_CreateCheckbox} 0 6u 100% 12u "Put a QuadBasket icon on the &desktop"
      Pop $QbDesktopBox
      ${NSD_SetState} $QbDesktopBox $QbDesktop
      ${NSD_CreateCheckbox} 0 24u 100% 12u "Open QuadBasket when &Windows starts"
      Pop $QbStartupBox
      ${NSD_SetState} $QbStartupBox $QbStartup
      ${NSD_CreateLabel} 0 50u 100% 48u "Practice mode needs only the internet.$\r$\n$\r$\nTo use a broker account you also need MetaTrader 5 from your broker. In QuadBasket, open Real account: it adds the robot to MetaTrader for you."
      Pop $0
      nsDialogs::Show
    FunctionEnd

    Function QbOptionsLeave
      ${NSD_GetState} $QbDesktopBox $QbDesktop
      ${NSD_GetState} $QbStartupBox $QbStartup
    FunctionEnd

    Page custom QbOptionsShow QbOptionsLeave
  !macroend

  !macro customInstall
    ${ifNot} ${isUpdated}
      ${if} $QbDesktop != "1"
        Delete "$newDesktopLink"
      ${endif}
      ${if} $QbStartup == "1"
        WriteRegStr HKCU "${QB_RUN}" "QuadBasket" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
      ${else}
        DeleteRegValue HKCU "${QB_RUN}" "QuadBasket"
      ${endif}
    ${endif}
  !macroend
!endif

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "${QB_RUN}" "QuadBasket"
  ${endif}
!macroend
