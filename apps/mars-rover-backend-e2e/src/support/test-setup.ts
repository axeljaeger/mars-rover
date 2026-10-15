import axios from 'axios';

// Configure axios for tests to use.
const host = process.env.HOST ?? 'localhost';
const port =
  process.env.PORT_BACKEND ??
  process.env.PORT ??
  (process.env.CMUX_PORT ? String(Number(process.env.CMUX_PORT) + 1) : '3001');
axios.defaults.baseURL = `http://${host}:${port}`;
