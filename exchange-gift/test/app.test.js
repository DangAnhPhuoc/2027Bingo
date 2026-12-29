import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from '../lib/app.js';
import { sampleRows, workbook } from './helpers.js';

const CODE = 'mã-thiết-lập-thử';
const dir = mkdtempSync(join(tmpdir(), 'exchange-gift-'));
let server;
let base;

const start = () => new Promise((resolve) => {
  server = createApp({ dataDir: dir, setupCode: CODE });
  server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; resolve(); });
});
const stop = () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });

before(start);
after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, path, { json, body, headers } = {}) => {
    const res = await fetch(base + path, {
      method, body: json ? JSON.stringify(json) : body,
      headers: { ...(method === 'POST' && { 'x-exchange-gift': '1' }), ...(cookie && { cookie }), ...headers },
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null), setCookie: set };
  };
  return { get: (path) => call('GET', path), post: (path, opts) => call('POST', path, opts), call };
}

const withCode = (body, code = CODE) => ({ body, headers: { 'x-setup-code': encodeURIComponent(code) } });
const idOf = (i) => `P${String(i).padStart(2, '0')}`;
async function login(i, password = `thu-${idOf(i).toLowerCase()}`) {
  const c = client();
  const res = await c.post('/api/login', { json: { id: idOf(i), password } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return c;
}
const saved = () => JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));

// Các test chạy lần lượt và nối tiếp nhau, như một buổi dùng thật
test('thiết lập lần đầu', async () => {
  const c = client();
  assert.deepEqual((await c.get('/api/state')).data, { view: 'setup' });
  const file = workbook(sampleRows({ limits: { P02: 'P03, P04' } }));

  const wrong = await c.post('/api/import/preview', withCode(file, 'sai'));
  assert.deepEqual([wrong.status, wrong.data.field], [403, 'code']);

  const bad = await c.post('/api/import/confirm', withCode(workbook(sampleRows({ edit: (r) => (r[0] === 'P03' ? r.with(2, '') : r) }))));
  assert.equal(bad.status, 422);
  assert.deepEqual((await c.get('/api/state')).data, { view: 'setup' }, 'file lỗi không được lưu');

  const preview = await c.post('/api/import/preview', withCode(file));
  assert.equal(preview.data.ok && preview.data.first, true);
  assert.ok(!JSON.stringify(preview.data).includes('thu-p'), 'xem trước không lộ password');

  assert.equal((await c.post('/api/import/confirm', withCode(file))).status, 200);
  assert.ok(!JSON.stringify(saved()).includes('thu-p'), 'password không lưu dạng chữ thường');
  const state = (await c.get('/api/state')).data;
  assert.equal(state.view, 'login');
  assert.deepEqual(Object.keys(state.players[0]), ['id', 'label']);
});

test('mã thiết lập hết tác dụng sau khi đã có danh sách', async () => {
  const res = await client().post('/api/import/preview', withCode(workbook(sampleRows())));
  assert.equal(res.status, 401);
});

test('đăng nhập', async () => {
  const c = client();
  for (let i = 0; i < 8; i++) {
    const res = await c.post('/api/login', { json: { id: 'P02', password: 'sai' } });
    assert.deepEqual([res.status, res.data.message], [401, 'Sai password, bạn nhập lại nhé']);
  }
  const ok = await c.post('/api/login', { json: { id: 'P02', password: 'thu-p02' } });
  assert.equal(ok.status, 200, 'sai nhiều lần vẫn đăng nhập được');
  assert.match(ok.setCookie, /HttpOnly; SameSite=Lax/);
  assert.deepEqual((await c.get('/api/state')).data, { view: 'home', name: 'Bình', admin: false, paired: false, result: null });
  assert.equal((await c.post('/api/random')).status, 409);
  await c.post('/api/logout');
  assert.equal((await c.get('/api/state')).data.view, 'login');
});

test('player không dùng được chức năng admin', async () => {
  const c = await login(2);
  const calls = [['POST', '/api/pair'], ['GET', '/api/pairs'], ['GET', '/api/pairs?all=1'], ['POST', '/api/import/preview'], ['POST', '/api/import/confirm']];
  for (const [method, path] of calls) {
    assert.equal((await c.call(method, path, { body: method === 'POST' ? '{}' : undefined })).status, 403, path);
    assert.equal((await client().call(method, path, { body: method === 'POST' ? '{}' : undefined })).status, 401, path);
  }
});

test('yêu cầu gửi từ trang khác bị chặn', async () => {
  const res = await fetch(`${base}/api/login`, { method: 'POST', body: '{"id":"P01","password":"thu-p01"}' });
  assert.equal(res.status, 403);
});

