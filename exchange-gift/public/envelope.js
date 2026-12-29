// Bao lì xì: bao mở có thẻ, bao đóng, và hiệu ứng Random.
import { drawing, h } from './dom.js';

const COIN = `
  <circle cx="46" cy="46" r="44" fill="#F4B93C"/>
  <circle cx="46" cy="46" r="36" fill="none" stroke="#B9780F" stroke-width="3"/>
  <rect x="33" y="33" width="26" height="26" fill="#D9233A" stroke="#B9780F" stroke-width="3"/>
  <circle cx="46" cy="21" r="4" fill="#B9780F"/>
  <circle cx="71" cy="46" r="4" fill="#B9780F"/>
  <circle cx="46" cy="71" r="4" fill="#B9780F"/>
  <circle cx="21" cy="46" r="4" fill="#B9780F"/>`;

const stretched = (name, body) => drawing(`<svg class="${name}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${body}</svg>`);
const coin = (name) => drawing(`<svg class="${name}" viewBox="0 0 92 92" aria-hidden="true">${COIN}</svg>`);

const backFlap = () => stretched('back-flap', '<path d="M0 100 L50 0 L100 100 Z" fill="#8A0A1C"/>');
const frontFlap = () => stretched('front-flap', '<path d="M0 0 L50 100 L100 0 Z" fill="#E63E52"/>');

const front = (flap) => h('div', { class: 'front', 'aria-hidden': 'true' },
  stretched('front-top', '<path d="M0 0 L50 100 L100 0 V120 H0 Z" fill="#D9233A"/>'),
  h('div', { class: 'front-body' }),
  flap,
  stretched('front-edge', '<path d="M0 0 L50 100 L100 0" fill="none" stroke="#F4B93C" stroke-width="7" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>'),
  coin('seal'));

const cardWith = (body) => h('div', { class: 'card' }, h('div', { class: 'card-line', 'aria-hidden': 'true' }), body);

/** Bao đang mở, thẻ kem nhô lên. */
export const openEnvelope = (content, name = '') => h('div', { class: `envelope ${name}` },
  backFlap(), h('div', { class: 'pocket', 'aria-hidden': 'true' }), cardWith(h('div', { class: 'card-body' }, content)), front());

/** Bao còn đóng kín. */
export const closedEnvelope = () => h('div', { class: 'closed-envelope' }, front(frontFlap()));

/** Nắp bao ở đầu các trang bảng. */
export const barFlap = () => h('div', { class: 'bar-flap', 'aria-hidden': 'true' },
  stretched('', '<path d="M0 -8 V0 L50 100 L100 0 V-8 Z" fill="#B5122A"/><path d="M0 0 L50 100 L100 0" fill="none" stroke="#F4B93C" stroke-width="6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>'),
  coin('bar-seal'));

// ---------- hiệu ứng Random ----------

// Chỗ đứng của 10 bao nhỏ: ngang, dọc, góc nghiêng
const SPOTS = [
  [-1, -0.87, -9], [-0.5, -0.95, 5], [0, -0.87, -3], [0.5, -0.95, 7], [1, -0.87, 10],
  [-1, 0.32, 8], [-0.5, 0.24, -6], [0, 0.32, 4], [0.5, 0.24, -8], [1, 0.32, -4],
];
// Mỗi nhịp xáo: bao thứ i đứng ở chỗ nào
const SHUFFLES = ['0123456789', '3507192846', '8162947053', '2945608317', '7089321654', '1630584972', '5294736108'];
const CHOSEN = 4;

const CONFETTI = [
  [-10, 3], [-22, 12], [-6, 20], [-34, 24], [-15, 32], [-26, 43], [-7, 52], [-38, 55], [-17, 63], [-29, 74], [-9, 80], [-40, 86],
  [106, 5], [120, 11], [134, 21], [109, 28], [126, 36], [141, 44], [107, 51], [118, 62], [137, 67], [111, 77], [128, 85],
  [8, -4], [21, -8], [34, -5], [46, -9], [58, -4],
];

// [mili giây, giai đoạn, nhịp xáo]
const TIMELINE = [
  [0, 'drop', 0], [700, 'gather', 0],
  ...[1, 2, 3, 4, 5, 6].map((step) => [800 + step * 330, 'shuffle', step]),
  [3200, 'choose', 6], [3700, 'zoom', 6], [4150, 'open', 6], [5500, 'done', 6],
];

