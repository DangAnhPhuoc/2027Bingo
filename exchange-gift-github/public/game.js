// Màn hình trò chơi "Ai ăn nhiều món hơn?". Mỗi lần có dữ liệu mới, app.js vẽ lại cả màn hình bằng gameScreen().
import { CELLS, LINES, missingCells } from './board.js';
import { DISHES } from './dishes.js';
import { drawing, h } from './dom.js';

export const GAME = 'Ai ăn nhiều món hơn?';
const ALL = 'Tất cả';
const REGIONS = [ALL, 'Bắc', 'Trung', 'Nam'];
const BITE = '<svg class="bite" viewBox="0 0 30 30" aria-hidden="true"><g fill="#FFF4D6"><circle cx="29" cy="1" r="15"/><circle cx="13" cy="3" r="5.5"/><circle cx="17" cy="13" r="5.5"/><circle cx="27" cy="17" r="5.5"/></g></svg>';
// Ô nhỏ trên dải báo món vừa ăn: có trong ma trận thì là ô đã ăn, không có thì là ô trống
const BITTEN_CELL = '<svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true"><path fill="#C4182F" d="M8 2h13.2a5.5 5.5 0 0 0 2.6 8.6 5.5 5.5 0 0 0 5.6 5.6A5.5 5.5 0 0 0 38 18.8V32a6 6 0 0 1-6 6H8a6 6 0 0 1-6-6V8a6 6 0 0 1 6-6z"/></svg>';
const EMPTY_CELL = '<svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true"><path fill="none" stroke="#B9780F" stroke-width="2.5" stroke-dasharray="5 4" d="M8 3h24a5 5 0 0 1 5 5v24a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5z"/></svg>';
const RECENT = 5; // số món hiện sẵn trong khung "Các món đã ăn"

// ---------- phần chỉ có trên trình duyệt: ma trận đang xếp dở, ô đang chọn, chữ đang tìm ----------

const DRAFT = 'exchange-gift-draft';
const emptyBoard = () => Array(CELLS).fill(null);

export const freshUi = () => ({ game: null, step: '', board: emptyBoard(), cell: null, dish: null, region: ALL, search: '', allEaten: false, sending: false, error: '', offline: false });

function readDraft(owner, game) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(DRAFT));
    if (draft?.game === game && draft.owner === owner && draft.board?.length === CELLS) return draft.board;
  } catch { /* trình duyệt không cho lưu, hoặc dữ liệu hỏng */ }
  return null;
}

function saveDraft(owner, ui) {
  try { sessionStorage.setItem(DRAFT, JSON.stringify({ owner, game: ui.game, board: ui.board })); } catch { /* bỏ qua, chỉ mất khi tải lại trang */ }
}

const isMyTurn = (game) => game.phase === 'play' && game.turn.me;

/** Ván mới hoặc bước mới thì bỏ các lựa chọn cũ. Trả về true khi màn hình chuyển sang bước khác. */
export function syncUi(ui, { name, game }) {
  if (ui.game !== game.id) {
    const draft = readDraft(name, game.id);
    Object.assign(ui, freshUi(), { offline: ui.offline, game: game.id, board: draft ?? game.mine.board ?? emptyBoard() });
  }
  const step = [game.id, game.phase, game.mine.confirmed, isMyTurn(game), game.mine.rank].join();
  if (ui.step === step) return false;
  Object.assign(ui, { step, cell: null, dish: null, region: ALL, search: '', error: '' });
  return true;
}

/** Tiếng cần phát khi ván chơi chuyển từ `before` sang `game`. Vừa vào web thì chưa biết trước đó ra sao, nên không báo thắng. */
export function gameSounds(before, game) {
  if (!game) return [];
  const old = before?.id === game.id ? before : null;
  const winners = ({ ranks = [] }) => ranks.length;
  return [
    old && winners(game) > winners(old) && 'win',
    isMyTurn(game) && !(old && isMyTurn(old)) && 'turn',
  ].filter(Boolean);
}

// ---------- câu chữ ----------

