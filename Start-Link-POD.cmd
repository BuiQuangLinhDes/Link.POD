@echo off
cd /d "%~dp0"
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" >nul 2>nul
if errorlevel 1 (
 echo Cai Node.js 24 tro len tu nodejs.org roi chay lai.
 pause
 exit /b 1
)
node server.mjs
pause
