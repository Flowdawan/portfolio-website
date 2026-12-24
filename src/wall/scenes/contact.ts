import { themes } from "../../content/themes";
import { hex, type Packed } from "../color";
import { MARGIN, type Grid } from "../grid";
import { digitMask, roomFor, stemOf } from "../lettering";
import { clamp, hash, lerp, smooth, TAU } from "../math";
import { areaCells, type Frame, type Scene } from "../scene";
import { rest } from "./plain";

const theme = themes.contact;
const WALL = hex(theme.base);
const SLOT = hex(theme.well);

type Coat = { paint: Packed; side: Packed; tint: number[] };
const coat = (paint: string, side: string): Coat => ({ paint: hex(paint), side: hex(side), tint: [0, 8, 16].map((shift) => ((hex(paint) >>> shift) & 255) / 255) });
const PINK = coat(theme.a, theme.keySide);
const ORANGE = coat(theme.b, theme.plateSide);
const YELLOW = coat(theme.c, "#8F4A00");
const PALE = coat(theme.wellInk, theme.keySide);
/** For the name of the city, which explains the time but should not shout. */
const DIM = coat(theme.keySide, theme.well);
const COATS = [PINK, ORANGE, YELLOW, PALE];
const SMOKE = COATS.indexOf(PALE);
const GOLD = COATS.indexOf(YELLOW);

/** Seconds a full minute needs to sweep across the clock. */
const SWEEP = 0.9;
/** Cubes from one heartbeat to the next. */
const WAVE = 26;
/** How fast sparks slow down, per second. A spark comes to rest after speed / DRAG cubes. */
const DRAG = 4.2;
/** Clicks in quick succession that set off the finale, and how many balls may be in the air. */
const FEVER = 5;
const MOST = 8;

/** One character standing on the wall, or five seconds of the minute. */
type Sign = {
  c: number;
  r: number;
  w: number;
  h: number;
  mask: Uint8Array;
  /** What stood here before the minute was full. */
  old: Uint8Array;
  coat: Coat;
  /** First of the five seconds. */
  first?: number;
  /** Has it risen out of the wall? */
  up: boolean;
  /** How far the pointer pushes it over (cubes from edge to edge), and how fast it swings. */
  x: number;
  y: number;
  vx: number;
  vy: number;
};

/** Signs that come and go one after the other, `pace` seconds apart. */
type Line = { signs: Sign[]; r: number; h: number; pace: number; next: number; sings: boolean };

type Rocket = { x: number; y: number; from: number; last: number; at: number; flight: number; coat: number; reach: number };
type Spark = { x: number; y: number; vx: number; vy: number; coat: number; until: number };

/**
 * Letters cut out of blocks, like the digits in lettering.ts. A cut is "x from, x to, y from, y to",
 * counted in the stems (0..3) and bars (0..5) of the block. V and N have none, they are all slopes.
 */
const CUTS: Record<string, string[]> = { S: ["1312", "0234"], E: ["1312", "1334"], R: ["1212", "1235"], V: [], U: ["1204"], I: ["0114", "2314"], N: [], A: ["1245"] };

function letterMask(ch: string, w: number, h: number) {
  const mask = new Uint8Array(w * h);
  const stem = stemOf(w);
  const bar = Math.round(h * 0.23);
  const slit = Math.max(1, Math.round(h * 0.14));
  const xs = [0, stem, w - stem, w];
  const ys = [0, bar, bar + slit, h - bar - slit, h - bar, h];
  const round = Math.min(2, w >> 2);
  const waist = (h - 1) / 2;
  for (let r = 0; r < h; r += 1) {
    const y = (r + 0.5) / h;
    for (let c = 0; c < w; c += 1) {
      const x = Math.abs(c + 0.5 - w / 2);
      const across = (c + 0.5 - stem) / (w - 2 * stem);
      const corner = Math.min(c, w - 1 - c) + Math.min(r, h - 1 - r) < round;
      let on = !CUTS[ch].some((q) => c >= xs[+q[0]] && c < xs[+q[1]] && r >= ys[+q[2]] && r < ys[+q[3]]);
      if (corner && (ch === "S" || (ch === "U" && y > 0.5) || (ch === "R" && y < 0.5 && across > 0.5))) on = false;
      // Bowl and leg of the R meet at a notch.
      if (ch === "R" && w - 1 - c < round - Math.abs(r - waist)) on = false;
      if (ch === "V") on = x > (w / 2 - stem) * (1 - y / 0.66) && x < w / 2 - ((w - stem) / 2) * y;
      if (ch === "N" && across > 0 && across < 1) on = y > 0.52 * across && y < 0.48 + 0.52 * across;
      if (ch === "A" && (x > w / 2 - 0.24 * w * (1 - y / 0.82) || (y > 0.33 && y < 0.47 && x < w / 2 - stem))) on = false;
      mask[r * w + c] = on ? 1 : 0;
    }
  }
  return mask;
}

