@echo off
rem Arranca geojson.io local en http://localhost:5173
cd /d "%~dp0..\tools\geojson.io" || (echo Ejecuta antes scripts\setup-geojsonio.cmd & exit /b 1)
call npm run dev -- --host 127.0.0.1
