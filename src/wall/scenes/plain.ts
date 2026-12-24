import { themes, type ThemeName } from "../../content/themes";
import { hex, type Packed } from "../color";
import { noise } from "../math";
import type { Frame, Scene } from "../scene";

/** Paints the whole wall in one colour with a slow swell. The ground most scenes stand on. */
export function rest({ grid, layers, time }: Frame, color: Packed) {
  const { cols, rows, cell, random } = grid;
  layers.color.fill(color);
  layers.edge.fill(color);
  layers.tiltX.fill(0);
  layers.tiltY.fill(0);
  layers.glow.fill(0);
  let i = 0;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1, i += 1) {
      const ridge = Math.max(0, noise(c * 0.075 + time * 0.12, r * 0.085 - time * 0.07) - 0.42) * 3.1;
      layers.height[i] = cell * (random[i] * 0.34 + ridge * ridge * 0.9);
    }
  }
}

/** A resting wall in the section's colours. */
export class Plain implements Scene {
  readonly back: Packed;
  private readonly base: Packed;

  constructor(name: ThemeName) {
    this.back = hex(themes[name].back);
    this.base = hex(themes[name].base);
  }

  frame(frame: Frame) {
    rest(frame, this.base);
  }
}
