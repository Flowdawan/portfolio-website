import { themes } from "../../content/themes";
import { hex } from "../color";
import { MARGIN, type Grid } from "../grid";
import { rasterise } from "../lettering";
import { clamp, hash, smooth } from "../math";
import { areaCells, type Frame, type Scene } from "../scene";
import { rest } from "./plain";

const theme = themes.neuron;

/** The ground: below the cliff, the chalk line on its edge, the plateau. Heights in cubes. */
const [LOW, LINE, HIGH] = [0, 1, 2];
const GROUND = [
  { paint: hex(theme.plateInk), side: hex(theme.back), level: -1.4 },
  { paint: hex(theme.c), side: hex(theme.plateSide), level: 3.8 },
  { paint: hex(theme.base), side: hex(theme.plateInk), level: 2.2 },
];
const LINE_WIDTH = 2;
/** Cubes between the line and a point that keeps to its side. */
const CLEAR = 5.4;
/** What runs along the line when the neuron has got everything right. */
const SPARK = { paint: hex(theme.b), side: hex(theme.keySide), level: 2.5 };

/** Two classes, two shapes, so nobody has to rely on the colour: 0 belongs below the cliff, 1 on the plateau. */
const KINDS = [
  { paint: hex(theme.b), side: hex(theme.keySide), small: "..#.. ..#.. ##### ..#.. ..#..", large: "..##.. ..##.. ###### ###### ..##.. ..##.." },
  { paint: hex(theme.a), side: hex("#8E1F57"), small: "### ### ###", large: "#### #### #### ####" },
];

/** How loudly a point counts in the training at most, and how loudly the newest one, which always gets its way. */
const LOUD = 12;
const NEWS = 40;

/** Contradictions in a row it can take, seconds it shivers then, and seconds it does not know anything any more. */
const PATIENCE = 3.6;
const SHIVER = 0.6;
const LOST = 1.9;

/** A place on the wall in the neuron's own coordinates: 0, 0 is the middle of the bare wall. */
type Spot = { x: number; y: number };

type Point = Spot & {
  kind: number;
  /** How loudly it counts in the training. */
  weight: number;
  right: boolean;
  /** When it last hopped or leapt. */
  since: number;
  /** Where it is walking to. */
  goal: Spot | null;
};

/** One artificial neuron: two weights and a bias. */
class Brain {
  private vx = 0;
  private vy = 0;
  private vb = 0;

  constructor(
    public x = 0,
    public y = 0,
    public b = 0,
  ) {}

  /** Distance to the decision line; positive where it answers 1. */
  side({ x, y }: Spot) {
    return (this.x * x + this.y * y + this.b) / (Math.hypot(this.x, this.y) + 1e-6);
  }

  /** One step of gradient descent with momentum on the logistic loss, with a pull towards small weights. */
  learn(points: Point[], dt: number) {
    let gx = 0;
    let gy = 0;
    let gb = 0;
    let sum = 1e-6;
    for (const p of points) {
      if (p.goal) continue;
      const output = 1 / (1 + Math.exp(-(this.x * p.x + this.y * p.y + this.b)));
      const error = (output - p.kind) * p.weight;
      gx += error * p.x;
      gy += error * p.y;
      gb += error;
      sum += p.weight;
    }
    const keep = Math.exp(-5 * dt);
    this.vx = this.vx * keep - (gx / sum + 0.012 * this.x) * 44 * dt;
    this.vy = this.vy * keep - (gy / sum + 0.012 * this.y) * 44 * dt;
    this.vb = this.vb * keep - (gb / sum + 0.003 * this.b) * 44 * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.b += this.vb * dt;
  }
}

