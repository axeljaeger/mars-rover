"""Procedural ore harvester ("Sammler") for the Mars-Rover education project.

Units: metres, Blender Z-up, +X = forward. Run with the bpy venv:
  python harvester.py <outdir>
Writes harvester.glb plus turnaround renders.
"""
import math
import sys
import os
import random

import bpy
import bmesh
from mathutils import Vector, Matrix

OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/harv/out"
os.makedirs(OUT, exist_ok=True)
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------------------------------------------------------------- materials
def mat(name, color, metallic=0.0, rough=0.5, emission=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = metallic
    p.inputs["Roughness"].default_value = rough
    if emission:
        p.inputs["Emission Color"].default_value = (*emission, 1)
        p.inputs["Emission Strength"].default_value = 6.0
    return m

M = {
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
}

root = bpy.data.objects.new("Harvester", None)
scene.collection.objects.link(root)
parts = []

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

def box(name, x0, x1, y0, y1, z0, z1, material, bevel=0.03):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.name = name
    y0, y1 = min(y0, y1), max(y0, y1)
    o.location = ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    o.scale = (x1 - x0, y1 - y0, z1 - z0)
    bpy.ops.object.transform_apply(scale=True)
    return finish(o, material, bevel)

def bar(name, p1, p2, t, material, y=None, bevel=0.02):
    """Rectangular beam between two points in the XZ plane at lateral position y."""
    p1, p2 = Vector(p1), Vector(p2)
    d = p2 - p1
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.name = name
    o.scale = (d.length + t, t * 0.8, t)
    bpy.ops.object.transform_apply(scale=True)
    o.rotation_euler = (0, -math.atan2(d.z, d.x), 0)
    o.location = (p1 + p2) / 2
    return finish(o, material, bevel)

def cyl(name, r, depth, loc, rot, material, verts=24, bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, vertices=verts, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    return finish(o, material, bevel)

# ---------------------------------------------------------------- dimensions
WR, WW = 0.55, 0.42            # wheel radius / width
WY = 1.38                      # wheel centre lateral offset
WX = {"front": 2.0, "mid": 0.25, "rear": -1.6}
BAR_Y = 1.0
BODY = dict(x0=-2.0, x1=1.5, y=0.86, z0=0.98, z1=1.78)

# ---------------------------------------------------------------- body
box("Body", BODY["x0"], BODY["x1"], -BODY["y"], BODY["y"], BODY["z0"], BODY["z1"], M["hull"], 0.06)
box("BellyPan", -1.8, 1.35, -0.7, 0.7, 0.86, 0.99, M["graphite"], 0.02)
for side in (-1, 1):
    for i, (a, b) in enumerate([(-1.8, -0.65), (-0.55, 0.45), (0.55, 1.35)]):
        box(f"Foil_{side}_{i}", a, b, side * BODY["y"] - 0.015, side * BODY["y"] + 0.015, 1.08, 1.62, M["gold"], 0.008)
    box(f"Stripe_{side}", -1.95, 1.45, side * (BODY["y"] + 0.005) - 0.012, side * (BODY["y"] + 0.005) + 0.012, 1.66, 1.72, M["accent"], 0.0)
    for x in (-0.6, 0.5):
        box(f"Seam_body_{x}_{side}", x - 0.012, x + 0.012, side * 0.862, side * 0.872, 1.0, 1.76, M["graphite"], 0.0)

# ---------------------------------------------------------------- ore bin (tapered, open top), centred over the bogies
BIN = dict(x0=-1.3, x1=1.05, zb=1.78, zt=2.78, yb=1.02, yt=1.28)
def ore_bin():
    x0, x1, zb, zt, yb, yt = BIN["x0"], BIN["x1"], BIN["zb"], BIN["zt"], BIN["yb"], BIN["yt"]
    bm = bmesh.new()
    v = [bm.verts.new(p) for p in [
        (x0, -yb, zb), (x1, -yb, zb), (x1, yb, zb), (x0, yb, zb),
        (x0 - 0.08, -yt, zt), (x1 + 0.08, -yt, zt), (x1 + 0.08, yt, zt), (x0 - 0.08, yt, zt)]]
    for f in [(0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]:
        bm.faces.new([v[i] for i in f])
    me = bpy.data.meshes.new("OreBin")
    bm.to_mesh(me)
    o = bpy.data.objects.new("OreBin", me)
    scene.collection.objects.link(o)
    s = o.modifiers.new("Solid", "SOLIDIFY")
    s.thickness = 0.07
    s.offset = -1
    finish(o, M["graphite"], 0.02)
    for i, x in enumerate([-0.9, -0.3, 0.3, 0.85]):
        for side in (-1, 1):
            bar(f"BinRib_{i}_{side}", (x, 0, 1.82), (x, 0, 2.74), 0.09, M["graphite"])
            parts[-1].location.y = side * 1.18
            parts[-1].rotation_euler.x = side * -0.25
    for name, a in [("LipL", (x0 - 0.12, x1 + 0.12, -yt - 0.05, -yt + 0.06)), ("LipR", (x0 - 0.12, x1 + 0.12, yt - 0.06, yt + 0.05)),
                    ("LipB", (x0 - 0.14, x0 - 0.02, -yt, yt)), ("LipF", (x1 + 0.02, x1 + 0.14, -yt, yt))]:
        box(name, a[0], a[1], a[2], a[3], zt - 0.03, zt + 0.06, M["hull"], 0.015)
    # side-dump hinges: the bin tips sideways at the refinery
    for x in (-0.9, 0.7):
        cyl(f"DumpHinge_{x}", 0.07, 0.3, (x, -1.0, 1.82), (0, math.pi / 2, 0), M["graphite"], 12)
    bar("DumpRam", (0.0, 0, 1.0), (0.0, 0, 1.75), 0.1, M["graphite"]).location.y = 0.95

ore_bin()

def ore_fill(level=2.5):
    cx = (BIN["x0"] + BIN["x1"]) / 2
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=40, y_subdivisions=24, size=1, location=(cx, 0, level))
    o = bpy.context.object
    o.name = "OreFill"
    o.scale = (BIN["x1"] - BIN["x0"] + 0.05, 2.2, 1)
    bpy.ops.object.transform_apply(scale=True)
    for v in o.data.vertices:
        x, y = v.co.x, v.co.y
        heap = 0.24 * math.exp(-((x - 0.45) ** 2) / 0.5 - (y ** 2) / 0.5)   # heap under the elevator discharge
        v.co.z += heap + random.uniform(-0.03, 0.03)
    finish(o, M["ore"])
    for i in range(22):
        r = random.uniform(0.06, 0.14)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r,
            location=(random.uniform(BIN["x0"] + 0.2, BIN["x1"] - 0.2), random.uniform(-0.9, 0.9), level + 0.08 + random.uniform(0, 0.14)))
        rock = bpy.context.object
        rock.name = f"Ore_{i}"
        rock.scale = (1, random.uniform(0.6, 1), random.uniform(0.5, 0.8))
        rock.rotation_euler = (random.random() * 3, random.random() * 3, random.random() * 3)
        finish(rock, M["ore"])

ore_fill()

# ---------------------------------------------------------------- rear sensor / power module (no cab: the robot is autonomous)
box("RearModule", -2.05, -1.45, -0.82, 0.82, 1.78, 2.62, M["hull"], 0.07)
box("Solar", -2.0, -1.5, -0.76, 0.76, 2.62, 2.66, M["solar"], 0.01)
box("RearVisor", -2.1, -2.0, -0.6, 0.6, 2.2, 2.42, M["glass"], 0.02)
for side in (-1, 1):
    for i in range(4):
        box(f"Vent_{side}_{i}", -1.95 + i * 0.1, -1.9 + i * 0.1, side * 0.82, side * 0.835, 1.95, 2.35, M["graphite"], 0.0)
    box(f"TailLamp_{side}", -2.08, -2.03, side * 0.6 - 0.1, side * 0.6 + 0.1, 1.45, 1.55, M["accent"], 0.01)
# lidar mast at the rear, well clear of the material flow
MX, MY = -1.75, 0.0
cyl("Mast", 0.055, 0.85, (MX, MY, 2.66 + 0.425), (0, 0, 0), M["graphite"], 12)
cyl("MastCollar", 0.1, 0.06, (MX, MY, 2.69), (0, 0, 0), M["hull"], 16)
cyl("Lidar", 0.15, 0.17, (MX, MY, 3.6), (0, 0, 0), M["graphite"], 24, 0.02)
cyl("LidarRing", 0.155, 0.035, (MX, MY, 3.58), (0, 0, 0), M["accent"], 24)
cyl("LidarCap", 0.12, 0.05, (MX, MY, 3.71), (0, 0, 0), M["hull"], 24, 0.015)
cyl("Antenna", 0.012, 0.6, (-1.6, -0.6, 2.95), (0, -0.12, 0), M["graphite"], 6)

# front sensor bar under the elevator: stereo cameras + lamps
box("SensorBar", 1.5, 1.62, -0.8, 0.8, 1.3, 1.5, M["graphite"], 0.02)
for side in (-1, 1):
    box(f"Lamp_{side}", 1.6, 1.65, side * 0.55 - 0.12, side * 0.55 + 0.12, 1.35, 1.45, M["light"], 0.01)
    cyl(f"StereoCam_{side}", 0.045, 0.06, (1.65, side * 0.22, 1.4), (0, math.pi / 2, 0), M["glass"], 16)
box("FrontBumper", 1.5, 1.6, -0.86, 0.86, 1.0, 1.12, M["graphite"], 0.02)

# ---------------------------------------------------------------- front pickup: cutting edge + inclined chain elevator
# Elevating-scraper principle: the blade loosens regolith, flights on a chain carry it up and drop it into the bin.
def elevator():
    p0 = Vector((3.25, 0, 0.32))   # lower drum
    p1 = Vector((0.55, 0, 3.12))   # upper drum, above the bin
    d = (p1 - p0).normalized()
    nrm = Vector((d.z, 0, -d.x))   # upward normal of the belt plane
    hw = 0.72                      # half width of the belt
    L = (p1 - p0).length
    ang = -math.atan2(d.z, d.x)
    # side frames (deep beams) left and right
    for side in (-1, 1):
        bm_ = bar(f"ElevFrame_{side}", p0 - nrm * 0.05, p1 - nrm * 0.05, 0.34, M["hull"], bevel=0.03)
        bm_.scale.y = 0.08 / (0.34 * 0.8)
        bm_.location.y = side * (hw + 0.08)
        box_ = bar(f"ElevGuard_{side}", p0 + nrm * 0.28 + d * 0.3, p1 + nrm * 0.28, 0.06, M["accent"], bevel=0.005)
        box_.location.y = side * (hw + 0.08)
    # belt (upper and return run)
    for nm, off in (("BeltTop", 0.12), ("BeltReturn", -0.18)):
        b_ = bar(nm, p0 + nrm * off, p1 + nrm * off, 0.03, M["rubber"], bevel=0.0)
        b_.scale.y = (2 * hw) / (0.03 * 0.8)
    # flights (cross slats) on the upper run
    n = 13
    for i in range(n):
        t = (i + 0.5) / n
        c = p0 + (p1 - p0) * t + nrm * 0.2
        bpy.ops.mesh.primitive_cube_add(size=1)
        f = bpy.context.object
        f.name = f"Flight_{i}"
        f.scale = (0.04, 2 * hw - 0.06, 0.16)
        bpy.ops.object.transform_apply(scale=True)
        f.rotation_euler = (0, ang, 0)
        f.location = c
        finish(f, M["steel"], 0.005)
    # drums
    for nm, p in (("DrumLow", p0), ("DrumHigh", p1)):
        cyl(nm, 0.17, 2 * hw + 0.1, tuple(p - nrm * 0.03), (math.pi / 2, 0, 0), M["graphite"], 24, 0.01)
    cyl("DriveMotor", 0.16, 0.3, (p1.x, hw + 0.3, p1.z - 0.03), (math.pi / 2, 0, 0), M["hull"], 20, 0.02)
    # discharge chute over the bin
    ch = bar("Chute", p1 + Vector((-0.05, 0, -0.2)), p1 + Vector((-0.5, 0, -0.45)), 0.04, M["graphite"], bevel=0.005)
    ch.scale.y = (2 * hw) / (0.04 * 0.8)
    # struts from the body to the elevator frame
    for side in (-1, 1):
        y = side * (hw + 0.08)
        bar(f"Strut_{side}", (1.3, 0, 1.75), tuple(p0 + (p1 - p0) * 0.42 - nrm * 0.15), 0.1, M["graphite"]).location.y = y
        bar(f"LiftCyl_{side}", (1.45, 0, 1.05), tuple(p0 + (p1 - p0) * 0.2 - nrm * 0.15), 0.08, M["graphite"]).location.y = y
    # cutting blade with teeth and funnel wings
    xb, zb = p0.x + 0.05, 0.1
    blade = bar("Blade", (xb - 0.25, 0, zb + 0.18), (xb + 0.25, 0, zb), 0.05, M["graphite"], bevel=0.005)
    blade.scale.y = (2 * hw + 0.5) / (0.05 * 0.8)
    box("BladeEdge", xb + 0.18, xb + 0.28, -hw - 0.25, hw + 0.25, zb - 0.03, zb + 0.03, M["accent"], 0.005)
    n = 9
    for i in range(n):
        y = -hw - 0.15 + i * (2 * hw + 0.3) / (n - 1)
        bm = bmesh.new()
        xf = xb + 0.28
        v = [bm.verts.new(q) for q in [(xf, y - 0.06, zb - 0.03), (xf, y + 0.06, zb - 0.03), (xf, y + 0.06, zb + 0.03),
                                        (xf, y - 0.06, zb + 0.03), (xf + 0.18, y, zb - 0.01)]]
        for fc in [(0, 1, 2, 3), (0, 4, 1), (1, 4, 2), (2, 4, 3), (3, 4, 0)]:
            bm.faces.new([v[k] for k in fc])
        me = bpy.data.meshes.new(f"Tooth_{i}")
        bm.to_mesh(me)
        o = bpy.data.objects.new(f"Tooth_{i}", me)
        scene.collection.objects.link(o)
        finish(o, M["graphite"])
    for side in (-1, 1):
        bm = bmesh.new()
        pts = [(xb + 0.28, zb), (xb - 0.5, zb + 0.5), (xb - 0.5, zb + 0.9), (xb + 0.1, zb + 0.55)]
        vs = [bm.verts.new((x, side * (hw + 0.25), z)) for x, z in pts]
        bm.faces.new(vs)
        me = bpy.data.meshes.new(f"Wing_{side}")
        bm.to_mesh(me)
        o = bpy.data.objects.new(f"Wing_{side}", me)
        scene.collection.objects.link(o)
        s = o.modifiers.new("Solid", "SOLIDIFY")
        s.thickness = 0.05
        finish(o, M["graphite"], 0.01)

elevator()

# ---------------------------------------------------------------- wheels
def wheel(name, x, side):
    y = side * WY
    cyl(f"{name}_Tyre", WR, WW, (x, y, WR), (math.pi / 2, 0, 0), M["rubber"], 32, 0.04)
    cyl(f"{name}_Hub", WR * 0.62, WW + 0.03, (x, y, WR), (math.pi / 2, 0, 0), M["graphite"], 24, 0.03)
    cyl(f"{name}_HubRing", WR * 0.4, WW + 0.06, (x, y, WR), (math.pi / 2, 0, 0), M["hull"], 24, 0.02)
    cyl(f"{name}_Cap", WR * 0.2, WW + 0.1, (x, y, WR), (math.pi / 2, 0, 0), M["graphite"], 16, 0.01)
    # grousers (tread chevrons) around the rim
    n = 24
    for i in range(n):
        a = 2 * math.pi * i / n
        bpy.ops.mesh.primitive_cube_add(size=1)
        g = bpy.context.object
        g.name = f"{name}_Grouser_{i}"
        g.scale = (0.045, WW * 0.9, 0.03)
        bpy.ops.object.transform_apply(scale=True)
        g.rotation_euler = (0, -a, 0)
        g.location = (x + math.cos(a) * (WR + 0.005), y, WR + math.sin(a) * (WR + 0.005))
        finish(g, M["rubber"], 0.01)
    # axle stub to the suspension beam
    cyl(f"{name}_Axle", 0.07, abs(WY - BAR_Y), (x, side * (WY + BAR_Y) / 2 - side * 0.05, WR), (math.pi / 2, 0, 0), M["graphite"], 12)

for side in (-1, 1):
    for k, x in WX.items():
        wheel(f"Wheel_{k}_{'L' if side > 0 else 'R'}", x, side)

# ---------------------------------------------------------------- rocker-bogie suspension
ROCKER_PIVOT = (0.55, 1.12)
BOGIE_PIVOT = (-0.7, 0.98)
for side in (-1, 1):
    y = side * BAR_Y
    s = "L" if side > 0 else "R"
    # rocker: front wheel -> body pivot -> bogie pivot
    bar(f"Rocker_front_{s}", (WX["front"], 0, WR), ROCKER_PIVOT[0:1] + (0, ROCKER_PIVOT[1]), 0.16, M["hull"]).location.y = y
    bar(f"Rocker_rear_{s}", (ROCKER_PIVOT[0], 0, ROCKER_PIVOT[1]), (BOGIE_PIVOT[0], 0, BOGIE_PIVOT[1]), 0.16, M["hull"]).location.y = y
    # bogie: mid wheel <-> rear wheel via bogie pivot
    bar(f"Bogie_a_{s}", (WX["mid"], 0, WR), (BOGIE_PIVOT[0], 0, BOGIE_PIVOT[1] - 0.05), 0.14, M["hull"]).location.y = y
    bar(f"Bogie_b_{s}", (BOGIE_PIVOT[0], 0, BOGIE_PIVOT[1] - 0.05), (WX["rear"], 0, WR), 0.14, M["hull"]).location.y = y
    for nm, (px, pz) in [("RockerPivot", ROCKER_PIVOT), ("BogiePivot", BOGIE_PIVOT)]:
        cyl(f"{nm}_{s}", 0.12, 0.3, (px, y, pz), (math.pi / 2, 0, 0), M["graphite"], 16, 0.015)
    # differential mount between body and rocker pivot
    box(f"PivotMount_{s}", ROCKER_PIVOT[0] - 0.18, ROCKER_PIVOT[0] + 0.18, side * 0.84, side * 0.98,
        1.02, 1.3, M["graphite"], 0.01)
# differential bar across the top rear deck
box("DiffBar", 0.42, 0.66, -1.05, 1.05, 1.8, 1.88, M["graphite"], 0.015)

# ---------------------------------------------------------------- apply modifiers and export
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()
tris = 0
for o in parts:
    ev = o.evaluated_get(deps)
    me = ev.to_mesh()
    tris += sum(len(p.vertices) - 2 for p in me.polygons)
    ev.to_mesh_clear()
print("PARTS", len(parts), "TRIS", tris)

bpy.ops.object.select_all(action="DESELECT")
for o in parts:
    o.select_set(True)
root.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "harvester.glb"), export_format="GLB",
                          use_selection=True, export_apply=True, export_yup=True)

