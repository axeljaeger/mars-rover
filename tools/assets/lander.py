"""Landeschiff "Ankerplatz": the landed starting ship = HQ, charging station and order terminal.

+X: cargo ramp (unit exit).  -Y: charging bay with umbilical arm for the harvester.
Run:  python lander.py <outdir>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa: F401,F403
import kit

begin("Lander_Ankerplatz")

R = 4.5                     # octagon circumradius of the main hull
AP = R * math.cos(math.pi / 8)   # apothem (distance to flat face)
FW = 2 * R * math.sin(math.pi / 8)  # face width
Z0, Z1 = 3.0, 8.0           # main hull bottom/top
OCT = math.pi / 8           # rotate so faces point along the axes

# ------------------------------------------------------------------ hull
cyl("Hull", R, Z1 - Z0, (0, 0, (Z0 + Z1) / 2), (0, 0, OCT), M["hull"], 8, 0.08)
cone("UpperHull", R, 3.0, 2.4, (0, 0, Z1 + 1.2), (0, 0, OCT), M["hull"], 8, 0.06)
cyl("TopDeck", 3.05, 0.35, (0, 0, Z1 + 2.55), (0, 0, OCT), M["graphite"], 8, 0.03)
cyl("HeatShield", R - 0.1, 0.35, (0, 0, Z0 - 0.1), (0, 0, OCT), M["scorch"], 8, 0.03)
cyl("BandUpper", R + 0.03, 0.18, (0, 0, Z1 - 0.35), (0, 0, OCT), M["accent"], 8)
cyl("BandLower", R + 0.03, 0.1, (0, 0, Z0 + 0.35), (0, 0, OCT), M["graphite"], 8)

# face panels: gold foil MLI on the faces that carry no hatch
for i in range(8):
    a = i * math.pi / 4
    deg = round(math.degrees(a)) % 360
    if deg in (0, 270):           # ramp hatch / charging hatch
        continue
    c = polar(AP + 0.02, a, (Z0 + Z1) / 2 - 0.15)
    boxc(f"Foil_{deg}", c, (0.04, FW - 0.6, 3.6), M["gold"], rot=(0, 0, a), bevel=0.01)
    # vertical seam in the middle of each foil panel
    boxc(f"FoilSeam_{deg}", polar(AP + 0.05, a, (Z0 + Z1) / 2 - 0.15), (0.03, 0.05, 3.6), M["graphite"], rot=(0, 0, a), bevel=0)

# ------------------------------------------------------------------ cargo hatch + ramp (+X)
box("HatchFrame", AP - 0.1, AP + 0.12, -1.65, 1.65, Z0 + 0.05, Z0 + 3.4, M["graphite"], 0.04)
box("HatchOpening", AP - 0.2, AP + 0.14, -1.35, 1.35, Z0 + 0.2, Z0 + 3.1, M["glass"], 0.0)
box("HatchLight", AP + 0.1, AP + 0.15, -1.35, 1.35, Z0 + 3.12, Z0 + 3.2, M["light"], 0.0)
RAMP_END = 10.2
rp0, rp1 = (AP + 0.05, 0, Z0 + 0.2), (RAMP_END, 0, 0.08)
beam("Ramp", rp0, rp1, 2.7, 0.16, M["hull"], 0.03)
d = (Vector(rp1) - Vector(rp0))
L = d.length
dn = d.normalized()
up = Vector((-dn.z, 0, dn.x))
for side in (-1, 1):
    a = Vector(rp0) + Vector((0, side * 1.42, 0)) + up * 0.12
    b = Vector(rp1) + Vector((0, side * 1.42, 0)) + up * 0.12
    beam(f"RampRail_{side}", a, b, 0.14, 0.26, M["accent"], 0.02)
    # hydraulic rams that lower the ramp
    tube(f"RampRam_{side}", (AP + 0.3, side * 1.6, Z0 + 2.4), tuple(Vector(rp0) + dn * 3.0 + Vector((0, side * 1.6, 0.1))), 0.09, M["steel"])
    tube(f"RampRamSleeve_{side}", (AP + 0.3, side * 1.6, Z0 + 2.4), tuple(Vector(rp0) + dn * 1.3 + Vector((0, side * 1.6, 0.95))), 0.14, M["graphite"])
n = 11
for i in range(n):
    t = (i + 0.7) / (n + 0.5)
    c = Vector(rp0) + d * t + up * 0.1
    q = Vector((1, 0, 0)).rotation_difference(dn)
    beam(f"RampTread_{i}", c - Vector((0, 1.25, 0)), c + Vector((0, 1.25, 0)), 0.12, 0.06, M["graphite"], 0.0)
box("RampFoot", RAMP_END - 0.3, RAMP_END + 0.2, -1.45, 1.45, 0.0, 0.12, M["graphite"], 0.02)

# ------------------------------------------------------------------ landing legs (diagonals)
for k, a in enumerate([math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4]):
    foot = Vector(polar(7.6, a, 0.35))
    top = Vector(polar(AP + 0.2, a, Z0 + 3.2))
    low = Vector(polar(AP - 0.3, a, Z0 + 0.3))
    knee = Vector(polar(6.6, a, 2.6))
    beam(f"LegMain_{k}", top, knee, 0.42, 0.42, M["hull"], 0.04, roll=0)
    tube(f"LegShock_{k}", knee, foot + Vector((0, 0, 0.25)), 0.16, M["steel"], 16)
    tube(f"LegShockSleeve_{k}", knee, knee + (foot - knee) * 0.45, 0.24, M["graphite"], 16)
    side = Vector(polar(1.0, a + math.pi / 2))
    for s in (-1, 1):
        tube(f"LegStrut_{k}_{s}", low + side * s * 1.0, knee, 0.11, M["graphite"], 10)
    box_c = polar(AP + 0.25, a, Z0 + 3.2)
    boxc(f"LegMount_{k}", box_c, (0.6, 1.2, 0.8), M["graphite"], rot=(0, 0, a), bevel=0.04)
    cyl(f"FootPad_{k}", 0.95, 0.22, tuple(foot - Vector((0, 0, 0.22))), (0, 0, 0), M["graphite"], 24, 0.04)
    cone(f"FootCone_{k}", 0.55, 0.2, 0.3, tuple(foot + Vector((0, 0, 0.05))), (0, 0, 0), M["hull"], 20)
    cyl(f"FootStripe_{k}", 0.97, 0.06, tuple(foot - Vector((0, 0, 0.12))), (0, 0, 0), M["accent"], 24)

# ------------------------------------------------------------------ engines under the hull
for k in range(4):
    a = k * math.pi / 2 + math.pi / 4
    c = polar(1.8, a, Z0 - 1.05)
    cone(f"EngineBell_{k}", 0.85, 0.42, 1.3, c, (0, 0, 0), M["scorch"], 24)
    cyl(f"EngineThroat_{k}", 0.4, 0.35, polar(1.8, a, Z0 - 0.3), (0, 0, 0), M["graphite"], 16)
cone("EngineCentre", 1.1, 0.5, 1.6, (0, 0, Z0 - 1.2), (0, 0, 0), M["scorch"], 28)

# ------------------------------------------------------------------ propellant spheres (sides)
for deg in (90, 180):
    a = math.radians(deg)
    c = Vector(polar(AP + 1.05, a, Z0 + 1.0))
    sphere(f"Tank_{deg}", 1.05, tuple(c), M["gold"])
    cyl(f"TankBand_{deg}", 1.07, 0.12, tuple(c), (0, 0, 0), M["graphite"], 32)
    for s in (-1, 1):
        side = Vector(polar(0.7, a + math.pi / 2))
        tube(f"TankStrut_{deg}_{s}", c + side * s - Vector((0, 0, 0.6)), Vector(polar(AP, a, Z0 + 0.1)) + side * s * 1.2, 0.07, M["graphite"], 8)
    tube(f"TankPipe_{deg}", c + Vector((0, 0, 1.0)), Vector(polar(AP, a, Z0 + 2.8)), 0.08, M["steel"], 8)

# ------------------------------------------------------------------ charging bay (-Y)
CY = -AP
box("ChargeHatch", -1.2, 1.2, CY - 0.12, CY + 0.1, Z0 + 0.6, Z0 + 2.4, M["graphite"], 0.03)
box("ChargeHatchStripe", -1.2, 1.2, CY - 0.14, CY - 0.1, Z0 + 2.45, Z0 + 2.6, M["accent"], 0.0)
# umbilical boom: swings out over the parked harvester
pivot = Vector((0, CY - 0.4, Z0 + 1.8))
tip = Vector((0.45, -10.3, 4.4))
boxc("BoomPivot", tuple(pivot), (0.8, 0.8, 0.9), M["graphite"], bevel=0.05)
beam("Boom", pivot + Vector((0, 0, 0.2)), tip, 0.36, 0.4, M["hull"], 0.03)
beam("BoomStripe", pivot + Vector((0, -0.6, 0.45)), tip + Vector((0, 0.3, 0.22)), 0.38, 0.06, M["accent"], 0.0)
tube("BoomRam", pivot + Vector((0, 0.1, -0.7)), pivot + (tip - pivot) * 0.5, 0.1, M["steel"])
boxc("BoomHead", tuple(tip + Vector((0, 0, -0.1))), (0.6, 0.6, 0.6), M["graphite"], bevel=0.05)
tube("Umbilical", tip + Vector((0, 0, -0.4)), tip + Vector((0, 0, -1.35)), 0.09, M["rubber"], 12)
cyl("ChargePlug", 0.2, 0.3, tuple(tip + Vector((0, 0, -1.5))), (0, 0, 0), M["accent"], 16, 0.02)
cyl("ChargeLamp", 0.12, 0.08, tuple(tip + Vector((0.32, 0, -0.1))), (0, math.pi / 2, 0), M["status"], 12)
# charging pad on the ground (sintered slab + markings)
PY0, PY1 = -11.6, -5.6
box("ChargePad", -3.2, 3.2, PY0, PY1, 0.0, 0.1, M["sinter"], 0.03)
for s in (-1, 1):
    box(f"ChargePadEdge_{s}", s * 3.2 - 0.12, s * 3.2 + 0.12, PY0, PY1, 0.0, 0.14, M["hull"], 0.02)
    for j in range(4):
        y = PY0 + 0.6 + j * 1.5
        # chevrons pointing toward the ship (+Y)
        boxc(f"Chevron_{s}_{j}", (s * 1.95, y, 0.11), (0.9, 0.22, 0.03), M["accent"], rot=(0, 0, s * math.radians(35)), bevel=0)
box("ChargeStopBar", -1.8, 1.8, PY1 - 0.35, PY1 - 0.1, 0.1, 0.32, M["accent"], 0.03)
for s in (-1, 1):
    for y in (PY0 + 0.2, PY1 - 0.2):
        cyl(f"PadLight_{s}_{y:.0f}", 0.1, 0.08, (s * 3.2, y, 0.17), (0, 0, 0), M["light"], 10)
# cable trench from the pad to the hull
box("CableDuct", -0.25, 0.25, PY1, CY, 0.0, 0.22, M["graphite"], 0.02)
tube("CableRiser", (0, CY - 0.1, 0.2), (0, CY - 0.1, Z0 + 0.6), 0.12, M["graphite"])

# ------------------------------------------------------------------ top: radiators, comms, beacon
for k in range(4):
    a = k * math.pi / 2 + math.pi / 4
    base = Vector(polar(3.2, a, Z1 + 1.4))
    out = Vector(polar(1.0, a))
    boxc(f"Radiator_{k}", tuple(base + out * 1.4 + Vector((0, 0, 0.6))), (2.6, 0.08, 2.0), M["hull"], rot=(0, 0, a), bevel=0.01)
    for j in range(5):
        boxc(f"RadiatorRib_{k}_{j}", tuple(base + out * (0.4 + j * 0.5) + Vector((0, 0, 0.6))), (0.05, 0.12, 2.0), M["graphite"], rot=(0, 0, a), bevel=0)
    boxc(f"RadiatorRoot_{k}", tuple(base + out * 0.1 + Vector((0, 0, 0.3))), (0.5, 0.3, 0.6), M["graphite"], rot=(0, 0, a), bevel=0.02)

TZ = Z1 + 2.72
cyl("Turret", 1.3, 0.7, (0, 0, TZ + 0.35), (0, 0, 0), M["hull"], 24, 0.04)
cyl("TurretBand", 1.32, 0.12, (0, 0, TZ + 0.55), (0, 0, 0), M["accent"], 24)
for k in range(6):
    a = k * math.pi / 3
    boxc(f"Window_{k}", polar(1.28, a, TZ + 0.3), (0.06, 0.5, 0.22), M["glass"], rot=(0, 0, a), bevel=0)
# comms dish on a short mast
dish_c = Vector((-1.4, 1.2, TZ + 1.6))
tube("DishMast", (-1.0, 0.9, TZ), dish_c - Vector((0, 0, 0.3)), 0.08, M["graphite"])
cone("Dish", 0.3, 1.1, 0.45, tuple(dish_c), (math.radians(-35), math.radians(-25), 0), M["hull"], 32)
tube("DishFeed", dish_c, dish_c + Vector((-0.5, 0.6, 0.8)), 0.035, M["graphite"], 8)
# beacon mast
tube("BeaconMast", (0.7, -0.5, TZ + 0.7), (0.7, -0.5, TZ + 2.6), 0.06, M["graphite"])
cyl("Beacon", 0.13, 0.22, (0.7, -0.5, TZ + 2.7), (0, 0, 0), M["beacon"], 16)
tube("Whip", (0.3, 0.4, TZ + 0.7), (0.25, 0.45, TZ + 2.0), 0.015, M["graphite"], 6)

# RCS quads on the upper hull corners
for k in range(4):
    a = k * math.pi / 2
    c = polar(AP + 0.15, a + math.pi / 8, Z1 - 1.0)
    boxc(f"RCS_{k}", c, (0.4, 0.4, 0.4), M["graphite"], rot=(0, 0, a + math.pi / 8), bevel=0.03)
    for dz in (-0.25, 0.25):
        cone(f"RCSNozzle_{k}_{dz}", 0.06, 0.1, 0.15, (c[0], c[1], c[2] + dz), (0 if dz > 0 else math.pi, 0, 0), M["scorch"], 10)

# hull lights near the ramp
for s in (-1, 1):
    boxc(f"FloodLight_{s}", polar(AP + 0.1, s * 0.5, Z0 + 4.4), (0.2, 0.5, 0.2), M["light"], rot=(0, 0, s * 0.5), bevel=0.02)

finish_asset("lander", target=(0.5, -1.5, 5.0), size=20.0, height=13.5,
             harvesters=[((0, -8.6, 0), math.pi / 2), ((13.5, 5.5, 0), 0.5)])
