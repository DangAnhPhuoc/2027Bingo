import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explainStuck, makePairs } from '../supabase/functions/api/pairing.js';
import { player } from './helpers.js';

const ids = (n) => Array.from({ length: n }, (_, i) => `P${i + 1}`);

function checkValid(players, pairs) {
  assert.equal(Object.keys(pairs).length, players.length, 'mỗi người tặng 1');
  assert.equal(new Set(Object.values(pairs)).size, players.length, 'mỗi người nhận 1');
  for (const p of players) {
    assert.notEqual(pairs[p.id], p.id, 'không tự tặng mình');
    if (p.receiverIds.length) assert.ok(p.receiverIds.includes(pairs[p.id]), `${p.id} chỉ được tặng trong nhóm`);
  }
}

test('20 người, 3 người đặc biệt: 2000 lần ghép đều hợp lệ', () => {
  const limits = { P2: ['P3', 'P4'], P6: ['P7', 'P9'], P10: ['P1'] };
  const players = ids(20).map((id) => player(id, limits[id]));
  for (let i = 0; i < 2000; i++) checkValid(players, makePairs(players).pairs);
});

test('player đặc biệt nhận được mọi người trong nhóm, player thường nhận được mọi người còn lại', () => {
  const players = ids(6).map((id) => player(id, id === 'P1' ? ['P2', 'P3'] : []));
  const seen = new Map(players.map((p) => [p.id, new Set()]));
  for (let i = 0; i < 3000; i++) for (const [g, r] of Object.entries(makePairs(players).pairs)) seen.get(g).add(r);
  assert.deepEqual([...seen.get('P1')].sort(), ['P2', 'P3']);
  for (const id of ids(6).slice(1)) assert.equal(seen.get(id).size, 5, `${id} gặp đủ 5 người`);
});

test('phải đổi cặp mới ghép được thì vẫn ghép được', () => {
  // Chỉ có đúng một cách ghép: P1->P2, P2->P3, P3->P4, P4->P1
  const players = [player('P1', ['P2']), player('P2', ['P3']), player('P3', ['P2', 'P4']), player('P4')];
  for (let i = 0; i < 300; i++) assert.deepEqual(makePairs(players).pairs, { P1: 'P2', P2: 'P3', P3: 'P4', P4: 'P1' });
});

test('A và B tặng nhau được', () => {
  const players = [player('P1'), player('P2')];
  assert.deepEqual(makePairs(players).pairs, { P1: 'P2', P2: 'P1' });
});

test('trường hợp ngẫu nhiên: kết luận ghép được hay không khớp với cách thử hết', () => {
  const canPair = (players, i = 0, used = new Set()) => i === players.length || players.some((r) => {
    const g = players[i];
    if (r === g || used.has(r.id) || (g.receiverIds.length && !g.receiverIds.includes(r.id))) return false;
    used.add(r.id);
    const ok = canPair(players, i + 1, used);
    used.delete(r.id);
    return ok;
  });
  let possible = 0;
  let impossible = 0;
  for (let i = 0; i < 1500; i++) {
    const all = ids(2 + (i % 5));
    const players = all.map((id) => player(id, Math.random() < 0.6 ? all.filter((x) => x !== id && Math.random() < 0.4) : []));
    const made = makePairs(players);
    if (canPair(players)) { possible++; checkValid(players, made.pairs); } else {
      impossible++;
      assert.ok(made.stuck.length > made.receivers.length, 'nhóm bị kẹt đông hơn số người nhận');
      const [why, how] = explainStuck(made, players);
      assert.ok(why && how && !/undefined/.test(why + how));
    }
  }
  assert.ok(possible > 100 && impossible > 100, `${possible} ghép được, ${impossible} không`);
});

test('lời giải thích nêu đúng tên', () => {
  const players = [
    player('P1', ['P4', 'P5'], 'Bình'), player('P2', ['P4', 'P5'], 'Khánh'), player('P3', ['P4', 'P5'], 'Long'),
    player('P4', [], 'Chi'), player('P5', [], 'Dũng'), player('P6', [], 'An'),
  ];
  assert.deepEqual(explainStuck(makePairs(players), players), [
    'Bình, Khánh và Long chỉ được tặng cho Chi hoặc Dũng. Ba người tặng mà chỉ có hai người nhận nên thiếu một chỗ.',
    'Thêm id của người khác vào cột receiver_ids của một trong ba người rồi import lại.',
  ]);
});

test('không ai được tặng cho một người thì nêu tên người đó', () => {
  const players = [player('P1', ['P2'], 'An'), player('P2', ['P1'], 'Bình'), player('P3', [], 'Chi')];
  const [why, how] = explainStuck(makePairs(players), players);
  assert.match(why, /^Không ai tặng được cho Chi\./);
  assert.match(how, /P3/);
});
