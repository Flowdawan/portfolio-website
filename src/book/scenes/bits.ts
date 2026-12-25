import type { Card, Scene } from "../card";

export function bits(card: Card): Scene {
  const root = card.el.closest("section") as HTMLElement;
  const flaps = [...card.el.querySelectorAll<HTMLButtonElement>("[data-bit]")];
  const glyph = card.el.querySelector("#glyph") as SVGElement;
  const sum = root.querySelector("#sum") as HTMLElement;
  const show = () => {
    const byte = flaps.reduce((all, flap) => all | (flap.getAttribute("aria-pressed") === "true" ? 1 << Number(flap.dataset.bit) : 0), 0);
    const letter = (byte > 32 && byte < 127) || byte > 160 ? String.fromCharCode(byte) : "";
    // Numbers without a letter show themselves.
    glyph.textContent = letter || String(byte);
    glyph.setAttribute("font-size", letter ? "54" : "26");
    glyph.setAttribute("y", letter ? "42" : "30");
    const worth = flaps.filter((flap) => flap.getAttribute("aria-pressed") === "true").map((flap) => 1 << Number(flap.dataset.bit));
    sum.textContent = `${worth.join(" + ") || "0"}${worth.length > 1 ? ` = ${byte}` : ""}${letter ? `, and ${byte} is “${letter}”.` : byte === 32 ? ", a space." : ", which has no letter."}`;
  };
  for (const flap of flaps) {
    flap.addEventListener("click", () => {
      flap.setAttribute("aria-pressed", String(flap.getAttribute("aria-pressed") !== "true"));
      show();
      card.kick(flap.dataset.layer as string, 40);
      card.kick("letter", 90, (Number(flap.dataset.bit) - 3.5) * 14);
    });
  }
  card.layer("letter").el.addEventListener("click", () => card.kick("letter", 100, 120));
  show();
  return {};
}
