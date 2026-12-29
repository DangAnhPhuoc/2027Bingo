import { h, morph } from './dom.js';
import { barFlap, closedEnvelope, openEnvelope, randomStage } from './envelope.js';
import { freshUi, GAME, gameActions, gameBand, gameScreen, gameSounds, gameSummary, syncUi } from './game.js';

// Nhạc chỉ là phần thêm: không tải được thì web vẫn chạy, chỉ không có tiếng
const sound = await import('./sound.js').catch(() => null);

const BRAND = 'Exchange Gift';
const API = 'https://ogkzbcmqdpimcmisjdxu.supabase.co/functions/v1';
const TOKEN = 'exchange_gift_session';
const FONTS = 'https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=Phudu:wght@700;800&display=swap';
const MAX_FILE = 5 * 1024 * 1024;
const GAME_HASH = '#tro-choi';
const SEEN_GAME = 'exchange-gift-seen';

const app = document.getElementById('app');
let state = null; // dữ liệu từ /api/state
let draft = null; // file đang xem trước: { bytes, review, message }
let notice = ''; // thông báo hiện một lần ở màn hình kế tiếp
let busy = false; // đang chạy hiệu ứng mở bao
let opened = false; // lần vào web này đã mở bao rồi, không chạy hiệu ứng nữa
let stopScreen = null;
let current = null; // màn hình đang hiện: { title, el, update }
let shown = ''; // phần dữ liệu mà trang chính đang hiện, để biết khi nào phải vẽ lại
let live = null; // vòng hỏi máy chủ định kỳ
let clockEnd = 0; // đồng hồ của lượt đang chơi hết giờ lúc nào, theo performance.now()
const ui = freshUi();

// ---------- gọi máy chủ ----------

class ApiError extends Error {
  constructor(status, data) { super(data.message ?? 'Có lỗi xảy ra, bạn thử lại nhé.'); this.status = status; this.data = data; }
}

