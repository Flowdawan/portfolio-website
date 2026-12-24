// Letters built directly on the cube grid. FLORIAN is drawn by hand (well, by
// arithmetic), so every stem ends exactly on a cube at every screen size.
// Everything else is rasterised from the display font.

import type { Grid } from "./grid";
import { MARGIN } from "./grid";

type Pen = {
  w: number;
  h: number;
  /** Fill (or clear) the cells [x0, x1) x [y0, y1). */
  box(x0: number, y0: number, x1: number, y1: number, on?: boolean): void;
  /** Round a corner of the box by stepping it back. */
  round(x: number, y: number, dx: 1 | -1, dy: 1 | -1, r: number): void;
};

const GLYPHS: Record<string, (p: Pen, slit: number) => void> = {
  F(p, s) {
    const bar = Math.round(p.h * 0.33);
    const stem = Math.round(p.w * 0.52);
    p.box(0, 0, p.w, p.h);
    p.box(stem, bar, p.w, bar + s, false);
    p.box(stem, bar + s + Math.round(p.h * 0.25), p.w, p.h, false);
    p.box(p.w - 1, bar + s, p.w, p.h, false);
  },
  L(p) {
    const stem = Math.round(p.w * 0.52);
    p.box(0, 0, p.w, p.h);
    p.box(stem, 0, p.w, p.h - Math.round(p.h * 0.36), false);
  },
  O(p, s) {
    const r = Math.max(1, Math.round(p.w * 0.3));
    p.box(0, 0, p.w, p.h);
    p.round(0, 0, 1, 1, r);
    p.round(p.w - 1, 0, -1, 1, r);
    p.round(0, p.h - 1, 1, -1, r);
    p.round(p.w - 1, p.h - 1, -1, -1, r);
    const x = Math.floor((p.w - s) / 2);
    p.box(x, Math.round(p.h * 0.28), x + s, Math.round(p.h * 0.72), false);
  },
  R(p, s) {
    const r = Math.max(1, Math.round(p.w * 0.28));
    const waist = Math.round(p.h * 0.58);
    p.box(0, 0, p.w, p.h);
    p.round(p.w - 1, 0, -1, 1, r);
    // bowl and leg meet at a notch on the right
    for (let i = 0; i < Math.max(1, r - 1); i += 1) {
      p.box(p.w - 1 - i, waist - (r - 1 - i) + 1, p.w - i, waist + (r - 1 - i), false);
    }
    const top = Math.round(p.h * 0.27);
    p.box(Math.round(p.w * 0.45), top, Math.round(p.w * 0.45) + Math.max(s, Math.round(p.w * 0.2)), top + s, false);
    const x = Math.floor((p.w - s) / 2) + (p.w > 8 ? 0 : 1);
    p.box(x, p.h - Math.round(p.h * 0.3), x + s, p.h, false);
  },
  I(p) {
    p.box(0, 0, p.w, p.h);
  },
  A(p, s) {
    const slope = Math.max(1, Math.round(p.w * 0.24));
    p.box(0, 0, p.w, p.h);
    for (let y = 0; y < p.h; y += 1) {
      const cut = Math.round(slope * (1 - y / (p.h * 0.82)));
      if (cut > 0) {
        p.box(0, y, cut, y + 1, false);
        p.box(p.w - cut, y, p.w, y + 1, false);
      }
    }
    const x = Math.floor((p.w - s) / 2);
    const top = Math.round(p.h * 0.34);
    p.box(x, top, x + s, top + Math.max(s, Math.round(p.h * 0.14)), false);
    p.box(x, p.h - Math.round(p.h * 0.22), x + s, p.h, false);
  },
  N(p) {
    const stem = Math.round(p.w * 0.34);
    const inner = p.w - stem * 2;
    p.box(0, 0, p.w, p.h);
    // Two notches leave the diagonal standing between the stems.
    for (let i = 0; i < inner; i += 1) {
      p.box(stem + i, 0, stem + i + 1, Math.round((p.h * 0.52 * (i + 0.5)) / inner), false);
      p.box(stem + i, p.h - Math.round((p.h * 0.52 * (inner - i - 0.5)) / inner), stem + i + 1, p.h, false);
    }
  },
};

const WIDTHS: Record<string, number> = { I: 0.5 };

