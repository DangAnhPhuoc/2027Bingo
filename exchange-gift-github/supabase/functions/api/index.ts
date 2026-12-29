import { createHandler } from './app.js';

const url = Deno.env.get('SUPABASE_URL')!;
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  ?? JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')!).default;

async function rest(query: string, init: RequestInit = {}) {
  const res = await fetch(`${url}/rest/v1/app_state?${query}`, {
    ...init,
    headers: {
      apikey: key,
      ...(key.startsWith('eyJ') && { Authorization: `Bearer ${key}` }),
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
  });
  if (!res.ok) throw new Error(`Lỗi database ${res.status}: ${await res.text()}`);
  return res.json();
}

const db = {
  async load() {
    const [row] = await rest('id=eq.1&select=version,data');
    if (!row) throw new Error('Chưa chạy schema.sql');
    return row;
  },
  async save(data: unknown, version: number) {
    const rows = await rest(`id=eq.1&version=eq.${version}&select=version`, {
      method: 'PATCH',
      body: JSON.stringify({ data, version: version + 1 }),
    });
    return rows.length === 1;
  },
};

Deno.serve(createHandler({
  db,
  adminPassword: (Deno.env.get('ADMIN_PASSWORD') ?? '').trim(),
  allowedOrigin: Deno.env.get('ALLOWED_ORIGIN') ?? 'https://danganhphuoc.github.io',
}));
