import { Card, type Scene } from "./book/card";
import { about } from "./book/scenes/about";
import { bits } from "./book/scenes/bits";
import { contact, sendPlane } from "./book/scenes/contact";
import { hero } from "./book/scenes/hero";
import { ink } from "./book/scenes/ink";
import { marble } from "./book/scenes/marble";
import { neuron } from "./book/scenes/neuron";
import { sherl } from "./book/scenes/sherl";
import { introWanted, play2001 } from "./intro/intro";

const scenes: Record<string, (card: Card) => Scene> = { hero, sherl, neuron, marble, ink, bits, about, contact };

/** The book stays shut while 2001 is on, and opens as soon as that flies to pieces. */
async function visit2001(again = false) {
  Card.allowed = false;
  for (const card of Card.all) card.wake();
  await play2001(() => {
    Card.allowed = true;
    for (const card of Card.all) card.wake();
  }, again);
}

function wireCopy() {
  const button = document.getElementById("copy") as HTMLButtonElement;
  const label = button.querySelector("[aria-live]") as HTMLElement;
  const idle = label.textContent;
  let timer = 0;
  button.addEventListener("click", () => {
    const address = button.dataset.copy as string;
    navigator.clipboard.writeText(address).then(
      () => (label.textContent = "Copied"),
      () => (label.textContent = address),
    );
    sendPlane(button);
    clearTimeout(timer);
    timer = window.setTimeout(() => (label.textContent = idle), 2400);
  });
}

/** Panels of the tools page fold down when they come into view. */
function wireFolds() {
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) if (isIntersecting) target.classList.add("unfolded");
  }, { rootMargin: "0px 0px -12% 0px" });
  for (const fold of document.querySelectorAll(".fold")) seen.observe(fold);
}

/** Typing 2001 or pressing the last button brings it back. */
function wire2001() {
  let busy = false;
  const back = async () => {
    if (busy || introWanted()) return;
    busy = true;
    scrollTo({ top: 0, behavior: "instant" });
    await visit2001(true);
    busy = false;
  };
  document.getElementById("rebuild")?.addEventListener("click", () => void back());
  let typed = "";
  addEventListener("keydown", (e) => {
    typed = (typed + e.key).slice(-4);
    if (typed === "2001") void back();
  });
}

/** The first card at once, the others one by one, so that the page answers in between. */
async function openBook() {
  for (const el of document.querySelectorAll<HTMLElement>("[data-card]")) {
    const card = new Card(el);
    card.scene = scenes[el.dataset.card as string]?.(card) ?? {};
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
void openBook();
window.__book = { open: true };
if (document.documentElement.dataset.page === "home") {
  wireCopy();
  wireFolds();
  wire2001();
  if (introWanted()) void visit2001();
}
