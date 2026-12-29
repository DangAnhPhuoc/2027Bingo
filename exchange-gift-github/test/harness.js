// Bọc Edge Function thành một máy chủ Node với database giả (một file), để chạy test nghiệp vụ.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createHandler } from '../supabase/functions/api/app.js';

export function createApp({ dataDir, adminPassword, turnMs }) {
  const file = join(dataDir, 'state.json');
  let version = 0;
  let data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const db = {
    load: async () => ({ version, data: structuredClone(data) }),
    save: async (next, expected) => {
      if (expected !== version) return false;
      version++;
      data = structuredClone(next);
      writeFileSync(file, JSON.stringify(data));
      return true;
    },
  };
  const handle = createHandler({ db, adminPassword, turnMs, allowedOrigin: 'https://example.github.io' });
  const timers = new Set();

  const call = (method, url, headers, body) => handle(new Request(`http://x${url}`, { method, headers, ...(body && { body, duplex: 'half' }) }));

  const server = createServer(async (req, res) => {
    const session = /exchange_gift=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
    const headers = { ...req.headers, ...(session && { 'x-session': session }) };
    if (req.url === '/api/events') {
      // Giả lập trình duyệt: hỏi /api/state định kỳ, có dữ liệu mới thì đẩy xuống
      let rev = null;
      let timer;
      const poll = async (first) => {
        const state = await (await call('GET', '/api/state', headers)).json();
        if (state.view !== 'home') { if (first) res.writeHead(401); return res.end(); }
        if (first) res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        if (state.rev !== rev) { rev = state.rev; res.write(`data: ${JSON.stringify(state)}\n\n`); }
        timer = setTimeout(poll, 50);
        timers.add(timer);
      };
      res.on('close', () => clearTimeout(timer));
      return poll(true);
    }
    const out = await call(req.method, req.url, headers, req.method === 'POST' ? req : undefined);
    const bytes = Buffer.from(await out.arrayBuffer());
    const reply = Object.fromEntries(out.headers);
    if (req.url === '/api/login' && out.ok) reply['set-cookie'] = `exchange_gift=${JSON.parse(bytes).token}; HttpOnly; SameSite=Lax`;
    res.writeHead(out.status, reply);
    res.end(bytes);
  });
  server.on('close', () => timers.forEach(clearTimeout));
  return server;
}
