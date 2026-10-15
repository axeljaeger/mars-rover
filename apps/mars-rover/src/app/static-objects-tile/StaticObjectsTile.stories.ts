import { provideRouter } from '@angular/router';
import { applicationConfig, type Meta, type StoryObj } from '@storybook/angular-vite';
import { StaticObjectsTile } from './StaticObjectsTile';

const meta: Meta<StaticObjectsTile> = {
  component: StaticObjectsTile,
  title: 'StaticObjects/StaticObjectsTile',
  decorators: [
    applicationConfig({
      providers: [provideRouter([])],
    }),
  ],
  parameters: {
    layout: 'centered',
    backgrounds: {
      default: 'dark',
    },
  },
};
export default meta;

type Story = StoryObj<StaticObjectsTile>;

export const Primary: Story = {
  args: {
    staticObjects: {
      id: 'map-alpha',
      name: 'Map Alpha',
      nodes: [],
      edges: [],
      isRunning: false,
    },
    previewSvgUrl: '/static-objects-preview.svg',
  },
};
