import pino from 'pino';
import { config } from './config.js';

export const logger = pino({
  level: config.NODE_ENV === 'test' ? 'silent' : config.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers.set-cookie', 'password', 'passwordHash', 'token', 'csrfToken'],
    censor: '[REDACTED]',
  },
  base: { service: 'bizpilot-api' },
});
