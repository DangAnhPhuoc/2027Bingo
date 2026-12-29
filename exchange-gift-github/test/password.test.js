import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { createApp } from './harness.js';

const dir = mkdtempSync(join(tmpdir(), 'exchange-gift-pw-'));
let server;
let base;

const stop = () => new Promise((resolve) => { if (!server) return resolve(); server.close(resolve); server.closeAllConnections(); });
const start = async (adminPassword) => {
  await stop();
  server = createApp({ dataDir: dir, adminPassword });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
};
after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }); });

const post = async (path, json, cookie) => {
  const res = await fetch(base + path, { method: 'POST', body: JSON.stringify(json), headers: { 'x-exchange-gift': '1', ...(cookie && { cookie }) } });
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
};
const login = (password) => post('/api/login', { admin: true, password });
const view = async (cookie) => (await (await fetch(`${base}/api/state`, { headers: { cookie } })).json()).view;

test('Admin đổi password trên web, quên thì đặt secret khác để lấy lại', async () => {
  await start('secret-ban-dau');
  const me = (await login('secret-ban-dau')).cookie;
  const other = (await login('secret-ban-dau')).cookie;
  const change = (current, next, cookie = me) => post('/api/admin/password', { current, next }, cookie);

  assert.equal((await change('secret-ban-dau', 'password-moi', '')).status, 401);
  assert.equal((await change('sai', 'password-moi')).data.field, 'current');
  assert.equal((await change('secret-ban-dau', '  ngan  ')).data.field, 'next');
  assert.equal((await change('secret-ban-dau', 'password-moi')).status, 200);

  assert.equal(await view(me), 'home', 'máy đang đổi vẫn đăng nhập');
  assert.equal(await view(other), 'login', 'máy khác bị đăng xuất');
  assert.equal((await login('secret-ban-dau')).status, 401);
  assert.equal((await login('password-moi')).status, 200);
  assert.ok(!readFileSync(join(dir, 'state.json'), 'utf8').includes('password-moi'));

  await start('secret-ban-dau');
  assert.equal((await login('password-moi')).status, 200, 'deploy lại vẫn giữ password mới');
  await start('secret-dat-lai');
  assert.equal((await login('password-moi')).status, 401);
  assert.equal((await login('secret-dat-lai')).status, 200);
});
