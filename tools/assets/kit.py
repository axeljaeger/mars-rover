"""Shared building kit for the Mars-Rover asset scripts (style A: expedition hardware).

Units: metres, Blender Z-up, origin on the ground at the asset's centre.
Every asset script does:  from kit import *;  begin("Name");  ...build...;  finish_asset(outdir, "name", ...)
"""
import math
import os
import random
import sys

import bpy
import bmesh
from mathutils import Vector, Quaternion

# Scale reference in the turnaround renders: the raw harvester export (not the optimised web copy).
HARVESTER_GLB = os.environ.get("HARVESTER_GLB", "/tmp/harv/out/harvester.glb")

M = {}
SCALE_REFS = []
parts = []
root = None
scene = None


# ------------------------------------------------------------------ materials
def mat(name, color, metallic=0.0, rough=0.5, emission=None, strength=6.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = metallic
    p.inputs["Roughness"].default_value = rough
    if emission:
        p.inputs["Emission Color"].default_value = (*emission, 1)
        p.inputs["Emission Strength"].default_value = strength
    return m


def begin(name, seed=7):
    global root, scene
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    random.seed(seed)
    parts.clear()
    M.clear()
    M.update({
        # same palette as the harvester
        "hull": mat("Hull_OffWhite", (0.78, 0.76, 0.71), 0.0, 0.55),
        "graphite": mat("Graphite", (0.06, 0.065, 0.07), 0.7, 0.42),
        "gold": mat("GoldFoil", (0.85, 0.58, 0.22), 1.0, 0.32),
        "rubber": mat("Rubber", (0.025, 0.025, 0.025), 0.0, 0.9),
        "accent": mat("Accent_Orange", (0.85, 0.28, 0.05), 0.0, 0.45),
        "ore": mat("Ore_Hematite", (0.30, 0.07, 0.045), 0.15, 0.85),
        "glass": mat("Glass_Dark", (0.01, 0.012, 0.015), 0.3, 0.08),
        "solar": mat("Solar", (0.02, 0.035, 0.09), 0.6, 0.18),
        "steel": mat("Steel", (0.55, 0.55, 0.56), 1.0, 0.35),
        "light": mat("Light", (1.0, 0.95, 0.85), 0.0, 0.3, emission=(1.0, 0.93, 0.8)),
        # additions for buildings
        "sinter": mat("Sinter_Regolith", (0.36, 0.25, 0.2), 0.0, 0.9),     # sintered regolith slabs
        "scorch": mat("Scorched_Metal", (0.13, 0.1, 0.09), 0.8, 0.55),       # engine bells, heat shield
        "ingot": mat("Steel_Ingot", (0.32, 0.33, 0.35), 1.0, 0.28),
        "beacon": mat("Beacon_Orange", (1.0, 0.35, 0.05), 0.0, 0.3, emission=(1.0, 0.38, 0.06), strength=10.0),
        "status": mat("Status_Green", (0.2, 0.9, 0.5), 0.0, 0.3, emission=(0.25, 1.0, 0.55), strength=5.0),
        "glow": mat("Furnace_Glow", (1.0, 0.45, 0.1), 0.0, 0.4, emission=(1.0, 0.42, 0.08), strength=14.0),
    })
    root = bpy.data.objects.new(name, None)
    scene.collection.objects.link(root)
    return root


# ------------------------------------------------------------------ primitives
def finish(obj, material, bevel=0.0, segments=2):
    obj.data.materials.append(material)
    if bevel > 0:
        b = obj.modifiers.new("Bevel", "BEVEL")
        b.width = bevel
        b.segments = segments
        b.limit_method = "ANGLE"
    obj.parent = root
    parts.append(obj)
    for f in obj.data.polygons:
        f.use_smooth = False
    return obj


def smooth(obj):
    for f in obj.data.polygons:
        f.use_smooth = True
    return obj


def box(name, x0, x1, y0, y1, z0, z1, material, bevel=0.03):
    """Axis-aligned box from extents."""
    x0, x1 = min(x0, x1), max(x0, x1)
    y0, y1 = min(y0, y1), max(y0, y1)
    z0, z1 = min(z0, z1), max(z0, z1)
    return boxc(name, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), material, bevel=bevel)


