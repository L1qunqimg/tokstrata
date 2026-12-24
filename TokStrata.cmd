@echo off
rem Double-click to open TokStrata. Installs dependencies on first run.
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=
if not exist "node_modules\electron" call npm install || goto :fail
if not exist "node_modules\electron\dist\electron.exe" node "node_modules\electron\install.js" || goto :fail
start "" "node_modules\electron\dist\electron.exe" . %*
exit /b 0
:fail
echo Setup failed. Please check that Node.js 22.15+ is installed.
pause
exit /b 1