export class Neuron implements Scene {
  readonly back = hex(theme.back);
  private brain = new Brain();
  /** The line the points keep to while nobody clicks. The neuron never gets to see it, only the points. */
  private truth = new Brain();
  private points: Point[] = [];
  private newest: Point | null = null;
  private rings: { c: number; r: number; kind: number; radius: number }[] = [];
  /** Which part of the ground each cube belongs to, and how many cubes changed sides lately. */
  private zone = new Uint8Array(0);
  private unrest = 0;
  /** How sure the neuron is of itself, 0 to 1, and the width of its line: 0 while it has no opinion. */
  private sure = 1;
  private chalk = LINE_WIDTH;
  /** 0 right next to text, 1 a few cubes away: nothing towers over a text block. */
  private calm = new Float32Array(0);
  /** Where the middle of a point may be, and the places where points settle by themselves. */
  private open = new Uint8Array(0);
  private spots: Spot[] = [];
  /** The question mark, one value per cube. */
  private mark = new Float32Array(0);
  /** Cubes of each kind of point, relative to the one in its middle. */
  private cubes: number[][] = [];
  private small = false;
  /** How many cubes a point measures across. */
  private size = 6;
  /** How many points the bare wall has room for. */
  private room = 8;
  /** Cubes per unit of the neuron's coordinates, the cell of 0, 0 and the length of a row. */
  private scale = 1;
  private c0 = 0;
  private r0 = 0;
  private cols = 1;
  /** Direction of the best looking line, with the plateau towards the light. */
  private home = 0;
  private dice = 0;
  private seen = -9;
  private away = false;
  private nextUpheaval = 0;
  private nextPoint = 0;
  private lastNote = 0;
  private solved = false;
  private fired = -99;
  private stress = 0;
  private panic = { at: -99, c: 0, r: 0 };

  build(frame: Frame) {
    const { n, cols, viewCols, viewRows } = frame.grid;
    // A few pixels more or less must not wipe the visitor's points.
    if (this.zone.length === n && this.cols === cols) return this.survey(frame);
    this.zone = new Uint8Array(n);
    this.calm = new Float32Array(n);
    this.open = new Uint8Array(n);
    this.mark = new Float32Array(n);
    this.cols = cols;
    this.small = Math.min(viewCols, viewRows) < 50;
    this.size = this.small ? 5 : 6;
    this.cubes = KINDS.map((kind) => {
      const shape = kind[this.small ? "small" : "large"].split(" ");
      const middle = shape.length >> 1;
      return shape.flatMap((row, r) => Array.from(row).flatMap((ch, c) => (ch === "#" ? [(r - middle) * cols + c - middle] : [])));
    });
    this.away = false;
    this.seen = -9;
  }

  /** Finds the bare wall: everything but the navigation and the text as it lies once the section is pinned. */
  private survey(frame: Frame) {
    const { grid, root } = frame;
    const { n, cols, cell } = grid;
    const area = areaCells(frame);
    const { top } = (root.querySelector("[data-stage]") ?? root).getBoundingClientRect();
    const boxes: number[][] = [];
    for (const el of document.querySelectorAll("[data-block]")) {
      const own = root.contains(el);
      const box = el.getBoundingClientRect();
      const shift = own ? top : 0;
      if (box.width && (own || !el.closest("[data-scene]"))) boxes.push([box.left, box.top - shift, box.right, box.bottom - shift].map((v) => v / cell + MARGIN - 0.5));
    }
    // How far from the screen edge, where tall blocks lean outwards, and from text a point may settle. Passing by, it may come closer.
    const [margin, gap] = this.small ? [3, 4] : [6, 5.5];
    const cells: number[] = [];
    const square = new Uint8Array(n);
    let best = 0;
    for (let i = 0; i < n; i += 1) {
      const c = i % cols;
      const r = (i / cols) | 0;
      let room = 99;
      for (const [x0, y0, x1, y1] of boxes) room = Math.min(room, Math.max(x0 - c, c - x1, y0 - r, r - y1));
      this.calm[i] = smooth(0, 4, room);
      const rim = Math.min(c - area.col, area.col + area.cols - 1 - c, r - area.row, area.row + area.rows - 1 - r);
      this.open[i] = room > 4 && rim >= margin ? 1 : 0;
      if (!this.open[i]) continue;
      if (room > gap) cells.push(i);
      // Size of the largest open square that ends here: the question mark gets the biggest one.
      square[i] = 1 + Math.min(square[i - 1], square[i - cols], square[i - cols - 1]);
      if (square[i] > square[best]) best = i;
    }
    const mean = (of: (c: number, r: number) => number) => cells.reduce((sum, i) => sum + of(i % cols, (i / cols) | 0), 0) / (cells.length || 1);
    this.scale = Math.min(grid.viewCols, grid.viewRows) / 2;
    this.c0 = mean((c) => c);
    this.r0 = mean((_, r) => r);
    this.spots = cells.map((i) => this.spotAt(i));
    this.room = clamp(Math.round(cells.length / 80), 5, 8);
    // The best line runs up the free diagonal; where that leaves too little room for points it stands more upright.
    this.home = Math.atan2(-mean((c) => Math.abs(c - this.c0)), -mean((_, r) => Math.abs(r - this.r0)));
    const places = (line: Brain, kind: number) => this.spots.filter((spot) => this.depth(line, spot, kind) > CLEAR).length;
    for (; this.home > -3; this.home -= 0.1) {
      const line = new Brain(Math.cos(this.home), Math.sin(this.home));
      if (Math.min(places(line, 0), places(line, 1)) > 50) break;
    }
    const size = square[best] + 3;
    this.mark.fill(0);
    rasterise(grid, "?", (best % cols) - MARGIN - size + 2, ((best / cols) | 0) - MARGIN - size + 2, size, size, this.mark);
  }

