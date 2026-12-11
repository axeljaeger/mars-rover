import { BadRequestException } from '@nestjs/common';
import type { VehiclePositionEvent } from '@mars-rover/mars-rover-shared';
import type { MapEdge, MapNode } from '../map/map-graph';
import { shortestPath } from './shortest-path';

/** Map units per second. */
const SPEED = 2;

/** A single rover driving along the map graph. Pure state, no timers. */
export class Vehicle {
  private x = 0;
  private y = 0;
  private angle = 0;
  private currentNodeId: string | null = null;
  private targetNodeId: string | null = null;
  private path: string[] = [];
  private readonly nodesById: Map<string, MapNode>;

  constructor(
    private readonly staticObjectsId: string,
    private readonly nodes: readonly MapNode[],
    private readonly edges: readonly MapEdge[],
  ) {
    this.nodesById = new Map(nodes.map((node) => [node.stableIndex, node]));
    const start = nodes[0];
    if (start) {
      ({ x: this.x, y: this.y } = start);
      this.currentNodeId = start.stableIndex;
    }
  }

  driveTo(targetNodeId: string) {
    if (!this.currentNodeId) {
      throw new BadRequestException('Map has no nodes');
    }
    const path = shortestPath(this.nodes, this.edges, this.currentNodeId, targetNodeId);
    if (!path) {
      throw new BadRequestException('No path found to target node');
    }
    this.targetNodeId = targetNodeId;
    this.path = path.slice(1);
  }

  /** Advances the vehicle by `dt` seconds. */
  step(dt: number) {
    const next = this.path.length > 0 ? this.nodesById.get(this.path[0]) : undefined;
    if (!next) {
      this.path = [];
      return;
    }

    const dx = next.x - this.x;
    const dy = next.y - this.y;
    const distance = Math.hypot(dx, dy);
    const travel = SPEED * dt;

    if (distance <= travel) {
      ({ x: this.x, y: this.y } = next);
      this.currentNodeId = next.stableIndex;
      this.path.shift();
      if (this.path.length === 0) this.targetNodeId = null;
    } else {
      this.angle = Math.atan2(dy, dx);
      this.x += Math.cos(this.angle) * travel;
      this.y += Math.sin(this.angle) * travel;
    }
  }

  snapshot(): VehiclePositionEvent {
    return {
      type: 'vehicle-position',
      staticObjectsId: this.staticObjectsId,
      x: this.x,
      y: this.y,
      angle: this.angle,
      currentNodeId: this.currentNodeId,
      targetNodeId: this.targetNodeId,
      path: [...this.path],
    };
  }
}
