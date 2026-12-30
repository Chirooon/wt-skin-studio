!macro TwWindow
  ; Use the native navigation buttons, with a single quiet footer and no NSIS watermark.
  SetCtlColors $HWNDPARENT "20221F" "E8E4DA"
  ShowWindow $mui.Branding.Text ${SW_HIDE}
  ShowWindow $mui.Branding.Background ${SW_HIDE}
  CreateFont $TwHeading "Segoe UI" 15 600
  CreateFont $TwBody "Segoe UI" 9 400
  CreateFont $TwStrong "Segoe UI" 10 600
  CreateFont $TwSmall "Segoe UI" 9 600
  SendMessage $mui.Header.Text ${WM_SETFONT} $TwStrong 1
  SendMessage $mui.Header.SubText ${WM_SETFONT} $TwBody 1
  SendMessage $mui.Button.Next ${WM_SETFONT} $TwSmall 1
  SendMessage $mui.Button.Back ${WM_SETFONT} $TwBody 1
  SendMessage $mui.Button.Cancel ${WM_SETFONT} $TwBody 1
!macroend

Function TarmacInit
  !insertmacro TwWindow
  GetDlgItem $TwNext $HWNDPARENT 1
  GetDlgItem $TwBack $HWNDPARENT 3
FunctionEnd
Function un.TarmacInit
  !insertmacro TwWindow
FunctionEnd

!macro TwLabel x y w h font color copy
  ${NSD_CreateLabel} ${x}u ${y}u ${w}u ${h}u "${copy}"
  Pop $TwLabel
  SendMessage $TwLabel ${WM_SETFONT} $${font} 1
  SetCtlColors $TwLabel "${color}" "F3EFE5"
!macroend

Function TarmacWelcomePre
  Call SkipIfPassive
  ; Existing users land on their version-specific page immediately.
  ReadRegStr $0 SHCTX "${UNINSTKEY}" "UninstallString"
  ${If} $0 != ""
    Abort
  ${EndIf}
FunctionEnd

Function TarmacWelcome
  System::Call 'user32::DestroyWindow(p$mui.WelcomePage.Title)'
  System::Call 'user32::DestroyWindow(p$mui.WelcomePage.Text)'
  !insertmacro TwLabel 125 20 178 14 TwSmall 60625A "TarmacWT     /     ${VERSION}"
  !insertmacro TwLabel 125 40 180 24 TwHeading 20221F "$(TwWelcome)"
  !insertmacro TwLabel 125 69 175 40 TwBody 44463F "$(TwIntro)"
  !insertmacro TwLabel 125 113 172 1 TwBody D8D5CA ""
  SetCtlColors $TwLabel "" "D8D5CA"
  !insertmacro TwLabel 125 126 176 16 TwSmall 20221F "$(TwAccount)"
  !insertmacro TwLabel 125 144 176 34 TwBody 60625A "$(TwAccountInfo)"
FunctionEnd

Function TarmacLocation
  Call SkipIfPassive
  ; Upgrades keep the registered folder. A custom /D= path is already handled by Tauri.
  ${If} $ExistingUninstallString != ""
  ${AndIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
  ${AndIf} $VersionCompareResult != -1
    Abort
  ${EndIf}
FunctionEnd

Function TarmacDirectory
  SetCtlColors $mui.DirectoryPage "20221F" "F3EFE5"
  SetCtlColors $mui.DirectoryPage.Text "44463F" "F3EFE5"
  SetCtlColors $mui.DirectoryPage.DirectoryBox "20221F" "F3EFE5"
  SetCtlColors $mui.DirectoryPage.SpaceRequired "60625A" "F3EFE5"
  SetCtlColors $mui.DirectoryPage.SpaceAvailable "60625A" "F3EFE5"
  SendMessage $mui.DirectoryPage.Text ${WM_SETFONT} $TwBody 1
FunctionEnd

Function TarmacProgress
  SetCtlColors $mui.InstFilesPage "20221F" "F3EFE5"
  SetCtlColors $mui.InstFilesPage.Text "44463F" "F3EFE5"
  System::Call 'UXTHEME::SetWindowTheme(p$mui.InstFilesPage.ProgressBar,w" ",w" ")'
  SendMessage $mui.InstFilesPage.ProgressBar 0x2001 0 0x00D5D8DB
  SendMessage $mui.InstFilesPage.ProgressBar 0x0409 0 0x002C2F2A
FunctionEnd

!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW TarmacFinish
  !insertmacro MUI_FINISHPAGE_INTERFACE
  Function TarmacFinish
    IfRebootFlag done
    SendMessage $mui.FinishPage.Title ${WM_SETFONT} $TwHeading 1
    SendMessage $mui.FinishPage.Text ${WM_SETFONT} $TwBody 1
    SendMessage $mui.FinishPage.Run ${WM_SETFONT} $TwBody 1
    SendMessage $mui.FinishPage.ShowReadme ${WM_SETFONT} $TwBody 1
    !insertmacro TwLabel 120 161 187 15 TwSmall 60625A "TarmacWT     /     ${VERSION}"
    done:
  FunctionEnd
!macroend
