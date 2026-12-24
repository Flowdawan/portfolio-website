import { themes } from "../../content/themes";
import { hex } from "../color";
import { MARGIN, type Grid } from "../grid";
import { digitMask } from "../lettering";
import { clamp, hash, lerp, smooth } from "../math";
import { areaCells, type Frame, type Scene } from "../scene";
import { rest } from "./plain";

const theme = themes.about;

/** Flat paints and what is on their sides. The first one is the bare wall. */
const [GROUND, SOOT, RED, BONE, YELLOW] = [0, 1, 2, 3, 4];
const FACE = [theme.base, theme.a, theme.b, theme.c, theme.base].map(hex);
const SIDE = [theme.base, theme.plateSide, theme.plateSide, theme.back, theme.back].map(hex);

/** The three pictures, one for each step of the story, and the seconds from one to the next. */
const [PHONE, WINDOW, NET] = [0, 1, 2];
const CHANGE = 1.1;

/**
 * The same nine blocks make every picture. On the phone they are apps, in the window the three
 * dots and the parts of a page, in the network three inputs, four neurons and two outputs.
 */
const APPS = [RED, YELLOW, SOOT, YELLOW, SOOT, RED, SOOT, RED, YELLOW];
const PARTS = [RED, YELLOW, BONE, RED, SOOT, SOOT, YELLOW, RED, SOOT];
const NEURONS = [SOOT, SOOT, SOOT, RED, RED, RED, RED, SOOT, SOOT];
const [HEADER, LINE, MORE, PICTURE, BUTTON, CURSOR] = [3, 4, 5, 6, 7, 8];
const OUTPUT = 7;
/** Who talks to whom in the network. */
const WIRES = ["03", "04", "14", "15", "25", "26", "37", "47", "57", "48", "58", "68"];
/** Cubes per second at which a pulse runs. */
const PULSE = 27;

/** What can open on the phone, each in the paint of its icon, and what it opens by itself: -1 is a call. */
const [CHAT, SWITCHES, MUSIC, CALL, SMILE] = [0, 1, 2, 3, 4];
const SHEET = [SOOT, RED, YELLOW, RED, YELLOW];
const TOUR = [4, -1, 5, 3, 2, -1, 7, 8, 6, -1, 1, 0];
/** Seconds it rings before it gives up. */
const RINGING = 3.6;

/** What the cursor visits by itself. Every third order at the button is one too many for the page. */
const ERRANDS = [BUTTON, PICTURE, HEADER, BUTTON, LINE];
const TOO_MANY = 3;
const WORKS = 3.2;

/** Cubes missing at the corners of a box, row by row. */
const CORNERS = [[], [1], [2, 1], [4, 2, 1, 1]];
/** A cursor for small and one for large windows: first and last cube of every row. */
const ARROWS = ["01 02 03 04 05 06 04 24 24", "01 02 03 04 05 06 07 08 09 05 36 36 47"].map((rows) => rows.split(" ").map((row) => [+row[0], +row[1]]));

/** Small pictures as formulas, so they come out well at any size: a paint for every x, y in -1..1. */
const FIGURES = [
  // mountains in the sun
  (x: number, y: number) => (Math.hypot(x - 0.42, y + 0.42) < 0.32 ? RED : y > Math.min(Math.abs(x + 0.36) * 1.1 - 0.1, Math.abs(x - 0.56) * 1.1 + 0.3) ? SOOT : YELLOW),
  // a heart
  (x: number, y: number) => {
    const a = x * 1.35;
    const b = 0.12 - y * 1.3;
    return (a * a + b * b - 1) ** 3 < a * a * b ** 3 ? RED : SOOT;
  },
  // play
  (x: number, y: number) => (x > -0.45 && Math.abs(y) < (0.75 - x) * 0.62 ? BONE : RED),
];
const HAPPY = (x: number, y: number) => {
  const d = Math.hypot(x, y);
  return (Math.abs(Math.abs(x) - 0.36) < 0.16 && Math.abs(y + 0.34) < 0.26) || (y > 0.16 && d > 0.54 && d < 0.88) ? SOOT : YELLOW;
};
const RECEIVER = (x: number, y: number) => {
  // Along the handle, which runs from the upper left to the lower right, and across it.
  const a = Math.abs(x + y) * 0.7;
  const b = (x - y) * 0.7;
  return a < 1.02 && b > -0.46 + Math.max(0, a - 0.7) * 0.8 && b < (a > 0.46 ? 0.42 : 0.02) ? BONE : RED;
};
type Figure = (x: number, y: number) => number;
const PLAIN: Figure[] = FACE.map((_, paint) => () => paint);

type Box = { x: number; y: number; w: number; h: number };
type Look = Box & { paint: number; z: number; round: number };
const look = (x: number, y: number, w: number, h: number, paint: number, z: number, round = 0): Look => ({ x, y, w, h, paint, z, round });
const apart = (b: Box, c: number, r: number) => Math.hypot(Math.max(b.x - c, c - b.x - b.w + 1, 0), Math.max(b.y - r, r - b.y - b.h + 1, 0));

type App = {
  kind: number;
  /** The icon it unfolds from. */
  from: Box;
  open: number;
  closing: boolean;
  since: number;
  /** How many things were done in it so far, and when the last one. */
  deeds: number;
  last: number;
  /** Which switches are on, one bit each, and where the knobs or bars stand, 0..1. */
  on: number;
  slide: Float32Array;
};

/** `at` says how far along the wire each of its cubes lies, 0..1. */
type Wire = { from: number; to: number; length: number; cells: number[]; at: number[] };
/** How far a pulse gets: 0 runs dry in the middle, 1 lights up one path, 2 lights up all of them. */
type Pulse = { wire: number; at: number; bright: number };
/** A wave through the bare wall around a box. With a paint, the cubes turn over and show it. */
type Ripple = Box & { radius: number; reach: number; power: number; paint: number };

