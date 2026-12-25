// The mechanics of a pop-up card: two pages with a fold between them, and layers of paper that
// lie flat while it is closed and stand up when it opens. Everything moves on springs, and
// nothing moves unless somebody scrolls, touches or turns the card.

const calm = matchMedia("(prefers-reduced-motion: reduce)");
export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

type Spring = { x: number; v: number };
const spring = (x = 0): Spring => ({ x, v: 0 });
function pull(s: Spring, to: number, stiffness: number, damping: number, dt: number) {
  s.v += ((to - s.x) * stiffness - s.v * damping) * dt;
  s.x += s.v * dt;
  return Math.abs(s.v) > 0.002 || Math.abs(to - s.x) > 0.0005;
}

export type Layer = {
  el: HTMLElement;
  /** Height above the floor and distance from the fold, in units (a hundredth of the card's width). */
  y: number;
  z: number;
  lying: boolean;
  delay: number;
  up: Spring;
  hop: Spring;
  lean: Spring;
  /** Where hop and lean come to rest. Scenes may change it. */
  rest: { hop: number; lean: number };
  /** The transform it has now. */
  now: string;
};

export interface Scene {
  /** One step of time while the card is on screen. Returns true as long as something moves. */
  step?(dt: number): boolean;
  /** The card has been opened for the first time. */
  opened?(): void;
  resize?(unit: number): void;
}

export class Card {
  readonly layers = new Map<string, Layer>();
  scene: Scene = {};
  /** Pixels per unit. */
  unit = 1;
  private readonly all: Layer[] = [];
  private readonly world: HTMLElement;
  private readonly turn = spring();
  private readonly nod = spring();
  private aim = { turn: 0, nod: 0 };
  private drag: { x: number; id: number; far: boolean } | null = null;
  private wasOpened = false;
  private seen = false;
  private pose = "";
  /** Place on the page, measured only when the layout changes. */
  private place = { top: 0, height: 1 };
  /** While this is false the card stays shut. */
  static allowed = true;
  static readonly all: Card[] = [];
  /** Scroll position and height of the window, read once per picture. */
  static scroll = 0;
  static view = 1;
  private static readonly awake = new Set<Card>();
  private static raf = 0;
  private static last = 0;

  constructor(readonly el: HTMLElement) {
    this.world = el.querySelector(".card__world") as HTMLElement;
    for (const layer of el.querySelectorAll<HTMLElement>("[data-layer]")) {
      const { y, z, layer: name, lying, delay } = layer.dataset;
      const entry: Layer = { el: layer, y: Number(y), z: Number(z), lying: lying !== undefined, delay: Number(delay), up: spring(), hop: spring(), lean: spring(), rest: { hop: 0, lean: 0 }, now: "" };
      this.all.push(entry);
      if (name) this.layers.set(name, entry);
    }
    Card.all.push(this);
    new ResizeObserver(() => {
      this.unit = el.clientWidth / 100;
      this.measure();
      this.scene.resize?.(this.unit);
      this.wake();
    }).observe(el);
    new IntersectionObserver(([entry]) => {
      this.seen = entry.isIntersecting;
      el.classList.toggle("near", this.seen);
      if (this.seen) this.wake();
    }, { rootMargin: "20% 0px" }).observe(el);
    this.listen();
  }

  layer(name: string) {
    return this.layers.get(name) as Layer;
  }

  /** Makes a layer jump: up by some units and sideways by some degrees, both per second. */
  kick(name: string, hop: number, lean = 0) {
    const layer = this.layers.get(name);
    if (!layer || calm.matches) return;
    layer.hop.v += hop;
    layer.lean.v += lean;
    this.wake();
  }

  measure() {
    const { top, height } = this.el.getBoundingClientRect();
    this.place = { top: top + scrollY, height };
  }

  wake() {
    if (!this.seen) return;
    Card.awake.add(this);
    if (!Card.raf) {
      Card.last = 0;
      Card.raf = requestAnimationFrame(Card.frame);
    }
  }

  /** One loop for all cards: first read, then write, so that the browser never has to lay out twice. */
  private static readonly frame = (now: number) => {
    const dt = Card.last ? Math.min(0.04, (now - Card.last) / 1000) : 0.016;
    Card.last = now;
    Card.scroll = scrollY;
    Card.view = innerHeight;
    for (const card of Card.awake) if (!card.step(dt) || !card.seen) Card.awake.delete(card);
    Card.raf = Card.awake.size ? requestAnimationFrame(Card.frame) : 0;
  };

