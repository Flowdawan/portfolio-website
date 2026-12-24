// Colours travel through the wall as packed RGBA8 integers, so a whole frame
// can be uploaded as one typed array. Alpha is not transparency: 255 means a
// flat colour, small values select a poster texture (see LAYER_*).

export type Packed = number;

/** Alpha codes that make a cube show its part of a poster instead of a flat colour. */
export const LAYER_OLD = 1;
export const LAYER_POSTER = 2;

export function rgb(r: number, g: number, b: number, alpha = 255): Packed {
  return ((alpha << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

export function hex(value: string): Packed {
  const v = parseInt(value.slice(1), 16);
  return rgb(v >> 16, (v >> 8) & 255, v & 255);
}

export function toHex(color: Packed) {
  const part = (shift: number) => ((color >>> shift) & 255).toString(16).padStart(2, "0");
  return `#${part(0)}${part(8)}${part(16)}`.toUpperCase();
}

export function layer(id: number): Packed {
  return (id << 24) >>> 0;
}

export function mix(a: Packed, b: Packed, t: number): Packed {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const r = (a & 255) + ((b & 255) - (a & 255)) * t;
  const g = ((a >>> 8) & 255) + (((b >>> 8) & 255) - ((a >>> 8) & 255)) * t;
  const c = ((a >>> 16) & 255) + (((b >>> 16) & 255) - ((a >>> 16) & 255)) * t;
  return rgb(r | 0, g | 0, c | 0);
}

/** Hue in degrees, saturation and lightness in 0..1. */
export function toHsl(color: Packed): [number, number, number] {
  const r = (color & 255) / 255;
  const g = ((color >>> 8) & 255) / 255;
  const b = ((color >>> 16) & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
  return [h, s, l];
}

/** Perceived brightness, 0..1 (Rec. 709 weights on the raw channels). */
export function luminance(color: Packed) {
  return ((color & 255) * 0.2126 + ((color >>> 8) & 255) * 0.7152 + ((color >>> 16) & 255) * 0.0722) / 255;
}