export class Contact implements Scene {
  readonly back = hex(theme.back);
  private head!: HTMLElement;
  private mail!: HTMLElement;
  private copy!: HTMLElement;
  private lines: Line[] = [];
  private digits: Sign[] = [];
  private colon!: Sign;
  private minuteRow: Sign[] = [];
  /** The ten digits at the size of this wall. */
  private numbers: Uint8Array[] = [];
  private built = "";
  /** First column and width of the sign, and the reach of an ordinary burst. */
  private left = 0;
  private span = 82;
  private reach = 12;
  /** Seconds since 1970, the minute they belong to, and when the last minute got full. */
  private now = 0;
  private minute = 0;
  private sweepAt = -99;
  /** The burning cubes: until when, and in which paint. */
  private until = new Float32Array(0);
  private ember = new Uint8Array(0);
  private burning = 0;
  private rockets: Rocket[] = [];
  private sparks: Spark[] = [];
  private fever = 0;
  private dice = 0;
  private lastNote = 0;
  private seen = -9;
  /** Heartbeats since the address came into view, and how much somebody wants to click it. */
  private beat = 0;
  private eager = 0;
  private copied = false;
  private readonly receipt = { x: 0, y: 0, radius: 1e9 };
  /** Steps from a cube to those two away from it, in all directions. */
  private around: number[] = [];

  wire(root: HTMLElement) {
    this.head = root.querySelector("[data-block]") as HTMLElement;
    this.mail = root.querySelector(".key--mail") as HTMLElement;
    this.copy = root.querySelector("#copy") as HTMLElement;
    this.copy.addEventListener("click", () => (this.copied = true));
  }

  /** The free area without the navigation, plus a little of the bare wall between it and the text. */
  private room(frame: Frame) {
    const { grid, root } = frame;
    const { col, row, cols, rows } = areaCells(frame);
    const side = cols > 62 ? 4 : 1;
    let top = row + 2;
    for (const el of document.querySelectorAll("[data-block]")) {
      const { bottom } = el.getBoundingClientRect();
      if (!el.closest("[data-scene]") && bottom < frame.height / 2) top = Math.max(top, Math.round(bottom / grid.cell) + MARGIN + 2);
    }
    const text = Math.round((this.head.getBoundingClientRect().top - root.getBoundingClientRect().top) / grid.cell) + MARGIN;
    return { col: col + side, row: top, cols: cols - side * 2, rows: Math.max(12, Math.min(row + rows + 4, text - 8) - top) };
  }