export class About implements Scene {
  readonly back = hex(theme.back);
  private steps: Element[] = [];

  /** The picture as it is being painted: paint and height in cubes. Nothing is painted outside of `clip`. */
  private ink = new Uint8Array(0);
  private lift = new Float32Array(0);
  private readonly clip: Box = { x: 0, y: 0, w: 0, h: 0 };
  private whole: Box = this.clip;
  private cols = 1;
  /** The paints of the last frame, and which cubes of the window have crumbled. */
  private was = new Uint8Array(0);
  private gone = new Uint8Array(0);

  /** Cubes across an app icon. Everything else is measured by it. */
  private size = 6;
  /** Outlines of the three pictures; screen of the phone and page of the window. */
  private bodies: Box[] = [];
  private sheets: Box[] = [];
  /** Where the nine blocks belong in each picture, and where they are right now. */
  private looks: Look[][] = [];
  private now: Look[] = APPS.map(() => look(0, 0, 0, 0, 0, 0));
  private wires: Wire[] = [];
  private digits: Uint8Array[] = [];

  /** The picture on show: 0, 1 or 2, and everything in between on the way there. */
  private stage = 0;
  private aim = 0;
  private seen = -9;
  private born = Infinity;
  /** Time of the next thing that happens by itself, and how many have happened. */
  private next = 0;
  private round = 0;
  /** Where the last thing happened: cubes turn over away from it. */
  private focus = { x: 0, y: 0 };
  private ripples: Ripple[] = [];
  private lastNote = 0;

  /** Per block: is it in the air, is the pointer on it, when was it pressed? */
  private readonly aloft = new Uint8Array(9);
  private readonly up = new Float32Array(9);
  private readonly pressed = new Float32Array(9).fill(-9);
  private over = -1;
  private popped = 0;

  private app: App | null = null;
  private idle = 0;
  /** How far the ringing phone leans to the side. */
  private rock = 0;
  private second = -1;
  private clock = [0, 0, 0, 0];

  /** Where the cursor is going, and the block it will press there. */
  private goal = { x: 0, y: 0, block: -1 };
  /** The last click on the page runs across it: what the header and the picture showed before and show now. */
  private clicked = -9;
  private header = [RED, RED];
  private figures = [0, 0];
  private orders = 0;
  private works = -9;

  private pulses: Pulse[] = [];
  /** Until when neurons and wires stay lit. */
  private readonly flash = new Float32Array(9);
  private readonly lit = new Float32Array(WIRES.length);

  wire(root: HTMLElement) {
    this.steps = Array.from(root.querySelectorAll("[data-step]"));
  }

  // --- layout -------------------------------------------------------------------------

  build(frame: Frame) {
    const { grid, area, height, root } = frame;
    const { n, cols, rows, viewCols, cell } = grid;
    this.cols = cols;
    this.whole = { x: 0, y: 0, w: cols, h: rows };
    this.ink = new Uint8Array(n);
    this.lift = new Float32Array(n);
    this.was = new Uint8Array(n);
    this.gone = new Uint8Array(n).fill(this.stage > WINDOW ? 1 : 0);
    this.app = null;
    this.ripples = [];
    this.pulses = [];

    const free = areaCells(frame);
    let top = free.row + 2;
    // In wide windows the navigation lies across the area.
    for (const el of document.querySelectorAll("[data-block]")) {
      const box = el.getBoundingClientRect();
      if (el.closest("[data-scene]") || !box.width || box.top > height / 2 || box.right < area.x) continue;
      top = Math.max(top, Math.ceil(box.bottom / cell) + MARGIN + 2);
    }
    // In low ones the text beside it is so wide that it reaches into the area.
    let start = free.col;
    if (area.h > height * 0.8) for (const el of root.querySelectorAll("[data-step] [data-block]")) start = Math.max(start, Math.ceil(el.getBoundingClientRect().right / cell) + MARGIN + 1);
    let room = free.col + free.cols - start;
    let bottom = free.row + free.rows - (room > 38 ? 3 : 1);
    if (room < 28) {
      // A tablet held upright has no room beside the text, but plenty above it.
      const highest = Math.max(...this.steps.map((step) => (step.lastElementChild?.getBoundingClientRect().bottom ?? 0) - (step.firstElementChild?.getBoundingClientRect().top ?? 0)));
      start = MARGIN + 3;
      room = viewCols - 6;
      bottom = MARGIN + Math.floor((height - highest) / 2 / cell) - 1;
    }
    const tall = bottom - top;
    const wide = Math.min(room - (room > 38 ? 1 : 0), 46);
    const size = (this.size = wide >= 34 && tall >= 46 ? 6 : wide >= 27 && tall >= 38 ? 5 : 4);
    const big = size > 4;
    const [gap, rim, margin] = big ? [2, 2, 2] : [1, 1, 1];
    const centred = (w: number, h: number): Box => ({ x: Math.round(start + (room - w) / 2), y: Math.round(top + (tall - h) / 2), w, h });

    const across = 3 * size + 2 * gap;
    const broad = across + 2 * rim + (size > 5 ? 4 : 2);
    const phone = centred(broad, Math.min(tall, Math.round(broad * 1.72)));
    const lid = rim + 1;
    const screen = { x: phone.x + rim, y: phone.y + lid, w: phone.w - 2 * rim, h: phone.h - 2 * lid };
    const left = screen.x + (screen.w - across) / 2;
    const first = screen.y + screen.h - (big ? 5 : 3) - 3 * size - 4;
    const apps = APPS.map((paint, k) => look(left + (k % 3) * (size + gap), first + Math.floor(k / 3) * (size + 2), size, size, paint, 3.4, 1));

    const pane = centred(wide, Math.min(tall, Math.round(wide * (big ? 0.86 : 1))));
    const bar = big ? 8 : 5;
    const page = { x: pane.x + rim, y: pane.y + bar, w: wide - 2 * rim, h: pane.h - bar - rim };
    const dot = big ? 5 : 3;
    const head = Math.round(page.h * 0.27);
    const photo = Math.round(page.w * 0.42);
    const [x, y, w, h] = [page.x + margin, page.y + head + margin, page.w - photo - 3 * margin, page.h - head - 2 * margin];
    const key = big ? 6 : 5;
    const boxes = [
      ...[0, 1, 2].map((k) => [page.x + k * (dot + gap), pane.y + ((bar - dot) >> 1), dot, dot, 4.6, big ? 1 : 0]),
      [page.x, page.y, page.w, head, 2.8, 0],
      [x, y, w, 2, 2.7, 0],
      [x, y + 4, Math.round(w * 0.7), 2, 2.7, 0],
      [page.x + page.w - margin - photo, y, photo, h, 2.6, 0],
      [x, y + 8, Math.min(w, 16), key, 4, 1],
      [page.x + Math.round(page.w * 0.6), page.y + Math.round(head * 0.4), size, size, 6.5, 1],
    ];
    const parts = boxes.map(([bx, by, bw, bh, z, round], k) => look(bx, by, bw, bh, PARTS[k], z, round));

    const node = big ? size + 2 : 5;
    const pitch = (tall - node) / 3;
    const net = centred(wide, tall);
    const neurons = NEURONS.map((paint, k) => {
      const layer = k < 3 ? 0 : k < OUTPUT ? 1 : 2;
      const row = layer ? k - [0, 3, 6][layer] : k + 0.5;
      return look(net.x + Math.round((layer * (wide - node)) / 2), net.y + Math.round(row * pitch), node, node, big ? paint : RED, layer === 1 ? 4.6 : 4, big ? 2 : 1);
    });

    this.bodies = [phone, pane, net];
    this.sheets = [screen, page];
    this.looks = [apps, parts, neurons];
    this.goal = { ...parts[CURSOR], block: -1 };
    this.digits = big ? Array.from({ length: 10 }, (_, d) => (size > 5 ? digitMask(d, 4, 7) : digitMask(d, 3, 5))) : [];
    this.wires = WIRES.map((pair) => this.lay(neurons, +pair[0], +pair[1], node));
  }

