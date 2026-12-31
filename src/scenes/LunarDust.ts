import * as THREE from 'three';
import { DUST_VERT, DUST_FRAG } from '../shaders/atmosphere';
import { QUALITY } from '../config/visualConfig';
import type { SceneManager } from '../core/SceneManager';
import type { Moon } from './Moon';
import type { CharacterMapper } from '../ascii/CharacterMapper';

/** 月尘三色（与参考实现一致）：银白（主）/ 青蓝 / 翠绿 */
const DUST_COLORS: { c: [number, number, number]; w: number }[] = [
  { c: [216 / 255, 226 / 255, 238 / 255], w: 0.6 }, // 银白
  { c: [172 / 255, 232 / 255, 248 / 255], w: 0.22 }, // 青蓝
  { c: [155 / 255, 235 / 255, 204 / 255], w: 0.18 }, // 翠绿
];

/**
 * LunarDust — 月球边缘脱落的 ASCII 字符颗粒
 * 渲染在叠加层（字形锐利，不参与 ASCII 重采样）。
 * 数量：桌面 128 / 移动 72；字符 10.5–16.7px；字符池 = 字符集 + ×、˙；
 * 三色区分 + 发光微晕；逸散弧度与漂浮速度略增。
 */
export class LunarDust {
  private points!: THREE.Points;
  private mat!: THREE.ShaderMaterial;
  private burstT = -1;

  constructor(private sm: SceneManager, private moon: Moon, private mapper: CharacterMapper) {
    const n = QUALITY.dust;
    const seed = new Float32Array(n);
    const angle = new Float32Array(n);
    const speed = new Float32Array(n);
    const size = new Float32Array(n);
    const glyph = new Float32Array(n);
    const color = new Float32Array(n * 3);
    const pos = new Float32Array(n * 3); // 位置在顶点着色器中计算
    for (let i = 0; i < n; i++) {
      seed[i] = Math.random();
      angle[i] = Math.random() * Math.PI * 2;
      speed[i] = 0.04 + Math.random() * 0.05; // 更快的漂浮
      size[i] = Math.random();
      glyph[i] = LunarDust.pickGlyph(mapper);
      // 三色加权
      let r = Math.random();
      let ci = 0;
      for (let k = 0; k < DUST_COLORS.length; k++) {
        if (r < DUST_COLORS[k].w) {
          ci = k;
          break;
        }
        r -= DUST_COLORS[k].w;
      }
      color[i * 3] = DUST_COLORS[ci].c[0];
      color[i * 3 + 1] = DUST_COLORS[ci].c[1];
      color[i * 3 + 2] = DUST_COLORS[ci].c[2];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aAngle', new THREE.BufferAttribute(angle, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aGlyph', new THREE.BufferAttribute(glyph, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3));

    this.mat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uMoonPos: { value: new THREE.Vector3() },
        uMoonR: { value: 1 },
        uPush: { value: new THREE.Vector3() },
        uParallax: { value: new THREE.Vector2() },
        uPixelRatio: { value: 1 },
        uIntro: { value: 0 },
        uBurst: { value: 0 },
        tGlyphs: { value: mapper.dustTexture },
        uGlyphCount: { value: mapper.dustCount },
      },
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.sm.overlayScene.add(this.points);
  }

  /** 字符池：字符集较亮的一半，或逸散字符（×、˙） */
  private static pickGlyph(mapper: CharacterMapper): number {
    if (Math.random() < 0.35) {
      return mapper.chars.length + Math.floor(Math.random() * mapper.DUST_EXTRA.length);
    }
    return Math.min(Math.floor(mapper.chars.length * (0.45 + Math.random() * 0.5)), mapper.chars.length - 1);
  }

  rebuildGlyphs(mapper: CharacterMapper): void {
    this.mat.uniforms.tGlyphs.value = mapper.dustTexture;
    this.mat.uniforms.uGlyphCount.value = mapper.dustCount;
    const g = this.points.geometry.getAttribute('aGlyph') as THREE.BufferAttribute;
    for (let i = 0; i < g.count; i++) g.setX(i, LunarDust.pickGlyph(mapper));
    g.needsUpdate = true;
  }

  /** 月球点击：月尘短暂向外扩散 */
  burst(): void {
    this.burstT = 0;
  }

  /** @param push 流星扰动方向×强度（世界系 xy） */
  tick(t: number, dt: number, parallax: THREE.Vector2, push: THREE.Vector3, introTime: number): void {
    const u = this.mat.uniforms;
    u.uTime.value = t;
    let burst = 0;
    if (this.burstT >= 0) {
      this.burstT += dt;
      if (this.burstT > 1.8) this.burstT = -1;
      else burst = Math.sin((this.burstT / 1.8) * Math.PI);
    }
    u.uBurst.value = burst;
    u.uPixelRatio.value = this.sm.renderer.getPixelRatio();
    u.uMoonPos.value.copy(this.moon.center);
    u.uMoonR.value = this.moon.radius;
    const k = THREE.MathUtils.clamp((introTime - 2.0) / 2.0, 0, 1);
    u.uIntro.value = k * k * (3 - 2 * k);
    u.uParallax.value.set(parallax.x * this.sm.viewW * 0.04, parallax.y * this.sm.viewH * 0.04);
    u.uPush.value.copy(push);
  }

  dispose(): void {
    this.sm.overlayScene.remove(this.points);
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
