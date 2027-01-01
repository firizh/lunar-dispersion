import { NOISE_GLSL } from './noise';
import { DISTORTION_GLSL } from './distortion';
import { DISPERSION_GLSL } from './dispersion';

/**
 * shaders/ascii.ts — 全屏 ASCII 后处理
 *
 * 职责：
 *  1. 以字符矩阵重采样场景（Canvas 2D 预生成的字形图集）
 *  2. 裂隙内部：局部引力透镜扭曲 + 边缘 RGB 采样分离
 *  3. 共振态：逐字符与不可见方向性光锥求交，仅相交字符被六色渐层染亮并产生 RGB 重影；
 *     其余字符保持纯净黑白灰（无手动色板）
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
uniform float uMode;      // 0 mono / 1 spectrum（共振光锥）
uniform float uGrid;
uniform float uIntro;
uniform vec3 uBg;

uniform float uDispersion;
uniform float uDistortion;
uniform vec2 uAnomaly;        // 裂隙中心 = 光锥顶点
uniform float uAnomalyR;
uniform float uAnomalyAngle;  // 光锥发射方向（弧度）
uniform float uAnomalyState;

uniform float uResLevel;      // 共振态强度 0..1（仅 RESONANCE 时 > 0）
uniform float uConeSpread;    // 半宽 = along * uConeSpread + uConePx
uniform float uConePx;        // 24px（aspect 修正单位）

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
  float distA = max(length(d), 1e-5);
  float r = distA / uAnomalyR;
  vec2 sq2 = ldLens(sq, ac, uAnomalyR, uDistortion, uAnomalyState, uAnomalyAngle);
  vec2 suv = sq2 / asp;

  // ---- 不可见方向性光锥：逐字符精确求交（由裂隙中心沿 uAnomalyAngle 发射） ----
  vec2 dir = vec2(cos(uAnomalyAngle), sin(uAnomalyAngle));
  vec2 perp = vec2(-dir.y, dir.x);
  float along = dot(d, dir);
  float across = dot(d, perp);
  float halfW = max(along, 0.0) * uConeSpread + uConePx; // along * (0.14 + dispersion * 0.24) + 24px
  float u = across / max(halfW, 1e-5);                      // -1..1 across the invisible prism fan
  float cone = 0.0;
  if (along > 0.0 && abs(u) < 1.18) {
    float coneFalloff = 1.0 - smoothstep(0.25, 1.18, abs(u));  // 锥内软边
    float distFalloff = smoothstep(0.0, uConePx * 2.5, along);  // 近端 60px 渐入
    cone = uResLevel * clamp(coneFalloff * distFalloff, 0.0, 1.0);
  }
  float specChannel = clamp(u * 0.48 + 0.5, 0.0, 1.0);
  float sStr = clamp(cone * 1.15, 0.0, 1.0);

  // ---- 流星扰动：字符位置抖动 ----
  vec2 md = sq - uMeteor * asp;
  float mi = uMeteorInt * exp(-dot(md, md) * 90.0);
  if (mi > 0.001) {
    float j1 = ld_hash2(cell + floor(uTime * 12.0));
    float j2 = ld_hash2(cell * 1.7 + floor(uTime * 9.0) + 31.0);
    suv += vec2(j1 - 0.5, j2 - 0.5) * 0.05 * mi;
  }

  // ---- RGB 采样分离：裂隙边缘色差 + 光锥命中字符的 RGB 色差重影 ----
  float edge = ldEdgeProximity(r);
  float px = uCell / uRes.y;
  vec2 eoff = dir * (edge * min(uAnomalyState, 1.0) * 0.3) * uDispersion * px * 1.2;
  vec2 goff = dir * sStr * uDispersion * px * 2.6; // ≈ 2.6px 重影
  vec3 col;
  col.r = texture2D(tScene, suv + eoff + goff).r;
  col.g = texture2D(tScene, suv).g;
  col.b = texture2D(tScene, suv - eoff - goff).b;

  // ---- 亮度 → 字形（分段：深空增益 / 月面线性） ----
  float lumRaw = clamp(dot(col, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
  float lumM = lumRaw < 0.3 ? pow(lumRaw / 0.3, 0.6) * 0.3 : lumRaw;
  float lum = clamp(lumM * (1.0 + 0.25 * mi), 0.0, 1.0);

  float idx = floor(lum * (uGlyphCount - 1.0) + 0.5);
  vec2 guv = vec2((idx + sub.x) / uGlyphCount, sub.y);
  float glyph = texture2D(tGlyphs, guv).a;
  float a = smoothstep(0.012, 0.05, lum) * uIntro;

  // ---- 字符颜色 ----
  // 默认：保留场景色相（流星/星云），亮度归一化；月面为灰度 → 纯净黑白灰
  vec3 base = lumRaw > 1e-4 ? col * (lum / lumRaw) : vec3(0.0);
  if (uMode < 0.5) {
    base = vec3(lum);
  } else if (sStr > 0.04) {
    // 仅共振态光锥内字符被染亮：lerp(银灰基调, 六色, pow(sStr, 0.55))，饱和不发灰；
    // 未命中字符保持原样（月面=黑白灰，流星尾迹=原有色相）
    float s = ldConeSat(sStr);
    vec3 lit = mix(ldSilverTone() * lum, ldConeColor(specChannel) * (0.55 + 0.6 * lum), s);
    base = mix(base, lit, 0.85 + 0.15 * s);
  }

  // 底色：暗部场景色（星云光斑 / 背景洗色）透出，亮部（月面）保持字符结构
  vec3 sceneTint = col * (1.0 - smoothstep(0.28, 0.65, lumRaw));
  vec3 bg = uBg + sceneTint * 0.85;
  vec3 final = mix(bg, base, glyph * a);

  if (uGrid > 0.5) {
    float gb = step(0.955, max(sub.x, sub.y));
    final += vec3(0.18, 0.28, 0.34) * gb * 0.22;
  }
  gl_FragColor = vec4(final, 1.0);
}
`;