  /** Collects the cubes of a wire, about two cubes thick, from the middle of one neuron to the middle of another. */
  private lay(neurons: Look[], from: number, to: number, node: number): Wire {
    const half = node >> 1;
    const [ax, ay, bx, by] = [neurons[from].x + half, neurons[from].y + half, neurons[to].x + half, neurons[to].y + half];
    const length = Math.hypot(bx - ax, by - ay);
    const wire: Wire = { from, to, length, cells: [], at: [] };
    for (let r = Math.min(ay, by) - 2; r <= Math.max(ay, by) + 2; r += 1) {
      for (let c = ax; c < bx; c += 1) {
        const x = c + 0.5 - ax;
        const y = r + 0.5 - ay;
        const at = (x * (bx - ax) + y * (by - ay)) / length ** 2;
        if (at < 0 || at > 1 || Math.abs(x * (by - ay) - y * (bx - ax)) / length > (node > 5 ? 0.98 : 0.72)) continue;
        wire.cells.push(r * this.cols + c);
        wire.at.push(at);
      }
    }
    return wire;
  }

  // --- drawing with cubes -----------------------------------------------------------

  private box(x: number, y: number, w: number, h: number, paint: number, z: number, round = 0) {
    const { clip, ink, lift, cols } = this;
    const x0 = Math.round(x);
    const x1 = Math.round(x + w);
    const y0 = Math.round(y);
    const y1 = Math.round(y + h);
    const cuts = CORNERS[round];
    for (let r = Math.max(y0, clip.y); r < Math.min(y1, clip.y + clip.h); r += 1) {
      const cut = cuts[Math.min(r - y0, y1 - 1 - r)] ?? 0;
      const end = Math.min(x1 - cut, clip.x + clip.w);
      for (let c = Math.max(x0 + cut, clip.x), i = r * cols + c; c < end; c += 1, i += 1) {
        ink[i] = paint;
        lift[i] = z;
      }
    }
  }

  /** A box on its way from one place to another. */
  private between(a: Box, b: Box, u: number, paint: number, z: number, round = 0) {
    this.box(lerp(a.x, b.x, u), lerp(a.y, b.y, u), lerp(a.w, b.w, u), lerp(a.h, b.h, u), paint, z, round);
  }

  /** From now on only what lies in a box is painted, itself on its way from one place to another. */
  private unfold(a: Box, b: Box, u: number) {
    this.clip.x = Math.round(lerp(a.x, b.x, u));
    this.clip.y = Math.round(lerp(a.y, b.y, u));
    this.clip.w = Math.round(lerp(a.w, b.w, u));
    this.clip.h = Math.round(lerp(a.h, b.h, u));
  }

  /** A small picture, its motif raised. Where the last click has not arrived yet it still shows the one before. */
  private figure({ x, y, w, h }: Box, z: number, figure: Figure, before = figure) {
    const { clip, ink, lift, cols } = this;
    const unit = Math.min(w, h) / 2;
    const ground = figure(-1, -1);
    for (let r = Math.max(y, clip.y); r < Math.min(y + h, clip.y + clip.h); r += 1) {
      for (let c = Math.max(x, clip.x); c < Math.min(x + w, clip.x + clip.w); c += 1) {
        const shown = figure === before || this.reached(c, r) ? figure : before;
        const paint = shown((c + 0.5 - x - w / 2) / unit, (r + 0.5 - y - h / 2) / unit);
        ink[r * cols + c] = paint;
        lift[r * cols + c] = z + (paint === ground ? 0 : 1.5);
      }
    }
  }

