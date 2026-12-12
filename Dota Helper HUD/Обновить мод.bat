@echo off
rem Dota Helper HUD: mod update from GitHub. All logic is in update.ps1 next to this file.
rem It runs from the TEMP folder so that this folder can be updated, and the last line
rem is a single command, so cmd never reads this file again after update.ps1 replaces it.
cd /d "%TEMP%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1" %* & exit /b
