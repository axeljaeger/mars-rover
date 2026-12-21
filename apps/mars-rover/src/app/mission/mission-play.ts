import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import type { BuildOption, MissionEvent, MissionState } from '@mars-rover/sim';
import type { FromMissionWorker, ToMissionWorker } from './mission-play.messages';

/** How many log lines the page keeps. */
const LOG_LENGTH = 6;

/**
 * Page side of a mission: starts the worker, sends the player's commands and
 * exposes the snapshots as signals. Provided per page, so the worker ends with it.
 */
@Injectable()
export class MissionPlay {
  private worker: Worker | null = null;

  readonly state = signal<MissionState | null>(null);
  readonly log = signal<readonly MissionEvent[]>([]);
  readonly error = signal<string | null>(null);
  /** Simulated seconds per real second; 0 = paused. */
  readonly warp = signal(0);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** Starts `missionId` running at `warp` simulated seconds per real second. */
  start(missionId: string, warp: number) {
    this.stop();
    this.warp.set(warp);
    this.worker = new Worker(new URL('./mission-play.worker', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<FromMissionWorker>) => {
      if (data.type === 'error') return this.error.set(data.message);
      this.state.set(data.state);
      if (data.events.length) this.log.update((log) => [...data.events.toReversed(), ...log].slice(0, LOG_LENGTH));
    };
    this.send({ type: 'start', missionId, warp: this.warp() });
  }

  assign(harvesterId: string, fieldId: string) {
    this.send({ type: 'assign', harvesterId, fieldId });
  }

  move(harvesterId: string, to: { x: number; z: number }) {
    this.send({ type: 'move', harvesterId, to });
  }

  orderHarvester() {
    this.send({ type: 'orderHarvester' });
  }

  build(kind: BuildOption['kind']) {
    this.send({ type: 'build', kind });
  }

  setWarp(warp: number) {
    this.warp.set(warp);
    this.send({ type: 'warp', warp });
  }

  stop() {
    this.worker?.terminate();
    this.worker = null;
    this.state.set(null);
    this.log.set([]);
    this.error.set(null);
  }

  private send(message: ToMissionWorker) {
    this.worker?.postMessage(message);
  }
}