async function api(method, path, { json, body, headers } = {}) {
  let res;
  try {
    const token = localStorage.getItem(TOKEN);
    res = await fetch(API + path, {
      method,
      headers: { ...(method === 'POST' && { 'X-Exchange-Gift': '1' }), ...(token && { 'X-Session': token }), ...(json && { 'Content-Type': 'application/json' }), ...headers },
      body: json ? JSON.stringify(json) : body,
    });
  } catch {
    throw new ApiError(0, { message: 'Không kết nối được máy chủ. Bạn kiểm tra mạng rồi thử lại nhé.' });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

/** Hết phiên đăng nhập hoặc dữ liệu đã đổi thì tải lại trang hiện tại, lỗi khác thì báo bằng `show`. */
async function guard(show, work) {
  try {
    await work();
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    if (e.status === 401 && state?.view === 'home') { notice = e.message; return goHome(); }
    show(e.message, e);
  }
}

// ---------- thành phần dùng chung ----------

const heading = (...children) => h('h1', { tabindex: -1 }, children);
const mark = () => h('span', { class: 'mark', 'aria-hidden': 'true' }, '!');
const warning = (text) => h('p', { class: 'warn', role: 'alert' }, mark(), h('span', null, text));

/** Chỗ báo lỗi: gọi show('...') để hiện, show('') để ẩn. */
function warningSlot() {
  const el = h('div', { hidden: true });
  return {
    el,
    show(text) { el.replaceChildren(...(text ? [warning(text)] : [])); el.hidden = !text; },
  };
}

function field({ id, label, control }) {
  const slot = warningSlot();
  control.id = id;
  control.setAttribute('aria-describedby', `${id}-error`);
  slot.el.id = `${id}-error`;
  return {
    control,
    el: h('div', { class: 'field' }, h('label', { for: id }, label), control, slot.el),
    error(text) {
      slot.show(text);
      if (text) { control.setAttribute('aria-invalid', 'true'); control.focus(); } else control.removeAttribute('aria-invalid');
    },
  };
}

async function whileBusy(button, work) {
  button.disabled = true;
  try { await work(); } finally { button.disabled = false; }
}

/** Mục "Trò chơi" chỉ có sau khi admin bấm bắt đầu. */
const topBar = (page = 'home') => h('header', { class: 'top' },
  state.game && h('nav', { 'aria-label': 'Chuyển mục' },
    h('a', { href: '#', 'aria-current': page === 'home' && 'page' }, 'Đổi quà'),
    h('a', { href: GAME_HASH, 'aria-current': page === 'game' && 'page' }, 'Trò chơi')),
  h('span', { class: 'who' }, state.name),
  sound?.soundButton(),
  h('button', { type: 'button', class: 'link', onclick: async () => {
    await api('POST', '/api/logout').catch(() => {});
    localStorage.removeItem(TOKEN);
    draft = null;
    goHome();
  } }, 'Đăng xuất'));

const LINK = /https?:\/\/[^\s<>"]+/gi;

/** Chỉ http và https mới thành link. */
function withLinks(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    const url = m[0].replace(/[.,;:!?)\]]+$/, '');
    out.push(text.slice(last, m.index), h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')));
    last = m.index + url.length;
  }
  out.push(text.slice(last));
  return out;
}

function nameSize(name) {
  const longest = Math.max(...name.split(/\s+/).map((word) => word.length));
  if (name.length <= 6) return 'name';
  return longest <= 8 && name.length <= 14 ? 'name medium' : 'name long';
}

function resultCard({ name, wishlist, message }) {
  const items = wishlist.split('\n').map((line) => line.replace(/^[-•*]\s+/, '').trim()).filter(Boolean);
  return h('div', { class: 'tall result' },
    heading(h('span', { class: 'lead' }, 'Bạn sẽ tặng quà cho'), ' ', h('span', { class: nameSize(name) }, name)),
    h('section', { class: 'wish' },
      h('h2', null, `Wishlist của ${name}`),
      items.length
        ? h('ul', null, items.map((item) => h('li', null, withLinks(item))))
        : h('p', null, `${name} chưa ghi wishlist, bạn tự chọn quà nhé.`),
      message && h('div', { class: 'words' },
        h('h2', null, `Đôi lời từ ${name}`),
        h('p', null, withLinks(message)))));
}

// ---------- đăng nhập ----------

/** Admin đứng riêng, không nằm trong danh sách người chơi. */
function loginScreen() {
  storeSeenGame(null);
  opened = false;
  const { adminReady, players } = state;
  const empty = !players.length;
  const intro = h('div', { class: 'intro' },
    heading(BRAND),
    h('p', { class: 'soft' }, empty ? 'Chưa có danh sách người chơi, bạn quay lại sau nhé.' : 'Đăng nhập để biết bạn sẽ tặng quà cho ai.'));
  const notReady = !adminReady && warning('Chưa đặt password Admin. Người cài web đặt secret ADMIN_PASSWORD trên Supabase.');
  const page = (...content) => ({ title: 'Đăng nhập', el: h('div', { class: 'page no-top' }, h('main', null, openEnvelope(h('div', { class: 'stack form' }, content), 'narrow'))) });
  if (empty && !adminReady) return page(intro, notReady);

  const select = h('select', { class: 'input', autocomplete: 'username' },
    !empty && h('option', { value: '' }, 'Chọn tên'),
    !empty && h('optgroup', { label: 'Người chơi' }, players.map((p) => h('option', { value: `player:${p.id}` }, p.label))),
    adminReady && h('optgroup', { label: 'Quản lý' }, h('option', { value: 'admin' }, 'Admin')));
  const name = field({ id: 'name', label: 'Tên của bạn', control: select });
  const password = field({
    id: 'password', label: 'Password',
    control: h('input', { class: 'input', type: 'password', autocomplete: 'current-password' }),
  });
  const submit = h('button', { class: 'button wide' }, 'Đăng nhập');

  return page(intro, takeNotice(), notReady, h('form', { class: 'stack form', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    name.error('');
    password.error('');
    if (!select.value) return name.error('Bạn chọn tên của mình trước nhé');
    if (!password.control.value) return password.error('Bạn nhập password nhé');
    whileBusy(submit, () => guard((text) => {
      password.error(text);
      password.control.select();
    }, async () => {
      const who = select.value === 'admin' ? { admin: true } : { id: select.value.slice('player:'.length) };
      const { token } = await api('POST', '/api/login', { json: { ...who, password: password.control.value } });
      localStorage.setItem(TOKEN, token);
      await goHome();
    }));
  } }, name.el, password.el, submit),
  !empty && h('p', { class: 'foot' }, 'Quên password thì hỏi admin.'));
}

function takeNotice() {
  const text = notice;
  notice = '';
  return text && h('p', { class: 'info', role: 'status' }, text);
}

// ---------- player ----------

const askCard = (onRandom) => h('div', { class: 'tall' }, h('div', { class: 'stack ask' },
  heading('bạn sẽ tặng quà cho ai?'),
  h('p', null, 'Bạn chỉ random một lần. Kết quả được giữ lại cho những lần đăng nhập sau.'),
  h('button', { type: 'button', class: 'random-button', onclick: (e) => onRandom(e.currentTarget) }, 'Random')));