  /** How far the scroll position has opened it, 0..1 and a bit more for the layers that come late. */
  private opening() {
    if (!Card.allowed) return 0;
    if (calm.matches) return 2;
    const { height } = this.place;
    const from = Card.view - height * 0.15;
    const to = Math.max(Card.view * 0.3, Card.view - height * 1.05);
    return clamp((from - this.place.top + Card.scroll) / Math.max(1, from - to)) * 1.5;
  }

  step(dt: number) {
    const { unit, aim } = this;
    const opening = this.opening();
    let busy = false;
    for (let part = 0; part < 2; part += 1) {
      const h = dt / 2;
      for (const layer of this.all) {
        const to = clamp(opening - layer.delay);
        if (calm.matches) layer.up.x = to;
        else busy = pull(layer.up, to, 90, 11, h) || busy;
        busy = pull(layer.hop, layer.rest.hop, 130, 9, h) || busy;
        busy = pull(layer.lean, layer.rest.lean, 130, 7, h) || busy;
      }
      busy = pull(this.turn, aim.turn, 60, 10, h) || busy;
      busy = pull(this.nod, aim.nod, 60, 12, h) || busy;
    }
    busy = !!this.scene.step?.(dt) || busy;

    const pose = `rotateX(${(-19 + this.nod.x).toFixed(2)}deg) rotateY(${this.turn.x.toFixed(2)}deg) translateZ(${(-28 * unit).toFixed(1)}px)`;
    if (pose !== this.pose) this.world.style.transform = this.pose = pose;
    for (const layer of this.all) {
      const { y, z, lying, up, hop, lean } = layer;
      // Folded down to the front by a, everything keeps its distance along the paper.
      const a = (1 - up.x) * 88 + 0.01;
      const cos = Math.cos((a * Math.PI) / 180);
      const sin = Math.sin((a * Math.PI) / 180);
      const height = y + hop.x;
      const tilt = lying ? "rotateX(90deg)" : `rotateX(${(-a).toFixed(2)}deg)`;
      const next = `translate3d(0,${(-height * cos * unit).toFixed(2)}px,${((z + height * sin) * unit).toFixed(2)}px) ${tilt}${Math.abs(lean.x) > 0.005 ? ` rotateZ(${lean.x.toFixed(2)}deg)` : ""}`;
      // Paper that rests costs nothing.
      if (next !== layer.now) layer.el.style.transform = layer.now = next;
    }
    if (!this.wasOpened && opening >= 1.1) {
      this.wasOpened = true;
      this.scene.opened?.();
      busy = true;
    }
    return busy;
  }

  // --- turning it by hand ------------------------------------------------------------

  private listen() {
    const { el, aim } = this;
    el.addEventListener("pointerdown", (e) => {
      if ((e.target as Element).closest("[data-own]")) return;
      this.drag = { x: e.clientX, id: e.pointerId, far: false };
    });
    addEventListener("pointermove", (e) => {
      const { drag } = this;
      if (drag?.id === e.pointerId) {
        const dx = e.clientX - drag.x;
        if (Math.abs(dx) > 8) drag.far = true;
        if (drag.far) aim.turn = clamp((dx / el.clientWidth) * 110, -48, 48);
        this.wake();
      } else if (e.pointerType === "mouse" && this.seen && !calm.matches) {
        // A mouse that passes by makes it look up, a little.
        const box = el.getBoundingClientRect();
        const x = (e.clientX - box.left) / box.width - 0.5;
        const y = (e.clientY - box.top) / box.height - 0.5;
        const inside = Math.abs(x) < 0.6 && Math.abs(y) < 0.6;
        const turn = inside ? x * 16 : 0;
        const nod = inside ? y * -8 : 0;
        if (turn === aim.turn && nod === aim.nod) return;
        aim.turn = turn;
        aim.nod = nod;
        this.wake();
      }
    });
    const drop = (e: PointerEvent) => {
      if (this.drag?.id !== e.pointerId) return;
      // A drag is not a click on whatever is under the finger.
      if (this.drag.far) {
        const swallow = (c: Event) => c.stopPropagation();
        el.addEventListener("click", swallow, { capture: true, once: true });
        window.setTimeout(() => el.removeEventListener("click", swallow, true), 50);
      }
      this.drag = null;
      aim.turn = 0;
      this.wake();
    };
    addEventListener("pointerup", drop);
    addEventListener("pointercancel", drop);
  }
}

addEventListener("scroll", () => {
  for (const card of Card.all) card.wake();
}, { passive: true });
// Fonts, results and other windows move the cards about.
new ResizeObserver(() => {
  for (const card of Card.all) card.measure();
  for (const card of Card.all) card.wake();
}).observe(document.body);
