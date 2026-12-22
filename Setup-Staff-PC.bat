@echo off
title Ward 2 QR System - 1-Click Staff PC Setup
echo ============================================================
echo   Ward 2 Digital QR System - Automatic Staff PC Installer
echo ============================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [1/4] Installing Node.js LTS...
  winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
) else (
  echo [1/4] Node.js is already installed.
)

where git >nul 2>nul
if %errorlevel% neq 0 (
  echo [2/4] Installing Git...
  winget install --id Git.Git -e --accept-source-agreements --accept-package-agreements
) else (
  echo [2/4] Git is already installed.
)

:: Refresh PATH for current window in case Node/Git were just installed
set "PATH=%PATH%;C:\Program Files\nodejs;C:\Program Files\Git\cmd"

set "INSTALL_DIR=%USERPROFILE%\Ward-QR-System"
if exist "%INSTALL_DIR%\.git" (
  echo [3/4] Updating existing Ward-QR-System folder...
  cd /d "%INSTALL_DIR%"
  git pull --ff-only
) else (
  echo [3/4] Downloading Ward 2 QR System from GitHub...
  git clone https://github.com/MukuPuku-dev/ward-qr-system.git "%INSTALL_DIR%"
  cd /d "%INSTALL_DIR%"
)

echo [4/4] Installing app packages...
call npm install --omit=dev

:: Create Desktop shortcut
powershell -NoProfile -Command "$s=(New-Object -COM WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Ward 2 QR System.lnk'); $s.TargetPath='%INSTALL_DIR%\Start-Office-QR-System.bat'; $s.WorkingDirectory='%INSTALL_DIR%'; $s.Save()"

echo.
echo ============================================================
echo   Setup Complete! Desktop shortcut "Ward 2 QR System" created.
echo   Starting the app now...
echo ============================================================
echo.
start "" "%INSTALL_DIR%\Start-Office-QR-System.bat"
pause