/** Bao có hiệu ứng mở ra kết quả. Trong lúc chạy thì giữ nguyên màn hình, dữ liệu mới chờ chạy xong mới vẽ. */
function surprise(content, options) {
  const stage = randomStage(content, { ...options, onPhase(phase, step) {
    if (phase === 'shuffle') sound?.play('shuffle', { rate: 1 + step * 0.06 }); // mỗi nhịp xáo cao dần lên
    if (phase === 'open') sound?.play('open');
  } });
  const { game } = state; // ván chơi lúc vẽ màn hình này
  let pause = null;
  stopScreen = () => { stage.stop(); clearTimeout(pause); busy = false; };
  return {
    root: stage.root,
    async open() {
      const key = homeKey({ ...state, game });
      const card = resultCard(state.result);
      busy = true;
      opened = true;
      await stage.play(card);
      shown = key;
      card.querySelector('h1').focus({ preventScroll: true });
      // Trò chơi vừa mở trong lúc hiệu ứng đang chạy: cho xem kết quả một lát rồi mới chuyển.
      // Admin vừa ghép lại: tên này không còn đúng nữa, vẽ lại ngay.
      busy = homeKey() !== shown;
      if (busy) pause = setTimeout(() => { busy = false; showFresh(); }, state.result ? 6000 : 0);
    },
  };
}

/** Bao có nút Random. */
function randomCard() {
  opened = false;
  const slot = warningSlot();
  const card = askCard((button) => whileBusy(button, () => guard(slot.show, async () => {
    slot.show('');
    let result;
    busy = true; // giữ nguyên màn hình cho tới khi chạy xong hiệu ứng
    try {
      result = await api('POST', '/api/random');
    } catch (e) {
      busy = false;
      if (e.status === 409) return goHome(); // admin vừa xóa kết quả ghép cặp
      throw e;
    }
    state = { ...state, result };
    scrollTo({ top: 0, behavior: 'smooth' });
    await stage.open();
  })));
  card.firstChild.append(slot.el);
  const stage = surprise(card);
  return stage.root;
}

function playerScreen() {
  if (!state.paired) {
    return {
      title: 'Chưa có kết quả',
      el: h('div', { class: 'page closed' }, topBar(), h('main', null,
        h('div', { class: 'message' }, heading('Chưa có kết quả'), h('p', null, 'Admin chưa ghép cặp, bạn quay lại sau nhé.')),
        closedEnvelope())),
    };
  }
  const page = (envelope) => h('div', { class: 'page player' }, topBar(), h('main', null, state.game && gameBand(state.game), envelope));
  if (!state.result) return { title: 'Random', el: page(randomCard()) };
  if (opened) return { title: 'Kết quả', el: page(openEnvelope(resultCard(state.result))) };
  const stage = surprise(h('div', { class: 'tall' }), { again: true });
  return { title: 'Kết quả', el: page(stage.root), start: stage.open };
}

// ---------- admin ----------

/** Lời nhắn trên bao lì xì ở trang chính: đang ở bước nào và làm gì tiếp theo. */
function adminMessage({ game, paired, total }) {
  if (!total) return ['Chưa có danh sách người chơi', 'Điền danh sách vào file mẫu, rồi bấm "Import Excel".'];
  if (!paired) return ['Chưa ghép cặp', `Bấm "Ghép cặp" để ${total} người chơi có người nhận quà.`];
  if (!game) return ['Đã ghép cặp', 'Báo mọi người vào web bấm Random để biết mình tặng quà cho ai.'];
  if (game.phase === 'done') return ['Đã có thứ tự đổi quà', 'Danh sách tặng - nhận đã xếp theo lượt đổi quà.'];
  return ['Trò chơi đang diễn ra', 'Hạng cao hơn được đổi quà trước.'];
}

