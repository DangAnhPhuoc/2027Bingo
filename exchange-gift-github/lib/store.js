// Lưu danh sách và kết quả vào data/state.json. Thư mục data/ không đưa lên Git.
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { join } from 'node:path';

const EMPTY = { players: [], pairing: null };

export class Store {
  #file;
  #queue = Promise.resolve();

  constructor(dir) {
    mkdirSync(dir, { recursive: true });
    this.#file = join(dir, 'state.json');
    try {
      this.state = JSON.parse(readFileSync(this.#file, 'utf8'));
    } catch (e) {
      // File hỏng thì dừng, không âm thầm bắt đầu lại với danh sách trống
      if (e.code !== 'ENOENT') throw new Error(`Không đọc được ${this.#file}: ${e.message}`, { cause: e });
      this.state = EMPTY;
    }
  }

  /** Ghi ra file tạm rồi đổi tên, để mất điện giữa chừng không làm hỏng file cũ. */
  save(next) {
    const temp = `${this.#file}.tmp`;
    const fd = openSync(temp, 'w', 0o600);
    try {
      writeSync(fd, JSON.stringify(next, null, 2));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, this.#file);
    this.state = next;
  }

  /** Các thao tác thay đổi dữ liệu chạy lần lượt, không chen nhau. */
  exclusive(work) {
    const run = this.#queue.then(work);
    this.#queue = run.catch(() => {});
    return run;
  }
}
