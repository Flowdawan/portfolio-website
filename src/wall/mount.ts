import { isUnfit } from "./gl";
import type { OldPage } from "./old-page";
import { Renderer } from "./renderer";
import type { Scene } from "./scene";
import type { Sound } from "./sound";
import { Wall } from "./wall";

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
    // Letters on the wall are rasterised from this font.
    Promise.race([document.fonts.load('80px "Gasoek One"'), new Promise((resolve) => setTimeout(resolve, 1500))]),
  ]);
  const { classList } = document.documentElement;
  classList.add("wall");
  const wall = new Wall(renderer, page, scenes, sound);
  canvas.addEventListener("webglcontextlost", () => {
    wall.stop();
    classList.remove("wall", "intro");
    gone?.();
  });
  return wall;
}
