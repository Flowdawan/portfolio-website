import { themes } from "../../content/themes";
import { hex } from "../color";
import { MARGIN, type Grid } from "../grid";
import { clamp, hash, noise, smooth, TAU } from "../math";
import type { Frame, Scene } from "../scene";
import { rest } from "./plain";

const theme = themes.tools;
const BASE = hex(theme.base);
/** The bars of the equaliser: pink on pink, the other colours belong to the keys. */
const BAR = { paint: hex("#F7529E"), side: hex(theme.back) };

/** The four banks, low to high: their paints as in base.css, and the step of the scale their first key plays. */
const BANKS = [
  { paint: hex("#2D2AE8"), side: hex("#12106B"), first: -5 },
  { paint: hex("#FFD400"), side: hex("#8F6A00"), first: 0 },
  { paint: hex("#FF4A1C"), side: hex("#7A1503"), first: 7 },
  { paint: hex("#0B6B45"), side: hex("#032A1A"), first: 13 },
];

/** How a ring lifts the wall behind its front, in cubes: a crest, a trough, a small second crest. Eight entries per cube. */
const TAIL = 10;
const RIPPLE = Float32Array.from({ length: TAIL * 8 }, (_, k) => 3.6 * Math.sin((k / 8 / 3.5) * Math.PI) * Math.exp(-k / 8 / 4.6));
/** Cubes a ring travels per second, and how many rings may be on their way before the oldest hurry up. */
const SPEED = 17;
const CROWD = 6;

/** The flood: cubes per second, and seconds one colour stays. */
const TIDE = 52;
const [STAY, STAY_EACH] = [2.6, 0.85];

/** What the wall plays to itself, eight quavers each: the banks that sound, or a rest. It opens with a run through all four. */
const RIFFS = ["0 1 2 3 . 2 1 .", "03 . 1 . 2 1 . 2", "0 . 1 2 . 1 3 .", "02 . . 1 . 1 2 1", "0 1 . 2 . 3 . 1", "01 . 2 . 2 . 1 3"].map((riff) => riff.split(" "));
const QUAVER = 60 / 90 / 2;
/** Seconds the wall leaves the keys to a visitor. */
const QUIET = 12;

/** Pointer ids nobody else uses. */
const [KEYBOARD, GHOST] = [-1, -2];

/** Something with a slab in the wall. Its place is measured from the top left corner of the section, in px. */
type Block = {
  el: HTMLElement;
  x: number;
  y: number;
  w: number;
  h: number;
  /** -1 for titles. All others are keys. */
  bank: number;
  step: number;
  /** When it last sounded, and when it sounds again if it is still held. */
  hit: number;
  again: number;
  /** Has the visitor played it? */
  done: boolean;
};

/** Middle in px, like a block. Half the size of what sent it out and how far it gets, in cubes. */
type Ring = { x: number; y: number; w: number; h: number; bank: number; power: number; reach: number; age: number; radius: number };

export class Tools implements Scene {
  readonly back = hex(theme.back);
  private blocks: Block[] = [];
  private keys: Block[] = [];
  /** Keys that went down since the last frame, and those that are down, by finger. */
  private pressed: Block[] = [];
  private readonly fingers = new Map<number, Block>();
  /** Top and bottom of the section on the screen in px. */
  private top = 0;
  private bottom = 0;
  private rings: Ring[] = [];
  private reach = 30;
  private flood: { x: number; y: number; at: number; radius: number; banks: number[] } | null = null;
  /** Keys nobody has played yet, per bank. */
  private missing: number[] = [];

  /** How wild the playing is, 0 to 1, and the equaliser that shows it: levels and fresh hits per bar. */
  private energy = 0;
  /** Columns from one bar to the next, the gap included. */
  private span = 5;
  private levels = new Float32Array(0);
  private hits = new Float32Array(0);

  /** The player piano: when it plays on, where it is, and the keys it holds down or is about to. */
  private next = 0;
  private riff = 0;
  private slot = 0;
  private played = 0;
  private dice = 0;
  private readonly hands = [0, 0, 0, 0];
  private ghosts: { key: Block; from: number; until: number; down: boolean }[] = [];

  private seen = -9;
  private breath = 0;

  // --- playing by hand ----------------------------------------------------------------

