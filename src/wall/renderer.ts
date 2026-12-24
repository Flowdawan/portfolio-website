import { createProgram, uniformMap } from "./gl";
import type { Grid } from "./grid";
import { MARGIN } from "./grid";
import { multiply, orbit, perspective, type Mat4 } from "./math";
import { BALL_FRAGMENT, BALL_VERTEX, TRAIL_FRAGMENT, TRAIL_VERTEX, WALL_FRAGMENT, WALL_VERTEX } from "./shaders";

export const MAX_BALLS = 16;
const FOV = (28 * Math.PI) / 180;

export type Pose = {
  /** Rotation of the wall in radians. */
  rx: number;
  ry: number;
  rz: number;
  /** Pan in CSS px. */
  x: number;
  y: number;
  /** 1 = the wall fills the screen exactly, 1.5 = one and a half times as far away. */
  distance: number;
};

export type Balls = {
  count: number;
  /** x, y (wall space, y up), z, radius */
  data: Float32Array;
  color: Float32Array;
};

function cube() {
  const data: number[] = [];
  const faces: Array<[number[], number[], number[]]> = [
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  ];
  for (const [n, u, v] of faces) {
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      for (let k = 0; k < 3; k += 1) data.push((n[k] + u[k] * a + v[k] * b) * 0.5);
      data.push(...n);
    }
  }
  return new Float32Array(data);
}

