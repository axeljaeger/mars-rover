import {
  applicationConfig,
  type Meta,
  type StoryObj,
} from '@storybook/angular-vite';
import {
  provideStoryRouteResources,
  storyMaps,
} from '../static-objects/static-objects.stories-support';
import { StaticObjectsEditor } from './StaticObjectsEditor';

const meta: Meta<StaticObjectsEditor> = {
  component: StaticObjectsEditor,
  title: 'StaticObjectsEditor',
  decorators: [
    applicationConfig({
      providers: provideStoryRouteResources({ staticObjects: storyMaps[0] }),
    }),
  ],
};
export default meta;

type Story = StoryObj<StaticObjectsEditor>;

export const Primary: Story = {
  args: { staticObjectsId: storyMaps[0].id },
};
