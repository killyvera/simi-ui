import bpy, math
from mathutils import Vector
SRC = r"C:\code\simiagente-3d\source\head_original.glb"
OUT = r"C:\code\simiagente-3d\renders\preview"
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 32
scene.render.resolution_x = 512
scene.render.resolution_y = 512
world = bpy.data.worlds.new("World"); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.85, 0.85, 0.85, 1); bg.inputs[1].default_value = 1.0
sun_data = bpy.data.lights.new("Sun", type='SUN'); sun_data.energy = 3.0
sun = bpy.data.objects.new("Sun", sun_data); scene.collection.objects.link(sun); sun.rotation_euler = (math.radians(50), 0, math.radians(30))
cam_data = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Cam", cam_data); scene.collection.objects.link(cam); scene.camera = cam
center = Vector((0, 0, 0.44))
for name, d in [("front_minus_y", (0, -1, 0)), ("back_plus_y", (0, 1, 0)), ("side_plus_x", (1, 0, 0)), ("side_minus_x", (-1, 0, 0))]:
    cam.location = center + Vector(d) * 2.6 + Vector((0, 0, 0.1))
    direction = center - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = OUT + "\\" + name + ".png"
    bpy.ops.render.render(write_still=True)
    print("rendered", name)
