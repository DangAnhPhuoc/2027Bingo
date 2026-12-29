// Luật trò chơi "Ai ăn nhiều món hơn?". Mỗi hàm nhận một ván và trả về ván mới, không sửa ván cũ.
import { randomInt, randomUUID } from 'node:crypto';
import { CELLS, missingCount } from '../public/board.js';
import { DISHES } from '../public/dishes.js';
import { shuffle } from './pairing.js';

export const TURN_MS = 60_000;

/** phase: arrange (xếp ma trận) → order (đã có thứ tự) → play (đang ăn) → done (đã có bảng xếp hạng). */
export const newGame = ({ restarted = false } = {}) => ({
  id: randomUUID(),
  restarted, // thay cho một ván đang chơi dở
  phase: 'arrange',
  boards: {}, // id người chơi → 25 số thứ tự món
  confirmed: [],
  order: [],
  out: [], // chưa xác nhận khi random thứ tự
  turn: 0, // đang đến lượt order[turn]
  eaten: [],
  ranks: {}, // id người chơi → hạng
  log: [], // từng món đã ăn: { by, dish, auto, won }, won là id những người thắng nhờ món đó
  clock: null, // { ends } khi đồng hồ chạy, { left } khi tạm dừng
});

export const isDish = (dish) => Number.isInteger(dish) && dish >= 0 && dish < DISHES.length;
export const isBoard = (board) => Array.isArray(board) && board.length === CELLS && new Set(board).size === CELLS && board.every(isDish);

export const reopenBoard = (game, id) => ({ ...game, confirmed: game.confirmed.filter((x) => x !== id) });

export const confirmBoard = (game, id, board) => ({
  ...game,
  boards: { ...game.boards, [id]: board },
  confirmed: [...reopenBoard(game, id).confirmed, id],
});

/** Random thứ tự chọn món. Ai chưa xác nhận thì không chơi ván này. */
export const drawOrder = (game, playerIds) => ({
  ...game,
  phase: 'order',
  order: shuffle(game.confirmed),
  out: playerIds.filter((id) => !game.confirmed.includes(id)),
});

export const begin = (game, now, turnMs = TURN_MS) => ({ ...game, phase: 'play', turn: 0, clock: { ends: now + turnMs } });

export const currentPlayer = (game) => (game.phase === 'play' ? game.order[game.turn] : null);
export const isPaused = (game) => game.phase === 'play' && game.clock.left !== undefined;
export const pause = (game, now) => ({ ...game, clock: { left: Math.max(0, game.clock.ends - now) } });
export const resume = (game, now) => ({ ...game, clock: { ends: now + game.clock.left } });

const playing = (game) => game.order.filter((id) => !game.ranks[id]);

/** Người đang đến lượt ăn 1 món: đánh dấu, xếp hạng người vừa thắng, chuyển lượt. */
export function eat(game, dish, { now, turnMs = TURN_MS, auto = false }) {
  const eaten = [...game.eaten, dish];
  const ranks = { ...game.ranks };
  // Thắng cùng lúc thì đồng hạng, người thắng sau tính tiếp từ số người đã thắng: 1, 1, 3
  const rank = Object.keys(ranks).length + 1;
  const won = playing(game).filter((id) => missingCount(game.boards[id], eaten) === 0);
  for (const id of won) ranks[id] = rank;

  // Ván lưu từ bản web cũ chưa có log
  const next = { ...game, eaten, ranks, log: [...(game.log ?? []), { by: currentPlayer(game), dish, auto, won }] };
  const left = playing(next);
  if (left.length < 2) {
    if (left.length) ranks[left[0]] = Object.keys(ranks).length + 1;
    return { ...next, phase: 'done', clock: null };
  }
  let { turn } = game;
  do turn = (turn + 1) % game.order.length; while (ranks[game.order[turn]]);
  return { ...next, turn, clock: { ends: now + turnMs } };
}

/** Hết giờ: chọn ngẫu nhiên 1 món chưa ăn trong ma trận của người đang đến lượt. */
export function autoDish(game) {
  const left = game.boards[currentPlayer(game)].filter((dish) => !game.eaten.includes(dish));
  return left[randomInt(left.length)];
}

/**
 * Phần của ván chơi mà một người được thấy. Không gửi ma trận của người khác, kể cả cho admin,
 * và không cho biết người sắp thắng còn thiếu món nào.
 * @param names Map id → tên hiện trên web, theo thứ tự danh sách
 */
export function viewGame(game, { id: me, admin }, names, now) {
  const { phase, order, ranks } = game;
  const person = (id) => ({ name: names.get(id), me: id === me });
  const people = (ids) => ids.map((id) => names.get(id));
  const place = order.indexOf(me);
  const view = {
    id: game.id,
    phase,
    total: names.size,
    confirmed: game.confirmed.length,
    mine: { board: game.boards[me] ?? null, confirmed: game.confirmed.includes(me), out: game.out.includes(me), rank: ranks[me] ?? null },
  };

  if (phase === 'arrange') return { ...view, restarted: Boolean(game.restarted), waiting: people([...names.keys()].filter((id) => !game.confirmed.includes(id))) };

  if (phase === 'order') {
    return {
      ...view,
      players: order.length,
      place: place < 0 ? null : {
        at: place + 1,
        before: place > 0 ? names.get(order[place - 1]) : null,
        after: names.get(order[(place + 1) % order.length]),
        last: place === order.length - 1,
      },
      ...(admin && { order: people(order) }),
    };
  }

  const left = playing(game);
  const shared = {
    ...view,
    eaten: game.eaten,
    log: (game.log ?? []).map(({ by, dish, auto, won }) => ({ ...person(by), dish, auto, won: won.map((id) => ({ ...person(id), rank: ranks[id] })) })),
    left: left.length,
    ranks: order.filter((id) => ranks[id]).sort((a, b) => ranks[a] - ranks[b]).map((id) => ({ ...person(id), rank: ranks[id] })),
    out: people(game.out),
  };
  if (phase === 'done') return shared;

  // Còn mấy người chưa thắng ăn trước mình, tính cả người đang đến lượt
  let ahead = null;
  if (left.includes(me)) {
    ahead = 0;
    for (let i = game.turn; order[i] !== me; i = (i + 1) % order.length) if (!ranks[order[i]]) ahead++;
  }
  return {
    ...shared,
    turn: person(currentPlayer(game)),
    ahead,
    almost: left.filter((id) => missingCount(game.boards[id], game.eaten) === 1).map(person),
    paused: isPaused(game),
    remaining: isPaused(game) ? game.clock.left : Math.max(0, game.clock.ends - now),
  };
}
