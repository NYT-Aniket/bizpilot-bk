import { app } from './app.js';
import { config } from './config.js';
import { logger } from './logger.js';
import { connectDatabase } from './db.js';

let server;
try {
  await connectDatabase();
  server = app.listen(config.PORT, () => logger.info({ port: config.PORT }, 'BizPilot API listening'));
} catch (error) {
  logger.fatal({ err: error }, 'Server startup failed');
  process.exit(1);
}

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down');
  server?.close(async () => {
    const mongoose = await import('mongoose');
    await mongoose.default.disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
