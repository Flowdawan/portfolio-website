import type { Card, Scene } from "../card";
import { BOARD, RAMPS } from "./marble-track";

const R = 2.7;
const GRAVITY = 85;
const PAINTS = ["#FFE14D", "#FF6FB5", "#fff", "#7CF2B8", "#FF6A3D"];
type Marble = { x: number; y: number; vx: number; vy: number; el: HTMLElement };

export function marble(card: Card): Scene {
  const board = card.layer("board").el;
  const host = board.querySelector("#marbles") as HTMLElement;
  const caught = card.el.querySelector("#caught") as SVGElement;
  let rolling: Marble[] = [];
  let count = 0;
  let paint = 0;

  const drop = (x: number, y: number) => {
    if (rolling.length > 7) return;
    const el = document.createElement("i");
    el.className = "marble";
    el.style.background = PAINTS[paint++ % PAINTS.length];
    host.append(el);
    rolling.push({ x, y, vx: 0, vy: 0, el });
    card.wake();
  };
  board.addEventListener("click", (e) => {
    drop(Math.min(BOARD.w - 4, Math.max(4, e.offsetX / card.unit)), Math.min(BOARD.h - 14, e.offsetY / card.unit));
  });

  const roll = (m: Marble, dt: number) => {
    m.vy += GRAVITY * dt;
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    if (m.x < R || m.x > BOARD.w - R) {
      m.vx *= -0.4;
      m.x = Math.min(BOARD.w - R, Math.max(R, m.x));
    }
    for (const [x0, y0, x1, y1] of RAMPS) {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const t = Math.min(1, Math.max(0, ((m.x - x0) * dx + (m.y - y0) * dy) / (dx * dx + dy * dy)));
      const nx = m.x - (x0 + dx * t);
      const ny = m.y - (y0 + dy * t);
      const d = Math.hypot(nx, ny);
      if (d >= R || d === 0) continue;
      const into = (m.vx * nx + m.vy * ny) / d;
      m.x += (nx / d) * (R - d);
      m.y += (ny / d) * (R - d);
      if (into >= 0) continue;
      const bounce = into < -14 ? 1.32 : 1;
      m.vx -= (nx / d) * into * bounce;
      m.vy -= (ny / d) * into * bounce;
    }
  };
  return {
    opened: () => drop(8, 0),
    step(dt) {
      for (const m of rolling) {
        for (let k = 0; k < 6; k += 1) roll(m, dt / 6);
        m.el.style.transform = `translate3d(${((m.x - R) * card.unit).toFixed(1)}px,${((m.y - R) * card.unit).toFixed(1)}px,${(5 * card.unit).toFixed(1)}px)`;
      }
      rolling = rolling.filter((m) => {
        if (m.y < BOARD.h - R) return true;
        m.el.remove();
        count += 1;
        caught.textContent = String(count);
        card.kick("cup", 45, 60);
        return false;
      });
      return rolling.length > 0;
    },
  };
}
