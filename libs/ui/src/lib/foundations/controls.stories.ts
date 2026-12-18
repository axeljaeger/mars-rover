import type { Meta, StoryObj } from '@storybook/angular-vite';

const meta: Meta = {
  title: 'Design System/Readout & Range',
  parameters: { layout: 'centered' },
};
export default meta;

type Story = StoryObj;

/** `.hud-readout` on a <dl>: labels left, tabular values right. */
export const Readout: Story = {
  render: () => ({
    template: `
      <dl class="hud-readout" style="width: 16rem">
        <dt>Hinweg</dt><dd>412 m · 1.8 kWh</dd>
        <dt>Abbau</dt><dd>1260 m · 4.1 kWh</dd>
        <dt>Rückweg</dt><dd>398 m · 1.2 kWh</dd>
        <dt>Gesamt</dt><dd>2070 m · 7.1 kWh</dd>
      </dl>`,
  }),
};

/** `.hud-range` on <input type="range">. */
export const Range: Story = {
  render: () => ({
    props: { pitch: 25 },
    template: `
      <label style="display:grid; grid-template-columns: 6rem 12rem 2.5rem; align-items:center; gap:.5rem">
        <span class="hud-label">Steigung</span>
        <input class="hud-range" type="range" min="10" max="45" [value]="pitch" (input)="pitch = $any($event.target).value" />
        <output style="font-family: var(--mr-font-mono); color: var(--mr-accent)">{{ pitch }}°</output>
      </label>`,
  }),
};