function adminScreen() {
  const slot = warningSlot();
  const status = h('p', { role: 'status' });
  const showStatus = () => {
    status.textContent = !state.total ? 'Tài khoản này chỉ quản lý, không đổi quà và không chơi trò chơi.'
      : !state.paired ? `Danh sách có ${state.total} người chơi.`
        : state.viewed ? `${state.viewed} trên ${state.total} người đã xem kết quả.`
          : 'Đã ghép xong. Chưa ai xem kết quả.';
  };
  showStatus();
  const gameText = h('p');
  const gameStatus = () => { if (state.paired) gameText.textContent = gameSummary(state.game).text; };
  gameStatus();

  const pair = (again) => async (button) => whileBusy(button, () => guard((text, e) => {
    if (e.data.reasons) stuckDialog(e.data);
    else if (e.status === 409) goHome();
    else slot.show(text);
  }, async () => {
    slot.show('');
    await api('POST', '/api/pair', { json: { again } });
    await goHome();
  }));

  const picker = filePicker(slot.show);
  const [title, text] = adminMessage(state);

  return {
    title: 'Trang chính',
    el: h('div', { class: 'page admin' }, topBar(), h('main', null,
      h('div', { class: 'main-card' }, openEnvelope(h('div', { class: 'tall' }, h('div', { class: 'stack ask big' }, heading(title), h('p', null, text))))),
      h('section', { class: 'panel', 'aria-labelledby': 'admin-title' },
        h('div', { class: 'about' }, h('h2', { id: 'admin-title' }, 'Quản lý'), status),
        takeNotice(),
        h('div', { class: 'actions' },
          state.total > 0 && !state.paired && h('button', { type: 'button', class: 'button wide', onclick: (e) => pair(false)(e.currentTarget) }, 'Ghép cặp'),
          state.paired && h('a', { class: 'button', href: '#danh-sach' }, 'Xem danh sách tặng - nhận'),
          state.paired && h('button', { type: 'button', class: 'button-line', onclick: () => againDialog(pair(true)) }, 'Ghép lại'),
          h('button', { type: 'button', class: state.total ? 'button-line' : 'button wide', onclick: picker.open }, 'Import Excel'),
          h('button', { type: 'button', class: 'link', onclick: downloadTemplate }, 'Tải file mẫu'),
          h('button', { type: 'button', class: 'link', onclick: passwordDialog }, 'Đổi password Admin'),
          picker.input),
        slot.el,
        state.paired && h('section', { class: 'game-start', 'aria-labelledby': 'game-title' },
          h('div', { class: 'about' }, h('h3', { id: 'game-title' }, GAME), gameText),
          state.game ? h('a', { class: 'button gold', href: GAME_HASH }, gameSummary(state.game).button)
            : h('button', { type: 'button', class: 'button gold', onclick: (e) => whileBusy(e.currentTarget, () => guard(slot.show, async () => {
              slot.show('');
              receive(await api('POST', '/api/game/start', { json: {} }));
            })) }, gameSummary(null).button))))),
    update: () => { showStatus(); gameStatus(); },
  };
}

function openDialog(props, ...children) {
  const dialog = h('dialog', { ...props, onclose: () => { dialog.remove(); showFresh(); } }, children);
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

const openedDialog = () => document.querySelector('dialog[open]');

function passwordDialog() {
  const input = (id, label, autocomplete) => field({ id, label, control: h('input', { class: 'input', type: 'password', autocomplete }) });
  const current = input('current-password', 'Password hiện tại', 'current-password');
  const next = input('next-password', 'Password mới, ít nhất 8 ký tự', 'new-password');
  const again = input('next-password-again', 'Nhập lại password mới', 'new-password');
  const slot = warningSlot();
  const submit = h('button', { class: 'button' }, 'Đổi password');

  const dialog = openDialog({ 'aria-labelledby': 'password-title' }, h('form', { class: 'inside', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    slot.show('');
    for (const f of [current, next, again]) f.error('');
    if (!current.control.value) return current.error('Bạn nhập password hiện tại nhé');
    if (next.control.value.trim().length < 8) return next.error('Password mới cần ít nhất 8 ký tự');
    if (again.control.value !== next.control.value) return again.error('Hai lần nhập password mới chưa giống nhau');
    whileBusy(submit, () => guard((text, err) => {
      const at = { current, next }[err.data.field];
      if (at) at.error(text); else slot.show(text);
    }, async () => {
      await api('POST', '/api/admin/password', { json: { current: current.control.value, next: next.control.value } });
      dialog.close();
      notice = 'Đã đổi password Admin.';
      await goHome();
    }));
  } },
    h('div', { class: 'text' },
      h('h2', { id: 'password-title' }, 'Đổi password Admin'),
      h('p', null, 'Đổi xong, các máy khác đang đăng nhập Admin sẽ bị đăng xuất.')),
    current.el, next.el, again.el, slot.el,
    h('div', { class: 'buttons' }, submit, h('button', { type: 'button', class: 'button-line', onclick: () => dialog.close() }, 'Giữ password cũ'))));
}

function againDialog(pairAgain) {
  const seen = state.viewed ? `${state.viewed} người đã xem kết quả.` : 'Chưa ai xem kết quả.';
  const dialog = openDialog({ 'aria-labelledby': 'again-title' }, h('div', { class: 'inside' },
    h('div', { class: 'text' },
      h('h2', { id: 'again-title' }, `Ghép lại cho cả ${state.total} người?`),
      h('p', null, `${seen} Khi ghép lại, kết quả cũ bị thay hết và mọi người phải random lại.`)),
    h('div', { class: 'buttons' },
      h('button', { type: 'button', class: 'button', onclick: async (e) => {
        const button = e.currentTarget;
        dialog.close();
        await pairAgain(button);
      } }, 'Ghép lại'),
      h('button', { type: 'button', class: 'button-line', autofocus: true, onclick: () => dialog.close() }, 'Giữ kết quả cũ'))));
}

