@echo off
chcp 65001 >nul
cd /d "%~dp0"
title PharmaCare - نظام الصيدلية
set "NODE=node"
where node >nul 2>nul
if not errorlevel 1 goto have
if exist "%~dp0node\node.exe" (set "NODE=%~dp0node\node.exe" & goto have)
echo اول مرة فقط: جاري تنزيل Node.js (حوالي دقيقة)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-WebRequest -Uri 'https://nodejs.org/dist/v22.14.0/node-v22.14.0-win-x64.zip' -OutFile '%~dp0node.zip'" || (echo فشل التنزيل. نزّل Node.js يدويًا من nodejs.org ثم أعد المحاولة & pause & exit /b 1)
powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -Force -Path '%~dp0node.zip' -DestinationPath '%~dp0'" || (echo فشل فك الضغط & pause & exit /b 1)
rename "%~dp0node-v22.14.0-win-x64" node
del "%~dp0node.zip"
set "NODE=%~dp0node\node.exe"
:have
echo جاري تجهيز قاعدة البيانات...
"%NODE%" seed.js
start "" http://localhost:3000
echo.
echo PharmaCare يعمل الآن. لا تغلق هذه النافذة أثناء العمل.
echo من أجهزة أخرى على نفس الشبكة افتح الرابط الظاهر بالأسفل.
"%NODE%" server.js
pause
