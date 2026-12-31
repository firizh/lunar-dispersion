/**
 * shaders/noise.ts — 共享 GLSL 噪声函数
 */

export const NOISE_GLSL = /* glsl */ `
float ld_hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float ld_hash2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

vec3 ld_hash3(vec3 p) {
  p = vec3(
    dot(p, vec3(127.1, 311.7, 74.7)),
    dot(p, vec3(269.5, 183.3, 246.1)),
    dot(p, vec3(113.5, 271.9, 124.6))
  );
  return fract(sin(p) * 43758.5453123);
}

float ld_noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(ld_hash(i + vec3(0, 0, 0)), ld_hash(i + vec3(1, 0, 0)), f.x),
      mix(ld_hash(i + vec3(0, 1, 0)), ld_hash(i + vec3(1, 1, 0)), f.x),
      f.y
    ),
    mix(
      mix(ld_hash(i + vec3(0, 0, 1)), ld_hash(i + vec3(1, 0, 1)), f.x),
      mix(ld_hash(i + vec3(0, 1, 1)), ld_hash(i + vec3(1, 1, 1)), f.x),
      f.y
    ),
    f.z
  );
}

float ld_fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * ld_noise(p);
    p = p * 2.03 + vec3(11.5, 7.7, 4.9);
    a *= 0.5;
  }
  return v;
}
`;
