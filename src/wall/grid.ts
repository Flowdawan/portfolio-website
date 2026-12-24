// The wall's state: a structure of typed arrays, one entry per cube. Scenes and
// page blocks write *targets*; the grid moves every cube there with springs and
// mechanical quarter turns. 8,000 cubes cost well under a millisecond.

import { rgb, type Packed } from "./color";
import { hash } from "./math";

/** Cubes beyond every screen edge, so camera moves never show the end of the wall. */
export const MARGIN = 4;

const HALF_PI = Math.PI / 2;

/** Mechanical turn: quick start, slight overshoot, then it clicks into place. */
function turnEase(t: number) {
  const s = 1.35;
  const u = t - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
}

export class Grid {
  readonly cols: number;
  readonly rows: number;
  readonly n: number;

  // Uploaded to the GPU every frame.
  readonly motion: Float32Array; // height, angle, burst, fuse
  readonly extra: Float32Array; // tilt x, tilt y, glow, total turn (+64 around y)
  readonly from: Uint32Array;
  readonly to: Uint32Array;
  readonly side: Uint32Array;

  // Targets, rewritten by scenes and blocks every frame.
  readonly color: Uint32Array;
  readonly edge: Uint32Array;
  readonly height: Float32Array;
  readonly fuse: Float32Array;
  readonly tiltX: Float32Array;
  readonly tiltY: Float32Array;
  readonly glow: Float32Array;

  // How the next turn of a cube looks. Waves and scenes set these.
  readonly spinAxis: Uint8Array; // 0 = x, 1 = y
  readonly spinQuarters: Int8Array;
  readonly spinTime: Float32Array;

  // Internal motion state. `level` is the height of the spring; what the GPU sees
  // additionally contains the little hop a cube makes while it turns.
  readonly level: Float32Array;
  readonly heightV: Float32Array;
  readonly burstV: Float32Array;
  private readonly turn: Float32Array; // 0..1, 1 = resting
  private readonly turnTime: Float32Array;
  private readonly turnTotal: Float32Array;
  private readonly turnAxis: Uint8Array;
  private readonly turnSide: Uint32Array;
  readonly random: Float32Array;

  /** Turns started since the wall last looked, by springs, waves and scenes alike. */
  flips = 0;
  /** Roughly how many cubes are flying or turning right now. */
  restless = 0;
  /** False once every spring has settled, so the renderer can skip identical frames. */
  moving = true;

  constructor(
    /** Columns and rows that are visible on screen. */
    readonly viewCols: number,
    readonly viewRows: number,
    /** Edge length of a cube in CSS pixels. */
    readonly cell: number,
  ) {
    this.cols = viewCols + MARGIN * 2;
    this.rows = viewRows + MARGIN * 2;
    const n = (this.n = this.cols * this.rows);
    this.motion = new Float32Array(n * 4);
    this.extra = new Float32Array(n * 4);
    this.from = new Uint32Array(n);
    this.to = new Uint32Array(n);
    this.side = new Uint32Array(n);
    this.color = new Uint32Array(n);
    this.edge = new Uint32Array(n);
    this.height = new Float32Array(n);
    this.fuse = new Float32Array(n);
    this.tiltX = new Float32Array(n);
    this.tiltY = new Float32Array(n);
    this.glow = new Float32Array(n);
    this.spinAxis = new Uint8Array(n);
    this.spinQuarters = new Int8Array(n).fill(1);
    this.spinTime = new Float32Array(n).fill(0.42);
    this.level = new Float32Array(n);
    this.heightV = new Float32Array(n);
    this.burstV = new Float32Array(n);
    this.turn = new Float32Array(n).fill(1);
    this.turnTime = new Float32Array(n).fill(0.4);
    this.turnTotal = new Float32Array(n);
    this.turnAxis = new Uint8Array(n);
    this.turnSide = new Uint32Array(n);
    this.random = new Float32Array(n);
    for (let i = 0; i < n; i += 1) this.random[i] = hash(i % this.cols, (i / this.cols) | 0);
  }

  /** Screen position (CSS px) of a cube's centre. */
  screenX(col: number) {
    return (col - MARGIN + 0.5) * this.cell;
  }

  screenY(row: number) {
    return (row - MARGIN + 0.5) * this.cell;
  }

