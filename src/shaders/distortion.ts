/**
 * shaders/distortion.ts — 空间扭曲（引力透镜）的 GLSL 片段
 * 被 ASCII 后处理着色器引用，作用于局部 UV，而非整幅画面。
 */

/** 裂隙内部的局部 UV 扭曲（透镜 + 轻微旋涡），输入输出均为 aspect 修正坐标 */
export const DISTORTION_GLSL = /* glsl */ `
vec2 ldLens(vec2 sq, vec2 anomalySq, float radiusSq, float strength, float state, float angle) {
  vec2 d = sq - anomalySq;
  float dist = max(length(d), 1e-5);
  float r = dist / radiusSq;
  float lens = exp(-r * r * 2.5);
  vec2 dir = d / dist;
  // 旋涡：以裂隙角为基准的轻微旋转
  float sw = lens * 0.35 * strength * (0.35 + 0.3 * state);
  float ca = cos(sw), sa = sin(sw);
  vec2 rot = vec2(ca * dir.x - sa * dir.y, sa * dir.x + ca * dir.y);
  // 引力透镜：向中心拉拽，边缘平滑过渡到无扭曲
  float pull = 1.0 - lens * 0.22 * strength * (0.35 + 0.3 * state);
  return anomalySq + rot * dist * pull;
}

/** 裂隙边缘接近度（0..1），用于色差与边缘着色 */
float ldEdgeProximity(float r) {
  return exp(-pow((r - 0.9) * 3.0, 2.0));
}
`;
