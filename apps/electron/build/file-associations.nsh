; Use the installer shell context for the shortcut and its normal uninstall handling.
!macro customPageAfterChangeDir
  Var mbDesktopChoice
  Var mbDesktopBox
  Page custom mbDesktopPage
  Function mbDesktopChanged
    Pop $0
    ${NSD_GetState} $mbDesktopBox $mbDesktopChoice
  FunctionEnd

  Function mbDesktopPage
    ${If} ${isUpdated}
    ${OrIf} ${isNoDesktopShortcut}
      Abort
    ${EndIf}
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${If} $LANGUAGE == 2052
      !insertmacro MUI_HEADER_TEXT "快捷方式" "选择是否在桌面上创建 MediaBuds 快捷方式。"
      StrCpy $1 "创建桌面快捷方式"
    ${ElseIf} $LANGUAGE == 1028
      !insertmacro MUI_HEADER_TEXT "捷徑" "選擇是否在桌面建立 MediaBuds 捷徑。"
      StrCpy $1 "建立桌面捷徑"
    ${Else}
      !insertmacro MUI_HEADER_TEXT "Shortcuts" "Choose how you want to launch MediaBuds."
      StrCpy $1 "Create a desktop shortcut"
    ${EndIf}
    ${NSD_CreateCheckbox} 0 8u 100% 16u "$1"
    Pop $mbDesktopBox
    ${NSD_SetState} $mbDesktopBox $mbDesktopChoice
    ${NSD_OnClick} $mbDesktopBox mbDesktopChanged
    nsDialogs::Show
  FunctionEnd
!macroend

!macro customInit
  StrCpy $mbDesktopChoice ${BST_CHECKED}
  ${If} ${isNoDesktopShortcut}
    StrCpy $mbDesktopChoice ${BST_UNCHECKED}
  ${EndIf}
  ; electron-builder checks this condition in addDesktopLink after the wizard.
  !define /redef isNoDesktopShortcut "$mbDesktopChoice == 0"
!macroend

; Register MediaBuds as an available media player without replacing the user's defaults.
!macro MediaBudsAssociation EXT DESCRIPTION
  WriteRegStr SHELL_CONTEXT "Software\Classes\MediaBuds.${EXT}" "" "${DESCRIPTION}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\MediaBuds.${EXT}\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\MediaBuds.${EXT}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "MediaBuds.${EXT}"
  WriteRegStr SHELL_CONTEXT "Software\MediaBuds\Capabilities\FileAssociations" ".${EXT}" "MediaBuds.${EXT}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\MediaBuds.exe\SupportedTypes" ".${EXT}" ""
!macroend

!macro MediaBudsUnassociation EXT DESCRIPTION
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "MediaBuds.${EXT}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\MediaBuds.${EXT}"
!macroend

!macro MediaBudsAllAssociations OP
  !insertmacro ${OP} "mp3" "MP3 audio"
  !insertmacro ${OP} "m4a" "M4A audio"
  !insertmacro ${OP} "aac" "AAC audio"
  !insertmacro ${OP} "wav" "WAV audio"
  !insertmacro ${OP} "flac" "FLAC audio"
  !insertmacro ${OP} "ogg" "Ogg audio"
  !insertmacro ${OP} "opus" "Opus audio"
  !insertmacro ${OP} "wma" "WMA audio"
  !insertmacro ${OP} "aiff" "AIFF audio"
  !insertmacro ${OP} "weba" "WebM audio"
  !insertmacro ${OP} "mp4" "MP4 video"
  !insertmacro ${OP} "m4v" "M4V video"
  !insertmacro ${OP} "mov" "MOV video"
  !insertmacro ${OP} "webm" "WebM video"
  !insertmacro ${OP} "mkv" "Matroska video"
  !insertmacro ${OP} "avi" "AVI video"
  !insertmacro ${OP} "wmv" "WMV video"
  !insertmacro ${OP} "flv" "FLV video"
  !insertmacro ${OP} "mpeg" "MPEG video"
  !insertmacro ${OP} "mpg" "MPEG video"
  !insertmacro ${OP} "3gp" "3GP video"
  !insertmacro ${OP} "jpg" "JPEG image"
  !insertmacro ${OP} "jpeg" "JPEG image"
  !insertmacro ${OP} "png" "PNG image"
  !insertmacro ${OP} "gif" "GIF image"
  !insertmacro ${OP} "webp" "WebP image"
  !insertmacro ${OP} "bmp" "BMP image"
  !insertmacro ${OP} "avif" "AVIF image"
!macroend

!macro customInstall
  FileOpen $0 "$INSTDIR\resources\mediabuds-install-scope" w
  FileWrite $0 "$installMode"
  FileClose $0
  WriteRegStr SHELL_CONTEXT "Software\MediaBuds\Capabilities" "ApplicationName" "MediaBuds"
  WriteRegStr SHELL_CONTEXT "Software\MediaBuds\Capabilities" "ApplicationDescription" "MediaBuds local media player"
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "MediaBuds" "Software\MediaBuds\Capabilities"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\MediaBuds.exe\shell\open\command" "" '"$appExe" "%1"'
  !insertmacro MediaBudsAllAssociations MediaBudsAssociation
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

!macro customUnInstall
  ; Upgrade runs the uninstaller before installing the new version.
  !insertmacro MediaBudsAllAssociations MediaBudsUnassociation
  DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "MediaBuds"
  DeleteRegKey SHELL_CONTEXT "Software\MediaBuds\Capabilities"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Applications\MediaBuds.exe"
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend
