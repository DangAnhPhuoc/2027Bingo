import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { diffRoster, readRoster, templateWorkbook } from '../supabase/functions/api/roster.js';
import { readFirstSheet, writeWorkbook, XlsxError } from '../supabase/functions/api/xlsx.js';
import { HEADER, sampleRows, workbook } from './helpers.js';

const errorsOf = (rows) => Object.fromEntries(readRoster(workbook(rows)).rowErrors.map((e) => [e.line, e.message]));

test('đọc đúng 20 người, giữ dấu tiếng Việt, xuống dòng và ký tự đặc biệt', () => {
  const rows = sampleRows({ limits: { P02: 'P03, P04' }, edit: (r) => (r[0] === 'P05' ? [...r.slice(0, 3), '<b>Sách</b> & "bút"', ''] : r) });
  const { players, total, rowErrors, fileErrors } = readRoster(workbook(rows));
  assert.equal(total, 20);
  assert.deepEqual([rowErrors, fileErrors], [[], []]);
  assert.deepEqual(players[1], { line: 3, id: 'P02', name: 'Bình', password: 'thu-p02', wishlist: 'Quà của Bình\nhttps://example.com/P02', receiverIds: ['P03', 'P04'], message: '' });
  assert.equal(players[4].wishlist, '<b>Sách</b> & "bút"');
});

test('từng loại lỗi được báo đúng dòng', () => {
  const e = errorsOf([
    ['P01', 'An', 'a', '', ''],
    ['p01', 'Bình', 'b', '', ''],
    ['', 'Chi', 'c', '', ''],
    ['P04', '', '', '', ''],
    ['P05', 'Hà', 'd', '', 'P01, P99'],
    ['P06', 'Lan', 'e', '', 'P01; P06'],
  ]);
  assert.deepEqual(e, {
    3: 'Trùng id p01 với dòng 2',
    4: 'Thiếu id',
    5: 'Thiếu name. Thiếu password',
    6: 'receiver_ids có P99, nhưng không ai có id này',
    7: 'receiver_ids có id của chính người này',
  });
});

test('lỗi của cả file', () => {
  const fileErrors = (buf) => readRoster(buf).fileErrors.join(' ');
  assert.match(fileErrors(workbook(sampleRows().slice(0, 1))), /ít nhất 2 người/);
  assert.match(fileErrors(workbook([])), /chưa có người chơi nào/);
  assert.match(fileErrors(workbook([['P01', 'An', '']], ['id', 'name', 'wishlist'])), /thiếu cột password/);
  assert.match(fileErrors(Buffer.from('không phải excel')), /không phải file Excel/);
  assert.match(fileErrors(Buffer.from('d0cf11e0a1b11ae1', 'hex')), /đặt mật khẩu hoặc là định dạng \.xls cũ/);
});

test('cột đổi thứ tự, viết hoa, thiếu cột không bắt buộc, còn cột role cũ vẫn đọc được', () => {
  const { players, rowErrors } = readRoster(workbook([['admin', 'a', 'An', 'P01'], ['', 'b', 'Bình', 'P02']], ['Role', ' PASSWORD ', 'Name', 'ID']));
  assert.deepEqual(rowErrors, []);
  assert.deepEqual(players.map(({ line, ...p }) => p), [{ id: 'P01', name: 'An', password: 'a', wishlist: '', receiverIds: [], message: '' }, { id: 'P02', name: 'Bình', password: 'b', wishlist: '', receiverIds: [], message: '' }]);
});

test('ô ở cột quá xa bị bỏ qua, không làm hết bộ nhớ', () => {
  const buf = writeWorkbook([{ name: 'a', rows: [HEADER], widths: [], extra: '<row r="2"><c r="A2"><v>1</v></c><c r="ZZZZZZZ2"><v>1</v></c></row>' }]);
  assert.deepEqual(readFirstSheet(buf)[1], { line: 2, cells: [{ text: '1', kind: 'number' }] });
});

test('file hỏng giữa chừng báo lỗi, không làm sập', () => {
  const good = workbook(sampleRows());
  for (let i = 0; i < 300; i++) {
    const bad = Buffer.from(good);
    for (let n = 0; n < 4; n++) bad[Math.floor(Math.random() * bad.length)] = Math.floor(Math.random() * 256);
    try { readFirstSheet(bad); } catch (e) { assert.ok(e instanceof XlsxError, String(e)); }
  }
});

test('file nén phình quá lớn bị từ chối', () => {
  const name = 'xl/workbook.xml';
  const data = deflateRawSync(Buffer.alloc(40 * 1024 * 1024));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  const buf = Buffer.concat([local, Buffer.from(name), data, central, Buffer.from(name), end]);
  assert.throws(() => readFirstSheet(buf), XlsxError);
});

test('so sánh với danh sách đang dùng', async () => {
  const read = (rows) => readRoster(workbook(rows)).players;
  const current = read(sampleRows({ limits: { P02: 'P03, P04' } }));
  const next = read([
    ...sampleRows({ limits: { P02: 'p04, P03, P21' }, edit: (r) => (r[0] === 'P07' ? r.with(3, 'Khăn len') : r[0] === 'P10' ? r.with(2, 'moi') : r) }).filter((r) => r[0] !== 'P20'),
    ['P21', 'Trang', 'x', '', ''],
  ]);
  const changes = await diffRoster(current, next, async (o, password) => o.password === password);
  assert.deepEqual(changes.map((c) => [c.name, c.field, c.repair]), [
    ['Bình', 'receiver_ids', true], ['Lan', 'wishlist', false], ['Minh', 'password', false], ['Trang', 'Thêm player', true], ['Yến', 'Xóa player', true],
  ]);
  assert.ok(!JSON.stringify(changes).includes('moi'), 'không lộ password');
  assert.deepEqual(await diffRoster(current, read(sampleRows({ limits: { P02: 'P04,P03' } })), async () => true), []);
});

test('file mẫu có đủ cột và chưa có người chơi', () => {
  const buf = templateWorkbook();
  assert.deepEqual(readFirstSheet(buf)[0].cells.map((c) => c.text), HEADER);
  assert.match(readRoster(buf).fileErrors[0], /chưa có người chơi nào/);
});

test('cột message: đọc được, đổi message thì không phải ghép lại', async () => {
  const read = (rows) => readRoster(workbook(rows)).players;
  const current = read(sampleRows());
  const next = read(sampleRows({ edit: (r) => (r[0] === 'P02' ? [...r, ' Cảm ơn cậu\nđã tặng tớ! '] : r) }));
  assert.equal(next[1].message, 'Cảm ơn cậu\nđã tặng tớ!');
  const old = current.map(({ message, ...p }) => p);
  assert.deepEqual((await diffRoster(old, next, async () => true)).map((c) => [c.name, c.field, c.repair]), [['Bình', 'message', false]]);
});
