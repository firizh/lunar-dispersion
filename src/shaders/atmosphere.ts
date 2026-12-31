/**
 * shaders/atmosphere.ts — 星点 / 星云 / 月尘 / 通用辉光点 的着色器
 */

// ---------------- 星点（三层不同深度） ----------------
export const STAR_VERT = /* glsl */ `
attribute float aSize;
attribute float aSeed;
attribute float aBright;
uniform vec2 uParallax;
uniform float uTime;
uniform float uSpeed;
uniform float uPixelRatio;
uniform float uIntro;
varying float vSeed;
varying float vBright;
varying float vIntro;
void main() {
  vec3 p = position;
  p.x += sin(uTime * 0.02 * uSpeed + aSeed * 40.0) * 0.1;
  p.y += cos(uTime * 0.016 * uSpeed + aSeed * 70.0) * 0.08;
  // 视差强度随深度（z 越靠近相机越敏感）
  p.xy += uParallax * (0.15 + (position.z + 7.0) * 0.16);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPixelRatio * (15.0 / -mv.z);
  vSeed = aSeed;
  vBright = aBright;
  vIntro = uIntro;
}
`;

export const STAR_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uSpeed;
uniform float uTwinkle;
varying float vSeed;
varying float vBright;
varying float vIntro;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = smoothstep(1.0, 0.15, d);
  a *= a;
  float s = sin(uTime * uSpeed * (0.8 + fract(vSeed * 7.0) * 4.0) + vSeed * 80.0);
  a *= mix(1.0, 0.5 + 0.5 * s, uTwinkle);
  vec3 col = vec3(0.82, 0.88, 1.0);
  gl_FragColor = vec4(col * a * vBright * vIntro, 1.0);
}
`;

// ---------------- 星云（GPU 粒子） ----------------
export const NEBULA_VERT = /* glsl */ `
attribute float aSize;
attribute float aSeed;
attribute float aShard;
attribute vec3 aColor;
uniform vec2 uParallax;
uniform float uTime;
uniform float uSpeed;
uniform float uPixelRatio;
uniform float uIntro;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec3 p = position;
  float s = aSeed * 6.2831;
  // 多频漂移：整体缓慢漂浮，不整体旋转
  p.x += sin(uTime * 0.03 * uSpeed + s) * 0.45 + sin(uTime * 0.011 * uSpeed + s * 2.0) * 0.7;
  p.y += cos(uTime * 0.024 * uSpeed + s * 1.7) * 0.4 + sin(uTime * 0.008 * uSpeed + s * 3.0) * 0.5;
  p.xy += uParallax * (0.3 + fract(aSeed * 13.0) * 1.1);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPixelRatio * (55.0 / -mv.z) * (1.0 + aShard * 1.8);
  vColor = aColor;
  vAlpha = mix(0.75, 0.3, aShard) * uIntro;
}
`;

export const NEBULA_FRAG = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  a = a * a;
  gl_FragColor = vec4(vColor * a * vAlpha, 1.0);
}
`;

// ---------------- 月尘（叠加层：真实字形字符颗粒） ----------------
export const DUST_VERT = /* glsl */ `
attribute float aSeed;
attribute float aAngle;
attribute float aSpeed;
attribute float aSize;
uniform float uSpeed;
attribute float aGlyph;
uniform float uBurst;   // 月球点击：短暂向外扩散
uniform float uTime;
uniform vec3 uMoonPos;
uniform float uMoonR;
uniform vec3 uPush;     // xy: 方向×强度
uniform vec2 uParallax;
uniform float uPixelRatio;
uniform float uIntro;
varying float vAlpha;
varying float vRot;
varying float vGlyph;
void main() {
  float t = fract(uTime * aSpeed + aSeed);
  float ang = aAngle + t * 0.4 + sin(t * 3.0 + aSeed * 20.0) * 0.08;
  float dist = uMoonR * (1.01 + t * 0.42 + uBurst * 0.3 * sin(t * 3.14159));
  vec3 p = uMoonPos + vec3(cos(ang), sin(ang), 0.0) * dist;
  p.z += 0.6 + fract(aSeed * 5.0) * 0.8;
  p.xy += vec2(sin(t * 9.0 + aSeed * 20.0), cos(t * 7.0 + aSeed * 30.0)) * 0.07;
  p.xy += uParallax * 0.5;
  p.xy += uPush.xy * sin(t * 3.14159); // 流星扰动：沿方向漂移后回归
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPixelRatio * (70.0 / -mv.z);
  vAlpha = sin(t * 3.14159) * 0.75 * uIntro;
  vRot = aSeed * 6.28 + uTime * (aSeed - 0.5) * 1.2;
  vGlyph = aGlyph;
}
`;

