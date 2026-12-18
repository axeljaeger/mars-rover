import { Meta, StoryObj } from '@storybook/angular-vite';
import { ToolbarComponent } from './toolbar.component';

const meta: Meta<ToolbarComponent> = {
  component: ToolbarComponent,
  title: 'Components/Toolbar',
  parameters: {
    layout: 'centered',
  },
};
export default meta;

type Story = StoryObj<ToolbarComponent>;

// selectedTool is a required input, so every story sets one.
export const Primary: Story = {
  args: {
    selectedTool: 'edge',
  },
};

export const SelectSelected: Story = {
  args: {
    selectedTool: 'select',
  },
};

export const AddSelected: Story = {
  args: {
    selectedTool: 'add',
  },
};
