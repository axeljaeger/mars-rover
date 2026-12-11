import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { StaticObjects, Node, Edge } from './schemas/static-objects.schema';
import { Subject, Observable } from 'rxjs';
import { toStaticObjectsDto } from './static-objects.mapper';
import type { StaticObjectsDto } from '@mars-rover/mars-rover-shared';

class SimulationInstance {
  private updateInterval: NodeJS.Timeout | null = null;
  private currentX = 0;
  private currentY = 0;
  private currentNodeId: string | null = null;
  private targetNodeId: string | null = null;
  private path: string[] = []; // List of stableIndices of nodes
  private speed = 2.0; // Units per second
  private lastUpdateTime = Date.now();
  private angle = 0;

  constructor(
    public readonly staticObjectsId: string,
    private readonly nodes: Node[],
    private readonly edges: Edge[],
    private readonly eventSubject: Subject<any>
  ) {
    // Start vehicle at the first node if it exists
    if (nodes.length > 0) {
      this.currentX = nodes[0].x;
      this.currentY = nodes[0].y;
      this.currentNodeId = nodes[0].stableIndex;
    }
    this.startLoop();
  }

  private startLoop() {
    this.lastUpdateTime = Date.now();
    this.updateInterval = setInterval(() => {
      this.update();
    }, 100);
  }

  private update() {
    const now = Date.now();
    const dt = (now - this.lastUpdateTime) / 1000.0;
    this.lastUpdateTime = now;

    if (this.path.length > 0) {
      const nextNodeId = this.path[0];
      const nextNode = this.nodes.find(n => n.stableIndex === nextNodeId);
      if (nextNode) {
        const dx = nextNode.x - this.currentX;
        const dy = nextNode.y - this.currentY;
        const distance = Math.hypot(dx, dy);
        const stepDistance = this.speed * dt;

        if (distance <= stepDistance) {
          this.currentX = nextNode.x;
          this.currentY = nextNode.y;
          this.currentNodeId = nextNode.stableIndex;
          this.path.shift();
        } else {
          this.angle = Math.atan2(dy, dx);
          this.currentX += Math.cos(this.angle) * stepDistance;
          this.currentY += Math.sin(this.angle) * stepDistance;
        }
      } else {
        // Next node not found, clear path
        this.path = [];
      }
    }

    // Emit event with NestJS SSE format
    this.eventSubject.next({
      data: {
        type: 'vehicle-position',
        staticObjectsId: this.staticObjectsId,
        x: this.currentX,
        y: this.currentY,
        angle: this.angle,
        currentNodeId: this.currentNodeId,
        targetNodeId: this.targetNodeId,
        path: this.path,
      }
    });
  }

  public driveTo(targetNodeId: string) {
    if (!this.currentNodeId) {
      if (this.nodes.length > 0) {
        this.currentNodeId = this.nodes[0].stableIndex;
      } else {
        return;
      }
    }
    this.targetNodeId = targetNodeId;
    const path = this.findShortestPath(this.currentNodeId, targetNodeId);
    if (path) {
      // The first node in the path is the currentNodeId. We skip it.
      this.path = path.slice(1);
    } else {
      throw new BadRequestException('No path found to target node');
    }
  }

  private findShortestPath(startNodeId: string, endNodeId: string): string[] | null {
    const nodes = this.nodes;
    const edges = this.edges;

    const adjacencyList = new Map<string, string[]>();
    for (const node of nodes) {
      adjacencyList.set(node.stableIndex, []);
    }
    for (const edge of edges) {
      // Treat edges as bidirectional
      adjacencyList.get(edge.from)?.push(edge.to);
      adjacencyList.get(edge.to)?.push(edge.from);
    }

    const distances = new Map<string, number>();
    const previous = new Map<string, string | null>();
    const queue: string[] = [];

    for (const node of nodes) {
      distances.set(node.stableIndex, node.stableIndex === startNodeId ? 0 : Infinity);
      previous.set(node.stableIndex, null);
      queue.push(node.stableIndex);
    }

    const nodeMap = new Map<string, Node>(nodes.map(n => [n.stableIndex, n]));
    const getDistance = (id1: string, id2: string) => {
      const n1 = nodeMap.get(id1);
      const n2 = nodeMap.get(id2);
      if (!n1 || !n2) return Infinity;
      return Math.hypot(n1.x - n2.x, n1.y - n2.y);
    };

    while (queue.length > 0) {
      queue.sort((a, b) => (distances.get(a) ?? Infinity) - (distances.get(b) ?? Infinity));
      const u = queue.shift()!;

      if (u === endNodeId) {
        if (distances.get(u) === Infinity) return null;
        const path: string[] = [];
        let curr: string | null = u;
        while (curr !== null) {
          path.unshift(curr);
          curr = previous.get(curr) ?? null;
        }
        return path;
      }

      if (distances.get(u) === Infinity) break;

      const neighbors = adjacencyList.get(u) ?? [];
      for (const neighbor of neighbors) {
        if (!queue.includes(neighbor)) continue;
        const alt = (distances.get(u) ?? 0) + getDistance(u, neighbor);
        if (alt < (distances.get(neighbor) ?? Infinity)) {
          distances.set(neighbor, alt);
          previous.set(neighbor, u);
        }
      }
    }

    return null;
  }

  public stop() {
    if (this.updateInterval) {
      clearInterval(this.updateInterval);
      this.updateInterval = null;
    }
  }
}

@Injectable()
export class SimulationService {
  private activeSimulations = new Map<string, SimulationInstance>();
  private subjects = new Map<string, Subject<any>>();

  constructor(
    @InjectModel(StaticObjects.name) private staticObjectsModel: Model<StaticObjects>
  ) {}

  getOrCreateSubject(staticObjectsId: string): Subject<any> {
    let sub = this.subjects.get(staticObjectsId);
    if (!sub) {
      sub = new Subject<any>();
      this.subjects.set(staticObjectsId, sub);
    }
    return sub;
  }

  async startSimulation(staticObjectsId: string): Promise<StaticObjectsDto> {
    const doc = await this.staticObjectsModel.findById(staticObjectsId).exec();
    if (!doc) {
      throw new NotFoundException('StaticObjects not found');
    }

    // Stop existing if any
    const existing = this.activeSimulations.get(staticObjectsId);
    if (existing) {
      existing.stop();
    }

    const sub = this.getOrCreateSubject(staticObjectsId);
    const instance = new SimulationInstance(staticObjectsId, doc.nodes, doc.edges, sub);
    this.activeSimulations.set(staticObjectsId, instance);

    // Update database status
    doc.isRunning = true;
    await doc.save();

    return toStaticObjectsDto(doc);
  }

  async stopSimulation(staticObjectsId: string): Promise<StaticObjectsDto> {
    const doc = await this.staticObjectsModel.findById(staticObjectsId).exec();
    if (!doc) {
      throw new NotFoundException('StaticObjects not found');
    }

    const instance = this.activeSimulations.get(staticObjectsId);
    if (instance) {
      instance.stop();
      this.activeSimulations.delete(staticObjectsId);
    }

    doc.isRunning = false;
    await doc.save();

    return toStaticObjectsDto(doc);
  }

  async driveToNode(staticObjectsId: string, targetNodeId: string): Promise<void> {
    const instance = this.activeSimulations.get(staticObjectsId);
    if (!instance) {
      throw new BadRequestException('Simulation is not running');
    }
    instance.driveTo(targetNodeId);
  }

  getStream(staticObjectsId: string): Observable<any> {
    return this.getOrCreateSubject(staticObjectsId).asObservable();
  }
}
