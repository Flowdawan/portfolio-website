import { themes } from "../../content/themes";
import { hex } from "../color";
import { MARGIN } from "../grid";
import { clamp, hash, smooth, TAU } from "../math";
import { areaCells, type Frame, type Scene } from "../scene";

const theme = themes.ink;

/** Paper, then every ink twice: its body and its dense, dark core. */
const PAINTS = [theme.base, theme.a, theme.keySide, theme.b, "#8E1503", theme.c, "#000000"].map(hex);
const SIDES = [theme.base, theme.keySide, "#07063A", "#7A1503", "#3A0701", theme.plateSide, theme.plateSide].map(hex);
/** The same paints for the drops that fly through the air. */
const WET = [theme.a, theme.b, theme.c].map((paint) => [1, 3, 5].map((at) => parseInt(paint.slice(at, at + 2), 16) / 255));

/** Specks per cube of fresh ink, and how much more those in the core of a drop weigh. */
const DENSE = 4;
const RICH = 2.4;
/** Ink per cube that turns it over, and that turns it back again. The gap keeps borders from flickering. */
const BODY = { on: 0.42, off: 0.28, height: 2 };
const CORE = { on: 1.55, off: 1.2, height: 3.7 };
/** Seconds until ink has faded. */
const LIFE = 14;

/** Projection: sweeps per step and how far each of them overshoots. */
const SWEEPS = 12;
const RELAX = 1.7;
/** Gravity for flying drops, in cubes per second squared. */
const GRAVITY = 90;

/** The water, one cell per cube, after Jos Stam's "Stable Fluids". Speeds in cubes per second. */
class Water {
  readonly n: number;
  u: Float32Array;
  v: Float32Array;
  /** Pressure: high in front of a jet, low in the eye of a whirl. */
  readonly p: Float32Array;
  /** Text blocks are rocks in the stream. */
  readonly solid: Uint8Array;
  private nextU: Float32Array;
  private nextV: Float32Array;
  private readonly curl: Float32Array;
  private readonly divergence: Float32Array;
  private readonly tide: Float32Array;

  constructor(
    readonly cols: number,
    readonly rows: number,
  ) {
    const field = () => new Float32Array(cols * rows);
    this.n = cols * rows;
    [this.u, this.v, this.p, this.nextU, this.nextV, this.curl, this.divergence] = [field(), field(), field(), field(), field(), field(), field()];
    this.solid = new Uint8Array(this.n);
    this.tide = new Float32Array(cols);
  }

  /** Takes the water in a soft disc along with something that moves through it. */
  drag(x: number, y: number, vx: number, vy: number, radius: number, grip: number) {
    const { cols, rows, u, v } = this;
    for (let r = Math.max(1, Math.ceil(y - radius)); r <= Math.min(rows - 2, y + radius); r += 1) {
      for (let c = Math.max(1, Math.ceil(x - radius)); c <= Math.min(cols - 2, x + radius); c += 1) {
        const d = ((c - x) * (c - x) + (r - y) * (r - y)) / (radius * radius);
        if (d >= 1) continue;
        const w = (1 - d) * (1 - d) * grip;
        const i = r * cols + c;
        u[i] += (vx - u[i]) * w;
        v[i] += (vy - v[i]) * w;
      }
    }
  }

  step(dt: number, time: number, unit: number) {
    this.advect(dt, time, unit);
    this.project();
  }

