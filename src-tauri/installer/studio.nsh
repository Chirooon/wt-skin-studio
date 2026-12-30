; Studio's bilingual setup UI. The host still owns installation and upgrade logic.
!define MUI_BGCOLOR "1D1F22"
!define MUI_TEXTCOLOR "F6F2E9"
!define MUI_INSTFILESPAGE_COLORS "F6F2E9 1D1F22"
!define MUI_PAGE_CUSTOMFUNCTION_SHOW StudioWelcome
!define MUI_FINISHPAGE_TITLE "$(StudioReady)"
!define MUI_FINISHPAGE_TEXT "$(StudioAfter)"
!define MUI_FINISHPAGE_RUN_TEXT "$(StudioOpen)"

LangString StudioReady 1033 "Studio is ready"
LangString StudioReady 1049 "Студия готова"
LangString StudioAfter 1033 "Open Studio and choose a vehicle, or start War Thunder to follow your hangar."
LangString StudioAfter 1049 "Выберите технику в студии или запустите War Thunder для синхронизации с ангаром."
LangString StudioOpen 1033 "Open WT Skin Studio"
LangString StudioOpen 1049 "Открыть WT Skin Studio"
LangString StudioTitle 1033 "Set up your studio"
LangString StudioTitle 1049 "Установка студии"
LangString StudioIntro 1033 "Browse WT Live, preview paint on your aircraft and manage your installed skins."
LangString StudioIntro 1049 "Ищите камуфляжи на WT Live, примеряйте их на самолётах и управляйте коллекцией."
LangString StudioAccount 1033 "For this Windows account"
LangString StudioAccount 1049 "Для текущего пользователя"
LangString StudioPath 1033 "Choose a folder for Studio next. Setup leaves your War Thunder skins in place."
LangString StudioPath 1049 "Далее выберите папку для студии. Установка не затронет ваши камуфляжи в War Thunder."

!macro StudioText top height font color label
  ${NSD_CreateLabel} 123u ${top}u 188u ${height}u "${label}"
  Pop $0
  SendMessage $0 ${WM_SETFONT} ${font} 1
  SetCtlColors $0 "${color}" "${MUI_BGCOLOR}"
!macroend

!macro NSIS_HOOK_PREFINISHPAGE
  Var StudioHeading
  Var StudioBody
  Var StudioCaption
  Function StudioWelcome
    Push $0
    System::Call 'user32::DestroyWindow(p$mui.WelcomePage.Title)'
    System::Call 'user32::DestroyWindow(p$mui.WelcomePage.Text)'
    SetCtlColors $HWNDPARENT "F6F2E9" "17181A"
    StrCmp $StudioHeading "" 0 fonts_ready
      CreateFont $StudioHeading "Segoe UI" 15 700
      CreateFont $StudioBody "Segoe UI" 9 400
      CreateFont $StudioCaption "Segoe UI" 9 600
    fonts_ready:
    !insertmacro StudioText 16 13 $StudioCaption F4C477 "v${VERSION}    /    Windows x64"
    !insertmacro StudioText 33 23 $StudioHeading F6F2E9 "$(StudioTitle)"
    !insertmacro StudioText 60 43 $StudioBody C8C9CC "$(StudioIntro)"
    !insertmacro StudioText 108 2 $StudioBody 44464A ""
    SetCtlColors $0 "" "44464A"
    !insertmacro StudioText 121 15 $StudioCaption F6F2E9 "$(StudioAccount)"
    !insertmacro StudioText 138 46 $StudioBody C8C9CC "$(StudioPath)"
    Pop $0
  FunctionEnd

  ; Use the existing localized checkboxes and launch/shortcut callbacks.
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW StudioFinish
  !insertmacro MUI_FINISHPAGE_INTERFACE
  Function StudioFinish
    IfRebootFlag end
    Push $0
    System::Call 'UXTHEME::SetWindowTheme(p$mui.FinishPage.Run,w" ",w" ")'
    System::Call 'UXTHEME::SetWindowTheme(p$mui.FinishPage.ShowReadme,w" ",w" ")'
    SendMessage $mui.FinishPage.Title ${WM_SETFONT} $StudioHeading 1
    SendMessage $mui.FinishPage.Text ${WM_SETFONT} $StudioBody 1
    !insertmacro StudioText 160 14 $StudioCaption F4C477 "WT Skin Studio   /   v${VERSION}"
    Pop $0
    end:
  FunctionEnd
!macroend

; Keep the actual installer progress and log. Use the same amber as the app.
!macro NSIS_HOOK_PREINSTALL
  IfSilent studio_skip_progress
  SetCtlColors $mui.InstFilesPage "F6F2E9" "1D1F22"
  SetCtlColors $mui.InstFilesPage.Text "F6F2E9" "1D1F22"
  System::Call 'UXTHEME::SetWindowTheme(p$mui.InstFilesPage.ProgressBar,w" ",w" ")'
  SendMessage $mui.InstFilesPage.ProgressBar 0x2001 0 0x00433B36
  SendMessage $mui.InstFilesPage.ProgressBar 0x0409 0 0x0077C4F4
  studio_skip_progress:
!macroend
