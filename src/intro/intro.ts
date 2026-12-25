// 2001: how it starts, how it ends and how it comes back.

import { OldPage } from "./old-page";
import { LENGTH, Shatter } from "./shatter";

const html = document.documentElement;
const host = document.getElementById("old") as HTMLElement;

type Point = { x: number; y: number };

export const introWanted = () => html.classList.contains("intro");

/** Keys that end 2001, besides everything that types a character. */
const PRESSES = /^(Enter|Escape|Tab|Home|End|Page\w+|Arrow\w+)$/;
/** Seconds after which it gives up by itself. */
const PATIENCE = 4.6;

const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));

/** The finger that ends 2001 lifts over the new page. That must not count as a click there. */
function swallowClick() {
  const swallow = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => removeEventListener("click", swallow, true), 700);
}

/** Resolves with the place of the first click, key or scroll. `press` does it by hand. */
function untilTouched(page: OldPage) {
  let press = () => undefined as void;
  const touched = new Promise<Point>((resolve) => {
    let over = false;
    const hit = (at: Point, byHand: boolean) => {
      if (over) return;
      over = true;
      removeEventListener("pointerdown", click);
      removeEventListener("keydown", key);
      // Leftover momentum should not carry the visitor past the first page.
      window.setTimeout(() => {
        removeEventListener("wheel", scroll);
        removeEventListener("touchmove", scroll);
      }, 1000);
      if (byHand) swallowClick();
      resolve(at);
    };
    press = () => hit({ x: page.button.x + page.button.w / 2, y: page.button.y + page.button.h / 2 }, false);
    const click = (e: PointerEvent) => hit({ x: e.clientX, y: e.clientY }, true);
    const key = (e: KeyboardEvent) => {
      // Shortcuts and function keys belong to the browser.
      if (e.ctrlKey || e.metaKey || e.altKey || !(e.key.length === 1 || PRESSES.test(e.key))) return;
      if (e.key !== "Tab") e.preventDefault();
      press();
    };
    const scroll = (e: Event) => {
      if (e.cancelable) e.preventDefault();
      press();
    };
    addEventListener("pointerdown", click);
    addEventListener("keydown", key);
    addEventListener("wheel", scroll, { passive: false });
    addEventListener("touchmove", scroll, { passive: false });
  });
  return { touched, press: () => press() };
}

/**
 * Shows the 2001 page until somebody has had enough of it, then blows it to pieces. `gone` is
 * called as soon as the first cubes fly, `again` lets it fly together first.
 */
export async function play2001(gone: () => void, again = false) {
  html.classList.add("intro");
  const page = new OldPage();
  const canvas = document.createElement("canvas");
  const cubes = Shatter.on(canvas);
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  let changed = true;
  const layout = () => {
    const { clientWidth: w, clientHeight: h } = host;
    page.layout(w, h, dpr);
    cubes?.resize(w, h, dpr, page.button);
    cubes?.print(page.canvas);
    changed = true;
  };
  layout();
  host.replaceChildren(cubes ? canvas : page.canvas);
  void document.fonts.load('700 40px "Comic Relief"').then(layout);
  addEventListener("resize", layout);
  const move = (e: PointerEvent) => cubes && Object.assign(cubes.finger, { x: e.clientX, y: e.clientY, strength: 1 });
  addEventListener("pointermove", move);

  const centre = { x: innerWidth / 2, y: innerHeight / 2 };
  let last = await frame();
  /** Seconds since the last frame. A tab in the background waits. */
  const step = async () => {
    const now = await frame();
    const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
    last = now;
    return dt;
  };
  if (again && cubes) for (let t = LENGTH; t > 0; t -= (await step()) * 1.5) cubes.draw(0, t, centre);

  const { touched, press } = untilTouched(page);
  let hit: Point | null = null;
  void touched.then((at) => (hit = at));
  let clock = 0;
  let tick = -1;
  while (!hit) {
    clock += await step();
    if (Math.floor(clock * 12) !== tick) {
      tick = Math.floor(clock * 12);
      page.tick(clock, (tile, x, y) => cubes?.patch(tile, x, y));
      changed = true;
    }
    if (cubes) cubes.finger.strength *= 0.97;
    if (changed || clock > 1.4) cubes?.draw(clock, -1, centre);
    if (clock > PATIENCE) press();
  }

  try {
    sessionStorage.setItem("deflow:seen", "1");
  } catch {
    // Storage is blocked: it simply plays again next time.
  }
  removeEventListener("resize", layout);
  removeEventListener("pointermove", move);
  html.classList.replace("intro", "outro");
  gone();
  if (cubes) {
    for (let t = 0; t < LENGTH; t += await step()) cubes.draw(clock, t, hit);
    cubes.dispose();
  } else {
    await page.canvas.animate({ transform: ["none", "translateY(20%) rotate(4deg)", "translateY(130%) rotate(14deg)"] }, { duration: 1100, easing: "cubic-bezier(.5,0,.9,.6)" }).finished;
  }
  host.replaceChildren();
  html.classList.remove("outro");
}
