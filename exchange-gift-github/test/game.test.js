import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoDish, begin, confirmBoard, currentPlayer, drawOrder, eat, isBoard, isPaused, newGame, pause, resume, viewGame } from '../supabase/functions/api/game.js';
import { shuffle } from '../supabase/functions/api/pairing.js';
import { LINES, missingCount } from '../public/board.js';
import { DISHES } from '../public/dishes.js';
import { lastEaten } from '../public/game.js';

const all = DISHES.map((_, i) => i);
const board = (from) => Array.from({ length: 25 }, (_, i) => (from + i) % 100);
const now = 1_000_000;

/** Ván đang chơi với thứ tự cố định theo `boards`. */
function playing(boards) {
  const ids = Object.keys(boards);
  let game = newGame();
  for (const id of ids) game = confirmBoard(game, id, boards[id]);
  return begin({ ...drawOrder(game, ids), order: ids }, now);
}
const eatAll = (game, dishes) => dishes.reduce((g, dish) => eat(g, dish, { now }), game);

test('danh sách có 100 món khác nhau của đủ ba miền', () => {
  assert.equal(DISHES.length, 100);
  assert.equal(new Set(DISHES.map((d) => d.name)).size, 100);
  assert.deepEqual([...new Set(DISHES.map((d) => d.region))].sort(), ['Bắc', 'Nam', 'Trung']);
  assert.ok(DISHES.every((d) => d.name && d.place));
});

test('có 12 hàng thắng: 5 ngang, 5 dọc, 2 chéo', () => {
  assert.equal(new Set(LINES.map((line) => line.join())).size, 12);
  for (const line of LINES) {
    assert.equal(missingCount(all.slice(0, 25), line), 0);
    assert.equal(missingCount(all.slice(0, 25), line.slice(1)), 1);
  }
});

test('ma trận phải đủ 25 món khác nhau', () => {
  assert.ok(isBoard(board(80)));
  for (const wrong of [null, 'x', [], board(0).slice(1), [...board(0), 30], board(0).fill(3, 0, 2), board(0).fill(100, 0, 1), board(0).fill(-1, 0, 1), board(0).fill(1.5, 0, 1), board(0).fill('1', 0, 1), board(0).fill(null, 0, 1)]) {
    assert.equal(isBoard(wrong), false, JSON.stringify(wrong));
  }
});

test('người chưa xác nhận bị loại khi random thứ tự', () => {
  let game = newGame();
  for (const id of ['A', 'B', 'C']) game = confirmBoard(game, id, board(0));
  game = drawOrder(game, ['A', 'B', 'C', 'D', 'E']);
  assert.deepEqual([[...game.order].sort(), game.out, game.phase], [['A', 'B', 'C'], ['D', 'E'], 'order']);
});

test('lần lượt từng người, hết vòng thì quay lại, người đã thắng không chọn nữa', () => {
  // B thắng ngay ở món thứ 5 vì ma trận bắt đầu bằng đúng 5 món đó
  let game = playing({ A: board(40), B: board(0), C: board(70) });
  const turns = [];
  for (const dish of [0, 1, 2, 3, 4, 99, 98]) { turns.push(currentPlayer(game)); game = eat(game, dish, { now }); }
  assert.equal(turns.join(''), 'ABCABCA');
  assert.deepEqual(game.ranks, { B: 1 });
  assert.equal(currentPlayer(game), 'C', 'bỏ qua B');
});

test('thắng cùng lúc thì đồng hạng, người sau tính tiếp: 1, 1, 3', () => {
  let game = playing({ A: board(0), B: board(0).toReversed(), C: board(25), D: board(50) });
  game = eatAll(game, [0, 1, 2, 3, 4]);
  assert.deepEqual(game.ranks, { A: 1, B: 1 });
  game = eatAll(game, [25, 26, 27, 28, 29]);
  assert.deepEqual([game.ranks, game.phase, game.clock], [{ A: 1, B: 1, C: 3, D: 4 }, 'done', null], 'người còn lại cuối cùng nhận hạng chót');
});

test('cả nhóm cuối thắng cùng lúc thì không ai bị xếp chót', () => {
  const game = eatAll(playing({ A: board(0), B: board(0) }), [0, 1, 2, 3, 4]);
  assert.deepEqual([game.ranks, game.phase], [{ A: 1, B: 1 }, 'done']);
});

test('ghi lại ai ăn món nào, và ai thắng nhờ món đó', () => {
  const names = new Map([['A', 'An'], ['B', 'Bình'], ['C', 'Chi'], ['D', 'Dũng']]);
  const see = (game, id) => viewGame(game, { id, admin: !id }, names, now);
  let game = playing({ A: board(0), B: board(0), C: board(25), D: board(50) });
  assert.deepEqual([see(game, 'A').log, lastEaten(see(game, 'A'))], [[], null], 'chưa ai ăn');

  game = eatAll(game, [0, 1, 2]);
  assert.deepEqual(lastEaten(see(game, 'A')), { text: `Chi vừa ăn ${DISHES[2].name}`, inBoard: true, won: '' });
  assert.deepEqual(lastEaten(see(game, 'C')), { text: `Bạn vừa ăn ${DISHES[2].name}`, inBoard: false, won: '' });
  assert.equal(lastEaten(see(game, null)).inBoard, null, 'Admin không có ma trận');
  assert.equal(lastEaten(see({ ...game, out: ['A'] }, 'A')).inBoard, null, 'người bị loại không có ma trận trong ván');

  game = eat(eatAll(game, [3]), 4, { now, auto: true });
  assert.deepEqual(see(game, 'C').log.at(-1), { name: 'An', me: false, dish: 4, auto: true, won: [{ name: 'An', me: false, rank: 1 }, { name: 'Bình', me: false, rank: 1 }] });
  assert.deepEqual(lastEaten(see(game, 'C')), { text: `An hết giờ, máy chọn ${DISHES[4].name}`, inBoard: false, won: 'An và Bình vừa thắng, hạng 1' });
  assert.equal(lastEaten(see(game, 'A')).won, 'Bình vừa thắng, hạng 1', 'mình thắng thì tiêu đề lớn đã báo');

  game = eatAll(game, [25, 26, 27, 28, 29]);
  assert.equal(game.phase, 'done');
  assert.deepEqual(game.log.map((entry) => entry.dish), game.eaten);
  assert.deepEqual(lastEaten(see(game, null)), { text: `Món cuối cùng: Chi ăn ${DISHES[29].name}`, inBoard: null, won: 'Chi thắng, hạng 3' }, 'người còn lại nhận hạng chót chứ không thắng');
});

