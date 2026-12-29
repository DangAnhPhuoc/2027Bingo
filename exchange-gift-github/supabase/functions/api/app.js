// Chạy trong Supabase Edge Function. Không giữ kết nối hay hẹn giờ được:
// trình duyệt tự hỏi máy chủ định kỳ, còn lượt hết giờ được xử lý ở yêu cầu kế tiếp.
import { Buffer } from 'node:buffer';
import { checkPassword, hashPassword, sameSecret, newToken, tokenKey, SESSION_TIME } from './auth.js';
import { autoDish, begin, confirmBoard, currentPlayer as eater, drawOrder, eat, isBoard, isDish, isPaused, newGame, pause, reopenBoard, resume, TURN_MS, viewGame } from './game.js';
import { explainStuck, makePairs } from './pairing.js';
import { diffRoster, idKey, readRoster, templateWorkbook } from './roster.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_JSON = 10 * 1024;
const MAX_XLSX = 5 * 1024 * 1024;
// Admin không nằm trong danh sách người chơi. Id trong Excel luôn là chữ, nên số 0 không trùng ai.
const ADMIN = 0;
// Món gửi lên đúng giây cuối vẫn kịp tới máy chủ trước khi máy chọn giúp
const GRACE = 600;
const MIN_ADMIN_PASSWORD = 8;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