  /** Has the wave of the last click on the page come this far? */
  private reached(c: number, r: number) {
    return Math.hypot(c - this.focus.x, r - this.focus.y) < this.clicked;
  }

  /** Does this cube show what was painted here, and not a text block or the next section? */
  private mine({ fuse, color }: Grid, i: number) {
    return !fuse[i] && color[i] === FACE[this.was[i]];
  }

  private each(grid: Grid, { x, y, w, h }: Box, act: (i: number) => void) {
    for (let r = Math.round(y); r < Math.round(y + h); r += 1) {
      for (let i = r * grid.cols + Math.round(x), end = i + Math.round(w); i < end; i += 1) if (this.mine(grid, i)) act(i);
    }
  }

  /** Makes the cubes of a box hop. */
  private kick({ grid }: Frame, box: Box, speed: number) {
    this.each(grid, box, (i) => (grid.heightV[i] += grid.cell * speed));
  }

  private ripple({ x, y, w, h }: Box, reach: number, power: number, paint = GROUND) {
    this.ripples.push({ x, y, w, h, radius: 0, reach, power, paint });
  }

  private sing({ time, sound }: Frame, step: number, gain = 0.24) {
    if (Math.abs(time - this.lastNote) < 0.085) return;
    this.lastNote = time;
    sound.note(step, gain);
  }

  // --- one frame ----------------------------------------------------------------------

  frame(frame: Frame) {
    const { time, dt, presence, height } = frame;
    const aim = this.step(height);
    if (presence < 0.04 || Math.abs(time - this.seen) > 0.6) this.reset(aim);
    this.seen = time;
    if (presence > 0.5 && time < this.born) {
      this.born = time;
      this.next = time + (aim === PHONE ? 2 : 0.4);
    }
    if (aim !== this.aim) this.depart(frame, aim);
    // Always on its way to one of the three pictures, never stuck between two of them.
    const way = this.aim - this.stage;
    const pace = (dt / CHANGE) * Math.max(1, Math.abs(way) * 1.3);
    this.stage = Math.abs(way) <= pace ? this.aim : this.stage + Math.sign(way) * pace;
    if (this.stage === this.aim && presence > 0.5 && !frame.speaking) this.live(frame);

    rest(frame, FACE[GROUND]);
    this.ink.fill(GROUND);
    this.unfold(this.whole, this.whole, 1);
    this.rock = 0;
    if (!frame.speaking) {
      if (this.stage < NET) this.paintBody(frame);
      if (this.stage > WINDOW) this.paintWires(frame);
      for (let k = 0; k < CURSOR; k += 1) this.paintBlock(frame, k);
      if (this.stage === WINDOW) this.paintWorks(time - this.works);
      this.paintBlock(frame, CURSOR);
      if (this.app) this.paintApp(frame, this.app);
      const { x, y, w } = this.sheets[PHONE];
      if (!this.stage) this.box(x + w / 2 - 1, y + 1, 2, this.size > 4 ? 2 : 1, SOOT, -1);
    }
    this.runRipples(frame);
    this.print(frame);
  }

  /** The step whose text is closest to the middle of the screen. */
  private step(height: number) {
    let best = 0;
    let least = Infinity;
    for (let k = 0; k <= NET; k += 1) {
      const head = this.steps[k]?.firstElementChild;
      const foot = this.steps[k]?.lastElementChild;
      if (!head || !foot) continue;
      const off = Math.abs(head.getBoundingClientRect().top + foot.getBoundingClientRect().bottom - height);
      if (off >= least) continue;
      least = off;
      best = k;
    }
    return best;
  }

  private reset(aim: number) {
    this.stage = this.aim = aim;
    this.born = Infinity;
    this.app = null;
    this.ripples = [];
    this.pulses = [];
    this.round = this.popped = 0;
    this.works = -9;
    this.gone.fill(aim === NET ? 1 : 0);
  }

  /** Off to another picture: a wave runs through the whole wall while the blocks take off. */
  private depart(frame: Frame, aim: number) {
    const { time, sound } = frame;
    const body = this.bodies[Math.round(this.stage)];
    this.aim = aim;
    this.next = time + CHANGE + 0.55;
    this.focus = { x: body.x + body.w / 2, y: body.y + body.h / 2 };
    this.clicked = -9;
    this.goal.block = -1;
    this.pulses = [];
    this.works = -9;
    this.ripple(body, 60, 85, RED);
    sound.thump(0.5);
  }

  /** What happens by itself, and what the pointer does to the picture. */
  private live(frame: Frame) {
    const { time, dt, pointer, grid } = frame;
    const near = pointer.presence > 0.4 && !pointer.busy;
    const at = grid.at(pointer.x, pointer.y);
    const c = at % grid.cols;
    const r = (at / grid.cols) | 0;
    const over = near && !this.app ? this.now.findIndex((block) => !apart(block, c, r)) : -1;
    if (over !== this.over) {
      this.over = over;
      if (over >= 0 && this.stage === NET) this.fire(frame, over, 0);
      else if (over >= 0 && over !== CURSOR) this.kick(frame, this.now[over], 60);
    }
    if (this.stage === WINDOW) {
      // The big cursor follows the small one. Left alone it runs its own errands.
      const { x, y, w, h } = this.bodies[WINDOW];
      const led = near && apart(this.bodies[WINDOW], c, r) < 4;
      if (led) {
        this.goal = { x: clamp(c, x, x + w - 3), y: clamp(r, y, y + h - 3), block: -1 };
        this.next = Math.max(this.next, time + 1);
      }
      const cursor = this.looks[WINDOW][CURSOR];
      const k = 1 - Math.exp(-dt * (led ? 20 : 7));
      cursor.x += (this.goal.x - cursor.x) * k;
      cursor.y += (this.goal.y - cursor.y) * k;
    }
    if (time < this.next) return;
    this.next = time + (this.stage === PHONE ? this.useApps(frame) : this.stage === WINDOW ? this.runErrand(frame) : this.think(frame));
  }

