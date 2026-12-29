// Đọc và tạo file .xlsx, chỉ dùng thư viện có sẵn của Node.js.
// File .xlsx là một file zip chứa các file XML.
import { Buffer } from 'node:buffer';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

const MAX_UNZIPPED = 30 * 1024 * 1024;
// Bỏ qua cột quá xa: file hỏng có thể ghi ô ZZZZZZZ1 và làm hết bộ nhớ
const MAX_COLUMNS = 256;

export class XlsxError extends Error {}

// ---------- zip ----------

function readZip(buf) {
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0xd0cf11e0) {
    throw new XlsxError('File đang đặt mật khẩu hoặc là định dạng .xls cũ. Bỏ mật khẩu, lưu lại thành .xlsx rồi chọn lại.');
  }
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new XlsxError('Đây không phải file Excel .xlsx.');

  const entries = new Map();
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new XlsxError('File Excel bị hỏng.');
    const nameLength = buf.readUInt16LE(p + 28);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLength);
    entries.set(name.replaceAll('\\', '/'), {
      method: buf.readUInt16LE(p + 10),
      size: buf.readUInt32LE(p + 20),
      offset: buf.readUInt32LE(p + 42),
    });
    p += 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }

  return (name) => {
    const e = entries.get(name);
    if (!e) return null;
    const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
    const data = buf.subarray(start, start + e.size);
    if (e.method === 0) return data.toString('utf8');
    if (e.method === 8) return inflateRawSync(data, { maxOutputLength: MAX_UNZIPPED }).toString('utf8');
    throw new XlsxError('File Excel dùng kiểu nén không hỗ trợ.');
  };
}

function writeZip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBuf = Buffer.from(name);
    const raw = Buffer.from(text);
    const data = deflateRawSync(raw);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2);
    common.writeUInt16LE(8, 4);
    common.writeUInt16LE(0, 6);
    common.writeUInt16LE(0x21, 8); // 01/01/1980
    common.writeUInt32LE(crc32(raw), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(raw.length, 18);
    common.writeUInt16LE(nameBuf.length, 22);
    const l = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), common, nameBuf, data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, nameBuf]));
    local.push(l);
    offset += l.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dir, end]);
}

// ---------- XML ----------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(s) {
  return s
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
      hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(+dec) : ENTITIES[name] ?? all)
    .replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

const encode = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const attr = (attrs, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? decode(m[1] ?? m[2]) : undefined;
};

// Các phần tử <name ...>...</name> hoặc <name .../>, có thể có tiền tố như <x:name>
function* elements(xml, name) {
  const re = new RegExp(`<((?:\\w+:)?)${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</\\1${name}\\s*>)`, 'g');
  for (const m of xml.matchAll(re)) yield { attrs: m[2] ?? '', body: m[3] ?? '' };
}

const richText = (xml) => {
  const plain = xml.replace(/<((?:\w+:)?)rPh\b[\s\S]*?<\/\1rPh>/g, '');
  let out = '';
  for (const t of elements(plain, 't')) out += decode(t.body);
  return out;
};

// ---------- đọc ----------

