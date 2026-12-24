import { followSections, showNumbers, wireCopy, wireMotion, wireSound } from "./ui/controls";
import { introWanted, playFlat, playOnWall, Waiting, type Hit } from "./ui/intro";
import { greetDevelopers, missVisitors, typeOnWall } from "./ui/surprises";
import { rgb, toHex } from "./wall/color";
import { mountWall } from "./wall/mount";
import { OldPage } from "./wall/old-page";
import type { Scene } from "./wall/scene";
import { About } from "./wall/scenes/about";
import { Bits } from "./wall/scenes/bits";
import { Contact } from "./wall/scenes/contact";
import { Hero, lookFor } from "./wall/scenes/hero";
import { Ink } from "./wall/scenes/ink";
import { Lost } from "./wall/scenes/lost";
import { Marble } from "./wall/scenes/marble";
import { Neuron } from "./wall/scenes/neuron";
import { Sherl } from "./wall/scenes/sherl";
import { Tools } from "./wall/scenes/tools";
import { Sound } from "./wall/sound";
import type { Wall } from "./wall/wall";

const html = document.documentElement;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const sound = new Sound();
const hero = new Hero();
const scenes: Record<string, Scene> = {
  hero,
  sherl: new Sherl(),
  neuron: new Neuron(),
  marble: new Marble(),
  ink: new Ink(),
  bits: new Bits(),
  tools: new Tools(),
  about: new About(),
  contact: new Contact(),
  lost: new Lost(),
};

let wall: Wall | null = null;
let page: OldPage | null = null;

/** The wall, or null where the page should stay flat. */
const build = (oldPage: OldPage) =>
  mountWall(oldPage, scenes, sound, () => {
    $("motion")?.setAttribute("hidden", "");
    wall = null;
    window.__wall = "flat";
    goFlat();
  });

/** The colour of the pixel that was clicked decides what the wall turns into. */
function paintHero({ byHand, pixel }: Hit) {
  const clicked = rgb(...pixel);
  if (!byHand) return [clicked, ...hero.paints];
  const look = lookFor(clicked);
  hero.use(look);
  const { style } = $("home");
  style.setProperty("--base", look.base);
  style.setProperty("--well", look.well);
  style.setProperty("--well-ink", look.wellInk);
  style.setProperty("--key", look.key);
  style.setProperty("--key-side", look.keySide);
  const note = $("pixel");
  note.style.setProperty("--pixel", toHex(clicked));
  (note.lastElementChild as HTMLElement).textContent = `You clicked a ${toHex(clicked)} pixel, so the wall came out ${look.name}.`;
  note.hidden = false;
  wall?.readColors();
  return [clicked, clicked, ...hero.paints];
}

async function bring2001Back(x = innerWidth / 2, y = innerHeight / 2) {
  if (html.classList.contains("calm") || introWanted()) return;
  html.classList.add("intro");
  if (wall && page) {
    await wall.restore(x, y);
    scrollTo({ top: 0, behavior: "instant" });
    return playOnWall(wall, page, paintHero);
  }
  scrollTo({ top: 0, behavior: "instant" });
  const waiting = new Waiting();
  await playFlat(waiting.page, null);
  waiting.end();
}

async function setMotion(on: boolean) {
  // The flat page is much shorter, so stay in the section somebody is looking at.
  const here = document.elementsFromPoint(innerWidth / 2, innerHeight / 2).find((el) => el.matches("[data-scene]"));
  if (on && !wall) {
    page ??= new OldPage();
    wall = await build(page).catch(() => null);
    if (!wall) {
      $("motion").hidden = true;
      return false;
    }
  }
  html.classList.toggle("wall", on);
  html.classList.toggle("calm", !on);
  window.__wall = on && wall ? wall : "flat";
  if (on) {
    wall?.start();
    wall?.rise();
  } else {
    wall?.stop();
    goFlat();
  }
  here?.scrollIntoView({ behavior: "instant" });
  return on;
}

/** Without the wall the size of the cells follows the window again. */
function goFlat() {
  html.classList.remove("wait");
  html.style.removeProperty("--cell");
}

/** A link to a section still points there, even if the layout has moved a little since. */
function land() {
  const target = document.getElementById(location.hash.slice(1));
  if (target && Math.abs(target.getBoundingClientRect().top) < innerHeight / 2) target.scrollIntoView({ behavior: "instant" });
}

const running = () => (html.classList.contains("wall") ? wall : null);

async function boot() {
  const calm = html.classList.contains("calm");
  const waiting = introWanted() ? new Waiting() : null;
  page = waiting?.page ?? new OldPage();
  if (!calm) {
    wall = await build(page).catch((error: unknown) => {
      console.warn("The wall could not be built, showing the flat page instead.", error);
      html.classList.remove("wall");
      return null;
    });
    $("motion").hidden = !wall;
  }
  window.__wall = wall ?? "flat";

  const repaint = () => wall?.readColors();
  followSections(repaint);
  wireSound(sound, repaint);
  wireMotion(!!wall, setMotion);
  wireCopy();
  showNumbers(running);
  typeOnWall(running, () => void bring2001Back());
  missVisitors();
  $("rebuild").addEventListener("click", (e) => void bring2001Back(e.clientX || undefined, e.clientY || undefined));

  if (wall) {
    greetDevelopers(wall);
    if (waiting) {
      wall.showOld();
      wall.draw();
      waiting.end();
    }
    wall.start();
    html.classList.remove("wait");
    if (waiting) return playOnWall(wall, page, paintHero, waiting.early);
    land();
    wall.rise();
    return;
  }
  goFlat();
  if (waiting) {
    await playFlat(page, waiting.early);
    waiting.end();
  }
}

/** The 404 page is the same wall with a hole in it, and nothing else. */
async function bootLost() {
  if (html.classList.contains("calm")) return;
  wall = await build(new OldPage()).catch(() => null);
  window.__wall = wall ?? "flat";
  if (wall) {
    wall.start();
    wall.rise();
    html.classList.remove("wait");
  } else {
    html.classList.remove("wall");
    goFlat();
  }
}

void (html.dataset.page === "home" ? boot() : bootLost());
