; Shared visual settings for the Windows setup wizard.
!define MUI_BGCOLOR "F3EFE5"
!define MUI_TEXTCOLOR "20221F"
!define MUI_INSTFILESPAGE_COLORS "4B4D46 F3EFE5"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP_STRETCH FitControl
!define MUI_CUSTOMFUNCTION_GUIINIT TarmacInit
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.TarmacInit
!define MUI_WELCOMEPAGE_TITLE "$(TwWelcome)"
!define MUI_WELCOMEPAGE_TEXT "$(TwIntro)"
!define MUI_FINISHPAGE_TITLE "$(TwReady)"
!define MUI_FINISHPAGE_TEXT "$(TwAfter)"
!define MUI_PAGE_CUSTOMFUNCTION_SHOW TarmacWelcome
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "${TAURIDIR}\installer\header.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${TAURIDIR}\installer\tarmac.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH FitControl
!define MUI_ABORTWARNING


!macro TwTranslation id en ru
  LangString Tw${id} 1033 "${en}"
  LangString Tw${id} 1049 "${ru}"
!macroend

!insertmacro TwTranslation Welcome "Install TarmacWT" "Установка TarmacWT"
!insertmacro TwTranslation Intro "Preview War Thunder skins in 3D and place photos in your cockpit." "Примеряйте камуфляжи War Thunder в 3D и размещайте фотографии в кабине."
!insertmacro TwTranslation Account "For this Windows account" "Для текущего пользователя"
!insertmacro TwTranslation AccountInfo "Choose where to install the app on the next screen." "На следующем экране выберите папку для установки."
!insertmacro TwTranslation Directory "Installation folder" "Папка установки"
!insertmacro TwTranslation Folder "Choose where to install TarmacWT." "Выберите папку для TarmacWT."
!insertmacro TwTranslation FolderHint "This folder holds the app. Your skins stay in War Thunder’s UserSkins folder." "Здесь будет установлена программа. Камуфляжи останутся в папке UserSkins игры."
!insertmacro TwTranslation Installing "Installing TarmacWT" "Установка TarmacWT"
!insertmacro TwTranslation Wait "Please wait while setup copies the application files." "Дождитесь завершения копирования файлов."
!insertmacro TwTranslation Ready "TarmacWT is ready" "TarmacWT установлен"
!insertmacro TwTranslation After "Open TarmacWT to browse skins or edit a cockpit." "Откройте TarmacWT для выбора камуфляжей или редактирования кабины."
!insertmacro TwTranslation Open "Open TarmacWT" "Запустить TarmacWT"
!insertmacro TwTranslation Shortcut "Create a desktop shortcut" "Создать ярлык на рабочем столе"
!insertmacro TwTranslation Update "Update TarmacWT" "Обновление TarmacWT"
!insertmacro TwTranslation UpdateAction "Update" "Обновить"
!insertmacro TwTranslation UpdateInfo "Setup will replace the previous version in the same folder." "Новая версия заменит предыдущую в той же папке."
!insertmacro TwTranslation Preserve "Your settings and War Thunder skins stay in place." "Настройки и камуфляжи War Thunder сохранятся."
!insertmacro TwTranslation Current "Installed version" "Установленная версия"
!insertmacro TwTranslation Target "New version" "Новая версия"
!insertmacro TwTranslation Maintain "Manage TarmacWT" "Управление TarmacWT"
!insertmacro TwTranslation Repair "Repair TarmacWT" "Восстановить TarmacWT"
!insertmacro TwTranslation Restore "Replace missing or damaged application files." "Заменить отсутствующие и повреждённые файлы программы."
!insertmacro TwTranslation Remove "Uninstall TarmacWT" "Удалить TarmacWT"
!insertmacro TwTranslation RemoveInfo "Open the uninstaller to review what will be removed." "Открыть мастер удаления и проверить параметры."
!insertmacro TwTranslation Previous "Install an older version" "Установка старой версии"
!insertmacro TwTranslation Replace "Remove the newer version first" "Сначала удалить новую версию"
!insertmacro TwTranslation Overwrite "Install over the newer version" "Установить поверх новой версии"
!insertmacro TwTranslation NewerInstalled "A newer version is installed. Close setup to keep it." "Новая версия уже установлена. Закройте установщик, чтобы оставить её."
!insertmacro TwTranslation Wix "Setup needs to remove the previous Windows Installer package before continuing." "Для продолжения потребуется удалить предыдущую версию в формате MSI."

Var TwHeading
Var TwBody
Var TwStrong
Var TwSmall
Var TwNext
Var TwBack
Var TwImage
Var TwBitmap
Var TwLabel


; A user may already have another app or a custom shortcut using either name.
!macro TwMigrateLink folder
  !insertmacro IsShortcutTarget "${folder}\${LEGACYNAME}.lnk" "$INSTDIR\$OldMainBinaryName"
  Pop $0
  ${If} $0 = 1
  ${AndIfNot} ${FileExists} "${folder}\${PRODUCTNAME}.lnk"
    Rename "${folder}\${LEGACYNAME}.lnk" "${folder}\${PRODUCTNAME}.lnk"
  ${EndIf}
!macroend