  /** The water carries its own movement along. On top come slow currents and a push for every curl that is about to fade. */
  private advect(dt: number, time: number, unit: number) {
    const { cols, rows, u, v, nextU, nextV, curl, solid, tide } = this;
    for (let r = 1; r < rows - 1; r += 1) {
      for (let i = r * cols + 1, end = i + cols - 2; i < end; i += 1) curl[i] = (v[i + 1] - v[i - 1] - u[i + cols] + u[i - cols]) * 0.5;
    }
    const wave = 0.1 / unit;
    const pull = 2.6 * unit * dt;
    const keep = Math.exp(-dt * 0.3);
    const twist = (1.6 * dt) / unit;
    for (let c = 0; c < cols; c += 1) tide[c] = pull * Math.sin(c * wave + time * 0.23);
    const [right, bottom] = [cols - 1.01, rows - 1.01];
    for (let r = 1; r < rows - 1; r += 1) {
      const drift = pull * Math.sin(r * wave * 1.25 - time * 0.17);
      for (let c = 1, i = r * cols + 1; c < cols - 1; c += 1, i += 1) {
        if (solid[i]) {
          nextU[i] = nextV[i] = 0;
          continue;
        }
        let x = c - u[i] * dt;
        let y = r - v[i] * dt;
        x = x < 0 ? 0 : x > right ? right : x;
        y = y < 0 ? 0 : y > bottom ? bottom : y;
        const x0 = x | 0;
        const y0 = y | 0;
        const fx = x - x0;
        const fy = y - y0;
        const j = y0 * cols + x0;
        const a = (1 - fx) * (1 - fy);
        const b = fx * (1 - fy);
        const d = (1 - fx) * fy;
        const e = fx * fy;
        const gx = Math.abs(curl[i + 1]) - Math.abs(curl[i - 1]);
        const gy = Math.abs(curl[i + cols]) - Math.abs(curl[i - cols]);
        const lift = (twist * curl[i]) / (Math.sqrt(gx * gx + gy * gy) + 0.05);
        nextU[i] = (u[j] * a + u[j + 1] * b + u[j + cols] * d + u[j + cols + 1] * e) * keep + drift + gy * lift;
        nextV[i] = (v[j] * a + v[j + 1] * b + v[j + cols] * d + v[j + cols + 1] * e) * keep + tide[c] - gx * lift;
      }
    }
    [this.u, this.nextU] = [nextU, u];
    [this.v, this.nextV] = [nextV, v];
  }

  /** Water cannot be squeezed: finds the pressure that keeps as much flowing out of every cell as flows in. */
  private project() {
    const { n, cols, rows, u, v, p, divergence, solid } = this;
    for (let r = 1; r < rows - 1; r += 1) {
      for (let i = r * cols + 1, end = i + cols - 2; i < end; i += 1) divergence[i] = (u[i + 1] - u[i - 1] + v[i + cols] - v[i - cols]) * 0.5;
    }
    // The last pressure is a good first guess. Every other sweep runs backwards, or the water would pull to one side.
    const share = RELAX / 4;
    const keep = 1 - RELAX;
    for (let k = 0; k < SWEEPS; k += 1) {
      const d = k & 1 ? -1 : 1;
      let i = d > 0 ? cols + 1 : n - cols - 2;
      for (let r = 2; r < rows; r += 1, i += 2 * d) {
        // Each cell has to wait for the one before it. Adding that one last keeps the wait short: 0.4 ms instead of 1.
        let before = p[i - d];
        for (let c = 2; c < cols; c += 1, i += d) before = p[i] = (p[i + d] + p[i - cols] + p[i + cols] - divergence[i]) * share + p[i] * keep + before * share;
      }
    }
    for (let r = 1; r < rows - 1; r += 1) {
      for (let i = r * cols + 1, end = i + cols - 2; i < end; i += 1) {
        if (solid[i]) continue;
        u[i] -= (p[i + 1] - p[i - 1]) * 0.5;
        v[i] -= (p[i + cols] - p[i - cols]) * 0.5;
      }
    }
  }
}

/**
 * The ink: thousands of specks that swim along with the water. At one cell per cube a field
 * of densities would blur into fog within two seconds; specks keep every curl sharp.
 */
class Specks {
  count = 0;
  /** Ink per cube, 1 = fresh. One layer of the wall after the other, one for each ink. */
  readonly field: Float32Array;
  /** Specks per cube as they were counted, still grainy. */
  private readonly grain: Float32Array;
  /** Cubes of each ink that went down the drain. */
  readonly swallowed = [0, 0, 0];
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly life: Float32Array;
  private readonly load: Float32Array;
  private readonly ink: Uint8Array;
  private readonly lists: (Float32Array | Uint8Array)[];
  private owed = 0;
  private seed = 0;

  constructor(cells: number, room: number) {
    const list = () => new Float32Array(room);
    [this.x, this.y, this.vx, this.vy, this.life, this.load] = [list(), list(), list(), list(), list(), list()];
    this.ink = new Uint8Array(room);
    this.lists = [this.x, this.y, this.vx, this.vy, this.life, this.load, this.ink];
    this.field = new Float32Array(cells * 3);
    this.grain = new Float32Array(cells * 3);
  }

  clear() {
    this.count = 0;
    this.swallowed.fill(0);
    this.field.fill(0);
    this.grain.fill(0);
  }

