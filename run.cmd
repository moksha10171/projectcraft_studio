@echo off
rem Sets up and starts ProjectCraft on Windows: double-click run.cmd, or type run.cmd (options: run.cmd --help)
rem Needs Node.js 22 or newer and Python 3.12 to 3.14; it tells you how to install either if it is missing.
setlocal
cd /d "%~dp0"
where node >nul 2>nul || goto nonode
node -e "process.exit(+process.versions.node.split('.')[0] < 22 ? 1 : 0)" || goto nonode
node scripts\run-local.mjs %*
set code=%errorlevel%
if not "%code%"=="0" pause
exit /b %code%
:nonode
echo ProjectCraft needs Node.js 22 or newer.
echo Install it from https://nodejs.org/ or run: winget install OpenJS.NodeJS.LTS
echo Then open a new terminal and run run.cmd again.
pause
exit /b 1
