import { themes } from "../../content/themes";
import { hex, type Packed } from "../color";
import { MARGIN, type Grid } from "../grid";
import { roomFor } from "../lettering";
import { clamp, hash, lerp, smooth } from "../math";
import type { Frame, Scene } from "../scene";
import { rest } from "./plain";

const theme = themes.marble;
const SKY = hex(theme.base);
const HOLE = hex(theme.well);

type Coat = { paint: Packed; side: Packed };
const RAMP: Coat = { paint: hex(theme.b), side: hex(theme.well) };
const PEG: Coat = { paint: hex(theme.wellInk), side: hex("#8A7A5C") };
const BUMPER: Coat = { paint: hex(theme.a), side: hex(theme.plateSide) };
/** Whatever a marble hits turns over to this and back. */
const LIT: Coat = { paint: hex(theme.c), side: hex(theme.keySide) };

/** What a marble is made of: the paint it splashes on the wall and the colour of its glass. Yellow is left to the golden one. */
type Glass = { coat: Coat; tint: number[] };
const GLASS: Glass[] = [BUMPER, PEG, RAMP].map((coat) => ({ coat, tint: [0, 8, 16].map((shift) => ((coat.paint >>> shift) & 255) / 255) }));
/** The rare one. All it touches turns to gold, and once it is home the machine pays out. */
const GOLD: Glass = { coat: LIT, tint: [1.3, 0.8, 0.08] };
const LUCKY_CLICK = 5;
const LUCKY_SHOT = 22;
/** How many seconds a pay-out rains marbles. */
const PARTY = 1.8;

// Lengths are in cubes, times in seconds. Gravity pulls down the wall, and harder into it.
const GRAVITY = 70;
const PULL = 150;
const STEP = 1 / 240;
/** How far the parts stand out of the wall, and how deep the barrel is. */
const RISE = 3;
const DEPTH = 3.5;
const WHEEL_TURN = 0.2;

type Spot = { x: number; y: number };
type Box = { x0: number; y0: number; x1: number; y1: number };
/** Something marbles bounce off: a box, or a disc with a radius. `kick` is the speed with which it throws them back. */
type Obstacle = Box & { round: number; kick: number };

type Part = Obstacle & {
  coat: Coat;
  /** Which way marbles roll on it: -1 left, 1 right, 0 towards the barrel. */
  way: number;
  note: number;
  /** Its cubes. Text blocks have none: they are in the way, but the wall moves them. */
  cells: number[];
  /** The last hit: when, where, and until when the part stays lit. */
  at: number;
  hx: number;
  hy: number;
  until: number;
};

type Stairs = { x: number; y: number; steps: number; long: number; thick: number; way: number; note: number; climb: number; lead?: number };

type Ball = Spot & {
  /** Distance of its centre from the wall. */
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  glass: Glass;
  /** How far the paint splashes when it lands. */
  splash: number;
  /** Seconds since it fell into the barrel, 0 while it is in play. */
  caught: number;
  /** Where it was when it last got anywhere, and how long ago that is. */
  ax: number;
  ay: number;
  still: number;
};

type Ring = Spot & { coat: Coat; radius: number; reach: number };

/** Middle of the cube at this place. */
const mid = (v: number) => Math.floor(v) + 0.5;

/** Visits every cube within reach of a spot and tells how far away its middle is. */
function around({ cols, rows }: Grid, { x, y }: Spot, reach: number, visit: (i: number, d: number) => void) {
  for (let r = Math.max(0, Math.floor(y - reach)); r < Math.min(rows, y + reach); r += 1) {
    for (let c = Math.max(0, Math.floor(x - reach)); c < Math.min(cols, x + reach); c += 1) {
      const d = Math.hypot(c + 0.5 - x, r + 0.5 - y);
      if (d <= reach) visit(r * cols + c, d);
    }
  }
}

/** Kicks the cubes around a spot, but never those that show a text block or the next section. */
function stir({ grid, layers }: Frame, at: Spot, reach: number, force: (d: number) => number) {
  around(grid, at, reach, (i, d) => {
    if (grid.color[i] === layers.color[i]) grid.heightV[i] += grid.cell * force(d);
  });
}

/** One cube of a typed letter. */
const brick: Obstacle = { x0: 0, y0: 0, x1: 0, y1: 0, round: 0, kick: 0 };
/** The last contact: how much it pointed up, and the speed of the impact. */
const hit = { up: 0, speed: 0 };