  add(x: number, y: number, ink: number, load: number) {
    const k = this.count < this.x.length ? this.count++ : this.seed % this.x.length;
    this.seed += 1;
    this.x[k] = x;
    this.y[k] = y;
    this.vx[k] = this.vy[k] = 0;
    this.life[k] = LIFE * (0.85 + ((this.seed * 0.618034) % 1) * 0.3);
    this.load[k] = load;
    this.ink[k] = ink;
  }

  private remove(k: number) {
    const last = (this.count -= 1);
    for (const list of this.lists) list[k] = list[last];
  }

  /** Pushes everything outwards to make room for `area` cubes of ink, exactly as in paper marbling. A negative area is a drain. */
  part(cx: number, cy: number, area: number) {
    const { x, y } = this;
    const grow = area / Math.PI;
    for (let k = 0; k < this.count; k += 1) {
      const dx = x[k] - cx;
      const dy = y[k] - cy;
      const s = 1 + grow / (dx * dx + dy * dy + 0.001);
      if (s <= 0) {
        this.swallowed[this.ink[k]] += 1 / DENSE;
        this.remove(k);
        k -= 1;
        continue;
      }
      const q = Math.sqrt(s);
      x[k] = cx + dx * q;
      y[k] = cy + dy * q;
    }
  }

  pour(cx: number, cy: number, area: number, ink: number, load: number) {
    this.part(cx, cy, area);
    const radius = Math.sqrt(area / Math.PI);
    for (this.owed += area * DENSE; this.owed >= 1; this.owed -= 1) {
      // Evenly spread instead of random: no lumps, no holes.
      const angle = TAU * ((this.seed * 0.7548777) % 1);
      const d = radius * Math.sqrt((this.seed * 0.5698403) % 1);
      this.add(cx + Math.cos(angle) * d, cy + Math.sin(angle) * d, ink, load);
    }
  }

  /** Moves every speck and counts how much ink lies on each cube. `shown` is what the cubes look like right now. */
  carry({ u, v, n, cols, rows, solid }: Water, shown: Uint8Array, dt: number) {
    const { x, y, vx, vy, life, load, ink, field, grain } = this;
    const keep = Math.exp(-dt * 24);
    const share = (1 - keep) / DENSE;
    for (let i = 0; i < grain.length; i += 1) grain[i] = grain[i] < 0.001 ? 0 : grain[i] * keep;
    // The fuller the wall, the faster it fades: there is always paper left.
    const age = dt * (1 + 5 * smooth(0.6, 1, this.count / x.length));
    const [right, bottom] = [cols - 2.01, rows - 2.01];
    for (let k = 0; k < this.count; k += 1) {
      const px = x[k] < 1 ? 1 : x[k] > right ? right : x[k];
      const py = y[k] < 1 ? 1 : y[k] > bottom ? bottom : y[k];
      const c = px | 0;
      const r = py | 0;
      const i = r * cols + c;
      const f = ink[k] * n + i;
      // Thin ink dries first, even sooner where another ink or the paper hides it. That keeps the shapes large and clean.
      life[k] -= solid[i] || (shown[i] + 1) >> 1 !== ink[k] + 1 ? age * 8 : field[f] < 0.6 ? age * 2.5 : age;
      if (life[k] <= 0) {
        this.remove(k);
        k -= 1;
        continue;
      }
      const fx = px - c;
      const fy = py - r;
      const a = (1 - fx) * (1 - fy);
      const b = fx * (1 - fy);
      const d = (1 - fx) * fy;
      const e = fx * fy;
      const su = u[i] * a + u[i + 1] * b + u[i + cols] * d + u[i + cols + 1] * e;
      const sv = v[i] * a + v[i + 1] * b + v[i + cols] * d + v[i + cols + 1] * e;
      // Looking back one step keeps specks on their orbit; otherwise every whirl would fling them out.
      x[k] = px + (1.5 * su - 0.5 * vx[k]) * dt;
      y[k] = py + (1.5 * sv - 0.5 * vy[k]) * dt;
      vx[k] = su;
      vy[k] = sv;
      const w = load[k] * (life[k] < 4 ? life[k] * 0.25 : 1) * share;
      grain[f] += a * w;
      grain[f + 1] += b * w;
      grain[f + cols] += d * w;
      grain[f + cols + 1] += e * w;
    }
    // Every cube asks the eight around it. That closes pinholes, drops single cubes and sorts out where inks have mixed.
    let left = 0;
    let here = 0;
    for (let i = cols; i < grain.length - cols; i += 1) {
      const right = grain[i + 1 - cols] + 2 * grain[i + 1] + grain[i + 1 + cols];
      field[i] = (left + 2 * here + right) / 16;
      left = here;
      here = right;
    }
  }
}

