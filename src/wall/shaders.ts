// GLSL for the wall. One instanced cube per cell; everything a cube needs to
// know is read from small per-cell textures that the CPU refreshes every frame.

const CELL_STATE = /* glsl */ `
uniform highp sampler2D uMotion; // height, angle, burst, fuse
uniform highp sampler2D uExtra;  // tilt x, tilt y, glow, total turn + 64 when it turns around y
uniform ivec2 uGrid;
uniform float uCell;
uniform vec2 uOrigin;            // top-left corner of the grid, wall space, y up

float heightAt(ivec2 c) {
  return texelFetch(uMotion, clamp(c, ivec2(0), uGrid - 1), 0).x;
}
ivec2 cellAt(vec2 p) {
  return ivec2(floor(vec2(p.x - uOrigin.x, uOrigin.y - p.y) / uCell));
}
`;

const LIGHT = /* glsl */ `
uniform vec3 uLight;
uniform int uShadowSteps;
uniform vec4 uBalls[16];
uniform int uBallCount;

// Walks from p towards the light, cell by cell, and compares the ray with the
// height of every pillar it passes. Exact, so the shadows have clean edges.
float shadowAt(vec3 p) {
  vec2 slope = uLight.xy / uLight.z;
  vec2 g = vec2(p.x - uOrigin.x, uOrigin.y - p.y) / uCell;
  vec2 d = vec2(slope.x, -slope.y);
  ivec2 c = ivec2(floor(g));
  ivec2 s = ivec2(sign(d));
  vec2 inv = 1.0 / abs(d);
  vec2 f = fract(g);
  vec2 t = vec2(d.x > 0.0 ? 1.0 - f.x : f.x, d.y > 0.0 ? 1.0 - f.y : f.y) * inv;
  float base = p.z / uCell;
  float occlusion = 0.0;
  for (int i = 0; i < uShadowSteps; i += 1) {
    float z;
    if (t.x < t.y) { c.x += s.x; z = t.x; t.x += inv.x; }
    else { c.y += s.y; z = t.y; t.y += inv.y; }
    occlusion = max(occlusion, smoothstep(0.0, 0.22 + 0.10 * z, heightAt(c) / uCell - base - z));
  }
  for (int i = 0; i < uBallCount; i += 1) {
    vec4 b = uBalls[i];
    float lift = b.z - p.z;
    if (lift < -b.w) continue;
    float r = length(p.xy + slope * lift - b.xy);
    occlusion = max(occlusion, 0.92 * (1.0 - smoothstep(b.w * 0.72, b.w * 1.18, r)));
  }
  return 1.0 - occlusion;
}
`;

export const WALL_VERTEX = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
${CELL_STATE}
uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform sampler2D uSide;
uniform mat4 uCamera;
uniform float uMargin;
uniform vec2 uView;

out vec3 vPos;
out vec2 vFace;
out vec2 vUv;
flat out vec3 vNormal;
flat out vec3 vTangent;
flat out vec3 vBitangent;
flat out vec4 vColor;
flat out vec4 vTraits; // fuse, glow, tone, burst
flat out ivec2 vCell;