  tap(frame: Frame, x: number, y: number) {
    const { grid, time } = frame;
    const at = grid.at(x, y);
    const c = at % grid.cols;
    const r = (at / grid.cols) | 0;
    const nearest = (count: number) => this.now.slice(0, count).reduce((best, block, k) => (apart(block, c, r) < apart(this.now[best], c, r) ? k : best), 0);
    this.next = time + 4;
    if (this.stage !== this.aim || apart(this.bodies[this.stage], c, r) > 1) {
      if (this.app) this.app.closing = true;
      frame.shock(x, y, 1.1);
    } else if (this.stage === NET) {
      this.fire(frame, nearest(9), 2);
    } else if (this.stage === WINDOW) {
      Object.assign(this.looks[WINDOW][CURSOR], { x: c, y: r });
      this.goal = { x: c, y: r, block: -1 };
      this.press(frame, nearest(CURSOR));
    } else if (this.app && !this.app.closing) {
      this.use(frame, this.app, apart(this.sheets[PHONE], c, r) ? -1 : r);
    } else {
      // Whoever knocks on the case or the clock gets a call.
      const icon = nearest(9);
      this.launch(frame, apart(this.now[icon], c, r) < 2 ? icon : -1);
    }
  }

  // --- 1: the phone ----------------------------------------------------------------------

  private useApps(frame: Frame) {
    const { app } = this;
    if (!app) {
      const icon = TOUR[this.round % TOUR.length];
      this.round += 1;
      this.launch(frame, icon);
      return icon < 0 ? RINGING : 1.2;
    }
    if (app.kind < CALL && app.deeds < 3) {
      this.use(frame, app, this.sheets[PHONE].y + 5 + hash(this.round, app.deeds) * (this.sheets[PHONE].h - 6));
      return 0.8;
    }
    app.closing = true;
    return 1.7;
  }

  /** Opens the app of an icon. Without an icon somebody calls. */
  private launch(frame: Frame, icon: number) {
    const { x, y, w, h } = this.sheets[PHONE];
    const paint = APPS[icon];
    const kind = icon < 0 ? CALL : paint === SOOT ? CHAT : paint === RED ? SWITCHES : MUSIC;
    const from = icon < 0 ? { x: x + w / 2 - 1, y: y + h / 2 - 1, w: 2, h: 2 } : { ...this.looks[PHONE][icon] };
    this.app = { kind, from, open: 0, closing: false, since: frame.time, deeds: 0, last: -9, on: 5, slide: new Float32Array(5) };
    this.focus = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
    if (icon >= 0) this.pressed[icon] = frame.time;
    this.sing(frame, 5 + Math.max(0, icon));
  }

  /** Something is done in the open app: a message, a switch, another tune. A touch beside it closes it. */
  private use(frame: Frame, app: App, row: number) {
    const { x, y, w, h } = this.sheets[PHONE];
    if (app.kind === CALL) {
      // Somebody picks up.
      Object.assign(app, { kind: SMILE, since: frame.time, open: 0 });
      this.next = frame.time + 3;
      this.ripple(this.bodies[PHONE], 40, 100, SOOT);
      this.kick(frame, this.bodies[PHONE], 90);
      frame.sound.note(10);
      return frame.sound.note(14);
    }
    if (row < 0 || app.kind === SMILE) {
      app.closing = true;
      return;
    }
    app.deeds += 1;
    app.last = frame.time;
    // Messages roll upwards, the knobs of switches sideways.
    this.focus = app.kind === SWITCHES ? { x: x - 60, y: y + h / 2 } : { x: x + w / 2, y: y + h + 60 };
    const count = this.size > 4 ? 4 : 3;
    app.on ^= 1 << clamp(Math.floor(((row - y - 4) / (h - 4)) * count), 0, count - 1);
    this.sing(frame, 7 + ((app.deeds * 3) % 8));
  }

