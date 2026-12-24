import type { Packed } from "./color";
import { MARGIN, type Grid } from "./grid";
import type { Balls, Pose } from "./renderer";
import type { Sound } from "./sound";

/** Screen rectangle in CSS px. */
export type Rect = { x: number; y: number; w: number; h: number };

export type Pointer = {
  /** Smoothed position in CSS px and velocity in px/s. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 0..1, fades when the pointer leaves the window or has been still. */
  presence: number;
  down: boolean;
  /** Is the pointer over a link, button or text panel instead of the bare wall? */
  busy: boolean;
};

/** What a scene paints: one value per cube. */
export type Layers = {
  color: Uint32Array;
  /** Paint on the sides of the cubes; visible on raised cubes and during turns. */
  edge: Uint32Array;
  /** Height in px towards the viewer. */
  height: Float32Array;
  tiltX: Float32Array;
  tiltY: Float32Array;
  glow: Float32Array;
};

export type Frame = {
  grid: Grid;
  layers: Layers;
  width: number;
  height: number;
  time: number;
  dt: number;
  /** 0..1 while the section is pinned. */
  progress: number;
  /** Share of the screen that currently belongs to this scene, 0..1. */
  presence: number;
  /** The section's `[data-area]`, the part of the wall kept free for the scene. */
  area: Rect;
  pointer: Pointer;
  balls: Balls;
  sound: Sound;
  /** Cubes on screen, and how many turns they have made since the visit began. */
  count: number;
  turned: number;
  /** Typed letters or the time are standing on the wall; other lettering makes way. */
  speaking: boolean;
  /** The section element, for scenes with their own controls. */
  root: HTMLElement;
  shock(x: number, y: number, power?: number): void;
};

export interface Scene {
  /** Colour behind the cubes. */
  back: Packed;
  /** Resting camera while this scene fills the screen. */
  pose?(frame: Frame): Partial<Pose>;
  /** Called whenever the wall or the free area changed size. */
  build?(frame: Frame): void;
  /** Called every frame while the scene is on screen. Must write every cube's layers. */
  frame(frame: Frame): void;
  /** A click or tap on the bare wall. */
  tap?(frame: Frame, x: number, y: number): void;
  /** Wire up the section's own controls once. */
  wire?(root: HTMLElement): void;
}

/** The free area in grid cells: first column and row (margin included) and its size. */
export function areaCells({ grid, area }: Frame) {
  return {
    col: Math.round(area.x / grid.cell) + MARGIN,
    row: Math.round(area.y / grid.cell) + MARGIN,
    cols: Math.max(1, Math.round(area.w / grid.cell)),
    rows: Math.max(1, Math.round(area.h / grid.cell)),
  };
}
