// Máy chủ web: các trang tĩnh trong public/ và API dưới /api/.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { checkPassword, hashPassword, sameSecret, Sessions, SESSION_SECONDS } from './auth.js';
import { explainStuck, makePairs } from './pairing.js';
import { diffRoster, idKey, readRoster, templateWorkbook } from './roster.js';
import { Store } from './store.js';

const PUBLIC = join(import.meta.dirname, '..', 'public');
const FILES = new Set(['index.html', 'style.css', 'app.js', 'dom.js', 'envelope.js', 'icon.svg']);
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_JSON = 10 * 1024;
const MAX_XLSX = 5 * 1024 * 1024;
const COOKIE = 'exchange_gift';

const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

export function createApp({ dataDir, setupCode = '' }) {
  const store = new Store(dataDir);
  const sessions = new Sessions();

  const find = (id) => store.state.players.find((p) => idKey(p.id) === idKey(id));
  const isEmpty = () => store.state.players.length === 0;
  const viewedCount = () => store.state.pairing?.viewed.length ?? 0;

  const token = (req) => /(?:^|;\s*)exchange_gift=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
  const currentPlayer = (req) => {
    const id = sessions.find(token(req));
    return id === null ? null : find(id) ?? null;
  };
  const needPlayer = (req) => currentPlayer(req) ?? fail(401, 'Bạn cần đăng nhập lại.');
  const needAdmin = (req) => {
    const me = needPlayer(req);
    return me.role === 'admin' ? me : fail(403, 'Chỉ admin dùng được chức năng này.');
  };

  const resultFor = (me) => {
    const receiver = find(store.state.pairing.pairs[me.id]);
    return { name: receiver.name, wishlist: receiver.wishlist };
  };

  // Lần thiết lập đầu tiên dùng mã thiết lập, các lần sau phải là admin
  async function needImportRight(req) {
    if (!isEmpty()) return needAdmin(req);
    if (!setupCode) fail(503, 'Máy chủ chưa đặt SETUP_CODE. Người cài web cần thêm mã vào file .env rồi khởi động lại.');
    let code = '';
    try { code = decodeURIComponent(req.headers['x-setup-code'] ?? ''); } catch { /* coi như sai mã */ }
    if (!sameSecret(code, setupCode)) {
      await wait(1000);
      fail(403, 'Sai mã thiết lập, bạn nhập lại nhé.', { field: 'code' });
    }
  }

  async function review(roster) {
    const { players, pairing } = store.state;
    const ok = !roster.rowErrors.length && !roster.fileErrors.length;
    const first = isEmpty();
    const changes = ok && !first ? await diffRoster(players, roster.players, (p, password) => checkPassword(password, p.password)) : [];
    return {
      ok,
      first,
      total: roster.total,
      fileErrors: roster.fileErrors,
      rowErrors: roster.rowErrors,
      rows: roster.players.map((p) => ({ line: p.line, id: p.id, name: p.name, role: p.role, wishlist: p.wishlist, receiverIds: p.receiverIds.join(', ') })),
      changes,
      paired: Boolean(pairing),
      viewed: viewedCount(),
      deletesResults: Boolean(pairing) && changes.some((c) => c.repair),
    };
  }

  const routes = {
    'GET /api/state': (req) => {
      if (isEmpty()) return { view: 'setup' };
      const me = currentPlayer(req);
      if (!me) {
        const { players } = store.state;
        const twice = (name) => players.filter((p) => p.name === name).length > 1;
        return {
          view: 'login',
          players: players
            .map((p) => ({ id: p.id, label: twice(p.name) ? `${p.name} (${p.id})` : p.name }))
            .sort((a, b) => a.label.localeCompare(b.label, 'vi')),
        };
      }
      const { pairing, players } = store.state;
      const revealed = Boolean(pairing?.viewed.includes(me.id));
      return {
        view: 'home',
        name: me.name,
        admin: me.role === 'admin',
        paired: Boolean(pairing),
        result: revealed ? resultFor(me) : null,
        ...(me.role === 'admin' && { total: players.length, viewed: viewedCount() }),
      };
    },

    'POST /api/login': async (req, res) => {
      const { id, password } = await readJson(req);
      const player = typeof id === 'string' ? find(id) : null;
      if (!player || typeof password !== 'string' || !(await checkPassword(password, player.password))) {
        fail(401, 'Sai password, bạn nhập lại nhé', { field: 'password' });
      }
      setCookie(res, sessions.create(player.id), SESSION_SECONDS);
      return { ok: true };
    },

    'POST /api/logout': (req, res) => {
      sessions.remove(token(req));
      setCookie(res, '', 0);
      return { ok: true };
    },

    'POST /api/random': (req) => store.exclusive(() => {
      const me = needPlayer(req);
      const { pairing } = store.state;
      if (!pairing) fail(409, 'Admin chưa ghép cặp, bạn quay lại sau nhé.');
      if (!pairing.viewed.includes(me.id)) {
        store.save({ ...store.state, pairing: { ...pairing, viewed: [...pairing.viewed, me.id] } });
      }
      return resultFor(me);
    }),

    'POST /api/pair': async (req) => {
      const { again } = await readJson(req);
      return store.exclusive(() => {
        needAdmin(req);
        const { players, pairing } = store.state;
        if (pairing && again !== true) fail(409, 'Đã có kết quả ghép cặp. Tải lại trang để xem.');
        const made = makePairs(players);
        if (made.stuck) {
          fail(422, 'Không ghép được', { reasons: explainStuck(made, players), kept: Boolean(pairing) });
        }
        store.save({ ...store.state, pairing: { at: new Date().toISOString(), pairs: made.pairs, viewed: [] } });
        return { ok: true };
      });
    },

    'GET /api/pairs': (req, res, url) => {
      const me = needAdmin(req);
      const { pairing, players } = store.state;
      if (!pairing) fail(409, 'Chưa ghép cặp.');
      const showAll = url.searchParams.get('all') === '1';
      return {
        total: players.length,
        viewed: viewedCount(),
        showAll,
        rows: players
          .map((p) => ({ giver: p, receiver: find(pairing.pairs[p.id]) }))
          .filter(({ receiver }) => showAll || receiver.id !== me.id)
          .map(({ giver, receiver }) => ({
            giver: giver.name,
            receiver: receiver.name,
            limit: giver.receiverIds.map((id) => find(id).name).join(', '),
            viewed: pairing.viewed.includes(giver.id),
            toMe: receiver.id === me.id,
          })),
      };
    },

    'GET /api/template': (req, res) => {
      send(res, 200, templateWorkbook(), { 'Content-Type': XLSX, 'Content-Disposition': 'attachment; filename="mau-danh-sach.xlsx"' });
    },

    'POST /api/import/preview': async (req) => {
      await needImportRight(req);
      return review(readRoster(await readBody(req, MAX_XLSX)));
    },

    'POST /api/import/confirm': async (req, res, url) => {
      const buf = await readBody(req, MAX_XLSX);
      return store.exclusive(async () => {
        await needImportRight(req);
        const roster = readRoster(buf);
        const check = await review(roster);
        if (!check.ok) fail(422, 'File vẫn còn lỗi.', { review: check });
        // Có người vừa ghép cặp sau khi admin xem trước: hỏi lại, không tự xóa kết quả
        if (check.deletesResults && url.searchParams.get('delete') !== '1') {
          fail(409, 'Dùng file này sẽ xóa kết quả ghép cặp. Xem lại rồi xác nhận.', { review: check });
        }
        const old = new Map(store.state.players.map((p) => [idKey(p.id), p]));
        const logout = new Set(store.state.players.map((p) => p.id));
        const players = await Promise.all(roster.players.map(async ({ line, password, ...p }) => {
          const o = old.get(idKey(p.id));
          // Giữ nguyên cách viết id cũ để kết quả ghép cặp vẫn khớp
          const id = o?.id ?? p.id;
          if (o && await checkPassword(password, o.password)) {
            logout.delete(id);
            return { ...p, id, password: o.password };
          }
          return { ...p, id, password: await hashPassword(password) };
        }));
        store.save({ players, pairing: check.deletesResults ? null : store.state.pairing });
        sessions.removePlayers(logout);
        return { ok: true, total: players.length };
      });
    },
  };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return sendFile(req, res, url.pathname);
    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) fail(404, 'Không có chức năng này.');
    // Trang web khác không gửi được header riêng này, nên không thể bấm hộ người chơi
    if (req.method === 'POST' && req.headers['x-exchange-gift'] !== '1') fail(403, 'Yêu cầu không hợp lệ.');
    const body = await route(req, res, url);
    if (!res.headersSent) sendJson(res, 200, body);
  }

  return createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (!(e instanceof HttpError)) console.error(new Date().toISOString(), req.method, req.url.split('?')[0], e);
      if (res.headersSent) return res.destroy();
      const known = e instanceof HttpError;
      sendJson(res, known ? e.status : 500, { message: known ? e.message : 'Máy chủ gặp lỗi, bạn thử lại sau nhé.', ...(known && e.extra) });
    });
  });
}

function fail(status, message, extra) { throw new HttpError(status, message, extra); }

function send(res, status, body, headers) {
  res.writeHead(status, { ...HEADERS, 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

const sendJson = (res, status, body) => send(res, status, JSON.stringify(body), { 'Content-Type': 'application/json; charset=utf-8' });

async function sendFile(req, res, path) {
  const name = path === '/' ? 'index.html' : path.slice(1);
  if (!FILES.has(name)) fail(404, 'Không có trang này.');
  if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'Yêu cầu không hợp lệ.');
  const body = await readFile(join(PUBLIC, name));
  send(res, 200, req.method === 'HEAD' ? undefined : body, { 'Content-Type': `${TYPES[extname(name)]}; charset=utf-8`, 'Cache-Control': 'no-cache' });
}

function setCookie(res, value, seconds) {
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}`);
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fail(413, 'File quá lớn, tối đa 5 MB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  try {
    const data = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8') || '{}');
    if (data && typeof data === 'object') return data;
  } catch (e) {
    if (e instanceof HttpError) throw e;
  }
  return fail(400, 'Yêu cầu không hợp lệ.');
}
