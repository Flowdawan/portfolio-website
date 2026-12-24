// One colour world per section. The markup turns these into custom properties,
// the scenes paint the cubes with them, so page and wall always agree.

export type Theme = {
  /** The bare wall. */
  base: string;
  /** Cracks between the cubes and everything behind them. */
  back: string;
  /** Raised title slab: face, side and lettering. */
  plate: string;
  plateSide: string;
  plateInk: string;
  /** Sunken slab for copy. */
  well: string;
  wellInk: string;
  /** Main button. */
  key: string;
  keySide: string;
  keyInk: string;
  /** Extra paints for the scene. */
  a: string;
  b: string;
  c: string;
};

const SOOT = "#17111D";
const BONE = "#FFF4E2";

export const themes = {
  hero: {
    base: "#FF4A1C", back: "#6B1406",
    plate: "#FFB3D9", plateSide: "#7A0B2E", plateInk: SOOT,
    well: "#5A0A24", wellInk: "#FFE3F0",
    key: "#FFE14D", keySide: "#8F4A00", keyInk: SOOT,
    a: "#FFB3D9", b: "#7A0B2E", c: "#FFE14D",
  },
  sherl: {
    base: "#0B6B45", back: "#032A1A",
    plate: "#FFCB2E", plateSide: "#8A4B00", plateInk: SOOT,
    well: "#043021", wellInk: BONE,
    key: BONE, keySide: "#8A7A5C", keyInk: SOOT,
    a: "#FFCB2E", b: "#FF4A1C", c: BONE,
  },
  neuron: {
    base: "#2D2AE8", back: "#0B0A4A",
    plate: BONE, plateSide: "#8E86C9", plateInk: "#1A178F",
    well: "#12106B", wellInk: BONE,
    key: "#FFD400", keySide: "#8F6A00", keyInk: SOOT,
    a: "#FF8FC7", b: "#FFD400", c: BONE,
  },
  marble: {
    base: "#8FD3FF", back: "#1C4F86",
    plate: "#FF4A1C", plateSide: "#7A1503", plateInk: SOOT,
    well: "#0E2F63", wellInk: BONE,
    key: "#FFE14D", keySide: "#8F6A00", keyInk: SOOT,
    a: "#FF4A1C", b: "#2D2AE8", c: "#FFE14D",
  },
  ink: {
    base: "#F6EFE3", back: "#A79C88",
    plate: SOOT, plateSide: "#000000", plateInk: BONE,
    well: "#DCD0B8", wellInk: SOOT,
    key: "#2D2AE8", keySide: "#12106B", keyInk: "#FFFFFF",
    a: "#2D2AE8", b: "#FF4A1C", c: "#17111D",
  },
  bits: {
    base: "#241B30", back: "#07040B",
    plate: "#7CF2B8", plateSide: "#157A4C", plateInk: SOOT,
    well: "#0F0A16", wellInk: BONE,
    key: "#FF8FC7", keySide: "#8E1F57", keyInk: SOOT,
    a: "#7CF2B8", b: "#4A3B5E", c: "#FF8FC7",
  },
  tools: {
    base: "#FF9CCB", back: "#8E1F57",
    plate: SOOT, plateSide: "#000000", plateInk: "#FF9CCB",
    well: "#8E1F57", wellInk: "#FFFFFF",
    key: BONE, keySide: "#8E1F57", keyInk: SOOT,
    a: "#FFD400", b: "#2D2AE8", c: "#0B6B45",
  },
  about: {
    base: "#FFC400", back: "#7A4A00",
    plate: "#FF4A1C", plateSide: "#7A1503", plateInk: SOOT,
    well: SOOT, wellInk: BONE,
    key: BONE, keySide: "#7A4A00", keyInk: SOOT,
    a: SOOT, b: "#FF4A1C", c: BONE,
  },
  contact: {
    base: "#5A0A24", back: "#1C020A",
    plate: "#FF4A1C", plateSide: "#7A1503", plateInk: SOOT,
    well: "#3A0415", wellInk: "#FFE3F0",
    key: "#FFB3D9", keySide: "#8E1F57", keyInk: SOOT,
    a: "#FFB3D9", b: "#FF4A1C", c: "#FFE14D",
  },
} satisfies Record<string, Theme>;

export type ThemeName = keyof typeof themes;

export function themeStyle(name: ThemeName) {
  const t = themes[name];
  return [
    `--base:${t.base}`,
    `--plate:${t.plate}`, `--plate-side:${t.plateSide}`, `--plate-ink:${t.plateInk}`,
    `--well:${t.well}`, `--well-ink:${t.wellInk}`,
    `--key:${t.key}`, `--key-side:${t.keySide}`, `--key-ink:${t.keyInk}`,
  ].join(";");
}
