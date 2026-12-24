Unicode true
RequestExecutionLevel user
!include "MUI2.nsh"
Name "InfamousGTA6 Editor"
OutFile "release\InfamousGTA6-Editor-Setup-x64.exe"
BrandingText "InfamousGTA6 Editor 1.0.16  •  Desktop edition"
InstallDir "$LOCALAPPDATA\Programs\InfamousGTA6 Editor"
SetCompressor /SOLID lzma
SetCompressorDictSize 32
VIProductVersion "1.0.16.0"
VIAddVersionKey "ProductName" "InfamousGTA6 Editor"
VIAddVersionKey "CompanyName" "Infamous"
VIAddVersionKey "FileDescription" "InfamousGTA6 Editor Setup"
VIAddVersionKey "LegalCopyright" "InfamousGTA6 contributors and upstream authors"
VIAddVersionKey "FileVersion" "1.0.16.0"
VIAddVersionKey "ProductVersion" "1.0.16"
!define MUI_ICON "src\infamous.ico"
!define MUI_UNICON "src\infamous.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "InfamousGTA6 Editor"
!define MUI_WELCOMEPAGE_TEXT "Install the 64-bit editor for your Windows account. The GTA VI editor and local vault run on this PC.$\r$\n$\r$\nConsole operations require a compatible PS5. Remote jobs require your own GarlicSaves authorization. Back up your saves before returning any changes.$\r$\n$\r$\nClose any previous copy of the editor before installing."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\InfamousGTA6 Editor.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch InfamousGTA6 Editor"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section "Desktop editor" SEC_MAIN
 SetShellVarContext current
 nsExec::ExecToStack 'taskkill /F /IM "InfamousGTA6 Editor.exe" /T'
 Pop $0
 Pop $1
 Sleep 800
 SetOutPath "$INSTDIR"
 File /r "build\win\*"
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 CreateShortcut "$DESKTOP\InfamousGTA6 Editor.lnk" "$INSTDIR\InfamousGTA6 Editor.exe"
 CreateShortcut "$SMPROGRAMS\InfamousGTA6 Editor.lnk" "$INSTDIR\InfamousGTA6 Editor.exe"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfamousGTA6" "DisplayName" "InfamousGTA6 Editor"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfamousGTA6" "DisplayVersion" "1.0.16"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfamousGTA6" "DisplayIcon" "$INSTDIR\InfamousGTA6 Editor.exe"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfamousGTA6" "UninstallString" '"$INSTDIR\Uninstall.exe"'
 IfSilent 0 +2
  Exec '"$INSTDIR\InfamousGTA6 Editor.exe"'
SectionEnd
Section "Uninstall"
 SetShellVarContext current
 nsExec::ExecToStack 'taskkill /F /IM "InfamousGTA6 Editor.exe" /T'
 Pop $0
 Pop $1
 Sleep 800
 !include "build\uninstall.nsh"
 Delete "$DESKTOP\InfamousGTA6 Editor.lnk"
 Delete "$SMPROGRAMS\InfamousGTA6 Editor.lnk"
 DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfamousGTA6"
 Delete "$INSTDIR\Uninstall.exe"
 RMDir "$INSTDIR"
SectionEnd

