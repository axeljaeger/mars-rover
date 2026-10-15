import type { Meta, StoryObj } from '@storybook/angular-vite';
import { Operator } from './Operator';

const meta: Meta<Operator> = {
  component: Operator,
  title: 'Operator',
};
export default meta;

type Story = StoryObj<Operator>;

export const Primary: Story = {
  args: {},
};
