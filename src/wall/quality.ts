import type { Renderer } from "./renderer";

const WINDOW = 50; // frames

/**
 * Trades resolution and shadow length for a steady frame rate on slower devices.
 * Some browsers simply run at 30 fps to save power. There nothing is gained, so
 * after two cuts without effect the wall gets its full quality back for good.
 */
export class Governor {
  private frames = 0;
  private slow = 0;
  private total = 0;
  private useless = 0;
  /** Mean frame time and quality before the last cut. */
  private before: { mean: number; dpr: number; steps: number } | null = null;
  private best: { dpr: number; steps: number } | null = null;

  constructor(private readonly renderer: Renderer) {}

  watch(elapsed: number) {
    if (this.useless > 1 || elapsed > 0.25) return; // a hiccup or a returning tab, not a slow device
    this.frames += 1;
    this.total += elapsed;
    if (elapsed > 0.021) this.slow += 1;
    if (this.frames < WINDOW) return;
    const mean = this.total / WINDOW;
    const slow = this.slow > WINDOW * 0.55;
    this.frames = this.slow = this.total = 0;
    if (!slow) {
      this.before = null;
      return;
    }
    if (this.before && mean > this.before.mean * 0.93) this.useless += 1;
    else this.best = null;
    if (this.useless > 1 && this.best) this.set(this.best.dpr, this.best.steps);
    else this.lower(mean);
  }

  private lower(mean: number) {
    const { dpr, shadowSteps: steps } = this.renderer;
    this.before = { mean, dpr, steps };
    this.best ??= { dpr, steps };
    if (dpr > 1) this.set(Math.max(1, dpr - 0.25), steps);
    else if (steps > 5) this.set(dpr, steps - 2);
    else if (dpr > 0.7) this.set(dpr - 0.15, steps);
  }

  private set(dpr: number, steps: number) {
    const { renderer } = this;
    renderer.shadowSteps = steps;
    if (dpr !== renderer.dpr) renderer.resize(renderer.width, renderer.height, dpr);
    renderer.maxDpr = dpr;
  }
}