/** Pushes a marble out of an obstacle and lets it bounce. False if they do not touch. */
function bounce(m: Ball, { x0, y0, x1, y1, round, kick }: Obstacle) {
  if (m.x + m.size < x0 || m.x - m.size > x1 || m.y + m.size < y0 || m.y - m.size > y1) return false;
  let x = m.x - (round ? (x0 + x1) / 2 : clamp(m.x, x0, x1));
  let y = m.y - (round ? (y0 + y1) / 2 : clamp(m.y, y0, y1));
  let gap = Math.hypot(x, y);
  if (gap >= round + m.size) return false;
  if (gap) {
    x /= gap;
    y /= gap;
    gap -= round;
  } else {
    // Its centre is inside: leave by the nearest side.
    const dx = m.x * 2 < x0 + x1 ? x0 - m.x : x1 - m.x;
    const dy = m.y * 2 < y0 + y1 ? y0 - m.y : y1 - m.y;
    gap = -Math.min(Math.abs(dx), Math.abs(dy));
    x = Math.abs(dx) < Math.abs(dy) ? Math.sign(dx) : 0;
    y = x ? 0 : Math.sign(dy) || -1;
  }
  const out = Math.min(m.size - gap, 0.2);
  m.x += x * out;
  m.y += y * out;
  hit.up = -y;
  hit.speed = Math.max(0, -(m.vx * x + m.vy * y));
  if (!hit.speed) return true;
  const back = kick ? Math.max(kick, hit.speed * 0.5) : hit.speed > 5 ? hit.speed * 0.36 : 0;
  m.vx += x * (hit.speed + back);
  m.vy += y * (hit.speed + back);
  return true;
}

/** Moves a marble a little to one side and gives it a push in the same direction. */
function shove(m: Ball, x: number, y: number, z: number, way: number, speed: number) {
  m.x += x * way;
  m.y += y * way;
  m.z += z * way;
  m.vx += x * speed;
  m.vy += y * speed;
  m.vz += z * speed;
}

/** Has it just been shot? Then it passes through everything, or it would never get anywhere. */
const isShot = (m: Ball) => m.vz > 46;

/** Lets two marbles bounce off each other; the heavier one gives way less. */
function collide(a: Ball, b: Ball) {
  const reach = a.size + b.size;
  const x = a.x - b.x;
  const y = a.y - b.y;
  const z = a.z - b.z;
  if (Math.abs(x) > reach || Math.abs(y) > reach || Math.abs(z) > reach || a.caught || b.caught || isShot(a) || isShot(b)) return;
  const d = Math.hypot(x, y, z) || 1;
  if (d >= reach) return;
  const out = Math.min(0.2, reach - d);
  const speed = 1.75 * Math.max(0, ((b.vx - a.vx) * x + (b.vy - a.vy) * y + (b.vz - a.vz) * z) / d);
  const share = b.size ** 3 / (a.size ** 3 + b.size ** 3) / d;
  shove(a, x * share, y * share, z * share, out, speed);
  shove(b, x * (share - 1 / d), y * (share - 1 / d), z * (share - 1 / d), out, speed);
}

/** A marble run made of the wall itself. The barrel at its end shoots every marble back to the start. */
export class Marble implements Scene {
  readonly back = hex(theme.back);
  private now = 0;
  private debt = 0;
  private dice = 0;
  /** Seconds the pointer has been held down on the bare wall. */
  private held = 0;

  private grid: Grid | null = null;
  /** The text blocks the track runs around: left, top, right and bottom side. */
  private texts: number[][] = [];
  /** Edges of the screen. */
  private edge = { left: 0, right: 0, bottom: 0 };
  private parts: Part[] = [];
  private wheel = { x: 0, y: 0, arm: 0, cells: [[], []] as number[][], angle: 0, from: 0, at: -9, way: 1 };
  /** `rim` is the outer radius of its ring. */
  private barrel = { x: 0, y: 0, r: 0, rim: 0 };
  /** Where shots come down. */
  private targets: Spot[] = [];

  private marbles: Ball[] = [];
  private waiting: Ball[] = [];
  /** Radius of a marble, and how many are in play while nobody touches anything. */
  private size = 1.5;
  private crew = 8;
  private made = 0;
  private clicks = 0;
  private lastClick = -99;
  private shots = 0;
  private nextShot = 0;
  private lastNote = 0;
  /** When the last pay-out began, and how many parts have played in its run. */
  private party = -99;
  private run = Infinity;

  /** How deep marbles have pressed each cube into the wall, and until when it stays golden. */
  private press = new Float32Array(0);
  private gilt = new Float32Array(0);
  private rings: Ring[] = [];

  build(frame: Frame) {
    this.lay(frame);
  }

  // --- the track --------------------------------------------------------------------

  /** Looks where the text stands and builds the track around it, unless all is as it was. */
  private lay({ grid, root }: Frame) {
    const { cell, viewCols, n } = grid;
    const stage = (root.querySelector("[data-stage]") ?? root).getBoundingClientRect();
    const texts = Array.from(root.querySelectorAll("[data-block]"), (el) => {
      const box = el.getBoundingClientRect();
      return [box.left, box.top - stage.top, box.right, box.bottom - stage.top].map((v) => v / cell + MARGIN);
    });
    if (grid === this.grid && texts.every((box, k) => box.every((v, side) => Math.abs(v - this.texts[k][side]) < 0.5))) return;
    this.grid = grid;
    this.texts = texts;
    this.press = new Float32Array(n);
    this.gilt = new Float32Array(n);
    this.parts = [];
    this.marbles = [];
    this.waiting = [];
    this.rings = [];
    this.run = Infinity;
    this.wheel.arm = 0;
    this.edge = { left: MARGIN, right: MARGIN + viewCols, bottom: MARGIN + stage.height / cell };
    for (const [x0, y0, x1, y1] of texts) this.add({ x0, y0, x1, y1 }, RAMP, { solid: false });
    const [title, copy] = texts;
    if (title[0] > copy[2] + 6) this.layWide(title, copy);
    else this.layTall(grid);
    this.claim(grid);
    // Start in the middle of the action, with marbles all along the way.
    const steps = this.parts.filter((p) => p.way);
    this.crew = clamp(Math.round(steps.length / 2.5), 6, 8);
    for (let k = 0; k < this.crew; k += 1) {
      const p = steps[Math.floor((k * steps.length) / this.crew)];
      const m = this.marble();
      m.x = m.ax = clamp((p.x0 + p.x1) / 2, this.edge.left + 2, this.edge.right - 2);
      m.y = m.ay = p.y0 - m.size;
      this.marbles.push(m);
    }
  }