function stuckDialog({ reasons: [why, how], kept }) {
  const problem = warningSlot();
  const picker = filePicker(problem.show);
  const dialog = openDialog({ role: 'alertdialog', 'aria-labelledby': 'stuck-title' },
    h('div', { class: 'strip' }, mark(), h('h2', { id: 'stuck-title' }, 'Không ghép được')),
    h('div', { class: 'inside' },
      h('div', { class: 'text' }, h('p', null, why), h('p', null, kept ? `${how} Kết quả cũ vẫn giữ nguyên.` : how)),
      problem.el,
      h('div', { class: 'buttons' },
        h('button', { type: 'button', class: 'button', onclick: picker.open }, 'Import Excel'),
        h('button', { type: 'button', class: 'button-line', onclick: () => dialog.close() }, 'Đóng'),
        picker.input)));
}

// ---------- danh sách tặng - nhận ----------

async function pairsScreen() {
  const data = await api('GET', '/api/pairs');
  return {
    title: 'Danh sách tặng - nhận',
    el: h('div', { class: 'paper slim' },
      h('div', { class: 'bar' }, h('div', { class: 'bar-in' },
        h('a', { href: '#' }, 'Về trang chính'),
        h('span', { class: 'who' }, state.name), sound?.soundButton()), barFlap()),
      h('main', null,
        h('div', { class: 'heading' },
          heading('Danh sách ', h('span', { class: 'keep' }, 'tặng - nhận')),
          h('p', null, data.byTurn ? `Xếp theo lượt đổi quà của trò chơi.${data.someOut ? ' Người không chơi đổi quà cuối cùng.' : ''}` : `${data.viewed} trên ${data.total} người đã xem kết quả.`)),
        h('div', { class: 'scroll' }, h('table', { class: 'table pairs' },
          headRow(...(data.byTurn ? ['Lượt'] : []), 'Người tặng', 'Người nhận', 'Trạng thái'),
          h('tbody', null, data.rows.map((r) => h('tr', null,
            data.byTurn && h('td', { class: 'turn' }, r.turn ?? 'Cuối'),
            h('th', { scope: 'row' }, r.giver, r.limit && h('div', { class: 'limit' }, `Chỉ random trong: ${r.limit}`)),
            h('td', null, r.receiver),
            h('td', null, h('span', { class: r.viewed ? 'seen yes' : 'seen' }, r.viewed ? 'Đã xem' : 'Chưa xem'))))))))),
  };
}

const headRow = (...names) => h('thead', null, h('tr', null, names.map((n) => h('th', { scope: 'col' }, n))));

// ---------- import ----------

/** Nút mở hộp chọn file, chọn xong thì kiểm tra file và mở trang xem trước. */
function filePicker(showError) {
  const input = h('input', { type: 'file', accept: '.xlsx', hidden: true, onchange: async () => {
    const [file] = input.files;
    if (!file) return;
    await guard(showError, () => checkFile(file));
    input.value = '';
  } });
  return { input, open: () => input.click() };
}

async function checkFile(file) {
  if (!/\.xlsx$/i.test(file.name)) throw new ApiError(0, { message: 'Bạn chọn file Excel có đuôi .xlsx nhé.' });
  if (file.size > MAX_FILE) throw new ApiError(0, { message: 'File quá lớn, tối đa 5 MB.' });
  let bytes;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    throw new ApiError(0, { message: 'Không đọc được file. Đóng file trong Excel rồi chọn lại nhé.' });
  }
  const review = await api('POST', '/api/import/preview', { body: bytes });
  draft = { bytes, review };
  if (location.hash === '#kiem-tra') await render(); else location.hash = 'kiem-tra';
}

function previewScreen() {
  const { review } = draft;
  const slot = warningSlot();
  if (draft.message) { slot.show(draft.message); draft.message = ''; }
  const picker = filePicker(slot.show);

  const confirm = (label, name = 'button') => h('button', { type: 'button', class: name, onclick: (e) => whileBusy(e.currentTarget, () => guard((text, err) => {
    if (!err.data.review) return slot.show(text);
    draft = { ...draft, review: err.data.review, message: text };
    return render();
  }, async () => {
    const { total } = await api('POST', `/api/import/confirm${review.deletesResults ? '?delete=1' : ''}`, { body: draft.bytes });
    draft = null;
    notice = review.first ? `Đã lưu danh sách ${total} người.` : 'Đã dùng danh sách mới.';
    await goHome();
  })) }, label);
  const chooseAgain = (name) => h('button', { type: 'button', class: name, onclick: picker.open }, 'Chọn lại file');
  const keepOld = (name = 'button-line') => h('button', { type: 'button', class: name, onclick: () => { draft = null; goHome(); } }, 'Giữ danh sách cũ');

  const content = !review.ok ? errorView(review, chooseAgain)
    : review.first ? firstView(review, confirm, chooseAgain) : changeView(review, confirm, chooseAgain, keepOld);

  return {
    title: 'Kiểm tra file Excel',
    el: h('div', { class: 'paper' },
      h('div', { class: 'bar' }, h('div', { class: 'bar-in' },
        h('a', { class: 'brand', href: '#' }, BRAND),
        h('span', { class: 'who' }, state.name), sound?.soundButton()), barFlap()),
      h('main', null, content[0], slot.el, content.slice(1), picker.input)),
  };
}

