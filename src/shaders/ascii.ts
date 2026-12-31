import { NOISE_GLSL } from './noise';
import { DISTORTION_GLSL } from './distortion';
import { DISPERSION_GLSL } from './dispersion';

/**
 * shaders/ascii.ts — 全屏 ASCII 后处理
 *
 * 职责：
 *  1. 以字符矩阵重采样场景（Canvas 2D 预生成的字形图集）
 *  2. 裂隙内部：局部引力透镜扭曲 + 边缘色差
 *  3. 光束区域：字符 RGB 通道染色（SPECTRUM 模式）
 *  4. 流星扰动：局部字符位置抖动与密度变化
 *  5. 辅助网格（G）
 */
export const ASCII_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const ASCII_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tScene;
uniform sampler2D tGlyphs;
uniform vec2 uRes;
uniform float uCell;
uniform float uGlyphCount;
uniform float uTime;
uniform float uAscii;
uniform float uMode;      // 0 mono / 1 spectrum / 2 density
uniform float uGrid;
uniform float uIntro;
uniform vec3 uBg;

uniform float uDispersion;
uniform float uDistortion;
uniform vec2 uAnomaly;
uniform float uAnomalyR;
uniform float uAnomalyAngle;
uniform float uAnomalyState;

uniform vec2 uBeamA;
uniform vec2 uBeamB;
uniform float uBeamW;
uniform float uBeamLevel;
uniform float uIntensity;

uniform vec2 uMeteor;
uniform float uMeteorInt;

varying vec2 vUv;

${NOISE_GLSL}
${DISTORTION_GLSL}
${DISPERSION_GLSL}

void main() {
  // ASCII 关闭：直出场景
  if (uAscii < 0.5) {
    gl_FragColor = vec4(texture2D(tScene, vUv).rgb * uIntro, 1.0);
    return;
  }

  float aspect = uRes.x / uRes.y;
  vec2 asp = vec2(aspect, 1.0);
  vec2 frag = gl_FragCoord.xy;
  vec2 cell = floor(frag / uCell);
  vec2 sub = fract(frag / uCell);
  vec2 uv = (cell + 0.5) * uCell / uRes;
  vec2 sq = uv * asp;

  // ---- 空间裂隙：局部引力透镜 ----
  vec2 ac = uAnomaly * asp;
  vec2 d = sq - ac;
  float r = max(length(d), 1e-5) / uAnomalyR;
  vec2 sq2 = ldLens(sq, ac, uAnomalyR, uDistortion, uAnomalyState, uAnomalyAngle);
  vec2 suv = sq2 / asp;

  // ---- 流星扰动：字符位置抖动 ----
  vec2 md = sq - uMeteor * asp;
  float mi = uMeteorInt * exp(-dot(md, md) * 90.0);
  if (mi > 0.001) {
    float j1 = ld_hash2(cell + floor(uTime * 12.0));
    float j2 = ld_hash2(cell * 1.7 + floor(uTime * 9.0) + 31.0);
    suv += vec2(j1 - 0.5, j2 - 0.5) * 0.05 * mi;
  }

  // ---- 折射光束几何（aspect 修正空间） ----
  vec2 ba = uBeamA * asp;
  vec2 bb = uBeamB * asp;
  vec2 bseg = bb - ba;
  float bl = max(length(bseg), 1e-4);
  vec2 bn = bseg / bl;
  vec2 bp = sq - ba;
  float bs = dot(bp, bn) / bl;
  float bo = dot(bp, vec2(-bn.y, bn.x));
  float inBeam = step(0.0, bs) * step(bs, 1.0);
  float beamProx = exp(-(bo * bo) / (uBeamW * uBeamW)) * inBeam * uBeamLevel;
  float lat = clamp(bo / uBeamW, -1.0, 1.0);

  // ---- 色散：裂隙边缘 / 光束内 RGB 分离采样 ----
  float edge = ldEdgeProximity(r);
  vec2 pdir = vec2(cos(uAnomalyAngle), sin(uAnomalyAngle));
  float dispAmt = (edge * min(uAnomalyState, 1.0) * 0.6 + beamProx * 0.5) * uDispersion;
  vec2 doff = pdir * dispAmt * (uCell / uRes.y) * 1.2;
  vec3 col;
  col.r = texture2D(tScene, suv + doff).r;
  col.g = texture2D(tScene, suv).g;
  col.b = texture2D(tScene, suv - doff).b;

  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  // 字符映射曲线（分段）：
  //   深空区（lum < 0.3）增益放大 → 星云/星点以 . : ; 等轻字符显现
  //   月面区（≥ 0.3）线性 → 明暗落到尽可能宽的字形范围
  float lumRaw = clamp(lum, 0.0, 1.0);
  float lumM = lumRaw < 0.3 ? pow(lumRaw / 0.3, 0.6) * 0.3 : lumRaw;
  lum = clamp(lumM * (1.0 + 0.25 * mi), 0.0, 1.0); // 扰动：字符密度/亮度短暂变化

  // ---- 亮度 → 字形 ----
  float idx = floor(lum * (uGlyphCount - 1.0) + 0.5);
  vec2 guv = vec2((idx + sub.x) / uGlyphCount, sub.y);
  float glyph = texture2D(tGlyphs, guv).a;
  float a = smoothstep(0.012, 0.05, lum) * uIntro;

  // ---- 字符颜色：保留色相，亮度归一化到映射后的亮度 ----
  vec3 base = lumRaw > 1e-4 ? col * (lum / lumRaw) : vec3(0.0);
  if (uMode < 0.5) {
    base = vec3(lum);
  } else if (uMode > 1.5) {
    vec3 c1 = vec3(0.28, 0.36, 0.5);
    vec3 c2 = vec3(0.84, 0.9, 0.96);
    vec3 c3 = vec3(0.94, 0.79, 0.55);
    base = lum < 0.6 ? mix(c1, c2, lum / 0.6) : mix(c2, c3, (lum - 0.6) / 0.4);
  } else {
    // SPECTRUM：仅被光束照射的字符染色；其余保持黑白灰
    vec3 spec = ldSpectrumColor(lat, lum);
    float tint = clamp(beamProx * 1.6, 0.0, 1.0) * uIntensity;
    base = mix(base, spec, tint);
    base *= 0.85 + 0.35 * tint;
    // 裂隙边缘：轻微色差（紫/蓝）
    float edgeTint = edge * min(uAnomalyState, 1.0) * 0.45;
    vec3 ec = mix(vec3(0.33, 0.78, 1.0), vec3(0.66, 0.54, 1.0), 0.5 + 0.5 * sin(uAnomalyAngle));
    base = mix(base, base * 0.5 + ec * 0.6, edgeTint);
  }

  vec3 final = mix(uBg, base, glyph * a);

  if (uGrid > 0.5) {
    float gb = step(0.955, max(sub.x, sub.y));
    final += vec3(0.18, 0.28, 0.34) * gb * 0.22;
  }
  gl_FragColor = vec4(final, 1.0);
}
`;
