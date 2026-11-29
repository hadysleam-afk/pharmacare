@echo off
chcp 65001 >nul
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\PharmaCare.lnk"
if exist "%LNK%" (del "%LNK%" & echo تم إيقاف التشغيل التلقائي مع ويندوز. & pause & exit /b 0)
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('%LNK%');$s.TargetPath='%~dp0تشغيل-الصيدلية.bat';$s.WorkingDirectory='%~dp0';$s.Save()"
echo تم تفعيل التشغيل التلقائي: PharmaCare سيبدأ مع ويندوز.
pause
