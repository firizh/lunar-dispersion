/**
 * shaders/dispersion.ts — 共振态方向性彩光射线（不可见光锥）的六色渐层
 * 艺术表现映射（非物理）：沿光锥横向 u∈[-1,1] → 蓝 → 青 → 翠绿 → 金 → 珊瑚粉 → 紫（硬分带）。
 * 强度使用 pow(sStr, 0.55) 提亮，保证色彩饱和不发灰。
 */
export const DISPERSION_GLSL = /* glsl */ `
/** c = clamp(u * 0.48 + 0.5)：光锥内的通道位置 0..1 */
vec3 ldConeColor(float c) {
  vec3 col = vec3(77.0, 166.0, 255.0) / 255.0;   // BLUE
  col = mix(col, vec3(0.0, 229.0, 255.0) / 255.0, step(0.18, c));    // CYAN
  col = mix(col, vec3(46.0, 255.0, 158.0) / 255.0, step(0.35, c));   // EMERALD
  col = mix(col, vec3(255.0, 209.0, 102.0) / 255.0, step(0.52, c));  // GOLD
  col = mix(col, vec3(255.0, 110.0, 180.0) / 255.0, step(0.69, c));  // CORAL-PINK
  col = mix(col, vec3(179.0, 136.0, 255.0) / 255.0, step(0.85, c));  // VIOLET
  return col;
}

/** 未受光字符的银灰基调（与参考实现一致） */
vec3 ldSilverTone() {
  return vec3(182.0, 196.0, 212.0) / 255.0;
}

/** 共振彩光强度：饱和度提亮 */
float ldConeSat(float sStr) {
  return pow(clamp(sStr, 0.0, 1.0), 0.55);
}
`;
