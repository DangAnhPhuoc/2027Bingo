// Ma trận 5x5: 25 ô đánh số từ trái sang phải, từ trên xuống. Máy chủ và trình duyệt dùng chung.
const FIVE = [0, 1, 2, 3, 4];
export const CELLS = 25;

/** 12 hàng thắng: 5 ngang, 5 dọc, 2 chéo. */
export const LINES = [
  ...FIVE.map((r) => FIVE.map((c) => r * 5 + c)),
  ...FIVE.map((c) => FIVE.map((r) => r * 5 + c)),
  FIVE.map((i) => i * 6),
  FIVE.map((i) => (i + 1) * 4),
];

/** Với mỗi hàng thắng, các ô chưa được đánh dấu. */
export const missingCells = (board, eaten) => LINES.map((line) => line.filter((cell) => !eaten.includes(board[cell])));

/** Còn thiếu ít nhất mấy món để đủ 1 hàng. 0 là đã thắng. */
export const missingCount = (board, eaten) => Math.min(...missingCells(board, eaten).map((cells) => cells.length));