  /** Sets three lines of equal length: the goodbye, the time and the sixty blocks of the minute. */
  build(frame: Frame) {
    const { n, cols } = frame.grid;
    const area = this.room(frame);
    const built = [n, area.col, area.row, area.cols, area.rows].join();
    if (built === this.built) return;
    this.built = built;
    this.until = new Float32Array(n);
    this.ember = new Uint8Array(n);
    this.around = [-2, 0, 2].flatMap((r) => [-2, 0, 2].map((c) => r * cols + c));
    this.minute = this.now = 0;
    const wide = area.cols > 58;
    this.reach = wide ? 12 : 8;
    // Seconds stand in groups of five. The gaps between the groups decide how long all the lines are.
    const groups = wide ? 12 : 4;
    const gap = clamp(Math.floor((area.cols - groups * 5) / (groups - 1)), 0, 5);
    const total = (this.span = groups * 5 + (groups - 1) * gap);
    const left = (this.left = area.col + ((area.cols - total) >> 1));
    const between = wide ? Math.max(1, gap) : 1;
    const words = wide ? ["SERVUS"] : ["SER", "VUS"];
    const per = words[0].length;
    const w = Math.floor((total - between * (per - 1)) / per);
    const air = area.rows > 24 ? 2 : 1;
    const bar = wide ? air : 3;
    // A low window only has room for the goodbye.
    const low = area.rows < 17;
    const free = area.rows - (low ? 0 : bar + 2 * air) - (words.length - 1);
    const small = low ? 0 : Math.round(free * (wide ? 0.36 : 0.28));
    const big = Math.min(Math.floor((free - small) / words.length), Math.round(w * 1.45));
    let r = area.row + ((free - small - big * words.length) >> 1);

    const make = (mask: Uint8Array, c: number, mw: number, h: number, paint: Coat, first?: number): Sign => ({ c, r, w: mw, h, mask, old: mask, coat: paint, first, up: false, x: 0, y: 0, vx: 0, vy: 0 });
    const write = (text: string, mw: number, h: number, space: number, paint: Coat) => Array.from(text, (ch, k) => make(letterMask(ch, mw, h), left + k * (mw + space), mw, h, paint));
    this.lines = words.map((word) => {
      const line = { signs: write(word, w, big, between, PINK), r, h: big, pace: 0.09, next: 0, sings: true };
      r += big + 1;
      return line;
    });
    r += air - 1;

    // The time ends flush right. On a wide wall the name of the city fills the rest of the line.
    const d = wide ? 5 + Math.min(gap, 3) : Math.floor((total - 5) / 4);
    const inner = wide ? 6 : total - 4 * d - 2;
    const dot = inner % 2 ? 1 : 2;
    const side = (inner - dot) / 2;
    const start = left + total - 4 * d - 2 - inner;
    this.numbers = Array.from({ length: 10 }, (_, digit) => digitMask(digit, d, small));
    this.digits = [0, d + 1, 2 * d + 1 + inner, 3 * d + 2 + inner].map((x) => make(this.numbers[0], start + x, d, small, YELLOW));
    const dots = Uint8Array.from({ length: dot * small }, (_, k) => (Math.abs(Math.abs(((k / dot) | 0) + 0.5 - small / 2) - small * 0.22) < 1 ? 1 : 0));
    this.colon = make(dots, start + 2 * d + 1 + side, dot, small, YELLOW);
    const city = wide ? write("VIENNA", 4 + Math.min(gap, 3), small, 1, DIM) : [];
    this.lines.push({ signs: [...city, ...this.digits.slice(0, 2), this.colon, ...this.digits.slice(2)], r, h: small, pace: 0.04, next: 0, sings: false });
    r += small + air;

    const slots = new Uint8Array(5 * (wide ? bar : 1)).fill(1);
    const top = r;
    this.minuteRow = Array.from({ length: 12 }, (_, k) => {
      r = top + (wide ? 0 : Math.floor(k / groups));
      return make(slots, left + (k % groups) * (5 + gap), 5, wide ? bar : 1, YELLOW, k * 5);
    });
    this.lines.push({ signs: this.minuteRow, r: top, h: bar, pace: 0.03, next: 0, sings: false });
    if (low) this.lines.length = words.length;
  }

  frame(frame: Frame) {
    const { grid, time, dt, presence, speaking, root } = frame;
    if (presence < 0.04 || Math.abs(time - this.seen) > 0.6) this.clear();
    this.seen = time;
    this.fever = Math.max(0, this.fever - dt * 0.9);
    this.tick(frame);
    rest(frame, WALL);
    this.paintHeart(frame);
    const top = root.getBoundingClientRect().top / grid.cell + MARGIN;
    const text = this.head.getBoundingClientRect().top / grid.cell + MARGIN;
    for (const line of this.lines) {
      // A line stands wherever the section before has left and the text has not arrived yet.
      const room = !speaking && top < line.r + line.h * 0.3 && text > line.r + line.h + 3;
      line.signs.forEach((sign, order) => {
        if (sign.up !== room && time >= line.next) {
          sign.up = room;
          line.next = time + line.pace * (room ? 1 : 0.5);
          this.turn(grid, sign, room);
          if (room && line.sings) this.sing(frame, 5 + order, 0.16);
        }
        if (!sign.up) return;
        if (sign.first === undefined) this.lean(frame, sign);
        this.paintSign(frame, sign, order);
      });
    }
    this.fly(frame);
    this.paintEmbers(frame);
    this.paintReceipt(frame);
  }

