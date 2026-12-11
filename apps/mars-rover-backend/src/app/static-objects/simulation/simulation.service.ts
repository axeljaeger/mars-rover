import {
  BadRequestException,
  Injectable,
  NotFoundException,
  type MessageEvent,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { map, Subject, type Observable } from 'rxjs';
import type { StaticObjectsDto, VehiclePositionEvent } from '@mars-rover/mars-rover-shared';
import { StaticObjects } from '../schemas/static-objects.schema';
import { toStaticObjectsDto } from '../static-objects.mapper';
import { Vehicle } from './vehicle';

const TICK_MS = 100;

interface RunningSimulation {
  vehicle: Vehicle;
  timer: NodeJS.Timeout;
}

/**
 * Runs one in-memory rover simulation per map and publishes its position as
 * Server-Sent Events. State is process-local: on restart all simulations stop.
 */
@Injectable()
export class SimulationService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly running = new Map<string, RunningSimulation>();
  private readonly streams = new Map<string, Subject<VehiclePositionEvent>>();

  constructor(@InjectModel(StaticObjects.name) private readonly model: Model<StaticObjects>) {}

  /** Simulations do not survive a restart, so neither may the persisted flag. */
  async onApplicationBootstrap() {
    await this.model.updateMany({ isRunning: true }, { isRunning: false }).exec();
  }

  onModuleDestroy() {
    for (const id of this.running.keys()) this.halt(id);
  }

  async startSimulation(id: string): Promise<StaticObjectsDto> {
    const doc = await this.model.findById(id).exec();
    if (!doc) throw new NotFoundException('Map not found');

    this.halt(id);
    const vehicle = new Vehicle(id, doc.nodes, doc.edges);
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      vehicle.step((now - last) / 1000);
      last = now;
      this.stream(id).next(vehicle.snapshot());
    }, TICK_MS);
    this.running.set(id, { vehicle, timer });

    doc.isRunning = true;
    await doc.save();
    return toStaticObjectsDto(doc);
  }

  async stopSimulation(id: string): Promise<StaticObjectsDto> {
    this.halt(id);
    const doc = await this.model.findByIdAndUpdate(id, { isRunning: false }, { returnDocument: 'after' }).exec();
    if (!doc) throw new NotFoundException('Map not found');
    return toStaticObjectsDto(doc);
  }

  async driveToNode(id: string, targetNodeId: string): Promise<void> {
    const simulation = this.running.get(id);
    if (!simulation) throw new BadRequestException('Simulation is not running');
    simulation.vehicle.driveTo(targetNodeId);
  }

  getStream(id: string): Observable<MessageEvent> {
    return this.stream(id).pipe(map((data) => ({ data })));
  }

  private stream(id: string) {
    let subject = this.streams.get(id);
    if (!subject) {
      subject = new Subject<VehiclePositionEvent>();
      this.streams.set(id, subject);
    }
    return subject;
  }

  private halt(id: string) {
    const simulation = this.running.get(id);
    if (simulation) {
      clearInterval(simulation.timer);
      this.running.delete(id);
    }
  }
}
