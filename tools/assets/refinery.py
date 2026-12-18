"""Erzraffinerie with drive-through docking ramp.

The harvester drives up the ramp along +X, stops on the deck and tips its bin sideways (-Y)
into the receiving hopper. Crusher -> enclosed conveyor -> reduction hall + reactor tower -> ingot yard (+X).
Run:  python refinery.py <outdir>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa: F401,F403

begin("Refinery")

# ------------------------------------------------------------------ docking ramp (drive-through along X)
LY0, LY1 = 0.4, 4.4          # lane
LC = (LY0 + LY1) / 2
H = 1.0                      # deck height
DX = 3.5                     # deck half length
RX = 8.5                     # ramp ends


def wedge(name, xa, xb, y0, y1, za, zb, material):
    """Solid ramp: height za at xa rising to zb at xb."""
    v = [(xa, y0, 0), (xb, y0, 0), (xb, y1, 0), (xa, y1, 0),
         (xa, y0, za), (xb, y0, zb), (xb, y1, zb), (xa, y1, za)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return mesh_from(name, v, f, material, bevel=0.02)


box("Deck", -DX, DX, LY0, LY1, 0, H, M["sinter"], 0.04)
box("DeckPlate", -DX + 0.1, DX - 0.1, LY0 + 0.1, LY1 - 0.1, H, H + 0.05, M["graphite"], 0.01)
wedge("RampIn", -RX, -DX, LY0, LY1, 0.02, H, M["sinter"])
wedge("RampOut", RX, DX, LY0, LY1, 0.02, H, M["sinter"])
# tread grooves on the ramps
for sgn in (-1, 1):
    for i in range(7):
        x = sgn * (DX + 0.5 + i * 0.68)
        z = H * (RX - abs(x)) / (RX - DX)
        box(f"Groove_{sgn}_{i}", x - 0.08, x + 0.08, LY0 + 0.15, LY1 - 0.15, z - 0.02, z + 0.04, M["graphite"], 0)
# wheel guide kerbs and handrail on the open side (+Y)
for y in (LY0 + 0.12, LY1 - 0.12):
    box(f"Kerb_{y:.1f}", -DX, DX, y - 0.12, y + 0.12, H, H + 0.22, M["accent"], 0.02)
for x in (-DX + 0.2, -1.2, 1.2, DX - 0.2):
    tube(f"RailPost_{x:.1f}", (x, LY1 - 0.1, H), (x, LY1 - 0.1, H + 1.1), 0.04, M["graphite"], 8)
tube("Rail", (-DX + 0.2, LY1 - 0.1, H + 1.1), (DX - 0.2, LY1 - 0.1, H + 1.1), 0.045, M["accent"], 8)
# stop position: wheel chock bar + signal posts
box("StopChock", 1.9, 2.15, LY0 + 0.3, LY1 - 0.3, H + 0.05, H + 0.2, M["hull"], 0.02)
for y, nm in ((LY1 + 0.3, "L"),):
    tube(f"SignalPost_{nm}", (2.6, y, 0), (2.6, y, 3.6), 0.07, M["graphite"], 10)
    box(f"SignalHead_{nm}", 2.45, 2.75, y - 0.18, y + 0.18, 3.6, 4.4, M["graphite"], 0.03)
    cyl(f"SignalGreen_{nm}", 0.1, 0.06, (2.45, y, 4.2), (0, math.pi / 2, 0), M["status"], 12)
    cyl(f"SignalOrange_{nm}", 0.1, 0.06, (2.45, y, 3.85), (0, math.pi / 2, 0), M["beacon"], 12)

# ------------------------------------------------------------------ receiving hopper with grizzly bars (-Y of the deck)
TZ, BZ = 2.8, 1.35
top = [(-2.6, -3.0), (2.6, -3.0), (2.6, 0.38), (-2.6, 0.38)]
bot = [(-0.65, -1.95), (0.65, -1.95), (0.65, -1.05), (-0.65, -1.05)]
v = [(x, y, BZ) for x, y in bot] + [(x, y, TZ) for x, y in top]
mesh_from("Hopper", v, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], M["graphite"], 0.02, solidify=0.08)
box("HopperLipBack", -2.75, 2.75, -3.15, -2.95, TZ - 0.05, TZ + 0.9, M["hull"], 0.03)   # splash wall
for s in (-1, 1):
    box(f"HopperLipSide_{s}", s * 2.6 - 0.12, s * 2.6 + 0.12, -3.15, 0.38, TZ - 0.05, TZ + 0.12, M["hull"], 0.02)
box("HopperLipFront", -2.75, 2.75, 0.3, 0.45, TZ - 0.05, TZ + 0.05, M["accent"], 0.01)
for i in range(9):
    x = -2.2 + i * 0.55
    box(f"Grizzly_{i}", x - 0.04, x + 0.04, -2.95, 0.35, TZ - 0.06, TZ, M["steel"], 0)
for x in (-2.3, 2.3):
    for y in (-2.8, 0.15):
        box(f"HopperLeg_{x}_{y}", x - 0.13, x + 0.13, y - 0.13, y + 0.13, 0, TZ - 0.05, M["hull"], 0.02)
# crusher under the hopper
box("Crusher", -1.1, 1.1, -2.6, -0.5, 0, BZ, M["hull"], 0.05)
box("CrusherBand", -1.12, 1.12, -2.62, -0.48, BZ - 0.25, BZ - 0.12, M["accent"], 0)
cyl("CrusherMotor", 0.4, 0.7, (1.45, -1.55, 0.7), (0, math.pi / 2, 0), M["graphite"], 20, 0.02)
cyl("Flywheel", 0.55, 0.12, (-1.18, -1.55, 0.75), (0, math.pi / 2, 0), M["steel"], 24)

# ------------------------------------------------------------------ enclosed conveyor gallery to the hall roof
c0 = Vector((0, -2.7, 0.55))
c1 = Vector((0, -7.0, 5.3))
beam("Gallery", c0, c1, 1.0, 0.9, M["hull"], 0.04)
beam("GalleryStripe", c0 + Vector((0.51, 0, 0.1)), c1 + Vector((0.51, 0, 0.1)), 0.02, 0.12, M["accent"], 0)
beam("GalleryRoof", c0 + Vector((0, 0, 0.5)), c1 + Vector((0, 0, 0.5)), 1.1, 0.08, M["graphite"], 0.01)
for t in (0.35, 0.7):
    p = c0 + (c1 - c0) * t
    for s in (-1, 1):
        tube(f"GallerySupport_{t}_{s}", (s * 0.4, p.y, 0), (s * 0.4, p.y, p.z - 0.45), 0.08, M["graphite"], 8)

# ------------------------------------------------------------------ reduction hall
HX0, HX1, HY0, HY1, HZ = -5.5, 3.5, -13.0, -6.0, 5.2
box("Hall", HX0, HX1, HY0, HY1, 0, HZ, M["hull"], 0.08)
box("HallRoof", HX0 - 0.1, HX1 + 0.1, HY0 - 0.1, HY1 + 0.1, HZ, HZ + 0.25, M["graphite"], 0.03)
box("HallBase", HX0 - 0.15, HX1 + 0.15, HY0 - 0.15, HY1 + 0.15, 0, 0.5, M["sinter"], 0.03)
box("HallBand", HX0 - 0.02, HX1 + 0.02, HY0 - 0.02, HY1 + 0.02, HZ - 0.6, HZ - 0.45, M["accent"], 0)
# gold foil panels on the long front face (+Y) and the +X face
for i, (a, b) in enumerate([(-5.1, -2.9), (-2.6, -0.6), (0.6, 3.1)]):
    box(f"HallFoil_{i}", a, b, HY1, HY1 + 0.04, 0.8, HZ - 0.9, M["gold"], 0.01)
for i, (a, b) in enumerate([(-5.1, -2.2), (-1.9, 0.9), (1.2, 3.1)]):
    box(f"HallFoilBack_{i}", a, b, HY0 - 0.04, HY0, 0.8, HZ - 0.9, M["gold"], 0.01)
for i, (a, b) in enumerate([(-12.6, -10.6), (-9.6, -6.4)]):
    box(f"HallFoilWest_{i}", HX0 - 0.04, HX0, a, b, 0.8, HZ - 0.9, M["gold"], 0.01)
box("GalleryPort", -0.65, 0.65, HY1 - 0.05, HY1 + 0.1, 4.0, HZ - 0.05, M["graphite"], 0.02)
# furnace inspection slit (glow)
box("FurnaceSlit", HX1, HX1 + 0.05, -11.8, -9.2, 1.6, 1.9, M["glow"], 0)
box("FurnaceSlitFrame", HX1, HX1 + 0.08, -12.0, -9.0, 1.45, 2.05, M["graphite"], 0.01)
# output gate toward the ingot yard
box("OutputGate", HX1, HX1 + 0.1, -8.6, -6.6, 0.5, 2.9, M["graphite"], 0.02)
box("OutputGateStripe", HX1 + 0.05, HX1 + 0.12, -8.6, -6.6, 2.95, 3.1, M["accent"], 0)
# roof radiators (vertical fins)
for i in range(5):
    x = -4.6 + i * 0.75
    box(f"RoofRadiator_{i}", x - 0.04, x + 0.04, -12.4, -9.6, HZ + 0.25, HZ + 1.6, M["hull"], 0.01)
box("RoofRadiatorBar", -4.8, -1.4, -12.5, -9.5, HZ + 1.6, HZ + 1.7, M["graphite"], 0.01)

# ------------------------------------------------------------------ reactor tower (hydrogen direct reduction shaft)
TX, TY = 1.4, -10.4


def tp(r, a, z):
    x, y, z = polar(r, a, z)
    return (x + TX, y + TY, z)


cyl("Tower", 1.6, 11.0, (TX, TY, 5.5), (0, 0, 0), M["hull"], 32, 0.04)
for z in (3.0, 7.0, 10.2):
    cyl(f"TowerBand_{z}", 1.63, 0.22, (TX, TY, z), (0, 0, 0), M["accent"] if z == 7.0 else M["graphite"], 32)
cone("TowerCap", 1.6, 0.7, 0.9, (TX, TY, 11.45), (0, 0, 0), M["graphite"], 32)
cyl("TowerVent", 0.45, 0.9, (TX, TY, 12.3), (0, 0, 0), M["steel"], 16)
for k in range(8):
    a = k * math.pi / 4
    tube(f"TowerRib_{k}", tp(1.62, a, 0.5), tp(1.62, a, 10.9), 0.05, M["graphite"], 6)
# spiral-ish access: landing platforms
for z in (5.6, 9.0):
    cyl(f"TowerDeck_{z}", 2.2, 0.12, (TX, TY, z), (0, 0, 0), M["graphite"], 32)
    for k in range(12):
        a = k * math.pi / 6
        tube(f"TowerRailPost_{z}_{k}", tp(2.15, a, z), tp(2.15, a, z + 0.9), 0.025, M["graphite"], 6)
    cyl(f"TowerRail_{z}", 2.16, 0.06, (TX, TY, z + 0.9), (0, 0, 0), M["accent"], 32)

# ------------------------------------------------------------------ hydrogen tanks + electrolyser (behind the hall, -X)
for i, y in enumerate((-12.2, -10.2)):
    c = (-8.2, y, 1.2)
    cyl(f"H2Tank_{i}", 0.85, 3.6, c, (0, math.pi / 2, 0), M["hull"], 28, 0.02)
    for s in (-1, 1):
        sphere(f"H2TankEnd_{i}_{s}", 0.85, (c[0] + s * 1.8, y, 1.2), M["hull"], scale=(0.45, 1, 1))
        box(f"H2Saddle_{i}_{s}", c[0] + s * 1.1 - 0.15, c[0] + s * 1.1 + 0.15, y - 0.7, y + 0.7, 0, 0.75, M["graphite"], 0.02)
    cyl(f"H2Band_{i}", 0.87, 0.15, c, (0, math.pi / 2, 0), M["accent"], 28)
box("Electrolyser", -8.6, -6.4, -8.8, -7.0, 0, 2.0, M["hull"], 0.05)
for i in range(4):
    y = -8.6 + i * 0.45
    box(f"ElectrolyserFin_{i}", -8.65, -6.35, y, y + 0.08, 2.0, 2.4, M["graphite"], 0)
tube("H2Pipe", (-7.0, -10.2, 1.9), (HX0, -10.2, 3.4), 0.1, M["steel"])
tube("H2Pipe2", (-7.5, -8.8, 1.0), (-7.5, -9.6, 1.0), 0.08, M["steel"])
# pipe from the hall roof into the tower
tube("OffGas", (TX - 1.6, TY, 6.2), (TX - 3.2, TY, 6.2), 0.18, M["steel"])
tube("OffGasDown", (TX - 3.2, TY, 6.2), (TX - 3.2, TY, HZ + 0.25), 0.18, M["steel"])

# ------------------------------------------------------------------ ingot yard with portal crane (+X)
YX0, YX1, YY0, YY1 = 4.2, 9.2, -9.4, -5.2
box("YardSlab", YX0, YX1, YY0, YY1, 0, 0.12, M["sinter"], 0.02)
for x in (YX0 + 0.2, YX1 - 0.2):
    for y in (YY0 + 0.2, YY1 - 0.2):
        box(f"CraneLeg_{x}_{y}", x - 0.15, x + 0.15, y - 0.15, y + 0.15, 0.12, 4.0, M["hull"], 0.02)
    box(f"CraneGirder_{x}", x - 0.2, x + 0.2, YY0, YY1, 4.0, 4.4, M["accent"], 0.03)
box("CraneBridge", YX0, YX1, -7.6, -7.0, 4.4, 4.75, M["hull"], 0.03)
box("CraneTrolley", 6.3, 7.1, -7.75, -6.85, 4.0, 4.5, M["graphite"], 0.03)
tube("CraneCable", (6.7, -7.3, 4.0), (6.7, -7.3, 2.0), 0.02, M["graphite"], 6)
box("CraneGrab", 6.35, 7.05, -7.6, -7.0, 1.75, 2.0, M["graphite"], 0.02)
# pallets of steel ingots (the product)
for p, (px, py) in enumerate([(5.3, -8.3), (5.3, -6.2), (8.0, -8.3)]):
    box(f"Pallet_{p}", px - 0.7, px + 0.7, py - 0.55, py + 0.55, 0.12, 0.28, M["graphite"], 0.01)
    for layer in range(3):
        for j in range(4):
            if layer % 2 == 0:
                x0 = px - 0.65 + j * 0.33
                box(f"Ingot_{p}_{layer}_{j}", x0, x0 + 0.28, py - 0.5, py + 0.5, 0.28 + layer * 0.2, 0.46 + layer * 0.2, M["ingot"], 0.02)
            else:
                y0 = py - 0.5 + j * 0.25
                box(f"Ingot_{p}_{layer}_{j}", px - 0.65, px + 0.65, y0, y0 + 0.22, 0.28 + layer * 0.2, 0.46 + layer * 0.2, M["ingot"], 0.02)
# roller conveyor from the output gate to the yard
box("RollerBed", HX1 + 0.1, YX0 + 0.6, -8.0, -7.2, 0.5, 0.7, M["graphite"], 0.01)
for i in range(6):
    x = HX1 + 0.3 + i * 0.25
    cyl(f"Roller_{i}", 0.06, 0.8, (x, -7.6, 0.75), (math.pi / 2, 0, 0), M["steel"], 10)
for x in (HX1 + 0.3, YX0 + 0.4):
    box(f"RollerLeg_{x}", x - 0.06, x + 0.06, -7.9, -7.3, 0, 0.5, M["graphite"], 0)

# ------------------------------------------------------------------ hall flood lights + beacon
for x in (-4.0, 2.0):
    box(f"HallLamp_{x}", x - 0.3, x + 0.3, HY1 + 0.0, HY1 + 0.25, HZ - 0.3, HZ - 0.15, M["light"], 0.02)
cyl("TowerBeacon", 0.15, 0.25, (TX, TY, 12.9), (0, 0, 0), M["beacon"], 16)

finish_asset("refinery", target=(0.5, -4.0, 2.8), size=19.0, height=13.0,
             harvesters=[((-0.5, LC, H + 0.02), 0.0, 0.0), ((-12.5, LC, 0.0), 0.0)])
