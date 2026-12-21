/// <reference lib="webworker" />
import { createMissionSite, findMission, MissionRun } from '@mars-rover/sim';
import type { FromMissionWorker, ToMissionWorker } from './mission-play.messages';

/**
 * Runs a mission off the main thread. The worker owns the state and only
 * sends snapshots; the page sends commands. That is the split a
 * server-authoritative simulation will have later – only the transport changes.
 */
const TICK_MS = 50;
/** A long planning step must not turn into a teleport: at most this much real time per tick. */
const MAX_TICK_S = 0.25;

let run: MissionRun | null = null;
let warp = 1;
let last = 0;
let sent = 0;

const post = (message: FromMissionWorker) => postMessage(message);

addEventListener('message', ({ data }: MessageEvent<ToMissionWorker>) => {
  try {
    switch (data.type) {
      case 'start': {
        const mission = findMission(data.missionId);
        if (!mission) return post({ type: 'error', message: `unknown mission ${data.missionId}` });
        run = new MissionRun(createMissionSite(mission));
        warp = data.warp;
        sent = 0;
        last = performance.now();
        publish();
        break;
      }
      case 'warp':
        warp = data.warp;
        break;
      case 'assign':
        run?.assign(data.harvesterId, data.fieldId);
        publish();
        break;
      case 'move':
        run?.move(data.harvesterId, data.to);
        publish();
        break;
      case 'orderHarvester':
        run?.orderHarvester();
        publish();
        break;
      case 'build':
        run?.build(data.kind);
        publish();
        break;
    }
  } catch (error) {
    post({ type: 'error', message: String(error) });
  }
});

setInterval(() => {
  if (!run) return;
  const now = performance.now();
  const realS = Math.min(MAX_TICK_S, (now - last) / 1000);
  last = now;
  if (warp > 0) {
    run.advance(realS * warp);
    publish();
  }
  // Planning inside advance() may have taken a while; do not count it as driving time.
  last = performance.now();
}, TICK_MS);

function publish() {
  if (!run) return;
  const events = run.events.slice(sent);
  sent = run.events.length;
  post({ type: 'state', state: run.state, events });
}
