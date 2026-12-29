// Chơi trọn một ván qua API, với 20 người đăng nhập thật và kết nối nhận dữ liệu trực tiếp.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createApp } from './harness.js';
import { NAMES, sampleRows, workbook } from './helpers.js';

const dir = mkdtempSync(join(tmpdir(), 'exchange-gift-game-'));
const TURN = 700;
let server;
let base;

const start = () => new Promise((resolve) => {
  server = createApp({ dataDir: dir, adminPassword: 'thử', turnMs: TURN });
  server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; resolve(); });
});
const stop = () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
const saved = () => JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
const idOf = (i) => `P${String(i).padStart(2, '0')}`;

/** Người chơi thứ i, hoặc Admin khi không truyền i. */
async function login(i) {
  const send = (method, path, cookie, body, headers) => fetch(base + path, { method, body, headers: { ...(method === 'POST' && { 'x-exchange-gift': '1' }), cookie, ...headers } });
  const res = await send('POST', '/api/login', '', JSON.stringify(i ? { id: idOf(i), password: `thu-${idOf(i).toLowerCase()}` } : { admin: true, password: 'thử' }));
  assert.equal(res.status, 200);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const call = async (method, path, body) => {
    const r = await send(method, path, cookie, body);
    return { status: r.status, data: await r.json() };
  };
  return {
    id: i && idOf(i),
    get: (path) => call('GET', path),
    post: (path, json = {}) => call('POST', path, JSON.stringify(json)),
    upload: (path, body) => call('POST', path, body),
    /** Mở kết nối trực tiếp. `last()` là dữ liệu mới nhất đã nhận. */
    async listen() {
      const r = await send('GET', '/api/events', cookie);
      const got = [];
      const done = (async () => {
        let text = '';
        for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
          text += chunk;
          const parts = text.split('\n\n');
          text = parts.pop();
          for (const p of parts) if (p.startsWith('data: ')) got.push(JSON.parse(p.slice(6)));
        }
      })().catch(() => {});
      return { status: r.status, got, done, last: () => got.at(-1) };
    },
  };
}

async function until(check, what) {
  for (let i = 0; i < 150; i++) {
    const value = check();
    if (value) return value;
    await wait(20);
  }
  assert.fail(`chờ quá lâu: ${what}`);
}

const board = (from) => Array.from({ length: 25 }, (_, i) => (from * 7 + i * 3) % 100);
let admin;
let players;
let adminScreen;
let screens; // màn hình của 20 người chơi

async function loginAll() {
  admin = await login();
  players = await Promise.all(NAMES.map((_, i) => login(i + 1)));
  adminScreen = await admin.listen();
  screens = await Promise.all(players.map((p) => p.listen()));
}

before(async () => {
  await start();
  await (await login()).upload('/api/import/confirm', workbook(sampleRows()));
  await loginAll();
});
after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }); });

test('chỉ admin mở được trò chơi, và phải ghép cặp trước', async () => {
  const [, binh] = players;
  assert.equal((await admin.post('/api/game/start')).status, 409, 'chưa ghép cặp');
  await admin.post('/api/pair');
  for (const path of ['start', 'order', 'begin', 'pause']) assert.equal((await binh.post(`/api/game/${path}`)).status, 403, path);
  assert.equal((await binh.get('/api/state')).data.game, null, 'player chưa thấy gì về trò chơi');
  assert.equal((await fetch(`${base}/api/events`)).status, 401);
});

test('admin bấm bắt đầu: màn hình của mọi người nhận được ngay', async () => {
  const started = await admin.post('/api/game/start');
  assert.deepEqual([started.status, started.data.game.phase, started.data.game.waiting.length], [200, 'arrange', 20]);
  await until(() => [adminScreen, ...screens].every((s) => s.last()?.game?.phase === 'arrange'), 'mọi màn hình sang xếp ma trận');
  for (const replace of [undefined, true, 'ván khác']) assert.equal((await admin.post('/api/game/start', { replace })).status, 409, 'không mở đè lên ván đang chơi');
  assert.equal(started.data.game.restarted, false);
});

