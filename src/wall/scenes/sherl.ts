import { themes } from "../../content/themes";
import { hex } from "../color";
import { MARGIN, type Grid } from "../grid";
import { digitMask, rasterise, roomFor, stemOf } from "../lettering";
import { clamp, hash } from "../math";
import type { Frame, Scene } from "../scene";
import { rest } from "./plain";

const { sherl } = themes;
const GREEN = hex(sherl.base);
const PIT = hex(sherl.back);
const INK = hex(sherl.well);
const BONE = hex(sherl.c);
const GOLD = hex(sherl.a);
const GOLD_SIDE = hex(sherl.plateSide);
/** A deeper gold for everything a low guess has missed, so the error is a field you can see. */
const AMBER = hex("#FF9D1E");
/** Red is always the visitor: the number being chosen, the spike, a hand on the question mark. */
const RED = hex(sherl.b);
const RED_SIDE = hex("#7A1503");

/** Seconds: the spike shoots up, the wall counts, and later turns green again. */
const LEAD = 0.6;
const RUN = 3.5;
const CALM = 0.9;
/** Pause between two numbers or notes. */
const BEAT = 1 / 12;
/** Lean of the red bands on the question mark. */
const SLANT = 0.6;

const say = (value: number) => value.toLocaleString("en");

/** Is this cell inside a block that spans [left, top, right, bottom)? */
const inside = (x: number, y: number, [x0, y0, x1, y1]: number[]) => x >= x0 && x < x1 && y >= y0 && y < y1;

/** The next round number; `steps` are the leading digits it may have. */
function roundUp(value: number, steps: number[]) {
  const unit = 10 ** Math.floor(Math.log10(value));
  return (steps.find((step) => step * unit >= value) ?? 10) * unit;
}

/**
 * An estimation quiz against the wall. In reading order the cubes are a number line: the guess
 * is a place on it, and the answer is the wall counting itself from its first cube to its last.
 */
export class Sherl implements Scene {
  readonly back = PIT;

  private form!: HTMLFormElement;
  private label!: HTMLElement;
  private range!: HTMLInputElement;
  private output!: HTMLElement;
  private answer!: HTMLElement;
  private button!: HTMLButtonElement;
  private pressed = false;
  private moved = false;

  private phase: "ask" | "count" | "told" = "ask";
  /** The second and last question. */
  private double = false;
  private guess = 0;
  private truth = 0;
  /** Where on the number line the count ends and where the guess stands, 0..1. */
  private goal = 1;
  private bet = 0;
  private bullseye = false;
  /** The cube that stands for the guess. `up` until the count throws it out. */
  private spot = { col: 0, row: 0, up: false };
  /** The visitor pointed at a cube, so it may be marked before the count. */
  private pinned = false;

  /** Seconds since the guess was locked in; -1 once the wall is green again. */
  private clock = -1;
  private stand = 0;
  private pause = 0;
  private step = 0;
  private tune: number[] = [];

  /** Where the copy is: 2 = under it, 1 = outside the area, which numbers do not leave. */
  private taken = new Uint8Array(0);
  private layout = "";
  /** The gap in which numbers stand, in cells of the screen. */
  private room = { x: 0, y: 0, w: 1, h: 1 };
  /** Rows of the number line. On a phone it ends where the text begins. */
  private lines = 0;
  private size = "";
  /** The number on the wall and its room in digits. Without digits it is the question mark. */
  private shown = { value: 0, digits: 0 };
  /** Distance between two red bands, how far along the dots of the question marks lie, and how high they hop. */
  private stride = 1;
  private readonly dots = [0, 0];
  private readonly hops = [0, 0];

  private line = new Float32Array(0);
  private ink = new Uint8Array(0);
  private mark = new Uint8Array(0);
  private rubbed = new Uint8Array(0);
  private paint = new Uint32Array(0);