test('ván lưu từ bản web cũ chưa có danh sách món đã ăn vẫn chơi tiếp được', () => {
  const { log, ...old } = eatAll(playing({ A: board(0), B: board(25) }), [0, 25]);
  const names = new Map([['A', 'An'], ['B', 'Bình']]);
  assert.equal(log.length, 2);
  assert.deepEqual(viewGame(old, { id: 'A' }, names, now).log, []);
  assert.deepEqual(eat(old, 1, { now }).log, [{ by: 'A', dish: 1, auto: false, won: [] }]);
});

test('tạm dừng giữ nguyên số giây còn lại', () => {
  let game = playing({ A: board(0), B: board(25) });
  assert.equal(game.clock.ends, now + 60_000);
  game = pause(game, now + 20_000);
  assert.ok(isPaused(game));
  assert.equal(viewGame(game, { id: 'A' }, new Map([['A', 'An'], ['B', 'Bình']]), now + 50_000).remaining, 40_000);
  assert.equal(resume(game, now + 90_000).clock.ends, now + 130_000);
});

test('chơi 400 ván ngẫu nhiên: luôn ra bảng xếp hạng đúng luật', () => {
  for (let round = 0; round < 400; round++) {
    const ids = Array.from({ length: 2 + (round % 24) }, (_, i) => `P${i}`);
    let game = playing(Object.fromEntries(ids.map((id) => [id, shuffle(all).slice(0, 25)])));
    while (game.phase === 'play') {
      const me = currentPlayer(game);
      assert.equal(game.ranks[me], undefined);
      const dish = autoDish(game);
      assert.ok(game.boards[me].includes(dish) && !game.eaten.includes(dish), 'máy chọn món chưa ăn trong ma trận của người đó');
      game = eat(game, dish, { now, auto: true });
    }
    const ranks = Object.values(game.ranks).sort((a, b) => a - b);
    assert.equal(ranks.length, ids.length);
    ranks.forEach((rank, i) => assert.equal(rank, i && ranks[i - 1] === rank ? ranks[i - 1] : i + 1));
    assert.equal(new Set(game.eaten).size, game.eaten.length);
  }
});

test('mỗi người chỉ thấy phần của mình, Admin không thấy ma trận nào', () => {
  const names = new Map([['A', 'An'], ['B', 'Bình'], ['C', 'Chi'], ['D', 'Dũng']]);
  let game = playing({ A: board(0), B: board(30), C: board(60) });
  game = { ...eatAll(game, [30, 31, 32, 33]), out: ['D'] };
  const an = viewGame(game, { id: 'A' }, names, now);
  assert.deepEqual(an.almost, [{ name: 'Bình', me: false }], 'báo tên người chỉ còn thiếu 1 món');
  assert.deepEqual(an.mine.board, board(0));
  assert.ok(!JSON.stringify(an).includes(JSON.stringify(board(30))));
  assert.deepEqual([an.turn, an.ahead], [{ name: 'Bình', me: false }, 2], 'Bình, Chi rồi tới An');
  const admin = viewGame(game, { id: null, admin: true }, names, now);
  assert.deepEqual(admin.mine, { board: null, confirmed: false, out: false, rank: null });
  assert.deepEqual([admin.turn, admin.ahead, admin.almost, admin.total], [{ name: 'Bình', me: false }, null, an.almost, 4]);
  assert.ok([0, 30, 60].every((from) => !JSON.stringify(admin).includes(JSON.stringify(board(from)))));
  assert.deepEqual([viewGame(game, { id: 'B' }, names, now).ahead, viewGame(game, { id: 'C' }, names, now).ahead], [0, 1]);
  const out = viewGame(game, { id: 'D' }, names, now);
  assert.deepEqual([out.mine.out, out.mine.board, out.ahead], [true, null, null]);

  const order = { ...game, phase: 'order' };
  assert.deepEqual(viewGame(order, { id: 'B' }, names, now).place, { at: 2, before: 'An', after: 'Chi', last: false });
  assert.deepEqual(viewGame(order, { id: 'C' }, names, now).place, { at: 3, before: 'Bình', after: 'An', last: true });
  assert.equal(viewGame(order, { id: 'B' }, names, now).order, undefined, 'player không thấy cả thứ tự');
  assert.deepEqual([viewGame(order, { id: null, admin: true }, names, now).order, viewGame(order, { id: null, admin: true }, names, now).place], [['An', 'Bình', 'Chi'], null]);
});
