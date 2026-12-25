import type { Card, Scene } from "../card";

const SVG = "http://www.w3.org/2000/svg";
const PAINTS = ["#FF6FB5", "#2D2AE8", "#0B8F5A", "#FF6A3D", "#8A3FFC"];

/** A round of the quiz: guess how many sweets are in the jar, then watch them being counted. */
export function sherl(card: Card): Scene {
  const root = card.el.closest("section") as HTMLElement;
  const jar = card.el.querySelector("#sweets") as SVGElement;
  const tag = card.el.querySelector("#tag") as SVGElement;
  const slider = root.querySelector("input") as HTMLInputElement;
  const guess = root.querySelector("#guess") as HTMLElement;
  const button = root.querySelector("#lock") as HTMLButtonElement;
  const verdict = root.querySelector("#verdict") as HTMLElement;
  let truth = 0;
  let counted = -1;
  let clock = 0;

  const fill = () => {
    truth = 41 + Math.floor(Math.random() * 38);
    counted = -1;
    jar.replaceChildren();
    // Rows of eight and seven, a little untidy, from the bottom up.
    for (let k = 0, row = 0; k < truth; row += 1) {
      const wide = row % 2 ? 8 : 9;
      const left = truth - k;
      for (let c = 0; c < Math.min(wide, left); c += 1, k += 1) {
        const dot = document.createElementNS(SVG, "circle");
        dot.setAttribute("cx", (4.8 + (row % 2) * 2.28 + c * 4.56 + (Math.random() - 0.5) * 0.7).toFixed(2));
        dot.setAttribute("cy", (45 - row * 4.05 + (Math.random() - 0.5) * 0.5).toFixed(2));
        dot.setAttribute("r", "2.3");
        dot.setAttribute("fill", PAINTS[Math.floor(Math.random() * PAINTS.length)]);
        jar.append(dot);
      }
    }
    tag.textContent = "?";
    card.layer("lid").rest.hop = card.layer("lid").rest.lean = 0;
    verdict.textContent = "";
    button.textContent = "Lock it in";
    slider.disabled = false;
    card.wake();
  };
  const show = () => {
    guess.textContent = slider.value;
    card.kick("jar", 0, (Number(slider.value) % 2 ? 1 : -1) * 14);
  };
  slider.addEventListener("input", show);
  button.addEventListener("click", () => {
    if (counted >= truth) return fill();
    if (counted >= 0) return;
    counted = clock = 0;
    slider.disabled = true;
    Object.assign(card.layer("lid").rest, { hop: 7, lean: -24 });
    card.kick("lid", 120, -200);
    card.wake();
  });
  for (const name of ["jar", "lid"]) card.layer(name).el.addEventListener("click", () => {
    card.kick("jar", 40, 90);
    card.kick("lid", 90, -60);
  });
  fill();
  guess.textContent = slider.value;

  return {
    step(dt) {
      if (counted < 0 || counted >= truth) return false;
      clock += dt;
      const now = Math.min(truth, Math.floor((clock / 2.2) ** 1.4 * truth));
      for (; counted < now; counted += 1) (jar.children[counted] as SVGElement).classList.add("counted");
      tag.textContent = String(counted);
      if (counted < truth) return true;
      const off = Math.abs(Number(slider.value) - truth);
      card.kick("tag", 80, off ? 0 : 260);
      verdict.textContent = off === 0 ? `Exactly ${truth}. Did you count them?` : off < 6 ? `${truth} sweets. Only ${off} off, that would win most rounds.` : `${truth} sweets. You were ${off} off.`;
      button.textContent = "New jar";
      return true;
    },
  };
}