  /** Sets out the first points and a line that gets half of them wrong. */
  private begin(frame: Frame) {
    this.survey(frame);
    this.points = [];
    this.newest = null;
    this.rings = [];
    this.dice = 0;
    this.stress = 0;
    this.solved = false;
    this.fired = this.panic.at = -99;
    this.truth = this.brain = new Brain(Math.cos(this.home), Math.sin(this.home));
    for (let k = 1; k <= this.room; k += 1) {
      const spot = this.place(k % 2);
      if (spot) this.add(spot, k % 2);
    }
    this.brain = new Brain(3 * Math.cos(this.home + 1.7), 3 * Math.sin(this.home + 1.7));
  }

  private add(spot: Spot, kind: number) {
    const point: Point = { ...spot, kind, weight: 1, right: this.depth(this.brain, spot, kind) > 0, since: -99, goal: null };
    this.points.push(point);
    return point;
  }

  private spotAt(i: number): Spot {
    return { x: ((i % this.cols) - this.c0) / this.scale, y: (((i / this.cols) | 0) - this.r0) / this.scale };
  }

  private cellOf({ x, y }: Spot) {
    return Math.round(y * this.scale + this.r0) * this.cols + Math.round(x * this.scale + this.c0);
  }

  /** The cubes a point stands on, without those that show a text block or the next section right now. */
  private under({ grid, layers }: Frame, p: Point) {
    const at = this.cellOf(p);
    return this.cubes[p.kind].map((offset) => at + offset).filter((i) => grid.color[i] === layers.color[i]);
  }

  /** Distance in cubes. */
  private apart(a: Spot, b: Spot) {
    return Math.hypot(a.x - b.x, a.y - b.y) * this.scale;
  }

  /** How many cubes a point of this kind would stand inside its own half; negative on the wrong side. */
  private depth(brain: Brain, spot: Spot, kind: number) {
    return brain.side(spot) * (kind ? this.scale : -this.scale);
  }

  private roll() {
    return hash((this.dice += 1), 5);
  }

  /** The roomiest of many random spots on the true side, preferably where the neuron does not expect it and a walker can get to. */
  private place(kind: number, walker?: Point) {
    let best: Spot | null = null;
    let most = -1e9;
    for (let k = 0; k < 400 && this.spots.length; k += 1) {
      const spot = this.spots[Math.floor(this.roll() * this.spots.length)];
      if (this.depth(this.truth, spot, kind) < CLEAR) continue;
      let score = 20;
      for (const p of this.points) if (p !== walker) score = Math.min(score, this.apart(p.goal ?? p, spot));
      if (score < this.size + 1) continue;
      if (this.depth(this.brain, spot, kind) < -3) score += 14;
      if (walker && !this.reachable(walker, spot)) score -= 12;
      if (score <= most) continue;
      most = score;
      best = spot;
    }
    return best;
  }

  frame(frame: Frame) {
    const { time, presence } = frame;
    // Whoever comes back later meets a neuron that knows nothing yet.
    const away = presence < 0.04 || Math.abs(time - this.seen) > 0.6;
    if (away && !this.away) this.begin(frame);
    this.away = away;
    this.seen = time;
    // Nothing new happens before the visitor has seen it learn the first points.
    if (away || presence <= 0.5) this.nextUpheaval = this.nextPoint = time + 5;
    if (presence > 0.5) this.live(frame);
    this.paintGround(frame);
    this.paintRings(frame);
    this.paintMould(frame);
    for (const p of this.points) this.paintPoint(frame, p);
  }

