import type { Card, Scene } from "../card";

const PLANE = `<svg viewBox="0 0 60 44" aria-hidden="true"><path fill="#fff" d="M0 20 60 0 26 28z"/><path fill="#D9D4E3" d="M60 0 26 28l-2 16 8-12z"/><path fill="#fff" d="M60 0 32 32l14 8z"/></svg>`;

/** Folds a paper plane and lets it fly off, from the middle of an element. */
export function sendPlane(from: Element) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = from.getBoundingClientRect();
  const plane = document.createElement("div");
  plane.className = "plane";
  plane.innerHTML = PLANE;
  document.body.append(plane);
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  // One wide loop, then away over the upper right corner.
  const frames = Array.from({ length: 41 }, (_, k) => {
    const t = k / 40;
    const loop = Math.max(0, Math.min(1, (t - 0.25) / 0.45)) * Math.PI * 2;
    const r = Math.min(innerWidth, 620) * 0.16;
    return { x: x + (innerWidth * 1.15 - x) * t ** 2.2 + Math.sin(loop) * r, y: y + (-120 - y) * t ** 1.6 - (1 - Math.cos(loop)) * r * 0.8, t };
  });
  const flight = plane.animate(
    frames.map((p, k) => {
      const q = frames[Math.min(40, k + 1)];
      const o = frames[Math.max(0, k - 1)];
      let angle = Math.atan2(q.y - o.y, q.x - o.x) + 0.32;
      if (k > 12 && angle > 0.9) angle -= Math.PI * 2;
      return { transform: `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-50%) rotate(${angle.toFixed(3)}rad) scale(${Math.min(1, 0.2 + p.t * 5).toFixed(2)})` };
    }),
    { duration: 2600, easing: "linear" },
  );
  void flight.finished.finally(() => plane.remove());
}

export function contact(card: Card): Scene {
  const note = card.layer("note");
  for (const name of ["note", "front"]) card.layer(name).el.addEventListener("click", () => {
    card.kick("note", 110, 40);
    sendPlane(note.el);
  });
  return {
    opened() {
      note.rest.hop = 20;
    },
  };
}
