import {
  applicationConfig,
  type Meta,
  type StoryObj,
} from '@storybook/angular-vite';
import {
  provideStoryRouteResources,
  storyMaps,
} from '../static-objects/static-objects.stories-support';
import { StaticObjectsList } from './StaticObjectsList';

const meta: Meta<StaticObjectsList> = {
  component: StaticObjectsList,
  title: 'StaticObjectsList',
  decorators: [
    applicationConfig({
      providers: provideStoryRouteResources({ staticObjectsList: storyMaps }),
    }),
  ],
};
export default meta;

type Story = StoryObj<StaticObjectsList>;

export const Primary: Story = {
  args: {},
};
