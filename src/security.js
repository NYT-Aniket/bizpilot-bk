import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import { config, isProduction } from './config.js';

const scrypt = promisify(scryptCallback);
export const COOKIE_NAME = 'bizpilot_session';
const SESSION_SECONDS = 60 * 60 * 8;

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password, encoded) {
  const [kind, salt, hash] = String(encoded || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash || !/^[a-f0-9]{128}$/i.test(hash)) {
    await scrypt(password, 'bizpilot-invalid-account-salt', 64);
    return false;
  }
  const candidate = await scrypt(password, salt, 64);
  return timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}

export function issueSession(user, workspace) {
  const csrfToken = randomBytes(32).toString('base64url');
  const token = jwt.sign({
    sub: String(user._id), workspaceId: String(workspace._id), tokenVersion: user.tokenVersion || 0, csrfToken,
  }, config.JWT_SECRET, { algorithm: 'HS256', expiresIn: SESSION_SECONDS, issuer: 'bizpilot-api', audience: 'bizpilot-web' });
  return { token, csrfToken };
}

export function verifySession(token) {
  return jwt.verify(token, config.JWT_SECRET, {
    algorithms: ['HS256'], issuer: 'bizpilot-api', audience: 'bizpilot-web',
  });
}

export function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true, secure: isProduction, sameSite: 'strict', path: '/', maxAge: SESSION_SECONDS * 1000,
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: isProduction, sameSite: 'strict', path: '/' });
}
