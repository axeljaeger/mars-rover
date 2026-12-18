"""Landefläche: sintered landing pad for supply landers (orders arrive here), with blast fence and lights.
Run:  python landing_pad.py <outdir>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa: F401,F403

begin("LandingPad")

R = 7.5
cyl("Pad", R, 0.3, (0, 0, 0.15), (0, 0, 0), M["sinter"], 64, 0.05)
cyl("PadApron", R + 0.6, 0.12, (0, 0, 0.06), (0, 0, 0), M["graphite"], 64, 0.03)
cyl("RingOuter", R - 0.35, 0.02, (0, 0, 0.31), (0, 0, 0), M["hull"], 64)
cyl("RingOuterIn", R - 0.75, 0.03, (0, 0, 0.315), (0, 0, 0), M["sinter"], 64)
cyl("RingInner", 4.6, 0.04, (0, 0, 0.32), (0, 0, 0), M["accent"], 64)
cyl("RingInnerIn", 4.2, 0.05, (0, 0, 0.325), (0, 0, 0), M["sinter"], 64)
cyl("Scorch", 2.6, 0.06, (0, 0, 0.33), (0, 0, 0), M["scorch"], 48)
# centre mark: off-white cross with gaps
for a in (0, math.pi / 2):
    for s in (-1, 1):
        c = polar(s * 1.55, a, 0.37)
        boxc(f"CrossBar_{a:.1f}_{s}", c, (1.5, 0.35, 0.02), M["hull"], rot=(0, 0, a), bevel=0)
cyl("CentreDot", 0.4, 0.02, (0, 0, 0.37), (0, 0, 0), M["hull"], 24)
# approach chevrons on the ring
for k in range(4):
    a = k * math.pi / 2 + math.pi / 4
    for s in (-1, 1):
        c = polar(5.6, a, 0.33)
        boxc(f"Chevron_{k}_{s}", (c[0] + math.cos(a + s * 0.5) * 0.25, c[1] + math.sin(a + s * 0.5) * 0.25, 0.33),
             (0.9, 0.22, 0.02), M["accent"], rot=(0, 0, a + s * math.radians(55)), bevel=0)
# edge lights
for k in range(24):
    a = k * math.pi / 12
    m = M["beacon"] if k % 3 == 0 else M["light"]
    cyl(f"EdgeLight_{k}", 0.1, 0.1, polar(R - 0.15, a, 0.35), (0, 0, 0), m, 10)

# blast fence on the -X / -Y side (protects the base from regolith spray)
for k in range(7):
    a = math.radians(150 + k * 15)
    c = Vector(polar(R + 2.2, a, 1.35))
    boxc(f"FencePanel_{k}", tuple(c), (0.12, 2.9, 2.6), M["hull"], rot=(0, math.radians(-18), a), bevel=0.03)
    boxc(f"FenceStripe_{k}", tuple(c + Vector((0, 0, 0.95))), (0.14, 2.92, 0.18), M["accent"], rot=(0, math.radians(-18), a), bevel=0)
    back = Vector(polar(R + 3.6, a, 0.0))
    tube(f"FenceStrut_{k}", back, c + Vector(polar(0.25, a, 0.6)), 0.07, M["graphite"], 8)
    boxc(f"FenceFoot_{k}", tuple(Vector(polar(R + 2.0, a, 0.1))), (0.6, 2.8, 0.2), M["sinter"], rot=(0, 0, a), bevel=0.02)

# approach light mast with beacon
mx, my = polar(R + 1.6, math.radians(60))[:2]
tube("Mast", (mx, my, 0), (mx, my, 5.0), 0.1, M["graphite"], 10)
for z in (1.5, 3.0):
    cyl(f"MastBand_{z}", 0.12, 0.3, (mx, my, z), (0, 0, 0), M["accent"], 10)
cyl("MastBeacon", 0.18, 0.3, (mx, my, 5.15), (0, 0, 0), M["beacon"], 16)
box("MastBox", mx - 0.3, mx + 0.3, my - 0.25, my + 0.25, 0, 0.8, M["hull"], 0.03)
for s in (-1, 1):
    tube(f"Guy_{s}", (mx, my, 4.2), (mx + s * 1.4, my + 1.2, 0), 0.015, M["graphite"], 4)

# cargo cradle at the pad edge (+X): where delivered crates are set down
box("CradleSlab", R - 0.2, R + 3.0, -1.5, 1.5, 0, 0.2, M["sinter"], 0.03)
for i, (cx, cy, h) in enumerate([(R + 0.8, -0.65, 1.1), (R + 0.8, 0.65, 1.1), (R + 2.1, 0, 0.9)]):
    box(f"Crate_{i}", cx - 0.55, cx + 0.55, cy - 0.55, cy + 0.55, 0.2, 0.2 + h, M["hull"], 0.04)
    box(f"CrateBand_{i}", cx - 0.57, cx + 0.57, cy - 0.57, cy + 0.57, 0.2 + h * 0.6, 0.2 + h * 0.6 + 0.12, M["accent"], 0)
    box(f"CrateFoil_{i}", cx - 0.4, cx + 0.4, cy - 0.57, cy - 0.555, 0.35, 0.2 + h * 0.5, M["gold"], 0)

finish_asset("landing_pad", target=(1.0, 0, 0.8), size=18.0, height=5.5,
             harvesters=[((R + 2.0, 5.0, 0), math.radians(200))])
