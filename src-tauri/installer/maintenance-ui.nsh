; The existing Tauri version probe and uninstall routine live in maintenance.nsh.
; Here selection 1 is repair (same release) or uninstall-first (downgrade).
; Selection 0 updates the installed files in place without running the uninstaller.
!macro TwRadio hwnd
  SendMessage ${hwnd} ${WM_SETFONT} $TwStrong 1
  SetCtlColors ${hwnd} "20221F" "F3EFE5"
  ${NSD_OnClick} ${hwnd} TarmacReadChoice
!macroend

Function TarmacMaintenance
  !insertmacro MUI_HEADER_TEXT "TarmacWT" "${VERSION}"
  nsDialogs::Create 1044
  Pop $ReinstallDialog
  ${IfThen} $ReinstallDialog == error ${|} Abort ${|}
  nsDialogs::SetRTL $(^RTL)
  SetCtlColors $ReinstallDialog "20221F" "F3EFE5"
  InitPluginsDir
  File /oname=$PLUGINSDIR\tarmac.bmp "${TAURIDIR}\installer\tarmac.bmp"
  ${NSD_CreateBitmap} 0u 0u 109u 193u ""
  Pop $TwImage
  ${NSD_SetStretchedBitmap} $TwImage "$PLUGINSDIR\tarmac.bmp" $TwBitmap

  !insertmacro TwLabel 125 17 178 14 TwSmall 60625A "TarmacWT     /     ${VERSION}"
  StrCpy $ReinstallSelection 0
  ${If} $VersionCompareResult = 1
  ${OrIf} $WixUninstallKey != ""
    !insertmacro TwLabel 125 36 182 24 TwHeading 20221F "$(TwUpdate)"
    ${If} $WixUninstallKey != ""
      !insertmacro TwLabel 125 65 175 36 TwBody 44463F "$(TwWix)"
    ${Else}
      !insertmacro TwLabel 125 65 175 32 TwBody 44463F "$(TwUpdateInfo)"
    ${EndIf}
    !insertmacro TwLabel 125 104 106 13 TwBody 60625A "$(TwCurrent)"
    !insertmacro TwLabel 231 104 66 13 TwSmall 20221F "$ExistingVersion"
    ${NSD_AddStyle} $TwLabel ${SS_RIGHT}
    !insertmacro TwLabel 125 123 106 13 TwBody 60625A "$(TwTarget)"
    !insertmacro TwLabel 231 123 66 13 TwSmall 20221F "${VERSION}"
    ${NSD_AddStyle} $TwLabel ${SS_RIGHT}
    !insertmacro TwLabel 125 143 172 1 TwBody D8D5CA ""
    SetCtlColors $TwLabel "" "D8D5CA"
    ${If} $WixUninstallKey == ""
      !insertmacro TwLabel 125 152 176 30 TwBody 44463F "$(TwPreserve)"
    ${EndIf}
    SendMessage $TwNext ${WM_SETTEXT} 0 "STR:$(TwUpdateAction)"
  ${Else}
    ${If} $VersionCompareResult = 0
      !insertmacro TwLabel 125 36 180 24 TwHeading 20221F "$(TwMaintain)"
      StrCpy $ReinstallFirstOptionText "$(TwRepair)"
      StrCpy $ReinstallSecondOptionText "$(TwRemove)"
      StrCpy $ReinstallMessage "$(TwRestore)"
      StrCpy $ChooseHowToInstallText "$(TwRemoveInfo)"
    ${Else}
      !insertmacro TwLabel 125 36 180 36 TwHeading 20221F "$(TwPrevious)"
      StrCpy $ReinstallFirstOptionText "$(TwReplace)"
      StrCpy $ReinstallSecondOptionText "$(TwOverwrite)"
      StrCpy $ReinstallMessage "$(TwNewerInstalled)"
      StrCpy $ChooseHowToInstallText "$ExistingVersion   /   ${VERSION}"
    ${EndIf}
    ${NSD_CreateRadioButton} 125u 75u 178u 17u "$ReinstallFirstOptionText"
    Pop $ReinstallFirstOption
    ${NSD_CreateRadioButton} 125u 127u 178u 17u "$ReinstallSecondOptionText"
    Pop $ReinstallSecondOption
    !insertmacro TwLabel 138 94 163 29 TwBody 60625A "$ReinstallMessage"
    !insertmacro TwLabel 138 146 163 32 TwBody 60625A "$ChooseHowToInstallText"
    !insertmacro TwRadio $ReinstallFirstOption
    !insertmacro TwRadio $ReinstallSecondOption
    !if "${ALLOWDOWNGRADES}" == "false"
      ${IfThen} $VersionCompareResult = -1 ${|} EnableWindow $ReinstallSecondOption 0 ${|}
    !endif
    ${If} $ReinstallPageCheck = 2
      ${NSD_Check} $ReinstallSecondOption
      ${NSD_SetFocus} $ReinstallSecondOption
    ${Else}
      ${NSD_Check} $ReinstallFirstOption
      ${NSD_SetFocus} $ReinstallFirstOption
    ${EndIf}
  ${EndIf}
  ShowWindow $TwBack ${SW_HIDE}
  nsDialogs::Show
  ${NSD_FreeImage} $TwBitmap
  ShowWindow $TwBack ${SW_SHOW}
FunctionEnd

Function TarmacReadChoice
  Pop $0 ; nsDialogs sender
  ${NSD_GetState} $ReinstallFirstOption $ReinstallSelection
  ${If} $ReinstallSelection = ${BST_CHECKED}
    StrCpy $ReinstallPageCheck 1
  ${Else}
    StrCpy $ReinstallPageCheck 2
  ${EndIf}
FunctionEnd
