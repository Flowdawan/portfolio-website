import { Card, type Scene } from "../card";

/** Height of the sun over Vienna in degrees, and how far it is on its way from east to west (-1..1). */
export function sunOver(now: Date) {
  const rad = Math.PI / 180;
  const days = now.getTime() / 86_400_000 - 10957.5; // since noon on 1 January 2000
  const mean = (357.528 + 0.9856003 * days) * rad;
  const long = (280.46 + 0.9856474 * days + 1.915 * Math.sin(mean) + 0.02 * Math.sin(2 * mean)) * rad;
  const tilt = 23.439 * rad;
  const decl = Math.asin(Math.sin(tilt) * Math.sin(long));
  const right = Math.atan2(Math.cos(tilt) * Math.sin(long), Math.cos(long));
  const sidereal = (280.4606 + 360.9856474 * days + 16.373) * rad;
  const hour = Math.atan2(Math.sin(sidereal - right), Math.cos(sidereal - right));
  const lat = 48.208 * rad;
  return { height: Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hour)) / rad, way: hour / Math.PI };
}

export function hero(card: Card): Scene {
  const root = card.el.closest("section") as HTMLElement;
  const sun = card.el.querySelector("#sun") as SVGElement;
  const spokes = card.el.querySelector("#spokes") as HTMLElement;
  const cabins = [...card.el.querySelectorAll<HTMLElement>(".cabin")];
  const words = root.querySelector("#sky") as HTMLElement;

  const paintSky = () => {
    const now = new Date();
    const { height, way } = sunOver(now);
    const sky = height > 7 ? "day" : height > -7 ? (way < 0 ? "dawn" : "dusk") : "night";
    root.dataset.sky = sky;
    // The moon is a decoration, only the sun is where it belongs.
    sun.setAttribute("transform", sky === "night" ? "translate(20 15)" : `translate(${(42 + Math.max(-1, Math.min(1, way * 2.4)) * 34).toFixed(1)} ${(30 - Math.max(0, height) * 0.36).toFixed(1)})`);
    const time = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Vienna" });
    words.textContent = `It is ${time} in Vienna. The sky on the card matches.`;
  };
  paintSky();
  setInterval(paintSky, 20_000);

  let angle = 0;
  let speed = 0;
  let scrolled = 0;
  card.layer("wheel").el.addEventListener("click", () => {
    speed += 90;
    card.wake();
  });
  for (let k = 0; k < 7; k += 1) {
    card.layer(`letter${k}`).el.addEventListener("click", () => {
      card.kick(`letter${k}`, 95, k % 2 ? 160 : -160);
      card.kick(`letter${k - 1}`, 30, -70);
      card.kick(`letter${k + 1}`, 30, 70);
    });
  }
  return {
    opened: () => (speed = 90),
    step(dt) {
      // Scrolling turns the wheel, too.
      speed += (Card.scroll - scrolled) * 0.12;
      scrolled = Card.scroll;
      speed *= Math.exp(-dt * 1.2);
      if (Math.abs(speed) < 1.5) speed = 0;
      if (!speed) return false;
      angle += speed * dt;
      spokes.style.transform = `rotate(${angle.toFixed(2)}deg)`;
      for (const cabin of cabins) cabin.style.transform = `rotate(${(-angle).toFixed(2)}deg)`;
      return true;
    },
  };
}