  /** Whoever comes back later finds an empty wall and sees it all arrive again, even if the wall's time has started over. */
  private clear() {
    for (const line of this.lines) {
      line.next = 0;
      for (const sign of line.signs) sign.up = false;
    }
    this.rockets.length = this.sparks.length = this.burning = 0;
    this.until.fill(0);
    this.sweepAt = -99;
    this.receipt.radius = 1e9;
    this.fever = 0;
  }

  private sing({ time, sound }: Frame, step: number, gain: number) {
    if (Math.abs(time - this.lastNote) < 0.085) return;
    this.lastNote = time;
    sound.note(step, gain);
  }

  // --- the clock -------------------------------------------------------------------

  /** Reads the real time, and spells it out again whenever a minute is full. */
  private tick(frame: Frame) {
    const { grid, sound, time, presence } = frame;
    const now = Math.floor(Date.now() / 1000);
    if (now === this.now) return;
    this.now = now;
    const second = now % 60;
    const minute = (now - second) / 60;
    if (minute !== this.minute) {
      const text = new Date(now * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Vienna" }).replace(":", "");
      this.digits.forEach((sign, k) => {
        sign.old = this.minute ? sign.mask : this.numbers[+text[k]];
        sign.mask = this.numbers[+text[k]];
      });
      if (this.minute) {
        this.sweepAt = time;
        if (presence > 0.6) this.salute(frame, text.endsWith("00"));
      }
      this.minute = minute;
    }
    const { c, r, h, up } = this.minuteRow[(second / 5) | 0];
    if (!up) return;
    for (let y = 0; y < h; y += 1) grid.heightV[(r + y) * grid.cols + c + (second % 5)] += grid.cell * 110;
    for (let k = 0; k < this.colon.mask.length; k += 1) if (this.colon.mask[k]) grid.heightV[this.cube(grid, this.colon, k)] += grid.cell * 40;
    sound.note(second % 5 ? 10 : 12, 0.05);
  }

  private cube({ cols }: Grid, { c, r, w }: Sign, k: number) {
    return (r + ((k / w) | 0)) * cols + c + (k % w);
  }

  /** Rolls a sign out of the wall, top row first, or back into it. */
  private turn(grid: Grid, sign: Sign, up: boolean) {
    for (let k = 0; k < sign.mask.length; k += 1) {
      const i = this.cube(grid, sign, k);
      grid.spinAxis[i] = 0;
      grid.spinQuarters[i] = up ? 1 : -1;
      grid.spinTime[i] = 0.22 + (0.2 * ((k / sign.w) | 0)) / sign.h;
      if (up && sign.mask[k] && !grid.fuse[i]) grid.heightV[i] += grid.cell * 60;
    }
  }

  /** A sign is a board on a spring: it goes down where the pointer pushes and comes up on the other side. */
  private lean({ grid, pointer, dt }: Frame, sign: Sign) {
    const x = (pointer.x / grid.cell + MARGIN - sign.c) / sign.w - 0.5;
    const y = (pointer.y / grid.cell + MARGIN - sign.r) / sign.h - 0.5;
    const push = pointer.busy ? 0 : pointer.presence * Math.exp(-(x * x + y * y) * 1.6) * 13;
    sign.vx += ((-clamp(x, -0.5, 0.5) * push - sign.x) * 90 - sign.vx * 7) * dt;
    sign.vy += ((-clamp(y, -0.5, 0.5) * push - sign.y) * 90 - sign.vy * 7) * dt;
    sign.x += sign.vx * dt;
    sign.y += sign.vy * dt;
  }

  private paintSign({ grid, layers, time }: Frame, sign: Sign, order: number) {
    const { cell, random } = grid;
    const { w, h, x: leanX, y: leanY, first } = sign;
    const second = this.now % 60;
    // When a minute is full, a bright bar sweeps across the sign and leaves the new time behind.
    const front = this.left + ((time - this.sweepAt) / SWEEP) * this.span * 1.2;
    const bar = this.span * 0.14;
    const swell = Math.sin(time * 0.9 - order * 0.85) * 0.5 + 0.5;
    const level = sign.coat === PINK ? 2.8 + swell * 2.4 : sign.coat === DIM ? 1.8 : 3.4;
    for (let k = 0; k < sign.mask.length; k += 1) {
      const x = k % w;
      const y = (k / w) | 0;
      const behind = front - sign.c - x;
      if (!(behind > 0 ? sign.mask : sign.old)[k]) continue;
      const i = this.cube(grid, sign, k);
      const bright = behind > 0 && behind < bar;
      let shown = bright ? (sign.coat === YELLOW ? PINK : YELLOW) : sign.coat;
      let height = level + random[i] * 0.2 + ((x + 0.5) / w - 0.5) * leanX + ((y + 0.5) / h - 0.5) * leanY;
      if (first !== undefined) {
        const late = first + x - second;
        if (behind > 0 && late > 0) {
          layers.color[i] = layers.edge[i] = SLOT;
          layers.height[i] = -cell;
          continue;
        }
        // The latest second is the hand of the clock.
        height = late === 0 ? 3.6 : 2.2;
        shown = bright ? PINK : YELLOW;
      }
      if (behind < bar + 6) {
        grid.spinAxis[i] = 1;
        grid.spinQuarters[i] = 1;
        grid.spinTime[i] = 0.18;
      }
      layers.color[i] = shown.paint;
      layers.edge[i] = shown.side;
      layers.height[i] = cell * (height + (bright ? 1.6 : 0));
      layers.tiltY[i] = (leanX / w) * 0.7;
      layers.tiltX[i] = (leanY / h) * 0.7;
    }
  }

  // --- the address ------------------------------------------------------------------

  /** The address has a heart: two beats and a rest, running outwards from its key. */
  private paintHeart({ grid, layers, dt, progress }: Frame) {
    const near = smooth(0.5, 0.72, progress);
    if (!near) this.beat = 0;
    if (!near) return;
    const { cols, rows, cell } = grid;
    const box = this.mail.getBoundingClientRect();
    this.eager += ((this.mail.matches(":hover, :focus-visible") ? 1 : 0) - this.eager) * (1 - Math.exp(-dt * 7));
    this.beat += dt * lerp(0.42, 1.15, this.eager);
    const x0 = (box.left + box.right) / 2 / cell + MARGIN - 0.5;
    const y0 = (box.top + box.bottom) / 2 / cell + MARGIN - 0.5;
    const w = box.width / 2 / cell;
    const h = box.height / 2 / cell;
    const reach = lerp(48, 90, this.eager);
    const painted = near > 0.9 ? lerp(34, 90, this.eager) : 0;
    let i = 0;
    for (let r = 0; r < rows; r += 1) {
      const dy = Math.max(0, Math.abs(r - y0) - h);
      for (let c = 0; c < cols; c += 1, i += 1) {
        const dx = Math.max(0, Math.abs(c - x0) - w);
        const d = Math.sqrt(dx * dx + dy * dy);
        const phase = this.beat - d / WAVE;
        if (phase < 0 || d >= reach) continue;
        const behind = (phase - Math.floor(phase)) * WAVE;
        const bump = behind < 4 ? Math.sin((behind * Math.PI) / 4) : behind > 7 && behind < 11 ? 0.7 * Math.sin(((behind - 7) * Math.PI) / 4) : 0;
        if (!bump) continue;
        layers.height[i] += cell * bump * (2.2 + this.eager) * near * (1 - d / reach);
        if (behind < 1 || behind > 3 || d > painted || !this.open(grid, i)) continue;
        const axis = dx > dy ? 1 : 0;
        grid.spinAxis[i] = axis;
        grid.spinQuarters[i] = (axis ? c > x0 : r > y0) ? 1 : -1;
        grid.spinTime[i] = 0.17;
        layers.color[i] = PINK.paint;
        layers.edge[i] = PINK.side;
      }
    }
  }

  /** No text within two cubes? Next to text nothing may be tall or colourful. */
  private open({ fuse }: Grid, i: number) {
    for (const step of this.around) if (fuse[i + step]) return false;
    return true;
  }

  /** The receipt for a copied address: one strong ring across the whole wall. */
  private paintReceipt(frame: Frame) {
    const { grid, layers, dt } = frame;
    const { receipt } = this;
    const { cols, rows, cell } = grid;
    if (this.copied) {
      this.copied = false;
      const box = this.copy.getBoundingClientRect();
      receipt.x = (box.left + box.right) / 2 / cell + MARGIN - 0.5;
      receipt.y = (box.top + box.bottom) / 2 / cell + MARGIN - 0.5;
      receipt.radius = 0;
      frame.sound.thump(0.4);
      this.sing(frame, 12, 0.24);
    }
    if (receipt.radius > cols + rows) return;
    const from = receipt.radius;
    const to = (receipt.radius += dt * 64);
    for (let i = 0; i < grid.n; i += 1) {
      const x = (i % cols) - receipt.x;
      const y = ((i / cols) | 0) - receipt.y;
      const d = Math.sqrt(x * x + y * y);
      if (d > to || d < to - 6) continue;
      if (d > from && !grid.fuse[i]) grid.heightV[i] += cell * 80;
      const axis = Math.abs(x) > Math.abs(y) ? 1 : 0;
      grid.spinAxis[i] = axis;
      grid.spinQuarters[i] = Math.sign(axis ? x : y) || 1;
      grid.spinTime[i] = 0.18;
      layers.color[i] = PINK.paint;
      layers.edge[i] = PINK.side;
    }
  }

  // --- fireworks ----------------------------------------------------------------------

  tap(frame: Frame, x: number, y: number) {
    const { grid } = frame;
    if (this.rockets.length >= MOST) return frame.shock(x, y, 0.7);
    // The wall flinches where the ball is going to hit: the cube and, half a step away, its neighbours.
    const at = grid.at(x, y);
    for (const step of this.around) if (!grid.fuse[at + step]) grid.heightV[at + step / 2] -= grid.cell * 90;
    this.launch(frame, x / grid.cell + MARGIN, y / grid.cell + MARGIN);
    this.fever += 1;
    if (this.fever < FEVER) return;
    this.fever = 0;
    this.finale(frame);
  }

  private roll() {
    return hash((this.dice += 1), 7);
  }

  private launch({ grid, time, sound }: Frame, x: number, y: number, delay = 0, reach = this.reach) {
    const bottom = grid.rows - MARGIN;
    const coat = reach > this.reach ? GOLD : Math.floor(this.roll() * COATS.length);
    this.rockets.push({ x, y, from: x + (grid.cols / 2 - x) * 0.3, last: bottom, at: time + delay, flight: 0.26 + Math.sqrt(Math.max(1, bottom - y)) * 0.055, coat, reach });
    if (!delay) sound.thump(0.2);
  }

  /** Every full minute gets three balls, a full hour everything there is. */
  private salute(frame: Frame, hour: boolean) {
    if (hour) return this.finale(frame);
    for (let k = 0; k < 3; k += 1) this.volley(frame, (k + 1) / 4, SWEEP + k * 0.18);
  }

  private finale(frame: Frame) {
    const { grid } = frame;
    for (let k = 0; k < 9; k += 1) this.volley(frame, (((k * 4) % 9) + 0.5) / 9, 0.3 + k * 0.14);
    const { x, y, w, h, size } = roomFor(grid, grid.fuse, 1);
    this.launch(frame, MARGIN + x + w / 2, MARGIN + y + h / 2, 1.9, Math.max(size * 0.7, this.reach * 1.7));
  }

  /** Sends a ball up somewhere around this part of the width, but never close to text. */
  private volley(frame: Frame, share: number, delay: number) {
    const { grid } = frame;
    for (let k = 0; k < 30; k += 1) {
      const c = MARGIN + Math.floor(clamp(share + (this.roll() - 0.5) * 0.1, 0.04, 0.96) * grid.viewCols);
      const r = MARGIN + Math.floor((0.07 + this.roll() * 0.55) * grid.viewRows);
      const i = r * grid.cols + c;
      if ([0, 4, -4, 4 * grid.cols, -4 * grid.cols].every((step) => !grid.fuse[i + step])) return this.launch(frame, c + 0.5, r + 0.5, delay);
    }
  }

  private fly(frame: Frame) {
    const { grid, balls, time, dt, width, height } = frame;
    const { cell } = grid;
    this.rockets = this.rockets.filter((rocket) => {
      const t = (time - rocket.at) / rocket.flight;
      if (t < 0) return true;
      if (t >= 1) return this.burst(frame, rocket);
      // Thrown, not shot: it gets slower and slower, and it flies over whatever stands on the wall.
      const x = lerp(rocket.from, rocket.x, t);
      const y = lerp(grid.rows - MARGIN, rocket.y, t * (2 - t));
      for (; rocket.last > y; rocket.last -= 1) this.light(frame, x, rocket.last, SMOKE, 0.16, 0, -1);
      const at = balls.count;
      if (at * 4 >= balls.data.length) return true;
      balls.data[at * 4] = (x - MARGIN) * cell - width / 2;
      balls.data[at * 4 + 1] = height / 2 - (y - MARGIN) * cell;
      balls.data[at * 4 + 2] = cell * (2 + 6 * Math.sin(Math.PI * t));
      balls.data[at * 4 + 3] = cell * (rocket.reach > this.reach ? 1.7 : 1.05);
      balls.color.set(COATS[rocket.coat].tint, at * 3);
      balls.count += 1;
      return true;
    });

    let alive = 0;
    const slow = Math.exp(-dt * DRAG);
    for (const spark of this.sparks) {
      if (time > spark.until) continue;
      // Fast sparks cross several cubes per frame: light every one of them.
      const steps = Math.ceil(Math.max(Math.abs(spark.vx), Math.abs(spark.vy)) * dt) || 1;
      for (let k = 0; k < steps; k += 1) {
        spark.x += (spark.vx * dt) / steps;
        spark.y += (spark.vy * dt) / steps;
        this.light(frame, spark.x, spark.y, spark.coat, Math.min(0.42, spark.until - time + 0.12), spark.vx, spark.vy);
      }
      spark.vx *= slow;
      spark.vy = spark.vy * slow + 15 * dt;
      this.sparks[alive++] = spark;
    }
    this.sparks.length = alive;
  }

  /** The ball is gone, its sparks fly. */
  private burst(frame: Frame, { x, y, coat, reach }: Rocket) {
    const { grid, time } = frame;
    const huge = reach > this.reach;
    const count = Math.round(reach * (huge ? 1.3 : 1.4));
    const inner = (coat + 1 + Math.floor(this.roll() * 3)) % COATS.length;
    for (const [share, sparks, paint] of [[1, count, coat], [0.5, count >> 1, inner]]) {
      const phase = this.roll();
      for (let k = 0; k < sparks; k += 1) {
        const angle = ((k + phase) / sparks) * TAU;
        const speed = reach * share * DRAG;
        this.sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, coat: paint, until: time + (huge ? 1.5 : 0.7) + this.roll() * 0.2 });
      }
    }
    frame.shock((x - MARGIN) * grid.cell, (y - MARGIN) * grid.cell, huge ? 1.7 : 0.6);
    this.sing(frame, huge ? 15 : 7 + Math.floor(this.roll() * 8), 0.26);
    return false;
  }

  /** Sets fire to a cube: it turns over to the paint of the spark, stands up and falls back. */
  private light({ grid, time }: Frame, x: number, y: number, coat: number, seconds: number, vx: number, vy: number) {
    const c = Math.floor(x);
    const r = Math.floor(y);
    if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) return;
    const i = r * grid.cols + c;
    if (this.until[i] < time) {
      grid.spinAxis[i] = Math.abs(vx) > Math.abs(vy) ? 1 : 0;
      grid.spinQuarters[i] = Math.sign(grid.spinAxis[i] ? vx : vy) || 1;
    }
    this.ember[i] = coat;
    this.until[i] = Math.max(this.until[i], time + seconds);
    this.burning = Math.max(this.burning, time + seconds);
  }

  private paintEmbers({ grid, layers, time }: Frame) {
    if (time > this.burning) return;
    for (let i = 0; i < grid.n; i += 1) {
      const left = this.until[i] - time;
      if (left <= 0) continue;
      const wanted = COATS[this.ember[i]];
      // Pink sparks would drown in pink letters.
      const { paint, side } = layers.color[i] === wanted.paint ? COATS[(this.ember[i] + 2) % COATS.length] : wanted;
      layers.color[i] = paint;
      layers.edge[i] = side;
      layers.height[i] += grid.cell * Math.min(3.4, left * 9) * (this.open(grid, i) ? 1 : 0.25);
      grid.spinTime[i] = 0.16;
    }
  }
}