def boxc(name, center, size, material, rot=(0, 0, 0), bevel=0.03):
    """Box from centre and size, optionally rotated (Euler XYZ, radians)."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    o.rotation_euler = rot
    o.location = center
    return finish(o, material, bevel)


def beam(name, p1, p2, w, h, material, bevel=0.02, roll=0.0):
    """Rectangular beam (w lateral, h 'up') between two 3D points."""
    p1, p2 = Vector(p1), Vector(p2)
    d = p2 - p1
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.name = name
    o.scale = (d.length, w, h)
    bpy.ops.object.transform_apply(scale=True)
    q = Vector((1, 0, 0)).rotation_difference(d.normalized())
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = q @ Quaternion((1, 0, 0), roll)
    o.location = (p1 + p2) / 2
    return finish(o, material, bevel)


def tube(name, p1, p2, r, material, verts=12):
    """Cylinder between two 3D points (pipes, struts)."""
    p1, p2 = Vector(p1), Vector(p2)
    d = p2 - p1
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d.length, vertices=verts)
    o = bpy.context.object
    o.name = name
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    o.location = (p1 + p2) / 2
    return finish(o, material)


def cyl(name, r, depth, loc, rot, material, verts=24, bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, vertices=verts, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    return finish(o, material, bevel)


def cone(name, r1, r2, depth, loc, rot, material, verts=24, bevel=0.0):
    """r1 = bottom radius, r2 = top radius."""
    bpy.ops.mesh.primitive_cone_add(radius1=r1, radius2=r2, depth=depth, vertices=verts, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    return finish(o, material, bevel)


def sphere(name, r, loc, material, seg=24, rings=12, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=seg, ring_count=rings, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    finish(o, material)
    return smooth(o)


def prism(name, poly, z0, z1, material, bevel=0.02):
    """Vertical prism from a 2D polygon (list of (x, y), counter-clockwise)."""
    bm = bmesh.new()
    bot = [bm.verts.new((x, y, z0)) for x, y in poly]
    top = [bm.verts.new((x, y, z1)) for x, y in poly]
    bm.faces.new(list(reversed(bot)))
    bm.faces.new(top)
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([bot[i], bot[j], top[j], top[i]])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return finish(o, material, bevel)


def mesh_from(name, verts, faces, material, bevel=0.0, solidify=0.0):
    bm = bmesh.new()
    v = [bm.verts.new(p) for p in verts]
    for f in faces:
        bm.faces.new([v[i] for i in f])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    if solidify:
        s = o.modifiers.new("Solid", "SOLIDIFY")
        s.thickness = solidify
        s.offset = -1
    return finish(o, material, bevel)


def polar(r, a, z=0.0):
    return (r * math.cos(a), r * math.sin(a), z)


# ------------------------------------------------------------------ export + render
def count_tris():
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    tris = 0
    for o in parts:
        ev = o.evaluated_get(deps)
        me = ev.to_mesh()
        tris += sum(len(p.vertices) - 2 for p in me.polygons)
        ev.to_mesh_clear()
    return tris


def export(path):
    print("PARTS", len(parts), "TRIS", count_tris())
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    root.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True,
                              export_apply=True, export_yup=True)


def ground():
    bpy.ops.mesh.primitive_plane_add(size=300, location=(0, 0, 0))
    g = bpy.context.object
    m = bpy.data.materials.new("Ground")
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Roughness"].default_value = 0.95
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.3
    noise.inputs["Detail"].default_value = 8
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.34, 0.14, 0.06, 1)
    ramp.color_ramp.elements[1].color = (0.55, 0.30, 0.15, 1)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], p.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.25
    noise2 = nt.nodes.new("ShaderNodeTexNoise")
    noise2.inputs["Scale"].default_value = 6
    nt.links.new(noise2.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], p.inputs["Normal"])
    g.data.materials.append(m)


def add_harvester(loc, yaw=0.0, tilt=0.0):
    """Scale reference only: imported into the render scene, never exported."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=HARVESTER_GLB)
    new = [o for o in bpy.data.objects if o not in before]
    SCALE_REFS.extend(new)
    tops = [o for o in new if o.parent is None]
    for t in tops:
        t.location = loc
        t.rotation_mode = "XYZ"
        t.rotation_euler = (tilt, 0, yaw)
    return tops


