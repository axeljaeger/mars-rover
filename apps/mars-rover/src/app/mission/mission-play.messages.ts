import type { MissionState, SimEvent } from '@mars-rover/sim';

/** Page → mission worker. */
export type ToMissionWorker =
  | { readonly type: 'start'; readonly missionId: string; readonly warp: number }
  | { readonly type: 'warp'; readonly warp: number }
  | { readonly type: 'assign'; readonly fieldId: string };

/** Mission worker → page, a few times per second. */
export type FromMissionWorker =
  | { readonly type: 'state'; readonly state: MissionState; readonly events: readonly SimEvent[] }
  | { readonly type: 'error'; readonly message: string };
