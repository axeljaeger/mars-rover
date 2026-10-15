import { signalStore, withMethods, withState, patchState } from '@ngrx/signals';

import type { StaticObjectsDto } from '@mars-rover-api/types.gen';
import {
  staticObjectsControllerAddNode,
  staticObjectsControllerDeleteNode,
  staticObjectsControllerGetNodeIndexMap,
  staticObjectsControllerAddEdge,
  staticObjectsControllerDeleteEdge,
  staticObjectsControllerGetEdgeIndexMap,
  staticObjectsControllerGetStaticObject,
  staticObjectsControllerRenameStaticObjects,
  staticObjectsControllerStartSimulation,
  staticObjectsControllerStopSimulation
} from '@mars-rover-api';

export type ToolMode = 'select' | 'add' | 'edge';

export type NodeIndexMapEntry = {
  thinInstanceIndex: number;
  stableIndex: string;
};

export type EdgeIndexMapEntry = {
  thinInstanceIndex: number;
  stableIndex: string;
};

type MarsState = {
  toolMode: ToolMode;
  name: string;
  staticObjects: StaticObjectsDto | null;
  isLoading: boolean;
};

const initialState: MarsState = {
  toolMode: 'select',
  name: '',
  staticObjects: null,
  isLoading: false,
};

export const MarsStore = signalStore(
  withState(initialState),
  withMethods((store) => ({
    setToolMode: (toolMode: ToolMode) => {
      patchState(store, { toolMode });
    },
    async loadStaticObjects(id: string): Promise<void> {
      console.log('Loading static objects with ID:', id);

      const res = await staticObjectsControllerGetStaticObject({ path: { id } });
      if (res.data) {
        patchState(store, { staticObjects: res.data, isLoading: false });
      } else {
        patchState(store, { staticObjects: null, isLoading: false });
      }
    },
    async renameStaticObjects(id: string, name: string): Promise<void> {
      const res = await staticObjectsControllerRenameStaticObjects({ path: { id }, body: { name } });
      if (res.data) {
        patchState(store, { staticObjects: res.data, isLoading: false });
      } else {
        patchState(store, { staticObjects: null, isLoading: false });
      }
    },
    async addNode(id: string, x: number, y: number): Promise<void> {
      patchState(store, { isLoading: true });
      try {
        const res = await staticObjectsControllerAddNode({ path: { id }, body: { name: id, x, y } });
        if (res.data) {
          patchState(store, { staticObjects: res.data, isLoading: false });
        } else {
          patchState(store, { staticObjects: null, isLoading: false });
        }
      } finally {
        patchState(store, { isLoading: false });
      }
    },
    async getNodeIndexMap(id: string): Promise<NodeIndexMapEntry[]> {
      const res = await staticObjectsControllerGetNodeIndexMap({ path: { id } });
      return (res.data ?? []) as NodeIndexMapEntry[];
    },
    async deleteNode(id: string, stableIndex: string): Promise<void> {
      patchState(store, { isLoading: true });
      try {
        const res = await staticObjectsControllerDeleteNode({ path: { id, stableIndex } });
        if (res.data) {
          patchState(store, { staticObjects: res.data, isLoading: false });
        } else {
          patchState(store, { staticObjects: null, isLoading: false });
        }
      } finally {
        patchState(store, { isLoading: false });
      }
    },
    async addEdge(id: string, from: string, to: string): Promise<void> {
      patchState(store, { isLoading: true });
      try {
        const res = await staticObjectsControllerAddEdge({ path: { id }, body: { from, to } });
        if (res.data) {
          patchState(store, { staticObjects: res.data, isLoading: false });
        } else {
          patchState(store, { staticObjects: null, isLoading: false });
        }
      } finally {
        patchState(store, { isLoading: false });
      }
    },
    async getEdgeIndexMap(id: string): Promise<EdgeIndexMapEntry[]> {
      const res = await staticObjectsControllerGetEdgeIndexMap({ path: { id } });
      return (res.data ?? []) as EdgeIndexMapEntry[];
    },
    async deleteEdge(id: string, stableIndex: string): Promise<void> {
      patchState(store, { isLoading: true });
      try {
        const res = await staticObjectsControllerDeleteEdge({ path: { id, stableIndex } });
        if (res.data) {
          patchState(store, { staticObjects: res.data, isLoading: false });
        } else {
          patchState(store, { staticObjects: null, isLoading: false });
        }
      } finally {
        patchState(store, { isLoading: false });
      }
    },
    async startSimulation(id: string): Promise<void> {
      patchState(store, { isLoading: true });
      try {
        const res = await staticObjectsControllerStartSimulation({ path: { id } });
        if (res.data) {
          patchState(store, { staticObjects: res.data });
        }
      } finally {
        patchState(store, { isLoading: false });
      }
    },
    async stopSimulation(id: string): Promise<void> {
      patchState(store, { isLoading: true });
      try {
        const res = await staticObjectsControllerStopSimulation({ path: { id } });
        if (res.data) {
          patchState(store, { staticObjects: res.data });
        }
      } finally {
        patchState(store, { isLoading: false });
      }
    },
  }))
);