test('bắt đầu lại giữa ván: xóa ma trận, thứ tự, hạng; giữ kết quả ghép cặp', async () => {
  const { pairing } = saved();
  const confirm = () => Promise.all(players.slice(0, 5).map((p, i) => p.post('/api/game/confirm', { board: board(i) })));
  const steps = {
    arrange: confirm,
    order: async () => { await confirm(); await admin.post('/api/game/order', { waiting: NAMES.slice(5) }); },
    play: async () => { await steps.order(); await admin.post('/api/game/begin'); },
  };
  for (const [phase, go] of Object.entries(steps)) {
    await go();
    const { game } = saved();
    assert.equal(game.phase, phase);
    assert.equal((await players[0].post('/api/game/start', { replace: game.id })).status, 403, 'player không bắt đầu lại được');
    const res = await admin.post('/api/game/start', { replace: game.id });
    assert.deepEqual([res.status, res.data.game.phase, res.data.game.restarted, res.data.game.waiting.length], [200, 'arrange', true, 20]);
    const fresh = saved().game;
    assert.notEqual(fresh.id, game.id);
    assert.deepEqual([fresh.boards, fresh.order, fresh.out, fresh.eaten, fresh.ranks, fresh.clock], [{}, [], [], [], {}, null]);
    assert.deepEqual(saved().pairing, pairing);
    assert.equal((await admin.post('/api/game/start', { replace: game.id })).status, 409, 'bấm hai lần chỉ bắt đầu lại một lần');
    await until(() => screens.every((s) => s.last().game.id === fresh.id), 'mọi màn hình về bước xếp ma trận');
  }
  await wait(TURN + 900);
  assert.deepEqual([saved().game.phase, saved().game.eaten], ['arrange', []], 'đồng hồ của ván cũ không chạy sang ván mới');
});

test('xác nhận, sửa ma trận và random thứ tự', async () => {
  const [, binh, chi] = players;
  assert.equal((await binh.post('/api/game/confirm', { board: board(1).slice(1) })).status, 400);
  assert.equal((await admin.post('/api/game/order', { waiting: NAMES })).status, 409, 'cần ít nhất 2 người');
  await Promise.all(players.slice(0, 18).map((p, i) => p.post('/api/game/confirm', { board: board(i) })));
  const view = (await chi.get('/api/state')).data.game;
  assert.deepEqual([view.confirmed, view.waiting, view.mine.confirmed], [18, ['Vy', 'Yến'], true]);

  assert.equal((await chi.post('/api/game/edit')).data.game.mine.board.length, 25, 'mở lại vẫn còn ma trận cũ');
  const refused = await admin.post('/api/game/order', { waiting: ['Vy', 'Yến'] });
  assert.equal(refused.status, 409, 'Chi vừa mở lại ma trận, admin chưa biết nên không loại nhầm');
  await chi.post('/api/game/confirm', { board: board(2) });

  const order = await admin.post('/api/game/order', { waiting: ['Vy', 'Yến'] });
  assert.deepEqual([order.status, order.data.game.order.length], [200, 18]);
  assert.equal((await chi.post('/api/game/edit')).status, 409, 'đã có thứ tự thì không sửa được nữa');
  assert.deepEqual(saved().game.out, ['P19', 'P20']);
  const before = saved().game.order;
  for (let i = 0; i < 5 && saved().game.order.join() === before.join(); i++) assert.equal((await admin.post('/api/game/order')).status, 200);
  assert.notDeepEqual(saved().game.order, before, 'random lại được khi chưa bắt đầu ăn');
});

test('ăn đúng lượt, tạm dừng, hết giờ thì máy chọn', async () => {
  await admin.post('/api/game/begin');
  const { order } = saved().game;
  const player = (id) => players.find((p) => p.id === id);
  const first = player(order[0]);
  const second = player(order[1]);

  assert.equal((await admin.post('/api/game/pause', { paused: true })).data.game.paused, true);
  assert.equal((await first.post('/api/game/pick', { dish: 5 })).status, 409, 'đang tạm dừng');
  await wait(TURN + 900);
  assert.deepEqual(saved().game.eaten, [], 'tạm dừng thì đồng hồ không chạy');
  await admin.post('/api/game/pause', { paused: false });

  assert.equal((await second.post('/api/game/pick', { dish: 5 })).status, 409, 'chưa đến lượt');
  assert.equal((await first.post('/api/game/pick', { dish: 100 })).status, 409);
  assert.equal((await first.post('/api/game/pick', { dish: 5 })).status, 200);
  assert.equal((await second.post('/api/game/pick', { dish: 5 })).status, 409, 'món đã ăn');

  // Không ai chọn: sau khi hết giờ máy chọn 1 món trong ma trận của người thứ hai
  await until(() => saved().game.eaten.length === 2, 'máy chọn khi hết giờ');
  const { eaten, log, boards } = saved().game;
  assert.deepEqual([log[1].by, log[1].auto, boards[second.id].includes(eaten[1])], [second.id, true, true]);
  await until(() => [adminScreen, ...screens].every((s) => s.last().game.log[1]?.auto), 'mọi màn hình báo máy vừa chọn');
});

