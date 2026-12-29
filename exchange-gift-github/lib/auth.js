// Password của người chơi chỉ lưu ở dạng băm scrypt. Phiên đăng nhập nằm trong bộ nhớ, khởi động lại máy chủ thì đăng nhập lại.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const DAY = 24 * 60 * 60 * 1000;
const SESSION_TIME = 7 * DAY;

const normal = (password) => password.normalize('NFC').trim();

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(normal(password), salt, 32);
  return { salt: salt.toString('base64'), hash: hash.toString('base64') };
}

export async function checkPassword(password, stored) {
  const hash = await scryptAsync(normal(password), Buffer.from(stored.salt, 'base64'), 32);
  return timingSafeEqual(hash, Buffer.from(stored.hash, 'base64'));
}

/** So password Admin trong file .env. */
export function sameSecret(a, b) {
  const digest = (s) => createHash('sha256').update(s.normalize('NFC').trim()).digest();
  return timingSafeEqual(digest(a), digest(b));
}

export class Sessions {
  #map = new Map();

  create(playerId) {
    const now = Date.now();
    for (const [t, s] of this.#map) if (s.expires < now) this.#map.delete(t);
    const token = randomBytes(32).toString('base64url');
    this.#map.set(token, { playerId, expires: now + SESSION_TIME });
    return token;
  }

  find(token) {
    const s = this.#map.get(token);
    return s && s.expires > Date.now() ? s.playerId : null;
  }

  remove(token) { this.#map.delete(token); }

  removePlayers(ids) {
    for (const [t, s] of this.#map) if (ids.has(s.playerId)) this.#map.delete(t);
  }

  /** Đăng xuất tài khoản này ở mọi nơi khác, chỉ giữ phiên `token`. */
  keepOnly(token, playerId) {
    for (const [t, s] of this.#map) if (s.playerId === playerId && t !== token) this.#map.delete(t);
  }
}

export const SESSION_SECONDS = SESSION_TIME / 1000;
