import { themes } from "../../content/themes";
import { hex } from "../color";
import { MARGIN, type Grid } from "../grid";
import { digitMask, rasterise } from "../lettering";
import { clamp } from "../math";
import { areaCells, type Frame, type Scene } from "../scene";
import { rest } from "./plain";

const theme = themes.bits;
const BASE = hex(theme.base);
const PIT = hex(theme.back);
/** Switches and wires with and without current. */
const ON = { paint: hex(theme.a), side: hex(theme.plateSide) };
/** Lighter than the theme's grey, or nobody could read the zeros. */
const OFF = { paint: hex("#7D6A9A"), side: hex(theme.b) };
/** On the screen a character is pink. A byte without one is only a number, and that is white. */
const LETTER = { paint: hex(theme.c), side: hex(theme.keySide) };
const NUMBER = { paint: hex(theme.wellInk), side: hex(theme.b) };

/** The switches spell this while the visitor scrolls by. */
const WORD = "FLORIAN";

/** What a cube belongs to. The rest is ground. */
const [HOUSING, SLAB, WIRE, SCREEN] = [1, 2, 3, 4];

/** Entries per second in the memory of the byte, and seconds a flip takes through a switch and along its wire. */
const TICKS = 120;
const [TIP, TRAVEL] = [0.13, 0.24];
/** Cubes per second at which a new letter spreads, and at which current runs. */
const SPREAD = 95;
const CURRENT = 15;
/** Cubes from one charge to the next. */
const SPACING = 7;
/** Seconds a full byte trembles before it blows, and seconds from one falling bit to the next. */
const BANG = 1.25;
const CARRY = 0.1;

const isCharacter = (byte: number) => byte > 32 && byte < 127;

const meaning = (byte: number) =>
  isCharacter(byte) ? `the character ${String.fromCharCode(byte)}` : byte === 32 ? "a space" : byte > 127 ? "beyond ASCII" : "a control character";

type Box = { c: number; r: number; w: number; h: number };

/**
 * One byte. Every cube looks a little into the past, the further the longer its way from the
 * switch: so a flip runs through the rocker, along the wire and across the letter all by itself.
 */
export class Bits implements Scene {
  readonly back = PIT;

  private panel!: HTMLElement;
  private status!: HTMLElement;
  private buttons: HTMLButtonElement[] = [];
  /** What the visitor did since the last frame: switches pressed, a key typed. */
  private pressed: number[] = [];
  private typed = 0;
  private hover = -1;
  private held = -1;
  private focus = -1;

  private byte = 0;
  /** Has the visitor taken over? Then scrolling leaves the switches alone. */
  private byHand = false;
  private awake = false;
  private seen = -9;
  private pinned = false;
  /** When to tell screen readers about the letter. */
  private news = Infinity;
  /** Seconds since all eight went on, or -1. */
  private full = -1;

  /** The byte during the last second, as a ring. */
  private readonly past = new Uint8Array(128);
  private tick = 0;
  private pictures: Uint8Array[] = [];
  private readonly pen = document.createElement("canvas").getContext("2d");

  private plan = "";
  private screen: Box = { c: 0, r: 0, w: 1, h: 1 };
  private slabs: Box[] = [];
  /** How far each switch is tipped, 1 = all the way. */
  private readonly tipped = new Float32Array(8);
  /** Height of the pivot and of the two ends of a rocker above and below it, in cubes. */
  private swing = 3;
  /** One entry per cube: its part, the bits it listens to, how many ticks later it hears of them ... */
  private cells = new Int32Array(0);
  private role = new Uint8Array(0);
  private bits = new Uint8Array(0);
  private late = new Uint8Array(0);
  /** ... its place on the rocker (-1 top, 1 bottom) or on the way of the current, the digits cut into it ... */
  private along = new Float32Array(0);
  private cut = new Uint8Array(0);
  /** ... which way it rolls (1 down, 2 right, negative the other way), what it heard last and how it was painted. */
  private roll = new Int8Array(0);
  private last = new Uint8Array(0);
  private was = new Uint32Array(0);

