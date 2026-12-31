/**
 * shaders/atmosphere.ts — 星点 / 双层星云 / 月尘 / 通用辉光点 / 裂隙边缘 / 顶点圆环提示 / 背景呼吸光晕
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

// ---------------- 星云（GPU 粒子，双层：固定 / 流动） ----------------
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
uniform float uFlow;      // 0 固定星云层 / 1 流动星云层
uniform vec2 uWrapMin;    // 流动层循环边界（世界坐标，视口外 -0.26..1.26）
uniform vec2 uWrapSize;
uniform vec2 uViewHalf;   // 视口半尺寸：屏幕内部永不淡出
uniform float uFadeBand;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec3 p = position;
  float s = aSeed * 6.2831;
  float fade = 1.0;
  float breath = 1.0;
  if (uFlow > 0.5) {
    // 连续卷流式漂移：多频正弦叠加 + 持续单向流动
    float sp = (0.5 + fract(aSeed * 7.0)) * uSpeed;
    p.x += uTime * sp * 0.6 + sin(uTime * 0.11 * uSpeed + s) * 0.9 + sin(uTime * 0.043 * uSpeed + s * 2.3) * 1.5;
    p.y += uTime * sp * 0.3 * sin(aSeed * 19.0) + cos(uTime * 0.09 * uSpeed + s * 1.3) * 0.8 + sin(uTime * 0.031 * uSpeed + s * 3.1) * 1.3;
    p.xy += uParallax * (0.3 + fract(aSeed * 13.0) * 0.6);
    // 在视口外的扩展区间内循环回卷
    p.xy = uWrapMin + mod(p.xy - uWrapMin, uWrapSize);
    vec2 toMin = p.xy - uWrapMin;
    vec2 toMax = uWrapMin + uWrapSize - p.xy;
    float edgeDist = min(min(toMin.x, toMin.y), min(toMax.x, toMax.y));
    vec2 outside = abs(p.xy) - uViewHalf;
    float isOut = step(0.0, max(outside.x, outside.y));
    // 仅在超出显示范围后、接近回卷边界时淡出
    fade = mix(1.0, smoothstep(0.0, uFadeBand, edgeDist), isOut);
  } else {
    // 固定层：锚定不动，仅微弱视差 + 低频呼吸微光
    p.xy += uParallax * (0.3 + fract(aSeed * 13.0) * 1.1);
    breath = 0.72 + 0.28 * sin(uTime * 0.18 * uSpeed + s);
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPixelRatio * (55.0 / -mv.z) * (1.0 + aShard * 1.8);
  vColor = aColor;
  vAlpha = mix(0.75, 0.3, aShard) * uIntro * breath * fade;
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

// ---------------- 背景呼吸光晕（左上角多色，克制亮度） ----------------
export const HALO_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uAspect;
uniform float uIntro;
uniform float uSpeed;
varying vec2 vUv;

vec3 glow(vec2 uv, vec2 c, vec3 col, float r, float t) {
  float d = length((uv - c) * vec2(uAspect, 1.0));
  return col * exp(-d * d / (r * r)) * t;
}

void main() {
  vec2 uv = vUv;
  float t = uTime * uSpeed;
  // 左上角多色呼吸光晕
  vec3 c = vec3(0.0);
  c += glow(uv, vec2(0.16, 0.80), vec3(0.133, 0.455, 0.490), 0.26, 0.55 + 0.45 * sin(t * 0.11));          // 青绿 #22747d
  c += glow(uv, vec2(0.34, 0.64), vec3(0.184, 0.392, 0.659), 0.24, 0.55 + 0.45 * sin(t * 0.14 + 1.7));     // 靛蓝 #2f64a8
  c += glow(uv, vec2(0.10, 0.56), vec3(0.416, 0.280, 0.639), 0.20, 0.55 + 0.45 * sin(t * 0.17 + 3.1));     // 灰紫 #6a47a3
  c += glow(uv, vec2(0.30, 0.92), vec3(0.541, 0.294, 0.482), 0.18, 0.55 + 0.45 * sin(t * 0.13 + 4.2));     // 玫瑰洋红 #8a4b7b
  c += glow(uv, vec2(0.50, 0.80), vec3(0.612, 0.490, 0.337), 0.16, 0.55 + 0.45 * sin(t * 0.19 + 0.6));     // 暖金微尘 #9c7d56
  c += glow(uv, vec2(0.22, 0.98), vec3(0.157, 0.522, 0.427), 0.17, 0.55 + 0.45 * sin(t * 0.16 + 2.4));     // 翠绿 #28856d
  gl_FragColor = vec4(c * 0.14 * uIntro, 1.0);
}
`;

export const HALO_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// ---------------- 月尘（叠加层：真实字形字符颗粒，三色 + 微晕） ----------------
export const DUST_VERT = /* glsl */ `
attribute float aSeed;
attribute float aAngle;
attribute float aSpeed;
attribute float aSize;
attribute float aGlyph;
attribute vec3 aColor;
uniform float uTime;
uniform vec3 uMoonPos;
uniform float uMoonR;
uniform vec3 uPush;     // xy: 方向×强度
uniform vec2 uParallax;
uniform float uPixelRatio;
uniform float uIntro;
uniform float uBurst;   // 月球点击：短暂向外扩散
varying float vAlpha;
varying float vRot;
varying float vGlyph;
varying vec3 vColor;
void main() {
  float t = fract(uTime * aSpeed + aSeed);
  // 逸散弧度更宽，漂浮更快
  float ang = aAngle + t * 0.75 + sin(t * 3.0 + aSeed * 20.0) * 0.12;
  float dist = uMoonR * (1.01 + t * 0.46 + uBurst * 0.3 * sin(t * 3.14159));
  vec3 p = uMoonPos + vec3(cos(ang), sin(ang), 0.0) * dist;
  p.z += 0.6 + fract(aSeed * 5.0) * 0.8;
  p.xy += vec2(sin(t * 9.0 + aSeed * 20.0), cos(t * 7.0 + aSeed * 30.0)) * 0.09;
  p.xy += uParallax * 0.5;
  p.xy += uPush.xy * sin(t * 3.14159); // 流星扰动：沿方向漂移后回归
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // 字符尺寸 10.5–16.7 px
  gl_PointSize = (10.5 + aSize * 6.2) * uPixelRatio;
  vAlpha = sin(t * 3.14159) * 0.85 * uIntro;
  vRot = aSeed * 6.28 + uTime * (aSeed - 0.5) * 1.5;
  vGlyph = aGlyph;
  vColor = aColor;
}
`;

