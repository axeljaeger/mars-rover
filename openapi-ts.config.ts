import { defineConfig } from '@hey-api/openapi-ts';

const cmuxPort = process.env.CMUX_PORT ? parseInt(process.env.CMUX_PORT, 10) : null;
const backendPort = process.env.PORT_BACKEND || process.env.PORT || (cmuxPort ? cmuxPort + 1 : 3001);

export default defineConfig({
  input: `http://localhost:${backendPort}/docs-json`,
  output: 'libs/mars-rover-api/src/lib',
});