  private live(frame: Frame) {
    const { grid, time, dt } = frame;
    this.stress = Math.max(0, this.stress - dt * 0.35);
    const t = time - this.panic.at - SHIVER;
    if (t >= 0 && t < dt) frame.shock(grid.screenX(this.panic.c), grid.screenY(this.panic.r), 1.1);
    if (t >= 0 && t < LOST) {
      // It forgets everything while nobody can see its line, and starts again from nothing.
      if (t > LOST - 0.3) this.brain = new Brain(Math.cos(time) * 0.02, Math.sin(time) * 0.02);
      return;
    }
    this.brain.learn(this.points, dt);
    if (time > this.nextUpheaval) this.upheaval(time);
    if (time > this.nextPoint && this.points.length < this.room) {
      this.nextPoint = time + 0.35;
      const kind = this.points.filter((p) => p.kind).length * 2 < this.points.length ? 1 : 0;
      const spot = this.place(kind);
      if (spot) this.drop(frame, spot, kind);
    }
    for (const p of this.points) {
      if (p.goal && time > p.since + 0.26) {
        // Gliding, its cubes would never finish a turn and the shape would dissolve. So it leaps, like a piece on a board.
        Object.assign(p, this.leap(p, p.goal));
        p.since = time;
        if (this.apart(p, p.goal) < 0.01) p.goal = null;
        for (const i of this.under(frame, p)) grid.heightV[i] += grid.cell * 60;
        this.sing(frame, p.kind * 5);
      }
      // It practises what it gets wrong or only just right: such a point grows louder, and the newest shouts.
      const depth = this.depth(this.brain, p, p.kind);
      if (depth > 5) p.weight = Math.min(LOUD, p.weight + (1 - p.weight) * (1 - Math.exp(-dt * 0.5)));
      else p.weight = p === this.newest ? NEWS : Math.min(LOUD, p.weight + dt * 10);
      const right = depth > (p.right ? -0.5 : 2.5);
      if (right === p.right) continue;
      p.right = right;
      if (!right) continue;
      p.since = time;
      for (const i of this.under(frame, p)) {
        grid.heightV[i] += grid.cell * 150;
        grid.flip(i, 2, 1, 0.34);
      }
      this.sing(frame, 5 + p.kind * 5 + Math.round(clamp(2 - p.y * 2, 0, 4)));
    }
    // Everybody is right and the line has come to rest: the neuron fires.
    const solved = this.points.every((p) => p.right && !p.goal) && (this.solved || this.unrest < this.scale * 2.6);
    if (solved && !this.solved) {
      this.fired = time;
      this.nextUpheaval = Math.max(this.nextUpheaval, time + 1.8);
      this.sing(frame, 15);
    }
    this.solved = solved;
  }

  private sing({ time, sound }: Frame, step: number) {
    if (Math.abs(time - this.lastNote) < 0.09) return;
    this.lastNote = time;
    sound.note(step, 0.24);
  }

  /** Left alone, the world changes: the truth turns as far from the neuron's opinion as one or two moving points can take it. */
  private upheaval(time: number) {
    this.nextUpheaval = time + 5;
    this.nextPoint = time + 0.35;
    this.newest = null;
    this.points.splice(0, this.points.length - this.room);
    const { x, y, b } = this.brain;
    const size = Math.hypot(x, y) + 1e-6;
    const upset = (line: Brain) => this.points.filter((p) => this.depth(line, p, p.kind) < 3);
    let most = -1e9;
    for (let k = 0; k < 40; k += 1) {
      const angle = this.home + this.roll() - 0.5;
      const line = new Brain(Math.cos(angle), Math.sin(angle), (this.roll() - 0.5) * 0.4);
      const score = Math.hypot(line.x - x / size, line.y - y / size, line.b - b / size) - Math.abs(upset(line).length - 1.5);
      if (score <= most) continue;
      most = score;
      this.truth = line;
    }
    for (const p of upset(this.truth)) {
      p.goal = this.place(p.kind, p);
      // Too far to walk: it sinks into the wall, and a new one will drop in elsewhere.
      if (!p.goal || !this.reachable(p, p.goal)) this.points.splice(this.points.indexOf(p), 1);
    }
  }

  /** Where the next leap towards a goal takes a point. */
  private leap(from: Spot, to: Spot): Spot {
    const u = Math.min(1, 6 / (this.apart(from, to) + 1e-6));
    return { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u };
  }

  /** Can a point get there in less than three seconds, without landing next to text or on another point? */
  private reachable(from: Point, to: Spot) {
    let at: Spot = from;
    for (let k = 0; k < 11; k += 1) {
      at = this.leap(at, to);
      if (!this.open[this.cellOf(at)] || this.points.some((p) => p !== from && this.apart(p, at) < this.size)) return false;
      if (this.apart(at, to) < 0.01) return true;
    }
    return false;
  }

