import { NOISE_GLSL } from './noise';

/**
 * shaders/moon.ts — 月球程序化月面
 * 灰度输出：颜色由 ASCII 后处理按光谱事件施加（颜色作用于字符，而非贴图滤镜）。
 * 特性：海洋(暗区)噪声、陨石坑(沃罗诺伊凹坑)、起伏法线、软明暗交界、轮廓光、点击脉冲、光谱亮度加成。
 */

export const MOON_VERT = /* glsl */ `
varying vec3 vObjPos;
varying vec3 vNormalW;
varying vec3 vViewDir;
varying vec3 vWorldPos;
void main() {
  vObjPos = normalize(position);
  vNormalW = normalize(normalMatrix * normal);
  vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewDir = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

export const MOON_FRAG = /* glsl */ `
precision highp float;
varying vec3 vObjPos;
varying vec3 vNormalW;
varying vec3 vViewDir;
varying vec3 vWorldPos;

uniform float uTime;
uniform float uIntro;
uniform vec3 uBeamDir;   // 世界系：指向空间裂隙
uniform float uBeamLevel; // 兼容保留（= 共振强度）
uniform vec3 uPulseDir;  // 点击方向（物体空间）
uniform float uPulseTime; // 点击后经过秒数；<0 表示无
uniform mat4 uModel;     // 世界矩阵（随自转）

// 不可见方向性彩光射线（共振态）：在月面暗色遮罩内的命中区域铺设克制的彩光晕染
uniform vec3 uRayOrigin;   // 世界系（裂隙中心）
uniform vec2 uRayDir;      // 发射方向（单位向量）
uniform float uConeSpread; // 半宽 = along * uConeSpread + uConePx
uniform float uConePx;     // 世界单位
uniform float uResLevel;

${NOISE_GLSL}

/** 沃罗诺伊 F1 距离 → 陨石坑场 */
float craterField(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float d = 8.0;
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 r = g + ld_hash3(i + g) - f;
    d = min(d, dot(r, r));
  }
  return sqrt(d);
}

/** 月面高度场 */
float moonHeight(vec3 p) {
  float base = ld_fbm(p * 2.2) * 0.6;                 // 大尺度起伏
  float fine = ld_noise(p * 14.0) * 0.12;              // 细颗粒
  float cd = craterField(p * 3.2);                    // 陨石坑
  float bowl = 1.0 - smoothstep(0.18, 0.5, cd);
  float rim = smoothstep(0.3, 0.5, cd) * (1.0 - smoothstep(0.5, 0.78, cd));
  return base + fine - bowl * 0.16 + rim * 0.04;
}

void main() {
  vec3 p = vObjPos * 2.6;
  // 法线：高度场有限差分
  float e = 0.035;
  float h0 = moonHeight(p);
  vec3 tx = normalize(cross(p, vec3(0.0, 1.0, 0.001)));
  vec3 ty = cross(p, tx);
  vec3 nObj = normalize(p * 6.0
    - tx * (moonHeight(normalize(p + tx * e) * 2.6) - h0) / e * 0.05
    - ty * (moonHeight(normalize(p + ty * e) * 2.6) - h0) / e * 0.05);
  // 物体空间法线 → 世界（随自转；fragment 中无 modelMatrix，由 uModel 提供）
  vec3 n = normalize((uModel * vec4(nObj, 0.0)).xyz);
  vec3 l = normalize(vec3(-0.55, 0.62, 0.6));   // 世界系光源：左上前
  float ndl = dot(n, l);
  float ndv = max(dot(n, vViewDir), 0.0);

  // 反照率：暗海 + 细纹（对比度足够大，才能映射到不同 ASCII 字形）
  float maria = smoothstep(0.36, 0.64, ld_fbm(p * 0.9 + 5.0));
  float albedo = 0.95 - 0.42 * maria + ld_noise(p * 9.0) * 0.08;

  // 自然的明暗交界 + 微弱环境光 + 边缘减光
  float diff = smoothstep(-0.12, 0.8, ndl);
  float lum = albedo * (diff * 1.0 + 0.03) * (0.42 + 0.58 * ndv);

  // 轮廓光（克制）
  float rim = pow(1.0 - ndv, 3.5) * 0.22 * smoothstep(-0.2, 0.5, dot(n, normalize(vec3(0.2, 0.3, -0.6))) );
  lum += rim;

  // 光谱照射：朝向裂隙的区域亮度加成（颜色由后处理的字符染色承担）
  float spec = pow(max(dot(n, uBeamDir), 0.0), 3.0) * uBeamLevel;
  lum += spec * 0.3;

  // 共振彩光射线命中区域：克制的晕染（逐片元与光锥求交）
  if (uResLevel > 0.001) {
    vec2 rd = vWorldPos.xy - uRayOrigin.xy;
    float along = dot(rd, uRayDir);
    float halfW = max(along, 0.0) * uConeSpread + uConePx;
    float lat = abs(dot(rd, vec2(-uRayDir.y, uRayDir.x)));
    float hit = uResLevel * step(0.0, along) * (1.0 - smoothstep(0.6, 1.0, lat / halfW));
    lum += hit * 0.12;
  }

  // 点击脉冲：从点击点扩散的环形波
  if (uPulseTime > 0.0 && uPulseTime < 2.2) {
    float ang = acos(clamp(dot(vObjPos, uPulseDir), -1.0, 1.0));
    float radius = uPulseTime * 1.6;
    float ring = exp(-pow((ang - radius) * 7.0, 2.0)) * (1.0 - uPulseTime / 2.2);
    lum += ring * 0.35;
    lum -= exp(-pow((ang - radius + 0.12) * 9.0, 2.0)) * (1.0 - uPulseTime / 2.2) * 0.18;
  }

  lum *= uIntro;
  gl_FragColor = vec4(vec3(clamp(lum, 0.0, 1.0)), 1.0);
}
`;
