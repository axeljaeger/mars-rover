import type { Meta, StoryObj } from '@storybook/angular-vite';
import { HudButton } from './button';

type ButtonArgs = HudButton & {
  label: string;
  icon: string;
  disabled: boolean;
  pressed: boolean;
};

const meta: Meta<ButtonArgs> = {
  title: 'Design System/Button',
  component: HudButton,
  parameters: { layout: 'centered' },
  argTypes: {
    variant: { control: 'inline-radio', options: ['accent', 'go', 'danger'] },
    size: { control: 'inline-radio', options: ['regular', 'large'] },
    icon: {
      control: 'select',
      options: ['', 'add_circle', 'arrow_selector_tool', 'delete'],
    },
  },
  args: {
    label: 'Mission starten',
    icon: '',
    variant: 'accent',
    size: 'regular',
    disabled: false,
    pressed: false,
  },
  render: (args) => ({
    props: args,
    template: `
      <button hudButton [variant]="variant" [size]="size" [disabled]="disabled" [attr.aria-pressed]="pressed">
        @if (icon) {<span class="material-symbols-outlined" aria-hidden="true">{{ icon }}</span>}
        {{ label }}
      </button>`,
  }),
};
export default meta;

type Story = StoryObj<ButtonArgs>;

export const Playground: Story = {};

export const Go: Story = { args: { variant: 'go', label: 'Start' } };

export const Danger: Story = {
  args: { variant: 'danger', label: 'Abbrechen' },
};

export const Large: Story = { args: { size: 'large', label: 'Neue Mission' } };

export const IconOnly: Story = {
  args: { label: '', icon: 'delete', variant: 'danger' },
};

/** All variants side by side, including hover-like (pressed) and disabled states. */
export const Matrix: Story = {
  render: () => ({
    template: `
      <div style="display:grid; grid-template-columns: repeat(4, auto); gap: 1rem 1.5rem; align-items: center; justify-items: start">
        <span class="hud-label"></span><span class="hud-label">Normal</span><span class="hud-label">Aktiv</span><span class="hud-label">Deaktiviert</span>
        @for (v of variants; track v) {
          <span class="hud-label">{{ v }}</span>
          <button hudButton [variant]="v">Fahren</button>
          <button hudButton [variant]="v" aria-pressed="true">Fahren</button>
          <button hudButton [variant]="v" disabled>Fahren</button>
        }
        <span class="hud-label">large</span>
        <button hudButton size="large">Neue Mission</button>
        <button hudButton size="large" aria-pressed="true">Neue Mission</button>
        <button hudButton size="large" disabled>Neue Mission</button>
      </div>`,
    props: { variants: ['accent', 'go', 'danger'] },
  }),
};