  /** Slams a point into the wall. */
  private drop(frame: Frame, spot: Spot, kind: number) {
    const { grid, sound } = frame;
    this.newest = this.add(spot, kind);
    for (const i of this.under(frame, this.newest)) grid.level[i] += grid.cell * 9;
    const at = this.cellOf(spot);
    this.rings.push({ c: at % this.cols, r: (at / this.cols) | 0, kind, radius: -3 });
    sound.thump(0.4);
    this.sing(frame, kind * 5 + 2);
  }

  tap(frame: Frame, x: number, y: number) {
    const { grid, time } = frame;
    const spot = this.landing(grid, x, y);
    const recovered = time - this.panic.at;
    if (!spot || recovered < SHIVER + LOST) return frame.shock(x, y, 0.8);
    // Whatever stands in the way is knocked out of the wall.
    const hit = this.points.filter((p) => this.apart(p, spot) < this.size);
    for (const p of hit) for (const i of this.under(frame, p)) grid.burstV[i] = 7;
    this.points = this.points.filter((p) => !hit.includes(p));
    this.drop(frame, spot, this.objection(spot));
    if (this.points.length > this.room * 1.75) this.points.shift();
    this.nextUpheaval = this.nextPoint = time + 4.5;
    this.stress += 1;
    if (this.stress < PATIENCE || recovered < 5) return;
    this.stress = 0;
    const at = grid.at(x, y);
    this.panic = { at: time, c: at % grid.cols, r: (at / grid.cols) | 0 };
  }

  /** Where a click would set down a point: as close as text and screen edges allow. */
  private landing(grid: Grid, x: number, y: number): Spot | undefined {
    const at = grid.at(x, y);
    const wanted = this.spotAt(at);
    if (this.open[at]) return wanted;
    let best = this.spots[0];
    for (const spot of this.spots) if (this.apart(spot, wanted) < this.apart(best, wanted)) best = spot;
    return best;
  }

  /** The class the neuron does not expect there. */
  private objection(spot: Spot) {
    return this.brain.side(spot) > 0 ? 0 : 1;
  }

  /** While it is lost, a flat wall with a question mark spreads from the last straw and closes again. */
  private isLost(time: number, c: number, r: number) {
    const t = time - this.panic.at - SHIVER;
    if (t < 0 || t > 5) return false;
    const late = Math.hypot(c - this.panic.c, r - this.panic.r) / 90;
    return t > late && t < late + LOST;
  }

