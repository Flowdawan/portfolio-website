// Buttons and little displays that belong to the page rather than to a scene.

import type { Sound } from "../wall/sound";
import type { Wall } from "../wall/wall";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function setToggle(button: HTMLElement, on: boolean, name: string) {
  button.setAttribute("aria-pressed", String(on));
  (button.querySelector(".bar__label") as HTMLElement).textContent = `${name} ${on ? "on" : "off"}`;
}

export function wireSound(sound: Sound, repaint: () => void) {
  const button = $<HTMLButtonElement>("sound");
  button.addEventListener("click", () => {
    void sound.toggle();
    setToggle(button, sound.enabled, "Sound");
    repaint();
  });
}

export function wireMotion(on: boolean, change: (on: boolean) => Promise<boolean>) {
  const button = $<HTMLButtonElement>("motion");
  let state = on;
  setToggle(button, state, "Motion");
  // Building the wall takes a moment, and a second press must not build a second one.
  let busy = false;
  button.addEventListener("click", () => {
    if (busy) return;
    busy = true;
    void change(!state)
      .then((now) => {
        if (now === state) return;
        state = now;
        setToggle(button, state, "Motion");
        try {
          localStorage.setItem("deflow:still", state ? "0" : "1");
        } catch {
          // Not remembered, then.
        }
      })
      .finally(() => (busy = false));
  });
}

export function wireCopy() {
  const button = $<HTMLButtonElement>("copy");
  const label = button.querySelector("[aria-live]") as HTMLElement;
  const idle = label.textContent;
  let timer = 0;
  button.addEventListener("click", () => {
    const address = button.dataset.copy as string;
    navigator.clipboard.writeText(address).then(
      () => (label.textContent = "Copied"),
      () => (label.textContent = address),
    );
    clearTimeout(timer);
    timer = window.setTimeout(() => (label.textContent = idle), 2400);
  });
}

/** Marks the current section in the navigation and tints the browser's own chrome. */
export function followSections(changed: () => void) {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>("[data-nav]"));
  const chrome = document.querySelector('meta[name="theme-color"]');
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        for (const link of links) {
          if (link.dataset.nav?.split(" ").includes(target.id)) link.setAttribute("aria-current", "true");
          else link.removeAttribute("aria-current");
        }
        chrome?.setAttribute("content", getComputedStyle(target).getPropertyValue("--base").trim());
        changed();
      }
    },
    { rootMargin: "-46% 0px -46% 0px" },
  );
  for (const section of document.querySelectorAll("[data-scene]")) observer.observe(section);
}

/** A visitor counter like in 2001, except that this one counts something true. */
export function showNumbers(wall: () => Wall | null) {
  const counter = $("counter");
  const digits = counter.querySelector(".counter__digits") as HTMLElement;
  const total = counter.querySelector(".sr") as HTMLElement;
  const facts = $("facts");
  const plain = facts.textContent;
  let shown = -1;
  window.setInterval(() => {
    const current = wall();
    counter.hidden = !current;
    if (!current) {
      facts.textContent = plain;
      shown = -1;
      return;
    }
    // The first count is written before anybody gets here, so that nothing moves in front of their eyes.
    const { top } = counter.getBoundingClientRect();
    if (shown >= 0 && (top > innerHeight || current.turned === shown)) return;
    shown = current.turned;
    const text = String(shown).padStart(7, "0");
    if (digits.childElementCount !== text.length) digits.replaceChildren(...Array.from(text, () => document.createElement("b")));
    Array.from(text).forEach((digit, i) => {
      const cell = digits.children[i];
      if (cell.textContent !== digit) cell.textContent = digit;
    });
    total.textContent = String(shown);
    facts.textContent = `${current.count.toLocaleString("en")} cubes. Your device needs ${current.stats.ms.toFixed(1)} ms to move them all. No images, no 3D library.`;
  }, 250);
}
