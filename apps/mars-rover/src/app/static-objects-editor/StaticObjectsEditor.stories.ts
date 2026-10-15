import type { Meta, StoryObj } from '@storybook/angular-vite';
import { StaticObjectsEditor } from './StaticObjectsEditor';

const meta: Meta<StaticObjectsEditor> = {
  component: StaticObjectsEditor,
  title: 'StaticObjectsEditor',
};
export default meta;

type Story = StoryObj<StaticObjectsEditor>;

export const Primary: Story = {
  args: {},
};
