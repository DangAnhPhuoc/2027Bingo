// Danh sách người chơi: đọc từ Excel, tìm lỗi, so với danh sách đang dùng.
import { readFirstSheet, writeWorkbook, XlsxError } from './xlsx.js';

const COLUMNS = ['id', 'name', 'password', 'wishlist', 'đôi lời', 'receiver_ids'];
const REQUIRED_COLUMNS = ['id', 'name', 'password'];
const MAX_PLAYERS = 500;

/** id không phân biệt hoa thường: p03 và P03 là một người. */
export const idKey = (id) => id.trim().normalize('NFC').toUpperCase();

const clean = (s) => s.normalize('NFC').replace(/\r\n?/g, '\n').trim();

/** Tên cột không phân biệt hoa thường, dấu và khoảng trắng: "Đôi lời", "doi_loi", "Đôi lời từ", "message", "Lời nhắn" là một cột. */
const columnKey = (s) => s.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd')
  .replace(/[\s_]+/g, '_').replace(/^(doi_loi_tu|message|loi_nhan)$/, 'doi_loi');

export const splitIds = (text) => {
  const ids = new Map();
  for (const part of text.split(/[,;\n]/)) if (part.trim()) ids.set(idKey(part), part.trim());
  return [...ids.values()];
};

/**
 * @returns {{ total: number, players: object[], rowErrors: object[], fileErrors: string[] }}
 * players chứa password gốc, chỉ dùng trong máy chủ, không gửi ra trình duyệt.
 */
export function readRoster(buf) {
  const result = { total: 0, players: [], rowErrors: [], fileErrors: [] };
  let sheet;
  try {
    sheet = readFirstSheet(buf);
  } catch (e) {
    if (!(e instanceof XlsxError)) throw e;
    return { ...result, fileErrors: [e.message] };
  }

  const filled = sheet.filter((r) => r.cells.some((c) => c.text.trim()));
  const [header, ...body] = filled;
  if (!header) return { ...result, fileErrors: ['Sheet đầu tiên đang trống.'] };

  const heads = header.cells.map((c) => columnKey(c.text));
  const at = Object.fromEntries(COLUMNS.map((name) => [name, heads.indexOf(columnKey(name))]));
  const missing = REQUIRED_COLUMNS.filter((name) => at[name] < 0);
  if (missing.length) {
    return { ...result, fileErrors: [`Dòng ${header.line} thiếu cột ${missing.join(', ')}. Dòng tiêu đề cần có: ${COLUMNS.join(', ')}.`] };
  }
  if (!body.length) return { ...result, fileErrors: ['File chỉ có dòng tiêu đề, chưa có người chơi nào.'] };
  if (body.length > MAX_PLAYERS) return { ...result, fileErrors: [`File có ${body.length} người, web chỉ nhận tối đa ${MAX_PLAYERS} người.`] };

  const rows = body.map((r) => {
    const cell = (name) => r.cells[at[name]] ?? { text: '', kind: 'text' };
    const value = Object.fromEntries(COLUMNS.map((name) => [name, clean(cell(name).text)]));
    return { line: r.line, value, kind: (name) => cell(name).kind };
  });

  const firstLine = new Map();
  for (const { line, value } of rows) {
    const key = idKey(value.id);
    if (key && !firstLine.has(key)) firstLine.set(key, line);
  }

  for (const { line, value, kind } of rows) {
    const errors = [];
    const key = idKey(value.id);
    // Excel tự đổi 1/2 thành ngày, 3,4 thành số thập phân. Báo lỗi thay vì lưu nhầm.
    const changed = (name, what) => {
      if (kind(name) !== 'date' && kind(name) !== 'other') return false;
      errors.push(`Excel đã tự đổi ${name} thành ${kind(name) === 'date' ? 'ngày tháng' : 'số'}. Đặt cột này ở định dạng Text rồi nhập lại ${what}`);
      return true;
    };

    if (!key) errors.push('Thiếu id');
    else if (!changed('id', 'id') && firstLine.get(key) !== line) errors.push(`Trùng id ${value.id} với dòng ${firstLine.get(key)}`);
    if (!value.name) errors.push('Thiếu name');
    if (!value.password) errors.push('Thiếu password');
    else changed('password', 'password');



    const receiverIds = splitIds(value.receiver_ids);
    if (!receiverIds.length || !changed('receiver_ids', 'id')) {
      const unknown = receiverIds.filter((id) => !firstLine.has(idKey(id)));
      if (unknown.length) errors.push(`receiver_ids có ${unknown.join(', ')}, nhưng không ai có id này`);
      if (key && receiverIds.some((id) => idKey(id) === key)) errors.push('receiver_ids có id của chính người này');
    }

    const row = { line, id: value.id, name: value.name };
    if (errors.length) result.rowErrors.push({ ...row, message: errors.join('. ') });
    else result.players.push({ ...row, password: value.password, wishlist: value.wishlist, message: value['đôi lời'], receiverIds });
  }

  result.total = rows.length;
  if (rows.length < 2) result.fileErrors.push('Cần ít nhất 2 người chơi để ghép cặp.');
  return result;
}