const pageHeading = (title, text) => h('div', { class: 'heading' }, heading(title), h('p', null, text));

function errorView({ total, rowErrors, fileErrors, rows, first }, chooseAgain) {
  return [
    pageHeading('Kiểm tra danh sách', rowErrors.length
      ? `File có ${total} dòng, trong đó ${rowErrors.length} dòng bị lỗi. Sửa các dòng này trong Excel rồi chọn lại file.`
      : 'File chưa dùng được. Sửa trong Excel rồi chọn lại file.'),
    h('section', null,
      fileErrors.map((text) => h('p', { class: 'warn' }, mark(), h('span', null, text))),
      rowErrors.length > 0 && h('div', null,
        h('div', { class: 'warn-title' }, mark(), h('h2', null, `${rowErrors.length} dòng cần sửa`)),
        h('div', { class: 'scroll' }, h('table', { class: 'table error-table' },
          headRow('Dòng', 'id', 'name', 'Lỗi'),
          h('tbody', null, rowErrors.map((r) => h('tr', null,
            h('td', null, r.line), h('td', null, r.id), h('th', { scope: 'row' }, r.name), h('td', null, r.message))))))),
      h('div', { class: 'buttons' },
        chooseAgain('button'),
        h('button', { type: 'button', class: 'button', disabled: true }, 'Xác nhận'),
        !first && h('a', { class: 'button-line', href: '#' }, 'Giữ danh sách cũ'),
        h('span', { class: 'soft' }, 'Sửa hết lỗi mới xác nhận được.'))),
    rows.length > 0 && rowsSection(`${rows.length} dòng hợp lệ`, rows, 5),
  ];
}

function firstView({ total, rows }, confirm, chooseAgain) {
  return [
    pageHeading('Kiểm tra danh sách', `File có ${total} dòng, không có lỗi. Kiểm tra lại rồi bấm "Xác nhận" để lưu.`),
    h('div', { class: 'buttons' }, confirm('Xác nhận'), chooseAgain('button-line')),
    rowsSection(`${rows.length} người chơi`, rows, rows.length),
  ];
}

function rowsSection(title, rows, limit) {
  const line = (r) => h('tr', null,
    h('td', null, r.line), h('td', null, r.id), h('th', { scope: 'row' }, r.name), h('td', null, 'Đã có'),
    h('td', { class: 'free' }, r.wishlist), h('td', { class: 'free' }, r.message), h('td', null, r.receiverIds));
  const body = h('tbody', null, rows.slice(0, limit).map(line));
  const rest = rows.slice(limit);
  const more = rest.length > 0 && h('button', { type: 'button', class: 'link', onclick: () => {
    body.append(...rest.map(line));
    more.remove();
  } }, `Xem ${rest.length} dòng còn lại`);
  return h('section', null,
    h('h2', null, title),
    h('div', { class: 'scroll' }, h('table', { class: 'table wide-table' },
      headRow('Dòng', 'id', 'name', 'password', 'wishlist', 'đôi lời', 'receiver_ids'), body)),
    more);
}

