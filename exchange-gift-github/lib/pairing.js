// Ghép cặp: mỗi người tặng 1 và nhận 1, không ai tự tặng mình, A và B có thể tặng nhau.
import { randomInt } from 'node:crypto';
import { idKey } from './roster.js';

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Player đặc biệt (có receiverIds) được ghép trước, rồi đến player thường.
 * Khi một người không còn ai để tặng, đổi lại các cặp đã ghép để nhường chỗ.
 * @returns {{ pairs: Record<string, string> } | { stuck: object[], receivers: object[] }}
 */
export function makePairs(players) {
  const byKey = new Map(players.map((p) => [idKey(p.id), p]));
  const allowed = (p) => (p.receiverIds.length ? p.receiverIds.map((id) => byKey.get(idKey(id))) : players).filter((r) => r && r !== p);
  const giverOf = new Map();

  const place = (giver, tried) => {
    const options = shuffle(allowed(giver)).filter((r) => !tried.has(r));
    const free = options.find((r) => !giverOf.has(r));
    if (free) { giverOf.set(free, giver); return true; }
    for (const r of options) {
      if (tried.has(r)) continue;
      tried.add(r);
      if (place(giverOf.get(r), tried)) { giverOf.set(r, giver); return true; }
    }
    return false;
  };

  const special = players.filter((p) => p.receiverIds.length);
  const normal = players.filter((p) => !p.receiverIds.length);
  for (const giver of [...shuffle(special), ...shuffle(normal)]) {
    const tried = new Set();
    if (!place(giver, tried)) {
      // Nhóm người tặng này đông hơn số người mà cả nhóm được phép tặng, nên không cách nào ghép đủ
      const receivers = players.filter((p) => tried.has(p));
      const group = new Set([giver, ...receivers.map((r) => giverOf.get(r))]);
      return { stuck: players.filter((p) => group.has(p)), receivers };
    }
  }
  return { pairs: Object.fromEntries([...giverOf].map(([receiver, giver]) => [giver.id, receiver.id])) };
}

const NUMBERS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín', 'mười'];
const count = (n) => NUMBERS[n] ?? String(n);
const capital = (s) => s[0].toUpperCase() + s.slice(1);

function names(people, word) {
  const all = people.map((p) => p.name);
  if (all.length > 8) return `${all.slice(0, 7).join(', ')} và ${all.length - 7} người khác`;
  return all.length < 2 ? all.join() : `${all.slice(0, -1).join(', ')} ${word} ${all.at(-1)}`;
}

/** Giải thích cho admin vì sao không ghép được và cách sửa. */
export function explainStuck({ stuck, receivers }, players) {
  const open = stuck.find((p) => !p.receiverIds.length);
  if (open) {
    // Có player thường trong nhóm bị kẹt chỉ khi chính người đó không được ai chọn
    const left = players.find((p) => !receivers.includes(p));
    return [
      `Không ai tặng được cho ${left.name}. Những người khác đều có receiver_ids và không ai ghi id ${left.id}.`,
      `Thêm ${left.id} vào cột receiver_ids của một người rồi import lại.`,
    ];
  }
  return [
    `${names(stuck, 'và')} chỉ được tặng cho ${names(receivers, 'hoặc')}. ${capital(count(stuck.length))} người tặng mà chỉ có ${count(receivers.length)} người nhận nên thiếu một chỗ.`,
    `Thêm id của người khác vào cột receiver_ids của một trong ${count(stuck.length)} người rồi import lại.`,
  ];
}
