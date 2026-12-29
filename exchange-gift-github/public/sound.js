// Tạo tiếng từ các bản nhạc trong music.js, phát nhạc nền và nút bật tắt.
// Trình duyệt thường chặn tiếng cho đến khi người dùng bấm hoặc gõ phím trong trang, nên nhạc chờ lần bấm đầu tiên.
import { drawing, h } from './dom.js';
import { readLine, SOUNDS } from './music.js';

const RATE = 32000;
const SLICE = 2; // tạo tiếng từng đoạn mấy giây
const RING = 2; // giây chờ nốt cuối ngân hết
const SAVED = 'exchange-gift-sound';

// ---------- nhạc cụ ----------

/** Một dao động: lên tiếng trong `attack` giây, giữ `hold` giây, rồi tắt dần trong `fade` giây. */
function tone(ctx, { type = 'sine', from, to = from, glide = 0.05, at, attack = 0.004, hold = 0, fade, volume, bright, vibrato }) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + glide);
  const end = at + attack + hold + fade;
  let last = osc;
  if (bright) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = bright;
    last = last.connect(filter);
  }
  if (vibrato) {
    const wave = ctx.createOscillator();
    const depth = ctx.createGain();
    wave.frequency.value = 5;
    depth.gain.value = vibrato;
    wave.connect(depth).connect(osc.detune);
    wave.start(at);
    wave.stop(end);
  }
  last.connect(envelope(ctx, { at, attack, hold, fade, volume })).connect(ctx.destination);
  osc.start(at);
  osc.stop(end);
}

function envelope(ctx, { at, attack, hold, fade, volume }) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + attack);
  gain.gain.setValueAtTime(volume, at + attack + hold);
  gain.gain.exponentialRampToValueAtTime(volume / 1000, at + attack + hold + fade);
  return gain;
}

/** Tiếng xì, lọc quanh một độ cao: dùng cho tiếng quạt giấy, dùi trống, pháo. */
function hiss(ctx, { from, to = from, narrow = 1, at, attack = 0.002, fade, volume }) {
  const length = attack + fade;
  const buffer = ctx.createBuffer(1, Math.ceil(length * ctx.sampleRate), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = narrow;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + length);
  source.connect(filter).connect(envelope(ctx, { at, attack, hold: 0, fade, volume })).connect(ctx.destination);
  source.start(at);
}

const VOICES = {
  /** Dây gảy, hơi vuốt nốt lúc vào như đàn tranh. */
  pluck(ctx, { pitch, at, length, volume }) {
    const fade = Math.min(1.5, Math.max(0.55, length * 1.6));
    tone(ctx, { type: 'triangle', from: pitch * 1.012, to: pitch, at, fade, volume });
    tone(ctx, { from: pitch * 2, at, fade: fade * 0.5, volume: volume * 0.35 });
    tone(ctx, { from: pitch * 3, at, fade: fade * 0.25, volume: volume * 0.18 });
  },
  flute(ctx, { pitch, at, length, volume }) {
    const shape = { at, attack: 0.09, hold: Math.max(0, length * 0.8 - 0.09), fade: 0.3, vibrato: 10 };
    tone(ctx, { ...shape, from: pitch, volume });
    tone(ctx, { ...shape, from: pitch * 2, volume: volume * 0.18 });
  },
  horn(ctx, { pitch, at, length, volume }) {
    const shape = { type: 'sawtooth', at, attack: 0.02, hold: Math.max(0, length * 0.72 - 0.02), fade: Math.min(0.9, 0.12 + length * 0.4), bright: pitch * 3.2 };
    tone(ctx, { ...shape, from: pitch, volume: volume * 0.6 });
    tone(ctx, { ...shape, from: pitch * 1.004, volume: volume * 0.4 });
  },
  bell(ctx, { pitch, at, volume }) {
    tone(ctx, { from: pitch, at, fade: 1.4, volume });
    tone(ctx, { from: pitch * 2.76, at, fade: 0.6, volume: volume * 0.32 });
    tone(ctx, { from: pitch * 5.4, at, fade: 0.25, volume: volume * 0.14 });
  },
  drum(ctx, { pitch, at, volume }) {
    tone(ctx, { from: pitch * 2.2, to: pitch, glide: 0.09, at, fade: 0.38, volume });
    hiss(ctx, { from: 900, at, fade: 0.05, volume: volume * 0.35 });
  },
  wood(ctx, { pitch, at, volume }) {
    tone(ctx, { from: pitch, to: pitch * 0.92, at, attack: 0.001, fade: 0.07, volume });
    tone(ctx, { from: pitch * 2.4, at, attack: 0.001, fade: 0.03, volume: volume * 0.5 });
  },
  swish(ctx, { pitch, at, length, volume }) {
    hiss(ctx, { from: pitch, to: pitch * 2.6, narrow: 1.4, at, attack: length * 0.4, fade: length, volume });
  },
  pop(ctx, { pitch, at, volume }) {
    hiss(ctx, { from: pitch, to: pitch * 0.5, narrow: 0.7, at, fade: 0.06, volume });
  },
};

/**
 * Tạo trọn một bản thành dữ liệu tiếng, chỉ làm một lần. Làm từng đoạn ngắn rồi ghép lại,
 * vì tạo cả bản trong một lượt thì trình duyệt phải tính mọi nốt cho suốt bài, lâu gấp nhiều lần.
 */