  private add(box: Box, coat: Coat, { round = 0, way = 0, kick = 0, note = 0, solid = true } = {}) {
    this.parts.push({ ...box, round, coat, way, kick, note, cells: solid ? [0] : [], at: -9, hx: 0, hy: 0, until: -9 });
  }

  /** A staircase of long, low steps from x on. Every step is a key of a xylophone; `lead` makes the first one longer. */
  private ramp({ x, y, steps, long, thick, way, note, climb, lead = 0 }: Stairs) {
    for (let k = 0; k < steps; k += 1) {
      const near = x + way * (k ? k * long : -lead);
      const far = x + way * (k + 1) * long;
      this.add({ x0: Math.min(near, far), y0: y + k, x1: Math.max(near, far), y1: y + k + thick }, RAMP, { way, note: note + k * climb });
    }
  }

  private disc(x: number, y: number, round: number, coat: Coat, kick: number, note: number) {
    this.add({ x0: x - round, y0: y - round, x1: x + round, y1: y + round }, coat, { round, kick, note });
  }

  /** Text in two opposite corners leaves an S: left, right, and back to the barrel in the middle. */
  private layWide(title: number[], copy: number[]) {
    const { left, right, bottom } = this.edge;
    const long = bottom - MARGIN > 58 ? 5 : 6;
    const thick = 3;
    this.size = 1.5;
    const x = Math.round((copy[2] + title[0]) / 2);
    const barrel = (this.barrel = { x: x + 0.5, y: Math.round(bottom - 5) + 0.5, r: 3.6, rim: 4.9 });
    // First ramp, to the left.
    const top = MARGIN + (long === 5 ? 8 : 7);
    this.targets = [{ x: x + 1, y: top - 2.2 }];
    this.ramp({ x: x + 6, y: top, steps: long === 5 ? 6 : 5, long, thick, way: -1, note: 14, climb: -1 });
    // Second ramp, to the right, over the text and past the barrel.
    const y = Math.min(MARGIN + 23, Math.floor(copy[1] - 6 - (copy[2] - left - 4) / long));
    const steps = Math.floor((title[0] - left - 4) / long);
    this.ramp({ x: left + 4, y, steps, long, thick, way: 1, note: 5, climb: 1 });
    this.disc(left + 14, y - 6, 2, PEG, 0, 17);
    this.disc(left + 6, y - 9, 2, PEG, 0, 18);
    // Third ramp, back to the barrel.
    const last = Math.floor((right - 1 - (barrel.x + 5.5)) / long);
    const x3 = barrel.x + 5.5 + last * long;
    const y3 = Math.round(barrel.y - 5) - last + 1;
    this.ramp({ x: x3, y: y3, steps: last, long, thick, way: -1, note: 12, climb: -1 });
    // Bumpers and the wheel between the last two, high enough for marbles to roll through below.
    const surface = (at: number) => y3 + Math.floor((x3 - at) / long);
    const end = left + 4 + steps * long;
    this.disc(end + 4.5, surface(end + 4.5) - 8.5, 3.5, BUMPER, 34, 1);
    const wx = Math.round((end + right) / 2) + 2.5;
    const arm = Math.min(7, Math.floor(surface(wx) - title[3] - 7.5) / 2);
    this.wheel = { ...this.wheel, x: wx, y: mid(surface(wx) - arm - 4.5), arm };
    this.disc(right - 4.5, Math.floor(title[3]) + 6.5, 2.5, BUMPER, 34, 3);
    this.add({ x0: Math.round(copy[2]) + 1, y0: barrel.y + 0.5, x1: barrel.x - 4.5, y1: barrel.y + 3.5 }, RAMP, { way: 1, note: 4 });
  }

