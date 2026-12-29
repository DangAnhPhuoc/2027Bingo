// Máy chủ web: các trang tĩnh trong public/ và API dưới /api/.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { checkPassword, hashPassword, sameSecret, Sessions, SESSION_SECONDS } from './auth.js';
import { autoDish, begin, confirmBoard, currentPlayer as eater, drawOrder, eat, isBoard, isDish, isPaused, newGame, pause, reopenBoard, resume, TURN_MS, viewGame } from './game.js';
import { explainStuck, makePairs } from './pairing.js';
import { diffRoster, idKey, readRoster, templateWorkbook } from './roster.js';
import { Store } from './store.js';

const PUBLIC = join(import.meta.dirname, '..', 'public');
const FILES = new Set(['index.html', 'style.css', 'app.js', 'board.js', 'dishes.js', 'dom.js', 'envelope.js', 'game.js', 'icon.svg', 'music.js', 'sound.js']);
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_JSON = 10 * 1024;
const MAX_XLSX = 5 * 1024 * 1024;
const COOKIE = 'exchange_gift';
// Admin không nằm trong danh sách người chơi. Dùng Symbol để không id nào trong Excel trùng được.
const ADMIN = Symbol('admin');
const HEARTBEAT = 25_000;
// Món gửi lên đúng giây cuối vẫn kịp tới máy chủ trước khi máy chọn giúp
const GRACE = 600;
const MIN_ADMIN_PASSWORD = 8;

const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

