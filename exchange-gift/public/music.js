// Nhạc nền và âm thanh, viết bằng nốt. sound.js đọc các bản này rồi tạo ra tiếng, nên web không cần file nhạc.
// Muốn đổi giai điệu thì sửa nốt ở đây.

const STEPS = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };

/** 'A4' → 440 Hz, 'F#5' → 739,99 Hz */
export function frequency(name) {
  const [, letter, sharp, octave] = name.match(/^([A-G])(#?)(\d)$/);
  return 440 * 2 ** ((STEPS[letter] + sharp.length) / 12 + (octave - 4));
}

/** Đọc một bè: 'A4/1 -/0.5 D5+A5/2' là nốt A4 dài 1 phách, nghỉ nửa phách, rồi D5 và A5 cùng lúc dài 2 phách. */
export function readLine(text) {
  const notes = [];
  let at = 0;
  for (const word of text.trim().split(/\s+/)) {
    const [names, length] = word.split('/');
    const beats = Number(length);
    if (names !== '-') for (const name of names.split('+')) notes.push({ at, beats, pitch: frequency(name) });
    at += beats;
  }
  return { notes, beats: at };
}

// Mỗi nhịp 4 phách của bè đệm, theo hợp âm
const CHORDS = {
  D: 'D3/1 A3/0.5 D4/0.5 F#4/1 D4/0.5 A3/0.5',
  Bm: 'B2/1 F#3/0.5 B3/0.5 D4/1 B3/0.5 F#3/0.5',
  A: 'A2/1 E3/0.5 A3/0.5 E4/1 A3/0.5 E3/0.5',
  G: 'G2/1 D3/0.5 G3/0.5 B3/1 G3/0.5 D3/0.5',
};

const pops = [0.1, 0.16, 0.1, 0.26, 0.1, 0.1, 0.2, 0.14, 0.1, 0.32, 0.12, 0.16, 0.3, 0.14, 0.4];

/**
 * tempo: số phách mỗi phút. peak: độ lớn nhất của tiếng, từ 0 đến 1. loop: phát lặp lại.
 * parts: các bè chạy cùng lúc, voice là tên nhạc cụ trong sound.js.
 */
export const SOUNDS = {
  /** Một nhịp xáo bao lì xì. */
  shuffle: {
    tempo: 120, peak: 0.2,
    parts: [{ voice: 'swish', volume: 1, line: 'D6/0.3' }, { voice: 'wood', volume: 0.7, line: '-/0.16 A5/0.2' }],
  },

  /** Mở nắp bao, thẻ kết quả trượt lên. */
  open: {
    tempo: 120, peak: 0.4,
    parts: [
      { voice: 'swish', volume: 0.35, line: 'A4/1' },
      { voice: 'pluck', volume: 0.8, line: 'A4/0.12 B4/0.12 D5/0.12 E5/0.12 F#5/0.12 A5/0.12 B5/0.12 D6/2' },
      { voice: 'bell', volume: 0.6, line: '-/0.84 D6+F#6/2' },
    ],
  },

  /** Đến lượt mình chọn món. */
  turn: {
    tempo: 120, peak: 0.45,
    parts: [{ voice: 'bell', volume: 1, line: 'A5/0.5 D6/0.5 F#6/1.5' }],
  },

  /** Có người thắng trò chơi: kèn, trống và pháo giấy. */
  win: {
    tempo: 132, peak: 0.55,
    parts: [
      { voice: 'horn', volume: 0.8, line: 'A4/0.5 A4/0.25 A4/0.25 D5/0.5 F#5/0.5 A5/1 F#5/0.5 A5/0.5 B5/0.5 A5/0.5 D6/3' },
      { voice: 'horn', volume: 0.45, line: 'F#4/0.5 F#4/0.25 F#4/0.25 A4/0.5 D5/0.5 F#5/1 D5/0.5 F#5/0.5 G5/0.5 F#5/0.5 A5/3' },
      { voice: 'pluck', volume: 0.6, line: 'D3/1 D3/1 D3/1 D3/1 G2/0.5 A2/0.5 D3/3' },
      { voice: 'drum', volume: 0.8, line: 'D2/0.5 D2/0.25 D2/0.25 D2/0.5 D2/0.5 D2/1 D2/0.5 D2/0.5 D2/0.5 D2/0.5 D2/3' },
      { voice: 'bell', volume: 0.4, line: '-/5 D6+A6/3' },
      { voice: 'pop', volume: 0.5, line: `-/5 ${pops.map((beats, i) => `${'CEA'[i % 3]}7/${beats}`).join(' ')}` },
    ],
  },

  /** Nhạc nền, 16 nhịp rồi lặp lại. */
  music: {
    tempo: 108, peak: 0.2, loop: true,
    parts: [
      { voice: 'pluck', volume: 1, line: `
        A4/1 B4/0.5 D5/0.5 E5/1 D5/1                 B4/0.5 D5/0.5 B4/0.5 A4/0.5 F#4/2
        A4/0.5 A4/0.5 B4/1 D5/0.5 E5/0.5 F#5/1       E5/0.5 D5/0.5 B4/1 A4/2
        A4/1 B4/0.5 D5/0.5 E5/1 F#5/1                A5/0.5 F#5/0.5 E5/0.5 D5/0.5 E5/2
        F#5/0.5 E5/0.5 D5/1 B4/0.5 D5/0.5 A4/1       B4/0.5 E5/0.5 D5/3
        F#5/1 F#5/0.5 A5/0.5 B5/1 A5/1               F#5/0.5 A5/0.5 F#5/0.5 E5/0.5 D5/2
        E5/1 E5/0.5 F#5/0.5 A5/1 F#5/1               E5/0.5 F#5/0.5 E5/0.5 D5/0.5 B4/2
        A4/1 B4/0.5 D5/0.5 E5/1 D5/1                 B4/0.5 D5/0.5 E5/0.5 F#5/0.5 A5/2
        F#5/0.5 E5/0.5 D5/1 B4/0.5 A4/0.5 B4/1       E5/0.5 F#5/0.5 D5/3` },
      { voice: 'flute', volume: 0.22, line: '-/32 D5/2 F#5/2 D5/2 B4/2 A4/2 E5/2 D5/2 B4/2 -/16' },
      { voice: 'pluck', volume: 0.4, line: ['D', 'Bm', 'D', 'A', 'D', 'A', 'Bm', 'D', 'D', 'Bm', 'A', 'G', 'D', 'D', 'G', 'D'].map((name) => CHORDS[name]).join(' ') },
      { voice: 'drum', volume: 0.45, line: 'D2/2 D2/0.5 D2/1.5 '.repeat(16) },
      { voice: 'wood', volume: 0.16, line: '-/1 A5/1 -/1 A5/0.5 A5/0.5 '.repeat(16) },
    ],
  },
};
