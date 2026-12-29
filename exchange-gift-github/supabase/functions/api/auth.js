import { Buffer } from 'node:buffer';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const DAY = 24 * 60 * 60 * 1000;
export const SESSION_TIME = 7 * DAY;
// Edge Function gói Free giới hạn CPU, nên giảm độ nặng của scrypt
const SCRYPT = { N: 4096 };

const normal = (password) => password.normalize('NFC').trim();

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(normal(password), salt, 32, SCRYPT);
  return { salt: salt.toString('base64'), hash: hash.toString('base64') };
}

export async function checkPassword(password, stored) {
  const hash = await scryptAsync(normal(password), Buffer.from(stored.salt, 'base64'), 32, SCRYPT);
  return timingSafeEqual(hash, Buffer.from(stored.hash, 'base64'));
}

export function sameSecret(a, b) {
  const digest = (s) => createHash('sha256').update(s.normalize('NFC').trim()).digest();
  return timingSafeEqual(digest(a), digest(b));
}

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenKey = (token) => createHash('sha256').update(token).digest('base64url');
