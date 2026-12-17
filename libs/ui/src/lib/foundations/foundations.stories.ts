import type { Meta, StoryObj } from '@storybook/angular-vite';

const meta: Meta = {
  title: 'Design System/Foundations',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

const colorGroups: { name: string; tokens: string[] }[] = [
  {
    name: 'Flächen',
    tokens: [
      '--mr-bg',
      '--mr-surface',
      '--mr-surface-strong',
      '--mr-line',
      '--mr-line-strong',
    ],
  },
  { name: 'Text', tokens: ['--mr-text', '--mr-text-muted'] },
  {
    name: 'Signal',
    tokens: ['--mr-accent', '--mr-go', '--mr-warn', '--mr-danger', '--mr-mars'],
  },
];

export const Colors: Story = {
  render: () => ({
    props: { colorGroups },
    template: `
      <div style="display:grid; gap:2rem">
        @for (group of colorGroups; track group.name) {
          <section>
            <h3 class="hud-label">{{ group.name }}</h3>
            <div style="display:flex; flex-wrap:wrap; gap:1rem">
              @for (token of group.tokens; track token) {
                <figure style="margin:0; width:9rem">
                  <div class="hud-chamfer" [style.background]="'var(' + token + ')'" style="height:4rem"></div>
                  <figcaption style="font-family:var(--mr-font-mono); font-size:.75rem; margin-top:.4rem; color:var(--mr-text-muted)">{{ token }}</figcaption>
                </figure>
              }
            </div>
          </section>
        }
      </div>`,
  }),
};

export const Typography: Story = {
  render: () => ({
    template: `
      <div style="display:grid; gap:1.75rem; max-width: 52rem">
        <section>
          <span class="hud-label">Display · --mr-font-display · Michroma (frei, Eurostile/Microgramma-Stil)</span>
          <p style="font-family:var(--mr-font-display); font-size:2.25rem; margin:.5rem 0; text-transform:uppercase; letter-spacing:.04em">Mission Control</p>
          <p style="font-family:var(--mr-font-display); font-size:1.25rem; margin:.5rem 0">Eisenerz-Sammler · Kraterrand 25°</p>
          <p style="font-family:var(--mr-font-display); font-size:.9rem; margin:.5rem 0">ABCDEFGHIJKLMNOPQRSTUVWXYZ ÄÖÜ · abcdefghijklmnopqrstuvwxyz äöüß · 0123456789</p>
        </section>
        <section>
          <span class="hud-label">Text · --mr-font-ui · Inter</span>
          <p style="font-family:var(--mr-font-ui); font-size:1rem; line-height:1.5; margin:.5rem 0">
            Der Sammler plant seine Route über das Höhenfeld: Steigung, Energie und Wendekosten
            fließen in die Kosten ein. Vor jeder Fahrt bleibt eine Rückkehrreserve übrig.
          </p>
        </section>
        <section>
          <span class="hud-label">Mono · --mr-font-mono</span>
          <p style="font-family:var(--mr-font-mono); font-size:.9rem; margin:.5rem 0">x=128.4 y=64.0 heading=045° battery=72%</p>
        </section>
        <section>
          <span class="hud-label">Label · .hud-label</span>
          <p class="hud-label" style="margin:.5rem 0">Routenplaner</p>
        </section>
      </div>`,
  }),
};
