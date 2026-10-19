"""Startup script for Blender: starts the BlenderMCP server (localhost:9876) a moment after Blender has opened its window."""
import bpy

def _start():
    try:
        if not getattr(bpy.context.scene, "blendermcp_server_running", False):
            bpy.ops.blendermcp.start_server()
        print("BlenderMCP: server running on localhost:9876")
    except Exception as e:
        print("BlenderMCP: could not start the server:", e)
    return None

bpy.app.timers.register(_start, first_interval=3.0)
