@echo off
rem Rebuilds web/model/head_rigged.glb from the new head (source/head_nuevo.glb) with scripts/rig_nuevo.py (reads mouth_rig.json). About 1 minute.
rem Set SKIP_RENDER=1 first to skip the expression renders. The previous Tripo-based build is scripts/rig_v5.py (kept for reference).
"C:\Program Files\Blender Foundation\Blender 4.3\blender.exe" -b -P "%~dp0rig_nuevo.py" > "%TEMP%\rig_build.log" 2>&1
echo Done. Log: %TEMP%\rig_build.log
