// Things nobody asked for.

import type { Wall } from "../wall/wall";

const ANSWERS: Record<string, string> = { HI: "HELLO", HELLO: "HI!", HALLO: "SERVUS", SERVUS: "GRUSS DICH", "2001": "" };

/** Whatever you type anywhere on the page rises out of the wall in huge letters. */
export function typeOnWall(wall: () => Wall | null, bring2001Back: () => void) {
  let typed = "";
  let last = 0;
  let answer = 0;
  addEventListener("keydown", (e) => {
    const target = wall();
    if (!target || target.old || e.ctrlKey || e.metaKey || e.altKey || !/^[a-z0-9!?]$/i.test(e.key)) return;
    if (e.target instanceof HTMLElement && e.target.matches("input, textarea, select, [contenteditable]")) return;
    const now = performance.now();
    typed = (now - last < 1500 ? typed : "").slice(-9) + e.key.toUpperCase();
    last = now;
    clearTimeout(answer);
    target.say(typed, 2.4);
    target.sound.note(e.key.charCodeAt(0) % 12, 0.22);
    if (!(typed in ANSWERS)) return;
    const reply = ANSWERS[typed];
    answer = window.setTimeout(() => {
      typed = "";
      if (reply) target.say(reply, 2.2);
      else bring2001Back();
    }, 1000);
  });
}

/** The tab misses you. */
export function missVisitors() {
  const { title } = document;
  document.addEventListener("visibilitychange", () => {
    document.title = document.hidden ? "~*~ under construction ~*~" : title;
  });
}

export function greetDevelopers(wall: Wall) {
  Object.assign(window, { say: (text: string) => wall.say(String(text).toUpperCase().slice(0, 12), 4) });
  console.log(
    "%cHi. No framework in here, just cubes.%c\nTry say(\"your name\"), or type anything while the page has focus.",
    "font: 900 22px sans-serif; color: #FF4A1C",
    "font: 14px sans-serif",
  );
}
