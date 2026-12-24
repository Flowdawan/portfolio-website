import { clamp } from "./math";
import type { Pose } from "./renderer";

const FLIGHT = 2.1; // seconds
/** Degrees a phone has to be tilted for the full effect. */
const TILT = 28;

/**
 * Looks at the wall head-on. Leans with the pointer, the scroll speed and, on
 * phones that report it, the way the device is held. Two louder moves on top:
 * `jolt` shakes it, `fly` swings it back far enough to see the wall is a slab.
 */
export class Camera {
  readonly pose: Pose = { rx: 0, ry: 0, rz: 0, x: 0, y: 0, distance: 1 };
  private readonly rest: Pose = { rx: 0, ry: 0, rz: 0, x: 0, y: 0, distance: 1 };
  private shake = 0;
  private flight = 1;
  private time = 0;
  private hand = { x: 0, y: 0, baseX: 0, baseY: 0, lastX: NaN, lastY: NaN };

  constructor() {
    addEventListener("deviceorientation", ({ gamma, beta }) => {
      if (gamma === null || beta === null) return;
      const { hand } = this;
      // Both angles are those of the device. In landscape its screen is turned.
      const turn = ((screen.orientation?.angle ?? 0) * Math.PI) / 180;
      const x = gamma * Math.cos(turn) + beta * Math.sin(turn);
      const y = beta * Math.cos(turn) - gamma * Math.sin(turn);
      // The first reading has nothing to compare with, and past the upright the angles
      // jump by half a turn. Neither of them is a tilt, so the wall stays where it is.
      if (!(Math.hypot(x - hand.lastX, y - hand.lastY) < 40)) {
        hand.baseX = x - hand.x * TILT;
        hand.baseY = y - hand.y * TILT;
      }
      hand.lastX = x;
      hand.lastY = y;
      // The resting position drifts along, so any way of holding the phone is fine.
      hand.baseX += (x - hand.baseX) * 0.01;
      hand.baseY += (y - hand.baseY) * 0.01;
      hand.x = clamp((x - hand.baseX) / TILT, -1, 1);
      hand.y = clamp((y - hand.baseY) / TILT, -1, 1);
    });
  }

  jolt(amount: number) {
    this.shake = Math.max(this.shake, amount);
  }

  fly() {
    this.flight = 0;
  }

  /** False while text printed on the wall would not line up with it. */
  get steady() {
    return this.flight > 0.9;
  }

  /** `look` is the pointer in -1..1, `wanted` the pose the current scene asks for. */
  step(dt: number, wanted: Partial<Pose>, look: { x: number; y: number }, scrollSpeed: number) {
    const { rest, pose, hand } = this;
    this.time += dt;
    this.shake = Math.max(0, this.shake - dt * 1.5);
    this.flight = Math.min(1, this.flight + dt / FLIGHT);

    const k = 1 - Math.exp(-dt * 4.5);
    const lean = clamp(scrollSpeed * 0.000016, -0.05, 0.05);
    rest.rx += ((wanted.rx ?? 0) + look.y * 0.016 + hand.y * 0.09 - lean - rest.rx) * k;
    rest.ry += ((wanted.ry ?? 0) + look.x * 0.02 + hand.x * 0.11 - rest.ry) * k;
    rest.rz += ((wanted.rz ?? 0) - rest.rz) * k;
    rest.x += ((wanted.x ?? 0) - rest.x) * k;
    rest.y += ((wanted.y ?? 0) - rest.y) * k;
    rest.distance += ((wanted.distance ?? 1) - rest.distance) * k;

    // Out fast, back slowly.
    const arc = Math.sin(Math.PI * this.flight ** 0.62) ** 2;
    const jolt = this.shake * this.shake;
    const wobble = (seed: number) => (Math.sin(this.time * 47 + seed * 7) + Math.sin(this.time * 71 + seed * 13)) * 0.5 * jolt;
    pose.rx = rest.rx - arc * 0.62 + wobble(1) * 0.006;
    pose.ry = rest.ry + arc * 0.14 + wobble(2) * 0.006;
    pose.rz = rest.rz + arc * 0.2 + wobble(3) * 0.005;
    pose.x = rest.x + wobble(4) * 4;
    pose.y = rest.y + wobble(5) * 4;
    pose.distance = rest.distance + arc * 0.34 + jolt * 0.03;
  }
}
