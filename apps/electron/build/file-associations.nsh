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