# ---------------------------------------------------------------- render scene
def ground():
    bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, 0))
    g = bpy.context.object
    m = bpy.data.materials.new("Ground")
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Roughness"].default_value = 0.95
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.2
    noise.inputs["Detail"].default_value = 8
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.34, 0.14, 0.06, 1)
    ramp.color_ramp.elements[1].color = (0.55, 0.30, 0.15, 1)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], p.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.25
    noise2 = nt.nodes.new("ShaderNodeTexNoise")
    noise2.inputs["Scale"].default_value = 18
    nt.links.new(noise2.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], p.inputs["Normal"])
    g.data.materials.append(m)

ground()

sun = bpy.data.lights.new("Sun", "SUN")
sun.energy = 4.2
sun.angle = math.radians(1.5)
sun.color = (1.0, 0.93, 0.84)
so = bpy.data.objects.new("Sun", sun)
scene.collection.objects.link(so)
so.rotation_euler = (math.radians(62), 0, math.radians(-35))

world = bpy.data.worlds.new("World")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = (0.62, 0.45, 0.36, 1)
bg.inputs["Strength"].default_value = 0.55

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = int(os.environ.get("SAMPLES", "48"))
scene.cycles.use_denoising = True
scene.render.resolution_x = 960
scene.render.resolution_y = 720
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"

cam_data = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
target = Vector((0.5, 0, 1.5))

def shoot(name, pos, lens=50, ortho=None, tgt=target):
    cam.location = Vector(pos)
    d = tgt - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    if ortho:
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = ortho
    else:
        cam_data.type = "PERSP"
        cam_data.lens = lens
    scene.render.filepath = os.path.join(OUT, f"{name}.png")
    bpy.ops.render.render(write_still=True)

views = os.environ.get("VIEWS", "game,hero,side,front").split(",")
if "game" in views:
    # RTS camera: ~45 deg pitch, from front-left
    shoot("game", (11.0, 11.0, 13.5), 85, tgt=Vector((0.3, 0, 1.0)))
if "hero" in views:
    shoot("hero", (8.2, -5.4, 2.4), 42, tgt=Vector((0.4, 0, 1.2)))
if "side" in views:
    shoot("side", (0.4, -20, 1.6), ortho=7.6, tgt=Vector((0.4, 0, 1.6)))
if "front" in views:
    shoot("front", (20, 0, 1.6), ortho=5.4, tgt=Vector((0, 0, 1.6)))
print("DONE")
