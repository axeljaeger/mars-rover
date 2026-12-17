import { describe, expect, it } from 'vitest';
import { costLowerBound, createCostmap, driveEnergyJ, evaluateMove, VehicleProfileSchema } from './costmap';
import { GridSpecSchema, NEIGHBOURS_16, toIndex } from './grid';
import { createHeightField } from './height-field';
import { computeSlopeField, degToGrade } from './slope';

const grid = GridSpecSchema.parse({ cols: 21, rows: 21, cellSize: 5 });
const center = toIndex(grid, 10, 10);

/** A plane rising towards +z (north) at the given angle. */
const ramp = (deg: number) => createHeightField(grid, (_x, z) => degToGrade(deg) * z);

describe('computeSlopeField', () => {
  it('recovers gradient and angle of a plane', () => {
    const slope = computeSlopeField(ramp(20));
    expect(slope.gradX[center]).toBeCloseTo(0);
    expect(slope.gradZ[center]).toBeCloseTo(degToGrade(20));
    expect(slope.slopeDeg[center]).toBeCloseTo(20, 3);
    // Border nodes use one-sided differences and still see the same plane.
    expect(slope.slopeDeg[0]).toBeCloseTo(20, 3);
  });
});

describe('evaluateMove', () => {
  const costmap = createCostmap(ramp(30));
  const north = { di: 0, dj: 1 };
  const south = { di: 0, dj: -1 };
  const east = { di: 1, dj: 0 };
  const northEastish = { di: 2, dj: 1 };

  it('blocks climbing or descending a 30° slope head-on with a 25° limit', () => {
    expect(evaluateMove(costmap, center, north).blocked).toBe('pitch');
    expect(evaluateMove(costmap, center, south).blocked).toBe('pitch');
  });

  it('allows a diagonal traverse of the same slope', () => {
    const move = evaluateMove(costmap, center, northEastish);
    expect(move.blocked).toBeNull();
    expect(move.pitchDeg).toBeGreaterThan(10);
    expect(move.pitchDeg).toBeLessThan(25);
    expect(move.rollDeg).toBeGreaterThan(0);
  });

  it('measures side tilt when driving along the contour', () => {
    const move = evaluateMove(costmap, center, east);
    expect(move.pitchDeg).toBeCloseTo(0);
    expect(move.rollDeg).toBeCloseTo(30, 3);
    expect(evaluateMove(createCostmap(ramp(35)), center, east).blocked).toBe('roll');
  });

  it('charges more for uphill than for downhill', () => {
    const gentle = createCostmap(ramp(10));
    const up = evaluateMove(gentle, center, north);
    const down = evaluateMove(gentle, center, south);
    expect(up.blocked).toBeNull();
    expect(down.blocked).toBeNull();
    expect(up.energyJ).toBeGreaterThan(3 * down.energyJ);
    expect(up.cost).toBeGreaterThan(down.cost);
  });

  it('honours a custom pitch limit', () => {
    const steepClimber = createCostmap(ramp(30), { vehicle: { maxPitchDeg: 35, maxRollDeg: 40 } });
    expect(evaluateMove(steepClimber, center, north).blocked).toBeNull();
  });

  it('blocks obstacles and the grid edge', () => {
    const obstacles = new Uint8Array(grid.cols * grid.rows);
    obstacles[toIndex(grid, 11, 10)] = 1;
    const rocky = createCostmap(ramp(0), {}, obstacles);
    expect(evaluateMove(rocky, center, east).blocked).toBe('obstacle');
    expect(evaluateMove(rocky, toIndex(grid, 20, 0), east).blocked).toBe('outside');
  });

  it('does not let diagonal or knight moves slip past obstacles', () => {
    const obstacles = new Uint8Array(grid.cols * grid.rows);
    obstacles[toIndex(grid, 11, 10)] = 1;
    const rocky = createCostmap(ramp(0), {}, obstacles);
    expect(evaluateMove(rocky, center, { di: 1, dj: 1 }).blocked).toBe('obstacle');
    expect(evaluateMove(rocky, center, { di: 2, dj: 1 }).blocked).toBe('obstacle');
    expect(evaluateMove(rocky, center, { di: 2, dj: -1 }).blocked).toBe('obstacle');
    expect(evaluateMove(rocky, center, { di: -1, dj: 1 }).blocked).toBeNull();
    expect(evaluateMove(rocky, center, { di: 1, dj: 2 }).blocked).toBeNull();
  });
});

describe('roughness', () => {
  it('is zero on a plane and adds cost on bumpy ground', () => {
    const plane = createCostmap(ramp(10));
    expect(Math.max(...plane.roughness)).toBeLessThan(1e-4);

    const bumpy = createCostmap(createHeightField(grid, (x, z) => degToGrade(10) * z + ((x / 5 + z / 5) % 2) * 0.5));
    expect(bumpy.roughness[center]).toBeGreaterThan(0.2);
    const north = { di: 0, dj: 1 };
    expect(evaluateMove(bumpy, center, north).cost).toBeGreaterThan(evaluateMove(plane, center, north).cost);
  });
});

describe('driveEnergyJ', () => {
  const vehicle = VehicleProfileSchema.parse({});

  it('is rolling resistance on flat ground', () => {
    const expected = (vehicle.massKg * vehicle.gravity * vehicle.rollingResistance * 100) / vehicle.drivetrainEfficiency;
    expect(driveEnergyJ(vehicle, 100, 0)).toBeCloseTo(expected);
  });

  it('never goes negative downhill', () => {
    expect(driveEnergyJ(vehicle, 10, -8)).toBe(0);
  });
});

describe('costLowerBound', () => {
  it('never exceeds the cost of any single move on rough terrain', () => {
    const bumpy = createCostmap(createHeightField(grid, (x, z) => 4 * Math.sin(x / 7) * Math.cos(z / 9)), {
      vehicle: { maxPitchDeg: 80, maxRollDeg: 80 },
    });
    for (const step of NEIGHBOURS_16) {
      const move = evaluateMove(bumpy, center, step);
      const to = toIndex(grid, 10 + step.di, 10 + step.dj);
      expect(costLowerBound(bumpy, center, to)).toBeLessThanOrEqual(move.cost + 1e-9);
    }
  });
});
