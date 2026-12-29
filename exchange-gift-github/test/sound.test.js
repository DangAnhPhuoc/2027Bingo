import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gameSounds } from '../public/game.js';
import { frequency, readLine, SOUNDS } from '../public/music.js';

test('đọc nốt nhạc', () => {
  assert.equal(frequency('A4'), 440);
  assert.equal(frequency('A5'), 880);
  assert.ok(Math.abs(frequency('F#5') - 739.99) < 0.01);
  assert.deepEqual(readLine('A4/1 -/0.5 A4+A5/2'), {
    notes: [{ at: 0, beats: 1, pitch: 440 }, { at: 1.5, beats: 2, pitch: 440 }, { at: 1.5, beats: 2, pitch: 880 }],
    beats: 3.5,
  });
});

test('các bản nhạc viết đúng nốt, nhạc nền lặp lại không lệch bè', () => {
  for (const [name, { parts }] of Object.entries(SOUNDS)) {
    for (const { line, voice } of parts) {
      const { notes, beats } = readLine(line);
      assert.ok(notes.length && beats > 0, `${name} ${voice}`);
      for (const n of notes) assert.ok(n.beats > 0 && n.pitch > 50 && n.pitch < 5000, `${name} ${voice} ${JSON.stringify(n)}`);
    }
  }
  assert.deepEqual(SOUNDS.music.parts.map(({ line }) => readLine(line).beats), SOUNDS.music.parts.map(() => 64));
});

test('phát tiếng khi có người thắng và khi đến lượt mình', () => {
  const play = (winners, me, id = 'v1') => ({ id, phase: 'play', turn: { me }, ranks: Array(winners).fill({}) });
  const done = { id: 'v1', phase: 'done', ranks: [{}, {}] };
  const order = { id: 'v1', phase: 'order' };

  assert.deepEqual(gameSounds(play(0, false), play(1, false)), ['win']);
  assert.deepEqual(gameSounds(play(0, false), play(1, true)), ['win', 'turn']);
  assert.deepEqual(gameSounds(play(1, false), done), ['win']);
  assert.deepEqual(gameSounds(order, play(0, true)), ['turn']);
  assert.deepEqual(gameSounds(play(1, true), play(1, true)), [], 'dữ liệu gửi lại không báo lần nữa');
  assert.deepEqual(gameSounds(null, play(2, true)), ['turn'], 'vào web giữa ván');
  assert.deepEqual(gameSounds(null, done), []);
  assert.deepEqual(gameSounds(done, { id: 'v2', phase: 'arrange' }), [], 'ván mới');
  assert.deepEqual(gameSounds(play(1, false), null), []);
});