/** A drop in the air; it bursts where it hits the wall. */
type Drop = { x: number; y: number; z: number; vx: number; vy: number; vz: number; ink: number; area: number };

/** Ink that squirts into the water. One ray makes a mushroom, several make a flower, none just a growing blot. */
type Jet = { x: number; y: number; angle: number; rays: number; ink: number; area: number; time: number; age: number };

export class Ink implements Scene {
  readonly back = hex(theme.back);
  private water = new Water(3, 3);
  private specks = new Specks(1, 1);
  /** What each cube shows: 0 paper, then the entries of PAINTS. */
  private shown = new Uint8Array(0);
  /** 0 right next to text, 1 a few cubes away: nothing towers over a text block. */
  private calm = new Float32Array(0);
  private drops: Drop[] = [];
  private jets: Jet[] = [];
  /** Size of everything relative to a laptop, so a phone gets the same picture with fewer cubes. */
  private unit = 1;
  private dice = 0;
  private thrown = 0;
  private nextDrop = 0;
  private owed = 0;
  private seen = -9;
  private away = false;
  /** The ink on the visitor's brush, how much of it is left, and how the brush moved last. */
  private pen = 0;
  private wet = 0;
  private last = { vx: 0, vy: 0 };
  /** How far the visitor has turned in circles lately, in radians, and the whirlpool that comes of it. */
  private spun = 0;
  private whirl = { x: 0, y: 0, spin: 1, power: 0, age: 0 };

  build(frame: Frame) {
    const { n, cols, rows } = frame.grid;
    // A few pixels more or less must not wash the ink away.
    if (this.water.n !== n || this.water.cols !== cols) {
      this.water = new Water(cols, rows);
      this.specks = new Specks(n, Math.round(n * 1.9));
      this.shown = new Uint8Array(n);
      this.calm = new Float32Array(n);
      this.away = false;
      this.seen = -9;
    }
    this.survey(frame);
  }

  /** Finds the rocks: the navigation and the text as it lies once the section is pinned. */
  private survey(frame: Frame) {
    const { grid, root } = frame;
    const { cols, rows, cell } = grid;
    const { solid } = this.water;
    const area = areaCells(frame);
    this.unit = clamp(Math.min(area.cols, area.rows) / 58, 0.46, 1.3);
    const { top } = (root.querySelector("[data-stage]") ?? root).getBoundingClientRect();
    solid.fill(0);
    this.calm.fill(1);
    for (const el of document.querySelectorAll("[data-block]")) {
      const own = root.contains(el);
      const box = el.getBoundingClientRect();
      if (!box.width || (!own && el.closest("[data-scene]"))) continue;
      const shift = own ? top : 0;
      const [c0, c1, r0, r1] = [box.left, box.right, box.top - shift, box.bottom - shift].map((v) => Math.round(v / cell) + MARGIN);
      for (let r = Math.max(0, r0 - 5); r < Math.min(rows, r1 + 5); r += 1) {
        for (let c = Math.max(0, c0 - 5); c < Math.min(cols, c1 + 5); c += 1) {
          const gap = Math.max(c0 - c, c - c1 + 1, r0 - r, r - r1 + 1);
          const i = r * cols + c;
          if (gap < 2) solid[i] = 1;
          this.calm[i] = Math.min(this.calm[i], smooth(0, 4.5, gap));
        }
        // No ink in the crack between a block and the edge of the screen: it would never find its way out.
        if (r < r0 - 1 || r > r1) continue;
        if (c0 < MARGIN + 4) solid.fill(1, r * cols, r * cols + c0);
        if (c1 > cols - MARGIN - 4) solid.fill(1, r * cols + c1, (r + 1) * cols);
      }
    }
  }

  private begin(frame: Frame) {
    this.survey(frame);
    for (const field of [this.water.u, this.water.v, this.water.p, this.shown]) field.fill(0);
    this.specks.clear();
    this.drops = [];
    this.jets = [];
    this.dice = this.thrown = this.nextDrop = this.spun = this.whirl.power = this.whirl.age = 0;
  }