  private paintApp(frame: Frame, app: App) {
    const { time, dt } = frame;
    const { clip, size } = this;
    const { x, y, w, h } = this.sheets[PHONE];
    app.open = clamp(app.open + dt * (app.closing || this.stage ? -4.5 : 3.6), 0, 1);
    if (!app.open) {
      this.app = null;
      this.idle = time;
      return;
    }
    const u = smooth(0, 1, app.open);
    const z = 1.8 + Math.sin(Math.PI * u) * 3;
    this.unfold(app.from, this.sheets[PHONE], u);
    this.box(x, y, w, h, SHEET[app.kind], z);
    const big = size > 4;
    const quick = 1 - Math.exp(-dt * 11);
    if (u < 0.6) {
      // Still too small for anything but its colour.
    } else if (app.kind === CHAT) {
      const bubble = big ? 6 : 4;
      const pitch = bubble + (big ? 2 : 1);
      // A new message pushes the others up by one: a single leap that runs from the bottom to the top.
      for (let count = app.deeds + 2; count < app.deeds + 4; count += 1) {
        if (count > app.deeds + 2) {
          const row = Math.max(clip.y, Math.round(y + h - (time - app.last) * 120));
          clip.h += clip.y - row;
          clip.y = row;
          this.box(x, y, w, h, SOOT, z);
        }
        for (let j = Math.max(0, count - Math.ceil(h / pitch)); j < count; j += 1) {
          const long = Math.round(w * (0.5 + 0.25 * hash(j, app.from.x)));
          this.box(j % 2 ? x + w - 1 - long : x + 1, y + h - 1 - (count - j) * pitch, long, bubble, j % 2 ? RED : BONE, z + 1.8, 1);
        }
      }
    } else if (app.kind === SWITCHES) {
      const count = big ? 4 : 3;
      const thick = big ? 7 : 5;
      const long = Math.round(w * 0.31) * 2;
      const pitch = (h - 4) / count;
      for (let j = 0; j < count; j += 1) {
        const at = (app.slide[j] += (((app.on >> j) & 1) - app.slide[j]) * quick);
        const row = Math.round(y + 3 + j * pitch + (pitch - thick) / 2);
        this.box(x + (w - long) / 2, row, long, thick, at > 0.5 ? YELLOW : SOOT, z + 0.8, big ? 2 : 1);
        this.box(x + (w - long) / 2 + 1 + at * (long - thick), row + 1, thick - 2, thick - 2, BONE, z + 3, big ? 1 : 0);
      }
    } else if (app.kind === MUSIC) {
      const thick = big ? size - 2 : 2;
      const left = x + (w - thick * 5 - 4) / 2;
      const beat = Math.floor(time * 3.4) + app.deeds * 31;
      for (let j = 0; j < 5; j += 1) {
        app.slide[j] += (0.16 + 0.8 * hash(beat, j) - app.slide[j]) * quick;
        const tall = app.slide[j] * (h - 7);
        this.box(left + j * (thick + 1), y + h - 3 - tall, thick, tall, j % 2 ? RED : SOOT, z + 2.4);
      }
    } else {
      const t = time - app.since;
      const ringing = app.kind === CALL && t % 1.2 < 0.8;
      const side = w - 2;
      if (ringing) {
        this.rock = Math.sin(t * 34);
        if (Math.floor(t * 2.5) !== Math.floor((t - dt) * 2.5)) this.ripple(this.bodies[PHONE], 15, 90, RED);
        if (Math.floor(t * 11) !== Math.floor((t - dt) * 11)) this.sing(frame, Math.floor(t * 11) % 2 ? 13 : 11, 0.16);
      }
      this.figure({ x: x + 1, y: Math.round(y + (h - side) / 2 + (ringing ? this.rock : 0)), w: side, h: side }, z, app.kind === CALL ? RECEIVER : HAPPY);
    }
    this.unfold(this.whole, this.whole, 1);
  }

  /** Clock and the bar at the bottom. */
  private paintHome({ time }: Frame) {
    const { x, y, w, h } = this.sheets[PHONE];
    const big = this.size > 4;
    if (big) {
      const second = Math.floor(time);
      if (second !== this.second) {
        const now = new Date();
        const [hours, minutes] = [now.getHours(), now.getMinutes()];
        this.second = second;
        this.clock = [Math.floor(hours / 10), hours % 10, Math.floor(minutes / 10), minutes % 10];
      }
      const [dw, dh] = this.size > 5 ? [4, 7] : [3, 5];
      const left = x + ((w - 4 * dw - 5) >> 1);
      const row = Math.round((y + 3 + this.looks[PHONE][0].y - dh) / 2);
      for (let k = 0; k < 4; k += 1) {
        const mask = this.digits[this.clock[k]];
        const at = left + k * (dw + 1) + (k > 1 ? 2 : 0);
        for (let i = 0; i < mask.length; i += 1) if (mask[i]) this.box(at + (i % dw), row + Math.floor(i / dw), 1, 1, SOOT, 2.9);
      }
      if (second % 2) for (const down of [2, dh - 3]) this.box(left + 2 * dw + 2, row + down, 1, 1, SOOT, 2.9);
    }
    this.box(x + w / 2 - (big ? 5 : 3), y + h - (big ? 3 : 2), big ? 10 : 6, 1, SOOT, 2.6);
  }

  // --- 2: the window -----------------------------------------------------------------------

  private runErrand(frame: Frame) {
    const { goal } = this;
    if (goal.block < 0) {
      const block = ERRANDS[this.round % ERRANDS.length];
      const { x, y, w, h } = this.looks[WINDOW][block];
      this.round += 1;
      this.goal = { x: Math.round(x + w * 0.55), y: Math.round(y + h * 0.5), block };
      return 0.75;
    }
    this.press(frame, goal.block);
    goal.block = -1;
    return 0.85;
  }

  /** A click on the page. Its answer runs outwards from the tip of the cursor. */
  private press(frame: Frame, block: number) {
    const { time } = frame;
    const { x, y } = this.looks[WINDOW][CURSOR];
    this.pressed[block] = this.pressed[CURSOR] = time;
    this.focus = { x, y };
    this.clicked = 0;
    this.header[0] = this.header[1];
    this.figures[0] = this.figures[1];
    if (block < HEADER) this.header[1] = PARTS[block];
    if (block === HEADER) this.header[1] = this.header[1] === RED ? YELLOW : RED;
    if (block === PICTURE || block === BUTTON) this.figures[1] = (this.figures[1] + 1) % FIGURES.length;
    if (block === BUTTON && (this.orders += 1) % TOO_MANY === 0) this.works = time + 0.3;
    this.kick(frame, this.now[block], 60);
    this.sing(frame, 5 + block);
  }