export const DUST_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tGlyphs;
uniform float uGlyphCount;
uniform vec3 uColor;
varying float vAlpha;
varying float vRot;
varying float vGlyph;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float ca = cos(vRot), sa = sin(vRot);
  c = mat2(ca, -sa, sa, ca) * c + 0.5;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0) discard;
  vec2 guv = vec2((vGlyph + c.x) / uGlyphCount, c.y);
  float g = texture2D(tGlyphs, guv).a;
  gl_FragColor = vec4(uColor, g * vAlpha);
}
`;

// ---------------- 通用辉光点（裂隙顶点 / 流星核心） ----------------
export const GLOW_VERT = /* glsl */ `
attribute float aSize;
attribute float aBright;
attribute vec3 aColor;
uniform float uPixelRatio;
varying float vBright;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPixelRatio * (90.0 / -mv.z);
  vBright = aBright;
  vColor = aColor;
}
`;

export const GLOW_FRAG = /* glsl */ `
precision highp float;
varying float vBright;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float core = smoothstep(0.18, 0.0, d);
  float halo = exp(-d * 5.0) * 0.45;
  float a = (core * 1.3 + halo) * vBright;
  gl_FragColor = vec4(vColor * a, a);
}
`;

// ---------------- 空间裂隙边缘（破碎三角） ----------------
export const ANOMALY_VERT = /* glsl */ `
attribute float aEdge;
attribute vec2 aPerp;
uniform float uTime;
varying float vEdge;
void main() {
  vec3 p = position;
  // 轻微动态形变
  p.xy += aPerp * sin(uTime * 0.7 + position.x * 7.0 + position.y * 5.0) * 0.012;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  vEdge = aEdge;
}
`;

export const ANOMALY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uEdgeCol0;
uniform vec3 uEdgeCol1;
uniform vec3 uEdgeCol2;
uniform float uGlow0;
uniform float uGlow1;
uniform float uGlow2;
uniform float uBase;
uniform float uTime;
uniform float uIntro;
varying float vEdge;
void main() {
  float w0 = 1.0 - step(0.5, abs(vEdge - 0.0));
  float w1 = 1.0 - step(0.5, abs(vEdge - 1.0));
  float w2 = 1.0 - step(0.5, abs(vEdge - 2.0));
  vec3 col = uEdgeCol0 * w0 + uEdgeCol1 * w1 + uEdgeCol2 * w2;
  float glow = uGlow0 * w0 + uGlow1 * w1 + uGlow2 * w2;
  float flick = 0.85 + 0.15 * sin(uTime * 6.0 + vEdge * 2.1 + gl_FragCoord.x * 0.01);
  float a = (uBase + glow * 1.6) * flick * uIntro;
  vec3 baseCol = vec3(0.62, 0.72, 0.86);
  col = mix(baseCol, col, clamp(glow * 1.2, 0.0, 1.0));
  gl_FragColor = vec4(col, a);
}
`;

// ---------------- 折射光束（叠加层，从裂隙指向月球） ----------------
export const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const BEAM_FRAG = /* glsl */ `
precision highp float;
uniform float uLevel;
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  float along = vUv.x;              // 0 裂隙 → 1 月球
  float lat = (vUv.y - 0.5) * 2.0;  // -1..1
  // 通道随距离张开
  float spread = along;
  float r = exp(-pow((lat + 0.45 * spread) * 5.0, 2.0));
  float g = exp(-pow(lat * 5.0, 2.0));
  float b = exp(-pow((lat - 0.45 * spread) * 5.0, 2.0));
  float core = exp(-abs(lat) * 9.0) * (1.0 - spread * 0.7);
  float ends = smoothstep(0.0, 0.06, along) * (1.0 - smoothstep(0.8, 1.0, along));
  float flick = 0.92 + 0.08 * sin(uTime * 9.0 + along * 20.0);
  vec3 col = vec3(1.0, 0.42, 0.36) * r * 0.45
           + vec3(0.27, 0.84, 0.63) * g * 0.5
           + vec3(0.49, 0.62, 1.0) * b * 0.45
           + vec3(0.9, 0.95, 1.0) * core * 0.5;
  float a = (r + g + b) * 0.3 + core * 0.45;
  a *= ends * flick * uLevel * uIntensity;
  gl_FragColor = vec4(col * a, a);
}
`;