test('không ai mở web một lúc lâu: lần hỏi kế tiếp chọn giúp đủ các lượt đã quá giờ', async () => {
  await Promise.all([adminScreen, ...screens].map((s) => s.done).concat(stop()));
  await start();
  await wait((TURN + 600) * 3);
  await loginAll();
  assert.ok(saved().game.eaten.length >= 4, String(saved().game.eaten.length));
});

test('chơi tới khi đủ bảng xếp hạng, rồi danh sách tặng - nhận xếp theo lượt', async () => {
  for (let moves = 0; saved().game.phase === 'play' && moves < 100; moves++) {
    const { order, turn, eaten } = saved().game;
    const me = players.find((p) => p.id === order[turn]);
    const { game } = (await me.get('/api/state')).data;
    assert.equal(game.turn.me, true);
    const res = await me.post('/api/game/pick', { dish: game.mine.board.find((d) => !eaten.includes(d)) });
    assert.ok(res.status === 200 || saved().game.eaten.length > eaten.length, JSON.stringify(res.data));
  }
  const { ranks, phase } = saved().game;
  assert.deepEqual([phase, Object.keys(ranks).length], ['done', 18]);
  await until(() => [adminScreen, ...screens].every((s) => s.last().game.phase === 'done'), 'mọi màn hình thấy bảng xếp hạng');
  screens.forEach((s, i) => assert.equal(s.last().game.mine.rank, ranks[idOf(i + 1)] ?? null));

  const list = (await admin.get('/api/pairs')).data;
  assert.deepEqual([list.byTurn, list.someOut, list.rows.length], [true, true, 20]);
  const turns = list.rows.map((r) => r.turn ?? 99);
  assert.deepEqual(turns, turns.toSorted((a, b) => a - b));
  assert.deepEqual(list.rows.slice(-2).map((r) => r.giver).sort(), ['Vy', 'Yến'], 'người bị loại đổi quà sau cùng');
  list.rows.forEach((r) => assert.equal(r.turn, ranks[idOf(NAMES.indexOf(r.giver) + 1)] ?? null));

  for (const [i, s] of [...screens, adminScreen].entries()) {
    for (const p of saved().players) {
      if (p.id === idOf(i + 1) || !saved().game.boards[p.id]) continue;
      assert.ok(!JSON.stringify(s.got).includes(JSON.stringify(saved().game.boards[p.id])), 'không ai nhận được ma trận của người khác, kể cả Admin');
    }
  }
});

test('ván mới thay bảng xếp hạng cũ; ghép lại không làm mất ván chơi', async () => {
  const old = saved().game.id;
  assert.equal((await admin.post('/api/game/start')).status, 409, 'phải xác nhận chơi ván mới');
  assert.equal((await admin.post('/api/pair', { again: true })).status, 200);
  assert.equal(saved().game.id, old);
  const next = await admin.post('/api/game/start', { replace: old });
  assert.deepEqual([next.status, next.data.game.restarted], [200, false], 'chơi ván mới khi ván cũ đã xong thì không phải bắt đầu lại');
  assert.notEqual(saved().game.id, old);
  assert.equal((await admin.get('/api/pairs')).data.byTurn, false);
});

test('admin đóng trò chơi: không ai thấy trò chơi cho tới khi bắt đầu lại', async () => {
  const [an] = players;
  const { id } = saved().game;
  const { pairing } = saved();
  assert.equal((await an.post('/api/game/close', { id })).status, 403, 'player không đóng được');
  assert.equal((await admin.post('/api/game/close', { id: 'van-cu' })).status, 409);
  const res = await admin.post('/api/game/close', { id });
  assert.deepEqual([res.status, res.data.game], [200, null]);
  assert.equal((await an.get('/api/state')).data.game, null);
  assert.deepEqual([saved().game, saved().pairing], [null, pairing]);
  assert.equal((await admin.post('/api/game/start')).status, 200);
});

test('import lại: chỉ đổi wishlist thì giữ ván chơi, đổi danh sách người thì xóa', async () => {
  const { id } = saved().game;
  const wishlist = workbook(sampleRows({ edit: (r) => (r[0] === 'P05' ? r.with(3, 'Sách') : r) }));
  assert.equal((await admin.upload('/api/import/confirm', wishlist)).status, 200);
  assert.equal(saved().game.id, id);
  const fewer = workbook(sampleRows().slice(0, 19));
  assert.equal((await admin.upload('/api/import/preview', fewer)).data.deletesGame, true);
  assert.equal((await admin.upload('/api/import/confirm?delete=1', fewer)).status, 200);
  assert.deepEqual([saved().game, saved().pairing], [null, null]);
});

test('đăng xuất thì đóng kết nối trực tiếp', async () => {
  const [, binh] = players;
  await binh.post('/api/logout');
  await Promise.race([screens[1].done, wait(3000).then(() => assert.fail('kết nối vẫn mở'))]);
});
