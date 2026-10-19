@echo off
rem Rebuilds web/model/head_rigged.glb from the rig script (reads mouth_rig.json and face_overrides.json). About 1 minute.
"C:\Program Files\Blender Foundation\Blender 4.3\blender.exe" -b -P "%~dp0rig_v5.py" > "%TEMP%\rig_build.log" 2>&1
echo Done. Log: %TEMP%\rig_build.log
