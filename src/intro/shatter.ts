// The 2001 page, printed on hundreds of cubes that a click blows out of the screen.
// Everything a cube does follows from the time since the click, so the graphics card works it
// out alone, and running the clock backwards puts the page together again.

/** Seconds a cube flies before it has shrunk to nothing. */
const LIFE = 1.2;
/** Seconds that a picture takes to fade into the next ones while cubes fly. */
const SMEAR = 0.05;

const VERTEX = /* glsl */ `#version 300 es
precision highp float;
#define LIFE ${LIFE.toFixed(2)}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
uniform vec2 uView;     // size of the window in px
uniform ivec2 uGrid;
uniform float uCell;
uniform float uClock;   // seconds since the page appeared
uniform float uTime;    // seconds since the click, below zero while nothing has happened
uniform vec2 uHit;
uniform vec3 uFinger;   // x, y, strength
uniform vec4 uButton;
out vec2 vUv;
out vec3 vNormal;
flat out vec3 vPaint;
flat out float vFront;

float rand(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
mat3 turn(vec3 a, float r) {
  float c = cos(r), s = sin(r), k = 1.0 - c;
  return mat3(c + a.x * a.x * k, a.x * a.y * k + a.z * s, a.x * a.z * k - a.y * s,
              a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.y * a.z * k + a.x * s,
              a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k);
}

void main() {
  vec2 id = vec2(gl_InstanceID % uGrid.x, gl_InstanceID / uGrid.x);
  float r1 = rand(id + 0.17), r2 = rand(id + 7.31), r3 = rand(id + 3.77);
  vec2 home = (id + 0.5) * uCell;
  vec3 at = vec3(home, -uCell * 0.5);
  vec3 axis = normalize(vec3(r1 - 0.5, r2 - 0.5, (r3 - 0.5) * 0.5) + 0.001);
  float angle = 0.0;
  float size = 1.0;

  // The page gives way under the pointer.
  float near = distance(home, uFinger.xy) / (uCell * 4.5);
  at.z += exp(-near * near) * uFinger.z * uCell * 3.0;

  // After a while it comes loose around the big button.
  float nerves = smoothstep(1.4, 4.6, uClock);
  vec2 off = (home - uButton.xy - uButton.zw * 0.5) / (uButton.zw * (0.6 + nerves));
  float beat = uClock * 0.9 + r1;
  if (dot(off, off) < 1.0 && rand(id + floor(beat)) < nerves * 0.22) {
    float hop = sin(3.14159 * fract(beat));
    at.z += hop * uCell * 2.2;
    axis = vec3(1.0, 0.0, 0.0);
    angle = 6.28318 * smoothstep(0.0, 1.0, fract(beat));
  }

  vec2 away = home - uHit;
  float d = length(away);
  float age = max(0.0, uTime - d / 1500.0 - r1 * 0.09);
  if (age > 0.0) {
    vec2 dir = away / max(d, 1.0);
    float punch = 1.0 / (1.0 + d / 420.0);
    vec3 v = vec3(dir * (180.0 + 620.0 * punch) + vec2(r1 - 0.5, r2 - 0.75) * 420.0, 260.0 + 620.0 * r3);
    at += v * age;
    at.y += 1150.0 * age * age;
    angle += age * (1.6 + 2.4 * r2);
    size = 1.0 - smoothstep(0.25, LIFE, age);
  }

  mat3 spin = turn(axis, angle);
  vec3 p = spin * (aPos * uCell * size * (age > 0.0 || angle != 0.0 ? 0.97 : 1.004));
  vNormal = spin * aNor;
  p.y = -p.y;
  vec3 w = at + p;
  vFront = aNor.z;
  vUv = (home + vec2(aPos.x, -aPos.y) * uCell) / uView;
  vPaint = r2 < 0.34 ? vec3(1.0, 0.29, 0.11) : r2 < 0.67 ? vec3(1.0, 0.70, 0.85) : vec3(1.0, 0.88, 0.30);
  // At z = 0 one unit is one pixel.
  float eye = uView.y * 2.0;
  float depth = eye - min(w.z, eye * 0.8);
  float close = eye * 0.1, far = eye * 6.0;
  gl_Position = vec4((w.x * 2.0 / uView.x - 1.0) * eye, (1.0 - w.y * 2.0 / uView.y) * eye, ((far + close) * depth - 2.0 * far * close) / (far - close), depth);
}
`;

const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uPage;
in vec2 vUv;
in vec3 vNormal;
flat in vec3 vPaint;
flat in float vFront;
out vec4 outColor;
void main() {
  vec3 color = vFront > 0.5 ? texture(uPage, vUv).rgb : vPaint;
  float light = 0.55 + 0.45 * max(0.0, dot(normalize(vNormal), normalize(vec3(-0.35, 0.5, 1.0)))) / 0.86;
  outColor = vec4(color * min(light, 1.0), 1.0);
}
`;

// Motion blur: every picture keeps a part of the ones before. Without it, hundreds of small
// cubes flash far more often than WCAG 2.3.1 allows for larger areas.
const COPY_VERTEX = /* glsl */ `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID % 2, gl_VertexID / 2) * 4.0 - 1.0, 0.0, 1.0); }
`;
const COPY_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uPicture;
out vec4 outColor;
void main() { outColor = texelFetch(uPicture, ivec2(gl_FragCoord.xy), 0); }
`;

