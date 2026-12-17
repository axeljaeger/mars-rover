import type { Preview } from '@storybook/angular-vite';

// Fonts and global styles come from the design system (libs/ui), see
// preview.scss and preview-head.html.
const preview: Preview = {
  parameters: {
    backgrounds: {
      options: {
        hud: { name: 'HUD (--mr-bg)', value: '#07090c' },
        surface: { name: 'Surface', value: '#090f13' },
      },
    },
  },
  initialGlobals: {
    backgrounds: { value: 'hud' },
  },
};

export default preview;
