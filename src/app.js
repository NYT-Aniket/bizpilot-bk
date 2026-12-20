import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import { config } from './config.js';
import { logger } from './logger.js';
import { Activity } from './models.js';
import { authRouter, requireAuth, requireCsrf, requireWorkspace, safeRecentActivity } from './auth.js';

export const app = express();
const apiRouter = express.Router();
app.disable('x-powered-by');
if (config.TRUST_PROXY > 0) app.set('trust proxy', config.TRUST_PROXY);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
app.use(cors({ origin: (origin, callback) => callback(null, origin === config.FRONTEND_ORIGIN ? origin : false), credentials: true, methods: ['GET', 'POST', 'PATCH', 'OPTIONS'], allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Idempotency-Key'] }));
app.use(express.json({ limit: '16kb', strict: true }));
app.use(cookieParser());
app.use(pinoHttp({ logger, autoLogging: { ignore: req => req.url === '/health' }, customLogLevel: (_req, res, error) => error || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info' }));
app.use(rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false }));

app.get('/health', (_req, res) => res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({ status: mongoose.connection.readyState === 1 ? 'ok' : 'unavailable' }));
apiRouter.use('/auth', authRouter);

const periods = new Set(['week', 'month', 'last30']);
apiRouter.get('/workspaces/:workspaceId/dashboard', requireAuth, requireWorkspace, async (req, res, next) => {
  try {
    const period = req.query.period || 'week';
    if (typeof period !== 'string' || !periods.has(period)) return res.status(400).json({ error: 'Unsupported reporting period.' });
    const activity = await safeRecentActivity(req.auth.workspaceId);
    const points = period === 'week'
      ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      : period === 'month' ? ['W1', 'W2', 'W3', 'W4'] : ['30d', '21d', '14d', '7d', 'Today'];
    res.set('Cache-Control', 'private, no-store');
    return res.json({
      metrics: { tasksCompleted: 0, minutesSaved: 0, exceptionsFound: 0, invoicesProcessed: 0, invoiceMatchPercent: 0 },
      recovery: { currency: 'INR', totalMinor: 0, changePercent: 0, points: points.map(label => ({ label, amountMinor: 0 })) },
      activity,
      approvals: [],
      workflows: [],
      integrations: [],
    });
  } catch (error) { next(error); }
});

const taskSchema = z.object({ description: z.string().trim().min(3).max(500) }).strict();
apiRouter.post('/workspaces/:workspaceId/tasks', requireAuth, requireWorkspace, requireCsrf, async (req, res, next) => {
  try {
    const { description } = taskSchema.parse(req.body);
    const key = req.get('idempotency-key');
    if (!key || key.length > 100) return res.status(400).json({ error: 'A valid idempotency key is required.' });
    const payloadHash = createHash('sha256').update(description).digest('hex');
    const previous = await Activity.findOne({ workspaceId: req.auth.workspaceId, actorId: req.auth.userId, idempotencyKey: key });
    if (previous) {
      if (previous.payloadHash !== payloadHash) return res.status(409).json({ error: 'This request key was already used with different content.' });
      return res.status(202).json({ id: String(previous._id), status: previous.status });
    }
    const activity = await Activity.findOneAndUpdate(
      { workspaceId: req.auth.workspaceId, actorId: req.auth.userId, idempotencyKey: key },
      { $setOnInsert: { workspaceId: req.auth.workspaceId, actorId: req.auth.userId, type: 'task', title: 'Task requested', description, status: 'requested', idempotencyKey: key, payloadHash } },
      { new: true, upsert: true, runValidators: true },
    );
    return res.status(202).json({ id: String(activity._id), status: activity.status });
  } catch (error) { next(error); }
});

app.use('/api/v1', apiRouter);
app.use((_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
app.use((error, req, res, _next) => {
  if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body must contain valid JSON.' });
  if (error?.name === 'ZodError') return res.status(400).json({ error: error.issues?.[0]?.message || 'Please check your input.' });
  if (error?.code === 11000) return res.status(409).json({ error: 'This request has already been recorded.' });
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) return res.status(400).json({ error: 'Please check your input.' });
  req.log?.error({ err: error }, 'Request failed');
  return res.status(500).json({ error: 'The server could not complete the request.' });
});
