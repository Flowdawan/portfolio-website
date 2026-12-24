import { followSections, showNumbers, wireCopy, wireMotion, wireSound } from "./ui/controls";
import { introWanted, playFlat, playOnWall, Waiting, type Hit } from "./ui/intro";
import { greetDevelopers, missVisitors, typeOnWall } from "./ui/surprises";
import { rgb, toHex } from "./wall/color";
import { isUnfit } from "./wall/gl";
import { OldPage } from "./wall/old-page";
import { Renderer } from "./wall/renderer";
import type { Scene } from "./wall/scene";
import { About } from "./wall/scenes/about";
import { Bits } from "./wall/scenes/bits";
import { Contact } from "./wall/scenes/contact";
import { Hero, lookFor } from "./wall/scenes/hero";
import { Ink } from "./wall/scenes/ink";
import { Marble } from "./wall/scenes/marble";
import { Neuron } from "./wall/scenes/neuron";
import { Sherl } from "./wall/scenes/sherl";
import { Tools } from "./wall/scenes/tools";
import { Sound } from "./wall/sound";
import { Wall } from "./wall/wall";

declare global {
  interface Window {
    /** The running wall, or "flat" while the page does without it. */
    __wall?: Wall | "flat";
  }
}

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
};

let wall: Wall | null = null;
let page: OldPage | null = null;

/** Builds the wall, or resolves to null where the page should stay flat. */
async function build(oldPage: OldPage) {
  const canvas = $<HTMLCanvasElement>("wall");
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
  if (!gl || (isUnfit(gl) && !new URLSearchParams(location.search).has("force"))) return null;
  const [renderer] = await Promise.all([
    Renderer.create(canvas, gl),
    // Letters on the wall are rasterised from this font.
    Promise.race([document.fonts.load('80px "Gasoek One"'), new Promise((resolve) => setTimeout(resolve, 1500))]),
  ]);
  html.classList.add("wall");
  const built = new Wall(renderer, oldPage, scenes, sound);
  canvas.addEventListener("webglcontextlost", () => {
    built.stop();
    html.classList.remove("wall", "intro");
    $("motion").hidden = true;
    wall = null;
    window.__wall = "flat";
  });
  return built;
}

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
  wall?.blocks.readColors();
  return [clicked, clicked, ...hero.paints];
}

async function bring2001Back(x = innerWidth / 2, y = innerHeight / 2) {
  if (!wall || !page || wall.old) return;
  html.classList.add("intro");
  await wall.restore(x, y);
  scrollTo({ top: 0, behavior: "instant" });
  await playOnWall(wall, page, paintHero);
}

async function setMotion(on: boolean) {
  if (on && !wall) {
    page ??= new OldPage();
    wall = await build(page).catch(() => null);
    if (!wall) {
      $("motion").hidden = true;
      return false;
    }
  }
  html.classList.toggle("wall", on);
  window.__wall = on && wall ? wall : "flat";
  if (on) wall?.start();
  else wall?.stop();
  return on;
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

  const repaint = () => wall?.blocks.readColors();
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
    if (waiting) await playOnWall(wall, page, paintHero, waiting.early);
  } else if (waiting) {
    await playFlat(page, waiting.early);
    waiting.end();
  }
}

void boot();
