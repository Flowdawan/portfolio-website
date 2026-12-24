import { Blocks } from "./blocks";
import { Camera } from "./camera";
import { cellFor } from "./cell";
import { hex, layer, LAYER_OLD, luminance, type Packed } from "./color";
import { Grid, MARGIN } from "./grid";
import { proportion, rasterise, roomFor } from "./lettering";
import { clamp, hash, smooth } from "./math";
import type { OldPage } from "./old-page";
import { PointerTracker } from "./pointer";
import { Governor } from "./quality";
import { MAX_BALLS, type Balls, type Renderer } from "./renderer";
import type { Frame, Layers, Scene } from "./scene";
import type { Sound } from "./sound";

type Section = {
  el: HTMLElement;
  stage: HTMLElement;
  areaEl: HTMLElement | null;
  scene: Scene;
  frame: Frame;
  top: number;
  bottom: number;
  built: string;
  /** Paint of the bare wall in this section. */
  base: Packed;
};

type Wave = {
  kind: "release" | "restore" | "shock";
  x: number;
  y: number;
  radius: number;
  speed: number;
  power: number;
  /** Paints on the sides of the cubes while they fly. */
  sparks: Packed[];
  done?: () => void;
};

const OLD_SIDE = hex("#000033");
const SOOT = hex("#17111D");
const BONE = hex("#FFF4E2");
/** Seconds for which a fast cube leaves its trail behind. */
const TRAIL = 0.09;
/** Distance between two lines of big letters, relative to their height. */
const LEADING = 1.12;
/** Paint of a cube that comes loose from the 2001 page: a first glimpse of what is underneath. */
const LEAKS = ["#FF4A1C", "#FFB3D9", "#FFE14D"].map(hex);

/**
 * The page's stage: composes scenes, page blocks, pointer and effects into the
 * grid's targets, moves everything one step and draws it. Once per frame.
 */
export class Wall {
  grid!: Grid;
  readonly blocks = new Blocks();
  readonly pointer = new PointerTracker();
  readonly camera = new Camera();
  /** Is the 2001 page showing? */
  old = false;
  /** Cubes turned since the page was opened. */
  turned = 0;
  /** Running averages, measured: milliseconds of simulation per frame and frames per second. */
  readonly stats = { ms: 0, fps: 0 };
  /** Called every frame with the seconds the wall has been running on screen. */
  onTick: (seconds: number) => void = () => undefined;

  private readonly governor: Governor;
  private readonly sections: Section[] = [];
  private readonly visible = new Set<HTMLElement>();
  private readonly balls: Balls = { count: 0, data: new Float32Array(MAX_BALLS * 4), color: new Float32Array(MAX_BALLS * 3) };
  private readonly back: [number, number, number] = [0, 0, 0.2];
  private main: Section | null = null;

  /** 0 = this cube still shows 2001. */
  private released = new Uint8Array(0);
  /** Which section a cube belonged to in the last frame. */
  private owner = new Uint8Array(0);
  /** The dent the pointer leaves behind, slowly closing. */
  private wake = new Float32Array(0);
  private waves: Wave[] = [];

  /** Letters somebody typed or the wall says by itself, and the cells cleared for them. */
  private overlay = new Float32Array(0);
  private overlayColor: Packed = BONE;
  private overlayUntil = 0;
  private cleared = { c0: 0, c1: 0, r0: 0, r1: 0 };
  private clockMinute = "";

  /** Motion blur, 0 to 1, and the share of the last frame it keeps in this one. */
  private rush = 0;
  private trail = 0;

  private hold = 0;
  private charge = 0;
  private readonly chargeAt = { x: 0, y: 0 };

  private time = 0;
  private last = 0;
  private raf = 0;
  private ratio = devicePixelRatio;
  private oldTick = 0;
  private scrollY = scrollY;
  private scrollSpeed = 0;

  constructor(
    readonly renderer: Renderer,
    private readonly page: OldPage,
    scenes: Record<string, Scene>,
    readonly sound: Sound,
  ) {
    this.governor = new Governor(renderer);
    for (const el of document.querySelectorAll<HTMLElement>("[data-scene]")) {
      const scene = scenes[el.dataset.scene as string];
      if (!scene) continue;
      scene.wire?.(el);
      this.sections.push({
        el,
        stage: el.querySelector<HTMLElement>("[data-stage]") ?? el,
        areaEl: el.querySelector<HTMLElement>("[data-area]"),
        scene,
        frame: null as unknown as Frame,
        top: 0,
        bottom: 0,
        built: "",
        base: 0,
      });
    }
    this.readColors();
    this.resize();
    let pending = 0;
    addEventListener("resize", () => {
      clearTimeout(pending);
      pending = window.setTimeout(() => this.resize(), 120);
    });
    this.listen();
    // Widths of labels are only final once the web font is there.
    void document.fonts.ready.then(() => this.blocks.fit(this.grid.cell));
  }

