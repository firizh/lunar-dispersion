import * as THREE from 'three';
import { NEBULA_VERT, NEBULA_FRAG } from '../shaders/atmosphere';
import { QUALITY, NEBULA_WRAP, visual } from '../config/visualConfig';
import type { SceneManager } from '../core/SceneManager';

/**
 * 调色（线性化前的 sRGB 0–1）：暗绿 / 灰紫 / 蓝灰 / 青灰
 * + 青绿 #22747d、靛蓝 #2f64a8、灰紫 #6a47a3、翠绿 #28856d、玫瑰洋红 #8a4b7b、暖金微尘 #9c7d56
 */
const PALETTE: [number, number, number][] = [
  [0.16, 0.27, 0.21],
  [0.25, 0.21, 0.31],
  [0.17, 0.22, 0.31],
  [0.22, 0.26, 0.25],
  [0x22 / 255, 0x74 / 255, 0x7d / 255], // 青绿
  [0x2f / 255, 0x64 / 255, 0xa8 / 255], // 靛蓝
  [0x6a / 255, 0x47 / 255, 0xa3 / 255], // 灰紫
  [0x28 / 255, 0x85 / 255, 0x6d / 255], // 翠绿
  [0x8a / 255, 0x4b / 255, 0x7b / 255], // 玫瑰洋红
  [0x9c / 255, 0x7d / 255, 0x56 / 255], // 暖金微尘
];

interface Layer {
  points: THREE.Points;
  mat: THREE.ShaderMaterial;
  flow: boolean;
}

/**
 * Nebula — 双层 GPU 粒子星云
 *  (a) staticNebula 固定星云层：锚定不动的有机粒子，仅微弱鼠标视差 + 低频呼吸微光
 *  (b) nebula 流动星云层：连续卷流式漂移，循环边界扩至视口外（-0.26..1.26），
 *      仅在超出显示范围后淡出回卷 —— 屏幕内部永不消失
 */
export class Nebula {
  private layers: Layer[] = [];

  constructor(private sm: SceneManager) {
    this.build();
  }

  private build(): void {
    this.disposeLayers();
    const W = this.sm.viewW;
    const H = this.sm.viewH;

    // 固定层：左上偏置
    this.layers.push(this.makeLayer(QUALITY.nebulaStatic, false, (rx, ry) => [
      (Math.pow(rx, 1.3) * 1.45 - 1.05) * W,
      (0.72 - Math.pow(ry, 1.9) * 1.35) * H,
    ]));
    // 流动层：在扩展循环区间内分布
    const span = NEBULA_WRAP.max - NEBULA_WRAP.min;
    this.layers.push(this.makeLayer(QUALITY.nebulaFlow, true, (rx, ry) => [
      (NEBULA_WRAP.min + Math.pow(rx, 1.15) * span) * W,
      (NEBULA_WRAP.max - Math.pow(ry, 1.5) * span) * H,
    ]));
  }

  private makeLayer(n: number, flow: boolean, place: (rx: number, ry: number) => [number, number]): Layer {
    const pos = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const seed = new Float32Array(n);
    const shard = new Float32Array(n);
    const color = new Float32Array(n * 3);

    for (let i = 0; i < n; i++) {
      const [x, y] = place(Math.random(), Math.random());
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = -6 + Math.random() * 7.5;

      const isShard = Math.random() < 0.07;
      shard[i] = isShard ? 1 : 0;
      size[i] = isShard ? 1.4 + Math.random() * 1.6 : 0.35 + Math.random() * 1.2;
      seed[i] = Math.random();

      const c = PALETTE[(Math.random() * PALETTE.length) | 0];
      const gain = flow ? 3.4 + Math.random() * 2.4 : 3.2 + Math.random() * 2.6;
      color[i * 3] = c[0] * gain;
      color[i * 3 + 1] = c[1] * gain;
      color[i * 3 + 2] = c[2] * gain;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aShard', new THREE.BufferAttribute(shard, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3));

    const W = this.sm.viewW;
    const H = this.sm.viewH;
    const mat = new THREE.ShaderMaterial({
      vertexShader: NEBULA_VERT,
      fragmentShader: NEBULA_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uParallax: { value: new THREE.Vector2() },
        uTime: { value: 0 },
        uSpeed: { value: 1 },
        uPixelRatio: { value: this.sm.renderer.getPixelRatio() },
        uIntro: { value: 0 },
        uFlow: { value: flow ? 1 : 0 },
        uWrapMin: { value: new THREE.Vector2(NEBULA_WRAP.min * W, NEBULA_WRAP.min * H) },
        uWrapSize: { value: new THREE.Vector2((NEBULA_WRAP.max - NEBULA_WRAP.min) * W, (NEBULA_WRAP.max - NEBULA_WRAP.min) * H) },
        uViewHalf: { value: new THREE.Vector2(W / 2, H / 2) },
        uFadeBand: { value: NEBULA_WRAP.fadeBand * H },
      },
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    this.sm.scene.add(points);
    return { points, mat, flow };
  }

  rebuild(): void {
    this.build();
  }

  tick(t: number, parallax: THREE.Vector2, introTime: number): void {
    const k = THREE.MathUtils.clamp(introTime / 2.4, 0, 1);
    const intro = k * k * (3 - 2 * k);
    for (const l of this.layers) {
      const u = l.mat.uniforms;
      u.uTime.value = t;
      u.uSpeed.value = visual.starfieldSpeed;
      u.uPixelRatio.value = this.sm.renderer.getPixelRatio();
      u.uIntro.value = intro;
      // 固定层仅保留微弱视差
      const f = l.flow ? 1 : 0.35;
      u.uParallax.value.set(parallax.x * this.sm.viewW * 0.05 * f, parallax.y * this.sm.viewH * 0.05 * f);
    }
  }

  private disposeLayers(): void {
    for (const l of this.layers) {
      this.sm.scene.remove(l.points);
      l.points.geometry.dispose();
      l.mat.dispose();
    }
    this.layers = [];
  }

  dispose(): void {
    this.disposeLayers();
  }
}