  private roll() {
    return hash((this.dice += 1), 7);
  }

  frame(frame: Frame) {
    const { time, dt, presence } = frame;
    const away = presence < 0.04 || Math.abs(time - this.seen) > 0.6;
    if (away && !this.away) this.begin(frame);
    this.away = away;
    this.seen = time;
    // One step of the simulation per frame at most, and never more than sixty a second.
    this.owed += dt;
    if (!away && this.owed > 0.0155) {
      this.live(frame, Math.min(this.owed, 0.034));
      this.owed = 0;
    }
    this.paint(frame);
    this.paintWhirl(frame);
    this.paintBrush(frame);
    this.paintDrops(frame);
  }

  private live(frame: Frame, dt: number) {
    const { time, presence, speaking } = frame;
    if (presence > 0.35 && time > this.nextDrop && !speaking && this.whirl.power < 0.3) {
      // Three at once to begin with, then one every two or three seconds.
      this.nextDrop = time + (this.thrown < 2 ? 0.25 : (this.unit < 0.7 ? 2.8 : 2.1) + this.roll() * 0.6);
      this.hurl(frame);
    }
    this.stir(frame, dt);
    this.churn(frame, dt);
    this.drops = this.drops.filter((drop) => this.fall(frame, drop, dt));
    this.jets = this.jets.filter((jet) => this.squirt(jet, dt));
    this.water.step(dt, time, this.unit);
    this.specks.carry(this.water, this.shown, dt);
  }

  // --- drops ------------------------------------------------------------------------

  /** Throws a drop at a spot with a lot of bare paper behind it. */
  private hurl(frame: Frame) {
    const { unit, water, specks } = this;
    const { field } = specks;
    const { col, row, cols, rows } = areaCells(frame);
    const others = [...this.drops, ...this.jets];
    let best = { x: col + cols / 2, y: row + rows / 2, angle: 0 };
    let most = -1e9;
    for (let k = 0; k < 90; k += 1) {
      const [x, y, angle] = [col + this.roll() * cols, row + this.roll() * rows, this.roll() * TAU];
      const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
      let score = this.roll() * 5;
      for (let s = -6; s <= 36; s += 6) {
        for (let side = -9; side <= 9; side += 9) {
          const c = Math.round(x + (dx * s - dy * side) * unit);
          const r = Math.round(y + (dy * s + dx * side) * unit);
          const i = r * water.cols + c;
          if (c < col || r < row || c >= col + cols || r >= row + rows || water.solid[i]) score -= 2.5;
          else score += 1 - field[i] - field[i + water.n] - field[i + water.n * 2];
        }
      }
      for (const other of others) score -= Math.max(0, 14 - Math.hypot(other.x - x, other.y - y) / unit / 2.4);
      if (score <= most) continue;
      most = score;
      best = { x, y, angle };
    }
    const [speed, seconds] = [24 * unit, 0.55];
    const [vx, vy] = [Math.cos(best.angle) * speed, Math.sin(best.angle) * speed];
    this.drops.push({ x: best.x - vx * seconds, y: best.y - vy * seconds, z: 30 * unit, vx, vy, vz: (-30 * unit) / seconds + (GRAVITY * seconds) / 2, ink: this.thrown % 3, area: 420 * unit * unit });
    this.thrown += 1;
  }

  /** Lets a drop fly. Where it hits the wall, its momentum carries the ink on. */
  private fall(frame: Frame, drop: Drop, dt: number) {
    drop.vz -= GRAVITY * dt;
    drop.x += drop.vx * dt;
    drop.y += drop.vy * dt;
    drop.z += drop.vz * dt;
    if (drop.z > 0 || drop.vz > 0) return true;
    const { grid, sound } = frame;
    this.jets.push({ x: drop.x, y: drop.y, angle: Math.atan2(drop.vy, drop.vx), rays: 1, ink: drop.ink, area: drop.area, time: 0.85, age: 0 });
    frame.shock(grid.screenX(drop.x), grid.screenY(drop.y), 0.32);
    sound.note(3 + drop.ink * 3 + Math.round((1 - drop.y / grid.rows) * 5), 0.14);
    return false;
  }

