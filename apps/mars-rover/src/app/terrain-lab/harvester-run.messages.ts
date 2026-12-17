import type { HarvesterSpec, HarvesterState, SimEvent } from '@mars-rover/sim';
import type { CraterSiteParams } from './crater-site';

/** Page → simulation worker. */
export type ToSimWorker =
  | {
      readonly type: 'start';
      readonly site: CraterSiteParams;
      readonly fieldId: string;
      readonly spec?: Partial<HarvesterSpec>;
      readonly warp: number;
    }
  | { readonly type: 'warp'; readonly warp: number };

/** Simulation worker → page, a few times per second. */
export type FromSimWorker =
  | { readonly type: 'state'; readonly state: HarvesterState; readonly events: readonly SimEvent[] }
  | { readonly type: 'error'; readonly message: string };
