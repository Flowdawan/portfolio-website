import type { Renderer } from "./renderer";

const WINDOW = 50; // frames

/** Trades resolution and shadow length for a steady frame rate on slower devices. */
export class Governor {
  private frames = 0;
  private slow = 0;

  constructor(private readonly renderer: Renderer) {}

  watch(elapsed: number) {
    if (elapsed > 0.25) return; // a hiccup or a returning tab, not a slow device
    this.frames += 1;
    if (elapsed > 0.021) this.slow += 1;
    if (this.frames < WINDOW) return;
    if (this.slow > WINDOW * 0.55) this.lower();
    this.frames = this.slow = 0;
  }

  private lower() {
    const { renderer } = this;
    const { width, height, dpr } = renderer;
    if (dpr > 1) renderer.resize(width, height, Math.max(1, dpr - 0.25));
    else if (renderer.shadowSteps > 5) renderer.shadowSteps -= 2;
    else if (dpr > 0.7) renderer.resize(width, height, dpr - 0.15);
    renderer.maxDpr = renderer.dpr;
  }
}