const SMALL_MOVE = {
  gather: 'transform 0.38s cubic-bezier(0.2, 0.8, 0.3, 1), opacity 0.1s linear',
  shuffle: 'transform 0.3s cubic-bezier(0.45, 0, 0.25, 1)',
  choose: 'transform 0.42s cubic-bezier(0.3, 0.7, 0.2, 1), opacity 0.3s linear',
  zoom: 'transform 0.4s cubic-bezier(0.3, 0.7, 0.3, 1), opacity 0.25s linear',
};
const BIG_MOVE = {
  drop: 'transform 0.45s cubic-bezier(0.5, 0, 0.3, 1) 0.2s',
  gather: 'transform 0.3s cubic-bezier(0.5, 0, 0.8, 0.4), opacity 0.12s linear 0.16s',
  zoom: 'transform 0.42s cubic-bezier(0.2, 0.8, 0.3, 1), opacity 0.1s linear',
  open: 'transform 0.9s cubic-bezier(0.2, 0.8, 0.2, 1) 0.2s',
};
const CARD_MOVE = {
  drop: 'transform 0.42s cubic-bezier(0.5, 0, 0.8, 0.5)',
  open: 'transform 0.9s cubic-bezier(0.16, 1, 0.3, 1) 0.3s',
};
const BACK_FLAP_MOVE = { drop: 'transform 0.12s linear 0.38s', open: 'transform 0.16s ease-out 0.16s' };
const FRONT_FLAP_MOVE = { drop: 'transform 0.18s ease-out 0.48s', open: 'transform 0.16s ease-in' };
const CONFETTI_MOVE = {
  open: 'left 1s cubic-bezier(0.1, 0.8, 0.2, 1) 0.4s, top 1s cubic-bezier(0.1, 0.8, 0.2, 1) 0.4s, transform 1s ease-out 0.4s, opacity 0.1s linear 0.4s',
};

function smallEnvelope(i) {
  const gold = i % 4 === 2;
  const paper = gold ? '#F4B93C' : i % 2 ? '#C4182F' : '#D9233A';
  const flap = gold ? '#FFD067' : i % 2 ? '#D62F45' : '#E63E52';
  const line = gold ? '#B5122A' : '#F4B93C';
  const coinFill = gold ? '#C4182F' : '#F4B93C';
  const coinLine = gold ? '#8A0A1C' : '#B9780F';
  return h('div', { class: 'small' }, drawing(`<svg viewBox="0 0 132 190">
    <rect width="132" height="190" rx="5" fill="${paper}" stroke="#8A0A1C" stroke-width="1.5"/>
    <rect x="7" y="7" width="118" height="176" rx="2" fill="none" stroke="${line}" stroke-width="1.5"/>
    <path d="M1 1 L66 56 L131 1 Z" fill="${flap}" stroke="${line}" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="66" cy="56" r="17" fill="${coinFill}" stroke="${coinLine}" stroke-width="2.5"/>
    <rect x="61" y="51" width="10" height="10" fill="${paper}" stroke="${coinLine}" stroke-width="2"/>
    <g fill="${line}"><circle cx="66" cy="121" r="9"/><circle cx="76.5" cy="128.6" r="9"/><circle cx="72.5" cy="140.9" r="9"/><circle cx="59.5" cy="140.9" r="9"/><circle cx="55.5" cy="128.6" r="9"/></g>
    <circle cx="66" cy="132" r="4.5" fill="${paper}"/>
  </svg>`));
}

/**
 * Bao có hiệu ứng: thẻ chui vào bao, 10 bao xáo trộn, một bao bay ra, mở nắp, thẻ kết quả trượt lên.
 * Trong lúc xáo không hiện tên ai, để player đặc biệt không biết mình chỉ random trong một nhóm.
 * @param again xem lại kết quả cũ: bắt đầu từ bao đóng kín và không ghi "random", vì người nhận không đổi
 * @param onPhase gọi khi hiệu ứng sang giai đoạn mới, để phát tiếng
 */
