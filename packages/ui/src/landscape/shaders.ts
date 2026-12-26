/** Hand-written WebGL2 shaders. Heights live in two textures so that one landscape can melt into another. */
import { MESH } from './field.js';
import { RAMP, rgb } from './colour.js';
import { SIDE } from './physics.js';

const vec3 = (hex: string): string => `vec3(${rgb(hex).map((c) => c.toFixed(4)).join(',')})`;

const COMMON = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform mat4 uView;
uniform vec2 uRange;   // loss at the bottom and at the top of the picture
uniform float uRelief; // world height of that range
const float SIDE = ${SIDE.toFixed(1)};
float lift(float loss) { return (loss - uRange.x) / (uRange.y - uRange.x) * uRelief; }
vec3 ramp(float t) {
  t = clamp(t, 0.0, 1.0) * 3.0;
  return t < 1.0 ? mix(${vec3(RAMP[0])}, ${vec3(RAMP[1])}, t) : t < 2.0 ? mix(${vec3(RAMP[1])}, ${vec3(RAMP[2])}, t - 1.0) : mix(${vec3(RAMP[2])}, ${vec3(RAMP[3])}, t - 2.0);
}
`;

/** One index buffer draws the surface and, from vertex N*N on, the four cut sides below its edge. */
export const GROUND_VS = `${COMMON}
uniform sampler2D uA, uB;
uniform float uMorph;
const int N = ${MESH};
out vec3 vWorld; out vec3 vNormal; out vec2 vUv; out float vLoss; out float vSide;
float loss(ivec2 p) { p = clamp(p, ivec2(0), ivec2(N - 1)); return mix(texelFetch(uA, p, 0).r, texelFetch(uB, p, 0).r, uMorph); }
void main() {
  ivec2 p; vSide = 0.0;
  if (gl_VertexID < N * N) p = ivec2(gl_VertexID % N, gl_VertexID / N);
  else {
    int k = gl_VertexID - N * N, side = k / (2 * N), i = (k % (2 * N)) / 2;
    p = side == 0 ? ivec2(i, 0) : side == 1 ? ivec2(i, N - 1) : side == 2 ? ivec2(0, i) : ivec2(N - 1, i);
    vSide = k % 2 == 0 ? 0.001 : 1.0;
  }
  vUv = vec2(p) / float(N - 1);
  vLoss = loss(p);
  float cell = SIDE / float(N - 1);
  vNormal = vec3(lift(loss(p - ivec2(1, 0))) - lift(loss(p + ivec2(1, 0))), 2.0 * cell, lift(loss(p - ivec2(0, 1))) - lift(loss(p + ivec2(0, 1))));
  float y = lift(vLoss);
  if (vSide > 0.5) { y = -0.22; vLoss = uRange.x - 0.22 / uRelief * (uRange.y - uRange.x); }
  vWorld = vec3((vUv.x - 0.5) * SIDE, y, (vUv.y - 0.5) * SIDE);
  gl_Position = uView * vec4(vWorld, 1.0);
}`;

export const GROUND_FS = `${COMMON}
uniform vec3 uEye, uOrb, uGlow;
uniform float uStep, uReveal;
in vec3 vWorld; in vec3 vNormal; in vec2 vUv; in float vLoss; in float vSide;
out vec4 colour;
float line(float x, float width) { float w = max(fwidth(x), 1e-5); return 1.0 - smoothstep(width * 0.5, width * 0.5 + 1.0, abs(fract(x - 0.5) - 0.5) / w); }
void main() {
  float t = (vLoss - uRange.x) / (uRange.y - uRange.x);
  vec3 hue = ramp(t);
  float level = vLoss / uStep, crowd = fwidth(level);
  // Where the lines would run into each other, let them fade instead of flickering.
  float minor = line(level, 0.9) * (1.0 - smoothstep(0.25, 0.7, crowd));
  float major = line(level / 5.0, 1.5) * (1.0 - smoothstep(0.8, 2.4, crowd));
  float halo = exp(-abs(fract(level / 5.0 - 0.5) - 0.5) / max(fwidth(level / 5.0), 1e-5) * 0.28) * (1.0 - smoothstep(0.4, 1.6, crowd));
  float ahead = smoothstep(uReveal, uReveal + 0.05, vUv.x);
  vec3 toEye = normalize(uEye - vWorld);
  if (vSide > 0.0) {
    float deep = clamp((vWorld.y + 0.22) / 0.5, 0.0, 1.0);
    vec3 cut = mix(vec3(0.022, 0.034, 0.052), hue * 0.16, deep) + hue * (minor * 0.12 + major * 0.24) * deep;
    cut += hue * smoothstep(0.03, 0.0, vSide) * 0.55;
    colour = vec4(mix(cut, vec3(0.03, 0.05, 0.075), ahead * 0.8), 1.0);
    return;
  }
  vec3 n = normalize(vNormal);
  float sun = max(dot(n, normalize(vec3(-0.45, 0.75, 0.35))), 0.0);
  float rim = pow(1.0 - max(dot(n, toEye), 0.0), 3.0);
  vec2 cells = vUv * 16.0;
  float grid = max(line(cells.x, 0.5), line(cells.y, 0.5));
  vec3 slate = vec3(0.028, 0.042, 0.062);
  vec3 land = slate * (0.55 + 0.9 * sun) + hue * (0.05 + 0.2 * sun * sun) + hue * rim * 0.3;
  land += hue * (minor * 0.4 + major * 0.85 + halo * 0.13) + vec3(0.45, 0.62, 0.85) * grid * 0.06;
  // Not trained yet: bare blueprint.
  vec3 blank = slate * (0.6 + 0.6 * sun) + vec3(0.3, 0.55, 0.8) * (grid * 0.2 + rim * 0.12);
  land = mix(land, blank, ahead);
  land += hue * exp(-abs(vUv.x - uReveal) * 90.0) * 0.35 * step(uReveal, 1.0);
  vec3 toOrb = uOrb - vWorld;
  float far = dot(toOrb, toOrb);
  land += uGlow * (0.3 + 0.7 * max(dot(n, normalize(toOrb)), 0.0)) * (0.016 / (far + 0.018)) * (0.55 + (minor + grid) * 0.5);
  colour = vec4(land, 1.0);
}`;

/** The drafting table under the landscape. */
export const TABLE_VS = `${COMMON}
out vec2 vAt;
void main() {
  vAt = vec2(gl_VertexID % 2, gl_VertexID / 2) * 6.0 - 3.0;
  gl_Position = uView * vec4(vAt.x, -0.22, vAt.y, 1.0);
}`;
export const TABLE_FS = `${COMMON}
in vec2 vAt;
out vec4 colour;
float line(float x) { return 1.0 - smoothstep(0.0, 1.1, abs(fract(x - 0.5) - 0.5) / fwidth(x)); }
void main() {
  vec2 out2 = max(abs(vAt) - 1.0, 0.0);
  float fade = exp(-dot(out2, out2) * 1.6) * smoothstep(3.0, 1.6, length(vAt));
  float grid = max(line(vAt.x * 4.0), line(vAt.y * 4.0)) * 0.16 + max(line(vAt.x), line(vAt.y)) * 0.12;
  float shade = exp(-length(out2) * 9.0) * 0.1;
  colour = vec4(vec3(0.35, 0.62, 0.9) * (grid + shade) * fade, 0.0);
}`;

/** Round-ended line pieces that keep their width on screen. A piece of no length is a dot. */
export const LINE_VS = `${COMMON}
layout(location = 0) in vec4 aFrom; // u, loss, v, strength
layout(location = 1) in vec4 aTo;
uniform vec2 uScreen;
uniform float uWidth, uFloat;
out vec2 vAt; out float vLength; out float vStrength;
vec4 place(vec4 p) { vec4 c = uView * vec4((p.x - 0.5) * SIDE, lift(p.y) + uFloat, (p.z - 0.5) * SIDE, 1.0); c.z -= 0.004 * c.w; return c; }
void main() {
  vec4 a = place(aFrom), b = place(aTo);
  vec2 pa = a.xy / a.w * uScreen * 0.5, pb = b.xy / b.w * uScreen * 0.5, along = pb - pa;
  vLength = length(along);
  along = vLength > 0.01 ? along / vLength : vec2(1.0, 0.0);
  vec2 side = vec2(-along.y, along.x);
  float end = float(gl_VertexID / 2), edge = float(gl_VertexID % 2) * 2.0 - 1.0, reach = uWidth * 2.0;
  vAt = vec2(end * vLength + (end * 2.0 - 1.0) * reach, edge * reach);
  vStrength = mix(aFrom.w, aTo.w, end);
  vec4 c = end < 0.5 ? a : b;
  c.xy = (pa + along * vAt.x + side * vAt.y) / (uScreen * 0.5) * c.w;
  gl_Position = c;
}`;
export const LINE_FS = `${COMMON}
uniform vec3 uColour;
uniform float uWidth;
in vec2 vAt; in float vLength; in float vStrength;
out vec4 colour;
void main() {
  float away = length(vec2(vAt.x - clamp(vAt.x, 0.0, vLength), vAt.y));
  float core = 1.0 - smoothstep(uWidth * 0.5 - 0.7, uWidth * 0.5 + 0.7, away);
  float glow = exp(-away * away / (uWidth * uWidth) * 1.6) * 0.16;
  colour = vec4((mix(uColour, vec3(1.0), 0.1) * core + uColour * glow) * vStrength, core * 0.6 * vStrength);
}`;

/** The orb: a quad facing the camera, shaded as a ball. Its light rings turn as it rolls. */
export const ORB_VS = `${COMMON}
uniform vec3 uOrb, uRight, uUp;
uniform float uSize;
out vec2 vAt;
void main() {
  vAt = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.0 - 1.0;
  gl_Position = uView * vec4(uOrb + (uRight * vAt.x + uUp * vAt.y) * uSize, 1.0);
}`;
export const ORB_FS = `${COMMON}
uniform vec3 uRight, uUp, uGlow;
uniform mat3 uSpin;
uniform float uHalo;
in vec2 vAt;
out vec4 colour;
void main() {
  float r = length(vAt);
  if (uHalo > 0.0) {
    float glow = exp(-r * r * 5.0) * 0.32 + exp(-r * r * 30.0) * 0.3;
    colour = vec4(uGlow * glow * smoothstep(1.0, 0.6, r) * uHalo, 0.0);
    return;
  }
  float edge = 1.0 - smoothstep(1.0 - fwidth(r) * 1.5, 1.0, r);
  if (edge <= 0.0) discard;
  float z = sqrt(max(0.0, 1.0 - r * r));
  vec3 n = uRight * vAt.x + uUp * vAt.y + cross(uRight, uUp) * z;
  vec3 local = transpose(uSpin) * n;
  float rings = 1.0 - smoothstep(0.05, 0.11, min(abs(local.x), min(abs(local.y), abs(local.z))));
  vec3 body = mix(uGlow, vec3(1.0), 0.45 + 0.4 * z) * (0.62 + 0.38 * max(dot(n, normalize(vec3(-0.45, 0.75, 0.35))), 0.0));
  body = mix(body, uGlow * 0.42, rings * 0.75);
  colour = vec4(body, 1.0) * edge;
}`;