export const DUST_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tGlyphs;
uniform float uGlyphCount;
varying float vAlpha;
varying float vRot;
varying float vGlyph;
varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  vec2 raw = c;
  float ca = cos(vRot), sa = sin(vRot);
  c = mat2(ca, -sa, sa, ca) * c + 0.5;
  float g = 0.0;
  if (c.x >= 0.0 && c.x <= 1.0 && c.y >= 0.0 && c.y <= 1.0) {
    g = texture2D(tGlyphs, vec2((vGlyph + c.x) / uGlyphCount, c.y)).a;
  }
  // 发光微晕（等效 shadowBlur ≈ 7）
  float r = length(raw) * 2.0;
  float halo = exp(-r * r * 7.0) * 0.26;
  float a = g + halo;
  gl_FragColor = vec4(vColor * a * vAlpha, a * vAlpha);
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

// ---------------- 顶点圆环提示（悬停 / 拖动顶点时） ----------------
export const RING_VERT = /* glsl */ `
attribute float aBright;
attribute vec3 aColor;
uniform float uPixelRatio;
varying float vBright;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = 56.0 * uPixelRatio;
  vBright = aBright;
  vColor = aColor;
}
`;

export const RING_FRAG = /* glsl */ `
precision highp float;
varying float vBright;
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float ring = smoothstep(0.80, 0.90, r) * (1.0 - smoothstep(0.96, 1.0, r));
  float a = ring * 0.6 * vBright;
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