/** Seconds from the click until nothing is left of it. */
export const LENGTH = 2.1;

function cube() {
  const data: number[] = [];
  const faces = [
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  ];
  for (const [n, u, v] of faces) {
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      for (let k = 0; k < 3; k += 1) data.push((n[k] + u[k] * a + v[k] * b) / 2);
      data.push(...n);
    }
  }
  return new Float32Array(data);
}

/**
 * Software rasterisers are too slow for this, and Mesa's Direct3D bridge (Linux browsers under
 * WSL) ignores depth clears. They get the flat version, see intro.ts.
 */
function unfit(gl: WebGL2RenderingContext) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
  return /swiftshader|llvmpipe|softpipe|software|basic render|D3D12 \(/i.test(name) && !/[?&]force/.test(location.search);
}

export class Shatter {
  readonly finger = { x: 0, y: 0, strength: 0 };
  private readonly uniforms: Record<string, WebGLUniformLocation | null> = {};
  private readonly cubes: WebGLProgram;
  private readonly copy: WebGLProgram;
  private readonly page: WebGLTexture;
  /** The current picture, first with smooth edges, then as a texture. */
  private readonly picture: WebGLTexture;
  private readonly smooth: WebGLFramebuffer;
  private readonly flat: WebGLFramebuffer;
  private readonly buffers: WebGLRenderbuffer[];
  private count = 0;
  private before = -1;

  /** Null where the graphics card cannot do it. */
  static on(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl || unfit(gl)) return null;
    try {
      return new Shatter(canvas, gl);
    } catch (error) {
      console.warn(error);
      return null;
    }
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly gl: WebGL2RenderingContext,
  ) {
    const build = (vertex: string, fragment: string) => {
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
        const shader = gl.createShader(type) as WebGLShader;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`The cubes did not compile: ${gl.getProgramInfoLog(program)}`);
      return program;
    };
    this.copy = build(COPY_VERTEX, COPY_FRAGMENT);
    const program = (this.cubes = build(VERTEX, FRAGMENT));
    gl.useProgram(program);
    for (const name of ["uView", "uGrid", "uCell", "uClock", "uTime", "uHit", "uFinger", "uButton"]) this.uniforms[name] = gl.getUniformLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, cube(), gl.STATIC_DRAW);
    for (const k of [0, 1]) {
      gl.enableVertexAttribArray(k);
      gl.vertexAttribPointer(k, 3, gl.FLOAT, false, 24, k * 12);
    }
    const texture = (filter: number) => {
      const made = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, made);
      for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
      return made;
    };
    this.picture = texture(gl.NEAREST);
    this.page = texture(gl.LINEAR);
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    this.smooth = gl.createFramebuffer();
    this.flat = gl.createFramebuffer();
    this.buffers = [gl.createRenderbuffer(), gl.createRenderbuffer()];
    gl.clearColor(0, 0, 0, 0);
  }

  print(page: TexImageSource) {
    const { gl } = this;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, page);
  }

  patch(tile: TexImageSource, x: number, y: number) {
    const { gl } = this;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, tile);
  }

  resize(width: number, height: number, dpr: number, button: { x: number; y: number; w: number; h: number }) {
    const { gl, canvas, uniforms: u } = this;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.smooth);
    for (const [k, format, point] of [[0, gl.RGBA8, gl.COLOR_ATTACHMENT0], [1, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.buffers[k]);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, format, canvas.width, canvas.height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, point, gl.RENDERBUFFER, this.buffers[k]);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.flat);
    gl.bindTexture(gl.TEXTURE_2D, this.picture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.picture, 0);
    gl.bindTexture(gl.TEXTURE_2D, this.page);
    this.before = -1;
    const cell = width / Math.round(width / Math.min(40, Math.max(12, Math.sqrt((width * height) / (width < 700 ? 600 : 1200)))));
    const cols = Math.round(width / cell);
    const rows = Math.ceil(height / cell);
    this.count = cols * rows;
    gl.uniform2f(u.uView, width, height);
    gl.uniform2i(u.uGrid, cols, rows);
    gl.uniform1f(u.uCell, cell);
    gl.uniform4f(u.uButton, button.x, button.y, button.w, button.h);
  }

  draw(clock: number, time: number, hit: { x: number; y: number }) {
    const { gl, uniforms: u, finger, canvas } = this;
    const { width, height } = canvas;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.smooth);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.cubes);
    gl.uniform1f(u.uClock, clock);
    gl.uniform1f(u.uTime, time);
    gl.uniform2f(u.uHit, hit.x, hit.y);
    gl.uniform3f(u.uFinger, finger.x, finger.y, finger.strength);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, this.count);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.smooth);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.flat);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);

    // Without a click there is nothing to blur.
    const dt = time > 0 && this.before >= 0 ? Math.abs(time - this.before) : 1;
    this.before = Math.max(0, time);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, 1 - Math.exp(-dt / SMEAR));
    gl.useProgram(this.copy);
    gl.bindTexture(gl.TEXTURE_2D, this.picture);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, this.page);
  }

  /** Nothing of this is needed once the page is gone. */
  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.canvas.remove();
  }
}
