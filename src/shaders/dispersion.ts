/**
 * shaders/dispersion.ts — 光谱通道映射
 * 艺术表现映射（非物理）：
 *  RED    暖红，亮部突出，存在感强
 *  GREEN  翠绿，中等饱和，对比明显
 *  BLUE   冷蓝，柔和，细节清晰
 *  VIOLET 紫色，用于边缘色差与特殊光学现象
 */
export const DISPERSION_GLSL = /* glsl */ `
vec3 ldSpectrumColor(float lat, float lum) {
  float wR = smoothstep(0.15, 0.8, -lat);
  float wB = smoothstep(0.15, 0.8, lat);
  float wG = exp(-lat * lat * 3.5);
  vec3 c;
  c.r = 1.0 * (0.55 + 0.6 * lum) * wR;
  c.g = 0.84 * (0.5 + 0.9 * pow(lum, 0.8)) * wG;
  c.b = 0.95 * (0.6 + 0.5 * lum) * wB;
  return c + vec3(0.1) * wG;
}
`;
