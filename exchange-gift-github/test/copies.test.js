import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('server và giao diện dùng cùng danh sách món và luật ma trận', () => {
  for (const name of ['board.js', 'dishes.js']) {
    const read = (dir) => readFileSync(new URL(`../${dir}/${name}`, import.meta.url), 'utf8');
    assert.equal(read('supabase/functions/api'), read('public'), name);
  }
});
