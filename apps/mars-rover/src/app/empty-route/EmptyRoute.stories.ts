import type { Meta, StoryObj } from '@storybook/angular-vite';
import { EmptyRouteComponent } from './EmptyRoute';

const meta: Meta<EmptyRouteComponent> = {
  component: EmptyRouteComponent,
  title: 'EmptyRouteComponent',
};
export default meta;

type Story = StoryObj<EmptyRouteComponent>;

export const Primary: Story = {
  args: {},
};
