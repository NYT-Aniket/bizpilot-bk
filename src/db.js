import mongoose from 'mongoose';
import { config } from './config.js';
import { logger } from './logger.js';
import { Activity, User } from './models.js';

mongoose.set('strictQuery', true);
mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
mongoose.connection.on('error', error => logger.error({ err: error }, 'MongoDB connection error'));
mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));

export async function connectDatabase() {
  await mongoose.connect(config.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 10,
    autoIndex: true,
  });
  await Promise.all([User.init(), Activity.init()]);
}
