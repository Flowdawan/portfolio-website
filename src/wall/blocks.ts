import { hex, type Packed } from "./color";
import { MARGIN, type Grid } from "./grid";
import type { Renderer } from "./renderer";

// Every element with [data-block] has a body in the wall: the cubes under it
// fuse into one smooth slab, take its colour and move to its height. Text sits
// in wells the wall makes room for, buttons are blocks you can actually press.
//
//   data-block="plate"  raised slab (titles)
//   data-block="well"   sunken slab (copy)
//   data-block="key"    a button: rises on hover, sinks when pressed
//
// Colours come from the custom properties --face and --side.

const LIFT = { plate: 1.3, well: -1.1, key: 1.7 } as const;
type Kind = keyof typeof LIFT;

export type Block = {
  el: HTMLElement;
  /** Inner element that rides on the cubes, so labels move with their key. */
  ride: HTMLElement | null;
  /** Section it belongs to; null for fixed elements such as the navigation. */
  section: HTMLElement | null;
  kind: Kind;
  face: Packed;
  side: Packed;
  hover: boolean;
  held: boolean;
  /** Extra lift a scene can add, in cubes. */
  boost: number;
  glow: number;
  /** Has its slab formed? Only then the label is printed on it. */
  on: boolean;
  /** Current offset of the label from its place in the layout. */
  dx: number;
  dy: number;
  last: string;
};

