import * as THREE from 'three';
import { STAR_VERT, STAR_FRAG } from '../shaders/atmosphere';
import { QUALITY, visual } from '../config/visualConfig';
import type { SceneManager } from '../core/SceneManager';

interface LayerSpec {
  count: number;
  z: [number, number];
  size: [number, number];
  bright: [number, number];
  twinkle: number;
  parallax: number;
  introDelay: number;
}

const LAYERS: LayerSpec[] = [
  // 远景：多、暗、几乎静止
  { count: QUALITY.stars[0], z: [-6, -3.5], size: [1.2, 2.2], bright: [0.3, 0.7], twinkle: 0.05, parallax: 0.06, introDelay: 0.0 },
  // 中景：适量、轻微漂浮、缓慢视差
  { count: QUALITY.stars[1], z: [-2.5, -0.8], size: [1.8, 3.0], bright: [0.5, 1.0], twinkle: 0.2, parallax: 0.18, introDelay: 0.15 },
  // 近景：少、闪烁、对鼠标更敏感
  { count: QUALITY.stars[2], z: [0.3, 2.2], size: [2.6, 4.6], bright: [0.7, 1.2], twinkle: 0.45, parallax: 0.45, introDelay: 0.3 },
];

/**
 * StarField — 三层深度的星点
 * 分布不均匀：70% 随机 + 30% 围绕随机星团聚簇。
 * 进入裂隙时的位置偏移由 ASCII 后处理的引力透镜完成（平滑过渡）。
 */
export class StarField {
  private layers: { points: THREE.Points; mat: THREE.ShaderMaterial; spec: LayerSpec }[] = [];

  constructor(private sm: SceneManager) {
    this.build();
  }

  private build(): void {
    for (const l of this.layers) {
      this.sm.scene.remove(l.points);
      l.points.geometry.dispose();
      l.mat.dispose();
    }
    this.layers = [];
    for (const spec of LAYERS) this.layers.push(this.buildLayer(spec));
  }

  private buildLayer(spec: LayerSpec): { points: THREE.Points; mat: THREE.ShaderMaterial; spec: LayerSpec } {
    const n = spec.count;
    const pos = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const seed = new Float32Array(n);
    const bright = new Float32Array(n);

    const W = this.sm.viewW * 1.5;
    const H = this.sm.viewH * 1.5;
    // 星团中心
    const clusters: THREE.Vector2[] = [];
    for (let i = 0; i < 9; i++) clusters.push(new THREE.Vector2((Math.random() - 0.5) * W, (Math.random() - 0.5) * H));

    for (let i = 0; i < n; i++) {
      let x: number, y: number;
      if (Math.random() < 0.3) {
        const c = clusters[(Math.random() * clusters.length) | 0];
        // 高斯近似聚簇
        const r = (Math.random() + Math.random() + Math.random()) / 3;
        const a = Math.random() * Math.PI * 2;
        const rad = r * W * 0.09;
        x = c.x + Math.cos(a) * rad;
        y = c.y + Math.sin(a) * rad;
      } else {
        x = (Math.random() - 0.5) * W;
        y = (Math.random() - 0.5) * H;
      }
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = spec.z[0] + Math.random() * (spec.z[1] - spec.z[0]);
      size[i] = spec.size[0] + Math.random() * (spec.size[1] - spec.size[0]);
      seed[i] = Math.random();
      bright[i] = spec.bright[0] + Math.random() * (spec.bright[1] - spec.bright[0]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aBright', new THREE.BufferAttribute(bright, 1));

    const mat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uParallax: { value: new THREE.Vector2() },
        uTime: { value: 0 },
        uSpeed: { value: 1 },
        uPixelRatio: { value: this.sm.renderer.getPixelRatio() },
        uIntro: { value: 0 },
        uTwinkle: { value: spec.twinkle },
      },
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    this.sm.scene.add(points);
    return { points, mat, spec };
  }

  rebuild(): void {
    this.build();
  }

  /** @param parallax 阻尼后的视差偏移（NDC 尺度） @param intro 0..1 揭幕进度（秒计的 intro 时间） */
  tick(t: number, parallax: THREE.Vector2, introTime: number): void {
    const speed = visual.starfieldSpeed;
    for (const l of this.layers) {
      const u = l.mat.uniforms;
      u.uTime.value = t;
      u.uSpeed.value = speed;
      // 各层独立缓动揭幕
      const k = THREE.MathUtils.clamp((introTime - l.spec.introDelay) / 1.6, 0, 1);
      u.uIntro.value = k * k * (3 - 2 * k);
      u.uPixelRatio.value = this.sm.renderer.getPixelRatio();
      u.uParallax.value.set(
        parallax.x * l.spec.parallax * this.sm.viewW * 0.1,
        parallax.y * l.spec.parallax * this.sm.viewH * 0.1
      );
    }
  }

  dispose(): void {
    for (const l of this.layers) {
      this.sm.scene.remove(l.points);
      l.points.geometry.dispose();
      l.mat.dispose();
    }
    this.layers = [];
  }
}
