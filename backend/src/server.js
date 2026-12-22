'use strict';

const { createApp } = require('./app');

const port = Number(process.env.PORT) || 4000;
const app = createApp();

const server = app.listen(port, () => {
  console.log(JSON.stringify({ level: 'info', msg: `task API listening on port ${port}` }));
});

// Stop cleanly when Docker or Kubernetes asks the container to shut down.
function shutdown(signal) {
  console.log(JSON.stringify({ level: 'info', msg: `${signal} received, shutting down` }));
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));