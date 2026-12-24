import { isUnfit } from "./gl";
import type { OldPage } from "./old-page";
import { Renderer } from "./renderer";
import type { Scene } from "./scene";
import type { Sound } from "./sound";
import { Wall } from "./wall";

/** The section in the middle of the screen. The flat page is shorter, so a switch has to return to it. */
export const sectionInView = () => document.elementsFromPoint(innerWidth / 2, innerHeight / 2).find((el) => el.matches("[data-scene]"));

/**
 * Builds the wall on #wall, or resolves to null where the page should stay flat.
 * `gone` is called should the graphics card drop out later.
 */
export async function mountWall(page: OldPage, scenes: Record<string, Scene>, sound: Sound, gone?: () => void) {
  const canvas = document.getElementById("wall") as HTMLCanvasElement;
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
  if (!gl || (isUnfit(gl) && !new URLSearchParams(location.search).has("force"))) return null;
  const [renderer] = await Promise.all([
    Renderer.create(canvas, gl),
    // Letters on the wall are rasterised from this font, or from any other if it does not arrive.
    Promise.race([document.fonts.load('80px "Gasoek One"').catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 1500))]),
  ]);
  const { classList } = document.documentElement;
  classList.add("wall");
  const wall = new Wall(renderer, page, scenes, sound);
  canvas.addEventListener("webglcontextlost", () => {
    const here = sectionInView();
    wall.stop();
    classList.remove("wall", "intro");
    gone?.();
    here?.scrollIntoView({ behavior: "instant" });
  });
  return wall;
}
