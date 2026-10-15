import { waitForPortOpen } from '@nx/node/utils';

export async function setup() {
  // Start services that that the app needs to run (e.g. database, docker-compose, etc.).
  console.log('\nSetting up...\n');

  const host = process.env.HOST ?? 'localhost';
  const port = Number(
    process.env.PORT_BACKEND ??
      process.env.PORT ??
      (process.env.CMUX_PORT ? Number(process.env.CMUX_PORT) + 1 : 3001),
  );
  await waitForPortOpen(port, { host });
}