  private squirt(jet: Jet, dt: number) {
    const { water, specks, unit } = this;
    const from = Math.max(0, jet.age / jet.time);
    const to = clamp((jet.age += dt) / jet.time, 0, 1);
    // A flower opens with a bang, a mushroom keeps growing.
    const ease = (t: number) => (jet.rays === 1 ? t : 1 - (1 - t) * (1 - t));
    const size = Math.sqrt(jet.area);
    const speed = (jet.rays > 1 ? 58 : 50) * unit * (0.4 + (0.6 * size) / (19 * unit)) * (1 - 0.35 * from);
    const nozzle = size * (jet.rays > 1 ? 0.2 : 0.27);
    const out = jet.rays > 1 ? size * 0.5 * Math.sqrt(ease(to)) : 0;
    for (let k = 0; k < jet.rays; k += 1) {
      const angle = jet.angle + (k / jet.rays) * TAU;
      const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
      water.drag(jet.x + dx * out, jet.y + dy * out, dx * speed, dy * speed, nozzle * 1.7, 0.6);
    }
    specks.pour(jet.x, jet.y, jet.area * (ease(to) - ease(from)), jet.ink, from > 0.6 ? RICH : 1);
    if (jet.rays === 1) {
      jet.x += Math.cos(jet.angle) * speed * 0.22 * dt;
      jet.y += Math.sin(jet.angle) * speed * 0.22 * dt;
    }
    return to < 1;
  }

  /** A fresh drop that bursts into a flower, in the next ink. */
  tap(frame: Frame, x: number, y: number) {
    const { grid, sound, time } = frame;
    const { pen } = this;
    // On a phone a flower needs fewer and thicker petals to be one.
    const small = this.unit < 0.7;
    const unit = Math.max(this.unit, 0.62);
    const [cx, cy] = [x / grid.cell + MARGIN - 0.5, y / grid.cell + MARGIN - 0.5];
    this.jets.push({ x: cx, y: cy, angle: this.roll() * TAU, rays: small ? 4 : 5, ink: pen, area: 300 * unit * unit, time: 0.3, age: 0 });
    this.splash(frame, cx, cy, 6 * unit, 5);
    frame.shock(x, y, 0.9);
    sound.note(5 + pen * 2, 0.34);
    this.pen = (pen + 1) % 3;
    this.wet = 1;
    this.nextDrop = Math.max(this.nextDrop, time + 2.6);
  }

  /** Tears cubes out of the wall. */
  private splash({ grid, layers }: Frame, x: number, y: number, radius: number, force: number) {
    for (let i = 0; i < grid.n; i += 1) {
      const d = Math.hypot((i % grid.cols) - x, ((i / grid.cols) | 0) - y) / radius;
      // Never what belongs to a text block or to the next section.
      if (d > 1 || grid.color[i] !== layers.color[i] || this.roll() > 0.6) continue;
      grid.burstV[i] = force * (1.2 - d) * (0.6 + this.roll());
    }
  }

  // --- the visitor --------------------------------------------------------------------

  /** The pointer drags the water along and, when it is fast, paints with whatever ink is left on it. */
  private stir({ grid, pointer }: Frame, dt: number) {
    const { water, specks, unit, last } = this;
    const { cell } = grid;
    const [vx, vy] = [pointer.vx / cell, pointer.vy / cell];
    const speed = Math.hypot(vx, vy);
    this.wet = Math.min(1, this.wet + dt * 0.3);
    this.spun *= Math.exp(-dt * 0.4);
    if (pointer.presence < 0.2 || pointer.busy || speed < 3) return;
    const x = pointer.x / cell + MARGIN - 0.5;
    const y = pointer.y / cell + MARGIN - 0.5;
    const cap = Math.min(1, 120 / speed);
    water.drag(x, y, vx * cap, vy * cap, 4 + 5 * unit, Math.min(0.9, speed / 30));
    // One dip of ink lasts for a stroke across half the wall.
    const width = 2 + 3.4 * unit;
    const paint = speed * dt * width * Math.min(1, this.wet * 3) * smooth(14, 50, speed) * DENSE;
    this.wet -= paint / (260 * unit * DENSE);
    for (let k = 0; k < paint; k += 1) {
      const back = this.roll() * dt;
      specks.add(x - vx * back + (this.roll() - 0.5) * width, y - vy * back + (this.roll() - 0.5) * width, this.pen, 1.25);
    }
    if (speed > 12) this.spun += Math.atan2(last.vx * vy - last.vy * vx, last.vx * vx + last.vy * vy);
    last.vx = vx;
    last.vy = vy;
    // The eye of a whirl is where the circles have their middle.
    const { whirl } = this;
    if (whirl.age) return;
    const k = 1 - Math.exp(-dt * (whirl.power ? 3 : 6));
    whirl.x += (x - whirl.x) * k;
    whirl.y += (y - whirl.y) * k;
  }

