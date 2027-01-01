import * as THREE from 'three';
import { visual } from '../config/visualConfig';
import type { SceneManager } from '../core/SceneManager';
import type { NebulaInput } from './Nebula';

/**
 * BackgroundHalo — 背景平面（完全复刻参考实现）
 * 深空渐变（左上锚定星云色调）+ 流动的多色有机洗色（青绿 / 蓝宝石 / 紫 / 玫瑰）+ 裂隙局部透镜 + 抗色带抖动。
 * 叠加层加法混合（renderOrder 4）：只输出超出底色的增量，月面圆盘内不绘制。
 */
const BG_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, -0.99, 1.0);
}
`;

const BG_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec2 uRes;
uniform vec2 uAnomPos;
uniform float uAnomStrength;
uniform float uDistortion;
varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
  vec2 uv = vUv;
  vec2 aspect = vec2(uRes.x / max(uRes.y, 1.0), 1.0);

  // 裂隙附近的局部引力透镜
  vec2 d = (uv - uAnomPos) * aspect;
  float dist = length(d);
  float lens = exp(-dist * dist * 58.0) * uAnomStrength * uDistortion * 0.08;
  uv += normalize(d + vec2(0.0001)) * lens;

  // 深空背景渐变（左上锚定星云色调）
  vec3 voidCol = vec3(0.015, 0.024, 0.043);
  vec3 spaceCol = vec3(0.031, 0.051, 0.090);
  vec3 nebCol = vec3(0.056, 0.084, 0.130);
  float tlGlow = smoothstep(1.18, 0.0, length((uv - vec2(0.14, 0.84)) * vec2(1.0, 1.15)));
  float centerDark = smoothstep(0.0, 0.85, length((uv - vec2(0.55, 0.50)) * aspect));
  vec3 col = mix(voidCol, spaceCol, centerDark * 0.65);
  col = mix(col, nebCol, tlGlow * 0.62);

  // 流动的多色有机星云洗色（左上 / 左侧）
  float t = uTime * 0.28;
  vec2 pTeal = vec2(0.09 + sin(t * 0.25) * 0.015, 0.86 + cos(t * 0.22) * 0.012);
  vec2 pSaph = vec2(0.26 + cos(t * 0.20) * 0.015, 0.76 + sin(t * 0.24) * 0.012);
  vec2 pViol = vec2(0.18 + sin(t * 0.18 + 1.4) * 0.016, 0.56 + cos(t * 0.22 + 0.8) * 0.014);
  vec2 pRose = vec2(0.36 + cos(t * 0.22 + 2.1) * 0.014, 0.84 + sin(t * 0.19 + 1.1) * 0.012);
  float breathe = 0.90 + 0.10 * sin(uTime * 0.35);
  float teal = smoothstep(0.95, 0.0, length((uv - pTeal) * vec2(0.86, 1.18)));
  float sapphire = smoothstep(0.88, 0.0, length((uv - pSaph) * vec2(0.92, 1.12)));
  float viol = smoothstep(0.82, 0.0, length((uv - pViol) * vec2(1.08, 1.02)));
  float rose = smoothstep(0.66, 0.0, length((uv - pRose) * vec2(1.12, 1.38)));
  col += vec3(0.020, 0.082, 0.092) * teal * breathe;
  col += vec3(0.026, 0.058, 0.132) * sapphire * breathe;
  col += vec3(0.078, 0.038, 0.118) * viol * (1.0 - 0.06 * sin(uTime * 0.25));
  col += vec3(0.092, 0.042, 0.078) * rose * breathe;

  // 抗色带抖动；输出"超出底色的部分"供叠加层相加（底色本身由 ASCII 后处理提供）
  col += (hash(gl_FragCoord.xy + fract(uTime) * 10.0) - 0.5) * 0.004;
  gl_FragColor = vec4(max(col - voidCol, 0.0), 1.0);
}
`;

export class BackgroundHalo {
  private mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(private sm: SceneManager) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: BG_VERT,
      fragmentShader: BG_FRAG,
      depthTest: false,
      depthWrite: false,
      // 叠加层：以"超出底色的部分"做叠加，不经 ASCII 量化，洗色质感与参考一致
      blending: THREE.AdditiveBlending,
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uRes: { value: new THREE.Vector2(1, 1) },
        uAnomPos: { value: new THREE.Vector2() },
        uAnomStrength: { value: 0.14 },
        uDistortion: { value: 1 },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.sm.overlayScene.add(this.mesh);
  }

  tick(t: number, _introTime: number, input: NebulaInput): void {
    const u = this.mat.uniforms;
    u.uTime.value = t * visual.starfieldSpeed;
    u.uRes.value.set(this.sm.viewW / this.sm.viewH, 1);
    u.uAnomPos.value.copy(input.anomalyUV);
    u.uAnomStrength.value = input.anomalyStrength;
    u.uDistortion.value = visual.distortionStrength;
  }

  dispose(): void {
    this.sm.overlayScene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