test('ghép cặp, random và xem danh sách', async () => {
  const admin = await login(1);
  assert.equal((await admin.post('/api/pair', { json: { again: false } })).status, 200);
  const { pairs } = saved().pairing;
  assert.ok(['P03', 'P04'].includes(pairs.P02));

  const players = await Promise.all(Array.from({ length: 20 }, (_, i) => login(i + 1)));
  const names = new Map(saved().players.map((p) => [p.id, p.name]));
  const before = (await players[1].get('/api/state')).data;
  assert.deepEqual([before.paired, before.result], [true, null], 'chưa bấm Random thì không gửi tên người nhận');
  assert.ok(!JSON.stringify(before).includes('P0'), 'player không biết mình có danh sách riêng');

  const results = await Promise.all(players.slice(1).map((c) => c.post('/api/random')));
  results.forEach((r, i) => assert.equal(r.data.name, names.get(pairs[idOf(i + 2)])));
  assert.deepEqual(Object.keys(results[0].data), ['name', 'wishlist']);
  assert.equal(saved().pairing.viewed.length, 19);
  assert.deepEqual((await players[4].post('/api/random')).data, results[3].data, 'bấm lại vẫn ra người cũ');
  assert.deepEqual((await players[4].get('/api/state')).data.result, results[3].data);

  const hidden = (await admin.get('/api/pairs')).data;
  assert.deepEqual([hidden.rows.length, hidden.viewed, hidden.rows.some((r) => r.receiver === 'An')], [19, 19, false]);
  const all = (await admin.get('/api/pairs?all=1')).data;
  assert.equal(all.rows.filter((r) => r.toMe).length, 1);
  assert.equal(all.rows.find((r) => r.giver === 'Bình').limit, 'Chi, Dũng');

  assert.equal((await admin.post('/api/pair', { json: { again: false } })).status, 409, 'không ghép đè khi chưa xác nhận');
  assert.equal((await admin.post('/api/pair', { json: { again: true } })).status, 200);
  assert.deepEqual(saved().pairing.viewed, []);
  assert.equal((await players[4].get('/api/state')).data.result, null, 'ghép lại thì phải random lại');
});

test('import lại: đổi wishlist, password giữ kết quả và chỉ đăng xuất người đổi password', async () => {
  const [admin, binh, chi] = await Promise.all([login(1), login(2), login(3)]);
  const { pairs } = saved().pairing;
  const file = workbook(sampleRows({ limits: { P02: 'P03, P04' }, edit: (r) => (r[0] === 'P03' ? r.with(2, 'moi').with(4, 'Khăn len') : r[0] === 'P05' ? r.with(0, 'p05') : r) }));
  const preview = (await admin.post('/api/import/preview', { body: file })).data;
  assert.deepEqual(preview.changes.map((c) => c.field), ['password', 'wishlist']);
  assert.equal(preview.deletesResults, false);
  assert.equal((await admin.post('/api/import/confirm', { body: file })).status, 200);
  assert.deepEqual(saved().pairing.pairs, pairs);
  assert.equal((await binh.get('/api/state')).data.view, 'home');
  assert.equal((await chi.get('/api/state')).data.view, 'login');
  await login(3, 'moi');
  assert.equal((await admin.get('/api/pairs?all=1')).data.rows.length, 20, 'id đổi hoa thường không làm mất kết quả');
});

test('import lại: đổi receiver_ids phải xác nhận mới xóa kết quả', async () => {
  const admin = await login(1);
  const file = workbook(sampleRows({ limits: { P02: 'P03', P06: 'P03' } }));
  const refused = await admin.post('/api/import/confirm', { body: file });
  assert.deepEqual([refused.status, refused.data.review.deletesResults], [409, true]);
  assert.ok(saved().pairing, 'chưa xác nhận thì kết quả còn nguyên');
  assert.equal((await admin.post('/api/import/confirm?delete=1', { body: file })).status, 200);
  assert.equal(saved().pairing, null);

  const stuck = await admin.post('/api/pair', { json: {} });
  assert.equal(stuck.status, 422);
  assert.match(stuck.data.reasons[0], /^Bình và Khánh chỉ được tặng cho Chi\./);
  assert.equal(saved().pairing, null, 'không ghép được thì không lưu gì');
});

test('khởi động lại máy chủ vẫn còn danh sách', async () => {
  await stop();
  await start();
  assert.equal((await client().get('/api/state')).data.players.length, 20);
  await login(1);
});

test('không tải được file ngoài public', async () => {
  for (const path of ['/data/state.json', '/..%2fdata%2fstate.json', '/.env', '/lib/app.js', '/server.js']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
});

test('yêu cầu quá lớn hoặc sai định dạng', async () => {
  const c = client();
  assert.equal((await c.post('/api/login', { body: 'x' })).status, 400);
  assert.equal((await c.post('/api/login', { body: 'null' })).status, 400);
  assert.equal((await c.post('/api/login', { json: { id: 5, password: {} } })).status, 401);
  assert.equal((await c.post('/api/login', { body: 'x'.repeat(20000) })).status, 413);
});
