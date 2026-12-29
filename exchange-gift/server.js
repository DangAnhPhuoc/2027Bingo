import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { createApp } from './lib/app.js';

try {
  process.loadEnvFile(join(import.meta.dirname, '.env'));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';
const setupCode = (process.env.SETUP_CODE ?? '').trim();
const dataDir = process.env.DATA_DIR || join(import.meta.dirname, 'data');

const server = createApp({ dataDir, setupCode });

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Cổng ${port} đang có chương trình khác dùng. Đổi PORT trong file .env.` : e);
  process.exit(1);
});

server.listen(port, host, () => {
  console.log('Exchange Gift đang chạy tại:');
  console.log(`  http://localhost:${port}`);
  if (host === '0.0.0.0') {
    for (const list of Object.values(networkInterfaces())) {
      for (const i of list) if (i.family === 'IPv4' && !i.internal) console.log(`  http://${i.address}:${port}`);
    }
  }
  if (!setupCode) console.log('Chưa có SETUP_CODE trong file .env, nên chưa thiết lập được danh sách người chơi.');
});
