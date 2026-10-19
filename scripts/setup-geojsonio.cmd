@echo off
rem Instala geojson.io (mapbox/geojson.io, ISC) en tools\geojson.io. Necesita Node.js, git y un token PUBLICO de Mapbox
rem (gratis en https://account.mapbox.com/access-tokens/).
setlocal
cd /d "%~dp0.."
if not exist tools mkdir tools
if not exist tools\geojson.io git clone --depth 1 https://github.com/mapbox/geojson.io.git tools\geojson.io
cd tools\geojson.io
call npm install
if not exist .env (
  set /p TOKEN=Pega tu token publico de Mapbox ^(pk....^): 
  > .env echo VITE_PUBLIC_MAPBOX_TOKEN=%TOKEN%
)
echo Listo. Arranca el mapa con scripts\map.cmd
