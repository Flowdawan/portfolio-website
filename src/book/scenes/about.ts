import type { Card, Scene } from "../card";

export function about(card: Card): Scene {
  const clock = card.el.querySelector("#clock") as SVGElement;
  const tick = () => (clock.textContent = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
  tick();
  setInterval(tick, 10_000);
  for (const [name, lean] of [["phone", -150], ["web", 90], ["net", 110]] as const) card.layer(name).el.addEventListener("click", () => card.kick(name, 100, lean));
  return {};
}
