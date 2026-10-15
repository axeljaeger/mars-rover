import type { Meta, StoryObj } from '@storybook/angular-vite';
import { StaticObjectsList } from './StaticObjectsList';

const meta: Meta<StaticObjectsList> = {
  component: StaticObjectsList,
  title: 'StaticObjectsList',
};
export default meta;

type Story = StoryObj<StaticObjectsList>;

export const Primary: Story = {
  args: {},
};