function changeView({ total, changes, paired, viewed, deletesResults, deletesGame }, confirm, chooseAgain, keepOld) {
  const same = `File có ${total} dòng, không có lỗi.`;
  if (!changes.length) {
    return [
      pageHeading('Kiểm tra thay đổi', `${same} File giống hệt danh sách đang dùng, không cần import.`),
      h('div', { class: 'buttons' }, h('a', { class: 'button', href: '#' }, 'Về trang chính'), chooseAgain('button-line')),
    ];
  }
  const seen = viewed ? `${viewed} người đã xem kết quả sẽ thấy "Chưa có kết quả" cho tới khi bạn ghép lại.` : 'Chưa ai xem kết quả.';
  return [
    pageHeading('Kiểm tra thay đổi', `${same} So với danh sách đang dùng, có ${changes.length} thay đổi.`),
    h('div', { class: 'scroll' }, h('table', { class: 'table wide-table' },
      headRow('Người chơi', 'Thay đổi', 'Đang dùng', 'File mới', ...(paired ? ['Phải ghép lại'] : [])),
      h('tbody', null, changes.map((c) => h('tr', null,
        h('th', { scope: 'row' }, c.name), h('td', null, c.field), h('td', { class: 'free' }, c.from), h('td', { class: 'free' }, c.to),
        paired && h('td', null, c.repair ? h('span', { class: 'tag' }, 'Có') : h('span', { class: 'soft' }, 'Không'))))))),
    deletesResults
      ? h('section', { class: 'warn-box' },
        h('div', null,
          h('div', { class: 'title' }, mark(), h('h2', null, 'Dùng file này thì phải ghép cặp lại')),
          h('p', null, `Kết quả hiện tại sẽ bị xóa và không lấy lại được. ${seen}`),
          deletesGame && h('p', null, 'Trò chơi và thứ tự đổi quà cũng bị xóa.')),
        h('div', { class: 'buttons' }, confirm('Dùng file mới, xóa kết quả cũ'), keepOld('button-line clear')))
      : h('div', { class: 'buttons' }, confirm('Dùng file mới'), keepOld()),
  ];
}

// ---------- chuyển màn hình ----------