async function render({ tempo, peak, loop, parts }) {
  const beat = 60 / tempo;
  const lines = parts.map((part) => ({ ...part, ...readLine(part.line) }));
  const seconds = Math.max(...lines.map((line) => line.beats)) * beat;
  const notes = lines.flatMap((line) => line.notes.map((n) => ({ ...n, voice: line.voice, volume: line.volume, at: n.at * beat, length: n.beats * beat })));
  const data = new Float32Array(Math.round((loop ? seconds : seconds + RING) * RATE));

  for (let start = 0; start < seconds; start += SLICE) {
    const ctx = new OfflineAudioContext(1, (SLICE + RING) * RATE, RATE);
    for (const n of notes) if (n.at >= start && n.at < start + SLICE) VOICES[n.voice](ctx, { ...n, at: n.at - start });
    const piece = (await ctx.startRendering()).getChannelData(0);
    // Bản lặp lại: phần ngân của nốt cuối chồng lên đầu vòng sau, nên chỗ nối không bị hụt tiếng
    for (let i = 0, to = start * RATE; i < piece.length; i++, to++) {
      if (loop) data[to % data.length] += piece[i];
      else if (to < data.length) data[to] += piece[i];
    }
  }

  const loudest = data.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
  const buffer = new AudioBuffer({ length: data.length, sampleRate: RATE });
  buffer.copyToChannel(data.map((x) => x * peak / loudest), 0);
  return { buffer, seconds };
}

const rendered = new Map();
export function load(name) {
  if (!rendered.has(name)) rendered.set(name, render(SOUNDS[name]));
  return rendered.get(name);
}

/** Tạo sẵn lần lượt, tiếng ngắn trước nhạc nền. */
async function prepare() {
  for (const name of Object.keys(SOUNDS)) await load(name);
}

// ---------- phát ----------

const supported = 'AudioContext' in window && 'OfflineAudioContext' in window;
let ctx = null;
let quieter = null; // hạ nhạc nền xuống khi có tiếng khác
let music = null; // { source, from } khi nhạc nền đang phát
let position = 0; // nhạc nền dừng ở giây thứ mấy
let inside = false; // đã đăng nhập
let freeAt = 0; // giai điệu thắng cuộc phát xong lúc nào
const effects = new Set();

let muted = false;
try { muted = localStorage.getItem(SAVED) === 'off'; } catch { /* trình duyệt không cho lưu thì mỗi lần mở lại bật nhạc */ }

const audible = () => !muted && ctx?.state === 'running';

/** Mở loa. Trình duyệt còn chặn thì lần bấm sau thử lại. */
function wake() {
  if (!supported || muted) return;
  if (!ctx) {
    ctx = new AudioContext();
    quieter = ctx.createGain();
    quieter.connect(ctx.destination);
    ctx.onstatechange = update;
    prepare();
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

function update() {
  const on = audible() && inside && !document.hidden;
  if (on && !music) startMusic();
  if (!on && music) stopMusic();
  document.querySelectorAll('.sound').forEach(paint);
}

async function startMusic() {
  const mine = music = {};
  const { buffer, seconds } = await load('music');
  if (music !== mine) return; // vừa tắt trong lúc chờ
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(quieter);
  source.start(0, position);
  Object.assign(mine, { source, seconds, from: ctx.currentTime - position });
}

function stopMusic() {
  if (music.source) {
    position = (ctx.currentTime - music.from) % music.seconds;
    music.source.stop();
  }
  music = null;
}

/** @param rate cao độ, 1 là như trong bản nhạc */
export async function play(name, { rate = 1 } = {}) {
  if (!audible() || !inside) return;
  const { buffer, seconds } = await load(name);
  if (!audible()) return;
  // Đến lượt mình ngay sau khi có người thắng: chờ hết giai điệu mừng rồi mới báo
  const waits = name === 'win' || name === 'turn';
  const at = waits ? Math.max(ctx.currentTime, freeAt) : ctx.currentTime;
  if (name === 'win') {
    if (at - ctx.currentTime > seconds) return; // nhiều người thắng dồn dập thì không xếp hàng dài
    freeAt = at + seconds;
  }
  if (name !== 'shuffle') {
    quieter.gain.setTargetAtTime(0.25, at, 0.05);
    quieter.gain.setTargetAtTime(1, at + seconds, 0.5);
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  source.connect(ctx.destination);
  source.onended = () => effects.delete(source);
  effects.add(source);
  source.start(at);
}

/** Nhạc chỉ phát khi đã đăng nhập. */
export function follow(isInside) {
  inside = isInside;
  if (inside && !ctx) wake(); // có trình duyệt cho phát ngay khi tải lại trang
  update();
}

// ---------- nút bật tắt ----------

const ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M3 9.5v5h3.5L11.5 19V5L6.5 9.5z" fill="currentColor"/>
  <path class="waves" d="M15 9a4.2 4.2 0 0 1 0 6M17.8 6.2a8.2 8.2 0 0 1 0 11.6"/>
  <path class="cross" d="M15.5 9.5l5 5M20.5 9.5l-5 5"/></svg>`;

function paint(button) {
  const on = audible();
  button.toggleAttribute('data-on', on);
  button.title = on ? 'Tắt nhạc' : 'Bật nhạc';
  button.setAttribute('aria-label', button.title);
}

export function soundButton() {
  if (!supported) return null;
  const button = h('button', { type: 'button', class: 'sound', onclick: () => {
    muted = audible(); // đang bị trình duyệt chặn thì bấm nút là bật
    try { localStorage.setItem(SAVED, muted ? 'off' : 'on'); } catch { /* chỉ mất khi tải lại trang */ }
    if (muted) {
      effects.forEach((source) => source.stop());
      freeAt = 0;
    } else wake();
    update();
  } }, drawing(ICON));
  paint(button);
  return button;
}

for (const type of ['click', 'pointerup', 'keydown']) {
  addEventListener(type, (e) => { if (!e.target.closest?.('.sound')) wake(); }, { capture: true, passive: true });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx) wake(); update(); });
