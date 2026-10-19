# Blender MCP en este proyecto

Instalado: addon `ahujasid/blender-mcp` (tools/blender-mcp/addon.py, no versionado), `uv` (winget, astral-sh.uv), Python 3.12 de uv en C:/tools/uvpython y el servidor MCP declarado en `.mcp.json`.

Uso:
1. Ejecuta `tools\blender-mcp\abrir_blender.cmd`: abre Blender con la escena y arranca el servidor del addon en localhost:9876.
2. Reinicia la sesion de Claude Code para que cargue el servidor MCP `blender` (se pide aprobar `.mcp.json` la primera vez).
3. Sin reiniciar tambien se puede mandar codigo al Blender abierto: `node tools/blender-mcp/bl.js info` o `node tools/blender-mcp/bl.js file script.py`.

Si hay que reinstalar el addon: `curl -L -o tools/blender-mcp/addon.py https://raw.githubusercontent.com/ahujasid/blender-mcp/main/addon.py` y `blender -b -P` con `bpy.ops.preferences.addon_install(filepath=...)` + `addon_enable(module="addon")` + `wm.save_userpref()`.
