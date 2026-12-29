import { h } from './dom.js';
import { barFlap, closedEnvelope, openEnvelope, randomStage } from './envelope.js';

const BRAND = 'Exchange Gift';
const FONTS = 'https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=Phudu:wght@700;800&display=swap';
const MAX_FILE = 5 * 1024 * 1024;

const app = document.getElementById('app');
let state = null; // dữ liệu từ /api/state
let draft = null; // file đang xem trước: { bytes, code, review, message }
let notice = ''; // thông báo hiện một lần ở màn hình kế tiếp
let busy = false; // đang chạy hiệu ứng hoặc đang mở hộp thoại
let stopScreen = null;

// ---------- gọi máy chủ ----------

class ApiError extends Error {
  constructor(status, data) { super(data.message ?? 'Có lỗi xảy ra, bạn thử lại nhé.'); this.status = status; this.data = data; }
}

async function api(method, path, { json, body, headers } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { ...(method === 'POST' && { 'X-Exchange-Gift': '1' }), ...headers },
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

function field({ id, label, control, box = control, hint, after }) {
  const slot = warningSlot();
  const describe = [hint && `${id}-hint`, `${id}-error`].filter(Boolean).join(' ');
  control.id = id;
  control.setAttribute('aria-describedby', describe);
  slot.el.id = `${id}-error`;
  return {
    control,
    el: h('div', { class: 'field' },
      h('label', { for: id }, label),
      box,
      hint && h('p', { class: 'hint', id: `${id}-hint` }, hint),
      slot.el,
      after),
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

const topBar = () => h('header', { class: 'top' },
  h('span', null, state.admin ? `${state.name} (admin)` : state.name),
  h('button', { type: 'button', class: 'link', onclick: async () => {
    await api('POST', '/api/logout').catch(() => {});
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

function resultCard({ name, wishlist }) {
  const items = wishlist.split('\n').map((line) => line.replace(/^[-•*]\s+/, '').trim()).filter(Boolean);
  return h('div', { class: 'tall result' },
    heading(h('span', { class: 'lead' }, 'Bạn sẽ tặng quà cho'), ' ', h('span', { class: nameSize(name) }, name)),
    h('section', { class: 'wish' },
      h('h2', null, `Wishlist của ${name}`),
      items.length
        ? h('ul', null, items.map((item) => h('li', null, withLinks(item))))
        : h('p', null, `${name} chưa ghi wishlist, bạn tự chọn quà nhé.`)));
}

// ---------- đăng nhập ----------

function loginScreen() {
  const select = h('select', { class: 'input', autocomplete: 'username' },
    h('option', { value: '' }, 'Chọn tên'),
    state.players.map((p) => h('option', { value: p.id }, p.label)));
  const name = field({ id: 'name', label: 'Tên của bạn', control: select });
  const password = field({
    id: 'password', label: 'Password',
    control: h('input', { class: 'input', type: 'password', autocomplete: 'current-password' }),
  });
  const submit = h('button', { class: 'button wide' }, 'Đăng nhập');

  const form = h('form', { class: 'stack form', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    name.error('');
    password.error('');
    if (!select.value) return name.error('Bạn chọn tên của mình trước nhé');
    if (!password.control.value) return password.error('Bạn nhập password nhé');
    whileBusy(submit, () => guard((text) => {
      password.error(text);
      password.control.select();
    }, async () => {
      await api('POST', '/api/login', { json: { id: select.value, password: password.control.value } });
      await goHome();
    }));
  } },
    h('div', { class: 'intro' },
      heading(BRAND),
      h('p', { class: 'soft' }, 'Đăng nhập để biết bạn sẽ tặng quà cho ai.')),
    takeNotice(),
    name.el, password.el, submit,
    h('p', { class: 'foot' }, 'Quên password thì hỏi admin.'));

  return { title: 'Đăng nhập', el: h('div', { class: 'page no-top' }, h('main', null, openEnvelope(form, 'narrow'))) };
}

function takeNotice() {
  const text = notice;
  notice = '';
  return text && h('p', { class: 'info', role: 'status' }, text);
}

// ---------- player ----------

const askCard = (onRandom, title) => h('div', { class: 'tall' }, h('div', { class: 'stack ask' },
  heading(title),
  h('p', null, 'Bạn chỉ random một lần. Kết quả được giữ lại cho những lần đăng nhập sau.'),
  h('button', { type: 'button', class: 'random-button', onclick: (e) => onRandom(e.currentTarget) }, 'Random')));

/** Bao có nút Random. onDone chạy sau khi hiện kết quả. */
function randomCard(title, onDone = () => {}) {
  const slot = warningSlot();
  const card = askCard((button) => whileBusy(button, () => guard(slot.show, async () => {
    slot.show('');
    let result;
    try {
      result = await api('POST', '/api/random');
    } catch (e) {
      if (e.status === 409) return goHome(); // admin vừa xóa kết quả ghép cặp
      throw e;
    }
    busy = true;
    state = { ...state, result, ...(state.admin && { viewed: state.viewed + 1 }) };
    scrollTo({ top: 0, behavior: 'smooth' });
    const content = resultCard(result);
    await stage.play(content);
    busy = false;
    content.querySelector('h1').focus({ preventScroll: true });
    onDone();
  })), title);
  card.firstChild.append(slot.el);
  const stage = randomStage(card);
  stopScreen = () => { stage.stop(); busy = false; };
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
  return {
    title: state.result ? 'Kết quả' : 'Random',
    el: h('div', { class: 'page' }, topBar(), h('main', null,
      state.result ? openEnvelope(resultCard(state.result)) : randomCard('bạn sẽ tặng quà cho ai?'))),
  };
}

// ---------- admin ----------

function adminScreen() {
  const slot = warningSlot();
  const status = h('p', { role: 'status' });
  const showStatus = () => {
    status.textContent = !state.paired ? 'Đã có danh sách người chơi, chưa ghép cặp.'
      : state.viewed ? `${state.viewed} trên ${state.total} người đã xem kết quả.`
        : 'Đã ghép xong. Chưa ai xem kết quả.';
  };
  showStatus();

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
  const card = !state.paired
    ? openEnvelope(h('div', { class: 'tall' }, h('div', { class: 'stack ask big' },
      heading('Chưa có kết quả'),
      h('p', null, 'Bấm "Ghép cặp" để mọi người, kể cả bạn, có người nhận quà.'))))
    : state.result ? openEnvelope(resultCard(state.result)) : randomCard('Bạn sẽ tặng quà cho ai?', showStatus);

  return {
    title: 'Trang chính',
    el: h('div', { class: 'page admin' }, topBar(), h('main', null,
      h('div', { class: 'main-card' }, card),
      h('section', { class: 'panel', 'aria-labelledby': 'admin-title' },
        h('div', { class: 'about' }, h('h2', { id: 'admin-title' }, 'Dành cho admin'), status),
        takeNotice(),
        h('div', { class: 'actions' },
          !state.paired && h('button', { type: 'button', class: 'button wide', onclick: (e) => pair(false)(e.currentTarget) }, 'Ghép cặp'),
          state.paired && h('a', { class: 'button', href: '#danh-sach' }, 'Xem danh sách tặng - nhận'),
          state.paired && h('button', { type: 'button', class: 'button-line', onclick: () => againDialog(pair(true)) }, 'Ghép lại'),
          h('button', { type: 'button', class: 'button-line', onclick: picker.open }, 'Import Excel'),
          picker.input),
        slot.el))),
  };
}

function openDialog(props, ...children) {
  const dialog = h('dialog', { ...props, onclose: () => { dialog.remove(); busy = false; } }, children);
  document.body.append(dialog);
  busy = true;
  dialog.showModal();
  return dialog;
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

async function pairsScreen(showAll = false) {
  const data = await api('GET', `/api/pairs${showAll ? '?all=1' : ''}`);
  return {
    title: 'Danh sách tặng - nhận',
    el: h('div', { class: 'paper slim' },
      h('div', { class: 'bar' }, h('div', { class: 'bar-in' },
        h('a', { href: '#' }, 'Về trang chính'),
        h('span', { class: 'who' }, `${state.name} (admin)`)), barFlap()),
      h('main', null,
        h('div', { class: 'heading' },
          heading('Danh sách ', h('span', { class: 'keep' }, 'tặng - nhận')),
          h('p', null, `${data.viewed} trên ${data.total} người đã xem kết quả.`)),
        h('div', { class: 'note' },
          h('p', null, data.showAll ? 'Đang hiện cả dòng cho biết ai tặng quà cho bạn.' : 'Đang ẩn 1 dòng vì dòng đó cho biết ai tặng quà cho bạn.'),
          h('button', { type: 'button', class: 'button-line', id: 'toggle', onclick: async () => {
            await render(() => pairsScreen(!showAll));
            document.getElementById('toggle')?.focus();
          } }, data.showAll ? 'Ẩn lại' : 'Hiện')),
        h('div', { class: 'scroll' }, h('table', { class: 'table pairs' },
          headRow('Người tặng', 'Người nhận', 'Trạng thái'),
          h('tbody', null, data.rows.map((r) => h('tr', { class: r.toMe && 'to-me' },
            h('th', { scope: 'row' }, r.giver, r.limit && h('div', { class: 'limit' }, `Chỉ random trong: ${r.limit}`)),
            h('td', null, r.receiver),
            h('td', null, h('span', { class: r.viewed ? 'seen yes' : 'seen' }, r.viewed ? 'Đã xem' : 'Chưa xem'))))))))),
  };
}

const headRow = (...names) => h('thead', null, h('tr', null, names.map((n) => h('th', { scope: 'col' }, n))));

// ---------- thiết lập và import ----------

/** Nút mở hộp chọn file, chọn xong thì kiểm tra file và mở trang xem trước. */
function filePicker(showError, code = () => '') {
  const input = h('input', { type: 'file', accept: '.xlsx', hidden: true, onchange: async () => {
    const [file] = input.files;
    if (!file) return;
    await guard(showError, () => checkFile(file, code()));
    input.value = '';
  } });
  return { input, open: () => input.click() };
}

const codeHeader = (code) => ({ 'X-Setup-Code': encodeURIComponent(code) });

async function checkFile(file, code) {
  if (!/\.xlsx$/i.test(file.name)) throw new ApiError(0, { message: 'Bạn chọn file Excel có đuôi .xlsx nhé.' });
  if (file.size > MAX_FILE) throw new ApiError(0, { message: 'File quá lớn, tối đa 5 MB.' });
  let bytes;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    throw new ApiError(0, { message: 'Không đọc được file. Đóng file trong Excel rồi chọn lại nhé.' });
  }
  const review = await api('POST', '/api/import/preview', { body: bytes, headers: codeHeader(code) });
  draft = { bytes, code, review };
  if (location.hash === '#kiem-tra') await render(); else location.hash = 'kiem-tra';
}

function setupScreen() {
  const code = field({
    id: 'code', label: 'Mã thiết lập', hint: 'Mã do người cài web đặt trên máy chủ.',
    control: h('input', { class: 'input', type: 'password', autocomplete: 'off' }),
  });
  const chosen = h('span', null, 'Chưa chọn file nào');
  const input = h('input', { type: 'file', accept: '.xlsx', onchange: () => {
    chosen.textContent = input.files[0]?.name ?? 'Chưa chọn file nào';
    file.error('');
  } });
  const file = field({
    id: 'file', label: 'File Excel', control: input,
    box: h('div', { class: 'file' }, h('strong', null, 'Chọn file'), chosen, input),
    after: h('a', { class: 'link', href: '/api/template', download: 'mau-danh-sach.xlsx' }, 'Tải file mẫu'),
  });
  const submit = h('button', { class: 'button wide' }, 'Xem trước danh sách');

  const form = h('form', { class: 'stack form', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    code.error('');
    file.error('');
    if (!code.control.value.trim()) return code.error('Bạn nhập mã thiết lập nhé');
    if (!input.files[0]) return file.error('Bạn chọn file Excel nhé');
    whileBusy(submit, () => guard((text, err) => {
      if (err.data.field === 'code') { code.error(text); code.control.select(); } else file.error(text);
    }, () => checkFile(input.files[0], code.control.value)));
  } },
    h('div', { class: 'intro' },
      heading('Thiết lập'),
      h('p', { class: 'soft' }, 'Web chưa có danh sách ', h('span', { class: 'keep' }, 'người chơi.'), ' Import file Excel để bắt đầu.')),
    code.el, file.el, submit);

  return { title: 'Thiết lập', el: h('div', { class: 'page no-top' }, h('main', null, openEnvelope(form))) };
}

function previewScreen() {
  const { review } = draft;
  const slot = warningSlot();
  if (draft.message) { slot.show(draft.message); draft.message = ''; }
  const picker = filePicker(slot.show, () => draft.code);

  const confirm = (label, name = 'button') => h('button', { type: 'button', class: name, onclick: (e) => whileBusy(e.currentTarget, () => guard((text, err) => {
    if (!err.data.review) return slot.show(text);
    draft = { ...draft, review: err.data.review, message: text };
    return render();
  }, async () => {
    const { total } = await api('POST', `/api/import/confirm${review.deletesResults ? '?delete=1' : ''}`, { body: draft.bytes, headers: codeHeader(draft.code) });
    draft = null;
    notice = review.first ? `Đã lưu danh sách ${total} người. Admin đăng nhập để ghép cặp.` : 'Đã dùng danh sách mới.';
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
        state.view === 'home' && h('span', { class: 'who' }, state.name)), barFlap()),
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
    h('td', null, r.role), h('td', { class: 'free' }, r.wishlist), h('td', null, r.receiverIds));
  const body = h('tbody', null, rows.slice(0, limit).map(line));
  const rest = rows.slice(limit);
  const more = rest.length > 0 && h('button', { type: 'button', class: 'link', onclick: () => {
    body.append(...rest.map(line));
    more.remove();
  } }, `Xem ${rest.length} dòng còn lại`);
  return h('section', null,
    h('h2', null, title),
    h('div', { class: 'scroll' }, h('table', { class: 'table wide-table' },
      headRow('Dòng', 'id', 'name', 'password', 'role', 'wishlist', 'receiver_ids'), body)),
    more);
}

function changeView({ total, changes, paired, viewed, deletesResults }, confirm, chooseAgain, keepOld) {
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
          h('p', null, `Kết quả hiện tại sẽ bị xóa và không lấy lại được. ${seen}`)),
        h('div', { class: 'buttons' }, confirm('Dùng file mới, xóa kết quả cũ'), keepOld('button-line clear')))
      : h('div', { class: 'buttons' }, confirm('Dùng file mới'), keepOld()),
  ];
}

// ---------- chuyển màn hình ----------

async function goHome() {
  if (location.hash) history.pushState(null, '', location.pathname);
  await load();
}

async function load() {
  try {
    state = await api('GET', '/api/state');
    await render();
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    showFailure(e.message);
  }
}

function pickScreen() {
  if (location.hash === '#kiem-tra' && draft && (state.view === 'setup' || state.admin)) return previewScreen();
  if (location.hash === '#danh-sach' && state.admin && state.paired) return pairsScreen();
  if (location.hash) history.replaceState(null, '', location.pathname);
  if (state.view === 'setup') return setupScreen();
  if (state.view === 'login') return loginScreen();
  return state.admin ? adminScreen() : playerScreen();
}

async function render(make = pickScreen) {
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
  document.querySelector('dialog')?.close();
  app.replaceChildren(screen.el);
  document.title = `${screen.title} - ${BRAND}`;
  if (!first) {
    scrollTo(0, 0);
    app.querySelector('h1')?.focus({ preventScroll: true });
  }
}

function showFailure(text) {
  app.replaceChildren(h('div', { class: 'page closed' }, h('main', null,
    h('div', { class: 'message' }, heading('Chưa mở được web'), h('p', null, text),
      h('div', { class: 'buttons' }, h('button', { type: 'button', class: 'button-line', onclick: load }, 'Thử lại'))),
    closedEnvelope())));
}

addEventListener('hashchange', load);

// Quay lại tab thì cập nhật: admin vừa ghép cặp, hoặc có thêm người xem kết quả
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || busy || location.hash || state?.view !== 'home') return;
  const fresh = await api('GET', '/api/state').catch(() => null);
  if (!fresh || busy || location.hash || JSON.stringify(fresh) === JSON.stringify(state)) return;
  state = fresh;
  render();
});

// Font tải sau, để mạng nội bộ không có Internet vẫn mở web ngay bằng font có sẵn trong máy
document.head.append(h('link', { rel: 'stylesheet', href: FONTS }));

load();
