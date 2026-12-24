import { themes } from "../../content/themes";
import { hex } from "../color";
import { rasterise } from "../lettering";
import { hash } from "../math";
import { areaCells, type Frame, type Scene } from "../scene";

const { base, back, a, b, c } = themes.about;
const [GROUND, DARK, RED, BONE] = [base, a, b, c].map(hex);

/** 404: two digits stand, the one in the middle is a hole that keeps crumbling. */
export class Lost implements Scene {
  readonly back = hex(back);
  private digits = new Float32Array(0);
  private hole = new Float32Array(0);
  private rim: number[] = [];
  /** Rows of the barrier tape. */
  private tape: [number, number] = [0, 0];
  private due = 0;

  build(frame: Frame) {
    const { grid } = frame;
    const { col, row, cols, rows } = areaCells(frame);
    const { digits, hole } = { digits: new Float32Array(grid.n), hole: new Float32Array(grid.n) };
    const band = 3;
    const h = Math.min(rows - (band + 2) * 2, Math.round(cols * 0.42));
    const w = Math.min(Math.round(cols / 3) - 1, h);
    const left = Math.round(col - 4 + (cols - w * 3 - 2) / 2);
    const top = Math.round(row - 4 + (rows - h) / 2);
    rasterise(grid, "4", left, top, w, h, digits);
    rasterise(grid, "0", left + w + 1, top, w, h, hole);
    rasterise(grid, "4", left + (w + 1) * 2, top, w, h, digits);
    this.digits = digits;
    this.hole = hole;
    this.tape = [top + 4 - band - 2, top + 4 + h + 2];
    this.rim = [];
    for (let i = grid.cols; i < grid.n - grid.cols; i += 1) {
      const near = Math.max(hole[i - 1], hole[i + 1], hole[i - grid.cols], hole[i + grid.cols]);
      if (hole[i] <= 0.5 && near > 0.5) this.rim.push(i);
    }
  }

  frame({ grid, layers, time, dt, pointer }: Frame) {
    const { cols, rows, cell, random } = grid;
    const { digits, hole, tape, rim } = this;
    let i = 0;
    for (let r = 0; r < rows; r += 1) {
      const taped = (r >= tape[0] && r < tape[0] + 3) || (r >= tape[1] && r < tape[1] + 3);
      // The two tapes run in opposite directions.
      const slide = Math.floor(time * (r < tape[1] ? 5 : -5));
      for (let k = 0; k < cols; k += 1, i += 1) {
        let color = GROUND;
        let edge = GROUND;
        let height = random[i] * 0.4;
        if (taped) {
          color = (((k + r - slide) % 10) + 10) % 10 < 5 ? RED : BONE;
          edge = DARK;
          height = 1.2;
        } else if (digits[i] > 0.5) {
          color = DARK;
          edge = RED;
          height = 3.4 + Math.sin(time * 1.1 + k * 0.12) * 0.5;
        } else if (hole[i] > 0.5) {
          color = edge = DARK;
          height = -9;
        }
        layers.color[i] = color;
        layers.edge[i] = edge;
        layers.height[i] = height * cell;
        layers.tiltX[i] = layers.tiltY[i] = layers.glow[i] = 0;
      }
    }

    // Now and then another piece breaks off, more often while somebody pokes the wall.
    this.due -= dt * (1 + pointer.presence * 3);
    if (this.due > 0 || !rim.length) return;
    this.due = 0.16 + Math.random() * 0.5;
    const start = Math.floor(Math.random() * rim.length);
    for (let n = 0; n < 1 + Math.random() * 3; n += 1) {
      const cube = rim[(start + n) % rim.length];
      if (!grid.still(cube)) continue;
      grid.burstV[cube] = 5 + hash(cube, n) * 9;
      grid.flip(cube, hash(cube, 3) > 0.5 ? 4 : -4, n & 1, 1, RED);
    }
  }
}
