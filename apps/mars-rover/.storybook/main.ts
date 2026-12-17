import type { StorybookConfig } from '@storybook/angular-vite';

const config: StorybookConfig = {
  stories: [
    '../../../libs/ui/src/**/*.@(mdx|stories.@(js|jsx|ts|tsx))',
    '../src/app/**/*.@(mdx|stories.@(js|jsx|ts|tsx))',
  ],
  addons: [],
  staticDirs: [
    '../public',
    { from: '../../../libs/ui/src/assets/fonts', to: '/fonts' },
  ],
  framework: {
    name: '@storybook/angular-vite',
    options: {},
  },
};

export default config;
