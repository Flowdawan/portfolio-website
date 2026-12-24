// 2001: how it starts, how it ends and how it comes back.

import type { Packed } from "../wall/color";
import { clamp, hash } from "../wall/math";
import { OldPage } from "../wall/old-page";
import type { Wall } from "../wall/wall";

const html = document.documentElement;
const host = document.getElementById("old") as HTMLElement;

type Point = { x: number; y: number };
/** Where 2001 was hit. `byHand` is false when it gave up by itself. */
export type Hit = Point & { byHand: boolean; pixel: [number, number, number] };

export const introWanted = () => html.classList.contains("intro");

/** Keys that end 2001, besides everything that types a character. */
const PRESSES = /^(Enter|Escape|Tab|Home|End|Page\w+|Arrow\w+)$/;

/** The page is on: labels appear as soon as the wall has made room for them. */
function leave2001() {
  html.classList.remove("intro");
  try {
    sessionStorage.setItem("deflow:seen", "1");
  } catch {
    // Storage is blocked: the intro simply plays again next time.
  }
}

/** The 2001 page on a plain canvas, for the moment until the wall can take over. */
export class Waiting {
  readonly page = new OldPage();
  /** Somebody was faster than the shader compiler. */
  early: Point | null = null;
  private readonly timer: number;
  private readonly remember = (e: PointerEvent) => (this.early ??= { x: e.clientX, y: e.clientY });

  constructor() {
    const layout = () => this.page.layout(host.clientWidth, host.clientHeight, Math.min(devicePixelRatio || 1, 1.5));
    layout();
    host.append(this.page.canvas);
    void document.fonts.load('700 40px "Comic Relief"').then(() => this.page.canvas.isConnected && layout());
    const started = performance.now();
    this.timer = window.setInterval(() => this.page.tick((performance.now() - started) / 1000), 80);
    addEventListener("pointerdown", this.remember);
  }

  end() {
    clearInterval(this.timer);
    removeEventListener("pointerdown", this.remember);
    this.page.canvas.remove();
  }
}

/** The finger that ends 2001 lifts over the new page. That must not count as a click there. */
function swallowClick() {
  const swallow = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => removeEventListener("click", swallow, true), 700);
}

/** Any click, key or scroll ends 2001. `patience` fires it by itself. */
function untilTouched(page: OldPage, patience: (press: () => void) => void, early: Point | null = null) {
  return new Promise<Hit>((resolve) => {
    let over = false;
    const hit = ({ x, y }: Point, byHand: boolean) => {
      if (over) return;
      over = true;
      removeEventListener("pointerdown", click);
      removeEventListener("keydown", key);
      // Leftover wheel momentum should not carry the visitor past the hero.
      window.setTimeout(() => removeEventListener("wheel", wheel), 1300);
      if (byHand) swallowClick();
      resolve({ x, y, byHand, pixel: page.pixel(x, y) });
    };
    const press = () => hit({ x: page.button.x + page.button.w / 2, y: page.button.y + page.button.h / 2 }, false);
    const click = (e: PointerEvent) => hit({ x: e.clientX, y: e.clientY }, true);
    const key = (e: KeyboardEvent) => {
      // Shortcuts and function keys belong to the browser.
      if (e.ctrlKey || e.metaKey || e.altKey || !(e.key.length === 1 || PRESSES.test(e.key))) return;
      if (e.key !== "Tab") e.preventDefault();
      press();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      press();
    };
    addEventListener("pointerdown", click);
    addEventListener("keydown", key);
    addEventListener("wheel", wheel, { passive: false });
    if (early) hit(early, true);
    else patience(press);
  });
}

/** 2001 on the wall. `prepare` runs right before everything flies apart and picks the sparks. */
export async function playOnWall(wall: Wall, page: OldPage, prepare: (hit: Hit) => Packed[], early: Point | null = null) {
  const hit = await untilTouched(
    page,
    (press) => {
      // Somebody who is busy poking the page gets a little longer. This runs on
      // the wall's clock, so a tab opened in the background waits to be seen.
      wall.onTick = (seconds) => {
        const idle = performance.now() - wall.pointer.lastInput;
        if (seconds > 4.6 && (idle > 1300 || seconds > 11)) press();
      };
    },
    early,
  );
  wall.onTick = () => undefined;
  wall.release(hit.x, hit.y, prepare(hit));
  leave2001();
}

/** Without WebGL the page still falls apart, just in two dimensions. */
export async function playFlat(page: OldPage, early: Point | null) {
  const { x, y } = await untilTouched(page, (press) => window.setTimeout(press, 4600), early);
  const source = page.canvas;
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext("2d");
  leave2001();
  if (!ctx) return;
  host.classList.add("falling");
  host.replaceChildren(canvas);

  const scale = source.width / host.clientWidth;
  const size = Math.ceil(source.width / (innerWidth < 700 ? 14 : 34));
  const cols = Math.ceil(source.width / size);
  const rows = Math.ceil(source.height / size);
  const start = performance.now();
  await new Promise<void>((done) => {
    const frame = () => {
      const t = (performance.now() - start) / 1000;
      let left = 0;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < cols * rows; i += 1) {
        const c = i % cols;
        const r = (i / cols) | 0;
        const cx = (c + 0.5) * size;
        const cy = (r + 0.5) * size;
        const age = t - Math.hypot(cx - x * scale, cy - y * scale) / (1500 * scale) - hash(c, r) * 0.12;
        const k = 1 - clamp(age / 0.8, 0, 1) ** 2;
        if (k <= 0) continue;
        left += 1;
        const spin = Math.max(0, age) * (hash(r, c) - 0.5) * 9;
        const drop = Math.max(0, age) ** 2 * 900 * scale;
        ctx.setTransform(Math.cos(spin) * k, Math.sin(spin) * k, -Math.sin(spin) * k, Math.cos(spin) * k, cx, cy + drop);
        ctx.drawImage(source, c * size, r * size, size, size, -size / 2, -size / 2, size, size);
      }
      if (left) requestAnimationFrame(frame);
      else done();
    };
    frame();
  });
  host.classList.remove("falling");
  host.replaceChildren();
}