  /** Anywhere else: a ramp to the left, the wheel, a ramp to the right, and the barrel beside the text. */
  private layTall(grid: Grid) {
    const { cols, viewCols, viewRows, n } = grid;
    const { texts, edge } = this;
    const taken = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) {
      const c = (i % cols) + 0.5;
      const r = ((i / cols) | 0) + 0.5;
      if (texts.some(([x0, y0, x1, y1]) => c > x0 && c < x1 && r > y0 && r < y1)) taken[i] = 1;
    }
    const room = roomFor(grid, taken, 1.1);
    const small = Math.min(viewCols, viewRows) < 50;
    const [size, thick, r, rim] = small ? [1.25, 2, 2.8, 3.8] : [1.5, 3, 3.6, 4.9];
    this.size = size;
    // The largest free rectangle, up to the edge of the screen where that is close.
    const left = room.x < 5 ? edge.left : MARGIN + room.x;
    const right = room.x + room.w > viewCols - 5 ? edge.right : MARGIN + room.x + room.w;
    const top = MARGIN + room.y + 3;
    const bottom = MARGIN + room.y + room.h + 1;
    const high = bottom - top;
    const long = clamp(Math.round((right - left) / 9), 5, 7);
    // The barrel stands on the right, on top of whatever text is there, in the middle of the gap beside it.
    const floor = Math.min(edge.bottom, ...texts.filter(([x0, y0, x1]) => x0 < right && x1 > right - rim && y0 > bottom - 1).map(([, y0]) => y0));
    const by = mid(Math.min(floor - rim - 0.8, bottom + 10));
    const beside = Math.max(left, ...texts.filter(([, y0, x1, y1]) => x1 < right - rim && y0 < by + rim && y1 > by - rim).map(([, , x1]) => x1));
    const bx = mid(Math.max(right - 2 * rim, (beside + right) / 2));
    this.barrel = { x: bx, y: by, r, rim };
    // In a low rectangle there is room for one ramp only. A title right below it can replace the lower one.
    const shelf = texts.some(([x0, y0]) => x0 < left + 9 && Math.abs(y0 - bottom) < 1.5);
    const upper = high > 24 || shelf;
    const lower = high > 24 || !shelf;
    const stop = Math.floor(bx - rim - 1);
    const steps = lower ? Math.floor((stop - left) / long) : 0;
    const y = bottom - thick - steps;
    // The wheel hangs in the way of what falls off the upper ramp, with room for a marble all around it.
    const arm = clamp(Math.round(Math.min(high * 0.5, (right - left) * 0.33)) / 2, 3.5, 7);
    const wheel = { x: upper ? left + arm + 1 : lerp(left, right, 0.4), y: mid((lower ? y + 1 : bottom) - size * 2 - arm - 1.7) };
    let count = upper ? Math.floor((right - left) / long) : 0;
    for (; count > 0; count -= 1) {
      const down = wheel.y - (top + count - 1 + thick);
      const x = right - count * long - Math.max(4.5, Math.sqrt(Math.max(0, (arm + 1 + size * 2) ** 2 - down * down)));
      if (x < left + arm + 1) continue;
      wheel.x = x;
      break;
    }
    this.wheel = { ...this.wheel, x: mid(wheel.x), y: wheel.y, arm };
    this.ramp({ x: right, y: top, steps: count, long, thick, way: -1, note: 14, climb: -1, lead: MARGIN });
    if (upper) this.disc(right - count * long - 6, Math.min(top + count - 2, Math.floor(wheel.y - arm - size * 2 - 3)), 2, PEG, 0, 17);
    this.ramp({ x: stop - steps * long, y, steps, long, thick, way: 1, note: 5, climb: 1, lead: stop - steps * long - left + MARGIN });
    // A bumper on the other side, half way down.
    const round = small ? 3.5 : 4.5;
    const kx = mid(right - size * 2 - 1.2 - round);
    const ky = mid(((upper ? top + (right - kx) / long + thick : top - 3) + Math.min(lower ? bottom - thick : floor, by - rim)) / 2);
    for (let k = 1; k < 3 && right - left > 50; k += 1) {
      this.disc(mid(lerp(wheel.x + arm, kx - round, k / 3)), mid(ky + 5 - k * 4), 2.5, PEG, 0, 16 + k);
    }
    this.disc(kx, ky, round, BUMPER, 28, 1);
    // On its left half, so it throws them towards the wheel.
    const drop = { x: kx - 1.8, y: ky - round - size - 1.5 };
    const start = { x: bx, y: top - size - 0.8 };
    this.targets = upper ? [start, start, drop] : [drop];
  }

  /** Works out which cubes belong to which part. */
  private claim(grid: Grid) {
    for (const p of this.parts) {
      if (!p.cells.length) continue;
      p.cells = [];
      const at = { x: (p.x0 + p.x1) / 2, y: (p.y0 + p.y1) / 2 };
      around(grid, at, p.round || Math.hypot(p.x1 - at.x, p.y1 - at.y), (i, d) => {
        const c = (i % grid.cols) + 0.5;
        const r = ((i / grid.cols) | 0) + 0.5;
        if (p.round ? d < p.round : c > p.x0 && c < p.x1 && r > p.y0 && r < p.y1) p.cells.push(i);
      });
    }
    const { x, y, arm } = this.wheel;
    const shapes: number[][] = (this.wheel.cells = [[], []]);
    if (!arm) return;
    around(grid, this.wheel, arm + 0.6, (i) => {
      const a = (i % grid.cols) + 0.5 - x;
      const b = ((i / grid.cols) | 0) + 0.5 - y;
      if (Math.min(Math.abs(a), Math.abs(b)) < 1.4) shapes[0].push(i);
      if (Math.min(Math.abs(a + b), Math.abs(a - b)) < 1.9) shapes[1].push(i);
    });
  }

  // --- physics ----------------------------------------------------------------------

  private roll() {
    return hash((this.dice += 1), 77);
  }

  private marble(glass = GLASS[(this.made += 1) % GLASS.length]): Ball {
    const size = this.size * (glass === GOLD ? 1.3 : 1);
    return { x: 0, y: 0, z: size, vx: 0, vy: 0, vz: 0, size, glass, splash: 0, caught: 0, ax: 0, ay: 0, still: 0 };
  }

  private step(frame: Frame) {
    const { grid, pointer, speaking } = frame;
    const { cell, cols, rows } = grid;
    const { marbles, barrel, edge } = this;
    // The pointer pushes a hill out of the wall that marbles roll off. Held down, it digs a crater that pulls them in.
    const px = pointer.x / cell + MARGIN;
    const py = pointer.y / cell + MARGIN;
    const charge = clamp((this.held - 0.22) / 1.5, 0, 1);
    const reach = charge ? (6 + 16 * charge) ** 2 : 20;
    const hill = pointer.busy ? 0 : charge ? -25 * charge : 2.6 * pointer.presence * (0.55 + Math.min(1, Math.hypot(pointer.vx, pointer.vy) / 1400));
    for (const m of marbles) {
      const away = Math.hypot(barrel.x - m.x, barrel.y - m.y);
      m.vz -= PULL * STEP;
      if (m.caught) {
        // Over the rim, to the middle and down the barrel.
        m.caught += STEP;
        m.vx += ((barrel.x - m.x) * 160 - m.vx * 22) * STEP;
        m.vy += ((barrel.y - m.y) * 160 - m.vy * 22) * STEP;
      } else m.vy += GRAVITY * STEP;
      m.x += m.vx * STEP;
      m.y += m.vy * STEP;
      m.z += m.vz * STEP;
      if (m.caught) {
        if (away > barrel.r - m.size) m.z = Math.max(m.z, m.size + 0.7);
        continue;
      }
      const i = clamp(Math.floor(m.y), 0, rows - 1) * cols + clamp(Math.floor(m.x), 0, cols - 1);
      const floor = grid.level[i] / cell + m.size;
      if (m.z < floor + 0.6) {
        const dx = m.x - px;
        const dy = m.y - py;
        const slope = ((PULL * hill * 2) / reach) * Math.exp(-(dx * dx + dy * dy) / reach) * STEP;
        const drag = 1 - 3 * charge * STEP;
        m.vx = m.vx * drag + dx * slope;
        m.vy = m.vy * drag + dy * slope;
      }
      if (m.z < floor) {
        if (m.vz < -26) this.land(frame, m);
        m.z = Math.min(floor, m.z + 0.3);
        // A cube that is kicked takes the marble on it along.
        const lift = grid.heightV[i] / cell;
        m.vz = Math.max(m.vz, lift > 14 ? Math.min(46, lift * 0.6) : 0);
      }
      if (m.x < edge.left + m.size || m.x > edge.right - m.size) {
        m.x = clamp(m.x, edge.left + m.size, edge.right - m.size);
        m.vx *= -0.6;
      }
      if (away < barrel.r + 0.8 && m.z < m.size + 5 && m.vz < 9) m.caught = STEP;
      if (speaking) this.meetLetters(frame, m);
      // Marbles in flight pass over everything else.
      if (m.z - m.size < RISE - 0.5 && !isShot(m)) {
        for (const p of this.parts) if (!speaking || !p.cells.length) this.meet(frame, m, p);
        if (this.wheel.arm && !speaking) this.meetWheel(frame, m);
      }
      m.still += STEP;
      if (Math.hypot(m.x - m.ax, m.y - m.ay) > 0.7) {
        m.ax = m.x;
        m.ay = m.y;
        m.still = 0;
      } else if (m.still > 1.6) {
        // Stuck somewhere: the wall throws it back to the start.
        this.launch(frame, m, this.target(), 1);
      }
    }
    for (let a = 1; a < marbles.length; a += 1) for (let b = 0; b < a; b += 1) collide(marbles[a], marbles[b]);
  }

  private meet(frame: Frame, m: Ball, p: Part) {
    // Nothing stays lying on text: whatever comes down there is thrown back to the start.
    if (!p.cells.length && m.x > p.x0 && m.x < p.x1 && m.y > p.y0 && m.y < p.y1) return this.launch(frame, m, this.target(), 1);
    if (!bounce(m, p)) return;
    if (hit.speed > 5 && p.cells.length) this.strike(frame, p, m);
    // Rolling: downhill with a little friction, so every ramp has its own steady speed.
    if (hit.up > 0.7 && !p.kick) m.vx += ((p.way || Math.sign(this.barrel.x - m.x)) * 20 - m.vx * 1.25) * STEP;
  }

  /** Four arms that snap on by an eighth of a turn whenever something falls on them. */
  private meetWheel(frame: Frame, m: Ball) {
    const { wheel } = this;
    const x = m.x - wheel.x;
    const y = m.y - wheel.y;
    const reach = m.size + 1.4;
    if (Math.hypot(x, y) > wheel.arm + reach) return;
    const t = clamp((this.now - wheel.at) / WHEEL_TURN, 0, 1);
    const spin = t < 1 ? (wheel.way * Math.PI) / 4 / WHEEL_TURN : 0;
    const angle = lerp(wheel.from, wheel.angle, t);
    for (let k = 0; k < 2; k += 1) {
      const ux = Math.cos(angle + (k * Math.PI) / 2);
      const uy = Math.sin(angle + (k * Math.PI) / 2);
      // The nearest point on this pair of arms.
      const s = clamp(x * ux + y * uy, -wheel.arm, wheel.arm);
      const d = Math.hypot(x - ux * s, y - uy * s) || 1;
      if (d > reach) continue;
      const nx = (x - ux * s) / d;
      const ny = (y - uy * s) / d;
      const out = Math.min(0.2, reach - d);
      m.x += nx * out;
      m.y += ny * out;
      const speed = -((m.vx + spin * uy * s) * nx + (m.vy - spin * ux * s) * ny);
      if (speed <= 0) continue;
      m.vx += nx * speed * 1.4;
      m.vy += ny * speed * 1.4;
      if (this.now - wheel.at < WHEEL_TURN + 0.08) continue;
      wheel.way = uy * s * nx - ux * s * ny > 0 ? 1 : -1;
      wheel.from = wheel.angle;
      wheel.angle += (wheel.way * Math.PI) / 4;
      wheel.at = this.now;
      this.sing(frame, wheel.way > 0 ? 17 : 16, 0.2);
    }
  }

  /** Typed letters get the wall for themselves. The machine folds away, and marbles bounce off the letters instead. */
  private meetLetters(frame: Frame, m: Ball) {
    const { grid } = frame;
    around(grid, m, m.size + 0.7, (i) => {
      if (grid.level[i] < 3.4 * grid.cell) return;
      brick.x1 = (brick.x0 = i % grid.cols) + 1;
      brick.y1 = (brick.y0 = (i / grid.cols) | 0) + 1;
      if (!bounce(m, brick) || hit.speed < 5) return;
      grid.heightV[i] -= grid.cell * 40;
      this.sing(frame, 5 + (brick.x0 % 10), 0.2);
    });
  }

  // --- what a hit does --------------------------------------------------------------

  private sing({ sound, presence }: Frame, step: number, gain: number) {
    if (this.now - this.lastNote < 0.085 || presence < 0.3) return;
    this.lastNote = this.now;
    sound.note(step, gain);
  }

  /** The part dips into the wall and turns over, starting where it was hit. */
  private strike(frame: Frame, p: Part, m: Ball) {
    const { grid, layers, sound } = frame;
    if (this.now > p.until) {
      p.at = this.now;
      p.hx = m.x;
      p.hy = m.y;
    }
    p.until = Math.max(p.until, this.now + (m.glass === GOLD ? 7 : 0.24));
    const depth = grid.cell * Math.min(70, 24 + hit.speed * 1.6);
    for (const i of p.cells) if (grid.color[i] === layers.color[i]) grid.heightV[i] -= depth;
    this.sing(frame, p.note, p.kick ? 0.32 : 0.2);
    if (p.kick) sound.thump(0.16);
  }

  /** A marble coming out of the air dents the wall, and one that somebody dropped splashes its paint around. */
  private land(frame: Frame, m: Ball) {
    stir(frame, m, 4.4, (d) => (d < 1.8 ? -60 : 44 * (1 - d / 5)));
    if (m.splash) this.rings.push({ x: m.x, y: m.y, coat: m.glass.coat, radius: 0, reach: m.splash });
    m.splash = 0;
    m.vz *= -0.2;
    frame.sound.thump(0.2);
    this.sing(frame, 8, 0.24);
  }

  /** Throws a marble in a high arc that comes down gently at the given place. The cubes around it jump along. */
  private launch(frame: Frame, m: Ball, { x, y }: Spot, reach: number) {
    const t = Math.max(0.75, 1.05 * Math.sqrt((2 * Math.max(0, m.y - y)) / GRAVITY));
    m.vx = (x - m.x) / t;
    m.vy = (y - m.y) / t - (GRAVITY * t) / 2;
    m.vz = (PULL * t) / 2 + 1 / t;
    m.caught = m.still = 0;
    stir(frame, m, reach + 3, (d) => (d < reach ? 90 : 20 * (reach + 3 - d)));
    frame.sound.thump(0.25);
  }

  private shoot(frame: Frame, m: Ball, to: Spot) {
    m.x = this.barrel.x;
    m.y = this.barrel.y;
    m.z = 0;
    this.launch(frame, m, to, this.barrel.r);
    this.marbles.push(m);
  }

  /** Where the next marble comes down. */
  private target(): Spot {
    const { x, y } = this.targets[Math.floor(this.roll() * this.targets.length)];
    return { x: x + (this.roll() - 0.5) * 1.6, y };
  }

  /** The golden marble is home: marbles rain on every part, and gold runs across the whole wall. */
  private payOut({ grid, presence, shock }: Frame) {
    const { x, y } = this.barrel;
    this.party = this.now;
    this.run = 0;
    this.nextShot = this.now + 0.2;
    this.rings.push({ x, y, coat: LIT, radius: 0, reach: grid.cols + grid.rows });
    // Whoever plays gets the big one. Somebody who is reading should be able to read on, here and in the next section.
    if (presence > 0.5) shock((x - MARGIN) * grid.cell, (y - MARGIN) * grid.cell, this.now - this.lastClick < 15 ? 1.6 : 0.7);
  }

  tap({ grid, balls }: Frame, x: number, y: number) {
    const { marbles, waiting } = this;
    this.lastClick = this.now;
    this.clicks += 1;
    const lucky = this.clicks % LUCKY_CLICK === 0;
    if (marbles.length + waiting.length >= balls.data.length / 4) {
      if (waiting.length) waiting.shift();
      else marbles.splice(Math.max(0, marbles.findIndex((m) => m.glass !== GOLD)), 1);
    }
    const m = this.marble(lucky ? GOLD : undefined);
    Object.assign(m, { x: x / grid.cell + MARGIN, y: y / grid.cell + MARGIN, z: 11, vz: -20, splash: lucky ? 15 : 8 });
    marbles.push(m);
  }

  // --- one frame ----------------------------------------------------------------------

  frame(frame: Frame) {
    const { dt, speaking, pointer } = frame;
    // Text can change its size without the wall noticing, for example when the web font arrives late.
    if (Math.floor(this.now + dt) > Math.floor(this.now)) this.lay(frame);
    this.now += dt;
    this.held = pointer.down && !pointer.busy ? this.held + dt : 0;
    this.debt = Math.min(0.06, this.debt + dt);
    for (; this.debt >= STEP; this.debt -= STEP) this.step(frame);
    this.collect(frame);
    this.serve(frame);
    this.playRun(frame);
    rest(frame, SKY);
    this.paintTrails(frame);
    this.paintRings(frame);
    this.paintBarrel(frame);
    if (!speaking) this.paintParts(frame);
    this.paintMarbles(frame);
  }

  /** Marbles that fell into the barrel or out of the screen wait for the next shot, if there are not enough already. */
  private collect(frame: Frame) {
    const { marbles, waiting, edge } = this;
    for (let k = marbles.length - 1; k >= 0; k -= 1) {
      const m = marbles[k];
      if (m.caught < 0.35 && m.y < edge.bottom + 4) continue;
      marbles.splice(k, 1);
      if (m.glass === GOLD) this.payOut(frame);
      else if (!waiting.length || marbles.length + waiting.length < this.crew) {
        m.z = -DEPTH - 4;
        waiting.push(m);
      }
    }
  }

  /** Shoots marbles back to the start at a steady, slightly uneven beat. During a pay-out they go everywhere, and fast. */
  private serve(frame: Frame) {
    const { marbles, waiting, parts, now } = this;
    if (now < this.nextShot) return;
    if (now - this.party < PARTY) {
      const p = parts[Math.floor(this.roll() * parts.length)];
      if (!p.cells.length) return;
      const to = { x: (p.x0 + p.x1) / 2, y: p.y0 - 2.5 };
      this.nextShot = now + 0.1;
      if (marbles.length < frame.balls.data.length / 4 - 1) return this.shoot(frame, waiting.shift() ?? this.marble(), to);
      // The barrel is out of marbles, so those on the track jump from where they are.
      const m = marbles[Math.floor(this.roll() * marbles.length)];
      if (!m.caught && m.z < m.size + 1) this.launch(frame, m, to, 1);
      return;
    }
    const next = waiting[0];
    if (!next) return;
    this.shots += 1;
    waiting.shift();
    this.nextShot = now + clamp(9 / (marbles.length + waiting.length + 1), 0.6, 1.4) * (0.8 + this.roll() * 0.4);
    this.shoot(frame, this.shots % LUCKY_SHOT ? next : this.marble(GOLD), this.target());
  }

  /** A pay-out plays the whole track as one long run, from the barrel back to the start. */
  private playRun(frame: Frame) {
    const { parts, now } = this;
    for (; this.run < parts.length && now > this.party + this.run * 0.05; this.run += 1) {
      const p = parts[parts.length - 1 - this.run];
      if (!p.cells.length) continue;
      p.at = now;
      p.hx = (p.x0 + p.x1) / 2;
      p.hy = (p.y0 + p.y1) / 2;
      p.until = now + 0.8;
      for (const i of p.cells) if (frame.grid.color[i] === frame.layers.color[i]) frame.grid.heightV[i] += frame.grid.cell * 70;
      this.sing(frame, 2 + Math.round((this.run / parts.length) * 18), 0.26);
    }
  }

  private paintTrails({ grid, layers, dt }: Frame) {
    const { press, gilt, marbles, now } = this;
    const { cell, random } = grid;
    const fade = Math.exp(-dt * 1.7);
    for (const m of marbles) {
      if (m.z > m.size + 1.5) continue;
      const reach = m.size + 0.5;
      around(grid, m, reach, (i, d) => {
        press[i] = Math.max(press[i], 1 - (d / reach) * 0.4);
        if (m.glass === GOLD) gilt[i] = now + 0.7 + random[i];
      });
    }
    for (let i = 0; i < press.length; i += 1) {
      // Low hills only, or marbles would roll over the ramps.
      layers.height[i] /= 1 + layers.height[i] / (cell * 1.2);
      if (press[i] < 0.01) continue;
      layers.height[i] -= cell * 0.8 * press[i];
      press[i] *= fade;
      if (gilt[i] < now) continue;
      layers.color[i] = LIT.paint;
      layers.edge[i] = LIT.side;
      grid.spinTime[i] = 0.2;
    }
  }

  /** Splashes run outwards and turn the ground over, cube by cube. */
  private paintRings(frame: Frame) {
    const { grid, layers, dt } = frame;
    this.rings = this.rings.filter((ring) => ring.radius < ring.reach);
    for (const ring of this.rings) {
      // The farther it goes, the faster and broader it is.
      const speed = 30 + ring.reach * 0.35;
      const from = ring.radius;
      const to = (ring.radius += dt * speed);
      stir(frame, ring, Math.min(to, ring.reach), (d) => (d > from ? 36 * (1 - d / ring.reach) : 0));
      around(grid, ring, Math.min(to, ring.reach), (i, d) => {
        if (d < to - 2 - speed * 0.04) return;
        const x = (i % grid.cols) + 0.5 - ring.x;
        const y = ((i / grid.cols) | 0) + 0.5 - ring.y;
        const axis = Math.abs(x) > Math.abs(y) ? 1 : 0;
        grid.spinAxis[i] = axis;
        grid.spinQuarters[i] = Math.sign(axis ? x : y) || 1;
        grid.spinTime[i] = 0.2;
        layers.color[i] = ring.coat.paint;
        layers.edge[i] = ring.coat.side;
      });
    }
  }

  private paintBarrel({ grid, layers }: Frame) {
    const { barrel } = this;
    around(grid, barrel, barrel.rim, (i, d) => {
      const inside = d < barrel.r;
      layers.color[i] = inside ? HOLE : LIT.paint;
      layers.edge[i] = inside ? HOLE : LIT.side;
      layers.height[i] = grid.cell * (inside ? -DEPTH : 0.7);
    });
  }

  private paintParts({ grid, layers }: Frame) {
    const { cell, cols } = grid;
    const paint = (i: number, coat: Coat, height: number) => {
      layers.color[i] = coat.paint;
      layers.edge[i] = coat.side;
      layers.height[i] = cell * height;
    };
    for (const p of this.parts) {
      for (const i of p.cells) {
        // The turn runs through the part from the place where it was hit.
        const late = Math.hypot((i % cols) + 0.5 - p.hx, ((i / cols) | 0) + 0.5 - p.hy) * 0.016;
        const lit = this.now > p.at + late && this.now < p.until + late;
        grid.spinAxis[i] = 1;
        grid.spinQuarters[i] = p.way || 1;
        grid.spinTime[i] = lit ? 0.16 : 0.3;
        paint(i, lit ? LIT : p.coat, RISE);
      }
    }
    const { cells, angle } = this.wheel;
    for (const shape of cells) for (const i of shape) grid.spinTime[i] = 0.17;
    for (const i of cells[Math.round(angle / (Math.PI / 4)) & 1]) paint(i, LIT, RISE + 0.6);
  }

  private paintMarbles({ grid, width, height, balls, root, dt }: Frame) {
    const { barrel, marbles } = this;
    const { top, bottom } = root.getBoundingClientRect();
    const loaded = this.waiting[0];
    if (loaded) {
      // The next one rises in the barrel.
      loaded.x = barrel.x;
      loaded.y = barrel.y;
      loaded.z += (loaded.size - DEPTH - loaded.z) * (1 - Math.exp(-dt * 14));
    }
    for (let k = loaded ? -1 : 0; k < marbles.length; k += 1) {
      const m = k < 0 ? loaded : marbles[k];
      const y = (m.y - MARGIN) * grid.cell;
      // Only on the part of the wall that belongs to this section.
      const shown = smooth(-1, 1.5, Math.min(y - top, bottom - y) / grid.cell);
      const at = balls.count;
      if (shown <= 0 || at * 4 >= balls.data.length) continue;
      balls.data[at * 4] = (m.x - MARGIN) * grid.cell - width / 2;
      balls.data[at * 4 + 1] = height / 2 - y;
      balls.data[at * 4 + 2] = m.z * grid.cell;
      balls.data[at * 4 + 3] = m.size * grid.cell * shown;
      balls.color.set(m.glass.tint, at * 3);
      balls.count += 1;
    }
  }
}
