import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import type { HarvesterState, SimEvent } from '@mars-rover/sim';
import type { CraterSiteParams } from './crater-site';
import type { FromSimWorker, ToSimWorker } from './harvester-run.messages';

/** How many log lines the page keeps. */
const LOG_LENGTH = 6;

/**
 * Page side of the harvester simulation: starts the worker and exposes its
 * snapshots as signals. Provided per page, so the worker ends with it.
 */
@Injectable()
export class HarvesterRun {
  private worker: Worker | null = null;

  readonly state = signal<HarvesterState | null>(null);
  readonly log = signal<readonly SimEvent[]>([]);
  readonly error = signal<string | null>(null);
  /** Simulated seconds per real second. */
  readonly warp = signal(60);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  start(site: CraterSiteParams, fieldId: string) {
    this.stop();
    this.worker = new Worker(new URL('./harvester-run.worker', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<FromSimWorker>) => {
      if (data.type === 'error') return this.error.set(data.message);
      this.state.set(data.state);
      if (data.events.length) this.log.update((log) => [...data.events.toReversed(), ...log].slice(0, LOG_LENGTH));
    };
    this.send({ type: 'start', site, fieldId, warp: this.warp() });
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

  private send(message: ToSimWorker) {
    this.worker?.postMessage(message);
  }
}
