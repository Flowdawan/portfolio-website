import type { Card, Scene } from "../card";

// Marbled paper, after the maths of Aubrey Jaffer and Blake Jones: a drop pushes everything
// around it outwards, a comb drags everything beside it along. Both only move the outlines.

type Blot = { points: number[][]; paint: string };
const PAINTS = ["#2D2AE8", "#F6EFE3", "#FF4A1C", "#FFCB2E", "#17111D", "#FF8FC7"];
const PAPER = "#F6EFE3";
const MOST = 26;

export function ink(card: Card): Scene {
  const canvas = card.el.querySelector("canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const { width: W, height: H } = canvas;
  const blots: Blot[] = [];
  let paint = 0;
  let stale = true;
  /** A drop that is still growing. */
  let growing: { x: number; y: number; r: number; blot: Blot } | null = null;

  const push = (x: number, y: number, r: number, except?: Blot) => {
    for (const blot of blots) {
      if (blot === except) continue;
      for (const p of blot.points) {
        const dx = p[0] - x;
        const dy = p[1] - y;
        const k = Math.sqrt(1 + (r * r) / Math.max(1, dx * dx + dy * dy));
        p[0] = x + dx * k;
        p[1] = y + dy * k;
      }
    }
  };
  const drop = (x: number, y: number, r: number) => {
    push(x, y, r);
    const n = 90;
    const blot = { paint: PAINTS[paint++ % PAINTS.length], points: Array.from({ length: n }, (_, k) => [x + Math.cos((k / n) * 6.2832) * r, y + Math.sin((k / n) * 6.2832) * r]) };
    blots.push(blot);
    if (blots.length > MOST) blots.shift();
    stale = true;
    return blot;
  };
  /** Drags the ink from one point to the next, less and less with distance. */
  const comb = (x0: number, y0: number, x1: number, y1: number, reach = 62) => {
    const mx = x1 - x0;
    const my = y1 - y0;
    for (const blot of blots) {
      const next: number[][] = [];
      let before = blot.points.at(-1) as number[];
      for (const p of blot.points) {
        // Outlines that get stretched need more points.
        if (blot.points.length < 700 && Math.hypot(p[0] - before[0], p[1] - before[1]) > 14) next.push([(p[0] + before[0]) / 2, (p[1] + before[1]) / 2]);
        next.push([p[0], p[1]]);
        before = p;
      }
      for (const p of next) {
        const dx = p[0] - x0;
        const dy = p[1] - y0;
        const k = Math.exp(-(dx * dx + dy * dy) / (reach * reach));
        p[0] += mx * k;
        p[1] += my * k;
      }
      blot.points = next;
    }
    stale = true;
  };
  const sweep = (x0: number, y0: number, x1: number, y1: number) => {
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 16);
    for (let k = 0; k < steps; k += 1) comb(x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps, x0 + ((x1 - x0) * (k + 1)) / steps, y0 + ((y1 - y0) * (k + 1)) / steps);
  };
  const draw = () => {
    stale = false;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, W, H);
    for (const { points, paint: fill } of blots) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      for (const [x, y] of points) ctx.lineTo(x, y);
      ctx.fill();
    }
  };

  // A pattern to start with, combed in small portions as soon as somebody comes near.
  for (const [x, y] of [[0.3, 0.4], [0.72, 0.6]]) for (let k = 0; k < 8; k += 1) drop(x * W, y * H, 78 - k * 3);
  const strokes = [[0.1, 0.3, 0.9, 0.38], [0.92, 0.68, 0.12, 0.6], [0.5, 0.02, 0.46, 0.95]].flatMap(([x0, y0, x1, y1]) =>
    Array.from({ length: 12 }, (_, k) => [x0 + ((x1 - x0) * k) / 12, y0 + ((y1 - y0) * k) / 12, x0 + ((x1 - x0) * (k + 1)) / 12, y0 + ((y1 - y0) * (k + 1)) / 12]),
  );
  const prepare = () => {
    const stroke = strokes.shift();
    if (!stroke) return card.wake();
    sweep(stroke[0] * W, stroke[1] * H, stroke[2] * W, stroke[3] * H);
    window.setTimeout(prepare, 30);
  };
  const coming = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    coming.disconnect();
    prepare();
  }, { rootMargin: "120% 0px" });
  coming.observe(card.el);

  const at = (e: PointerEvent) => ({ x: (e.offsetX / canvas.clientWidth) * W, y: (e.offsetY / canvas.clientHeight) * H });
  let finger: { x: number; y: number; id: number; moved: number } | null = null;
  canvas.addEventListener("pointerdown", (e) => {
    // Captured, so that offsets keep counting on the sheet.
    canvas.setPointerCapture(e.pointerId);
    finger = { ...at(e), id: e.pointerId, moved: 0 };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (finger?.id !== e.pointerId) return;
    const { x, y } = at(e);
    finger.moved += Math.hypot(x - finger.x, y - finger.y);
    if (finger.moved > 18) sweep(finger.x, finger.y, x, y);
    Object.assign(finger, { x, y });
    card.wake();
  });
  canvas.addEventListener("pointercancel", () => (finger = null));
  canvas.addEventListener("pointerup", (e) => {
    if (finger?.id !== e.pointerId) return;
    if (finger.moved <= 18) {
      growing = { x: finger.x, y: finger.y, r: 6, blot: drop(finger.x, finger.y, 6) };
      card.kick("bottle", 60, -60);
    }
    finger = null;
    card.wake();
  });
  return {
    step(dt) {
      if (growing) {
        // Area grows evenly, so the ring slows down like real ink does.
        const { x, y, r, blot } = growing;
        const next = Math.sqrt(r * r + 42_000 * dt * (1 - r / 128));
        push(x, y, Math.sqrt(next * next - r * r), blot);
        for (const p of blot.points) {
          p[0] = x + ((p[0] - x) * next) / r;
          p[1] = y + ((p[1] - y) * next) / r;
        }
        growing.r = next;
        if (next > 104) growing = null;
        stale = true;
      }
      if (stale) draw();
      return growing !== null;
    },
  };
}
