/// <reference lib="webworker" />
import { HarvesterSim } from '@mars-rover/sim';
import { createCraterSite } from './crater-site';
import type { FromSimWorker, ToSimWorker } from './harvester-run.messages';

/**
 * Runs the harvester simulation off the main thread. Route planning (A*,
 * the return field) takes up to a second; here it stalls the simulation for
 * a moment, never the rendering. The worker owns the state and sends
 * snapshots – the same split a server-side simulation will have later.
 */
const TICK_MS = 50;
/** A long planning step must not turn into a teleport: at most this much real time per tick. */
const MAX_TICK_S = 0.25;

let sim: HarvesterSim | null = null;
let warp = 1;
let last = 0;
let sent = 0;

const post = (message: FromSimWorker) => postMessage(message);

addEventListener('message', ({ data }: MessageEvent<ToSimWorker>) => {
  switch (data.type) {
    case 'start': {
      const { costmap, crater, layout } = createCraterSite(data.site);
      const field = crater.ore.find((deposit) => deposit.id === data.fieldId);
      if (!field) return post({ type: 'error', message: `unknown ore field ${data.fieldId}` });
      sim = new HarvesterSim({ costmap, dock: layout.dock, unload: layout.unload, field }, data.spec);
      warp = data.warp;
      sent = 0;
      last = performance.now();
      publish();
      break;
    }
    case 'warp':
      warp = data.warp;
      break;
  }
});

setInterval(() => {
  if (!sim) return;
  const now = performance.now();
  const realS = Math.min(MAX_TICK_S, (now - last) / 1000);
  last = now;
  sim.advance(realS * warp);
  publish();
  // Planning inside advance() may have taken a while; do not count it as driving time.
  last = performance.now();
}, TICK_MS);

function publish() {
  if (!sim) return;
  const events = sim.events.slice(sent);
  sent = sim.events.length;
  post({ type: 'state', state: sim.state, events });
}
