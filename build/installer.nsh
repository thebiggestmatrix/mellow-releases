!define BROWSER_KEY "Software\Clients\StartMenuInternet\${PRODUCT_NAME}"
!define BROWSER_LINK "Software\Classes\${PRODUCT_NAME}URL"

!macro customInstall
  StrCpy $R0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  WriteRegStr HKCU "${BROWSER_LINK}" "" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${BROWSER_LINK}" "URL Protocol" ""
  WriteRegStr HKCU "${BROWSER_LINK}\DefaultIcon" "" "$R0,0"
  WriteRegStr HKCU "${BROWSER_LINK}\shell\open\command" "" '"$R0" -- "%1"'
  WriteRegStr HKCU "${BROWSER_KEY}" "" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${BROWSER_KEY}\DefaultIcon" "" "$R0,0"
  WriteRegStr HKCU "${BROWSER_KEY}\shell\open\command" "" '"$R0"'
  WriteRegStr HKCU "${BROWSER_KEY}\Capabilities" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${BROWSER_KEY}\Capabilities" "ApplicationDescription" "A calm, private desktop browser."
  WriteRegStr HKCU "${BROWSER_KEY}\Capabilities" "ApplicationIcon" "$R0,0"
  WriteRegStr HKCU "${BROWSER_KEY}\Capabilities\StartMenu" "StartMenuInternet" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${BROWSER_KEY}\Capabilities\URLAssociations" "http" "${PRODUCT_NAME}URL"
  WriteRegStr HKCU "${BROWSER_KEY}\Capabilities\URLAssociations" "https" "${PRODUCT_NAME}URL"
  WriteRegStr HKCU "Software\RegisteredApplications" "${PRODUCT_NAME}" "${BROWSER_KEY}\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\RegisteredApplications" "${PRODUCT_NAME}"
    DeleteRegKey HKCU "${BROWSER_KEY}"
    DeleteRegKey HKCU "${BROWSER_LINK}"
    RMDir /r "$LOCALAPPDATA\${APP_PACKAGE_NAME}-updater"
    ${GetParameters} $R0
    ClearErrors
    ${GetOptions} $R0 "/S" $R1
    ${if} ${Errors}
      StrCpy $0 "Also delete bookmarks, history, cookies and settings of Mellow?"
      ${if} $LANGUAGE == 1045
        StrCpy $0 "Usunąć także zakładki, historię, ciasteczka i ustawienia Mellow?"
      ${endIf}
      ${if} $LANGUAGE == 1031
        StrCpy $0 "Auch Lesezeichen, Verlauf, Cookies und Einstellungen von Mellow löschen?"
      ${endIf}
      ${if} $LANGUAGE == 3082
        StrCpy $0 "¿Eliminar también los marcadores, el historial, las cookies y los ajustes de Mellow?"
      ${endIf}
      ${if} $LANGUAGE == 1034
        StrCpy $0 "¿Eliminar también los marcadores, el historial, las cookies y los ajustes de Mellow?"
      ${endIf}
      ${if} $LANGUAGE == 1036
        StrCpy $0 "Supprimer aussi les favoris, l’historique, les cookies et les paramètres de Mellow ?"
      ${endIf}
      ${if} $LANGUAGE == 1040
        StrCpy $0 "Eliminare anche preferiti, cronologia, cookie e impostazioni di Mellow?"
      ${endIf}
      ${if} $LANGUAGE == 1046
        StrCpy $0 "Excluir também os favoritos, o histórico, os cookies e as configurações do Mellow?"
      ${endIf}
      ${if} $LANGUAGE == 1049
        StrCpy $0 "Удалить также закладки, историю, файлы cookie и настройки Mellow?"
      ${endIf}
      ${if} $LANGUAGE == 1041
        StrCpy $0 "Mellow のブックマーク、履歴、Cookie、設定も削除しますか？"
      ${endIf}
      ${if} $LANGUAGE == 2052
        StrCpy $0 "是否同时删除 Mellow 的书签、历史记录、Cookie 和设置？"
      ${endIf}
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 $0 IDNO keepData
      RMDir /r "$APPDATA\${PRODUCT_NAME}"
      keepData:
    ${endIf}
  ${endIf}
!macroend
