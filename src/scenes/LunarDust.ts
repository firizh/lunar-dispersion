import * as THREE from 'three';
import { DUST_VERT, DUST_FRAG } from '../shaders/atmosphere';
import { QUALITY } from '../config/visualConfig';
import type { SceneManager } from '../core/SceneManager';
import type { Moon } from './Moon';
import type { CharacterMapper } from '../ascii/CharacterMapper';

/**
 * LunarDust — 月球边缘脱落的 ASCII 字符颗粒
 * 渲染在叠加层（保持字形锐利，不参与 ASCII 重采样）。
 * 生命周期：从月缘脱离 → 旋转漂浮 → 透明度降低 → 重生（重新汇入）。
 * 数量克制。
 */
export class LunarDust {
  private points!: THREE.Points;
  private mat!: THREE.ShaderMaterial;

  constructor(private sm: SceneManager, private moon: Moon, mapper: CharacterMapper) {
    const n = QUALITY.dust;
    const seed = new Float32Array(n);
    const angle = new Float32Array(n);
    const speed = new Float32Array(n);
    const size = new Float32Array(n);
    const glyph = new Float32Array(n);
    const pos = new Float32Array(n * 3); // 位置在顶点着色器中计算
    for (let i = 0; i < n; i++) {
      seed[i] = Math.random();
      angle[i] = Math.random() * Math.PI * 2;
      speed[i] = 0.025 + Math.random() * 0.04; // 25–40s 生命周期
      size[i] = 0.5 + Math.random() * 0.9;
      // 只取字符集中较亮的一半（脱离月面的字符）
      glyph[i] = Math.floor(mapper.glyphCount * (0.45 + Math.random() * 0.5));
      glyph[i] = Math.min(glyph[i], mapper.glyphCount - 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aAngle', new THREE.BufferAttribute(angle, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aGlyph', new THREE.BufferAttribute(glyph, 1));

    this.mat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uMoonPos: { value: new THREE.Vector3() },
        uMoonR: { value: 1 },
        uPush: { value: new THREE.Vector3() },
        uParallax: { value: new THREE.Vector2() },
        uPixelRatio: { value: 1 },
        uIntro: { value: 0 },
        uBurst: { value: 0 },
        tGlyphs: { value: mapper.texture },
        uGlyphCount: { value: mapper.glyphCount },
        uColor: { value: new THREE.Color('#c9d4e2') },
      },
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.sm.overlayScene.add(this.points);
  }

  rebuildGlyphs(mapper: CharacterMapper): void {
    this.mat.uniforms.tGlyphs.value = mapper.texture;
    this.mat.uniforms.uGlyphCount.value = mapper.glyphCount;
    const g = this.points.geometry.getAttribute('aGlyph') as THREE.BufferAttribute;
    for (let i = 0; i < g.count; i++) {
      g.setX(i, Math.min(Math.floor(mapper.glyphCount * (0.45 + Math.random() * 0.5)), mapper.glyphCount - 1));
    }
    g.needsUpdate = true;
  }

  private burstT = -1;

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
    void dt;
  }

  dispose(): void {
    this.sm.overlayScene.remove(this.points);
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
