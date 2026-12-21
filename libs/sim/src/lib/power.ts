import { z } from 'zod';

/**
 * Energy at the base. The ship generates a little power and keeps a small
 * store; solar fields add generation, battery storage adds a large, fast
 * buffer. Everything the harvester charges comes out of this system – there
 * is no free energy at the charger any more.
 *
 * Within one tick, the charger draws first from what is generated right now,
 * then from the stores. What nobody draws fills the stores; what does not fit
 * is curtailed (the solar fields are throttled).
 */
export const PowerSpecSchema = z
  .object({
    shipKW: z.number().min(0).default(0.4).describe("The ship's own generation (its panels and fuel cell trickle)"),
    shipStoreKWh: z.number().min(0).default(1).describe("The ship's own small battery"),
    shipStoreKW: z.number().positive().default(1.5).describe("Discharge limit of the ship's battery"),
    solarKW: z.number().min(0).default(0.6).describe('Generation per solar field, sun overhead'),
    sun: z
      .object({
        noonS: z.number().describe('Mission time of local noon (negative: the mission starts in the afternoon)'),
        halfDayS: z.number().positive().describe('Noon to sunset'),
      })
      .optional()
      .describe('Day and night for the solar fields; without it the sun stands still overhead'),
    storageKWh: z.number().min(0).default(4).describe('Capacity per battery storage'),
    storageKW: z.number().positive().default(5).describe('Charge and discharge limit per battery storage'),
  })
  .meta({ id: 'PowerSpec' });

export type PowerSpec = z.output<typeof PowerSpecSchema>;

/** One energy store: the ship's battery or a battery storage building. */
interface Store {
  readonly id: string;
  readonly capacityJ: number;
  /** Charge and discharge limit. */
  readonly maxW: number;
  energyJ: number;
}

export interface PowerState {
  /** Generation right now. */
  readonly generationW: number;
  /** What went into the harvester in the last tick. */
  readonly chargingW: number;
  readonly storedJ: number;
  readonly storeCapacityJ: number;
  readonly solarFields: number;
  readonly storages: number;
  /** Energy thrown away because every store was full. */
  readonly curtailedJ: number;
  /** How high the sun is: 1 overhead, 0 at night. */
  readonly sun: number;
  /** Mission time of the next sunset, if the sun is still up and there is a day cycle. */
  readonly sunsetS: number | null;
}

const kWh = (value: number) => value * 3.6e6;

export class PowerGrid {
  readonly spec: PowerSpec;
  private readonly stores: Store[];
  private solarFields = 0;
  private budgetJ = 0;
  private tickS = 0;
  private drawnJ = 0;
  private storeDrawJ = new Map<string, number>();
  private chargingW = 0;
  private curtailedJ = 0;
  private t = 0;

  constructor(spec: z.input<typeof PowerSpecSchema> = {}) {
    this.spec = PowerSpecSchema.parse(spec);
    const capacityJ = kWh(this.spec.shipStoreKWh);
    // The ship lands with its store full.
    this.stores = [{ id: 'ship', capacityJ, maxW: this.spec.shipStoreKW * 1000, energyJ: capacityJ }];
  }

  get generationW(): number {
    return this.generationAt(this.t);
  }

  /** Solar output factor at mission time `t`: a cosine from noon to sunset, nothing at night. */
  sunAt(t: number): number {
    const { sun } = this.spec;
    if (!sun) return 1;
    const angle = ((t - sun.noonS) / sun.halfDayS) * (Math.PI / 2);
    return Math.abs(angle) >= Math.PI / 2 ? 0 : Math.cos(angle);
  }

  private generationAt(t: number): number {
    return (this.spec.shipKW + this.solarFields * this.spec.solarKW * this.sunAt(t)) * 1000;
  }

  get state(): PowerState {
    return {
      generationW: this.generationW,
      chargingW: this.chargingW,
      storedJ: this.stores.reduce((sum, s) => sum + s.energyJ, 0),
      storeCapacityJ: this.stores.reduce((sum, s) => sum + s.capacityJ, 0),
      solarFields: this.solarFields,
      storages: this.stores.length - 1,
      curtailedJ: this.curtailedJ,
      sun: this.sunAt(this.t),
      sunsetS: this.spec.sun && this.sunAt(this.t) > 0 ? this.spec.sun.noonS + this.spec.sun.halfDayS : null,
    };
  }

  addSolarField(): void {
    this.solarFields++;
  }

  /** A new storage arrives empty. */
  addStorage(id: string): void {
    this.stores.push({ id, capacityJ: kWh(this.spec.storageKWh), maxW: this.spec.storageKW * 1000, energyJ: 0 });
  }

  /** Starts a tick of `dtS` seconds: this much is generated during it. */
  begin(dtS: number): void {
    this.tickS = dtS;
    this.budgetJ = this.generationAt(this.t + dtS / 2) * dtS;
    this.t += dtS;
    this.drawnJ = 0;
    this.storeDrawJ.clear();
  }

  /**
   * Takes up to `requestJ` during this tick: from the generation first, then
   * from the stores, each within its power limit for the tick.
   * @returns the energy actually delivered.
   */
  draw(requestJ: number): number {
    let delivered = Math.min(requestJ, this.budgetJ);
    this.budgetJ -= delivered;
    for (const store of this.stores) {
      if (delivered >= requestJ) break;
      const used = this.storeDrawJ.get(store.id) ?? 0;
      const take = Math.max(0, Math.min(requestJ - delivered, store.energyJ, store.maxW * this.tickS - used));
      store.energyJ -= take;
      this.storeDrawJ.set(store.id, used + take);
      delivered += take;
    }
    this.drawnJ += delivered;
    return delivered;
  }

  /** Ends the tick: unused generation fills the stores, the rest is curtailed. */
  end(): void {
    let surplus = this.budgetJ;
    // The ship's store first (it backs the charger), then the storages.
    for (const store of this.stores) {
      if (surplus <= 0) break;
      const room = Math.min(store.capacityJ - store.energyJ, store.maxW * this.tickS);
      const put = Math.max(0, Math.min(surplus, room));
      store.energyJ += put;
      surplus -= put;
    }
    this.curtailedJ += Math.max(0, surplus);
    this.chargingW = this.tickS > 0 ? this.drawnJ / this.tickS : 0;
    this.budgetJ = 0;
  }
}
