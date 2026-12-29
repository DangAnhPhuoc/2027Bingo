// Dữ liệu giả cho test, không có người thật.
import { writeWorkbook } from '../lib/xlsx.js';

export const HEADER = ['id', 'name', 'password', 'role', 'wishlist', 'receiver_ids'];
export const NAMES = ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khánh', 'Lan', 'Long', 'Mai', 'Minh', 'Nam', 'Oanh', 'Phúc', 'Quân', 'Sơn', 'Thảo', 'Tú', 'Uyên', 'Vy', 'Yến'];

/** 20 người, P01 là admin. `limits`: { P02: 'P03, P04' }, `edit` sửa từng dòng. */
export function sampleRows({ limits = {}, edit = (r) => r } = {}) {
  return NAMES.map((name, i) => {
    const id = `P${String(i + 1).padStart(2, '0')}`;
    return edit([id, name, `thu-${id.toLowerCase()}`, i ? 'player' : 'admin', i % 3 ? `Quà của ${name}\nhttps://example.com/${id}` : '', limits[id] ?? '']);
  });
}

export const workbook = (rows, header = HEADER) => writeWorkbook([{ name: 'Danh sách', rows: [header, ...rows], widths: header.map(() => 20) }]);
export const player = (id, receiverIds = [], name = `Người ${id}`) => ({ id, name, receiverIds });
