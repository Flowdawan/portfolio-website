import type { Pointer } from "./scene";

const INTERACTIVE = "a, button, input, label, [data-block]";

/** Mouse, pen and fingers. Touch keeps reporting while the page scrolls under it. */
export class PointerTracker implements Pointer {
  x = innerWidth / 2;
  y = innerHeight / 2;
  vx = 0;
  vy = 0;
  presence = 0;
  down = false;
  busy = false;
  /** performance.now() of the last sign of life, for the idle clock. */
  lastInput = performance.now();
  private tx = this.x;
  private ty = this.y;
  private inside = false;
  private still = 0;

  constructor() {
    const move = (x: number, y: number, target: EventTarget | null) => {
      if (!this.inside) {
        this.x = x;
        this.y = y;
      }
      this.tx = x;
      this.ty = y;
      this.inside = true;
      this.still = 0;
      this.lastInput = performance.now();
      this.busy = target instanceof Element && target.closest(INTERACTIVE) !== null;
    };
    addEventListener("pointermove", (e) => move(e.clientX, e.clientY, e.target), { passive: true });
    addEventListener("pointerdown", (e) => {
      move(e.clientX, e.clientY, e.target);
      this.down = true;
    });
    addEventListener("pointerup", () => (this.down = false));
    addEventListener("pointercancel", () => (this.down = false));
    addEventListener("touchmove", (e) => move(e.touches[0].clientX, e.touches[0].clientY, null), { passive: true });
    addEventListener("touchend", () => (this.inside = false), { passive: true });
    document.documentElement.addEventListener("pointerleave", () => (this.inside = false));
    for (const type of ["keydown", "wheel", "scroll"]) {
      addEventListener(type, () => (this.lastInput = performance.now()), { passive: true });
    }
  }

  step(dt: number) {
    const k = 1 - Math.exp(-dt * 22);
    const px = this.x;
    const py = this.y;
    this.x += (this.tx - this.x) * k;
    this.y += (this.ty - this.y) * k;
    const s = 1 - Math.exp(-dt * 12);
    this.vx += ((this.x - px) / Math.max(dt, 0.001) - this.vx) * s;
    this.vy += ((this.y - py) / Math.max(dt, 0.001) - this.vy) * s;
    this.still += dt;
    const target = this.inside && this.still < 2.5 ? 1 : 0;
    this.presence += (target - this.presence) * (1 - Math.exp(-dt * (target ? 12 : 2.5)));
  }
}
