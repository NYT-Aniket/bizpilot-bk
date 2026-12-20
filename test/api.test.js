import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import supertest from 'supertest';

process.env.NODE_ENV = 'test';
process.env.PORT = '4000';
process.env.FRONTEND_ORIGIN = 'http://localhost:3000';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/bizpilot-test';
process.env.JWT_SECRET = 'test-only-secret-with-more-than-thirty-two-characters';
process.env.TRUST_PROXY = '0';

let app;
let requireWorkspace;
before(async () => {
  ({ app } = await import('../src/app.js'));
  ({ requireWorkspace } = await import('../src/auth.js'));
});

test('health does not claim ready while MongoDB is disconnected', async () => {
  const response = await supertest(app).get('/health');
  assert.equal(response.status, 503);
  assert.deepEqual(response.body, { status: 'unavailable' });
});

test('signup validates input before accessing the database', async () => {
  const response = await supertest(app).post('/api/v1/auth/signup').send({ name: 'A', email: 'bad', password: 'short', workspaceName: '' });
  assert.equal(response.status, 400);
  assert.equal(typeof response.body.error, 'string');
  assert.equal(response.headers['set-cookie'], undefined);
});

test('protected profile and task routes reject unauthenticated requests', async () => {
  const profile = await supertest(app).patch('/api/v1/auth/profile').send({ name: 'New Name' });
  const task = await supertest(app).post('/api/v1/workspaces/507f1f77bcf86cd799439011/tasks').send({ description: 'Please review invoices' });
  assert.equal(profile.status, 401);
  assert.equal(task.status, 401);
});

test('tenant boundary returns not found when the requested workspace differs', () => {
  let calledNext = false;
  let status;
  let body;
  const req = { params: { workspaceId: 'workspace-b' }, auth: { workspaceId: 'workspace-a' } };
  const res = { status(code) { status = code; return this; }, json(value) { body = value; return this; } };
  requireWorkspace(req, res, () => { calledNext = true; });
  assert.equal(status, 404);
  assert.deepEqual(body, { error: 'Workspace not found.' });
  assert.equal(calledNext, false);
});

test('malformed JSON is rejected with a safe client error', async () => {
  const response = await supertest(app).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{');
  assert.equal(response.status, 400);
  assert.deepEqual(response.body, { error: 'Request body must contain valid JSON.' });
});

test('disallowed origins do not receive credentialed CORS headers', async () => {
  const response = await supertest(app).options('/api/v1/auth/login')
    .set('Origin', 'https://unexpected.example')
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'content-type');
  assert.equal(response.headers['access-control-allow-origin'], undefined);
});

test('password hashes are salted and only verify the matching password', async () => {
  const { hashPassword, verifyPassword } = await import('../src/security.js');
  const first = await hashPassword('Strong-password-123');
  const second = await hashPassword('Strong-password-123');
  assert.notEqual(first, second);
  assert.equal(await verifyPassword('Strong-password-123', first), true);
  assert.equal(await verifyPassword('Wrong-password-123', first), false);
});

test('Mongo models declare unique email and tenant scoped idempotency indexes', async () => {
  const { User, Activity } = await import('../src/models.js');
  assert.ok(User.schema.indexes().some(([keys, options]) => keys.email === 1 && options.unique));
  assert.ok(Activity.schema.indexes().some(([keys, options]) => keys.workspaceId === 1 && keys.actorId === 1 && keys.idempotencyKey === 1 && options.unique));
});
