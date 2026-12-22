@echo off
title Citizenship QR & AI Auto-Print System
cd /d "%~dp0"

echo ============================================================
echo   Ward 2 Digital QR System - Checking for Updates...
echo ============================================================

if exist ".git" (
  where git >nul 2>nul
  if %errorlevel%==0 (
    git pull --ff-only
  )
)

if not exist "node_modules" (
  echo Installing dependencies for first run...
  call npm install --omit=dev
)

echo Starting Office Citizenship QR & AI Auto-Print System...
start "" http://localhost:3847
node server.js
pause