// Mỗi yêu cầu làm việc trên một bản chụp dữ liệu, gồm cả phiên đăng nhập
function createRoutes(store, adminPassword, turnMs) {
  const live = () => Object.entries(store.state.sessions).filter(([, s]) => s.expires > Date.now());
  const sessions = {
    create(playerId) {
      const token = newToken();
      store.save({ sessions: { ...Object.fromEntries(live()), [tokenKey(token)]: { playerId, expires: Date.now() + SESSION_TIME } } });
      return token;
    },
    find: (token) => (token ? Object.fromEntries(live())[tokenKey(token)]?.playerId ?? null : null),
    remove(token) {
      if (sessions.find(token) !== null) store.save({ sessions: Object.fromEntries(live().filter(([k]) => k !== tokenKey(token))) });
    },
    /** Đăng xuất các phiên Admin khác, giữ phiên đang dùng. */
    removeOtherAdmins(token) { store.save({ sessions: Object.fromEntries(live().filter(([k, s]) => s.playerId !== ADMIN || k === tokenKey(token))) }); },
    removePlayers(ids) { store.save({ sessions: Object.fromEntries(live().filter(([, s]) => !ids.has(s.playerId))) }); },
  };

  /**
   * Password đổi trên web được lưu dạng băm trong database, kèm dấu của secret ADMIN_PASSWORD lúc đổi.
   * Đặt secret khác đi thì password trên web hết hiệu lực, nên quên password vẫn lấy lại được.
   */
  const isAdminPassword = async (password) => {
    const own = store.state.adminPassword;
    return own && await checkPassword(adminPassword, own.secret) ? checkPassword(password, own) : sameSecret(password, adminPassword);
  };

  const find = (id) => store.state.players.find((p) => idKey(p.id) === idKey(id));
  const isEmpty = () => store.state.players.length === 0;
  const viewedCount = () => store.state.pairing?.viewed.length ?? 0;

  const token = (req) => req.headers['x-session'];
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
      rev: store.rev(),
      name: me.name,
      admin,
      paired: Boolean(pairing),
      result: pairing?.viewed.includes(me.id) ? resultFor(me) : null,
      ...(admin && { total: players.length, viewed: viewedCount() }),
      game: game ? viewGame(game, { id: me.id, admin }, names, Date.now()) : null,
    };
  };

  const commit = (changes) => store.save(changes);

  /** Một thao tác trong ván chơi: `work` nhận ván đang có và trả về ván mới. */
  const play = (right, work) => async (req) => {
    const data = await readJson(req);
    const me = right(req);
      commit({ game: work(store.state.game ?? null, me, data) });
      return homeFor(me);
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
      rows: roster.players.map((p) => ({ line: p.line, id: p.id, name: p.name, wishlist: p.wishlist, receiverIds: p.receiverIds.join(', '), message: p.message })),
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

    'POST /api/login': async (req, res) => {
      const { admin, id, password } = await readJson(req);
      if (admin === true) {
        if (!adminPassword) fail(503, 'Chưa đặt password Admin trên máy chủ.');
        if (typeof password !== 'string' || !(await isAdminPassword(password))) {
          await wait(1000); // làm chậm việc dò password
          fail(401, 'Sai password, bạn nhập lại nhé', { field: 'password' });
        }
        return { ok: true, token: sessions.create(ADMIN) };
      }
      const player = typeof id === 'string' ? find(id) : null;
      if (!player || typeof password !== 'string' || !(await checkPassword(password, player.password))) {
        fail(401, 'Sai password, bạn nhập lại nhé', { field: 'password' });
      }
      return { ok: true, token: sessions.create(player.id) };
    },

    'POST /api/logout': (req, res) => {
      sessions.remove(token(req));
      return { ok: true };
    },

    'POST /api/admin/password': async (req) => {
      const { current, next } = await readJson(req);
      needAdmin(req);
      // Chưa đặt secret thì không ai đăng nhập Admin được
      if (!adminPassword) fail(503, 'Chưa đặt password Admin trên máy chủ.');
      if (typeof current !== 'string' || !(await isAdminPassword(current))) {
        await wait(1000);
        fail(422, 'Password hiện tại không đúng', { field: 'current' });
      }
      if (typeof next !== 'string' || next.normalize('NFC').trim().length < MIN_ADMIN_PASSWORD) {
        fail(422, `Password mới cần ít nhất ${MIN_ADMIN_PASSWORD} ký tự`, { field: 'next' });
      }
      commit({ adminPassword: { ...await hashPassword(next), secret: await hashPassword(adminPassword) } });
      sessions.removeOtherAdmins(token(req));
      return { ok: true };
    },

    'POST /api/random': (req) => {
      const me = needPlayer(req);
      const { pairing } = store.state;
      if (!pairing) fail(409, 'Admin chưa ghép cặp, bạn quay lại sau nhé.');
      if (!pairing.viewed.includes(me.id)) {
        commit({ pairing: { ...pairing, viewed: [...pairing.viewed, me.id] } });
      }
      return resultFor(me);
    },

    'POST /api/pair': async (req) => {
      const { again } = await readJson(req);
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

    /** `restart` là id của ván admin đang thấy: bỏ ván đó dù đang chơi dở và mở ván mới. */
    'POST /api/game/start': play(needAdmin, (game, me, { again, restart }) => {
      if (restart !== undefined) {
        if (!game || game.id !== restart) fail(409, 'Trò chơi vừa chuyển sang ván khác.');
        return newGame();
      }
      if (!store.state.pairing) fail(409, 'Ghép cặp trước rồi hãy bắt đầu trò chơi.');
      if (game && !(game.phase === 'done' && again === true)) fail(409, 'Trò chơi đã bắt đầu rồi.');
      return newGame();
    }),

    /** Ẩn trò chơi khỏi mọi người cho tới khi admin bấm bắt đầu lần nữa. `id` là ván admin đang thấy. */
    'POST /api/game/close': play(needAdmin, (game, me, { id }) => {
      if (!game || game.id !== id) fail(409, 'Trò chơi vừa chuyển sang ván khác.');
      return null;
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

    'GET /api/template': () => new Response(templateWorkbook(), { headers: { 'Content-Type': XLSX } }),

    'POST /api/import/preview': async (req) => {
      needAdmin(req);
      return review(readRoster(await readBody(req, MAX_XLSX)));
    },

    'POST /api/import/confirm': async (req, res, url) => {
      needAdmin(req);
      const buf = await readBody(req, MAX_XLSX);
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
    },
  };

  return routes;
}

/** Chọn giúp cho mọi lượt đã quá giờ, lượt sau tính tiếp từ lúc lượt trước hết. */
function catchUp(game, turnMs) {
  let next = game;
  while (next?.phase === 'play' && !isPaused(next) && Date.now() >= next.clock.ends + GRACE) {
    next = eat(next, autoDish(next), { now: next.clock.ends + GRACE, turnMs, auto: true });
  }
  return next;
}

/**
 * db.load() trả về { version, data }.
 * db.save(data, version) chỉ ghi khi version chưa đổi, trả về false nếu có người vừa ghi trước.
 */
export function createHandler({ db, adminPassword = '', allowedOrigin, turnMs = TURN_MS }) {
  const cors = {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, x-exchange-gift, x-session, x-setup-code',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  const json = (status, data) => new Response(JSON.stringify(data), {
    status, headers: { ...cors, 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' },
  });

  return async function handle(request) {
    try {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      const url = new URL(request.url);
      const key = `${request.method} ${url.pathname}`;
      const headers = Object.fromEntries(request.headers);
      // Trang web khác không được phép gửi header riêng này, nên không thể bấm hộ người chơi
      if (request.method === 'POST' && headers['x-exchange-gift'] !== '1') fail(403, 'Yêu cầu không hợp lệ.');
      const bytes = await readAll(request, url.pathname.startsWith('/api/import/') ? MAX_XLSX : MAX_JSON);

      // Có người ghi trước thì đọc lại và làm lại từ đầu
      for (let attempt = 0; attempt < 40; attempt++) {
        const { version, data } = await db.load();
        let changed = false;
        const store = {
          state: { players: [], pairing: null, game: null, sessions: {}, ...data },
          save(next) { this.state = { ...this.state, ...next }; changed = true; },
          // Số tăng dần, để trình duyệt bỏ qua dữ liệu cũ tới trễ
          rev: () => version + (changed ? 1 : 0),
        };
        // Lượt đã hết giờ thì chọn giúp và lưu trước, dù yêu cầu này có thành công hay không
        const game = catchUp(store.state.game, turnMs);
        if (game !== store.state.game) {
          await db.save({ ...store.state, game }, version);
          continue;
        }
        const route = createRoutes(store, adminPassword, turnMs)[key];
        if (!route) fail(404, 'Không có chức năng này.');
        const result = await route({ headers, bytes }, null, url);
        if (changed && !(await db.save(store.state, version))) {
          await wait(Math.random() * Math.min(400, 20 * (attempt + 1)));
          continue;
        }
        if (result instanceof Response) {
          for (const [k, v] of Object.entries(cors)) result.headers.set(k, v);
          return result;
        }
        return json(200, result);
      }
      return fail(503, 'Máy chủ đang bận, bạn thử lại nhé.');
    } catch (e) {
      const known = e instanceof HttpError;
      if (!known) console.error(e);
      return json(known ? e.status : 500, { message: known ? e.message : 'Máy chủ gặp lỗi, bạn thử lại sau nhé.', ...(known && e.extra) });
    }
  };
}

function fail(status, message, extra) { throw new HttpError(status, message, extra); }

async function readAll(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > limit) fail(413, 'File quá lớn, tối đa 5 MB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function readBody(req, limit) {
  if (req.bytes.length > limit) fail(413, 'File quá lớn, tối đa 5 MB.');
  return req.bytes;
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