/**
 * Writes a word into a per-cell mask: 0 = wall, n = n-th letter.
 * `lines` breaks the word on narrow screens. Returns the rows it occupies.
 */
export function writeName(grid: Grid, mask: Uint8Array, lines: string[], top: number, maxRows: number) {
  mask.fill(0);
  const gap = 1;
  // Raised letters come closer to the viewer and grow, so leave room at the sides.
  const side = grid.viewCols < 50 ? 2 : 4;
  const room = grid.viewCols - side * 2;
  let letter = 0;
  let y = top;
  const perLine = Math.floor((maxRows - (lines.length - 1) * 2) / lines.length);
  for (const line of lines) {
    const units = Array.from(line).reduce((sum, ch) => sum + (WIDTHS[ch] ?? 1), 0);
    const unit = (room - gap * (line.length - 1)) / units;
    const h = Math.min(perLine, Math.round(unit * 1.42));
    const slit = unit >= 9 ? 2 : 1;
    // Spread rounding leftovers so the word always spans the full width.
    let exact = MARGIN + side;
    for (const ch of line) {
      const x0 = Math.round(exact);
      exact += unit * (WIDTHS[ch] ?? 1);
      const x1 = Math.round(exact);
      exact += gap;
      letter += 1;
      const w = x1 - x0;
      const cells = new Uint8Array(w * h);
      const pen: Pen = {
        w,
        h,
        box(ax, ay, bx, by, on = true) {
          for (let r = Math.max(0, ay); r < Math.min(h, by); r += 1)
            for (let c = Math.max(0, ax); c < Math.min(w, bx); c += 1) cells[r * w + c] = on ? 1 : 0;
        },
        round(x, cy, dx, dy, r) {
          for (let j = 0; j < r; j += 1) {
            const cut = Math.round(r - Math.sqrt(r * r - (r - j - 0.5) * (r - j - 0.5)));
            for (let i = 0; i < cut; i += 1) cells[(cy + j * dy) * w + x + i * dx] = 0;
          }
        },
      };
      GLYPHS[ch]?.(pen, slit);
      for (let r = 0; r < h; r += 1)
        for (let c = 0; c < w; c += 1) if (cells[r * w + c]) mask[(y + MARGIN + r) * grid.cols + x0 + c] = letter;
    }
    y += h + 2;
  }
  return y - 2 - top;
}

const scratch = typeof document === "undefined" ? null : document.createElement("canvas");

/**
 * Rasterises any text in the display font into per-cell coverage (0..1).
 * The rectangle is given in screen cells; the text is scaled to fit it.
 */
export function rasterise(grid: Grid, text: string, x: number, y: number, w: number, h: number, out: Float32Array) {
  const ctx = scratch?.getContext("2d", { willReadFrequently: true });
  if (!scratch || !ctx || w < 2 || h < 2) return;
  const S = 4;
  scratch.width = Math.round(w * S);
  scratch.height = Math.round(h * S);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `100px "Gasoek One"`;
  const m = ctx.measureText(text);
  const inkH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  const inkW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const size = Math.min((scratch.width / inkW) * 100, (scratch.height / inkH) * 100);
  ctx.font = `${size}px "Gasoek One"`;
  const k = size / 100;
  ctx.fillText(
    text,
    scratch.width / 2 + ((m.actualBoundingBoxLeft - m.actualBoundingBoxRight) * k) / 2,
    (scratch.height + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) * k) / 2,
  );
  const data = ctx.getImageData(0, 0, scratch.width, scratch.height).data;
  const x0 = Math.round(x) + MARGIN;
  const y0 = Math.round(y) + MARGIN;
  for (let r = 0; r < Math.floor(h); r += 1) {
    if (y0 + r < 0 || y0 + r >= grid.rows) continue;
    for (let c = 0; c < Math.floor(w); c += 1) {
      if (x0 + c < 0 || x0 + c >= grid.cols) continue;
      let sum = 0;
      for (let j = 0; j < S; j += 1) for (let i = 0; i < S; i += 1) sum += data[((r * S + j) * scratch.width + c * S + i) * 4 + 3];
      out[(y0 + r) * grid.cols + x0 + c] = sum / (255 * S * S);
    }
  }
}