async function downloadTemplate() {
  const res = await fetch(`${API}/api/template`).catch(() => null);
  if (!res?.ok) return alert('Không tải được file mẫu, bạn thử lại nhé.');
  const url = URL.createObjectURL(await res.blob());
  h('a', { href: url, download: 'mau-danh-sach.xlsx' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function goHome() {
  if (location.hash) history.pushState(null, '', location.pathname);
  await load();
}

async function load() {
  try {
    take(await api('GET', '/api/state'));
    if (mustSeeGame()) return openGame();
    await render();
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    showFailure(e.message);
  }
}

function pickScreen() {
  if (location.hash === '#kiem-tra' && draft && state.admin) return previewScreen();
  if (location.hash === '#danh-sach' && state.admin && state.paired) return pairsScreen();
  if (location.hash === GAME_HASH && state.game) return playScreen();
  if (location.hash) history.replaceState(null, '', location.pathname);
  if (state.view === 'login') return loginScreen();
  shown = homeKey();
  return state.admin ? adminScreen() : playerScreen();
}

/** @param quiet dữ liệu tự cập nhật, không phải do người dùng bấm: giữ nguyên chỗ đang cuộn */
async function render(make = pickScreen, { quiet = false } = {}) {
  stopScreen?.();
  stopScreen = null;
  let screen;
  try {
    screen = await make();
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    if (e.status === 401 || e.status === 409) return goHome();
    return showFailure(e.message);
  }
  const first = !app.firstChild;
  openedDialog()?.close();
  current = screen;
  app.replaceChildren(screen.el);
  document.title = `${screen.title} - ${BRAND}`;
  if (!first && !quiet) {
    scrollTo(0, 0);
    app.querySelector('h1')?.focus({ preventScroll: true });
  }
  connect();
  screen.start?.();
}

function showFailure(text) {
  current = null;
  app.replaceChildren(h('div', { class: 'page closed' }, h('main', null,
    h('div', { class: 'message' }, heading('Chưa mở được web'), h('p', null, text),
      h('div', { class: 'buttons' }, h('button', { type: 'button', class: 'button-line', onclick: load }, 'Thử lại'))),
    closedEnvelope())));
}

// ---------- trò chơi ----------

const seconds = () => {
  const { game } = state;
  return Math.ceil((game?.paused ? game.remaining : Math.max(0, clockEnd - performance.now())) / 1000);
};

const actions = gameActions({
  ui, openDialog, seconds,
  getState: () => state,
  redraw: () => drawGame(),
  async send(path, json = {}) {
    if (ui.sending) return;
    Object.assign(ui, { sending: true, error: '' });
    drawGame();
    await guard((text) => { ui.error = text; refresh(); }, async () => receive(await api('POST', path, { json })));
    ui.sending = false;
    drawGame();
  },
});

function playScreen() {
  opened = true; // từ trò chơi quay về xem kết quả thì hiện ngay, không bắt chờ giữa ván
  storeSeenGame(state.game.id);
  syncUi(ui, state);
  return { ...gameScreen(state, ui, actions, topBar('game')), update: drawGame };
}

/** Vẽ lại màn hình trò chơi tại chỗ. Sang bước mới thì cuộn lên đầu để thấy thông báo. */
function drawGame() {
  if (current?.update !== drawGame || !state.game) return;
  const moved = syncUi(ui, state);
  const next = gameScreen(state, ui, actions, topBar('game'));
  morph(app.firstChild, next.el);
  document.title = `${next.title} - ${BRAND}`;
  if (moved) {
    storeSeenGame(state.game.id);
    openedDialog()?.close();
    scrollTo({ top: 0, behavior: 'smooth' });
  }
}

setInterval(() => {
  if (current?.update !== drawGame || state.game?.phase !== 'play') return;
  const text = String(seconds());
  for (const el of document.querySelectorAll('[data-clock]')) if (el.textContent !== text) el.textContent = text;
}, 200);

function storeSeenGame(id) {
  try { if (id) sessionStorage.setItem(SEEN_GAME, id); else sessionStorage.removeItem(SEEN_GAME); } catch { seenGame = id; }
}
let seenGame = null; // dùng khi trình duyệt không cho lưu
function readSeenGame() {
  try { return sessionStorage.getItem(SEEN_GAME) ?? seenGame; } catch { return seenGame; }
}

/** Admin vừa bắt đầu ván mà người này chưa thấy: chuyển sang màn hình trò chơi. */
function mustSeeGame() {
  const { game } = state;
  return Boolean(game) && game.phase !== 'done' && game.id !== readSeenGame() && !busy && !openedDialog() && location.hash !== '#kiem-tra';
}

function openGame() {
  if (location.hash !== GAME_HASH) history.pushState(null, '', GAME_HASH);
  return render();
}

// ---------- dữ liệu mới từ máy chủ ----------

/** Nhận dữ liệu mới, bỏ qua dữ liệu cũ tới trễ. */
function take(fresh) {
  if (fresh.rev < state?.rev) return false;
  const before = state?.game;
  state = fresh;
  sound?.follow(state.view === 'home');
  for (const name of gameSounds(before, state.game)) sound?.play(name);
  if (fresh.game?.phase === 'play') clockEnd = performance.now() + fresh.game.remaining;
  return true;
}

/** Những gì làm trang chính phải vẽ lại. Số người đã xem, số người đã xác nhận thì chỉ sửa chữ tại chỗ. */
function homeKey({ name, admin, total, paired, result, game } = state) {
  return JSON.stringify([name, admin, total, paired, result, game && [game.id, game.phase, game.mine.confirmed, game.mine.rank, game.turn?.me]]);
}

function receive(fresh) {
  const wasHome = state?.view === 'home';
  if (!take(fresh)) return;
  if (state.view !== 'home') {
    if (wasHome) notice = 'Bạn cần đăng nhập lại.';
    busy = false;
    return render();
  }
  if (mustSeeGame()) return openGame();
  if (location.hash === GAME_HASH) return state.game ? drawGame() : goHome();
  showFresh();
}

/** Cập nhật trang chính. Đang chạy hiệu ứng hoặc đang mở hộp thoại thì chờ xong mới vẽ lại. */
function showFresh() {
  if (busy || openedDialog() || location.hash || state?.view !== 'home' || !current) return;
  if (mustSeeGame()) return openGame();
  if (homeKey() !== shown) return render(pickScreen, { quiet: true });
  current.update?.();
}

async function refresh() {
  try {
    receive(await api('GET', '/api/state'));
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return false;
  }
  return true;
}

function setOffline(offline) {
  if (ui.offline === offline) return;
  ui.offline = offline;
  drawGame();
}

/** Hỏi máy chủ định kỳ để nhận thay đổi. `again` để hỏi ngay. */
function connect(again = false) {
  if (state?.view !== 'home' || again) { clearTimeout(live?.timer); live = null; }
  if (state?.view !== 'home' || live) return;
  const poll = {};
  live = poll;
  const run = async () => {
    if (!document.hidden) {
      try {
        const fresh = await api('GET', '/api/state');
        if (live !== poll) return;
        setOffline(false);
        // Không có gì đổi thì chỉ chỉnh lại đồng hồ, khỏi vẽ lại màn hình
        if (fresh.view === 'home' && fresh.rev === state?.rev) take(fresh); else receive(fresh);
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        if (live !== poll) return;
        setOffline(true);
      }
    }
    if (live === poll && state?.view === 'home') poll.timer = setTimeout(run, state.game?.phase === 'play' ? 1500 : 3000);
  };
  poll.timer = setTimeout(run, again ? 0 : 1500);
}

addEventListener('hashchange', load);

// Mở lại tab hoặc bật lại điện thoại: kết nối cũ có thể đã chết, nối lại để có dữ liệu mới nhất
document.addEventListener('visibilitychange', () => { if (!document.hidden) connect(true); });

// Font tải sau, để mạng nội bộ không có Internet vẫn mở web ngay bằng font có sẵn trong máy
document.head.append(h('link', { rel: 'stylesheet', href: FONTS }));

load();
