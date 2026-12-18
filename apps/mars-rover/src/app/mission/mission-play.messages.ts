import type { BuildOption, MissionEvent, MissionState } from '@mars-rover/sim';

/** Page → mission worker. */
export type ToMissionWorker =
  | { readonly type: 'start'; readonly missionId: string; readonly warp: number }
  | { readonly type: 'warp'; readonly warp: number }
  | { readonly type: 'assign'; readonly harvesterId: string; readonly fieldId: string }
  | { readonly type: 'move'; readonly harvesterId: string; readonly to: { readonly x: number; readonly z: number } }
  | { readonly type: 'orderHarvester' }
  | { readonly type: 'build'; readonly kind: BuildOption['kind'] };

/** Mission worker → page, a few times per second. */
export type FromMissionWorker =
  | { readonly type: 'state'; readonly state: MissionState; readonly events: readonly MissionEvent[] }
  | { readonly type: 'error'; readonly message: string };
