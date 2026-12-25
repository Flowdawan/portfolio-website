import type { Card, Scene } from "../card";

const W = 72;
const H = 52;
type Dot = { x: number; y: number; kind: 1 | -1; el: HTMLElement };

/** One neuron, two inputs. It learns until the line parts the points as well as it can. */
export function neuron(card: Card): Scene {
  const board = card.layer("board").el;
  const line = board.querySelector("#line") as HTMLElement;
  const host = board.querySelector("#points") as HTMLElement;
  const dots: Dot[] = [];
  /** Weights and bias, for x and y in -1..1. */
  let w = [-0.9, 1.6, 0.1];
  let shown = { angle: 0, x: W / 2, y: H / 2 };
  let first = true;

  const value = (x: number, y: number) => w[0] * x + w[1] * y + w[2];
  const add = (x: number, y: number, kind: 1 | -1) => {
    const el = document.createElement("i");
    el.className = kind > 0 ? "dot dot--plus" : "dot";
    el.style.left = `${(((x + 1) / 2) * 100).toFixed(2)}%`;
    el.style.top = `${(((y + 1) / 2) * 100).toFixed(2)}%`;
    host.append(el);
    dots.push({ x, y, kind, el });
    if (dots.length > 14) dots.shift()?.el.remove();
  };
  for (const [x, y, kind] of [[-0.7, -0.55, -1], [-0.15, -0.7, -1], [0.45, -0.62, -1], [-0.6, 0.5, 1], [0.1, 0.55, 1], [0.7, 0.3, 1]] as const) add(x, y, kind);

  board.addEventListener("click", (e) => {
    // Offsets count in the plane of the board, however the card is turned.
    const x = (e.offsetX / board.clientWidth) * 2 - 1;
    const y = (e.offsetY / board.clientHeight) * 2 - 1;
    // It always gets the kind of point it does not expect there.
    add(x, y, value(x, y) > 0 ? -1 : 1);
    card.kick("board", 0, x * 26);
    card.wake();
  });

  const learn = (dt: number) => {
    let moved = 0;
    for (let k = 0; k < 6; k += 1) {
      const g = [0, 0, 0];
      for (const { x, y, kind } of dots) {
        const miss = kind / (1 + Math.exp(kind * value(x, y) * 2.4));
        g[0] += miss * x;
        g[1] += miss * y;
        g[2] += miss;
      }
      const next = w.map((v, i) => v + (g[i] * 0.9 - v * 0.05) * dt);
      moved += Math.abs(next[0] - w[0]) + Math.abs(next[1] - w[1]) + Math.abs(next[2] - w[2]);
      w = next;
    }
    return moved > dt * 0.02;
  };
  const place = () => {
    // The line in units: the point closest to the middle, and its direction.
    const a = w[0] / (W / 2);
    const b = w[1] / (H / 2);
    const n = a * a + b * b || 1e-6;
    let angle = (Math.atan2(-a, b) * 180) / Math.PI;
    while (angle - shown.angle > 90) angle -= 180;
    while (angle - shown.angle < -90) angle += 180;
    shown = { angle, x: W / 2 - (a * w[2]) / n, y: H / 2 - (b * w[2]) / n };
    line.style.transform = `translate(${(shown.x * card.unit).toFixed(1)}px,${(shown.y * card.unit).toFixed(1)}px) rotate(${angle.toFixed(2)}deg)`;
  };
  return {
    resize: place,
    step(dt) {
      if (first) {
        first = false;
        for (let k = 0; k < 400; k += 1) learn(0.03);
      }
      const busy = learn(dt);
      place();
      return busy;
    },
  };
}