def render_setup(samples=None, res=(960, 720)):
    ground()
    sun = bpy.data.lights.new("Sun", "SUN")
    sun.energy = 4.2
    sun.angle = math.radians(1.5)
    sun.color = (1.0, 0.93, 0.84)
    so = bpy.data.objects.new("Sun", sun)
    scene.collection.objects.link(so)
    so.rotation_euler = (math.radians(55), 0, math.radians(-35))
    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.62, 0.45, 0.36, 1)
    bg.inputs["Strength"].default_value = 0.55
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples or int(os.environ.get("SAMPLES", "48"))
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.resolution_percentage = int(os.environ.get("PCT", "100"))
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"


def turnaround(out, name, target, size, height):
    """Four views like the harvester sheet: RTS game cam, hero, side (ortho), front (ortho).
    size = largest horizontal extent, height = tallest point (metres)."""
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.clip_end = 1000
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    target = Vector(target)

    def shoot(view, pos, lens=50, ortho=None, tgt=target):
        for o in SCALE_REFS:   # blueprint (ortho) views show the building alone
            o.hide_render = bool(ortho)
        cam.location = Vector(pos)
        d = tgt - cam.location
        cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        if ortho:
            cam_data.type = "ORTHO"
            cam_data.ortho_scale = ortho
        else:
            cam_data.type = "PERSP"
            cam_data.lens = lens
        f = os.path.join(out, f"{name}-{view}.png")
        scene.render.filepath = f
        bpy.ops.render.render(write_still=True)
        return f

    views = os.environ.get("VIEWS", "game,hero,side,front").split(",")
    k = size / 5.5  # harvester was 5.5 m long
    files = []
    if "game" in views:
        files.append(shoot("game", target + Vector((1, 1, 1.23)) * 13.0 * k, 85, tgt=target))
    if "hero" in views:
        files.append(shoot("hero", target + Vector((9.0, -6.2, 1.6 + 0.15 * height / k)) * k, 42, tgt=target))
    ext = max(size, height * 1.33) * 1.2
    if "side" in views:
        files.append(shoot("side", (target.x, -200, height / 2), ortho=ext, tgt=Vector((target.x, 0, height / 2))))
    if "front" in views:
        files.append(shoot("front", (200, target.y, height / 2), ortho=ext, tgt=Vector((0, target.y, height / 2))))
    if len(files) == 4:
        from PIL import Image
        ims = [Image.open(f) for f in files]
        w, h = ims[0].size
        sheet = Image.new("RGB", (2 * w, 2 * h))
        for i, im in enumerate(ims):
            sheet.paste(im.convert("RGB"), ((i % 2) * w, (i // 2) * h))
        sheet.save(os.path.join(out, "turnaround.png"))
        for f in files:
            os.remove(f)


def finish_asset(name, target, size, height, harvesters=()):
    out = sys.argv[1] if len(sys.argv) > 1 else f"/tmp/assets/{name}"
    os.makedirs(out, exist_ok=True)
    export(os.path.join(out, f"{name}.glb"))
    if os.environ.get("NORENDER"):
        return
    render_setup()
    for h in harvesters:
        add_harvester(*h)
    turnaround(out, name, target, size, height)
    print("DONE", out)