const list = (names) => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} và ${names[names.length - 1]}`);
const shortList = (names) => (names.length > 8 ? `${names.slice(0, 5).join(', ')} và ${names.length - 5} người khác` : list(names));
const plain = (text) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

/** Trạng thái ván chơi trong khung quản lý ở trang chính của Admin. */
export function gameSummary(game) {
  if (!game) return { text: 'Màn hình của mọi người sẽ chuyển sang xếp ma trận.', button: 'Bắt đầu trò chơi' };
  if (game.phase === 'done') return { text: 'Đã chơi xong. Danh sách tặng - nhận xếp theo lượt đổi quà.', button: 'Xem bảng xếp hạng' };
  const text = {
    arrange: `Đang xếp ma trận. ${game.confirmed} trên ${game.total} người đã xác nhận.`,
    order: 'Đã có thứ tự chọn món, chưa bắt đầu ăn.',
    play: game.paused ? 'Đang tạm dừng.' : `Đang chơi. Còn ${game.left} người chưa thắng.`,
  }[game.phase];
  return { text, button: 'Vào trò chơi' };
}

/** Dải vàng ở trang đổi quà: mời vào trò chơi, hoặc báo lượt đổi quà. */
export function gameBand(game) {
  if (game.phase === 'done') {
    const { rank } = game.mine;
    return h('section', { class: 'band', 'aria-label': 'Lượt đổi quà của bạn' },
      rank && h('span', { class: 'band-rank', 'aria-hidden': 'true' }, rank),
      h('p', null, h('strong', null, rank ? `Bạn đổi quà thứ ${rank}` : 'Bạn đổi quà sau cùng'), h('span', null, rank ? 'Theo bảng xếp hạng của trò chơi.' : 'Bạn không chơi ván này.')),
      h('a', { class: 'button', href: '#tro-choi' }, 'Xem bảng xếp hạng'));
  }
  const [title, text, button] = isMyTurn(game) ? ['Đến lượt bạn ăn', 'Vào chọn món trước khi hết giờ.', 'Chọn món']
    : game.phase === 'arrange' && !game.mine.confirmed ? ['Trò chơi đã mở', 'Hạng cao hơn được đổi quà trước.', 'Xếp ma trận']
      : game.phase === 'arrange' ? ['Bạn đã xác nhận ma trận', 'Chờ admin random thứ tự chọn món.', 'Vào trò chơi']
        : ['Trò chơi đang diễn ra', 'Hạng cao hơn được đổi quà trước.', 'Vào trò chơi'];
  return h('section', { class: 'band', 'aria-label': 'Trò chơi' },
    h('p', null, h('strong', null, title), h('span', null, text)),
    h('a', { class: 'button', href: '#tro-choi' }, button));
}

/** Câu chữ trên dải báo món vừa ăn. `inBoard` là null khi người xem không có ma trận trong ván. */
export function lastEaten({ phase, log = [], mine }) {
  const last = log[log.length - 1];
  if (!last) return null;
  const done = phase === 'done';
  const others = last.won.filter((p) => !p.me); // mình thắng thì tiêu đề lớn đã báo
  return {
    text: `${done ? 'Món cuối cùng: ' : ''}${last.me ? 'Bạn' : last.name} ${last.auto ? 'hết giờ, máy chọn' : done ? 'ăn' : 'vừa ăn'} ${DISHES[last.dish].name}`,
    inBoard: mine.out || !mine.board ? null : mine.board.includes(last.dish),
    won: others.length ? `${shortList(others.map((p) => p.name))} ${done ? '' : 'vừa '}thắng, hạng ${others[0].rank}` : '',
  };
}

/** Admin không chơi, chỉ theo dõi ván. */
function adminHeadline({ phase, confirmed, total, log, paused, turn }) {
  if (phase === 'arrange') return ['Đang xếp ma trận', `${confirmed} trên ${total} người đã xác nhận.`];
  if (phase === 'order') return ['Đã có thứ tự chọn món', 'Mỗi người đang thấy số thứ tự của mình. Bấm "Bắt đầu ăn" khi mọi người đã sẵn sàng.'];
  if (phase === 'done') return ['Đã có thứ tự đổi quà', 'Đồng hạng thì đổi quà cùng lượt.'];
  return [`Đến lượt ${turn.name}`, paused ? 'Đang tạm dừng, đồng hồ không chạy.' : log.length ? '' : 'Ván chơi vừa bắt đầu.'];
}

function headline(state, ui, filled) {
  const { game } = state;
  const { mine, phase } = game;
  if (state.admin) return adminHeadline(game);
  if (phase === 'arrange' && mine.confirmed) return ['Đã xác nhận ma trận', 'Bạn vẫn sửa được cho đến khi admin random thứ tự.'];
  if (phase === 'arrange') {
    const chosen = ui.cell !== null && ui.board[ui.cell] !== null && DISHES[ui.board[ui.cell]].name;
    return ['Xếp 25 món vào ma trận', chosen ? `Đang chọn ${chosen}. Bấm món khác để thay, hoặc bấm ô khác để đổi chỗ.`
      : filled === CELLS ? 'Đã đủ 25 món. Bấm một ô nếu muốn đổi món hoặc đổi chỗ.'
        : `Đã xếp ${filled} trên 25 món. Bấm món trong danh sách để đặt vào ô trống.`];
  }
  if (mine.out) {
    const now = phase === 'play' ? ` Đang đến lượt ${game.turn.name}.` : '';
    return ['Bạn không chơi ván này', `Bạn chưa xác nhận ma trận khi admin random thứ tự. Bạn vẫn xem được ván chơi và sẽ đổi quà sau cùng.${now}`];
  }
  if (phase === 'order') return [`Bạn ăn thứ ${game.place.at}`, 'Chờ admin bấm "Bắt đầu ăn".'];
  if (phase === 'done') return [`Bạn hạng ${mine.rank}`, `Bạn đổi quà thứ ${mine.rank}. Đồng hạng thì đổi quà cùng lượt.`];

  const paused = 'Admin đang tạm dừng trò chơi.';
  if (mine.rank) return [`Bạn thắng, hạng ${mine.rank}!`, `Bạn được đổi quà thứ ${mine.rank} và không cần chọn món nữa. ${game.paused ? paused : `Đang đến lượt ${game.turn.name}.`}`];
  if (game.turn.me) return ['Đến lượt bạn ăn', game.paused ? paused : 'Chọn 1 món trong ma trận hoặc trong danh sách. Hết giờ, máy chọn giúp bạn.'];
  return [`Đến lượt ${game.turn.name}`, game.paused ? paused : game.ahead === 1 ? 'Bạn là người kế tiếp.' : `Còn ${game.ahead} lượt nữa đến bạn.`];
}

// ---------- các khung ----------

/** Dải điều khiển ván chơi của Admin. */
function adminStrip({ game }, ui, actions) {
  const tooFew = game.phase === 'arrange' && game.confirmed < 2;
  const [text, label, onclick, strong] = {
    arrange: () => [tooFew ? 'Cần ít nhất 2 người xác nhận mới random được thứ tự.' : 'Ai chưa xác nhận khi bạn random thứ tự sẽ bị loại khỏi ván này.', 'Random thứ tự chọn món', actions.askOrder, !game.waiting.length],
    order: () => [`Thứ tự chọn món của ${game.players} người:`, 'Bắt đầu ăn', () => actions.send('/api/game/begin'), true],
    play: () => [`Còn ${game.left} người chưa thắng, còn ${DISHES.length - game.eaten.length} món.`, game.paused ? 'Tiếp tục' : 'Tạm dừng', () => actions.send('/api/game/pause', { paused: !game.paused }), game.paused],
    done: () => ['Ván chơi đã kết thúc.', 'Chơi ván mới', actions.askNew, false],
  }[game.phase]();
  return h('section', { class: 'admin-strip', 'aria-labelledby': 'strip-title' },
    h('div', { class: 'strip-line' },
      h('div', { class: 'strip-text' }, h('h2', { id: 'strip-title' }, 'Điều khiển ván chơi'), h('p', null, text)),
      h('div', { class: 'strip-buttons' },
        game.phase === 'done' && h('a', { class: 'button', href: '#danh-sach' }, 'Xem danh sách tặng - nhận'),
        game.phase === 'order' && h('button', { type: 'button', class: 'button-line', disabled: ui.sending, onclick: () => actions.send('/api/game/order') }, 'Random lại'),
        h('button', { type: 'button', class: strong ? 'button' : 'button-line', disabled: ui.sending || tooFew, onclick }, label),
        game.phase !== 'done' && h('button', { type: 'button', class: 'button-line', disabled: ui.sending, onclick: actions.askRestart }, 'Bắt đầu lại'),
        h('button', { type: 'button', class: 'button-line', disabled: ui.sending, onclick: actions.askClose }, 'Đóng trò chơi'))),
    game.phase === 'order' && h('ol', { class: 'whole-order' }, game.order.map((name, i) => h('li', null, h('b', null, i + 1), h('span', null, name)))));
}

function boardCard({ game }, ui, actions, filled) {
  const { phase, mine } = game;
  const arranging = phase === 'arrange' && !mine.confirmed;
  const board = arranging ? ui.board : mine.board;
  const eaten = game.eaten ?? [];
  const log = game.log ?? [];
  const latest = log[log.length - 1]?.dish;
  const lines = eaten.length ? missingCells(board, eaten) : [];
  const won = LINES[lines.findIndex((cells) => !cells.length)] ?? [];
  const lastOne = phase === 'play' && !won.length ? lines.filter((cells) => cells.length === 1).flat() : [];
  const canPick = isMyTurn(game) && !game.paused;

  const cell = (dish, i) => {
    const name = dish === null ? '' : DISHES[dish].name;
    const gone = dish !== null && eaten.includes(dish);
    const place = won.indexOf(i);
    const chosen = arranging ? ui.cell === i : dish !== null && ui.dish === dish;
    const kind = place >= 0 ? `won won-${place}` : gone ? 'gone' : dish === null ? 'empty' : lastOne.includes(i) ? 'last-one' : '';
    return h('button', {
      type: 'button',
      class: ['cell', kind, chosen && 'chosen', gone && dish === latest && 'fresh'].filter(Boolean).join(' '),
      disabled: !(arranging || (canPick && !gone)),
      'aria-pressed': arranging || canPick ? String(chosen) : null,
      'aria-label': `${name || `Ô trống ${i + 1}`}${gone ? ', đã ăn' : ''}${place >= 0 ? ', thuộc hàng thắng' : ''}`,
      onclick: () => (arranging ? actions.tapCell(i) : actions.choose(dish)),
    }, gone && drawing(BITE), h('span', null, name));
  };

  return h('section', { class: 'board-card' },
    h('h2', null, lastOne.length ? 'Bạn chỉ còn thiếu 1 món!' : 'Ma trận của bạn'),
    h('div', { class: 'board-fit' }, h('div', { class: 'board' }, board.map(cell))),
    arranging && h('div', { class: 'board-buttons' },
      h('button', { type: 'button', class: 'button-line fill', onclick: actions.fill }, 'Random 25 món'),
      h('button', { type: 'button', class: 'button-line clear-all', onclick: actions.clear }, 'Xóa hết'),
      h('button', { type: 'button', class: 'button confirm', disabled: filled < CELLS || ui.sending, onclick: () => actions.send('/api/game/confirm', { board: ui.board }) }, 'Xác nhận ma trận')),
    phase === 'arrange' && mine.confirmed && h('button', { type: 'button', class: 'button-line', disabled: ui.sending, onclick: () => actions.send('/api/game/edit') }, 'Sửa ma trận'));
}

function dishList({ game }, ui, actions, filled) {
  const arranging = game.phase === 'arrange';
  const board = arranging ? ui.board : game.mine.board;
  const eaten = new Set(game.eaten);
  const words = plain(ui.search.trim());
  const left = DISHES.map((_, i) => i).filter((i) => !eaten.has(i));
  // Đến lượt ăn thì món trong ma trận của mình lên trước
  if (!arranging) left.sort((a, b) => board.includes(b) - board.includes(a) || a - b);
  const shown = left.filter((i) => (ui.region === ALL || DISHES[i].region === ui.region) && plain(`${DISHES[i].name} ${DISHES[i].place}`).includes(words));

  return h('section', { class: 'dishes' },
    h('h2', null, arranging ? `100 món ba miền, đã xếp ${filled}/25` : `Còn ${left.length} món`),
    h('input', { type: 'search', class: 'input', 'aria-label': 'Tìm món hoặc tỉnh thành', placeholder: 'Tìm món hoặc tỉnh thành', value: ui.search, oninput: (e) => actions.set({ search: e.target.value }) }),
    h('div', { class: 'regions', role: 'group', 'aria-label': 'Lọc theo miền' }, REGIONS.map((region) => h('button', {
      type: 'button', 'aria-pressed': String(ui.region === region), onclick: () => actions.set({ region }),
    }, region))),
    h('div', { class: arranging ? 'dish-scroll' : 'dish-scroll short' }, shown.map((i) => {
      const mine = board.includes(i);
      const pressed = arranging ? mine : ui.dish === i;
      return h('button', {
        type: 'button', class: ['dish', mine && 'mine', !arranging && pressed && 'chosen'].filter(Boolean).join(' '),
        'aria-pressed': String(pressed), disabled: !arranging && game.paused, onclick: () => (arranging ? actions.place(i) : actions.choose(i)),
      }, h('strong', null, DISHES[i].name), h('span', null, `${DISHES[i].place}${mine ? (arranging ? ', đã xếp' : ', có trong ma trận') : ''}`));
    })),
    !shown.length && h('p', null, `Không có món nào khớp. Thử tên khác hoặc chọn ${ALL}.`));
}

const almostCard = ({ almost }) => h('section', { class: 'almost' },
  h('h2', null, 'Chỉ còn thiếu 1 món'),
  almost.length ? h('ul', null, almost.map((p) => h('li', { class: p.me && 'me' }, p.me ? 'Bạn' : p.name)))
    : h('p', null, 'Chưa có ai. Tên sẽ hiện ở đây khi có người sắp thắng.'));

/** Dải báo món vừa ăn. `count` đổi thì hiệu ứng chạy lại. */
const eatenStrip = ({ text, inBoard, won }, count) => h('div', { class: ['just-eaten', `beat-${count % 2}`, inBoard && 'in-board'].filter(Boolean).join(' '), role: 'status' },
  inBoard !== null && drawing(inBoard ? BITTEN_CELL : EMPTY_CELL),
  h('p', null, h('strong', null, text), inBoard !== null && h('span', null, inBoard ? 'Có trong ma trận của bạn' : 'Không có trong ma trận của bạn')),
  won && h('b', null, won));

function eatenCard({ log }, ui, actions) {
  const shown = log.map((entry, i) => ({ ...entry, at: i + 1 })).reverse().slice(0, ui.allEaten ? log.length : RECENT);
  return h('section', { class: 'white-card' },
    h('h2', { id: 'eaten-title' }, `Các món đã ăn (${log.length})`),
    log.length ? h('ol', { class: 'eaten-list', 'aria-labelledby': 'eaten-title', tabindex: ui.allEaten ? 0 : null }, shown.map((entry) => h('li', null,
      h('b', null, entry.at), h('strong', null, DISHES[entry.dish].name), h('span', null, `${entry.me ? 'Bạn' : entry.name}${entry.auto ? ', máy\u00a0chọn' : ''}`))))
      : h('p', null, 'Chưa ai ăn món nào.'),
    log.length > RECENT && h('button', { type: 'button', class: 'link', 'aria-expanded': String(ui.allEaten), onclick: () => actions.set({ allEaten: !ui.allEaten }) }, ui.allEaten ? 'Thu gọn' : 'Xem tất cả'));
}

/** Danh sách đầy đủ người chưa xác nhận, để Admin nhắc từng người. */
const pendingCard = ({ waiting }) => h('section', { class: 'white-card' },
  h('h2', null, waiting.length ? `Chưa xác nhận (${waiting.length})` : 'Mọi người đã xác nhận'),
  waiting.length ? h('ul', { class: 'names' }, waiting.map((name) => h('li', null, name))) : h('p', null, 'Bạn random thứ tự chọn món được rồi.'));

const waitingCard = ({ confirmed, total, waiting }) => h('section', { class: 'white-card' },
  h('h2', null, `${confirmed} trên ${total} người đã xác nhận`),
  h('p', null, waiting.length ? `Chưa xác nhận: ${shortList(waiting)}.` : 'Tất cả đã sẵn sàng.'),
  h('p', { class: 'soft' }, 'Ai chưa xác nhận khi admin random thứ tự sẽ bị loại khỏi ván này.'));

const howTo = () => h('section', { class: 'on-red' },
  h('h2', null, 'Cách chơi'),
  h('ol', { class: 'steps' },
    h('li', null, 'Mỗi người lần lượt ăn 1 món. Ma trận nào có món đó đều được đánh dấu.'),
    h('li', null, 'Ai đủ 1 hàng trước thì xếp hạng trước.'),
    h('li', null, 'Hạng cao hơn được đổi quà trước.')));

function neighbours({ place }, name) {
  const row = (at, note, who, me) => h('li', { class: me && 'me' }, h('b', null, at), h('p', null, h('span', null, note), h('strong', null, who)));
  return h('ol', { class: 'neighbours' },
    place.before && row(place.at - 1, 'Người liền trước', place.before),
    row(place.at, 'Bạn', name, true),
    row(place.last ? 1 : place.at + 1, place.last ? 'Người liền sau, bắt đầu vòng mới' : 'Người liền sau', place.after));
}

const ranking = ({ phase, ranks, out }) => h('section', { class: 'on-red' },
  h('h2', null, phase === 'done' ? 'Thứ tự đổi quà' : 'Đã thắng'),
  !ranks.length && h('p', null, 'Chưa có ai thắng.'),
  h('ol', { class: 'ranking' }, ranks.map((p) => h('li', { class: p.me && 'me' },
    h('b', { class: p.rank <= 3 && 'top-three' }, p.rank), h('span', null, p.me ? `${p.name} (bạn)` : p.name)))),
  phase === 'done' && out.length > 0 && h('p', { class: 'left-out' }, `Không chơi ván này, đổi quà sau cùng: ${list(out)}.`));

// ---------- cả màn hình ----------

export function gameScreen(state, ui, actions, topBar) {
  const { game } = state;
  const { phase, mine } = game;
  const filled = ui.board.filter((dish) => dish !== null).length;
  const arranging = phase === 'arrange' && !mine.confirmed;
  const myTurn = isMyTurn(game);
  const [title, text] = headline(state, ui, filled);
  const hasBoard = !mine.out && (arranging || mine.board);
  const eating = phase === 'play' || phase === 'done';
  const note = lastEaten(game);
  const picked = myTurn && !game.paused && ui.dish !== null ? DISHES[ui.dish] : null;

  return {
    title: myTurn ? 'Đến lượt bạn!' : GAME,
    el: h('div', { class: 'page game' }, topBar,
      h('main', { class: phase },
        state.admin && adminStrip(state, ui, actions),
        h('p', { class: 'game-name' }, h('strong', null, GAME), h('span', null, 'Đủ 1 hàng ngang, dọc hoặc chéo là thắng')),
        h('section', { class: myTurn || (mine.rank && phase === 'play') ? 'headline gold' : 'headline', 'aria-live': 'polite' },
          h('div', null,
            h('h1', { tabindex: -1 }, title),
            text && h('p', null, text),
            phase === 'done' && !state.admin && h('a', { class: 'button gold', href: '#' }, 'Xem người bạn tặng quà')),
          phase === 'play' && !mine.out && !mine.rank && h('div', { class: 'clock', 'aria-hidden': 'true' }, h('b', { 'data-clock': '' }, actions.seconds()), h('span', null, 'giây'))),
        note && eatenStrip(note, game.log.length),
        h('div', { class: 'alerts', role: 'alert' },
          arranging && game.restarted && !state.admin && h('p', { class: 'info' }, 'Admin vừa bắt đầu lại trò chơi. Ván cũ đã bị xóa, bạn xếp ma trận mới nhé.'),
          ui.offline && h('p', { class: 'warn' }, 'Mất kết nối với máy chủ, đang thử nối lại…'),
          ui.error && h('p', { class: 'warn' }, ui.error)),
        state.admin ? h('div', { class: 'watch' },
          phase === 'arrange' && pendingCard(game),
          phase === 'play' && almostCard(game),
          eating && ranking(game),
          eating && eatenCard(game, ui, actions))
        : h('div', { class: hasBoard ? 'columns' : 'columns alone' },
          hasBoard && boardCard(state, ui, actions, filled),
          h('div', { class: 'side' },
            phase === 'play' && almostCard(game),
            (arranging || myTurn) && dishList(state, ui, actions, filled),
            phase === 'arrange' && mine.confirmed && waitingCard(game),
            phase === 'arrange' && howTo(),
            phase === 'order' && game.place && neighbours(game, state.name),
            eating && ranking(game),
            eating && eatenCard(game, ui, actions)))),
      picked && h('div', { class: 'pick-bar' },
        h('p', null, h('strong', null, picked.name), h('span', null, picked.place, ', còn ', h('span', { 'data-clock': '' }, actions.seconds()), ' giây')),
        h('button', { type: 'button', class: 'button', disabled: ui.sending, onclick: () => actions.send('/api/game/pick', { dish: ui.dish }) }, 'Ăn món này'))),
  };
}

// ---------- thao tác ----------

/**
 * @param redraw vẽ lại màn hình
 * @param send gửi thao tác lên máy chủ
 * @param openDialog hộp thoại của app.js
 */
export function gameActions({ ui, getState, redraw, send, openDialog, seconds }) {
  const set = (changes) => { Object.assign(ui, changes); redraw(); };
  const setBoard = (board) => { set({ board, cell: null }); saveDraft(getState().name, ui); };

  const ask = (title, text, yes, no, onYes) => {
    const dialog = openDialog({ 'aria-labelledby': 'ask-title' }, h('div', { class: 'inside' },
      h('div', { class: 'text' }, h('h2', { id: 'ask-title' }, title), h('p', null, text)),
      h('div', { class: 'buttons' },
        h('button', { type: 'button', class: 'button', onclick: () => { dialog.close(); onYes?.(); } }, yes),
        h('button', { type: 'button', class: 'button-line', autofocus: true, onclick: () => dialog.close() }, no))));
  };

  return {
    set, send, seconds,

    /** Đặt món vào ô đang chọn, không chọn ô nào thì vào ô trống đầu tiên. Món đã xếp thì chọn ô của món đó. */
    place(dish) {
      const at = ui.board.indexOf(dish);
      if (at >= 0) return set({ cell: ui.cell === at ? null : at });
      const cell = ui.cell ?? ui.board.indexOf(null);
      if (cell >= 0) setBoard(ui.board.map((d, i) => (i === cell ? dish : d)));
    },

    /** Bấm ô thứ hai thì hai ô đổi chỗ. */
    tapCell(cell) {
      if (ui.cell === null) return set({ cell });
      if (ui.cell === cell) return set({ cell: null });
      const other = ui.cell;
      setBoard(ui.board.map((d, i, board) => (i === cell ? board[other] : i === other ? board[cell] : d)));
    },

    fill() {
      const dishes = DISHES.map((_, i) => i);
      for (let i = 0; i < CELLS; i++) {
        const j = i + Math.floor(Math.random() * (dishes.length - i));
        [dishes[i], dishes[j]] = [dishes[j], dishes[i]];
      }
      setBoard(dishes.slice(0, CELLS));
    },
    clear: () => setBoard(emptyBoard()),
    choose: (dish) => set({ dish }),

    askOrder() {
      const { waiting } = getState().game;
      if (!waiting.length) return send('/api/game/order', { waiting });
      ask(`Loại ${waiting.length} người khỏi ván này?`, `${list(waiting)} chưa xác nhận ma trận. Họ không được chơi ván này và đổi quà sau cùng.`,
        'Loại và random thứ tự', 'Chờ thêm', () => send('/api/game/order', { waiting }));
    },

    askNew() {
      const { id } = getState().game;
      ask('Chơi ván mới?', 'Bảng xếp hạng hiện tại bị xóa. Thứ tự đổi quà tính theo ván mới.', 'Chơi ván mới', 'Giữ kết quả', () => send('/api/game/start', { replace: id }));
    },

    askRestart() {
      const { id } = getState().game;
      ask('Bắt đầu lại trò chơi?', 'Ma trận, thứ tự chọn món và hạng của ván này bị xóa. Mọi người xếp ma trận lại từ đầu. Kết quả ghép cặp tặng quà vẫn giữ nguyên.',
        'Bắt đầu lại', 'Giữ ván này', () => send('/api/game/start', { replace: id }));
    },

    askClose() {
      const { id, phase } = getState().game;
      ask('Đóng trò chơi?', `Trò chơi biến mất khỏi màn hình của mọi người cho tới khi bạn bấm "Bắt đầu trò chơi". ${phase === 'done' ? 'Bảng xếp hạng và thứ tự đổi quà bị xóa.' : 'Ván đang chơi bị xóa.'} Kết quả ghép cặp vẫn giữ nguyên.`,
        'Đóng trò chơi', 'Giữ lại', () => send('/api/game/close', { id }));
    },
  };
}
