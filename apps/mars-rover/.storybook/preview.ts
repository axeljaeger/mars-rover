import type { Preview } from "@storybook/angular-vite";

const fontLinks = [
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
];

for (const href of fontLinks) {
  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = href;
  if (href.includes('gstatic')) {
    link.crossOrigin = 'anonymous';
  }
  document.head.appendChild(link);
}

const appFonts = document.createElement('link');
appFonts.rel = 'stylesheet';
appFonts.href = 'https://fonts.googleapis.com/css2?family=Audiowide&family=Inter:ital,opsz,wght@0,14..32,100..900;1,14..32,100..900&display=swap';
document.head.appendChild(appFonts);

const materialSymbols = document.createElement('link');
materialSymbols.rel = 'stylesheet';
materialSymbols.href = 'https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&icon_names=add_circle,arrow_selector_tool,delete';
document.head.appendChild(materialSymbols);

const preview: Preview = {
  initialGlobals: {
    backgrounds: { value: 'dark' },
  },
};

export default preview;