const color = (style: CSSStyleDeclaration, name: string, fallback: string) => {
  const value = style.getPropertyValue(name).trim();
  return hex(/^#[0-9a-f]{6}$/i.test(value) ? value : fallback);
};

export class Blocks {
  readonly all: Block[] = [];
  private readonly byElement = new Map<Element, Block>();

  constructor(root: ParentNode = document) {
    for (const el of root.querySelectorAll<HTMLElement>("[data-block]")) {
      const block: Block = {
        el,
        ride: el.querySelector<HTMLElement>(":scope > [data-ride]"),
        section: el.closest<HTMLElement>("[data-scene]"),
        kind: (el.dataset.block || "well") as Kind,
        face: 0,
        side: 0,
        hover: false,
        held: false,
        boost: 0,
        glow: 0,
        on: false,
        dx: 0,
        dy: 0,
        last: "",
      };
      this.all.push(block);
      this.byElement.set(el, block);
      if (block.kind !== "key") continue;
      el.addEventListener("pointerenter", (e) => (block.hover = e.pointerType === "mouse"));
      el.addEventListener("pointerleave", () => (block.hover = block.held = false));
      el.addEventListener("pointerdown", () => (block.held = true));
      el.addEventListener("pointerup", () => (block.held = false));
      el.addEventListener("pointercancel", () => (block.held = false));
      el.addEventListener("focus", () => (block.hover = el.matches(":focus-visible")));
      el.addEventListener("blur", () => (block.hover = block.held = false));
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") block.held = true;
      });
      el.addEventListener("keyup", () => (block.held = false));
    }
    // The navigation is painted last, so it stays on top of whatever scrolls by.
    this.all.sort((a, b) => Number(!a.section) - Number(!b.section));
    this.readColors();
  }

  get(el: Element) {
    return this.byElement.get(el);
  }

  /**
   * Fixed blocks have an opaque label, so copy can scroll away underneath them.
   * For that the label has to cover its slab exactly: round every edge to a cell.
   */
  fit(cell: number) {
    const fixed = this.all.filter((block) => !block.section);
    for (const { el } of fixed) el.style.width = el.style.flex = "";
    const widths = fixed.map(({ el }) => {
      const { left, right } = el.getBoundingClientRect();
      const natural = Math.max(right - left, el.scrollWidth);
      return Math.max(1, Math.round((left + natural) / cell) - Math.round(left / cell));
    });
    fixed.forEach(({ el }, i) => {
      el.style.flex = "none";
      el.style.width = `${widths[i] * cell}px`;
    });
  }

  /** Takes back everything written onto the elements, for as long as there is no wall. */
  letGo() {
    for (const { el, ride } of this.all) {
      el.style.width = el.style.flex = "";
      if (ride) ride.style.transform = "";
    }
    for (const block of this.all) block.last = "";
  }

  /** Call after classes or custom properties changed. */
  readColors() {
    for (const block of this.all) {
      const style = getComputedStyle(block.el);
      block.face = color(style, "--face", "#F6EFE3");
      block.side = color(style, "--side", "#17111D");
    }
  }

  /** Writes all visible blocks into the grid targets. Cubes that still show 2001 are left alone. */
  apply(grid: Grid, visible: Set<HTMLElement>, width: number, height: number, scrollSpeed: number, released: Uint8Array) {
    const { cell, cols } = grid;
    // While scrolling, clear the way ahead of the text instead of under it.
    const ahead = Math.max(-140, Math.min(140, scrollSpeed * 0.09));
    for (const block of this.all) {
      if (block.section && !visible.has(block.section)) continue;
      const rect = block.el.getBoundingClientRect();
      if (rect.width === 0) continue;
      const moving = block.section ? ahead : 0;
      const top = rect.top - Math.max(0, moving);
      const bottom = rect.bottom - Math.min(0, moving);
      if (bottom < -cell * 2 || top > height + cell * 2 || rect.right < 0 || rect.left > width) continue;
      const c0 = Math.max(0, Math.round(rect.left / cell) + MARGIN);
      const c1 = Math.min(cols, Math.round(rect.right / cell) + MARGIN);
      const r0 = Math.max(0, Math.round(top / cell) + MARGIN);
      const r1 = Math.min(grid.rows, Math.round(bottom / cell) + MARGIN);
      const lift = (LIFT[block.kind] + block.boost + (block.held ? -2 : block.hover ? 1.4 : 0)) * cell;
      for (let r = r0; r < r1; r += 1) {
        for (let i = r * cols + c0, end = r * cols + c1; i < end; i += 1) {
          if (!released[i]) continue;
          grid.color[i] = block.face;
          grid.edge[i] = block.side;
          grid.height[i] = lift;
          grid.fuse[i] = 1;
          grid.tiltX[i] = 0;
          grid.tiltY[i] = 0;
          grid.glow[i] = block.glow;
        }
      }
    }
  }

  /**
   * Prints labels once their slab has formed and moves them along with its cubes.
   * Slabs jump from cell to cell; once the page has stopped scrolling, every
   * label glides to the middle of the slab it ended up on.
   */
  ride(grid: Grid, renderer: Renderer, visible: Set<HTMLElement>, steady: boolean, scrolling: boolean) {
    const { cell } = grid;
    const middle = (from: number, to: number) => ((Math.round(from / cell) + Math.round(to / cell)) / 2) * cell;
    for (const block of this.all) {
      if (block.section && !visible.has(block.section)) continue;
      const rect = block.el.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > renderer.height || !rect.width) continue;
      const formed = this.formed(grid, block, rect, renderer.height);
      if (block.on ? formed < 0.3 : formed > 0.75 && steady) {
        block.on = !block.on;
        block.el.classList.toggle("on", block.on);
      }
      if (!block.ride) continue;
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const loose = scrolling && block.section !== null;
      block.dx += ((loose ? 0 : middle(rect.left, rect.right) - x) - block.dx) * 0.22;
      block.dy += ((loose ? 0 : middle(rect.top, rect.bottom) - y) - block.dy) * 0.22;
      const cx = x + block.dx;
      const cy = y + block.dy;
      const z = grid.level[grid.at(cx, cy)];
      const [ax, ay] = renderer.project(cx, cy, z);
      let next = `translate(${(ax - x).toFixed(1)}px,${(ay - y).toFixed(1)}px)`;
      // Long copy keeps its size, so it stays crisp.
      if (block.kind !== "well") next += ` scale(${((renderer.project(cx + 100, cy, z)[0] - ax) / 100).toFixed(4)})`;
      if (next !== block.last) block.ride.style.transform = block.last = next;
    }
  }

  /** Share of the slab's sampled cubes that have arrived in its colour. */
  private formed(grid: Grid, block: Block, rect: DOMRect, height: number) {
    let ready = 0;
    let seen = 0;
    for (let k = 0; k < 9; k += 1) {
      const y = rect.top + rect.height * (0.2 + 0.3 * ((k / 3) | 0));
      if (y < 0 || y > height) continue;
      const i = grid.at(rect.left + rect.width * (0.15 + 0.35 * (k % 3)), y);
      seen += 1;
      if (grid.to[i] === block.face && (block.on || grid.still(i))) ready += 1;
    }
    return seen ? ready / seen : 0;
  }
}