export function randomStage(content, { again = false, onPhase } = {}) {
  const working = again ? 'Đang mở bao lì xì…' : 'Đang random…';
  const smalls = SPOTS.map((_, i) => smallEnvelope(i));
  const confetti = CONFETTI.map((_, i) => h('span', { class: i % 3 === 0 ? 'bit coin-bit' : `bit petal-${(i % 4) % 3}` }));
  const status = h('p', { class: 'shuffling', role: 'status' });
  const flapB = backFlap();
  const flapF = frontFlap();
  const body = h('div', { class: 'card-body' }, content);
  const card = cardWith(body);
  const big = h('div', { class: 'envelope moving' }, flapB, h('div', { class: 'pocket', 'aria-hidden': 'true' }), card, front(flapF));
  const root = h('div', { class: 'stage' },
    h('div', { class: 'confetti', 'aria-hidden': 'true' }, confetti),
    status,
    h('div', { class: 'smalls', 'aria-hidden': 'true' }, smalls),
    big);
  let timers = [];

  const move = (el, transition, styles) => Object.assign(el.style, { transition: transition ?? 'none', ...styles });

  function show(phase, step) {
    const small = phase === 'gather' || phase === 'shuffle' || phase === 'choose';
    const raised = small || phase === 'drop' || phase === 'zoom';
    const closed = raised || phase === 'sealed';
    const out = phase === 'open' || phase === 'done';
    root.dataset.phase = phase;

    smalls.forEach((el, i) => {
      const spot = +SHUFFLES[step][i];
      let [x, y, turn] = SPOTS[spot];
      let scale = 1;
      let opacity = small ? 1 : 0;
      if (phase === 'idle' || phase === 'sealed' || phase === 'drop') { x = 0; y = 0; turn = 0; scale = 0.9; }
      if (phase === 'choose' || phase === 'zoom' || out) {
        if (i === CHOSEN) { x = 0; y = 0; turn = 0; scale = phase === 'choose' ? 1.35 : 4; }
        else { opacity = 0; x *= 1.5; y *= 1.9; }
      }
      move(el, SMALL_MOVE[phase], {
        transform: `translate(calc(${x} * var(--spread)), calc(${y} * var(--small-height))) rotate(${turn}deg) scale(${scale})`,
        opacity,
        zIndex: i === CHOSEN && (!small || phase === 'choose') ? 30 : spot,
      });
    });

    confetti.forEach((el, i) => move(el, CONFETTI_MOVE[phase], {
      left: out ? `${CONFETTI[i][0]}%` : '50%',
      top: out ? `${CONFETTI[i][1]}%` : '58%',
      opacity: out ? 1 : 0,
      transform: `rotate(${out ? (i * 47) % 360 : 0}deg)`,
    }));

    status.textContent = raised ? working : '';
    status.style.opacity = small ? 1 : 0;
    move(big, BIG_MOVE[phase], {
      transform: `translateY(${raised ? 'calc(-260px - var(--grow))' : '0px'}) scale(${small ? 0.2 : 1})`,
      opacity: small ? 0 : 1,
    });
    move(card, CARD_MOVE[phase], { transform: `translateY(${closed ? 100 : 0}%)` });
    move(flapB, BACK_FLAP_MOVE[phase], { transform: `scaleY(${closed ? 0 : 1})` });
    move(flapF, FRONT_FLAP_MOVE[phase], { transform: `scaleY(${closed ? 1 : 0})` });
  }

  show(again ? 'sealed' : 'idle', 0);

  return {
    root,
    /** Chạy hiệu ứng rồi hiện `result` trên thẻ. Xong khi hiệu ứng kết thúc. */
    play(result) {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        body.replaceChildren(result);
        show('done', 6);
        onPhase?.('open', 6);
        return Promise.resolve();
      }
      const height = root.offsetHeight;
      return new Promise((resolve) => {
        timers = TIMELINE.map(([time, phase, step]) => setTimeout(() => {
          if (phase === 'gather') {
            // Đổi nội dung lúc thẻ nằm trong bao. Wishlist dài làm thẻ cao hơn, nên giữ chỗ xáo bao ở nguyên vị trí cũ.
            body.replaceChildren(result);
            root.style.setProperty('--grow', `${root.offsetHeight - height}px`);
          }
          show(phase, step);
          onPhase?.(phase, step);
          if (phase === 'done') resolve();
        }, time));
      });
    },
    stop() { timers.forEach(clearTimeout); },
  };
}
