"""Batteriespeicher: two back-to-back rows of battery cabinets, radiator rack, power converter.
Run:  python battery.py <outdir>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa: F401,F403

begin("BatteryStorage")

PX0, PX1, PY0, PY1, PZ = -4.6, 4.8, -2.4, 2.4, 0.3
box("Plinth", PX0, PX1, PY0, PY1, 0, PZ, M["sinter"], 0.04)
box("PlinthEdge", PX0 - 0.05, PX1 + 0.05, PY0 - 0.05, PY1 + 0.05, PZ - 0.08, PZ - 0.02, M["accent"], 0)

CW, CD, CH = 1.5, 1.3, 2.3
N = 5
X0 = -3.9
for row, s in enumerate((-1, 1)):
    y0, y1 = (s * 0.1, s * (0.1 + CD))
    yf = s * (0.1 + CD)   # door face
    for i in range(N):
        x0 = X0 + i * (CW + 0.06)
        x1 = x0 + CW
        box(f"Cabinet_{row}_{i}", x0, x1, y0, y1, PZ, PZ + CH, M["hull"], 0.04)
        box(f"Door_{row}_{i}", x0 + 0.1, x1 - 0.1, yf - 0.02 * (-s), yf + 0.02 * s, PZ + 0.15, PZ + CH - 0.25, M["hull"], 0.015)
        box(f"Vent_{row}_{i}", x0 + 0.3, x1 - 0.3, yf + 0.02 * s, yf + 0.03 * s, PZ + 0.35, PZ + 0.75, M["graphite"], 0)
        box(f"Label_{row}_{i}", x0 + 0.3, x0 + 0.7, yf + 0.02 * s, yf + 0.03 * s, PZ + 1.6, PZ + 1.75, M["accent"], 0)
        # charge level LEDs (some lit)
        for k in range(5):
            m = M["status"] if k < 3 + (i % 3) - 1 else M["graphite"]
            z = PZ + 1.0 + k * 0.1
            box(f"LED_{row}_{i}_{k}", x1 - 0.35, x1 - 0.22, yf + 0.02 * s, yf + 0.035 * s, z, z + 0.06, m, 0)
        box(f"Handle_{row}_{i}", x1 - 0.2, x1 - 0.16, yf + 0.02 * s, yf + 0.07 * s, PZ + 0.9, PZ + 1.4, M["graphite"], 0)
    # gold foil kick strip
    box(f"Kick_{row}", X0, X0 + N * (CW + 0.06) - 0.06, yf - 0.01 * s, yf + 0.015 * s, PZ, PZ + 0.12, M["gold"], 0)
XE = X0 + N * (CW + 0.06) - 0.06

# roof radiator rack
RZ = PZ + CH
for x in (X0 + 0.1, XE - 0.1):
    for y in (-1.2, 1.2):
        tube(f"RackPost_{x:.1f}_{y}", (x, y, RZ), (x, y, RZ + 0.5), 0.04, M["graphite"], 8)
box("RackFrame", X0, XE, -1.3, 1.3, RZ + 0.5, RZ + 0.58, M["graphite"], 0.01)
for i in range(16):
    x = X0 + 0.25 + i * (XE - X0 - 0.5) / 15
    box(f"RadFin_{i}", x - 0.03, x + 0.03, -1.25, 1.25, RZ + 0.58, RZ + 1.05, M["hull"], 0.005)
box("RackStripe", X0, XE, -1.32, -1.28, RZ + 0.5, RZ + 0.58, M["accent"], 0)
# coolant manifold
for y in (-1.35, 1.35):
    tube(f"Coolant_{y}", (X0 - 0.2, y, RZ + 0.35), (XE, y, RZ + 0.35), 0.06, M["steel"], 10)
tube("CoolantDown", (X0 - 0.2, -1.35, RZ + 0.35), (X0 - 0.2, -1.35, PZ + 0.6), 0.06, M["steel"], 10)
tube("CoolantDown2", (X0 - 0.2, 1.35, RZ + 0.35), (X0 - 0.2, 1.35, PZ + 0.6), 0.06, M["steel"], 10)
box("Pump", X0 - 0.65, X0 - 0.1, -0.6, 0.6, PZ, PZ + 0.9, M["graphite"], 0.03)
cyl("PumpMotor", 0.22, 0.5, (X0 - 0.38, 0, PZ + 1.15), (math.pi / 2, 0, 0), M["hull"], 16, 0.02)
tube("PumpPipe1", (X0 - 0.2, -1.35, PZ + 0.6), (X0 - 0.38, -0.6, PZ + 0.6), 0.06, M["steel"], 10)
tube("PumpPipe2", (X0 - 0.2, 1.35, PZ + 0.6), (X0 - 0.38, 0.6, PZ + 0.6), 0.06, M["steel"], 10)

# power converter at +X with big state-of-charge gauge
CX0 = XE + 0.3
box("Converter", CX0, PX1 - 0.15, -1.2, 1.2, PZ, PZ + 2.6, M["graphite"], 0.05)
box("ConverterBand", CX0 - 0.02, PX1 - 0.13, -1.22, 1.22, PZ + 2.2, PZ + 2.35, M["accent"], 0)
box("GaugeFrame", PX1 - 0.17, PX1 - 0.1, -0.35, 0.35, PZ + 0.4, PZ + 2.0, M["hull"], 0.02)
for k in range(8):
    m = M["status"] if k < 5 else M["glass"]
    z = PZ + 0.5 + k * 0.18
    box(f"Gauge_{k}", PX1 - 0.11, PX1 - 0.08, -0.25, 0.25, z, z + 0.13, m, 0)
cyl("Insulator1", 0.12, 0.4, (CX0 + 0.4, -0.6, PZ + 2.8), (0, 0, 0), M["hull"], 12)
cyl("Insulator2", 0.12, 0.4, (CX0 + 0.4, 0.6, PZ + 2.8), (0, 0, 0), M["hull"], 12)
box("CableTray", PX1 - 0.1, PX1 + 1.4, -0.2, 0.2, 0, 0.15, M["accent"], 0.01)
box("Connector", PX1 + 1.2, PX1 + 1.7, -0.3, 0.3, 0, 0.5, M["graphite"], 0.03)
cyl("ConnectorCap", 0.18, 0.08, (PX1 + 1.45, 0, 0.54), (0, 0, 0), M["accent"], 16)
# warning beacon + flood light pole
tube("Pole", (PX0 + 0.3, PY1 - 0.3, PZ), (PX0 + 0.3, PY1 - 0.3, PZ + 3.6), 0.06, M["graphite"], 8)
cyl("Beacon", 0.12, 0.2, (PX0 + 0.3, PY1 - 0.3, PZ + 3.7), (0, 0, 0), M["beacon"], 12)
box("Flood", PX0 + 0.2, PX0 + 0.6, PY1 - 0.5, PY1 - 0.1, PZ + 3.2, PZ + 3.4, M["light"], 0.02)

finish_asset("battery", target=(0.5, 0, 1.3), size=11.0, height=4.2,
             harvesters=[((1.0, -5.2, 0), math.radians(170))])
