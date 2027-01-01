import * as THREE from 'three';
import { QUALITY, NEBULA_WRAP, visual } from '../config/visualConfig';
import type { SceneManager } from '../core/SceneManager';

/**
 * Nebula — 双层 GPU 粒子星云（完全复刻参考实现）
 *  - 背景洗色（不在此处，见 BackgroundHalo）
 *  - staticNebula 固定星云层：簇状高斯散布、锚定不动，仅微弱视差 + 低频呼吸 + 裂隙透镜
 *  - nebula 流动星云层：连续卷流漂移，mod(-0.28..1.28) 循环，仅在视口边缘外淡出
 * 坐标：uv（x 右、y 上），顶点着色器直接输出裁剪空间；点尺寸单位 = CSS px。
 */
const STATIC_PALETTE = ['#1d6870', '#275494', '#5a3c8c', '#216e5a', '#78416c', '#876c4a'];
const FLOW_PALETTE = ['#22747d', '#2f64a8', '#6a47a3', '#28856d', '#8a4b7b', '#9c7d56', '#4a8ab8'];
const STATIC_CLUSTERS = [
  { x: 0.11, y: 0.86, rx: 0.23, ry: 0.21, w: 0.32 },
  { x: 0.25, y: 0.74, rx: 0.21, ry: 0.17, w: 0.24 },
  { x: 0.08, y: 0.56, rx: 0.16, ry: 0.25, w: 0.2 },
  { x: 0.36, y: 0.82, rx: 0.18, ry: 0.12, w: 0.14 },
  { x: 0.19, y: 0.36, rx: 0.13, ry: 0.15, w: 0.1 },
];
const FLOW_CLUSTERS = [
  { x: 0.1, y: 0.88, rx: 0.22, ry: 0.2, w: 0.3 },
  { x: 0.24, y: 0.76, rx: 0.2, ry: 0.16, w: 0.25 },
  { x: 0.08, y: 0.58, rx: 0.15, ry: 0.24, w: 0.2 },
  { x: 0.36, y: 0.84, rx: 0.18, ry: 0.12, w: 0.15 },
  { x: 0.18, y: 0.38, rx: 0.12, ry: 0.14, w: 0.1 },
];

/** 裂隙透镜/流动所需的每帧输入 */
export interface NebulaInput {
  /** 指针视差（NDC -1..1） */
  pointer: THREE.Vector2;
  /** 裂隙中心 uv */
  anomalyUV: THREE.Vector2;
  /** 裂隙强度：activeAmount + resonanceAmount * 0.8 */
  anomalyStrength: number;
}

const NEBULA_VERT = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aSeed;
uniform float uTime;
uniform vec2 uRes;
uniform float uDpr;
uniform vec2 uPointer;
uniform vec2 uAnomPos;
uniform float uAnomStrength;
uniform float uDistortion;
uniform float uFlow;      // 0 固定层 / 1 流动层
uniform float uIntro;
uniform vec2 uMoon;
uniform float uMoonR;
uniform float uAspect;
varying vec3 vColor;
varying float vAlpha;
varying float vSeed;
varying vec2 vUvOut;

void main() {
  float depth = position.z;
  vec2 uv = position.xy;

  if (uFlow > 0.5) {
    // 连续卷流式漂移；宽范围流动，粒子完全越过视口边缘后才回卷
    float flowT = uTime * (0.09 + depth * 0.13);
    float swirlX = sin(uv.y * 4.4 + flowT * 1.1 + aSeed * 0.4) * 0.055;
    float swirlY = cos(uv.x * 4.0 - flowT * 0.9 + aSeed * 0.5) * 0.048;
    uv.x = mod(uv.x + flowT * 0.18 + swirlX + 0.28, 1.56) - 0.28;
    uv.y = mod(uv.y - flowT * 0.11 + swirlY + 0.28, 1.56) - 0.28;
    uv += uPointer * (0.006 + depth * 0.018);
  } else {
    // 固定层：仅微弱视差
    uv += uPointer * (0.004 + depth * 0.012);
  }

  // 裂隙附近的局部透镜拉伸
  vec2 aspect = vec2(uRes.x / max(uRes.y, 1.0), 1.0);
  vec2 toA = (uv - uAnomPos) * aspect;
  float distA = length(toA);
  float warp = exp(-distA * distA * mix(40.0, 38.0, uFlow)) * uAnomStrength * uDistortion;
  uv += normalize(toA + vec2(0.0001)) * warp * mix(0.04, 0.045, uFlow);

  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = aSize * uDpr * (1.0 + warp * mix(0.7, 0.9, uFlow));
  vColor = aColor;
  float breath = uFlow > 0.5 ? (0.76 + 0.24 * sin(uTime * 0.65 + aSeed)) : (0.88 + 0.12 * sin(uTime * 0.35 + aSeed));
  float a = uFlow > 0.5 ? (0.20 + depth * 0.36) : (0.16 + depth * 0.28);
  // 仅在视口边缘外淡出（-0.26..1.26），屏幕内部永不消失
  float edgeFade = smoothstep(-0.26, -0.05, uv.x) * smoothstep(1.26, 1.05, uv.x)
                 * smoothstep(-0.26, -0.05, uv.y) * smoothstep(1.26, 1.05, uv.y);
  vAlpha = a * breath * (uFlow > 0.5 ? 1.0 : 1.0) * mix(1.0, edgeFade, uFlow) * uIntro;
  vSeed = aSeed;
}
`;

const NEBULA_FRAG = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying float vAlpha;
varying float vSeed;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  // 略不规则的有机粒子形状
  float angle = atan(p.y, p.x);
  float irr = 1.0 + 0.22 * sin(angle * 3.0 + vSeed) + 0.14 * cos(angle * 5.0 - vSeed * 2.0);
  float d = length(p) * 2.0 * irr;
  if (d > 1.0) discard;
  float soft = pow(1.0 - d, 1.9);
  gl_FragColor = vec4(vColor * 1.95, soft * vAlpha);
}
`;

