import type { Meta, StoryObj } from '@storybook/angular-vite';
import { HudMeter } from './meter';

const meta: Meta<HudMeter> = {
  title: 'Design System/Meter',
  component: HudMeter,
  parameters: { layout: 'centered' },
  argTypes: {
    value: { control: { type: 'range', min: 0, max: 1, step: 0.01 } },
    reserve: { control: { type: 'range', min: 0, max: 1, step: 0.01 } },
    tone: { control: 'inline-radio', options: ['go', 'accent', 'mars'] },
  },
  args: { label: 'Batterie', value: 0.72, reserve: 0.25 },
  render: (args) => ({
    props: args,
    template: `<hud-meter style="width: 18rem" [label]="label" [value]="value" [reserve]="reserve" [tone]="tone" [text]="text" />`,
  }),
};
export default meta;

type Story = StoryObj<HudMeter>;

export const Playground: Story = {};

/** Close to the return reserve: amber. */
export const Low: Story = { args: { value: 0.31 } };

/** At or below the reserve: red, the collector has to turn back. */
export const Critical: Story = { args: { value: 0.18 } };

export const CustomText: Story = {
  args: { label: 'Ladung', value: 0.45, reserve: 0, text: '3,4 / 7,5 t' },
};
