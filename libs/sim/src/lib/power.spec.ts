import { describe, expect, it } from 'vitest';
import { PowerGrid } from './power';

const kWh = (j: number) => j / 3.6e6;
const tick = (grid: PowerGrid, dtS: number, requestJ = 0) => {
  grid.begin(dtS);
  const got = requestJ ? grid.draw(requestJ) : 0;
  grid.end();
  return got;
};

describe('PowerGrid', () => {
  it('starts with the ship generating and its store full', () => {
    const grid = new PowerGrid({ shipKW: 0.4, shipStoreKWh: 1 });
    expect(grid.state.generationW).toBe(400);
    expect(kWh(grid.state.storedJ)).toBeCloseTo(1);
  });

  it('serves a charger from generation first, then from the store within its limit', () => {
    const grid = new PowerGrid({ shipKW: 0.4, shipStoreKWh: 1, shipStoreKW: 1.5 });
    // Asking for 6 kW for 10 s: 0.4 kW generated + 1.5 kW from the store.
    const got = tick(grid, 10, 6000 * 10);
    expect(got).toBeCloseTo(1900 * 10);
    expect(grid.state.chargingW).toBeCloseTo(1900);
    expect(kWh(grid.state.storedJ)).toBeCloseTo(1 - 15000 / 3.6e6);
  });

  it('runs dry: with the store empty only the generation is left', () => {
    const grid = new PowerGrid({ shipKW: 0.4, shipStoreKWh: 0.01 });
    for (let k = 0; k < 10; k++) tick(grid, 10, 6000 * 10);
    expect(tick(grid, 10, 6000 * 10)).toBeCloseTo(4000);
  });

  it('puts surplus into the stores and curtails what does not fit', () => {
    const grid = new PowerGrid({ shipKW: 0.4, shipStoreKWh: 1, solarKW: 1 });
    grid.addSolarField();
    tick(grid, 3600);
    expect(kWh(grid.state.curtailedJ)).toBeCloseTo(1.4);
    grid.addStorage('battery');
    tick(grid, 3600);
    expect(kWh(grid.state.storedJ)).toBeCloseTo(2.4);
  });

  it('lets a battery storage charge fast', () => {
    const grid = new PowerGrid({ shipKW: 0.4, shipStoreKWh: 1, shipStoreKW: 1.5, storageKWh: 3, storageKW: 5 });
    grid.addStorage('battery');
    tick(grid, 3 * 3600); // fill it with the ship's surplus
    expect(tick(grid, 10, 8000 * 10)).toBeCloseTo((400 + 1500 + 5000) * 10);
  });

  it('follows the sun: full at noon, a cosine towards sunset, nothing at night', () => {
    const grid = new PowerGrid({ shipKW: 0.4, solarKW: 1.5, sun: { noonS: 0, halfDayS: 7200 } });
    grid.addSolarField();
    expect(grid.state).toMatchObject({ sun: 1, sunsetS: 7200 });
    expect(grid.generationW).toBeCloseTo(1900);
    tick(grid, 3600);
    expect(grid.state.sun).toBeCloseTo(Math.SQRT1_2);
    tick(grid, 3600);
    expect(grid.state).toMatchObject({ sun: 0, sunsetS: null });
    // The ship's own trickle goes on through the night.
    expect(grid.generationW).toBeCloseTo(400);
  });
});
