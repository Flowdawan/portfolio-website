import { themes } from "../../content/themes";
import { hex, toHsl, type Packed } from "../color";
import { MARGIN } from "../grid";
import { writeName } from "../lettering";
import { noise } from "../math";
import type { Frame, Scene } from "../scene";

type Look = { name: string; base: string; back: string; letters: string; side: string; well: string; wellInk: string; key: string; keySide: string };

const { hero } = themes;

/** The pixel you click in 2001 decides which of these the wall comes out in. */
const LOOKS: Record<string, Look> = {
  red: { name: "red", base: hero.base, back: hero.back, letters: hero.a, side: hero.b, well: hero.well, wellInk: hero.wellInk, key: hero.key, keySide: hero.keySide },
  yellow: { name: "yellow", base: "#FFC800", back: "#7A4A00", letters: "#2D2AE8", side: "#100E5C", well: "#100E5C", wellInk: "#FFF4E2", key: "#FF8FC7", keySide: "#8E1F57" },
  green: { name: "green", base: "#14A05A", back: "#04331F", letters: "#FFE14D", side: "#7A4A00", well: "#043021", wellInk: "#FFF4E2", key: "#FF8FC7", keySide: "#8E1F57" },
  cyan: { name: "sky blue", base: "#6FD3FF", back: "#1C4F86", letters: "#FF4A1C", side: "#7A1503", well: "#0E2F63", wellInk: "#FFF4E2", key: "#FFE14D", keySide: "#8F6A00" },
  blue: { name: "blue", base: "#2D2AE8", back: "#0B0A4A", letters: "#FFD400", side: "#8F4A00", well: "#12106B", wellInk: "#FFF4E2", key: "#FF8FC7", keySide: "#8E1F57" },
  pink: { name: "pink", base: "#FF8FC7", back: "#8E1F57", letters: "#E3122B", side: "#6B0014", well: "#6B0A2E", wellInk: "#FFE3F0", key: "#FFE14D", keySide: "#8F4A00" },
  white: { name: "white", base: "#F6EFE3", back: "#A79C88", letters: "#17111D", side: "#FF4A1C", well: "#17111D", wellInk: "#FFF4E2", key: "#FF4A1C", keySide: "#7A1503" },
  black: { name: "black", base: "#2A2036", back: "#07040B", letters: "#7CF2B8", side: "#157A4C", well: "#0F0A16", wellInk: "#FFF4E2", key: "#FF8FC7", keySide: "#8E1F57" },
};

export function lookFor(pixel: Packed): Look {
  const [h, s, l] = toHsl(pixel);
  if (l < 0.09) return LOOKS.black;
  if (l > 0.93 || s < 0.12) return LOOKS.white;
  if (h < 34 || h >= 345) return LOOKS.red;
  if (h < 72) return LOOKS.yellow;
  if (h < 165) return LOOKS.green;
  if (h < 205) return LOOKS.cyan;
  if (h < 268) return LOOKS.blue;
  return LOOKS.pink;
}

export class Hero implements Scene {
  back = hex(hero.back);
  private base = hex(hero.base);
  private letters = hex(hero.a);
  private side = hex(hero.b);
  private mask = new Uint8Array(0);
  /** Colours that fly around when the old page bursts into this one. */
  paints = [hero.base, hero.a, hero.key].map(hex);

  use(look: Look) {
    this.paints = [look.base, look.letters, look.key].map(hex);
    this.back = hex(look.back);
    this.base = hex(look.base);
    this.letters = hex(look.letters);
    this.side = hex(look.side);
  }

  build({ grid, area }: Frame) {
    this.mask = new Uint8Array(grid.n);
    const top = Math.round(area.y / grid.cell);
    const rows = Math.round(area.h / grid.cell);
    const lines = grid.viewCols < 50 ? ["FLO", "RIAN"] : ["FLORIAN"];
    const used = writeName(grid, this.mask, lines, top, rows);
    // Sit in the middle of the free area if there is room left.
    const shift = Math.max(0, Math.floor((rows - used) / 2));
    if (shift) this.mask = this.mask.slice(0, grid.n - shift * grid.cols).reduce((out, v, i) => ((out[i + shift * grid.cols] = v), out), new Uint8Array(grid.n));
  }

  frame({ grid, layers, time, speaking }: Frame) {
    const { cols, rows, cell, random } = grid;
    const { mask } = this;
    let i = 0;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1, i += 1) {
        const letter = speaking ? 0 : mask[i];
        if (letter) {
          // Every letter is its own pile of blocks; a slow swell runs through them.
          const swell = Math.sin(time * 0.9 - letter * 0.85) * 0.5 + 0.5;
          layers.color[i] = this.letters;
          layers.edge[i] = this.side;
          layers.height[i] = cell * (2.6 + swell * 2.6 + random[i] * 0.22);
        } else {
          const n = noise((c - MARGIN) * 0.075 + time * 0.12, r * 0.085 - time * 0.07);
          const ridge = Math.max(0, n - 0.42) * 3.1;
          layers.color[i] = this.base;
          layers.edge[i] = this.base;
          layers.height[i] = cell * (random[i] * 0.34 + ridge * ridge * 0.9);
        }
        layers.tiltX[i] = layers.tiltY[i] = layers.glow[i] = 0;
      }
    }
  }
}

export { LOOKS };
export type { Look };