  /** Phone case and window frame are the same cubes: they spread out for the page and crumble into the network. */
  private paintBody(frame: Frame) {
    const { grid, time } = frame;
    const { stage, gone, ink } = this;
    const [phone, pane] = this.bodies;
    const [screen, page] = this.sheets;
    const u = smooth(0.05, 0.9, stage);
    const z = 1.5 + Math.sin(Math.PI * u) * 2.4;
    this.between(phone, pane, u, SOOT, z + 1.8, this.size > 4 ? 3 : stage < 0.5 ? 2 : 1);
    if (stage) this.between(screen, page, u, BONE, z);
    else {
      // The dark screen wakes up from its middle.
      const wake = smooth(0, 0.4, time - this.born);
      this.box(screen.x, screen.y, screen.w, screen.h, SOOT, z);
      this.between({ x: screen.x + screen.w / 2, y: screen.y + screen.h / 2, w: 0, h: 0 }, screen, wake, BONE, z);
      if (wake === 1) this.paintHome(frame);
    }
    if (stage < 0.95) return;

    const { x, y, h } = this.looks[WINDOW][PICTURE];
    const left = this.looks[WINDOW][LINE];
    const last = this.looks[WINDOW][2];
    // Address field and a third line of text.
    this.box(last.x + last.w + 2, last.y + 1, page.x + page.w - last.x - last.w - 2, last.h - 2, BONE, 2.6);
    if (h > 15) this.box(left.x, y + h - 2, Math.min(x - left.x - 2, Math.round(left.w * 0.86)), 2, SOOT, 2.7);
    const edge = lerp(-0.2, 1.2, clamp((stage - 1) / 0.8, 0, 1));
    for (let r = pane.y; r < pane.y + pane.h; r += 1) {
      for (let c = pane.x, i = r * grid.cols + c; c < pane.x + pane.w; c += 1, i += 1) {
        const loose = ((c - pane.x) / pane.w) * 0.75 + ((r - pane.y) / pane.h) * 0.25 + (grid.random[i] - 0.5) * 0.3 < edge ? 1 : 0;
        if (loose) ink[i] = GROUND;
        if (loose === gone[i]) continue;
        gone[i] = loose;
        if (grid.random[i] > 0.35 && this.mine(grid, i)) grid.burstV[i] = 2 + grid.random[i] * 5;
      }
    }
  }

  /** The surprise of 2001: under construction. */
  private paintWorks(t: number) {
    const u = smooth(0, 0.35, t) * (1 - smooth(WORKS - 0.3, WORKS, t));
    if (!u) return;
    const { clip, ink, lift, cols } = this;
    const { x, y, w } = this.sheets[WINDOW];
    const [wide, lamp] = this.size > 4 ? [14, 8] : [10, 6];
    this.unfold(this.looks[WINDOW][BUTTON], this.sheets[WINDOW], u);
    for (let r = clip.y; r < clip.y + clip.h; r += 1) {
      for (let c = clip.x; c < clip.x + clip.w; c += 1) {
        const dark = (c + r + Math.floor(t * 7)) % wide < wide / 2;
        ink[r * cols + c] = dark ? SOOT : YELLOW;
        lift[r * cols + c] = dark ? 2 : 3.4;
      }
    }
    for (let k = 0; k < 2; k += 1) this.box(k ? x + w - lamp - 3 : x + 3, y + 3, lamp, lamp, Math.floor(t * 3) % 2 === k ? RED : BONE, 5, 2);
    this.unfold(this.whole, this.whole, 1);
  }

  /** One of the nine blocks, at home in a picture or on the way to the next. */
  private paintBlock(frame: Frame, k: number) {
    const { grid, time, dt } = frame;
    const { stage, up } = this;
    const from = stage < WINDOW ? PHONE : WINDOW;
    const u = smooth(k * 0.045, k * 0.045 + 0.62, stage - from);
    const a = this.looks[from][k];
    const b = this.looks[from + 1][k];
    const now = this.now[k];
    const picture = u < 0.5 ? from : from + 1;
    const flying = u > 0 && u < 1;
    now.x = lerp(a.x, b.x, u);
    now.y = lerp(a.y, b.y, u);
    now.w = lerp(a.w, b.w, u);
    now.h = lerp(a.h, b.h, u);
    now.paint = u < 0.5 ? a.paint : b.paint;
    now.round = u < 0.5 ? a.round : b.round;
    up[k] += ((this.over === k ? 1 : 0) - up[k]) * (1 - Math.exp(-dt * 14));
    let z = lerp(a.z, b.z, u) + Math.sin(Math.PI * u) * 5.5 + up[k] * 1.5;
    if (time - this.pressed[k] < 0.16) z -= 2.6;

    if (stage === PHONE) {
      // Icons pop up one after the other, and later a wave runs through them whenever the phone has nothing to do.
      if (time < this.born + 0.45 + k * 0.1) return;
      if (k >= this.popped) {
        this.popped = k + 1;
        this.kick(frame, now, 130);
        this.sing(frame, 2 + k, 0.14);
      }
      z += 2 * Math.exp(-(((time - this.idle - 0.35 - k * 0.08) / 0.1) ** 2));
    }
    // Springs are too slow for something that flies past.
    if (flying) this.each(grid, now, (i) => (grid.level[i] = Math.max(grid.level[i], z * grid.cell)));
    else if (this.aloft[k]) {
      this.ripple(now, 9, 60);
      this.sing(frame, 5 + k, 0.2);
    }
    this.aloft[k] = flying ? 1 : 0;

    if (picture === WINDOW && !flying) {
      if (k === HEADER) return this.figure(now, z, PLAIN[this.header[1]], PLAIN[this.header[0]]);
      if (k === PICTURE) return this.figure(now, z, FIGURES[this.figures[1]], FIGURES[this.figures[0]]);
      if (k === CURSOR) return this.paintCursor(now, z);
      // A line that was clicked is typed again.
      if (k === LINE || k === MORE) now.w *= clamp((time - this.pressed[k]) * 1.8, 0, 1);
    }
    this.box(now.x, now.y, now.w, now.h, picture === NET && time < this.flash[k] ? BONE : now.paint, z, now.round);
  }

  /** An arrow with an outline, so it stands out on anything. */
  private paintCursor({ x, y }: Box, z: number) {
    const arrow = ARROWS[this.size > 4 ? 1 : 0];
    for (let edge = 1; edge >= 0; edge -= 1) {
      for (let r = 0; r < arrow.length; r += 1) {
        const [skip, end] = arrow[r];
        this.box(x + skip - edge, y + r - edge, end - skip + 2 * edge, 1 + 2 * edge, edge ? BONE : SOOT, z - edge);
      }
    }
  }

  // --- 3: the network --------------------------------------------------------------------