  /** Index of the cube under a screen position, clamped to the wall. */
  at(x: number, y: number) {
    const c = Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.cell) + MARGIN));
    const r = Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.cell) + MARGIN));
    return r * this.cols + c;
  }

  /** Has this cube arrived and stopped turning? */
  still(i: number) {
    return this.turn[i] >= 1 && this.motion[i * 4 + 2] < 0.02;
  }

  /** Jump to the current targets without any motion. */
  snap() {
    const { n, motion, extra } = this;
    for (let i = 0; i < n; i += 1) {
      motion[i * 4] = this.level[i] = this.height[i];
      motion[i * 4 + 1] = 0;
      motion[i * 4 + 2] = 0;
      motion[i * 4 + 3] = this.fuse[i];
      extra[i * 4] = this.tiltX[i];
      extra[i * 4 + 1] = this.tiltY[i];
      extra[i * 4 + 2] = this.glow[i];
      extra[i * 4 + 3] = 0;
      this.from[i] = this.color[i];
      this.to[i] = this.color[i];
      this.side[i] = this.edge[i];
      this.heightV[i] = 0;
      this.burstV[i] = 0;
      this.turn[i] = 1;
    }
    this.moving = true;
  }

  /** Force a turn right now, e.g. when a shock wave passes. */
  flip(i: number, quarters: number, axis: number, seconds: number, side?: Packed) {
    if (this.turn[i] < 1) this.from[i] = this.turn[i] > 0.5 ? this.to[i] : this.from[i];
    else this.from[i] = this.to[i];
    this.to[i] = this.color[i];
    this.turn[i] = 0;
    this.turnTime[i] = seconds;
    this.turnTotal[i] = quarters * HALF_PI;
    this.turnAxis[i] = axis;
    this.turnSide[i] = side ?? 0;
    this.flips += 1;
  }

  step(dt: number) {
    const { n, motion, extra, height, level, heightV, burstV, turn, color, to, random } = this;
    let energy = 0;
    let restless = 0;
    const ease = 1 - Math.exp(-dt * 14);
    const easeSlow = 1 - Math.exp(-dt * 9);
    const half = dt * 0.5;

    for (let i = 0; i < n; i += 1) {
      const m = i * 4;

      // Height: a spring, integrated twice per frame so it stays stable at 30 fps.
      const k = 190 + random[i] * 90;
      let h = level[i];
      let v = heightV[i];
      const target = height[i];
      v += ((target - h) * k - v * 21) * half;
      h += v * half;
      v += ((target - h) * k - v * 21) * half;
      h += v * half;
      heightV[i] = v;
      level[i] = h;

      // Burst: thrown out by a wave, pulled back by its spring.
      let b = motion[m + 2];
      if (b !== 0 || burstV[i] !== 0) {
        burstV[i] += (-b * 60 - burstV[i] * 11) * dt;
        b += burstV[i] * dt;
        if (b < 0.0005 && burstV[i] <= 0) {
          b = 0;
          burstV[i] = 0;
        }
        motion[m + 2] = b;
        energy += 1;
        restless += b < 0.3 ? b * 3.3 : 1;
      }

      // Turning to a new colour.
      if (turn[i] >= 1 && color[i] !== to[i]) {
        this.flip(i, this.spinQuarters[i], this.spinAxis[i], this.spinTime[i] * (0.8 + random[i] * 0.4));
      }
      let hop = 0;
      if (turn[i] < 1) {
        const t = Math.min(1, turn[i] + dt / this.turnTime[i]);
        turn[i] = t;
        const total = this.turnTotal[i];
        motion[m + 1] = total * turnEase(t);
        extra[m + 3] = total + (this.turnAxis[i] ? 64 : 0);
        hop = Math.sin(Math.PI * t) * this.cell * 0.75;
        // Half way through, the sides change to their new paint.
        if (t > 0.5 && this.side[i] !== this.edge[i]) this.side[i] = this.edge[i];
        else if (t <= 0.5 && this.turnSide[i]) this.side[i] = this.turnSide[i];
        if (t >= 1) {
          motion[m + 1] = 0;
          extra[m + 3] = 0;
          this.from[i] = to[i];
        }
        energy += 1;
        restless += 1;
      } else if (this.side[i] !== this.edge[i]) {
        this.side[i] = this.edge[i];
      }

      if (Math.abs(target - h) > 0.02 || Math.abs(v) > 0.05) energy += 1;
      motion[m] = h + hop;

      motion[m + 3] += (this.fuse[i] - motion[m + 3]) * ease;
      extra[m] += (this.tiltX[i] - extra[m]) * easeSlow;
      extra[m + 1] += (this.tiltY[i] - extra[m + 1]) * easeSlow;
      const g = this.glow[i] - extra[m + 2];
      extra[m + 2] += g * (g > 0 ? ease * 1.6 : easeSlow * 0.6);
      if (Math.abs(this.tiltX[i] - extra[m]) > 0.002 || Math.abs(g) > 0.004) energy += 1;
    }
    this.moving = energy > 0;
    this.restless = restless;
  }

  /** All targets back to a plain, resting wall. */
  clearTargets(color: Packed = rgb(0, 0, 0)) {
    this.color.fill(color);
    this.edge.fill(color);
    this.height.fill(0);
    this.fuse.fill(0);
    this.tiltX.fill(0);
    this.tiltY.fill(0);
    this.glow.fill(0);
  }
}
