import * as THREE from 'three';
import { NEBULA_VERT, NEBULA_FRAG } from '../shaders/atmosphere';
import { QUALITY, visual } from '../config/visualConfig';
import type { SceneManager } from '../core/SceneManager';

/** 调色：暗绿 / 灰紫 / 蓝灰 */
const PALETTE: [number, number, number][] = [
  [0.16, 0.27, 0.21], // 暗绿
  [0.25, 0.21, 0.31], // 灰紫
  [0.17, 0.22, 0.31], // 蓝灰
  [0.22, 0.26, 0.25], // 青灰
];

/**
 * Nebula — GPU 粒子星云
 * 左上密集的有机颗粒分布：远景细密 + 近景少量较大碎片（aShard）。
 * 只做环境氛围，不与月球争夺焦点（低亮度、加法混合）。
 */
export class Nebula {
  points!: THREE.Points;
  private mat!: THREE.ShaderMaterial;

  constructor(private sm: SceneManager) {
    this.build();
  }

  private build(): void {
    if (this.points) {
      this.sm.scene.remove(this.points);
      this.points.geometry.dispose();
      this.mat.dispose();
    }
    const n = QUALITY.nebula;
    const W = this.sm.viewW;
    const H = this.sm.viewH;
    const pos = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const seed = new Float32Array(n);
    const shard = new Float32Array(n);
    const color = new Float32Array(n * 3);

    for (let i = 0; i < n; i++) {
      // x 向左偏置，y 向上偏置（世界系 y 向上 = 屏幕上方）；集中但不均匀
      const rx = Math.random();
      const ry = Math.random();
      const rz = Math.random();
      pos[i * 3] = (Math.pow(rx, 1.3) * 1.45 - 1.05) * W;
      pos[i * 3 + 1] = (0.72 - Math.pow(ry, 1.9) * 1.35) * H;
      pos[i * 3 + 2] = -6 + rz * 7.5;

      const isShard = Math.random() < 0.07;
      shard[i] = isShard ? 1 : 0;
      size[i] = isShard ? 1.4 + Math.random() * 1.6 : 0.35 + Math.random() * 1.2;
      seed[i] = Math.random();

      const c = PALETTE[(Math.random() * PALETTE.length) | 0];
      const gain = 3.2 + Math.random() * 2.6;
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

    this.mat = new THREE.ShaderMaterial({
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
      },
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.sm.scene.add(this.points);
  }

  rebuild(): void {
    this.build();
  }

  tick(t: number, parallax: THREE.Vector2, introTime: number): void {
    const u = this.mat.uniforms;
    u.uTime.value = t;
    u.uSpeed.value = visual.starfieldSpeed;
    u.uPixelRatio.value = this.sm.renderer.getPixelRatio();
    const k = THREE.MathUtils.clamp(introTime / 2.4, 0, 1);
    u.uIntro.value = k * k * (3 - 2 * k);
    u.uParallax.value.set(parallax.x * this.sm.viewW * 0.05, parallax.y * this.sm.viewH * 0.05);
  }

  dispose(): void {
    this.sm.scene.remove(this.points);
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