  wire(root: HTMLElement) {
    const banks = Array.from(root.querySelectorAll(".bank"));
    const next = BANKS.map((bank) => bank.first);
    this.blocks = Array.from(root.querySelectorAll<HTMLElement>("[data-block]"), (el) => {
      const bank = el.matches("[data-tool]") ? banks.indexOf(el.closest(".bank") as Element) : -1;
      return { el, x: 0, y: 0, w: 0, h: 0, bank, step: bank < 0 ? 0 : next[bank]++, hit: -9, again: 0, done: false };
    });
    this.keys = this.blocks.filter((block) => block.bank >= 0);
    for (const key of this.keys) this.listen(key);
  }

  private listen(key: Block) {
    const { el } = key;
    let typed = false;
    const down = (finger: number) => {
      if (this.fingers.get(finger) === key) return;
      this.fingers.set(finger, key);
      this.pressed.push(key);
    };
    const up = (finger: number) => {
      if (this.fingers.get(finger) === key) this.fingers.delete(finger);
    };
    // Swiping up and down scrolls the page, swiping sideways runs across the keys.
    el.style.touchAction = "pan-y pinch-zoom";
    el.addEventListener("pointerdown", (e) => {
      if (e.pointerId === GHOST || e.button) return;
      // Otherwise a finger would belong to the key it touched first.
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      down(e.pointerId);
    });
    el.addEventListener("pointerenter", (e) => {
      if (!(e.buttons & 1)) return;
      down(e.pointerId);
      this.push(key, true);
    });
    for (const type of ["pointerup", "pointerleave", "pointercancel"] as const) el.addEventListener(type, (e) => up(e.pointerId));
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      typed = true;
      if (!e.repeat) down(KEYBOARD);
    });
    el.addEventListener("keyup", () => up(KEYBOARD));
    el.addEventListener("blur", () => {
      up(KEYBOARD);
      typed = false;
    });
    // Screen readers do nothing but click. All other clicks were heard when the key went down.
    el.addEventListener("click", (e) => {
      if (!e.detail && !typed) this.pressed.push(key);
      typed = false;
    });
  }

  /** Moves the slab of a key like a finger does. The event does not bubble, so only the button itself hears of it. */
  private push({ el }: Block, down: boolean) {
    el.dispatchEvent(new PointerEvent(down ? "pointerdown" : "pointerup", { pointerId: GHOST }));
  }

  // --- layout -------------------------------------------------------------------------

  build({ grid, root }: Frame) {
    const { cols, viewCols, viewRows } = grid;
    this.span = viewCols < 50 ? 4 : 5;
    const bars = Math.ceil(cols / this.span);
    this.levels = new Float32Array(bars);
    this.hits = new Float32Array(bars);
    this.reach = 0.31 * Math.hypot(viewCols, viewRows);
    this.rings = [];
    this.measure(root);
  }

  private measure(root: HTMLElement) {
    const { top } = root.getBoundingClientRect();
    for (const block of this.blocks) {
      const box = block.el.getBoundingClientRect();
      block.x = box.left;
      block.y = box.top - top;
      block.w = box.width;
      block.h = box.height;
    }
  }

  // --- one frame ----------------------------------------------------------------------

  frame(frame: Frame) {
    const { time, dt, presence, root, layers, grid } = frame;
    ({ top: this.top, bottom: this.bottom } = root.getBoundingClientRect());
    if (presence < 0.04 || Math.abs(time - this.seen) > 0.6) this.begin(time);
    this.seen = time;
    this.breath = Math.min(3, this.breath + dt * 11);
    this.energy = Math.max(0, this.energy - dt * 0.2);

    for (const key of this.pressed) this.byHand(frame, key);
    this.pressed.length = 0;
    // A key that stays down keeps humming, and several of them wind the wall up.
    for (const key of this.fingers.values()) {
      if (time < key.again) continue;
      this.play(frame, key, 0.5);
      this.energy = Math.min(1, this.energy + 0.09 * this.fingers.size);
    }
    this.pianola(frame);

    rest(frame, BASE);
    // A pond at rest is flat. It also keeps the ground below the labels.
    for (let i = 0; i < grid.n; i += 1) layers.height[i] *= 0.45;
    this.paintFlood(frame);
    this.paintBars(frame);
    this.paintCollars(frame);
    this.paintRings(frame);
  }

  /** When it gets wild the whole wall sways with the beat. */
  pose({ time }: Frame) {
    return { rz: Math.sin((time / QUAVER / 4) * TAU) * 0.011 * smooth(0.4, 1, this.energy) };
  }

  private begin(time: number) {
    this.rings = [];
    this.flood = null;
    this.energy = 0;
    // The clock may have been set back since.
    for (const key of this.keys) Object.assign(key, { done: false, hit: -9, again: 0 });
    this.missing = BANKS.map((_, bank) => this.keys.filter((key) => key.bank === bank).length);
    for (const { key } of this.ghosts) this.push(key, false);
    this.ghosts = [];
    this.rewind(time);
  }

  private rewind(at: number) {
    this.next = at;
    this.riff = this.slot = this.played = 0;
  }

  /** Sounds a key and throws its paint into the pond. */
  private play(frame: Frame, key: Block, power: number) {
    const { cell } = frame.grid;
    key.hit = frame.time;
    key.again = frame.time + 0.42;
    this.splash(key.x + key.w / 2, key.y + key.h / 2, key.w / 2 / cell, key.h / 2 / cell, key.bank, power);
    this.sing(frame, key.step, 0.34 * power);
  }

  /** The faster somebody plays, the smaller the splashes, or nobody could tell them apart. */
  private splash(x: number, y: number, w: number, h: number, bank: number, power: number) {
    this.rings.push({ x, y, w, h, bank, power, reach: this.reach * (1 - 0.55 * this.energy), age: 0, radius: 0 });
  }

  private sing({ sound }: Frame, step: number, gain: number) {
    if (this.breath < 1) return;
    this.breath -= 1;
    sound.note(step, gain);
  }

  private byHand(frame: Frame, key: Block) {
    const { grid, root, time } = frame;
    this.measure(root);
    this.rewind(time + QUIET);
    this.play(frame, key, 1);
    this.energy = Math.min(1, this.energy + 0.17);
    const at = ((key.x + key.w / 2) / grid.cell + MARGIN) / this.span - 0.5;
    for (let b = 0; b < this.hits.length; b += 1) this.hits[b] = Math.max(this.hits[b], 0.6 * Math.exp(-((b - at) ** 2) / 3));
    if (key.done) return;
    key.done = true;
    this.missing[key.bank] -= 1;
    if (this.missing[key.bank]) return;
    // A complete bank floods the wall in its colour. All 35 keys flood it in every colour, and the game starts over.
    const all = this.missing.every((left) => !left);
    const [x, y] = [key.x + key.w / 2, key.y + key.h / 2];
    this.flood = { x, y, at: time, radius: 0, banks: all ? [0, 1, 2, 3] : [key.bank] };
    this.energy = 1;
    const cheer = all ? this.keys : this.keys.filter((other) => other.bank === key.bank);
    cheer.forEach((other, k) => this.ghosts.push({ key: other, from: time + 0.25 + k * 0.085, until: time + 0.5 + k * 0.085, down: false }));
    frame.shock(x, y + this.top, 1.15);
    if (!all) return;
    for (const other of this.keys) other.done = false;
    this.missing = BANKS.map((_, bank) => this.keys.filter((other) => other.bank === bank).length);
  }

  /** The wall between the keys sounds like the nearest one. */
  tap(frame: Frame, x: number, y: number) {
    const away = (key: Block) => Math.hypot(Math.max(key.x - x, x - key.x - key.w, 0), Math.max(key.y + this.top - y, y - this.top - key.y - key.h, 0));
    const { bank, step } = this.keys.reduce((a, b) => (away(b) < away(a) ? b : a));
    this.splash(x, y - this.top, 0, 0, bank, 1);
    this.rewind(frame.time + QUIET);
    this.energy = Math.min(1, this.energy + 0.1);
    this.sing(frame, step, 0.3);
    frame.shock(x, y, 0.7);
  }

  // --- the player piano -----------------------------------------------------------------

  private pianola(frame: Frame) {
    const { time, presence, speaking, height, grid } = frame;
    for (const ghost of this.ghosts) {
      if (ghost.down || time < ghost.from) continue;
      ghost.down = true;
      this.push(ghost.key, true);
      this.sing(frame, ghost.key.step, 0.22);
    }
    this.ghosts = this.ghosts.filter(({ key, until }) => {
      if (time >= until) this.push(key, false);
      return time < until;
    });
    if (presence < 0.5 || speaking) this.next = Math.max(this.next, time + 0.25);
    if (time < this.next) return;
    const seen = this.keys.filter((key) => key.y + this.top > grid.cell * 4 && key.y + key.h + this.top < height - grid.cell * 5);
    const banks = [0, 1, 2, 3].filter((bank) => seen.some((key) => key.bank === bank));
    const sound = RIFFS[this.riff][this.slot];
    if (banks.length && sound !== ".") {
      this.measure(frame.root);
      for (const voice of sound) {
        // On a phone only some of the banks are in sight. They share the voices of the others.
        const bank = banks[Math.floor((Number(voice) * banks.length) / 4)];
        const keys = seen.filter((key) => key.bank === bank);
        // The hand wanders in small steps, so the notes make a tune.
        const hand = (this.hands[bank] = (this.hands[bank] + [1, 2, 1, keys.length - 1][Math.floor(this.roll() * 4)]) % keys.length);
        this.ghosts.push({ key: keys[hand], from: time, until: time + 0.24, down: true });
        this.push(keys[hand], true);
        this.play(frame, keys[hand], 0.8);
      }
    }
    // A little swing: the notes between the beats come late.
    this.next = Math.max(this.next, time - 0.05) + QUAVER * (this.slot % 2 ? 0.88 : 1.12);
    this.slot = (this.slot + 1) % 8;
    if (this.slot) return;
    // Never the same riff twice in a row, and a breath after every phrase of four.
    this.riff = (this.riff + 1 + Math.floor(this.roll() * (RIFFS.length - 1))) % RIFFS.length;
    this.played += 1;
    if (this.played % 4 === 0) this.next += QUAVER * 4;
  }

  private roll() {
    return hash((this.dice += 1), 11);
  }

  // --- painting -------------------------------------------------------------------------

  /** Column and row of a place in the section, as fractions of a cube. */
  private column(grid: Grid, x: number) {
    return x / grid.cell + MARGIN - 0.5;
  }

  private row(grid: Grid, y: number) {
    return (y + this.top) / grid.cell + MARGIN - 0.5;
  }

  private paintFlood({ grid, layers, time }: Frame) {
    const { flood } = this;
    if (!flood) return;
    const { cols, rows, cell } = grid;
    const col = this.column(grid, flood.x);
    const row = this.row(grid, flood.y);
    const stay = flood.banks.length > 1 ? STAY_EACH : STAY;
    const front = (time - flood.at) * TIDE;
    this.bob(grid, col, row, 0, 0, flood.radius, front, 34);
    flood.radius = front;
    let over = true;
    let i = 0;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1, i += 1) {
        const x = c - col;
        const y = r - row;
        const since = (front - Math.sqrt(x * x + y * y)) / TIDE;
        if (since < 0) over = false;
        const wave = Math.floor(since / stay);
        if (since < 0 || wave > flood.banks.length) continue;
        const t = (since - wave * stay) / 0.2;
        if (t < 1) {
          layers.height[i] += cell * 3 * Math.sin(Math.PI * t);
          grid.spinAxis[i] = Math.abs(x) > Math.abs(y) ? 1 : 0;
          grid.spinQuarters[i] = Math.sign(grid.spinAxis[i] ? x : y) || 1;
          grid.spinTime[i] = 0.26;
        }
        if (wave === flood.banks.length) continue;
        over = false;
        layers.color[i] = BANKS[flood.banks[wave]].paint;
        layers.edge[i] = BANKS[flood.banks[wave]].side;
      }
    }
    if (over) this.flood = null;
  }

  /** The harder somebody plays, the higher the ground dances: an equaliser that stands behind the keys. */
  private paintBars({ grid, layers, time, dt, speaking }: Frame) {
    const { levels, hits, span } = this;
    const { cols, rows, cell, viewRows } = grid;
    const drive = speaking ? 0 : smooth(0.18, 0.9, this.energy);
    const floor = Math.min(rows, Math.round(this.bottom / cell) + MARGIN);
    for (let b = 0; b < levels.length; b += 1) {
      hits[b] *= Math.exp(-dt * 3.4);
      // A slow skyline, a quick flutter on top, and a jump wherever a key was hit.
      const goal = drive * clamp(noise(b * 0.4, time * 0.9) * 0.9 + noise(b * 1.7, time * 2.6) * 0.4 - 0.24 + hits[b], 0.08, 1);
      levels[b] += (goal - levels[b]) * (1 - Math.exp(-dt * (goal > levels[b] ? 12 : 4)));
      const top = floor - Math.round(levels[b] * viewRows);
      for (let c = b * span; c < Math.min(cols, (b + 1) * span - 1); c += 1) {
        for (let r = Math.max(0, top); r < floor; r += 1) {
          const i = r * cols + c;
          // On a flooded wall the bars are a darker shade of the flood.
          layers.color[i] = layers.color[i] === BASE ? BAR.paint : layers.edge[i];
          layers.edge[i] = BAR.side;
          layers.height[i] += cell * 1.5;
          grid.spinAxis[i] = 0;
          grid.spinQuarters[i] = -1;
          grid.spinTime[i] = 0.14;
        }
      }
    }
  }

  /** Paint sticks around every key the visitor has played. In a bank that is nearly complete the last keys call for it. */
  private paintCollars({ grid, layers, time }: Frame) {
    const { cols, rows, cell } = grid;
    for (const key of this.keys) {
      const left = this.missing[key.bank];
      if (!key.done && (!left || left > 2 || (time * 1.5) % 1 > 0.5)) continue;
      const { paint, side } = BANKS[key.bank];
      const height = cell * (0.9 + 0.8 * Math.exp((key.hit - time) * 5));
      const [c0, r0, c1, r1] = this.under(grid, key);
      for (let r = Math.max(0, r0 - 1); r <= Math.min(rows - 1, r1); r += 1) {
        for (let c = c0 - 1; c <= Math.min(cols - 1, c1); c += 1) {
          const i = r * cols + c;
          layers.color[i] = paint;
          layers.edge[i] = side;
          layers.height[i] = height;
        }
      }
    }
  }

  private paintRings({ grid, layers, dt }: Frame) {
    const { cols, rows, cell } = grid;
    const crowd = this.rings.length - CROWD;
    this.rings.forEach((ring, k) => (ring.age += ((dt * SPEED) / ring.reach) * (k < crowd ? 2.5 : 1)));
    this.rings = this.rings.filter((ring) => ring.age < 1);
    // From the oldest to the youngest: where two of them meet, the fresh paint wins.
    for (const ring of this.rings) {
      const { w, h } = ring;
      const before = ring.radius;
      const radius = (ring.radius = 1 + ring.reach * (1 - (1 - ring.age) ** 1.3));
      const power = ring.power * (1 - ring.age);
      const band = 2 + 1.8 * power;
      const spin = clamp((band * dt * 0.5) / (radius - before), 0.09, 0.2);
      const { paint, side } = BANKS[ring.bank];
      const col = this.column(grid, ring.x);
      const row = this.row(grid, ring.y);
      this.bob(grid, col, row, w, h, Math.max(before, 0.5), radius, 15 * power);
      const c0 = Math.max(0, Math.ceil(col - w - radius));
      const c1 = Math.min(cols - 1, Math.floor(col + w + radius));
      const r1 = Math.min(rows - 1, Math.floor(row + h + radius));
      for (let r = Math.max(0, Math.ceil(row - h - radius)); r <= r1; r += 1) {
        const y = Math.max(0, Math.abs(r - row) - h);
        for (let c = c0; c <= c1; c += 1) {
          const x = Math.max(0, Math.abs(c - col) - w);
          const behind = radius - Math.sqrt(x * x + y * y);
          if (behind < 0 || behind >= TAIL) continue;
          const i = r * cols + c;
          layers.height[i] = Math.min(cell * 3, layers.height[i] + cell * power * RIPPLE[(behind * 8) | 0]);
          if (behind > band) continue;
          layers.color[i] = paint;
          layers.edge[i] = side;
          grid.spinAxis[i] = x > y ? 1 : 0;
          grid.spinQuarters[i] = Math.sign(x > y ? c - col : r - row) || 1;
          grid.spinTime[i] = spin;
        }
      }
    }
  }

  /** The cubes of a slab right now, rounded like the wall does it: from column and row, up to column and row. */
  private under({ cell }: Grid, { el }: Block) {
    const box = el.getBoundingClientRect();
    return [box.left, box.top, box.right, box.bottom].map((v) => Math.round(v / cell) + MARGIN);
  }

  /** Slabs are boats on this pond: a wave that passes under them lifts them. */
  private bob(grid: Grid, col: number, row: number, w: number, h: number, from: number, to: number, kick: number) {
    const { cols, rows, cell, heightV } = grid;
    for (const block of this.blocks) {
      const x = Math.max(0, Math.abs((block.x + block.w / 2) / cell + MARGIN - 0.5 - col) - w);
      const y = Math.max(0, Math.abs((block.y + block.h / 2 + this.top) / cell + MARGIN - 0.5 - row) - h);
      const d = Math.sqrt(x * x + y * y);
      if (d <= from || d > to) continue;
      const [c0, r0, c1, r1] = this.under(grid, block);
      for (let r = Math.max(0, r0); r < Math.min(rows, r1); r += 1) {
        for (let c = c0; c < Math.min(cols, c1); c += 1) heightV[r * cols + c] += cell * kick;
      }
    }
  }
}
