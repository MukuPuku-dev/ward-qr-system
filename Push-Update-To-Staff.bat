@echo off
title Push Updates to All Staff PCs
cd /d "%~dp0"
echo Committing and pushing latest code updates (data/ and secrets are ignored)...
git add -A
git commit -m "Update Ward QR System"
git push
echo.
echo Done! Staff PCs will automatically get this update next time they start Start-Office-QR-System.bat.
pause