  /** Stirring in circles digs a whirlpool. Once it is deep enough it swallows the ink all by itself, and then it chokes on it. */
  private churn(frame: Frame, dt: number) {
    const { whirl, water, specks, unit } = this;
    const { solid, cols, rows } = water;
    if (!whirl.age) {
      const turns = Math.abs(this.spun) / TAU;
      whirl.power = clamp(whirl.power + (turns > 1.1 ? 0.75 : -0.6) * dt, 0, 1);
      if (turns > 1.1) whirl.spin = Math.sign(this.spun);
    }
    if (whirl.power <= 0) return;
    if (whirl.power >= 1) whirl.age += dt;
    const radius = 20 * unit;
    for (let r = Math.max(1, Math.ceil(whirl.y - radius)); r <= Math.min(rows - 2, whirl.y + radius); r += 1) {
      for (let c = Math.max(1, Math.ceil(whirl.x - radius)); c <= Math.min(cols - 2, whirl.x + radius); c += 1) {
        const i = r * cols + c;
        const dx = c - whirl.x;
        const dy = r - whirl.y;
        const d = Math.hypot(dx, dy) / radius;
        if (d >= 1 || solid[i]) continue;
        const speed = (whirl.spin * 74 * unit * (1 - d)) / (d * radius + 1.5 * unit);
        const grip = 0.16 * whirl.power;
        water.u[i] += (-dy * speed - water.u[i]) * grip;
        water.v[i] += (dx * speed - water.v[i]) * grip;
      }
    }
    specks.part(whirl.x, whirl.y, -250 * unit * unit * whirl.power * dt);
    if (whirl.age > 2.4) this.erupt(frame);
  }

  /** Everything comes out again: as a flower with a ring of every ink, and as drops that rain down all around. */
  private erupt(frame: Frame) {
    const { grid, sound, time } = frame;
    const { whirl, unit, specks, water } = this;
    const { x, y } = whirl;
    const angle = this.roll() * TAU;
    // The whirl stops dead, or it would tear the flower apart.
    for (let k = 0; k < 3; k += 1) water.drag(x, y, 0, 0, 30 * unit, 1);
    [0, 1, 2].forEach((ink) => {
      const area = clamp(specks.swallowed[ink], 150 * unit * unit, 210 * unit * unit);
      this.jets.push({ x, y, angle, rays: ink ? 0 : 6, ink, area, time: 0.35, age: -0.16 * ink });
    });
    specks.swallowed.fill(0);
    for (let k = 0; k < 7; k += 1) {
      const angle = ((k + this.roll()) / 7) * TAU;
      const seconds = 0.8 + this.roll() * 0.7;
      const far = (16 + this.roll() * 16) * unit;
      const [tx, ty] = [clamp(x + Math.cos(angle) * far, MARGIN + 2, grid.cols - MARGIN - 3), clamp(y + Math.sin(angle) * far, MARGIN + 2, grid.rows - MARGIN - 3)];
      if (water.solid[Math.round(ty) * grid.cols + Math.round(tx)]) continue;
      this.drops.push({ x, y, z: 0, vx: (tx - x) / seconds, vy: (ty - y) / seconds, vz: (GRAVITY * seconds) / 2, ink: k % 3, area: 70 * unit * unit });
    }
    this.splash(frame, x, y, 11 * unit, 8);
    frame.shock(grid.screenX(x), grid.screenY(y), 1.9);
    sound.note(12, 0.35);
    whirl.power = whirl.age = this.spun = 0;
    this.nextDrop = time + 5;
  }

  // --- painting -----------------------------------------------------------------------