  wire(root: HTMLElement) {
    const find = <T extends HTMLElement>(selector: string) => root.querySelector(selector) as T;
    this.form = find("#guess");
    this.label = find("#guess label");
    this.range = find("#guess-range");
    this.output = find("#guess-value");
    this.answer = find("#guess-result");
    this.button = find("#guess button");
    // There is no wall to paint on in here, so everything waits for the next frame.
    this.range.addEventListener("input", () => {
      this.pinned = false;
      this.choose(this.range.valueAsNumber);
    });
    this.form.addEventListener("submit", (e) => {
      e.preventDefault();
      this.pressed = true;
    });
  }

  build(frame: Frame) {
    const { n, cols, rows } = frame.grid;
    const size = `${cols}x${rows}`;
    if (this.size === size) {
      this.fit(frame);
      return;
    }
    // Another size is another wall with another answer. A game in progress starts over.
    this.size = size;
    this.layout = "";
    this.taken = new Uint8Array(n);
    this.line = new Float32Array(n);
    this.ink = new Uint8Array(n);
    this.mark = new Uint8Array(n);
    this.rubbed = new Uint8Array(n);
    this.paint = new Uint32Array(n).fill(GREEN);
    this.clock = -1;
    this.fit(frame);
    this.ask(frame, false);
  }

  // --- drawing with cubes -----------------------------------------------------------

  /** Looks where the copy is and lays out everything that depends on it. */
  private fit(frame: Frame) {
    const { grid, area, root } = frame;
    const { cols, viewCols, viewRows, cell, n } = grid;
    const { taken, line } = this;
    const { top } = (root.querySelector("[data-stage]") as HTMLElement).getBoundingClientRect();
    const block = (x: number, y: number, w: number, h: number) => [x, y, x + w, y + h].map((v) => Math.round(v / cell));
    const stage = block(area.x, area.y, area.w, area.h);
    const copy: number[][] = [];
    for (const el of document.querySelectorAll("[data-block]")) {
      const home = el.closest("[data-scene]");
      if (home && home !== root) continue;
      const rect = el.getBoundingClientRect();
      copy.push(block(rect.left, home ? rect.top - top : rect.top, rect.width, rect.height));
    }
    const layout = JSON.stringify([stage, copy]);
    if (layout === this.layout) return;
    this.layout = layout;

    // On a phone the text is as wide as the wall and ends the number line.
    const walls = copy.filter(([x0, , x1]) => x1 - x0 > viewCols * 0.6);
    const lines = (this.lines = Math.min(viewRows, ...walls.map(([, y0]) => y0)));
    for (let i = 0; i < n; i += 1) {
      const x = (i % cols) - MARGIN;
      const y = ((i / cols) | 0) - MARGIN;
      taken[i] = copy.some((b) => inside(x, y, b)) ? 2 : inside(x, y, stage) ? 0 : 1;
      const place = clamp(y, 0, viewRows - 1) + clamp(x, 0, viewCols - 1) / viewCols;
      // Cubes beside and below that text follow right after the end of the line.
      line[i] = place < lines ? place / lines : 1 + ((place - lines) / viewRows) * 0.4;
    }
    this.clear(grid);
    if (this.shown.digits) this.write(grid, this.shown.value, this.shown.digits);
    else this.wonder(grid);
  }

  /** Numbers take the largest gap between the copy, and keep off the spike while there is one. */
  private clear(grid: Grid) {
    const { taken, mark } = this;
    const spike = this.pinned || this.phase !== "ask";
    this.room = roomFor(grid, spike ? taken.map((v, i) => v | mark[i]) : taken, 2);
  }

