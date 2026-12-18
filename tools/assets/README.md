# 3D assets

Blender scripts that build the game's 3D models (style A, "expedition hardware").
Everything is generated from code: no hand-modelled files, no textures.

| Script | Model | Notes |
| --- | --- | --- |
| `harvester.py` | Ore harvester | +X forward. Scraper elevator in front, side-tipping bin, rocker-bogie |
| `lander.py` | Landed ship (HQ, charger) | Cargo ramp +X, charging bay with boom at -Y |
| `refinery.py` | Ore refinery | Drive-through ramp along X, harvester tips to -Y |
| `solar.py` | Solar field | Speeds up charging |
| `battery.py` | Battery storage | |
| `landing_pad.py` | Landing pad for supply landers | |
| `kit.py` | Shared materials, primitives, turnaround renders | |

Units are metres, Blender Z-up, origin on the ground at the asset centre.

## Build

Needs Blender's Python module (`pip install bpy`, Python 3.13):

```sh
python tools/assets/harvester.py /tmp/harv/out          # also renders hero/side/front views
HARVESTER_GLB=/tmp/harv/out/harvester.glb python tools/assets/lander.py /tmp/assets/lander
```

The web copies in `apps/mars-rover/public/models/` are the exports run through
glTF-Transform, which joins the hundreds of parts into one mesh per material
(a handful of draw calls instead of hundreds):

```sh
npx @gltf-transform/cli optimize in.glb out.glb --compress false --texture-compress false --simplify false --instance false
```

How the asset frame maps into the game: `libs/sim/src/lib/base-layout.ts` (`toWorld`).
