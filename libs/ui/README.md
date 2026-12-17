# @mars-rover/ui – design system

Look: "mission control HUD". Everything visual that is shared between screens lives here;
browse it in Storybook (`pnpm storybook`, section **Design System**).

## Layers

| Layer      | Where                                        | Use                                                                                                                                    |
| ---------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Tokens     | `src/styles/_tokens.scss`                    | `--mr-*` custom properties. Components never use raw colours.                                                                          |
| Fonts      | `src/styles/_fonts.scss`, `src/assets/fonts` | Self-hosted woff2, served at `/fonts/`. No font CDN.                                                                                   |
| Chamfer    | `src/styles/_chamfer.scss`                   | Cut-corner shape **with a border along the cut**.                                                                                      |
| Primitives | `src/styles/_primitives.scss`                | `.hud-panel`, `.hud-button`, `.hud-badge`, `.hud-label`, `.hud-readout` (`<dl>`), `.hud-range` (`<input type=range>`), `.hud-chamfer`. |
| Directives | `src/lib/**`                                 | `hudButton` (`variant`, `size`), `hudPanel`, `hudBadge` (`tone`, `live`): typed API over the classes; prefer them in templates.        |
| Components | `src/lib/meter`                              | `<hud-meter>`: level bar with reserve mark (`role="meter"`), amber near and red at the reserve.                                        |

The app pulls everything in with one line in `apps/mars-rover/src/styles.scss`
(`@use '../../../libs/ui/src/styles';`); the fonts are copied by the `assets` entry in
`apps/mars-rover/project.json`.

## Chamfered corners

Clipping a normal border with `clip-path` removes it exactly at the diagonal cut, which is
why the old buttons looked broken. The `chamfer` mixin instead:

1. uses `corner-shape: bevel` with `border-radius` where supported (Chrome/Edge 139+): a real
   shape, so background, border, backdrop blur and the glow `box-shadow` all follow it;
2. otherwise clips the element to an octagon and paints the border as a separate overlay
   clipped to a _frame_ polygon (outer outline, then inner outline backwards), so the
   diagonals get the same line width as the straight edges.

The border sits on `::after`, so it never affects layout and can get thicker on
`:focus-visible` (a rectangular outline would be clipped at the corners). Tune it from any
component CSS:

```css
:host {
  --mr-chamfer-cut: 1rem;
  --mr-chamfer-border: 2px;
  --mr-chamfer-color: var(--mr-mars);
}
```

The chamfered element must not use its own `::after`.

## Typeface

Display text uses **Michroma** (SIL OFL), a free face in the Microgramma/Eurostile
"extended" style. Eurostile itself is commercial (Linotype/Monotype); with a web licence,
put its woff2 in `src/assets/fonts` and change the `src` of `'MR Display'` in `_fonts.scss`.
Body text uses **Inter** (SIL OFL). Licences are next to the font files.