  /** One question mark, or two of them when the question counts double. */
  private wonder(grid: Grid) {
    const { ink, taken } = this;
    const marks = this.double ? 2 : 1;
    const room = roomFor(grid, taken, marks * 0.79);
    const h = Math.floor(room.size);
    const w = Math.round(h * 0.737);
    // The font's dot gets lumpy at the size of a phone, so it makes way for a round one.
    const size = Math.round(h * 0.31);
    const top = room.y + MARGIN + ((room.h - h) >> 1);
    const dot = top + h - size;
    const end = (dot - Math.max(1, Math.round(h * 0.03))) * grid.cols;
    const cover = new Float32Array(grid.n);
    this.shown.digits = 0;
    this.stride = (marks * w + h * SLANT) * 0.76;
    ink.fill(0);
    for (let k = 0; k < marks; k += 1) {
      const left = room.x + MARGIN + ((room.w - marks * (w + 2) + 2) >> 1) + k * (w + 2);
      const x = left + Math.round((w - size) / 2);
      cover.fill(0);
      rasterise(grid, "?", left - MARGIN, top - MARGIN, w, h, cover);
      for (let i = 0; i < end; i += 1) if (cover[i] > 0.5) ink[i] = 1;
      for (let r = 0; r < size; r += 1) {
        for (let c = 0; c < size; c += 1) {
          if (Math.hypot(c - (size - 1) / 2, r - (size - 1) / 2) < size / 2 + 0.1) ink[(dot + r) * grid.cols + x + c] = 2 + k;
        }
      }
      this.dots[k] = x + size / 2 + (dot + size / 2) * SLANT;
    }
  }

  /** A number, right-aligned in the room for `digits` digits. */
  private write(grid: Grid, value: number, digits = String(value).length) {
    const { ink, room } = this;
    this.shown = { value, digits };
    ink.fill(0);
    // Long numbers do without commas on a narrow wall, and without room for a legible
    // number there is none at all. The form shows it, too.
    if (digits * 4 - 1 > room.w || room.h < 5) return;
    const text = String(value);
    const commas = digits * 5 - 1 > room.w ? 0 : Math.floor((digits - 1) / 3);
    const widthOf = (w: number) => digits * (w + 1) + commas * (stemOf(w) + 1) - 1;
    let w = 3;
    while (widthOf(w + 1) <= room.w && w < 5 + room.h * 0.4) w += 1;
    const stem = stemOf(w);
    const thin = Math.max(1, stem - 1);
    const tail = commas ? thin : 0;
    const h = Math.max(5, Math.min(w * 2 + 3, room.h - tail));
    const top = room.y + MARGIN + ((room.h - h - tail) >> 1);
    let x = room.x + MARGIN + ((room.w + widthOf(w)) >> 1);

    for (let k = 0; k < text.length; k += 1) {
      if (commas && k && k % 3 === 0) {
        x -= stem + 1;
        for (let r = h - stem; r < h + tail; r += 1) {
          for (let c = 0; c < (r < h ? stem : thin); c += 1) ink[(top + r) * grid.cols + x + c] = k + 1;
        }
      }
      x -= k ? w + 1 : w;
      const digit = digitMask(Number(text[text.length - 1 - k]), w, h);
      for (let r = 0; r < h; r += 1) {
        for (let c = 0; c < w; c += 1) if (digit[r * w + c]) ink[(top + r) * grid.cols + x + c] = k + 1;
      }
    }
  }