const NEBULA_FRAG_STATIC = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying float vAlpha;
varying float vSeed;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float angle = atan(p.y, p.x);
  float irr = 1.0 + 0.20 * sin(angle * 3.0 + vSeed) + 0.12 * cos(angle * 5.0 - vSeed * 1.7);
  float d = length(p) * 2.0 * irr;
  if (d > 1.0) discard;
  float soft = pow(1.0 - d, 2.0);
  gl_FragColor = vec4(vColor * 1.75, soft * vAlpha);
}
`;

interface Layer { points: THREE.Points; mat: THREE.ShaderMaterial }

export class Nebula {
  private layers: Layer[] = [];

  constructor(private sm: SceneManager) {
    this.build();
  }

  private build(): void {
    this.disposeLayers();
    this.layers.push(this.makeLayer(QUALITY.nebulaStatic, false, STATIC_PALETTE, STATIC_CLUSTERS));
    this.layers.push(this.makeLayer(QUALITY.nebulaFlow, true, FLOW_PALETTE, FLOW_CLUSTERS));
  }

  private makeLayer(count: number, flow: boolean, paletteHex: string[], clusters: { x: number; y: number; rx: number; ry: number; w: number }[]): Layer {
    const palette = paletteHex.map((h) => new THREE.Color(h));
    const pos = new Float32Array(count * 3);
    const color = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const seed = new Float32Array(count);
    const wsum = clusters.reduce((s, c) => s + c.w, 0);
    for (let i = 0; i < count; i++) {
      // 加权簇
      let r = Math.random() * wsum;
      let cl = clusters[0];
      for (const c of clusters) {
        r -= c.w;
        if (r <= 0) { cl = c; break; }
      }
      // 不规则高斯有机散布
      const u1 = Math.max(0.0001, Math.random());
      const gauss = Math.sqrt(-2.0 * Math.log(u1));
      const ang = Math.random() * Math.PI * 2;
      const jitter = flow ? 0.06 : 0.05;
      pos[i * 3] = cl.x + Math.cos(ang) * gauss * cl.rx * (flow ? 0.45 : 0.44) + (Math.random() - 0.5) * jitter;
      pos[i * 3 + 1] = cl.y + Math.sin(ang) * gauss * cl.ry * (flow ? 0.45 : 0.44) + (Math.random() - 0.5) * (jitter - 0.01);
      const depth = Math.random();
      pos[i * 3 + 2] = depth;

      const c = palette[(Math.random() * palette.length) | 0];
      const dim = (flow ? 0.65 : 0.68) + Math.random() * (flow ? 0.55 : 0.52);
      color[i * 3] = c.r * dim; color[i * 3 + 1] = c.g * dim; color[i * 3 + 2] = c.b * dim;
      // 远层细点；近层偶有较大的不规则碎片
      size[i] = depth > (flow ? 0.82 : 0.84) ? (flow ? 6.5 : 7.5) + Math.random() * (flow ? 14.0 : 14.5) : (flow ? 2.2 : 2.6) + Math.random() * (flow ? 5.8 : 6.0);
      seed[i] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: NEBULA_VERT,
      fragmentShader: flow ? NEBULA_FRAG : NEBULA_FRAG_STATIC,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uRes: { value: new THREE.Vector2(1, 1) },
        uDpr: { value: 1 },
        uPointer: { value: new THREE.Vector2() },
        uAnomPos: { value: new THREE.Vector2() },
        uAnomStrength: { value: 0.14 },
        uDistortion: { value: 1 },
        uFlow: { value: flow ? 1 : 0 },
        uIntro: { value: 0 },
      },
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    // 叠加层：不经过 ASCII 网格量化，保持参考实现中柔糊的光斑质感
    points.renderOrder = flow ? 6 : 5;
    this.sm.overlayScene.add(points);
    return { points, mat };
  }

  rebuild(): void {
    this.build();
  }

  tick(t: number, introTime: number, input: NebulaInput): void {
    const k = THREE.MathUtils.clamp(introTime / 2.4, 0, 1);
    const intro = k * k * (3 - 2 * k);
    const aspect = this.sm.viewW / this.sm.viewH;
    for (const l of this.layers) {
      const u = l.mat.uniforms;
      u.uTime.value = t;
      u.uRes.value.set(aspect, 1);
      u.uDpr.value = this.sm.renderer.getPixelRatio();
      u.uPointer.value.copy(input.pointer);
      u.uAnomPos.value.copy(input.anomalyUV);
      u.uAnomStrength.value = input.anomalyStrength;
      u.uDistortion.value = visual.distortionStrength;
      u.uIntro.value = intro;
    }
  }

  private disposeLayers(): void {
    for (const l of this.layers) {
      this.sm.overlayScene.remove(l.points);
      l.points.geometry.dispose();
      l.mat.dispose();
    }
    this.layers = [];
  }

  dispose(): void {
    this.disposeLayers();
  }
}

export { NEBULA_WRAP };
