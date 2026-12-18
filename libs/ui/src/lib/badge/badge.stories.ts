import type { Meta, StoryObj } from '@storybook/angular-vite';
import { HudBadge } from './badge';

type BadgeArgs = HudBadge & { label: string };

const meta: Meta<BadgeArgs> = {
  title: 'Design System/Badge',
  component: HudBadge,
  parameters: { layout: 'centered' },
  argTypes: {
    tone: {
      control: 'inline-radio',
      options: ['accent', 'go', 'warn', 'danger', 'muted'],
    },
  },
  args: { label: 'Unterwegs', tone: 'warn', live: false },
  render: (args) => ({
    props: args,
    template: `<span hudBadge [tone]="tone" [live]="live">{{ label }}</span>`,
  }),
};
export default meta;

type Story = StoryObj<BadgeArgs>;

export const Playground: Story = {};

export const Live: Story = { args: { label: 'Live', tone: 'go', live: true } };

export const AllTones: Story = {
  render: () => ({
    template: `
      <div style="display:flex; gap:.75rem; align-items:center">
        <span hudBadge>Bereit</span>
        <span hudBadge tone="go" live>Live</span>
        <span hudBadge tone="warn">Unterwegs</span>
        <span hudBadge tone="danger">Keine Route</span>
        <span hudBadge tone="muted">Leerlauf</span>
      </div>`,
  }),
};