  /** Plants the spike on the cube at `share` of the number line, or beside the copy that covers it. */
  private plant(grid: Grid, share: number) {
    const { mark, taken, lines } = this;
    const { cols, viewCols } = grid;
    const index = Math.max(0, Math.ceil(share * lines * viewCols) - 1);
    const row = clamp(Math.floor(index / viewCols), 3, lines - 4) + MARGIN;
    const want = index % viewCols;
    // Tall things lean outwards at the edge of the screen, so stay a little inside.
    const rim = viewCols > 50 ? 6 : 3;
    const free: number[] = [];
    for (let c = rim; c < viewCols - rim; c += 1) {
      let open = true;
      for (let r = -3; r <= 3; r += 1) for (let k = -4; k <= 4; k += 1) open &&= taken[(row + r) * cols + c + MARGIN + k] < 2;
      if (open) free.push(c);
    }
    const col = free.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), free[0] ?? viewCols >> 1) + MARGIN;
    this.spot = { col, row, up: true };
    mark.fill(0);
    for (let r = -2; r <= 2; r += 1) {
      for (let c = -2; c <= 2; c += 1) mark[(row + r) * cols + col + c] = 3 - Math.max(Math.abs(r), Math.abs(c));
    }
    this.clear(grid);
  }

  // --- the quiz -----------------------------------------------------------------------

  /** The form follows the game. */
  private enter(phase: Sherl["phase"], next: string) {
    const { form, range, button } = this;
    this.phase = phase;
    form.dataset.state = phase;
    // The button only pretends to be disabled: a disabled element drops the keyboard focus.
    if (phase === "count" && document.activeElement === range) button.focus({ preventScroll: true });
    range.disabled = phase !== "ask";
    button.setAttribute("aria-disabled", String(phase === "count"));
    button.textContent = next;
  }

  private choose(value: number) {
    const { range, output } = this;
    this.guess = value;
    this.moved = true;
    output.textContent = say(value);
    range.setAttribute("aria-valuetext", say(value));
    range.style.setProperty("--filled", `${(value / Number(range.max)) * 100}%`);
  }

  private ask({ grid, count, turned }: Frame, double: boolean) {
    const { range } = this;
    this.enter("ask", "Lock it in");
    this.double = double;
    // The end of the scale must not give the answer away, so it is never the same share of it.
    const max = roundUp(double ? turned * (1.8 + hash(turned) * 1.1) : count * 2.1, [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8]);
    range.max = String(max);
    range.step = String(roundUp(max / 240, [1, 2, 2.5, 5]));
    range.value = String(max / 6);
    this.choose(range.valueAsNumber);
    this.moved = this.pinned = false;
    this.label.textContent = double ? "How many cube turns since you arrived?" : "Try a round: how many cubes in this wall?";
    this.output.style.setProperty("--chars", String(say(max).length));
    this.answer.textContent = "";
    // Nobody has to wait for the last result to go away.
    if (this.clock >= 0) this.clock = Math.max(this.clock, LEAD + RUN + this.stand);
    this.wonder(grid);
  }

  private lock(frame: Frame) {
    const { guess } = this;
    const truth = (this.truth = this.double ? frame.turned : frame.count);
    // Beyond its last cube the wall has no place for a guess. Then the whole wall stands
    // for the guess, and the count runs out before it gets there.
    const span = Math.max(truth, guess);
    this.enter("count", "Counting");
    this.goal = truth / span;
    this.bet = guess / span;
    this.bullseye = Math.abs(guess - truth) <= truth * 0.025;
    this.clock = this.step = 0;
    this.stand = this.bullseye ? 4.4 : 2.8;
    this.pinned = this.moved = false;
    this.plant(frame.grid, this.bet);
    frame.shock(frame.grid.screenX(this.spot.col), frame.grid.screenY(this.spot.row), 0.7);
    this.write(frame.grid, guess, Math.max(String(guess).length, String(truth).length));
  }

  /** The count has reached the spike: out it goes, and it takes some neighbours along. */
  private pop(frame: Frame) {
    const { grid } = frame;
    const { spot, mark } = this;
    spot.up = false;
    for (let i = 0; i < grid.n; i += 1) {
      const d = Math.hypot((i % grid.cols) - spot.col, ((i / grid.cols) | 0) - spot.row);
      if (mark[i]) grid.burstV[i] = 9 + grid.random[i] * 6;
      else if (d < 8) grid.burstV[i] = (8 - d) * grid.random[i];
    }
    // Any stronger and the wall itself starts to flip cubes, also those the count has not reached.
    frame.shock(grid.screenX(spot.col), grid.screenY(spot.row), 1.2);
  }

  private tell(frame: Frame) {
    const { grid, turned } = frame;
    const { truth, guess, double, bullseye, ink, room } = this;
    this.enter("told", double ? "Play again" : "Last one counts double");
    this.write(grid, truth);
    // The total drops onto the wall from above.
    for (let i = 0; i < grid.n; i += 1) {
      if (!ink[i]) continue;
      grid.level[i] += grid.cell * 5;
      grid.heightV[i] = -grid.cell * 60;
    }
    frame.shock((room.x + room.w / 2) * grid.cell, (room.y + room.h / 2) * grid.cell, 1);
    this.tune = bullseye ? [5, 7, 9, 10, 12, 14, 15, 17, 19, 20] : guess > truth ? [9, 7, 5, 2] : [10, 12, 15];

    const off = Math.abs(guess - truth);
    let remark = guess < truth ? "The wall takes that personally." : "The wall is flattered.";
    if (bullseye) remark = double ? "Bullseye, and it counts double." : off ? "Bullseye." : "Did you count them?";
    else if (double) remark = `By now it is ${say(turned)}.`;
    else if (off < truth * 0.12) remark = "That is close.";
    else if (off < truth * 0.4) remark = "Not bad for a first look.";
    const verdict = off ? `You were ${say(off)} ${guess < truth ? "short" : "over"}.` : "Exactly.";
    this.answer.textContent = `${say(truth)} ${double ? "turns" : "cubes"}. ${verdict} ${remark}`;
  }

  /** Every cube has a number, so pointing at one is a guess, too. */
  tap(frame: Frame, x: number, y: number) {
    const { range, double } = this;
    const share = this.line[frame.grid.at(x, y)];
    const asking = this.phase === "ask" && share <= 1;
    frame.shock(x, y, asking ? 0.8 : 1.35);
    if (!asking) return;
    range.value = String(share * (double ? Number(range.max) : frame.count));
    this.choose(double ? range.valueAsNumber : Math.round(share * frame.count) + 1);
    if (double) return;
    this.pinned = true;
    this.plant(frame.grid, this.guess / frame.count);
  }

  // --- one frame ------------------------------------------------------------------------

  /** Handles clicks since the last frame and moves the game along. */
  private play(frame: Frame) {
    const { grid, time, dt, sound } = frame;
    if (this.pressed) {
      this.pressed = false;
      if (this.phase === "ask") this.lock(frame);
      else if (this.phase === "told") {
        this.ask(frame, !this.double);
        // The next move is made with the slider. This also makes screen readers say the question.
        if (document.activeElement === this.button) this.range.focus({ preventScroll: true });
      }
    }
    // A web font that arrives late moves the copy without any resize, so look twice a second.
    if (this.phase === "ask" && (time * 2) % 1 < dt * 2) this.fit(frame);
    this.pause -= dt;
    const beat = this.pause <= 0;
    if (beat && this.moved) {
      this.moved = false;
      this.pause = BEAT;
      this.clear(grid);
      this.write(grid, this.guess);
      sound.note(Math.round((this.guess / Number(this.range.max)) * 20), 0.25);
    } else if (beat && this.tune.length) {
      this.pause = BEAT * 1.2;
      sound.note(this.tune.shift() as number, 0.3);
    }
    if (this.clock < 0) return;

    this.clock += dt;
    const t = this.clock - LEAD;
    if (t > RUN + this.stand + CALM) this.clock = -1;
    if (this.phase !== "count" || t < 0) return;
    const done = Math.min(1, t / RUN) ** 2;
    if (this.spot.up && this.goal === 1 && !this.bullseye && done >= this.bet) this.pop(frame);
    if (t >= RUN) this.tell(frame);
    else if (beat) {
      this.pause = BEAT;
      this.write(grid, Math.floor(this.truth * done), String(this.truth).length);
      const step = Math.floor(done * 18);
      if (step > this.step) {
        this.step = step;
        sound.note(step, 0.2 + done * 0.15);
        if (this.double) sound.note(step + 5, 0.2);
      }
    }
  }

  frame(frame: Frame) {
    this.play(frame);
    rest(frame, GREEN);
    const { grid, layers, time, dt, pointer, presence, speaking } = frame;
    const { cols, rows, cell, random } = grid;
    const { line, ink, mark, rubbed, paint, goal, bet, spot, stride, hops, double, bullseye, pinned } = this;
    const open = !this.shown.digits;
    const t = this.clock - LEAD;
    const yours = this.phase === "ask" || (this.phase === "count" && t < 0);
    // The wall calms down from its end to its beginning. Up to here it still shows the count.
    const calm = t - RUN - this.stand;
    const edge = this.clock < 0 ? -1 : calm > 0 ? 1 - calm / CALM : 9;

    // Red bands run over the question mark, close enough together that there is always one.
    const width = Math.max(4, stride * 0.15);
    const along = (lane: number) => (((time / 1.9) * stride - lane) % stride + stride) % stride;
    for (let k = 0; k < 2; k += 1) {
      hops[k] = Math.sin(Math.min(1, along(this.dots[k] - width / 2) / (width * 1.6)) * Math.PI) * cell * 3.5;
    }
    const reach = pointer.presence > 0.3 && !pointer.busy ? cell * 2.4 : 0;

    let i = 0;
    for (let r = 0; r < rows; r += 1) {
      const y = grid.screenY(r);
      for (let c = 0; c < cols; c += 1, i += 1) {
        let face = GREEN;
        let side = GREEN;
        let h = layers.height[i];
        let axis = 0;
        let quarters = 1;
        let seconds = 0.16;
        let counted = false;

        if (line[i] <= edge) {
          const since = t - RUN * Math.sqrt(line[i] / goal);
          if (since > 0 && (goal === 1 || line[i] < goal)) {
            counted = true;
            face = goal === 1 && !spot.up && line[i] >= bet ? AMBER : GOLD;
            side = GOLD_SIDE;
            h += cell * 2.8 * Math.exp(-since * 8);
            if (since <= dt) {
              axis = 1;
              quarters = double ? 2 : 1;
              seconds = 0.36;
            }
          } else if (goal < 1 && line[i] <= 1 && t > RUN + ((line[i] - goal) / (1 - goal)) * 0.5) {
            // What a high guess has promised and the wall does not have.
            face = side = PIT;
            h = cell * -2.2;
            seconds = 0.3;
          }
          if (bullseye && t > RUN) {
            const d = Math.hypot(c - spot.col, r - spot.row);
            if (d < (t - RUN) * 60) {
              counted = true;
              face = Math.floor(d / 4.5) % 2 ? RED : BONE;
              side = RED_SIDE;
              seconds = 0.4;
            }
          }
        } else if (calm > 0) {
          axis = 1;
          quarters = -1;
          seconds = 0.4;
        }

        if (mark[i] && (pinned || line[i] <= edge)) {
          face = RED;
          side = RED_SIDE;
          h = cell * (spot.up ? mark[i] * 2.5 - 0.7 : -0.8);
        } else if (ink[i] && !speaking) {
          const part = ink[i];
          let red = yours;
          h = cell * (3.4 + (Math.sin(time * 1.1 - part * 0.85) * 0.5 + 0.5) * 1.1 + random[i] * 0.2);
          if (open) {
            const lane = along(c + r * SLANT);
            if (lane < width) {
              h += cell * 1.6 * Math.sin((lane / width) * Math.PI);
              rubbed[i] = 0;
            } else if (reach && Math.hypot(grid.screenX(c) - pointer.x, y - pointer.y) < reach) {
              // A hand on the question mark turns it over, too, until the next band wipes it.
              rubbed[i] = 1;
            }
            red = lane < width || rubbed[i] > 0;
            if (part > 1) h += hops[part - 2];
            seconds = 0.4;
          }
          face = counted ? INK : red ? RED : GOLD;
          side = counted ? PIT : red ? RED_SIDE : GOLD_SIDE;
        }

        if (paint[i] !== face) {
          paint[i] = face;
          grid.spinAxis[i] = axis;
          grid.spinQuarters[i] = quarters;
          grid.spinTime[i] = seconds;
          // Numbers cannot wait for a cube that is still busy turning into something else.
          if (seconds < 0.2 && presence === 1 && !grid.still(i)) {
            grid.color[i] = face;
            grid.flip(i, quarters, axis, seconds);
          }
        }
        layers.color[i] = face;
        layers.edge[i] = side;
        layers.height[i] = h;
      }
    }
  }
}
