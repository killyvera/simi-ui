@echo off
rem Lanzador de simi: arranca el visor en http://localhost:8080 y abre el navegador.
rem Uso: doble clic en este archivo (o desde terminal: iniciar.bat --lan para compartir en la red local).
rem Mapa y chat con IA: copia .env.example a .env y pega ahi tu token publico de Mapbox (y, si quieres, la clave de IA).
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js no esta instalado. Descargalo de https://nodejs.org ^(version 18 o superior^) y vuelve a ejecutar este archivo.
  pause
  exit /b 1
)

echo Iniciando simi en http://localhost:8080 ...
echo Para cerrar el servidor, cierra esta ventana o presiona Ctrl+C.
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8080"
node web\serve.js %*
pause
