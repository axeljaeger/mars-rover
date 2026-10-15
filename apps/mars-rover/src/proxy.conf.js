const cmuxPort = process.env.CMUX_PORT ? parseInt(process.env.CMUX_PORT, 10) : null;
const backendPort = process.env.PORT_BACKEND || (cmuxPort ? cmuxPort + 1 : 3001);

module.exports = {
  "/api/**": {
    "target": `http://localhost:${backendPort}`,
    "secure": false
  }
};