vec3 rotX(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); }
vec3 rotZ(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
float rand(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

void main() {
  ivec2 c = ivec2(gl_InstanceID % uGrid.x, gl_InstanceID / uGrid.x);
  vec4 motion = texelFetch(uMotion, c, 0);
  vec4 extra = texelFetch(uExtra, c, 0);
  float height = motion.x, angle = motion.y, burst = motion.z, fuse = motion.w;
  bool aroundY = extra.w > 32.0;
  float total = aroundY ? extra.w - 64.0 : extra.w;
  float r1 = rand(vec2(c) + 0.17), r2 = rand(vec2(c) + 7.31), r3 = rand(vec2(c) + 3.77);

  // Which side of the cube is this once the turn is over?
  vec3 endNormal = aroundY ? rotY(aNor, total) : rotX(aNor, total);
  vec3 endPos = aroundY ? rotY(aPos, total) : rotX(aPos, total);
  bool arriving = endNormal.z > 0.5;
  bool leaving = aNor.z > 0.5;
  vec4 side = vec4(texelFetch(uSide, c, 0).rgb, 1.0);
  vColor = arriving ? texelFetch(uTo, c, 0) : leaving ? texelFetch(uFrom, c, 0) : side;
  vec2 facePos = arriving ? endPos.xy : aPos.xy;

  // Inside a slab nobody sees the sides, but they would shimmer through the joints.
  if (fuse > 0.5 && angle == 0.0 && burst == 0.0 && abs(aNor.z) < 0.5) {
    ivec2 beside = clamp(c + ivec2(int(round(aNor.x)), -int(round(aNor.y))), ivec2(0), uGrid - 1);
    vec4 next = texelFetch(uMotion, beside, 0);
    if (next.x > height - 0.05 * uCell && next.y == 0.0 && next.z == 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
  }

  vec3 t = abs(aNor.y) > 0.5 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), aNor));
  vec3 b = cross(aNor, t);
  vFace = vec2(dot(aPos, t), dot(aPos, b)) * 2.0;

  float size = uCell * mix(0.978, 1.01, fuse);
  vec3 p = aPos * size;
  vec3 n = aNor;
  #define SPIN(v) (rotY(rotX(aroundY ? rotY(v, angle) : rotX(v, angle), extra.x), extra.y))
  p = SPIN(p); n = SPIN(n); t = SPIN(t); b = SPIN(b);

  // At rest a cube is the head of a long pillar. While it turns or flies it is a
  // cube, so whatever is at the back when it starts or lands grows into the wall.
  float turning = smoothstep(0.0, 0.12, abs(angle)) * smoothstep(0.0, 0.12, abs(total - angle));
  float busy = max(turning, smoothstep(0.0, 0.02, burst));
  float back = abs(angle) < abs(total - angle) ? aPos.z : endPos.z;
  if (back < -0.25 || (total == 0.0 && aPos.z < 0.0)) {
    // It also gets a little wider there, which closes the joints between pillars.
    p.xy *= mix(uCell * 1.01 / size, 1.0, busy);
    p.z -= (1.0 - busy) * (max(height, 0.0) + uCell * 5.0);
  }

  // A burst tears the cube out of the wall, tumbling, before it snaps back.
  if (burst > 0.001) {
    float a1 = burst * (r1 - 0.5) * 9.0, a2 = burst * (r2 - 0.5) * 9.0;
    #define TUMBLE(v) (rotZ(rotY(v, a1), a2))
    p = TUMBLE(p); n = TUMBLE(n); t = TUMBLE(t); b = TUMBLE(b);
    p += vec3((r1 - 0.5) * 5.0, (r2 - 0.5) * 5.0, r3 * 9.0) * uCell * burst;
  }

  vec3 centre = vec3(uOrigin.x + (float(c.x) + 0.5) * uCell, uOrigin.y - (float(c.y) + 0.5) * uCell, height - size * 0.5);
  vPos = centre + p;
  vNormal = n;
  vTangent = t;
  vBitangent = b;
  vTraits = vec4(fuse, extra.z, r3, burst);
  vCell = c;
  vUv = (vec2(c) - uMargin + vec2(0.5 + facePos.x, 0.5 - facePos.y)) * uCell / uView;
  gl_Position = uCamera * vec4(vPos, 1.0);
}
`;

export const WALL_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
${CELL_STATE}
${LIGHT}
uniform sampler2D uOld;
uniform sampler2D uPoster;

in vec3 vPos;
in vec2 vFace;
in vec2 vUv;
flat in vec3 vNormal;
flat in vec3 vTangent;
flat in vec3 vBitangent;
flat in vec4 vColor;
flat in vec4 vTraits;
flat in ivec2 vCell;
out vec4 outColor;

float crowd(float over) { return clamp(over / (uCell * 1.6), 0.0, 1.0); }

void main() {
  float fuse = vTraits.x, glow = vTraits.y, burst = vTraits.w;
  vec3 albedo = vColor.rgb;
  if (vColor.a < 0.0059) albedo = texture(uOld, vUv).rgb;
  else if (vColor.a < 0.01) albedo = texture(uPoster, vUv).rgb;
  albedo *= 1.0 + (vTraits.z - 0.5) * 0.05 * (1.0 - fuse);

  // Rounded edges: bend the normal close to the border of the face.
  vec2 edge = smoothstep(0.80, 1.0, abs(vFace)) * sign(vFace) * (1.0 - fuse);
  vec3 n = normalize(vNormal + (vTangent * edge.x + vBitangent * edge.y) * 0.75);

  float shadow = shadowAt(vPos + vNormal * uCell * 0.06);

  // Contact shading from the four neighbours.
  float ao = 1.0;
  if (vNormal.z > 0.5) {
    vec2 f = vec2(vPos.x - uOrigin.x, uOrigin.y - vPos.y) / uCell - vec2(vCell);
    float near = 0.0;
    near += crowd(heightAt(vCell + ivec2(-1, 0)) - vPos.z) * (1.0 - smoothstep(0.0, 0.9, f.x));
    near += crowd(heightAt(vCell + ivec2(1, 0)) - vPos.z) * smoothstep(0.1, 1.0, f.x);
    near += crowd(heightAt(vCell + ivec2(0, -1)) - vPos.z) * (1.0 - smoothstep(0.0, 0.9, f.y));
    near += crowd(heightAt(vCell + ivec2(0, 1)) - vPos.z) * smoothstep(0.1, 1.0, f.y);
    ao = 1.0 - 0.42 * min(near, 1.6);
  } else {
    ivec2 beside = vCell + ivec2(int(round(vNormal.x)), -int(round(vNormal.y)));
    float above = (vPos.z - heightAt(beside)) / uCell;
    ao = mix(0.42, 1.0, smoothstep(-0.9, 1.5, above));
  }
  ao = mix(ao, 1.0, min(burst * 2.0, 1.0));

  // Balanced so that a flat, unshadowed face shows exactly its own colour.
  // That way HTML panels and cubes of the same colour are indistinguishable.
  float ambient = 0.50;
  float diffuse = max(dot(n, uLight), 0.0) / uLight.z * (1.0 - ambient);
  vec3 color = albedo * (ambient * ao + diffuse * shadow * mix(ao, 1.0, 0.5));
  vec3 halfway = normalize(uLight + vec3(0.0, 0.0, 1.0));
  color += pow(max(dot(n, halfway), 0.0), 42.0) * 0.16 * shadow * (1.0 - fuse) * step(0.001, dot(edge, edge));
  color = mix(color, min(albedo * 1.12 + 0.10, vec3(1.0)), glow);
  outColor = vec4(color, 1.0);
}
`;