  /** Call after classes or custom properties changed. */
  readColors() {
    this.blocks.readColors();
    for (const section of this.sections) {
      section.base = hex(getComputedStyle(section.el).getPropertyValue("--base").trim() || "#17111D");
    }
  }

  /** Cubes that are on screen. */
  get count() {
    return this.grid.viewCols * this.grid.viewRows;
  }

  // --- running -------------------------------------------------------------------

  start() {
    this.stop();
    this.resize();
    document.documentElement.style.setProperty("--cell", `${this.grid.cell}px`);
    this.blocks.fit(this.grid.cell);
    this.last = 0;
    let even = false;
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      // Frame timestamps can lie before the moment start() was called.
      const elapsed = this.last ? Math.max(0, (now - this.last) / 1000) : 0;
      if (!elapsed || document.hidden) {
        this.last = now;
        return;
      }
      // Nobody has moved anything for a while: half the frames will do.
      even = !even;
      const resting = !this.old && now - this.pointer.lastInput > 9000;
      if (resting && even && elapsed < 0.02) return;
      this.last = now;
      if (!resting) this.governor.watch(elapsed);
      // The window has moved to a screen with finer or coarser pixels. There is no event for that.
      if (devicePixelRatio !== this.ratio) {
        this.ratio = devicePixelRatio;
        this.renderer.resize(this.renderer.width, this.renderer.height);
      }
      const before = performance.now();
      this.advance(Math.min(elapsed, 0.05));
      this.stats.ms += (performance.now() - before - this.stats.ms) * 0.05;
      this.stats.fps += (1 / elapsed - this.stats.fps) * 0.05;
      this.draw();
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  /** One step of simulated time. Public so tests can run without waiting. */
  advance(dt: number) {
    const { grid, pointer, camera, renderer } = this;
    this.time += dt;
    this.onTick(this.time);
    pointer.step(dt);
    const speed = (scrollY - this.scrollY) / Math.max(dt, 0.001);
    this.scrollY = scrollY;
    this.scrollSpeed += (speed - this.scrollSpeed) * (1 - Math.exp(-dt * 16));
    if (this.old) this.playOld(dt);
    this.tellTime();
    this.compose(dt);
    this.runWaves(dt);
    grid.step(dt);
    this.turned += grid.flips;
    this.sound.clack(grid.flips);
    grid.flips = 0;
    this.smear(dt);

    const calm = this.old ? 0 : pointer.presence;
    const wanted = (!this.old && this.main?.scene.pose?.(this.main.frame)) || {};
    camera.step(
      dt,
      wanted,
      { x: ((pointer.x / renderer.width) * 2 - 1) * calm, y: ((pointer.y / renderer.height) * 2 - 1) * calm },
      this.old ? 0 : this.scrollSpeed,
    );
  }

  /**
   * Many cubes flying or turning at once leave trails. It looks fast, and above all it takes the
   * flicker out of them, which could hurt people with photosensitive epilepsy (WCAG 2.3.1).
   */
  private smear(dt: number) {
    // Not while scrolling: the slabs would lag behind their text.
    const goal = smooth(30, 200, this.grid.restless) * clamp(1.5 - Math.abs(this.scrollSpeed) / 400, 0, 1);
    this.rush += (goal - this.rush) * (1 - Math.exp(-dt * (goal > this.rush ? 25 : 6)));
    this.trail = this.rush < 0.03 ? 0 : Math.exp(-dt / (TRAIL * this.rush));
  }

  draw() {
    this.renderer.draw(this.camera.pose, this.back, this.balls, this.trail);
    this.blocks.ride(this.grid, this.renderer, this.visible, this.camera.steady, Math.abs(this.scrollSpeed) > 40);
  }

  // --- setup ---------------------------------------------------------------------

  private resize() {
    const { canvas } = this.renderer;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    if (this.grid && width === this.renderer.width && Math.abs(height - this.renderer.height) < 2) return;
    this.renderer.resize(width, height);
    const cell = cellFor(width, height);
    const grid = (this.grid = new Grid(Math.round(width / cell), Math.ceil(height / cell), cell));
    this.renderer.setGrid(grid);
    document.documentElement.style.setProperty("--cell", `${cell}px`);
    this.blocks.fit(cell);
    this.released = new Uint8Array(grid.n).fill(this.old ? 0 : 1);
    this.owner = new Uint8Array(grid.n).fill(255);
    this.wake = new Float32Array(grid.n);
    this.overlay = new Float32Array(grid.n);
    this.overlayUntil = 0;
    for (const wave of this.waves) wave.done?.();
    this.waves = [];
    for (const section of this.sections) {
      section.built = "";
      const layers: Layers = {
        color: new Uint32Array(grid.n),
        edge: new Uint32Array(grid.n),
        height: new Float32Array(grid.n),
        tiltX: new Float32Array(grid.n),
        tiltY: new Float32Array(grid.n),
        glow: new Float32Array(grid.n),
      };
      section.frame = {
        grid,
        layers,
        width,
        height,
        time: 0,
        dt: 0,
        progress: 0,
        presence: 0,
        area: { x: 0, y: 0, w: width, h: height },
        pointer: this.pointer,
        balls: this.balls,
        sound: this.sound,
        count: grid.viewCols * grid.viewRows,
        turned: 0,
        speaking: false,
        root: section.el,
        shock: (x, y, power = 1) => this.shock(x, y, power),
      };
    }
    if (this.old) this.printOld();
    this.compose(0.016);
    grid.snap();
  }

  private listen() {
    // Press and hold on the bare wall to wind it up, let go to release it.
    const { classList } = document.documentElement;
    addEventListener("pointerdown", (e) => {
      if (this.old || this.pointer.busy || e.button !== 0 || !classList.contains("wall")) return;
      this.hold = 0.0001;
      this.chargeAt.x = e.clientX;
      this.chargeAt.y = e.clientY;
    });
    addEventListener("pointercancel", () => (this.hold = this.charge = 0));
    addEventListener("pointerup", (e) => {
      if (this.old || !this.hold) return;
      const moved = Math.hypot(e.clientX - this.chargeAt.x, e.clientY - this.chargeAt.y);
      const { charge } = this;
      this.hold = this.charge = 0;
      if (charge > 0.15) this.shock(e.clientX, e.clientY, 1 + charge * 2.4);
      else if (moved <= 14) this.tap(e.clientX, e.clientY);
    });
  }

  private tap(x: number, y: number) {
    const section = this.sections.find((s) => y >= s.top && y < s.bottom);
    if (section?.scene.tap) section.scene.tap(section.frame, x, y);
    else this.shock(x, y, 1.35);
  }

  // --- the 2001 page ---------------------------------------------------------------

  private printOld() {
    const { width, height, dpr } = this.renderer;
    this.page.layout(width, height, dpr);
    this.renderer.setPoster("old", this.page.canvas);
  }

  /** Marquee and blinking bits run at 12 fps, and with time the page starts to come loose. */
  private playOld(dt: number) {
    const tick = Math.floor(this.time * 12);
    if (tick !== this.oldTick) {
      this.oldTick = tick;
      this.page.tick(this.time, (tile, x, y) => this.renderer.patchPoster("old", x, y, tile));
    }
    const nerves = clamp((this.time - 1.4) / 3.2, 0, 1);
    if (this.waves.length || Math.random() > nerves * nerves * 34 * dt + (nerves ? 1.2 * dt : 0)) return;
    const { grid } = this;
    const { button } = this.page;
    const reach = button.w * (0.5 + nerves);
    const i = grid.at(
      button.x + button.w / 2 + (Math.random() + Math.random() - 1) * reach,
      button.y + button.h / 2 + (Math.random() + Math.random() - 1) * reach * 0.8,
    );
    grid.flip(i, Math.random() > 0.5 ? 4 : -4, Math.random() > 0.5 ? 1 : 0, 0.7, LEAKS[(Math.random() * 3) | 0]);
    grid.heightV[i] += grid.cell * 34;
  }

  /** Start out as flat as the page that was there before, and let the relief grow out of it. */
  rise() {
    const { grid, renderer } = this;
    grid.level.fill(0);
    for (let i = 0; i < grid.n; i += 1) grid.motion[i * 4] = 0;
    this.shock(renderer.width * 0.2, renderer.height * 0.35, 1.1);
  }

  /** Show the 2001 page without any animation (first visit). */
  showOld() {
    this.old = true;
    this.time = 0;
    this.printOld();
    this.released.fill(0);
    this.compose(0.016);
    this.grid.snap();
  }

  /** The big one: a shock wave that throws the 2001 page out of the wall. */
  release(x: number, y: number, sparks: Packed[]) {
    if (!this.old) return;
    this.old = false;
    this.waves.push({ kind: "release", x, y, radius: -140, speed: 1350, power: 1, sparks });
    this.punch(x, y, 5);
    this.camera.jolt(1);
    this.camera.fly();
    this.sound.thump(1);
  }

  /** Rebuild 2001, cube by cube. Resolves when the last one is back. */
  restore(x: number, y: number) {
    if (this.old) return Promise.resolve();
    this.old = true;
    this.overlayUntil = 0;
    this.printOld();
    this.camera.jolt(0.7);
    this.camera.fly();
    this.sound.thump(0.7);
    return new Promise<void>((done) => {
      this.waves.push({ kind: "restore", x, y, radius: 0, speed: 1500, power: 1, sparks: [hex("#00FF00"), hex("#FF00FF"), hex("#FFFF00")], done });
    }).then(() => {
      this.time = 0;
    });
  }

  // --- effects ----------------------------------------------------------------------

  shock(x: number, y: number, power = 1) {
    this.waves.push({ kind: "shock", x, y, radius: 0, speed: 900 + power * 260, power, sparks: [] });
    this.camera.jolt(Math.min(0.9, power * 0.22));
    this.sound.thump(Math.min(1, power * 0.4));
  }

  /** Dents the wall. */
  private punch(x: number, y: number, depth: number) {
    const { grid } = this;
    const reach = grid.cell * 5;
    for (let i = 0; i < grid.n; i += 1) {
      const d = Math.hypot(grid.screenX(i % grid.cols) - x, grid.screenY((i / grid.cols) | 0) - y) / reach;
      if (d < 1) grid.heightV[i] -= depth * grid.cell * 22 * (1 - d * d);
    }
  }

  /** Big letters or digits in the largest gap between the page's blocks. */
  say(text: string, seconds: number, color?: Packed) {
    const { grid, overlay } = this;
    this.clockMinute = "";
    // The time may also stand in two lines, whichever comes out larger.
    const options = (text.includes(":") ? [[text], text.split(":")] : [[text]]).map((lines) => {
      const aspect = Math.max(...lines.map(proportion)) / (lines.length * LEADING);
      const room = roomFor(grid, grid.fuse, aspect);
      return { lines, aspect, room, line: room.size / (lines.length * LEADING) };
    });
    const { lines, aspect, room, line } = options.reduce((a, b) => (b.line > a.line ? b : a));
    const w = room.size * aspect;
    const x = room.x + (room.w - w) / 2;
    const y = room.y + (room.h - room.size) / 2;
    overlay.fill(0);
    lines.forEach((part, k) => rasterise(grid, part, x, y + k * line * LEADING, w, line, overlay));
    this.cleared = { c0: Math.floor(x) + MARGIN - 2, c1: Math.ceil(x + w) + MARGIN + 2, r0: Math.floor(y) + MARGIN - 2, r1: Math.ceil(y + room.size) + MARGIN + 2 };
    this.overlayColor = color ?? this.voice();
    this.overlayUntil = this.time + seconds;
  }

  /** Dark letters on a light wall, light letters on a dark one. */
  private voice() {
    return this.main && luminance(this.main.base) > 0.55 ? SOOT : BONE;
  }

  /** Left alone at the top of the page for a while, the wall tells the time in Vienna. */
  private tellTime() {
    const idle = performance.now() - this.pointer.lastInput;
    if (this.old || idle < 24000 || this.main?.el.dataset.scene !== "hero") {
      if (this.clockMinute) this.overlayUntil = this.time;
      this.clockMinute = "";
      return;
    }
    const now = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Vienna" });
    if (now === this.clockMinute) return;
    this.say(now, 1e9);
    this.clockMinute = now;
  }

  /** Holding the pointer down pulls the wall into a crater. */
  private windUp(dt: number) {
    if (!this.hold) return;
    this.hold += dt;
    if (this.pointer.busy) {
      this.hold = this.charge = 0;
      return;
    }
    const charge = (this.charge = clamp((this.hold - 0.22) / 1.5, 0, 1));
    if (!charge) return;
    const { grid, pointer } = this;
    const reach = grid.cell * (6 + 20 * charge);
    const beat = Math.floor(this.time * 30);
    for (let i = 0; i < grid.n; i += 1) {
      const d = Math.hypot(grid.screenX(i % grid.cols) - pointer.x, grid.screenY((i / grid.cols) | 0) - pointer.y) / reach;
      if (d > 1.6) continue;
      const rim = Math.exp(-((d - 1) * (d - 1)) * 14);
      const pit = d < 1 ? (1 - d * d) * (1 - d * d) : 0;
      grid.height[i] += grid.cell * charge * (rim * 5 - pit * 5 + (hash(i, beat) - 0.5) * 1.4);
      grid.glow[i] = Math.max(grid.glow[i], pit * charge * 0.8);
    }
    this.camera.jolt(charge * 0.28);
  }

  // --- one frame ----------------------------------------------------------------------

  /** Runs the scenes of all sections on screen, top to bottom. */
  private runScenes(dt: number) {
    const { visible } = this;
    const { height } = this.renderer;
    const { cell } = this.grid;
    const active: Section[] = [];
    visible.clear();
    this.balls.count = 0;
    for (const section of this.sections) {
      const { frame, scene } = section;
      const rect = section.el.getBoundingClientRect();
      section.top = rect.top;
      section.bottom = rect.bottom;
      if (rect.top >= height + cell * 4 || rect.bottom <= -cell * 4) continue;
      active.push(section);
      visible.add(section.el);
      frame.time = this.time;
      frame.dt = dt;
      frame.turned = this.turned;
      frame.speaking = this.time < this.overlayUntil;
      frame.presence = clamp((Math.min(rect.bottom, height) - Math.max(rect.top, 0)) / height, 0, 1);
      frame.progress = clamp(-rect.top / Math.max(1, rect.height - innerHeight), 0, 1);
      if (section.areaEl) {
        const stage = section.stage.getBoundingClientRect();
        const area = section.areaEl.getBoundingClientRect();
        frame.area = { x: Math.round(area.left), y: Math.round(area.top - stage.top), w: Math.round(area.width), h: Math.round(area.height) };
      }
      const { x, y, w, h } = frame.area;
      const built = `${x},${y},${w},${h}`;
      if (section.built !== built) {
        section.built = built;
        scene.build?.(frame);
      }
      scene.frame(frame);
    }
    return active;
  }

  private compose(dt: number) {
    const { grid, renderer, pointer, wake, released, owner, overlay, overlayColor, cleared } = this;
    const { cols, rows, cell, random } = grid;
    const active = this.runScenes(dt);
    if (!active.length) return;
    this.main = active.reduce((a, b) => (b.frame.presence > a.frame.presence ? b : a));

    const ids = active.map((section) => this.sections.indexOf(section));
    const direction = this.scrollSpeed >= 0 ? 1 : -1;
    const oldColor = layer(LAYER_OLD);
    const speaking = this.time < this.overlayUntil;

    // The pointer leaves a wake that settles after a moment.
    const decay = Math.exp(-dt * 3.4);
    const reach = cell * (this.old ? 5.5 : 4.5);
    const reach2 = reach * reach;
    const push = pointer.presence * (pointer.busy && !this.old ? 0 : 0.55 + Math.min(1, Math.hypot(pointer.vx, pointer.vy) / 1400));

    let i = 0;
    for (let r = 0; r < rows; r += 1) {
      const y = grid.screenY(r);
      const dy = y - pointer.y;
      const near = Math.abs(dy) < reach * 3;
      for (let c = 0; c < cols; c += 1, i += 1) {
        let w = wake[i] * decay;
        if (near) {
          const dx = grid.screenX(c) - pointer.x;
          if (Math.abs(dx) < reach * 3) w = Math.max(w, Math.exp(-(dx * dx + dy * dy) / reach2) * push);
        }
        wake[i] = w < 0.002 ? 0 : w;

        if (!released[i]) {
          grid.color[i] = oldColor;
          grid.edge[i] = OLD_SIDE;
          grid.height[i] = w * cell * 4.5;
          grid.fuse[i] = w > 0.03 ? 0 : 1;
          grid.tiltX[i] = grid.tiltY[i] = grid.glow[i] = 0;
          continue;
        }

        // Ragged border between two sections, so the change ripples through.
        const yy = y + (random[i] - 0.5) * cell * 7;
        let s = active.length - 1;
        while (s > 0 && yy < active[s].top) s -= 1;
        if (owner[i] !== ids[s]) {
          owner[i] = ids[s];
          grid.spinAxis[i] = 0;
          grid.spinQuarters[i] = direction;
          grid.spinTime[i] = 0.46;
        }
        const { layers } = active[s].frame;
        grid.fuse[i] = 0;
        grid.tiltX[i] = layers.tiltX[i];
        grid.tiltY[i] = layers.tiltY[i];
        grid.glow[i] = layers.glow[i];
        if (speaking && overlay[i] > 0.45) {
          grid.color[i] = overlayColor;
          grid.edge[i] = SOOT;
          grid.height[i] = cell * 4.2;
        } else if (speaking && r >= cleared.r0 && r < cleared.r1 && c >= cleared.c0 && c < cleared.c1) {
          grid.color[i] = grid.edge[i] = active[s].base;
          grid.height[i] = cell * (random[i] * 0.34 + w * 2.6);
          grid.tiltX[i] = grid.tiltY[i] = grid.glow[i] = 0;
        } else {
          grid.color[i] = layers.color[i];
          grid.edge[i] = layers.edge[i];
          grid.height[i] = layers.height[i] + w * cell * 2.6;
        }
      }
    }
    this.blocks.apply(grid, this.visible, renderer.width, renderer.height, this.scrollSpeed, released);
    this.windUp(dt);

    // Colour in the cracks follows the scene that owns most of the screen.
    const target = this.old ? OLD_SIDE : this.main.scene.back;
    const k = 1 - Math.exp(-dt * 5);
    for (let n = 0; n < 3; n += 1) this.back[n] += (((target >>> (n * 8)) & 255) / 255 - this.back[n]) * k;
  }

  private runWaves(dt: number) {
    const { grid, released, wake } = this;
    const { cell, random } = grid;
    const across = Math.hypot(this.renderer.width, this.renderer.height) + cell * 16;
    this.waves = this.waves.filter((wave) => {
      const before = wave.radius;
      const after = (wave.radius += wave.speed * dt);
      if (after < 0) return true;
      const reach = wave.kind === "shock" ? 260 + wave.power * 330 : across;
      for (let i = 0; i < grid.n; i += 1) {
        const d = Math.hypot(grid.screenX(i % grid.cols) - wave.x, grid.screenY((i / grid.cols) | 0) - wave.y) * (0.93 + random[i] * 0.14);
        if (d > after || (before > 0 && d <= before)) continue;
        if (wave.kind === "shock") {
          const fade = (1 - d / reach) * wave.power;
          if (fade <= 0) continue;
          grid.heightV[i] += cell * (26 + random[i] * 34) * fade;
          if (wave.power > 1.2 && random[i] < fade * 0.45) {
            grid.burstV[i] = (1.5 + random[i] * 3.5) * fade;
            grid.flip(i, random[i] > 0.5 ? 2 : -2, random[i] > 0.25 ? 1 : 0, 0.6 + random[i] * 0.3);
          }
          continue;
        }
        wake[i] = 0;
        const spark = wave.sparks[Math.floor(hash(i, 9) * wave.sparks.length)];
        if (wave.kind === "release") {
          if (released[i]) continue;
          released[i] = 1;
          this.adopt(i);
          grid.flip(i, random[i] > 0.4 ? 3 : -3, hash(i, 5) > 0.5 ? 1 : 0, 0.75 + random[i] * 0.55, spark);
          grid.burstV[i] = 5 + random[i] * 9;
          grid.heightV[i] = cell * (8 + random[i] * 14);
        } else {
          released[i] = 0;
          grid.color[i] = layer(LAYER_OLD);
          grid.edge[i] = OLD_SIDE;
          grid.fuse[i] = 0;
          grid.flip(i, random[i] > 0.5 ? 2 : -2, 0, 0.6 + random[i] * 0.35, spark);
          grid.burstV[i] = 1 + random[i] * 3;
          grid.heightV[i] = cell * (6 + random[i] * 12);
        }
      }
      if (after <= reach) return true;
      wave.done?.();
      return false;
    });
  }

  /** Give a freshly released cube the colours of the new page right away. */
  private adopt(i: number) {
    const { grid, main } = this;
    if (!main) return;
    const { layers } = main.frame;
    grid.color[i] = layers.color[i];
    grid.edge[i] = layers.edge[i];
    grid.fuse[i] = 0;
  }
}