  private paintGround(frame: Frame) {
    const { grid, layers, time, dt } = frame;
    const { cols, rows, cell } = grid;
    const { zone, calm, brain, mark } = this;
    const norm = Math.hypot(brain.x, brain.y) + 1e-4;
    const dc = brain.x / norm;
    const dr = brain.y / norm;
    // The cliff is as high as the neuron is sure of itself. Without any conviction it does not even draw a line.
    const sure = (this.sure += (smooth(0.1, 1.6, norm) - this.sure) * (1 - Math.exp(-dt * 6)));
    const chalk = (this.chalk = sure > (this.chalk ? 0.2 : 0.35) ? LINE_WIDTH : 0);
    const axis = Math.abs(dc) > Math.abs(dr) ? 1 : 0;
    const roll = Math.sign(axis ? dc : dr) || 1;
    const nerves = time - this.panic.at < SHIVER ? 1.2 : (this.stress / PATIENCE) ** 2;
    const spark = (time - this.fired) * 60;
    rest(frame, GROUND[HIGH].paint);
    let turning = 0;
    let i = 0;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1, i += 1) {
        const x = c - this.c0;
        const y = r - this.r0;
        const d = x * dc + y * dr + (brain.b * this.scale) / norm;
        const lost = this.isLost(time, c, r);
        const next = lost ? (mark[i] > 0.45 ? LINE : HIGH) : d < 0 ? LOW : d < chalk && calm[i] > 0.3 ? LINE : HIGH;
        // A cube only changes sides once the line has clearly passed it, and rolls the way the line travels.
        if (next !== zone[i] && (lost || Math.min(Math.abs(d), Math.abs(d - chalk)) > 0.4)) {
          grid.spinAxis[i] = axis;
          grid.spinQuarters[i] = next > zone[i] ? -roll : roll;
          grid.spinTime[i] = 0.32;
          zone[i] = next;
          turning += 1;
        }
        let ground = GROUND[zone[i]];
        let height = lost ? (next === LINE ? 4.5 : 0) : ground.level * sure;
        if (nerves > 0.02) height += nerves * 3 * Math.sin(time * 44 + c * 0.9 + r * 0.7);
        if (zone[i] === LINE && spark < 120) {
          // The neuron fires: a spark runs along its line to both ends.
          const along = x * dr - y * dc;
          const behind = spark - Math.abs(along);
          if (behind > 0 && behind < 10) {
            ground = SPARK;
            height += SPARK.level;
            grid.spinAxis[i] = 1 - axis;
            grid.spinQuarters[i] = Math.sign(along * (axis ? -dc : dr)) || 1;
            grid.spinTime[i] = 0.13;
          }
        }
        layers.color[i] = ground.paint;
        layers.edge[i] = ground.side;
        layers.height[i] += cell * height * calm[i];
      }
    }
    this.unrest = this.unrest * Math.exp(-dt * 6) + turning;
  }

  /** The splash of a falling point runs outwards in its own colour. */
  private paintRings({ grid, layers, dt }: Frame) {
    const { cols, rows, cell } = grid;
    const reach = this.small ? 8 : 12;
    this.rings = this.rings.filter((ring) => ring.radius < reach);
    for (const ring of this.rings) {
      const from = ring.radius;
      const to = (ring.radius += dt * 34);
      const { paint, side } = KINDS[ring.kind];
      for (let r = Math.max(0, Math.floor(ring.r - to)); r <= Math.min(rows - 1, ring.r + to); r += 1) {
        for (let c = Math.max(0, Math.floor(ring.c - to)); c <= Math.min(cols - 1, ring.c + to); c += 1) {
          const x = c - ring.c;
          const y = r - ring.r;
          const d = Math.hypot(x, y);
          if (d > to || d < to - 2.4) continue;
          const i = r * cols + c;
          // As in under(): never kick what belongs to a text block or to the next section.
          if (d > from && grid.color[i] === layers.color[i]) grid.heightV[i] += cell * 60 * (1 - d / reach);
          grid.spinAxis[i] = Math.abs(x) > Math.abs(y) ? 1 : 0;
          grid.spinQuarters[i] = Math.sign(grid.spinAxis[i] ? x : y) || 1;
          grid.spinTime[i] = 0.2;
          layers.color[i] = paint;
          layers.edge[i] = side;
        }
      }
    }
  }

  /** The pointer carries an empty mould of the point a click would set down. */
  private paintMould({ grid, layers, pointer, time }: Frame) {
    if (pointer.presence < 0.4 || pointer.busy || time - this.panic.at < 4) return;
    const spot = this.landing(grid, pointer.x, pointer.y);
    if (!spot || this.points.some((p) => this.apart(p, spot) < this.size)) return;
    const at = this.cellOf(spot);
    const kind = this.objection(spot);
    for (const offset of this.cubes[kind]) {
      const i = at + offset;
      layers.color[i] = KINDS[kind].paint;
      layers.edge[i] = KINDS[kind].side;
      layers.height[i] -= grid.cell * 1.3;
      grid.spinTime[i] = 0.16;
    }
  }

  private paintPoint({ grid, layers, time }: Frame, p: Point) {
    const { cols, cell } = grid;
    const at = this.cellOf(p);
    const c = at % cols;
    const r = (at / cols) | 0;
    if (this.isLost(time, c, r)) return;
    // On the wrong side it rocks on its base until the neuron gets it right.
    const rock = p.right || p.goal ? 0 : 0.34;
    const a = Math.sin(time * 31 + p.x * 9) * rock;
    const b = Math.sin(time * 27 + p.y * 7) * rock;
    const flash = p.right && !p.goal ? clamp(1 - (time - p.since) * 3, 0, 1) : 0;
    for (const offset of this.cubes[p.kind]) {
      const i = at + offset;
      layers.color[i] = KINDS[p.kind].paint;
      layers.edge[i] = KINDS[p.kind].side;
      layers.height[i] = cell * (5 + (((i % cols) - c) * a + (((i / cols) | 0) - r) * b) * 4);
      layers.tiltX[i] = b * 2;
      layers.tiltY[i] = a * 2;
      layers.glow[i] = flash;
      grid.spinTime[i] = 0.16;
    }
  }
}
