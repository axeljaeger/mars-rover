import type { Meta, StoryObj } from '@storybook/angular-vite';
import { HudButton } from '../button/button';
import { HudPanel } from './panel';

const meta: Meta<HudPanel> = {
  title: 'Design System/Panel',
  component: HudPanel,
  parameters: { layout: 'centered' },
};
export default meta;

type Story = StoryObj<HudPanel>;

export const Telemetry: Story = {
  render: () => ({
    moduleMetadata: { imports: [HudButton] },
    template: `
      <section hudPanel style="display:grid; gap:.75rem; width: 18rem; padding: 1rem 1.25rem">
        <span class="hud-label">Telemetrie</span>
        <div style="display:flex; justify-content:space-between; font-family: var(--mr-font-mono)"><span>Energie</span><span>72 %</span></div>
        <div style="display:flex; justify-content:space-between; font-family: var(--mr-font-mono)"><span>Ladung</span><span>3,4 t Erz</span></div>
        <div style="display:flex; gap:.5rem">
          <button hudButton variant="go">Fahren</button>
          <button hudButton variant="danger">Stopp</button>
        </div>
      </section>`,
  }),
};

/** Custom size via the --mr-chamfer-* knobs, e.g. for map tiles. */
export const CustomChamfer: Story = {
  render: () => ({
    template: `
      <div class="hud-chamfer" style="--mr-chamfer-cut: 1.5rem; --mr-chamfer-border: 2px; --mr-chamfer-color: var(--mr-mars);
                                     width: 14rem; aspect-ratio: 3/2; background: var(--mr-surface-strong);
                                     display:grid; place-items:center">
        <span class="hud-label" style="color: var(--mr-mars)">Krater-Karte</span>
      </div>`,
  }),
};