function dateStyles(xml) {
  if (!xml) return new Set();
  const custom = new Map();
  for (const f of elements(xml, 'numFmt')) {
    const code = (attr(f.attrs, 'formatCode') ?? '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
    custom.set(+attr(f.attrs, 'numFmtId'), /[dmyhs]/i.test(code));
  }
  const isDate = (id) => custom.get(id) ?? ((id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58));
  const [xfs] = elements(xml, 'cellXfs');
  const out = new Set();
  let i = 0;
  for (const xf of elements(xfs?.body ?? '', 'xf')) {
    if (isDate(+(attr(xf.attrs, 'numFmtId') ?? 0))) out.add(i);
    i++;
  }
  return out;
}

const columnIndex = (ref) => {
  let n = 0;
  for (const c of /^[A-Z]+/i.exec(ref)[0].toUpperCase()) n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
};

/**
 * Đọc sheet đầu tiên đang hiện.
 * Trả về [{ line, cells: [{ text, kind }] }], kind là text | number | date | other.
 * `kind` cho biết Excel có tự đổi kiểu dữ liệu hay không, ví dụ password 1/2 thành ngày.
 */
export function readFirstSheet(buf) {
  try {
    return readSheet(buf);
  } catch (e) {
    if (e instanceof XlsxError) throw e;
    throw new XlsxError('Không đọc được file Excel này. Mở file bằng Excel, lưu lại thành .xlsx rồi chọn lại.', { cause: e });
  }
}

function readSheet(buf) {
  const read = readZip(buf);
  const workbook = read('xl/workbook.xml');
  if (!workbook) throw new XlsxError('Đây không phải file Excel .xlsx.');

  const sheets = [...elements(workbook, 'sheet')];
  const sheet = sheets.find((s) => !/hidden/i.test(attr(s.attrs, 'state') ?? '')) ?? sheets[0];
  if (!sheet) throw new XlsxError('File Excel không có sheet nào.');
  const relId = /\s\w+:id\s*=\s*["']([^"']+)["']/.exec(sheet.attrs)?.[1];
  const rel = [...elements(read('xl/_rels/workbook.xml.rels') ?? '', 'Relationship')].find((r) => attr(r.attrs, 'Id') === relId);
  const target = attr(rel?.attrs ?? '', 'Target');
  const xml = target && read(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  if (!xml) throw new XlsxError('Không đọc được sheet đầu tiên trong file Excel.');

  const shared = [...elements(read('xl/sharedStrings.xml') ?? '', 'si')].map((si) => richText(si.body));
  const dates = dateStyles(read('xl/styles.xml'));

  const rows = [];
  let line = 0;
  for (const row of elements(xml, 'row')) {
    line = +(attr(row.attrs, 'r') ?? line + 1);
    const cells = [];
    let col = -1;
    for (const c of elements(row.body, 'c')) {
      const ref = attr(c.attrs, 'r');
      col = ref ? columnIndex(ref) : col + 1;
      if (col < MAX_COLUMNS) cells[col] = cellValue(c, shared, dates);
    }
    rows.push({ line, cells: Array.from(cells, (c) => c ?? { text: '', kind: 'text' }) });
  }
  return rows;
}

function cellValue({ attrs, body }, shared, dates) {
  const type = attr(attrs, 't') ?? 'n';
  if (type === 'inlineStr') return { text: richText(body), kind: 'text' };
  const [v] = elements(body, 'v');
  const raw = v ? decode(v.body) : '';
  if (raw === '') return { text: '', kind: 'text' };
  if (type === 's') return { text: shared[+raw] ?? '', kind: 'text' };
  if (type === 'str') return { text: raw, kind: 'text' };
  if (type === 'b') return { text: raw === '1' ? 'TRUE' : 'FALSE', kind: 'other' };
  if (type !== 'n') return { text: raw, kind: 'other' };
  if (dates.has(+(attr(attrs, 's') ?? 0))) return { text: raw, kind: 'date' };
  const n = Number(raw);
  // Excel chỉ giữ 15 chữ số, số dài hơn đã bị làm tròn trong file
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return { text: String(n), kind: 'number' };
  return { text: raw, kind: 'other' };
}

// ---------- tạo ----------

const columnName = (i) => String.fromCharCode(65 + i);

function sheetXml(rows, widths, extra = '') {
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" style="1" customWidth="1"/>`).join('');
  const body = rows.map((r, y) => `<row r="${y + 1}">${r.map((text, x) =>
    `<c r="${columnName(x)}${y + 1}" s="${y ? 1 : 2}" t="inlineStr"><is><t xml:space="preserve">${encode(text)}</t></is></c>`).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>${body}</sheetData>${extra}</worksheet>`;
}

/** Tạo file .xlsx từ [{ name, rows, widths, extra }]. Mọi ô ở định dạng Text để giữ nguyên số 0 ở đầu. */
export function writeWorkbook(sheets) {
  const ns = 'http://schemas.openxmlformats.org';
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${encode(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${ns}/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${ns}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFB5122A"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf numFmtId="49" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="49" fontId="1" fillId="2" applyNumberFormat="1" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`,
  };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s.rows, s.widths, s.extra); });
  return writeZip(files);
}