/**
 * So danh sách đang dùng với file mới.
 * @param samePassword hàm async (người đang dùng, password mới) => boolean
 */
export async function diffRoster(current, next, samePassword) {
  const changes = [];
  const add = (name, field, from, to, repair = false) => changes.push({ name, field, from: from || 'Trống', to: to || 'Trống', repair });
  const old = new Map(current.map((p) => [idKey(p.id), p]));
  const seen = new Set();

  const same = await Promise.all(next.map((p) => {
    const o = old.get(idKey(p.id));
    return o ? samePassword(o, p.password) : false;
  }));

  next.forEach((p, i) => {
    const key = idKey(p.id);
    const o = old.get(key);
    seen.add(key);
    if (!o) return add(p.name, 'Thêm player', 'Chưa có', p.id, true);
    if (o.name !== p.name) add(p.name, 'name', o.name, p.name);
    if (!same[i]) add(p.name, 'password', 'Không hiển thị', 'Không hiển thị');
    if (o.wishlist !== p.wishlist) add(p.name, 'wishlist', o.wishlist, p.wishlist);
    // Danh sách lưu từ trước khi có cột này thì chưa có `message`
    if ((o.message ?? '') !== p.message) add(p.name, 'đôi lời', o.message, p.message);
    const ids = (list) => list.map(idKey).sort().join();
    if (ids(o.receiverIds) !== ids(p.receiverIds)) add(p.name, 'receiver_ids', o.receiverIds.join(', '), p.receiverIds.join(', '), true);
  });
  for (const [key, o] of old) if (!seen.has(key)) add(o.name, 'Xóa player', o.id, 'Không còn', true);
  return changes;
}

/** File Excel mẫu: sheet đầu để nhập, sheet sau là hướng dẫn. */
export function templateWorkbook() {
  return writeWorkbook([
    {
      name: 'Danh sách',
      rows: [COLUMNS],
      widths: [10, 24, 18, 44, 44, 20],
    },
    {
      name: 'Hướng dẫn',
      rows: [
        ['Cột', 'Cách điền', 'Ví dụ'],
        ['id', 'Bắt buộc, không trùng nhau.', 'P01'],
        ['name', 'Bắt buộc. Tên hiện trên web và trong ô chọn tên khi đăng nhập.', 'Bình'],
        ['password', 'Bắt buộc. Mỗi người một password riêng.', 'tet2027-binh'],
        ['wishlist', 'Có thể để trống. Mỗi món một dòng, bấm Alt + Enter để xuống dòng trong ô. Có thể dán link.', 'Tai nghe\nhttps://example.com/tai-nghe'],
        ['đôi lời', 'Có thể để trống. Lời nhắn của người này, hiện dưới wishlist cho người sẽ tặng quà cho họ.', 'Mình thích màu xanh, cảm ơn bạn nhé!'],
        ['receiver_ids', 'Chỉ điền cho player đặc biệt: các id mà người này được phép tặng, cách nhau bằng dấu phẩy. Player thường để trống.', 'P03, P04'],
        ['message', 'Có thể để trống. Đôi lời gửi người sẽ tặng quà cho mình, hiện dưới wishlist.', 'Cảm ơn cậu đã tặng tớ!'],
      ],
      widths: [16, 70, 34],
    },
  ]);
}