  private paint({ grid, layers }: Frame) {
    const { n, cell, random } = grid;
    const { shown, calm } = this;
    const { field } = this.specks;
    const { u, v, p } = this.water;
    for (let i = 0; i < n; i += 1) {
      const a = field[i];
      const b = field[i + n];
      const c = field[i + n + n];
      let now = shown[i];
      let height = random[i] * 0.3;
      if (now || a + b + c > BODY.on) {
        // The ink that is there already has to be beaten clearly.
        const own = (now - 1) >> 1;
        const wa = own === 0 ? a * 1.4 : a;
        const wb = own === 1 ? b * 1.4 : b;
        const wc = own === 2 ? c * 1.4 : c;
        const ink = wa >= wb && wa >= wc ? 0 : wb >= wc ? 1 : 2;
        const d = ink === 0 ? a : ink === 1 ? b : c;
        const core = d > (now && !(now & 1) ? CORE.off : CORE.on);
        const next = d < (now ? BODY.off : BODY.on) ? 0 : 1 + ink * 2 + (core ? 1 : 0);
        if (next !== now) {
          // Cubes roll the way the water flows.
          const across = Math.abs(u[i]) > Math.abs(v[i]);
          grid.spinAxis[i] = across ? 1 : 0;
          grid.spinQuarters[i] = (across ? u[i] : v[i]) < 0 ? -1 : 1;
          grid.spinTime[i] = 0.3;
          shown[i] = now = next;
        }
        if (now) height += core ? CORE.height : BODY.height * Math.min(1, 0.4 + d * 0.6);
      }
      const swell = p[i] * 0.16;
      height += swell < -2.5 ? -2.5 : swell > 1.2 ? 1.2 : swell;
      layers.color[i] = PAINTS[now];
      layers.edge[i] = SIDES[now];
      layers.height[i] = cell * height * calm[i];
      // Every cube leans with the current, so it shows on bare paper too.
      layers.tiltX[i] = (v[i] * 0.45) / (22 + Math.abs(v[i]));
      layers.tiltY[i] = (u[i] * 0.45) / (22 + Math.abs(u[i]));
    }
    layers.glow.fill(0);
  }

  /** Pulls the wall down into a funnel, step by step, with a black drain at the bottom. */
  private paintWhirl({ grid, layers, time }: Frame) {
    const { whirl, unit, calm } = this;
    if (whirl.power <= 0) return;
    const { cols, rows, cell } = grid;
    const radius = 19 * unit;
    for (let r = Math.max(0, Math.ceil(whirl.y - radius)); r <= Math.min(rows - 1, whirl.y + radius); r += 1) {
      for (let c = Math.max(0, Math.ceil(whirl.x - radius)); c <= Math.min(cols - 1, whirl.x + radius); c += 1) {
        const dx = c - whirl.x;
        const dy = r - whirl.y;
        const d = Math.hypot(dx, dy) / radius;
        if (d >= 1) continue;
        const i = r * cols + c;
        const arm = Math.sin(Math.atan2(dy, dx) * 2 + whirl.spin * (Math.log(d + 0.05) * 5 - time * 9));
        const depth = whirl.power * (Math.round((1 - d) ** 1.7 * 9) + (arm > 0 ? 0 : 1.1 * (1 - d)));
        layers.height[i] -= cell * depth * calm[i];
        if (d * radius > 2.2 * unit * whirl.power) continue;
        layers.color[i] = layers.edge[i] = PAINTS[6];
      }
    }
  }

  /** The tip of the visitor's brush shows which ink the next click will drop. */
  private paintBrush({ grid, layers, pointer }: Frame) {
    if (pointer.presence < 0.4 || pointer.busy) return;
    const at = grid.at(pointer.x, pointer.y);
    for (let k = 0; k < 9; k += 1) {
      const i = at + ((k % 3) - 1) + (((k / 3) | 0) - 1) * grid.cols;
      if ((k & 1) === 0 && k !== 4) continue;
      layers.color[i] = PAINTS[this.pen * 2 + 1];
      layers.edge[i] = SIDES[this.pen * 2 + 1];
      layers.height[i] += grid.cell * 0.8;
      grid.spinTime[i] = 0.18;
    }
  }

  private paintDrops({ grid, balls, width, height, root }: Frame) {
    const { cell } = grid;
    const { top, bottom } = root.getBoundingClientRect();
    for (const drop of this.drops) {
      const y = grid.screenY(drop.y);
      const k = balls.count;
      // Only over the part of the wall that belongs to this section.
      if (y < top || y > bottom || k * 4 >= balls.data.length) continue;
      const radius = Math.sqrt(drop.area) * 0.15;
      balls.data.set([grid.screenX(drop.x) - width / 2, height / 2 - y, (drop.z + radius) * cell, radius * cell], k * 4);
      balls.color.set(WET[drop.ink], k * 3);
      balls.count += 1;
    }
  }
}