  /** One input after the other fires. Every fourth time a path lights up all the way to an output. */
  private think(frame: Frame) {
    const bright = this.round % 4 === 2;
    this.fire(frame, this.round % 3, bright ? 1 : 0);
    this.round += 1;
    return bright ? 2.6 : 1.05;
  }

  /** A neuron jumps and sends pulses along its wires. A bright one makes the output burst. */
  private fire(frame: Frame, k: number, bright: number) {
    const { grid, time } = frame;
    const spot = this.looks[NET][k];
    if (bright && k >= OUTPUT && time > this.flash[k] - 0.6) {
      this.each(grid, spot, (i) => (grid.burstV[i] = 4 + grid.random[i] * 6));
      this.ripple(spot, 20, 120, RED);
      frame.sound.thump(0.4);
    }
    this.flash[k] = Math.max(this.flash[k], time + (bright ? 1.4 : 0.18));
    this.kick(frame, spot, bright ? 120 : 85);
    this.sing(frame, (k < 3 ? 0 : k < OUTPUT ? 5 : 10) + ((k * 2) % 5));
    const out = this.wires.flatMap((wire, w) => (wire.from === k ? [w] : []));
    const spread = bright === 2 || (!bright && k < 3);
    const one = out[Math.floor(hash(Math.floor(time * 60), k) * out.length)];
    for (const wire of spread ? out : out.length ? [one] : []) this.pulses.push({ wire, at: time, bright });
  }

  private paintWires(frame: Frame) {
    const { time } = frame;
    const { ink, lift, wires, lit } = this;
    // They grow from left to right once the window has crumbled.
    const grown = (this.stage - 1.42) / 0.5;
    for (let pass = 0; pass < 2; pass += 1) {
      for (let w = 0; w < wires.length; w += 1) {
        const { cells, at, from } = wires[w];
        if (pass && time >= lit[w]) continue;
        const reach = from < 3 ? grown * 2 : grown * 2 - 1;
        for (let j = 0; j < cells.length; j += 1) {
          if (at[j] > reach) continue;
          ink[cells[j]] = pass ? BONE : SOOT;
          lift[cells[j]] = pass ? 2.6 : 1.5;
        }
      }
    }
    const node = this.looks[NET][0].w / 2;
    const count = this.pulses.length;
    for (let p = 0; p < count; p += 1) {
      const pulse = this.pulses[p];
      const { cells, at, length, to } = wires[pulse.wire];
      const head = node + (time - pulse.at) * PULSE;
      for (let j = 0; j < cells.length; j += 1) {
        const behind = head - at[j] * length;
        if (behind < 0 || (behind > 5 && !pulse.bright)) continue;
        ink[cells[j]] = BONE;
        lift[cells[j]] = behind < 5 ? 4.2 : 2.6;
      }
      if (head < length - node) continue;
      pulse.at = -1;
      if (pulse.bright) lit[pulse.wire] = time + 1.4;
      this.fire(frame, to, pulse.bright);
    }
    if (this.pulses.some((pulse) => pulse.at < 0)) this.pulses = this.pulses.filter((pulse) => pulse.at >= 0);
  }

  // --- onto the wall ------------------------------------------------------------------------

  private runRipples(frame: Frame) {
    const { grid, dt } = frame;
    const { cols, rows, cell } = grid;
    if (this.ripples.length) this.ripples = this.ripples.filter((wave) => wave.radius < wave.reach);
    for (const wave of this.ripples) {
      const inner = wave.radius;
      const outer = (wave.radius += dt * 42);
      const x1 = wave.x + wave.w - 1;
      const y1 = wave.y + wave.h - 1;
      for (let r = Math.max(0, Math.floor(wave.y - outer)); r <= Math.min(rows - 1, y1 + outer); r += 1) {
        const dy = r < wave.y ? r - wave.y : r > y1 ? r - y1 : 0;
        for (let c = Math.max(0, Math.floor(wave.x - outer)); c <= Math.min(cols - 1, x1 + outer); c += 1) {
          const dx = c < wave.x ? c - wave.x : c > x1 ? c - x1 : 0;
          const d = Math.hypot(dx, dy);
          const i = r * cols + c;
          if (d <= inner || d > outer || this.ink[i] || this.was[i] || !this.mine(grid, i)) continue;
          grid.heightV[i] += cell * wave.power * (1 - d / wave.reach);
          if (!wave.paint) continue;
          const axis = Math.abs(dx) > Math.abs(dy) ? 1 : 0;
          grid.flip(i, 2 * Math.sign(axis ? dx : dy), axis, 0.36, FACE[wave.paint]);
        }
      }
    }
  }

  private print({ grid, layers, dt }: Frame) {
    const { n, cols, cell, random } = grid;
    const { ink, lift, was, rock, focus } = this;
    const { x, w } = this.bodies[PHONE];
    const time = this.stage === PHONE ? 0.22 : 0.15;
    if (this.clicked >= 0) this.clicked += dt * 70;
    for (let i = 0; i < n; i += 1) {
      const paint = ink[i];
      if (paint !== was[i]) {
        const dx = (i % cols) - focus.x;
        const dy = ((i / cols) | 0) - focus.y;
        const axis = Math.abs(dx) > Math.abs(dy) ? 1 : 0;
        grid.spinAxis[i] = axis;
        grid.spinQuarters[i] = Math.sign(axis ? dx : dy) || 1;
        // What towers over the picture is on the move. Turning slowly it would dissolve.
        grid.spinTime[i] = lift[i] > 5 || grid.level[i] > cell * 5 ? 0.07 : time;
        was[i] = paint;
      }
      if (!paint) continue;
      const lean = rock ? ((i % cols) - x - w / 2) * rock * 0.55 : 0;
      layers.color[i] = FACE[paint];
      layers.edge[i] = SIDE[paint];
      layers.height[i] = cell * (lift[i] + lean + random[i] * 0.14);
      if (rock) layers.tiltY[i] = rock * 0.5;
    }
  }
}
