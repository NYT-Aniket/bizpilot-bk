import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { Activity, User, Workspace } from './models.js';
import { clearSessionCookie, COOKIE_NAME, hashPassword, issueSession, setSessionCookie, verifyPassword, verifySession } from './security.js';
import { config } from './config.js';

const emailSchema = z.string().trim().email().max(254).transform(value => value.toLowerCase());
const signupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: emailSchema,
  password: z.string().min(12).max(128).refine(value => /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value), 'Use upper-case, lower-case and a number.'),
  workspaceName: z.string().trim().min(2).max(100),
}).strict();
const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) }).strict();

export const authRouter = Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many sign-in attempts. Try again later.' } });

authRouter.post('/signup', authLimiter, async (req, res, next) => {
  try {
    const input = signupSchema.parse(req.body);
    const exists = await User.exists({ email: input.email });
    if (exists) return res.status(409).json({ error: 'An account with this email already exists.' });

    const workspace = await Workspace.create({ name: input.workspaceName });
    let createdUser;
    try {
      createdUser = await User.create({ name: input.name, email: input.email, passwordHash: await hashPassword(input.password), workspaceId: workspace._id });
      workspace.createdBy = createdUser._id;
      await workspace.save();
      const session = issueSession(createdUser, workspace);
      setSessionCookie(res, session.token);
      return res.status(201).json({ user: safeUser(createdUser), workspace: safeWorkspace(workspace), permissions: permissions(), csrfToken: session.csrfToken });
    } catch (error) {
      if (createdUser) await User.deleteOne({ _id: createdUser._id });
      await Workspace.deleteOne({ _id: workspace._id });
      if (error?.code === 11000) return res.status(409).json({ error: 'An account with this email already exists.' });
      throw error;
    }
  } catch (error) { next(error); }
});

authRouter.post('/login', authLimiter, async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);
    const user = await User.findOne({ email: input.email }).select('+passwordHash +tokenVersion');
    const ok = user ? await verifyPassword(input.password, user.passwordHash) : await verifyPassword(input.password, 'invalid');
    if (!user || !ok) return res.status(401).json({ error: 'Email or password is incorrect.' });
    const workspace = await Workspace.findById(user.workspaceId);
    if (!workspace) return res.status(401).json({ error: 'This account is unavailable.' });
    const session = issueSession(user, workspace);
    setSessionCookie(res, session.token);
    return res.json({ user: safeUser(user), workspace: safeWorkspace(workspace), permissions: permissions(), csrfToken: session.csrfToken });
  } catch (error) { next(error); }
});

authRouter.post('/logout', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    await User.updateOne({ _id: req.auth.userId, workspaceId: req.auth.workspaceId }, { $inc: { tokenVersion: 1 } });
    clearSessionCookie(res);
    return res.status(204).end();
  } catch (error) { next(error); }
});

authRouter.get('/session', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  return res.json({ user: safeUser(req.user), workspace: safeWorkspace(req.workspace), permissions: permissions(), csrfToken: req.auth.csrfToken });
});

authRouter.patch('/profile', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const input = z.object({ name: z.string().trim().min(2).max(80) }).strict().parse(req.body);
    const user = await User.findOneAndUpdate({ _id: req.auth.userId, workspaceId: req.auth.workspaceId }, { $set: { name: input.name } }, { new: true });
    return res.json({ user: safeUser(user) });
  } catch (error) { next(error); }
});

export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies[COOKIE_NAME];
    if (!token) return res.status(401).json({ error: 'Please sign in to continue.' });
    let claims;
    try { claims = verifySession(token); } catch { return res.status(401).json({ error: 'Your session has expired. Please sign in again.' }); }
    if (!claims.sub || !claims.workspaceId || typeof claims.tokenVersion !== 'number' || !claims.csrfToken) return res.status(401).json({ error: 'Invalid session.' });
    const user = await User.findOne({ _id: claims.sub, workspaceId: claims.workspaceId }).select('+tokenVersion');
    if (!user || user.tokenVersion !== claims.tokenVersion) return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    const workspace = await Workspace.findById(user.workspaceId);
    if (!workspace) return res.status(401).json({ error: 'Workspace unavailable.' });
    req.auth = { userId: user._id, workspaceId: workspace._id, csrfToken: claims.csrfToken };
    req.user = user;
    req.workspace = workspace;
    next();
  } catch (error) { next(error); }
}

export function requireCsrf(req, res, next) {
  const origin = req.get('origin');
  const csrf = req.get('x-csrf-token');
  if (origin !== config.FRONTEND_ORIGIN || !csrf || csrf !== req.auth.csrfToken) return res.status(403).json({ error: 'Request verification failed. Refresh the page and try again.' });
  next();
}

export function requireWorkspace(req, res, next) {
  if (String(req.params.workspaceId) !== String(req.auth.workspaceId)) return res.status(404).json({ error: 'Workspace not found.' });
  next();
}

export async function safeRecentActivity(workspaceId) {
  const records = await Activity.find({ workspaceId }).sort({ occurredAt: -1 }).limit(50).lean();
  return records.map(item => ({ id: String(item._id), type: item.type, title: item.title, description: item.description, occurredAt: item.occurredAt.toISOString(), outcome: 'Task request saved', status: item.status }));
}

function safeUser(user) { return { id: String(user._id), name: user.name, email: user.email }; }
function safeWorkspace(workspace) { return { id: String(workspace._id), name: workspace.name }; }
function permissions() { return { approve: false, manageWorkflows: false, requestTask: true }; }