function sphere(rings = 14, segments = 20) {
  const data: number[] = [];
  const point = (r: number, s: number) => {
    const theta = (r / rings) * Math.PI;
    const phi = (s / segments) * Math.PI * 2;
    data.push(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
  };
  for (let r = 0; r < rings; r += 1) {
    for (let s = 0; s < segments; s += 1) {
      point(r, s);
      point(r, s + 1);
      point(r + 1, s + 1);
      point(r, s);
      point(r + 1, s + 1);
      point(r + 1, s);
    }
  }
  return new Float32Array(data);
}

export class Renderer {
  private wall!: WebGLProgram;
  private ball!: WebGLProgram;
  private trail!: WebGLProgram;
  private wallU!: Record<string, WebGLUniformLocation | null>;
  private ballU!: Record<string, WebGLUniformLocation | null>;
  private trailU!: Record<string, WebGLUniformLocation | null>;
  private wallVao!: WebGLVertexArrayObject;
  private ballVao!: WebGLVertexArrayObject;
  private ballVertices = 0;
  private textures: Record<"motion" | "extra" | "from" | "to" | "side", WebGLTexture>;
  private posters: Record<"old" | "poster", WebGLTexture>;
  /** The last frame, for the motion blur, and whether it is any good. */
  private readonly last: { texture: WebGLTexture; width: number; height: number; fresh: boolean };
  private grid: Grid | null = null;
  private readonly projection: Mat4 = new Float32Array(16);
  private readonly view: Mat4 = new Float32Array(16);
  readonly camera: Mat4 = new Float32Array(16);

  width = 1;
  height = 1;
  dpr = 1;
  /** Upper limits; the governor lowers them on slow devices. */
  maxDpr = 1.5;
  shadowSteps = 9;
  /** Direction towards the light: upper left, in front of the wall. */
  readonly light = new Float32Array([-0.42, 0.56, 0.715]);

  private constructor(
    readonly canvas: HTMLCanvasElement,
    readonly gl: WebGL2RenderingContext,
  ) {
    const state = () => this.texture(gl.NEAREST);
    this.textures = { motion: state(), extra: state(), from: state(), to: state(), side: state() };
    this.posters = { old: this.texture(gl.LINEAR), poster: this.texture(gl.LINEAR) };
    this.last = { texture: this.texture(gl.NEAREST), width: 0, height: 0, fresh: false };
    for (const texture of Object.values(this.posters)) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    }
  }

  static async create(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    const renderer = new Renderer(canvas, gl);
    const [wall, ball, trail] = await Promise.all([
      createProgram(gl, WALL_VERTEX, WALL_FRAGMENT),
      createProgram(gl, BALL_VERTEX, BALL_FRAGMENT),
      createProgram(gl, TRAIL_VERTEX, TRAIL_FRAGMENT),
    ]);
    renderer.wall = wall;
    renderer.ball = ball;
    renderer.trail = trail;
    renderer.wallU = uniformMap(gl, wall);
    renderer.ballU = uniformMap(gl, ball);
    renderer.trailU = uniformMap(gl, trail);
    renderer.wallVao = renderer.mesh(cube(), 6);
    const ballMesh = sphere();
    renderer.ballVertices = ballMesh.length / 3;
    renderer.ballVao = renderer.mesh(ballMesh, 3);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    return renderer;
  }

  private texture(filter: number) {
    const { gl } = this;
    const texture = gl.createTexture() as WebGLTexture;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private mesh(data: Float32Array<ArrayBuffer>, floats: number) {
    const { gl } = this;
    const vao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, floats * 4, 0);
    if (floats > 3) {
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, floats * 4, 12);
    }
    gl.bindVertexArray(null);
    return vao;
  }

  resize(width: number, height: number, dpr = Math.min(devicePixelRatio || 1, this.maxDpr)) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    perspective(this.projection, FOV, width / height, 20, height * 12);
  }

  setGrid(grid: Grid) {
    const { gl } = this;
    this.grid = grid;
    for (const key of ["motion", "extra"] as const) {
      gl.bindTexture(gl.TEXTURE_2D, this.textures[key]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, grid.cols, grid.rows, 0, gl.RGBA, gl.FLOAT, null);
    }
    for (const key of ["from", "to", "side"] as const) {
      gl.bindTexture(gl.TEXTURE_2D, this.textures[key]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, grid.cols, grid.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
  }

  /** Print a canvas onto the wall. Cubes with the matching layer code show their part of it. */
  setPoster(slot: "old" | "poster", source: TexImageSource) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.posters[slot]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  /** Replace a part of a poster, position in device pixels. */
  patchPoster(slot: "old" | "poster", x: number, y: number, source: TexImageSource) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.posters[slot]);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  private bind(unit: number, texture: WebGLTexture, location: WebGLUniformLocation | null) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(location, unit);
  }

  private upload(unit: number, key: "motion" | "extra" | "from" | "to" | "side", data: ArrayBufferView<ArrayBuffer>, isFloat: boolean) {
    const { gl, grid } = this;
    if (!grid) return;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[key]);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, grid.cols, grid.rows, gl.RGBA, isFloat ? gl.FLOAT : gl.UNSIGNED_BYTE, data);
  }

  /** Projects a wall position (CSS px, y down, z towards the viewer) to the screen. */
  project(x: number, y: number, z: number): [number, number] {
    const m = this.camera;
    const wx = x - this.width / 2;
    const wy = this.height / 2 - y;
    const w = m[3] * wx + m[7] * wy + m[11] * z + m[15];
    const px = (m[0] * wx + m[4] * wy + m[8] * z + m[12]) / w;
    const py = (m[1] * wx + m[5] * wy + m[9] * z + m[13]) / w;
    return [(px * 0.5 + 0.5) * this.width, (0.5 - py * 0.5) * this.height];
  }

  /** `trail` is the share of the last frame that still shows in this one. */
  draw(pose: Pose, clear: [number, number, number], balls: Balls, trail: number) {
    const { gl, grid } = this;
    if (!grid || gl.isContextLost()) return;

    // At distance 1 the plane z = 0 maps one CSS pixel to one wall unit.
    const distance = (this.height / 2 / Math.tan(FOV / 2)) * pose.distance;
    orbit(this.view, distance, pose.rx, pose.ry, pose.rz, pose.x, pose.y);
    multiply(this.camera, this.projection, this.view);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(clear[0], clear[1], clear[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    this.upload(0, "motion", grid.motion as Float32Array<ArrayBuffer>, true);
    this.upload(1, "extra", grid.extra as Float32Array<ArrayBuffer>, true);
    this.upload(2, "from", new Uint8Array(grid.from.buffer as ArrayBuffer), false);
    this.upload(3, "to", new Uint8Array(grid.to.buffer as ArrayBuffer), false);
    this.upload(4, "side", new Uint8Array(grid.side.buffer as ArrayBuffer), false);

    const originX = -this.width / 2 - MARGIN * grid.cell;
    const originY = this.height / 2 + MARGIN * grid.cell;
    const u = this.wallU;
    gl.useProgram(this.wall);
    this.bind(0, this.textures.motion, u.uMotion);
    this.bind(1, this.textures.extra, u.uExtra);
    this.bind(2, this.textures.from, u.uFrom);
    this.bind(3, this.textures.to, u.uTo);
    this.bind(4, this.textures.side, u.uSide);
    this.bind(5, this.posters.old, u.uOld);
    this.bind(6, this.posters.poster, u.uPoster);
    gl.uniform2i(u.uGrid, grid.cols, grid.rows);
    gl.uniform1f(u.uCell, grid.cell);
    gl.uniform2f(u.uOrigin, originX, originY);
    gl.uniform1f(u.uMargin, MARGIN);
    gl.uniform2f(u.uView, this.width, this.height);
    gl.uniform3fv(u.uLight, this.light);
    gl.uniform1i(u.uShadowSteps, this.shadowSteps);
    gl.uniform1i(u.uBallCount, balls.count);
    if (balls.count) gl.uniform4fv(u.uBalls, balls.data);
    gl.uniformMatrix4fv(u.uCamera, false, this.camera);
    gl.bindVertexArray(this.wallVao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, grid.n);

    if (balls.count) {
      const b = this.ballU;
      gl.useProgram(this.ball);
      this.bind(0, this.textures.motion, b.uMotion);
      gl.uniform2i(b.uGrid, grid.cols, grid.rows);
      gl.uniform1f(b.uCell, grid.cell);
      gl.uniform2f(b.uOrigin, originX, originY);
      gl.uniform3fv(b.uLight, this.light);
      gl.uniform4fv(b.uBalls, balls.data);
      gl.uniform3fv(b.uBallColors, balls.color);
      gl.uniformMatrix4fv(b.uCamera, false, this.camera);
      gl.bindVertexArray(this.ballVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, this.ballVertices, balls.count);
    }
    gl.bindVertexArray(null);
    this.blur(trail);
  }

  /** Motion blur: every frame keeps a part of the one before. Does nothing and costs nothing at 0. */
  private blur(trail: number) {
    const { gl, last } = this;
    const { width, height } = this.canvas;
    if (trail <= 0) {
      last.fresh = false;
      return;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, last.texture);
    const same = last.width === width && last.height === height;
    if (last.fresh && same) {
      gl.useProgram(this.trail);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE); // some drivers take the triangle for a back face
      gl.enable(gl.BLEND);
      gl.uniform1f(this.trailU.uShare, trail);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
      gl.enable(gl.DEPTH_TEST);
    }
    if (same) gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
    else gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB, 0, 0, width, height, 0);
    Object.assign(last, { width, height, fresh: true });
  }
}