/** Lays the last frame over the new one, as a veil. */
export const TRAIL_VERTEX = /* glsl */ `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}
`;

export const TRAIL_FRAGMENT = /* glsl */ `#version 300 es
precision mediump float;
uniform sampler2D uLast;
uniform float uShare;
out vec4 outColor;
void main() {
  outColor = vec4(texelFetch(uLast, ivec2(gl_FragCoord.xy), 0).rgb, uShare);
}
`;

export const BALL_VERTEX = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uCamera;
uniform vec4 uBalls[16];
uniform vec3 uBallColors[16];
out vec3 vNormal;
out vec3 vPos;
flat out vec3 vColor;
flat out float vRadius;
void main() {
  vec4 ball = uBalls[gl_InstanceID];
  vNormal = aPos;
  vPos = ball.xyz + aPos * ball.w;
  vColor = uBallColors[gl_InstanceID];
  vRadius = ball.w;
  gl_Position = uCamera * vec4(vPos, 1.0);
}
`;

export const BALL_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
${CELL_STATE}
uniform vec3 uLight;
in vec3 vNormal;
in vec3 vPos;
flat in vec3 vColor;
flat in float vRadius;
out vec4 outColor;
void main() {
  vec3 n = normalize(vNormal);
  vec2 slope = uLight.xy / uLight.z;
  float occlusion = 0.0;
  for (int i = 1; i < 6; i += 1) {
    float d = float(i) * uCell * 0.9;
    float over = heightAt(cellAt(vPos.xy + normalize(slope) * d)) - (vPos.z + d / length(slope));
    occlusion = max(occlusion, smoothstep(0.0, uCell, over));
  }
  float light = max(dot(n, uLight), 0.0) * (1.0 - 0.85 * occlusion);
  float under = smoothstep(-1.0, 0.7, n.z);
  vec3 color = vColor * (0.30 + 0.22 * under + 0.72 * light);
  vec3 halfway = normalize(uLight + vec3(0.0, 0.0, 1.0));
  float shine = pow(max(dot(n, halfway), 0.0), 90.0);
  float rim = pow(1.0 - max(n.z, 0.0), 3.0);
  color += shine * 0.85 * (1.0 - occlusion) + rim * 0.10;
  outColor = vec4(color, 1.0);
}
`;