export function createApp({ dataDir, adminPassword = '', turnMs = TURN_MS }) {
  const store = new Store(dataDir);
  const sessions = new Sessions();
  const streams = new Map(); // kết nối đang mở của từng tab → token đăng nhập
  // Số tăng dần, để trình duyệt bỏ qua dữ liệu cũ tới trễ. Bắt đầu từ giờ hiện tại nên vẫn tăng sau khi khởi động lại.
  let rev = Date.now();
  let turnTimer = null;

  const find = (id) => store.state.players.find((p) => idKey(p.id) === idKey(id));
  const isEmpty = () => store.state.players.length === 0;
  const viewedCount = () => store.state.pairing?.viewed.length ?? 0;

  const token = (req) => /(?:^|;\s*)exchange_gift=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
  /** Tài khoản của một phiên đăng nhập: Admin, một người chơi, hoặc null. */
  const account = (session) => {
    const id = sessions.find(session);
    if (id === ADMIN) return { id: null, name: 'Admin', admin: true };
    return id === null ? null : find(id) ?? null;
  };
  const needLogin = (req) => account(token(req)) ?? fail(401, 'Bạn cần đăng nhập lại.');
  const needPlayer = (req) => {
    const me = needLogin(req);
    return me.admin ? fail(403, 'Admin không đổi quà và không chơi trò chơi.') : me;
  };
  const needAdmin = (req) => {
    const me = needLogin(req);
    return me.admin ? me : fail(403, 'Chỉ admin dùng được chức năng này.');
  };

  /**
   * Password đổi trên web được dùng thay cho ADMIN_PASSWORD, cho tới khi ADMIN_PASSWORD trong .env đổi sang giá trị khác.
   * Nhờ vậy, quên password đã đổi trên web thì sửa .env là vào lại được.
   */
  const webPassword = async () => {
    const { admin } = store.state;
    return admin && await checkPassword(adminPassword, admin.env) ? admin.password : null;
  };
  const isAdminPassword = async (password) => {
    const changed = await webPassword();
    return changed ? checkPassword(password, changed) : sameSecret(password, adminPassword);
  };

  const resultFor = (me) => {
    const receiver = find(store.state.pairing.pairs[me.id]);
    return { name: receiver.name, wishlist: receiver.wishlist, message: receiver.message ?? '' };
  };

  /** Tên hiện trên web. Hai người trùng tên thì kèm id. */
  const labels = () => {
    const { players } = store.state;
    const times = new Map();
    for (const { name } of players) times.set(name, (times.get(name) ?? 0) + 1);
    return new Map(players.map((p) => [p.id, times.get(p.name) > 1 ? `${p.name} (${p.id})` : p.name]));
  };

  const homeFor = (me, names = labels()) => {
    const { game, pairing, players } = store.state;
    const admin = Boolean(me.admin);
    return {
      view: 'home',
      rev,
      name: me.name,
      admin,
      paired: Boolean(pairing),
      result: pairing?.viewed.includes(me.id) ? resultFor(me) : null,
      ...(admin && { total: players.length, viewed: viewedCount() }),
      game: game ? viewGame(game, { id: me.id, admin }, names, Date.now()) : null,
    };
  };

  /** Lưu dữ liệu mới rồi báo cho mọi màn hình đang mở. */
  function commit(changes) {
    store.save({ ...store.state, ...changes });
    rev++;
    startTurnTimer();
    broadcast();
  }

  function broadcast() {
    const names = labels();
    for (const [res, session] of streams) {
      const me = account(session);
      // Đã đăng xuất: đóng kết nối, trình duyệt nối lại sẽ nhận 401 và về trang đăng nhập
      if (me) res.write(`data: ${JSON.stringify(homeFor(me, names))}\n\n`); else res.end();
    }
  }

  function startTurnTimer() {
    clearTimeout(turnTimer);
    const { game } = store.state;
    if (game?.phase !== 'play' || isPaused(game)) return;
    turnTimer = setTimeout(() => store.exclusive(() => {
      if (store.state.game !== game) return; // vừa có người chọn món hoặc admin vừa tạm dừng
      commit({ game: eat(game, autoDish(game), { now: Date.now(), turnMs, auto: true }) });
    }).catch((e) => console.error(new Date().toISOString(), 'hết giờ lượt chơi', e)), Math.max(0, game.clock.ends - Date.now()) + GRACE);
  }

  /** Một thao tác trong ván chơi: `work` nhận ván đang có và trả về ván mới. */
  const play = (right, work) => async (req) => {
    const data = await readJson(req);
    return store.exclusive(() => {
      const me = right(req);
      commit({ game: work(store.state.game ?? null, me, data) });
      return homeFor(me);
    });
  };
  const needPhase = (game, phase) => {
    if (game?.phase !== phase) fail(409, 'Trò chơi vừa chuyển sang bước khác.');
  };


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
      rows: roster.players.map((p) => ({ line: p.line, id: p.id, name: p.name, wishlist: p.wishlist, message: p.message, receiverIds: p.receiverIds.join(', ') })),
      changes,
      paired: Boolean(pairing),
      viewed: viewedCount(),
      deletesResults: Boolean(pairing) && changes.some((c) => c.repair),
      deletesGame: Boolean(store.state.game),
    };
  }

  const routes = {
    'GET /api/state': (req) => {
      const me = account(token(req));
      if (!me) {
        return {
          view: 'login',
          adminReady: Boolean(adminPassword),
          players: [...labels()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, 'vi')),
        };
      }
      return homeFor(me);
    },

    /** Kết nối giữ mở: mỗi khi dữ liệu đổi, máy chủ gửi ngay phần mà người này được thấy. */
    'GET /api/events': (req, res) => {
      const me = needLogin(req);
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      res.write(`retry: 2000\n\ndata: ${JSON.stringify(homeFor(me))}\n\n`);
      streams.set(res, token(req));
      const beat = setInterval(() => res.write(':\n\n'), HEARTBEAT);
      res.on('close', () => { clearInterval(beat); streams.delete(res); });
    },

    'POST /api/login': async (req, res) => {
      const { admin, id, password } = await readJson(req);
      if (admin === true) {
        if (!adminPassword) fail(503, 'Chưa đặt password Admin trên máy chủ.');
        if (typeof password !== 'string' || !(await isAdminPassword(password))) {
          await wait(1000); // làm chậm việc dò password
          fail(401, 'Sai password, bạn nhập lại nhé', { field: 'password' });
        }
        // Vừa vào bằng password mới trong .env: bỏ hẳn password đổi trên web trước đó
        await store.exclusive(async () => { if (store.state.admin && !(await webPassword())) commit({ admin: null }); });
        setCookie(res, sessions.create(ADMIN), SESSION_SECONDS);
        return { ok: true };
      }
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
      broadcast();
      return { ok: true };
    },

    /** Đổi password Admin. Các máy khác đang đăng nhập Admin bị đăng xuất. */
    'POST /api/admin/password': async (req) => {
      needAdmin(req);
      const { current, next } = await readJson(req);
      if (typeof current !== 'string' || !(await isAdminPassword(current))) {
        await wait(1000);
        fail(403, 'Password hiện tại chưa đúng, bạn nhập lại nhé', { field: 'current' });
      }
      if (typeof next !== 'string' || next.trim().length < MIN_ADMIN_PASSWORD) fail(400, `Password mới cần ít nhất ${MIN_ADMIN_PASSWORD} ký tự`, { field: 'next' });
      const admin = { password: await hashPassword(next), env: await hashPassword(adminPassword) };
      return store.exclusive(() => {
        needAdmin(req);
        sessions.keepOnly(token(req), ADMIN);
        commit({ admin });
        return { ok: true };
      });
    },

    'POST /api/random': (req) => store.exclusive(() => {
      const me = needPlayer(req);
      const { pairing } = store.state;
      if (!pairing) fail(409, 'Admin chưa ghép cặp, bạn quay lại sau nhé.');
      if (!pairing.viewed.includes(me.id)) {
        commit({ pairing: { ...pairing, viewed: [...pairing.viewed, me.id] } });
      }
      return resultFor(me);
    }),

    'POST /api/pair': async (req) => {
      const { again } = await readJson(req);
      return store.exclusive(() => {
        needAdmin(req);
        const { players, pairing } = store.state;
        if (isEmpty()) fail(409, 'Chưa có danh sách người chơi.');
        if (pairing && again !== true) fail(409, 'Đã có kết quả ghép cặp. Tải lại trang để xem.');
        const made = makePairs(players);
        if (made.stuck) {
          fail(422, 'Không ghép được', { reasons: explainStuck(made, players), kept: Boolean(pairing) });
        }
        commit({ pairing: { at: new Date().toISOString(), pairs: made.pairs, viewed: [] } });
        return { ok: true };
      });
    },

    'GET /api/pairs': (req) => {
      needAdmin(req);
      const { game, pairing, players } = store.state;
      if (!pairing) fail(409, 'Chưa ghép cặp.');
      // Chơi xong thì xếp theo lượt đổi quà của người tặng, ai không chơi thì đổi sau cùng
      const byTurn = game?.phase === 'done';
      const turn = (p) => (byTurn ? game.ranks[p.id] ?? null : null);
      return {
        byTurn,
        someOut: byTurn && game.out.length > 0,
        total: players.length,
        viewed: viewedCount(),
        rows: players
          .map((p) => ({ giver: p, receiver: find(pairing.pairs[p.id]) }))
          .sort((a, b) => (turn(a.giver) ?? Infinity) - (turn(b.giver) ?? Infinity) || 0)
          .map(({ giver, receiver }) => ({
            turn: turn(giver),
            giver: giver.name,
            receiver: receiver.name,
            limit: giver.receiverIds.map((id) => find(id).name).join(', '),
            viewed: pairing.viewed.includes(giver.id),
          })),
      };
    },

    /** Mở ván đầu, hoặc thay ván đang có bằng ván mới. `replace` là id của ván mà admin đã xác nhận bỏ. */
    'POST /api/game/start': play(needAdmin, (game, me, { replace }) => {
      if (!store.state.pairing) fail(409, 'Ghép cặp trước rồi hãy bắt đầu trò chơi.');
      if (game && replace !== game.id) fail(409, 'Trò chơi đã bắt đầu rồi.');
      return newGame({ restarted: Boolean(game) && game.phase !== 'done' });
    }),

    'POST /api/game/confirm': play(needPlayer, (game, me, { board }) => {
      needPhase(game, 'arrange');
      if (!isBoard(board)) fail(400, 'Ma trận cần đủ 25 món khác nhau.');
      return confirmBoard(game, me.id, board);
    }),

    'POST /api/game/edit': play(needPlayer, (game, me) => {
      needPhase(game, 'arrange');
      return reopenBoard(game, me.id);
    }),

    /** Random thứ tự lần đầu, hoặc random lại khi chưa bắt đầu ăn. `waiting` là những người admin đã thấy là sẽ bị loại. */
    'POST /api/game/order': play(needAdmin, (game, me, { waiting }) => {
      const ids = store.state.players.map((p) => p.id);
      if (game?.phase === 'order') return drawOrder(game, ids);
      needPhase(game, 'arrange');
      if (game.confirmed.length < 2) fail(409, 'Cần ít nhất 2 người xác nhận ma trận.');
      const names = labels();
      const missed = ids.filter((id) => !game.confirmed.includes(id)).map((id) => names.get(id));
      if (missed.some((name) => !Array.isArray(waiting) || !waiting.includes(name))) fail(409, 'Vừa có người mở lại ma trận để sửa. Bạn xem lại danh sách chưa xác nhận nhé.');
      return drawOrder(game, ids);
    }),

    'POST /api/game/begin': play(needAdmin, (game) => {
      needPhase(game, 'order');
      return begin(game, Date.now(), turnMs);
    }),

    'POST /api/game/pick': play(needPlayer, (game, me, { dish }) => {
      if (game?.phase !== 'play' || eater(game) !== me.id) fail(409, 'Chưa đến lượt bạn, hoặc lượt của bạn vừa hết giờ.');
      if (isPaused(game)) fail(409, 'Admin đang tạm dừng trò chơi.');
      if (!isDish(dish) || game.eaten.includes(dish)) fail(409, 'Món này không còn, bạn chọn món khác nhé.');
      return eat(game, dish, { now: Date.now(), turnMs });
    }),

    'POST /api/game/pause': play(needAdmin, (game, me, { paused }) => {
      needPhase(game, 'play');
      if (isPaused(game) === (paused === true)) return game;
      return paused === true ? pause(game, Date.now()) : resume(game, Date.now());
    }),

    'GET /api/template': (req, res) => {
      send(res, 200, templateWorkbook(), { 'Content-Type': XLSX, 'Content-Disposition': 'attachment; filename="mau-danh-sach.xlsx"' });
    },

    'POST /api/import/preview': async (req) => {
      needAdmin(req);
      return review(readRoster(await readBody(req, MAX_XLSX)));
    },

    'POST /api/import/confirm': async (req, res, url) => {
      needAdmin(req);
      const buf = await readBody(req, MAX_XLSX);
      return store.exclusive(async () => {
        needAdmin(req);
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
        sessions.removePlayers(logout);
        // Không còn kết quả ghép cặp thì ván chơi và thứ tự đổi quà cũng hết ý nghĩa
        commit({ players, ...(check.deletesResults && { pairing: null, game: null }) });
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

  // Máy chủ vừa khởi động lại giữa ván: mọi người phải đăng nhập lại, nên tạm dừng và cho lượt này đủ giờ
  if (store.state.game?.phase === 'play') store.save({ ...store.state, game: { ...store.state.game, clock: { left: turnMs } } });

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (!(e instanceof HttpError)) console.error(new Date().toISOString(), req.method, req.url.split('?')[0], e);
      if (res.headersSent) return res.destroy();
      const known = e instanceof HttpError;
      sendJson(res, known ? e.status : 500, { message: known ? e.message : 'Máy chủ gặp lỗi, bạn thử lại sau nhé.', ...(known && e.extra) });
    });
  });
  server.on('close', () => clearTimeout(turnTimer));
  return server;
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