  wire(root: HTMLElement) {
    this.panel = root.querySelector("#switches") as HTMLElement;
    this.status = this.panel.querySelector("[role=status]") as HTMLElement;
    this.buttons = Array.from(this.panel.querySelectorAll("button"));
    // Inside the well its label would carry the buttons along and clip them.
    root.querySelector("[data-block=well]")?.after(this.panel);
    this.buttons.forEach((button, k) => {
      const release = () => (this.held = -1);
      button.addEventListener("click", () => this.pressed.push(k));
      button.addEventListener("pointerenter", (e) => (this.hover = e.pointerType === "mouse" ? k : -1));
      button.addEventListener("pointerleave", () => (this.hover = this.held = -1));
      button.addEventListener("pointerdown", () => (this.held = k));
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") this.held = k;
      });
      button.addEventListener("keyup", release);
      button.addEventListener("focus", () => (this.focus = button.matches(":focus-visible") ? k : -1));
      button.addEventListener("blur", () => (this.focus = this.held = -1));
    });
    // Whatever is typed here is a byte as well.
    addEventListener("keydown", (e) => {
      const shortcut = (e.ctrlKey || e.metaKey || e.altKey) && !e.getModifierState("AltGraph");
      const elsewhere = e.target instanceof HTMLElement && e.target.matches("input, textarea, select");
      if (!shortcut && !elsewhere && /^[!-~]$/.test(e.key)) this.typed = e.key.charCodeAt(0);
    });
  }

  // --- layout -------------------------------------------------------------------------

  build(frame: Frame) {
    this.lay(frame);
  }

  /** Finds the bare wall between navigation and text, and sets out switches, wires and screen on it. */
  private lay(frame: Frame) {
    const { grid, area, root } = frame;
    const { n, cols, viewCols, viewRows, cell } = grid;
    const free = areaCells(frame);
    const middle = free.row + free.rows / 2;
    const gap = viewCols < 50 ? 1 : 2;
    const stage = (root.querySelector("[data-stage]") as HTMLElement).getBoundingClientRect();
    let top = Math.max(MARGIN + 1, free.row - 3);
    let bottom = Math.min(MARGIN + viewRows - 1, free.row + free.rows + 3);
    for (const el of document.querySelectorAll("[data-block]")) {
      const own = root.contains(el);
      const box = el.getBoundingClientRect();
      const beside = box.right < area.x + cell * 2 || box.left > area.x + area.w - cell * 2;
      if (!box.width || beside || (!own && el.closest("[data-scene]"))) continue;
      const from = (box.top - (own ? stage.top : 0)) / cell + MARGIN;
      const to = from + box.height / cell;
      if (to < middle) top = Math.max(top, Math.ceil(to + gap));
      else if (from > middle) bottom = Math.min(bottom, Math.floor(from - gap));
    }
    const plan = [n, cols, free.col, free.cols, top, bottom].join();
    if (plan === this.plan) return;
    this.plan = plan;

    this.role = new Uint8Array(n);
    this.bits = new Uint8Array(n);
    this.late = new Uint8Array(n);
    this.along = new Float32Array(n);
    this.cut = new Uint8Array(n);
    this.roll = new Int8Array(n).fill(1);
    this.last = new Uint8Array(n);
    this.was = new Uint32Array(n);
    this.pictures = [];
    const tall = bottom - top;
    // A wide wall reads like an equation: eight digits, then the letter. A narrow one is stacked.
    const wide = free.cols > tall * 1.5;
    const room = wide ? free.cols - tall - 1 : viewCols;
    const finger = Math.max(4, Math.ceil(43 / cell));
    const perRow = room + 1 >= finger * 8 ? 8 : 4;
    const pitch = clamp(Math.floor((room + 1) / perRow), finger, 9);
    const w = pitch - 1;
    const lanes = wide && perRow === 8 ? 8 : 0;
    const h = lanes ? tall - lanes - 2 : wide ? (tall - 1) >> 1 : perRow === 8 ? clamp(Math.round(tall * 0.34), 6, 12) : clamp(Math.round(tall * 0.2), 5, 9);
    const left = wide ? free.col : MARGIN + ((viewCols - perRow * pitch + 1) >> 1);
    const first = lanes ? top + 1 : wide ? top : bottom - (8 / perRow) * (h + 1) + 1;
    this.swing = viewCols < 50 ? 2.6 : 3.2;
    this.slabs = Array.from({ length: 8 }, (_, k) => ({ c: left + (k % perRow) * pitch, r: first + Math.floor(k / perRow) * (h + 1), w, h }));
    const height = wide ? tall : first - top - 3;
    const width = wide ? free.col + free.cols - left - perRow * pitch - 1 : Math.min(viewCols - 12, Math.round(height * 1.3));
    const screen = (this.screen = { c: wide ? left + perRow * pitch + 1 : MARGIN + ((viewCols - width) >> 1), r: top, w: width, h: height });

    // One tray holds the switches and, on a wide wall, their wires as well.
    const tray = wide ? top : first - 1;
    this.fill(cols, { c: left - 1, r: tray, w: perRow * pitch + 1, h: bottom - tray }, (i) => (this.role[i] = HOUSING));
    this.slabs.forEach((slab, k) => {
      const down = wide && k < perRow;
      this.setSlab(cols, slab, k, down);
      const x = slab.c + (w >> 1);
      const y = down ? slab.r + h : slab.r - 1;
      if (wide) {
        // The switch furthest away takes the outermost lane, so no wire ever crosses another.
        const lane = lanes ? bottom - 1 - k : first + h;
        return this.setWire(cols, k, [[x, y], [x, lane], [screen.c - 1, lane]]);
      }
      const aisle = k < perRow ? x : k % 4 < 2 ? slab.c + w : slab.c - 1;
      const start = aisle === x ? [[x, y]] : [[x, y], [aisle, y]];
      const out = Math.max(screen.c - aisle, aisle - screen.c - width + 1);
      if (out <= 0) return this.setWire(cols, k, [...start, [aisle, top + height]]);
      // Wires that start beside the screen go up there and enter it from the side, the outer ones higher.
      const lane = top + Math.round(height * (0.88 - (0.62 * out) / (screen.c - MARGIN)));
      this.setWire(cols, k, [...start, [aisle, lane], [aisle < screen.c ? screen.c - 1 : screen.c + width, lane]]);
    });
    const entry = wide ? { c: screen.c, r: bottom - Math.max(1, lanes / 2) } : { c: screen.c + width / 2, r: top + height };
    this.fill(cols, screen, (i, c, r) => {
      const [x, y] = [c - entry.c, r - entry.r];
      this.role[i] = SCREEN;
      this.along[i] = Math.hypot(x, y);
      this.late[i] = (TIP + TRAVEL + this.along[i] / SPREAD) * TICKS;
      this.roll[i] = Math.abs(x) > Math.abs(y) ? Math.sign(x) * 2 : Math.sign(y) || -1;
    });
    this.cells = Int32Array.from(this.role.keys()).filter((i) => this.role[i]);
    this.buttons.forEach(({ style }, k) => {
      const { c, r } = this.slabs[k];
      style.left = `${(c - MARGIN - 0.5) * cell}px`;
      style.top = `${(r - MARGIN - 0.5) * cell}px`;
      style.width = `${pitch * cell}px`;
      style.height = `${(h + 1) * cell}px`;
    });
  }

  private fill(cols: number, { c, r, w, h }: Box, set: (i: number, c: number, r: number) => void) {
    for (let y = r; y < r + h; y += 1) for (let x = c; x < c + w; x += 1) set(y * cols + x, x, y);
  }

  private setSlab(cols: number, slab: Box, k: number, down: boolean) {
    const { w, h } = slab;
    // The digits: a ring and a bar. A narrow switch is a ring itself while it is off, and a bar while it is on.
    const ring = w > 4 ? { w: w - 2, h: Math.min(h - 4, w * 2 - 3) } : { w: w - 2, h: Math.round(h * 0.46) };
    const x0 = (w - ring.w) >> 1;
    const y0 = (h - ring.h) >> 1;
    const stroke = ring.w > 5 ? 2 : 1;
    this.fill(cols, slab, (i, c, r) => {
      const [x, y] = [c - slab.c - x0, r - slab.r - y0];
      const v = (r - slab.r + 0.5) / h;
      this.role[i] = SLAB;
      this.bits[i] = 128 >> k;
      this.along[i] = v * 2 - 1;
      this.late[i] = (down ? v : 1 - v) * TIP * TICKS;
      this.roll[i] = down ? 1 : -1;
      if (x < 0 || y < 0 || x >= ring.w || y >= ring.h) return;
      if (w <= 4) return void (this.cut[i] = 1);
      const [dx, dy] = [Math.min(x, ring.w - 1 - x), Math.min(y, ring.h - 1 - y)];
      if ((dx < stroke || dy < stroke) && dx + dy > 0) this.cut[i] |= 1;
      if (dx >= ((ring.w - 1) >> 1) || (x < ring.w / 2 && y === 1)) this.cut[i] |= 2;
    });
  }

  /** Lays a wire along the given corners. Wires may share cubes, which then listen to all of their switches. */
  private setWire(cols: number, k: number, corners: number[][]) {
    const way: number[][] = [];
    let [x, y] = corners[0];
    for (const [toX, toY] of corners) {
      const [dx, dy] = [Math.sign(toX - x), Math.sign(toY - y)];
      for (; x !== toX || y !== toY; x += dx, y += dy) way.push([y * cols + x, dx * 2 || dy]);
    }
    way.push([y * cols + x, way.length ? way[way.length - 1][1] : -1]);
    way.forEach(([i, roll], step) => {
      this.role[i] = WIRE;
      this.bits[i] |= 128 >> k;
      this.along[i] = step - way.length + k * 2.4;
      this.late[i] = (TIP + (TRAVEL * step) / way.length) * TICKS;
      this.roll[i] = roll;
    });
  }

  /** The picture of a byte on the screen: its character, or its number if there is none to print. */
  private draw(grid: Grid, byte: number) {
    const { c, r, w, h } = this.screen;
    const { cols } = grid;
    const picture = (this.pictures[byte] = new Uint8Array(w * h));
    const text = isCharacter(byte) ? String.fromCharCode(byte) : String(byte);
    if (isCharacter(byte) && this.pen) {
      // All characters share one size and one baseline: an o is smaller than an O, and a comma stays at the bottom.
      this.pen.font = `100px "Gasoek One"`;
      const ink = this.pen.measureText(text);
      const up = ink.actualBoundingBoxAscent;
      const inkH = up + ink.actualBoundingBoxDescent;
      const scale = Math.min((w - 2) / (ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight), (h - 2) / Math.max(82, inkH));
      const rows = Math.round(inkH * scale);
      const y = clamp(Math.round(r + 1 + (h - 2 - 82 * scale) / 2 + (80.4 - up) * scale), r + 1, r + h - 1 - rows);
      const cover = new Float32Array(grid.n);
      rasterise(grid, text, c + 1 - MARGIN, y - MARGIN, w - 2, rows, cover);
      this.fill(cols, this.screen, (i, x, q) => (picture[(q - r) * w + x - c] = cover[i] > 0.66 ? 1 : 0));
      return picture;
    }
    const digitW = Math.min(Math.floor((w - 1) / text.length) - 1, Math.floor(h / 2));
    const digitH = Math.min(h - 2, digitW * 2 + 1);
    const x0 = (w - text.length * (digitW + 1) + 1) >> 1;
    const y0 = (h - digitH) >> 1;
    Array.from(text).forEach((digit, k) => {
      const mask = digitMask(Number(digit), digitW, digitH);
      mask.forEach((on, i) => (picture[(y0 + ((i / digitW) | 0)) * w + x0 + k * (digitW + 1) + (i % digitW)] = on));
    });
    return picture;
  }

  // --- the byte -----------------------------------------------------------------------

  frame(frame: Frame) {
    this.live(frame);
    this.was.set(frame.layers.color);
    rest(frame, BASE);
    if (!frame.speaking) this.paint(frame);
    if (this.full >= 0) this.blow(frame);
  }

  private live(frame: Frame) {
    const { time, presence, progress } = frame;
    const here = presence > 0.04 && Math.abs(time - this.seen) < 0.6;
    this.seen = time;
    if (!here) {
      // Whoever comes back finds all switches off, and they obey the scrolling again.
      if (this.byHand) this.status.textContent = "";
      this.awake = this.byHand = false;
      this.full = -1;
      this.set(frame, 0);
      this.past.fill(0);
      this.last.fill(0);
    } else if (!this.awake && presence > 0.5) {
      this.awake = true;
      this.lay(frame);
    }
    if (this.awake) {
      for (const k of this.pressed) this.flip(frame, k);
      if (this.typed) this.take(frame, this.typed);
      if (!this.byHand) this.set(frame, WORD.charCodeAt(Math.min(WORD.length - 1, Math.floor(progress * WORD.length))));
      this.overflow(frame);
    }
    this.pressed.length = this.typed = 0;
    // The buttons only lie on the switches while the stage is pinned. Until then the wall itself takes the clicks.
    if (this.pinned !== presence > 0.995) this.panel.toggleAttribute("data-live", (this.pinned = !this.pinned));
    if (time > this.news) {
      this.news = Infinity;
      this.status.textContent = `${this.byte} is ${meaning(this.byte)}.`;
    }
    const tick = Math.floor(time * TICKS);
    for (let t = Math.max(this.tick + 1, tick - 127); t <= tick; t += 1) this.past[t & 127] = this.byte;
    this.tick = tick;
  }

  private set(frame: Frame, byte: number) {
    if (byte === this.byte) return;
    this.byte = byte;
    this.news = this.byHand ? frame.time + 0.9 : Infinity;
    if (this.awake) frame.sound.note(byte % 13, 0.24);
    this.buttons.forEach((button, k) => {
      const on = (byte & (128 >> k)) !== 0;
      button.setAttribute("aria-pressed", String(on));
      button.setAttribute("aria-label", `Bit ${128 >> k}, ${on ? "on" : "off"}`);
    });
  }

  /** From here on the byte belongs to the visitor. */
  private take(frame: Frame, byte: number) {
    if (this.full > BANG) return;
    this.byHand = true;
    this.set(frame, byte);
  }

  private flip(frame: Frame, k: number) {
    const { grid } = frame;
    const { c, r, w, h } = this.slabs[k];
    frame.shock(grid.screenX(c + w / 2), grid.screenY(r + h / 2), 0.5);
    this.take(frame, this.byte ^ (128 >> k));
  }

  tap(frame: Frame, x: number, y: number) {
    const i = frame.grid.at(x, y);
    if (!this.awake || this.role[i] < SLAB) return frame.shock(x, y, 0.9);
    if (this.role[i] === SLAB) return this.flip(frame, Math.clz32(this.bits[i]) - 24);
    // A click on the letter adds one, and the switches carry.
    frame.shock(x, y, 0.5);
    this.take(frame, (this.byte + 1) & 255);
  }

  /** All eight on: the byte is full. It trembles, blows, and one more makes 0, carried from bit to bit. */
  private overflow(frame: Frame) {
    const { grid, dt, sound } = frame;
    const before = this.full;
    if (before < 0 || (before < BANG && this.byte !== 255)) {
      this.full = this.byte === 255 ? 0 : -1;
      return;
    }
    const t = (this.full = before + dt);
    const beat = (at: number, length: number) => (at < 0 ? -1 : Math.floor(at / length));
    if (t < BANG) {
      if (beat(t, 0.12) !== beat(before, 0.12)) sound.note(5 + beat(t, 0.12), 0.26);
      return;
    }
    const { c, r, w, h } = this.screen;
    if (before < BANG) {
      frame.shock(grid.screenX(c + w / 2), grid.screenY(r + h / 2), 2.4);
      const picture = this.pictures[255] ?? this.draw(grid, 255);
      this.fill(grid.cols, this.screen, (i, x, y) => {
        if (picture[(y - r) * w + x - c]) grid.burstV[i] = 9;
      });
    }
    const fallen = beat(t - BANG - 0.35, CARRY);
    if (fallen < 8 && fallen !== beat(before - BANG - 0.35, CARRY)) {
      this.set(frame, (255 << (fallen + 1)) & 255);
      this.news = Infinity;
      if (fallen === 7) this.status.textContent = "All eight on is 255. One more, and the byte starts again at 0.";
    }
    if (t > BANG + 2) this.full = -1;
  }

  // --- drawing ------------------------------------------------------------------------

  private paint({ grid, layers, time }: Frame) {
    const { cells, role, bits, late, along, cut, roll, last, was, past, tick, screen, slabs, swing, tipped } = this;
    const { cell, cols } = grid;
    const flow = time * CURRENT;
    const slope = Math.atan((2 * swing) / slabs[0].h);
    // A finger on a switch already tips it a little, whichever way it is going to go. As long as nobody
    // has touched them, an invisible hand strokes over all eight every few seconds.
    const hand = this.byHand ? -9 : (time % 5) / 0.1 - 1;
    for (let k = 0; k < 8; k += 1) tipped[k] = k === this.held ? 0.15 : k === this.hover || Math.abs(hand - k) < 1.2 ? 0.55 : 1;
    for (let q = 0; q < cells.length; q += 1) {
      const i = cells[q];
      const byte = past[(tick - late[i]) & 127];
      const part = role[i];
      let now = byte & bits[i] ? 1 : 0;
      let paint = PIT;
      let side = PIT;
      let height = -1.6;
      let tilt = 0;
      let glow = 0;
      if (part === SLAB) {
        const lean = (now ? 1 : -1) * tipped[Math.clz32(bits[i]) - 24];
        const state = now ? ON : OFF;
        height = swing * 0.45 + lean * along[i] * swing;
        tilt = -lean * slope;
        side = state.side;
        if (cut[i] & (1 + now)) height -= 1.7;
        else paint = state.paint;
      } else if (part === WIRE) {
        height = -1;
        if (now) {
          const place = (along[i] - flow) / SPACING;
          const charge = (place - Math.floor(place)) * SPACING < 2;
          paint = ON.paint;
          side = ON.side;
          height = charge ? 3.4 : -0.7;
          glow = charge ? 1 : 0;
        }
      } else if (part === SCREEN) {
        now = byte;
        const picture = this.pictures[byte] ?? this.draw(grid, byte);
        if (picture[(((i / cols) | 0) - screen.r) * screen.w + (i % cols) - screen.c]) {
          // Without current there is nothing but a dead 0.
          const ink = byte === 0 ? OFF : isCharacter(byte) ? LETTER : NUMBER;
          paint = ink.paint;
          side = ink.side;
          height = byte ? swing + 0.9 + 0.7 * Math.sin((along[i] - flow) * 0.45) : 0.8;
        }
      }
      if (now !== last[i]) {
        last[i] = now;
        const axis = Math.abs(roll[i]) - 1;
        grid.spinAxis[i] = axis;
        grid.spinQuarters[i] = Math.sign(roll[i]) * (part === SCREEN ? 2 : 1);
        grid.spinTime[i] = part === SCREEN ? 0.34 : 0.22;
        // Never kick what belongs to a text block or to the next section.
        if (paint !== PIT && grid.color[i] === was[i]) {
          grid.heightV[i] += cell * 42;
          if (paint === was[i]) grid.flip(i, grid.spinQuarters[i], axis, 0.34);
        }
      }
      layers.color[i] = paint;
      layers.edge[i] = side;
      layers.height[i] = cell * height;
      layers.tiltX[i] = tilt;
      layers.glow[i] = glow;
    }
    if (this.focus < 0) return;
    // The keyboard is here: the housing of this switch stands up.
    const { c, r, w, h } = slabs[this.focus];
    this.fill(cols, { c: c - 1, r: r - 1, w: w + 2, h: h + 2 }, (i) => {
      if (role[i] === SLAB) return;
      layers.color[i] = NUMBER.paint;
      layers.edge[i] = NUMBER.side;
      layers.height[i] = cell * 2;
      layers.glow[i] = 0;
    });
  }

  /** The end of a full byte: everything shakes, then a mint wave rolls over the whole wall. */
  private blow({ grid, layers, time }: Frame) {
    const { n, cols, cell } = grid;
    const { c, r, w, h } = this.screen;
    const t = this.full - BANG;
    const shake = t < 0 ? (this.full / BANG) ** 2 * 1.5 : 0;
    for (let i = 0; i < n; i += 1) {
      const x = (i % cols) - c - w / 2;
      const y = ((i / cols) | 0) - r - h / 2;
      if (t < 0) {
        layers.height[i] += cell * shake * Math.sin(time * 52 + x * 1.1 + y * 0.8);
        continue;
      }
      const behind = t * 85 - Math.hypot(x, y);
      if (behind < 0 || behind > 10) continue;
      grid.spinAxis[i] = Math.abs(x) > Math.abs(y) ? 1 : 0;
      grid.spinQuarters[i] = Math.sign(grid.spinAxis[i] ? x : y) || 1;
      grid.spinTime[i] = 0.24;
      layers.color[i] = ON.paint;
      layers.edge[i] = ON.side;
      layers.height[i] = cell * (0.6 + 4.4 * Math.sin((Math.PI * behind) / 10));
      layers.tiltX[i] = 0;
    }
  }
}
