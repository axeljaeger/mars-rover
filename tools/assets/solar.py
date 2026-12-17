"""Solarfeld: three tilted panel tables, a dust-brush carriage, inverter cabinet. Speeds up charging.
Run:  python solar.py <outdir>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa: F401,F403

begin("SolarField")

TILT = math.radians(25)
U = Vector((0, math.cos(TILT), math.sin(TILT)))      # up the panel slope
N = Vector((0, -math.sin(TILT), math.cos(TILT)))     # panel normal (faces -Y)
DEPTH = 2.4
ROWS = (-3.6, 0.0, 3.6)
XS = (-5.0, 5.0)
PZ = 1.35

for r, ry in enumerate(ROWS):
    c = Vector((0, ry, PZ))
    # panels: 4 modules per table
    nmod = 4
    w = (XS[1] - XS[0]) / nmod
    for m in range(nmod):
        mx = XS[0] + w * (m + 0.5)
        boxc(f"Panel_{r}_{m}", (mx, ry, PZ), (w - 0.08, DEPTH, 0.06), M["solar"], rot=(TILT, 0, 0), bevel=0.01)
        boxc(f"PanelFrame_{r}_{m}", tuple(Vector((mx, ry, PZ)) - N * 0.04), (w - 0.02, DEPTH + 0.06, 0.05), M["hull"], rot=(TILT, 0, 0), bevel=0.01)
        for j in (-1, 0, 1):
            p = Vector((mx, ry, PZ)) + U * (j * DEPTH / 4) + N * 0.035
            boxc(f"CellLine_{r}_{m}_{j}", tuple(p), (w - 0.12, 0.025, 0.01), M["graphite"], rot=(TILT, 0, 0), bevel=0)
        p = Vector((mx, ry, PZ)) + N * 0.035
        boxc(f"CellLineV_{r}_{m}", tuple(p), (0.025, DEPTH - 0.04, 0.01), M["graphite"], rot=(TILT, 0, 0), bevel=0)
    # torque tube + posts
    tube(f"TorqueTube_{r}", (XS[0] + 0.1, ry, PZ - 0.25), (XS[1] - 0.1, ry, PZ - 0.25), 0.08, M["steel"])
    for x in (-4.2, -1.4, 1.4, 4.2):
        lo = Vector((x, ry - 0.9, 0))
        hi = Vector((x, ry + 0.9, 0))
        tube(f"PostF_{r}_{x}", lo, Vector((x, ry - 0.7, PZ - 0.45)), 0.06, M["graphite"], 8)
        tube(f"PostB_{r}_{x}", hi, Vector((x, ry + 0.7, PZ + 0.2)), 0.06, M["graphite"], 8)
        beam(f"Rafter_{r}_{x}", Vector((x, ry, PZ)) - U * (DEPTH / 2 - 0.1) - N * 0.12,
             Vector((x, ry, PZ)) + U * (DEPTH / 2 - 0.1) - N * 0.12, 0.08, 0.1, M["hull"], 0.01)
        for p in (lo, hi):
            box(f"Footing_{r}_{x}_{p.y:.1f}", p.x - 0.18, p.x + 0.18, p.y - 0.18, p.y + 0.18, 0, 0.15, M["sinter"], 0.02)
    # junction box at the row end + conduit to the inverter
    box(f"Junction_{r}", 5.15, 5.55, ry - 0.2, ry + 0.2, 0.5, 0.9, M["graphite"], 0.02)
    tube(f"JunctionLeg_{r}", (5.35, ry, 0), (5.35, ry, 0.5), 0.04, M["graphite"], 6)
    box(f"Conduit_{r}", 5.25, 5.45, ry, 0.0, 0.0, 0.12, M["accent"], 0.01) if ry != 0 else None

# dust-brush carriage on the middle row (orange, rides the top edge)
cx = -1.8
top = Vector((cx, 0, PZ)) + U * (DEPTH / 2 + 0.05)
bot = Vector((cx, 0, PZ)) - U * (DEPTH / 2 + 0.05)
beam("BrushBeam", bot + N * 0.15, top + N * 0.15, 0.22, 0.16, M["accent"], 0.02)
boxc("BrushDriveTop", tuple(top + N * 0.12 + U * 0.1), (0.5, 0.35, 0.3), M["hull"], rot=(TILT, 0, 0), bevel=0.03)
boxc("BrushDriveBot", tuple(bot + N * 0.12 - U * 0.1), (0.5, 0.3, 0.25), M["hull"], rot=(TILT, 0, 0), bevel=0.03)
cyl("Brush", 0.1, DEPTH, tuple(Vector((cx + 0.2, 0, PZ)) + N * 0.1), (TILT - math.pi / 2, 0, 0), M["rubber"], 12)
for side, x in ((-1, XS[0] - 0.2), (1, XS[1] + 0.2)):
    pass

# inverter / transformer cabinet + output connector
box("InverterPlinth", 5.9, 7.7, -1.3, 1.3, 0, 0.2, M["sinter"], 0.02)
box("Inverter", 6.1, 7.5, -1.0, 1.0, 0.2, 2.2, M["hull"], 0.06)
box("InverterBand", 6.08, 7.52, -1.02, 1.02, 1.9, 2.0, M["accent"], 0)
box("InverterDoorSeam", 6.08, 6.1, -0.01, 0.01, 0.3, 1.8, M["graphite"], 0)
for i in range(5):
    y = -0.8 + i * 0.4
    box(f"InverterFin_{i}", 6.3, 7.3, y - 0.03, y + 0.03, 2.2, 2.6, M["graphite"], 0)
box("InverterStatus", 6.07, 6.1, -0.7, -0.4, 1.5, 1.6, M["status"], 0)
box("ConduitMain", 5.45, 6.1, -0.1, 0.1, 0.0, 0.12, M["accent"], 0.01)
box("ConduitOut", 7.5, 9.0, -0.12, 0.12, 0.0, 0.14, M["graphite"], 0.01)
box("OutConnector", 8.8, 9.3, -0.3, 0.3, 0.0, 0.5, M["graphite"], 0.03)
cyl("OutConnectorCap", 0.18, 0.08, (9.05, 0, 0.54), (0, 0, 0), M["accent"], 16)
# corner markers
for x in (-5.6, 5.6):
    for y in (-5.2, 5.2):
        tube(f"Marker_{x}_{y}", (x, y, 0), (x, y, 0.9), 0.05, M["hull"], 8)
        cyl(f"MarkerTop_{x}_{y}", 0.07, 0.12, (x, y, 0.95), (0, 0, 0), M["beacon"], 8)

finish_asset("solar", target=(1.5, 0, 0.8), size=14.0, height=3.0,
             harvesters=[((4.5, -7.6, 0), math.radians(-160))])
