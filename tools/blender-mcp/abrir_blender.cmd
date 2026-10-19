@echo off
rem Opens Blender with the project scene and starts the BlenderMCP server (localhost:9876), so Claude can drive it.
start "" "C:\Program Files\Blender Foundation\Blender 4.3\blender.exe" "%~dp0..\..\source\dr_simi_v5.blend" --python "%~dp0arrancar.py"
