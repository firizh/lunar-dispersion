import * as THREE from 'three';
import { events } from '../core/EventManager';
import { ENV, visual, COLORS } from '../config/visualConfig';
import type { SceneManager } from '../core/SceneManager';

/** 参考实现的流星色组（按 t*10 循环取色） */
const COLOR_SETS = [
  [new THREE.Color(COLORS.cyan), new THREE.Color(COLORS.emerald), new THREE.Color(COLORS.gold)],
  [new THREE.Color(COLORS.electricBlue), new THREE.Color(COLORS.cyan), new THREE.Color(COLORS.violet)],
  [new THREE.Color(COLORS.emerald), new THREE.Color(COLORS.cyan), new THREE.Color(COLORS.gold)],
];
const GHOST_COLORS = [new THREE.Color(COLORS.electricBlue), new THREE.Color(COLORS.emerald), new THREE.Color(COLORS.anomalyViolet)];

const MAX_TRAIL = 256;
const MAX_GHOST = 96;
const MAX_PART = 512;

const RIBBON_VERT = /* glsl */ `
attribute float aA;
attribute vec3 aColor;
varying float vA;
varying vec3 vColor;
void main() {
  vA = aA;
  vColor = aColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const RIBBON_FRAG = /* glsl */ `
precision highp float;
varying float vA;
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor * vA * 1.15, vA);
}
`;

/** 头部：白色核心 → colors[0] → 透明，半径 16px */
const HEAD_VERT = /* glsl */ `
uniform float uSize;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize;
}
`;
const HEAD_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float a = (1.0 - smoothstep(0.28, 1.0, r)) * 0.62 + (1.0 - smoothstep(0.0, 0.28, r)) * 0.33;
  vec3 col = mix(uColor, vec3(1.0), 1.0 - smoothstep(0.0, 0.28, r));
  gl_FragColor = vec4(col * a, a);
}
`;

/** 坍缩粒子：实心圆或 ASCII 字符（35% 概率） */
const PART_VERT = /* glsl */ `
attribute float aSize;
attribute float aBright;
attribute float aGlyph;
attribute vec3 aColor;
uniform float uPixelRatio;
varying float vA;
varying float vGlyph;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aGlyph >= 0.0 ? 10.0 * uPixelRatio : aSize * 2.0 * uPixelRatio;
  vA = aBright;
  vGlyph = aGlyph;
  vColor = aColor;
}
`;
const PART_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tGlyphs;
uniform float uGlyphCount;
varying float vA;
varying float vGlyph;
varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord;
  if (vGlyph >= 0.0) {
    float g = texture2D(tGlyphs, vec2((vGlyph + c.x) / uGlyphCount, c.y)).a;
    gl_FragColor = vec4(vColor * g * vA, g * vA);
    return;
  }
  float d = length(c - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = (1.0 - smoothstep(0.75, 1.0, d)) * vA;
  gl_FragColor = vec4(vColor * a, a);
}
`;

interface TrailPoint { x: number; y: number; life: number; color: THREE.Color; shifted: boolean }
interface Ghost { x: number; y: number; ang: number; len: number; color: THREE.Color; life: number }
interface CollapsePart { x: number; y: number; vx: number; vy: number; tx: number; ty: number; color: THREE.Color; size: number; phase: 'converge' | 'burst'; timer: number; glyph: number }
type MeteorState = 'idle' | 'flying' | 'collapse';
interface Path { p0: THREE.Vector2; p1: THREE.Vector2; p2: THREE.Vector2 }

function bez(p: Path, t: number): THREE.Vector2 {
  const u = 1 - t;
  return new THREE.Vector2(
    u * u * p.p0.x + 2 * u * t * p.p1.x + t * t * p.p2.x,
    u * u * p.p0.y + 2 * u * t * p.p1.y + t * t * p.p2.y
  );
}

/**
 * Meteor — 流星（完全复刻参考实现）
 *  - 采样折线尾迹：三色循环、透明度 life×frac×0.78、线宽 max(0.7, frac×2.6)px、穿越裂隙时色差抖动
 *  - 近裂隙每 0.065s 生成三条运动对齐的色差残影（电光蓝/翠绿/紫）
 *  - 头部 16px 径向辉光（白核 → 主色）
 *  - METEOR COLLAPSE：定格 0.42s，尾迹颗粒汇聚裂隙后迸发，35% 为 ASCII 字符
 *  - 销毁：t ≥ 1.38，或头部越过画面 180px 且尾迹基本消散（≤ 2 点）
 */
export class Meteor {
  state: MeteorState = 'idle';
  private path: Path = { p0: new THREE.Vector2(), p1: new THREE.Vector2(), p2: new THREE.Vector2() };
  private t = 0;
  private speed = 0.3;
  private tailLength = 0.2;
  private colors = COLOR_SETS[0];
  private trail: TrailPoint[] = [];
  private ghosts: Ghost[] = [];
  private parts: CollapsePart[] = [];
  private freezeTimer = 0;
  private crossCooldown = 0;
  private proximity = 0;

  headWorld = new THREE.Vector3(0, 0, -10);
  headUV = new THREE.Vector2(-10, -10);

  // 几何
  private ribbon: THREE.Mesh;
  private ribbonGeo: THREE.BufferGeometry;
  private ghostMesh: THREE.Mesh;
  private ghostGeo: THREE.BufferGeometry;
  private head: THREE.Points;
  private headMat: THREE.ShaderMaterial;
  private partPoints: THREE.Points;
  private partGeo: THREE.BufferGeometry;

  constructor(private sm: SceneManager, glyphTex: THREE.Texture, private glyphCount: number) {
    // 尾迹丝带
    this.ribbonGeo = new THREE.BufferGeometry();
    const rp = new Float32Array(MAX_TRAIL * 2 * 3);
    const rc = new Float32Array(MAX_TRAIL * 2 * 3);
    const ra = new Float32Array(MAX_TRAIL * 2);
    const ri: number[] = [];
    for (let j = 0; j < MAX_TRAIL - 1; j++) {
      const a = j * 2, b = a + 1, c = a + 2, d = a + 3;
      ri.push(a, c, b, c, d, b);
    }
    this.ribbonGeo.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    this.ribbonGeo.setAttribute('aColor', new THREE.BufferAttribute(rc, 3));
    this.ribbonGeo.setAttribute('aA', new THREE.BufferAttribute(ra, 1));
    this.ribbonGeo.setIndex(ri);
    this.ribbon = new THREE.Mesh(this.ribbonGeo, new THREE.ShaderMaterial({
      vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    this.ribbon.frustumCulled = false;
    this.ribbon.visible = false;
    this.ribbon.renderOrder = 20;
    sm.overlayScene.add(this.ribbon);

    // 色差残影（渐变四边形）
    this.ghostGeo = new THREE.BufferGeometry();
    const gi: number[] = [];
    for (let g = 0; g < MAX_GHOST; g++) {
      const a = g * 4;
      gi.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
    }
    this.ghostGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_GHOST * 4 * 3), 3));
    this.ghostGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(MAX_GHOST * 4 * 3), 3));
    this.ghostGeo.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(MAX_GHOST * 4), 1));
    this.ghostGeo.setIndex(gi);
    this.ghostMesh = new THREE.Mesh(this.ghostGeo, new THREE.ShaderMaterial({
      vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    this.ghostMesh.frustumCulled = false;
    this.ghostMesh.visible = false;
    this.ghostMesh.renderOrder = 21;
    sm.overlayScene.add(this.ghostMesh);

    // 头部辉光
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    this.headMat = new THREE.ShaderMaterial({
      vertexShader: HEAD_VERT, fragmentShader: HEAD_FRAG, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uSize: { value: 32 }, uColor: { value: new THREE.Color() } },
    });
    this.head = new THREE.Points(hg, this.headMat);
    this.head.frustumCulled = false;
    this.head.visible = false;
    this.head.renderOrder = 22;
    sm.overlayScene.add(this.head);

    // 坍缩粒子
    this.partGeo = new THREE.BufferGeometry();
    this.partGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PART * 3), 3));
    this.partGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(MAX_PART * 3), 3));
    this.partGeo.setAttribute('aBright', new THREE.BufferAttribute(new Float32Array(MAX_PART), 1));
    this.partGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(MAX_PART), 1));
    this.partGeo.setAttribute('aGlyph', new THREE.BufferAttribute(new Float32Array(MAX_PART), 1));
    this.partPoints = new THREE.Points(this.partGeo, new THREE.ShaderMaterial({
      vertexShader: PART_VERT, fragmentShader: PART_FRAG, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uPixelRatio: { value: 1 }, tGlyphs: { value: glyphTex }, uGlyphCount: { value: glyphCount } },
    }));
    this.partPoints.frustumCulled = false;
    this.partPoints.visible = false;
    this.partPoints.renderOrder = 23;
    sm.overlayScene.add(this.partPoints);
  }

  /** 世界单位 ↔ CSS px */
  private get k(): number {
    return this.sm.viewH / Math.max(1, window.innerHeight);
  }
  private px(x: number): number {
    return x * this.k;
  }

  get active(): boolean {
    return this.state !== 'idle';
  }

  get hasParticles(): boolean {
    return this.parts.length > 0;
  }

  /** 只读状态（验证用）。坐标为屏幕 px（y 向下） */
  info(): Record<string, unknown> {
    const k = this.k;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const px = (v: THREE.Vector2) => [Math.round(v.x / k + W / 2), Math.round(H / 2 - v.y / k)];
    return {
      state: this.state,
      progress: +this.t.toFixed(3),
      trailLen: this.trail.length,
      ghosts: this.ghosts.length,
      particles: this.parts.length,
      head: px(new THREE.Vector2(this.headWorld.x, this.headWorld.y)),
      bounds: { w: W, h: H, margin: 180 },
      p0: px(this.path.p0),
      p2: px(this.path.p2),
    };
  }

  /** 随机弧形轨迹：起点在左上视口外，掠过裂隙附近，终点在右下视口外 */
  spawn(t: number, _colorGold: boolean, anomalyWorld?: THREE.Vector3): void {
    const W = this.sm.viewW;
    const H = this.sm.viewH;
    // 参考坐标为"屏幕像素自左起算 / 自顶起算"，这里换算到世界系（原点在屏幕中心，y 向上）
    const fromLeft = Math.random() < 0.78;
    const r = Math.random;
    const p0 = fromLeft
      ? new THREE.Vector2(-W * (0.12 + r() * 0.14) - W / 2, H / 2 + H * 0.14 - r() * H * 0.28)
      : new THREE.Vector2(W * (0.18 + r() * 0.42) - W / 2, H / 2 + H * 0.16);
    const aimBias = 0.45 + r() * 0.4;
    const ax = anomalyWorld ? anomalyWorld.x : 0;
    const ay = anomalyWorld ? anomalyWorld.y : H * 0.16;
    const p1 = new THREE.Vector2(
      THREE.MathUtils.lerp(W * 0.45 - W / 2, ax, aimBias) + (r() - 0.5) * W * 0.14,
      THREE.MathUtils.lerp(H / 2 - H * 0.35, ay, aimBias) + (r() - 0.5) * H * 0.10
    );
    const p2 = new THREE.Vector2(W * (1.16 + r() * 0.22) - W / 2, H / 2 - H * (0.52 + r() * 0.68));
    this.path.p0.copy(p0);
    this.path.p1.copy(p1);
    this.path.p2.copy(p2);
    this.t = 0;
    this.speed = 0.24 + r() * 0.16;
    this.tailLength = 0.16 + r() * 0.12;
    this.colors = COLOR_SETS[Math.floor(r() * COLOR_SETS.length)];
    this.trail = [];
    this.ghosts = [];
    this.freezeTimer = 0;
    this.crossCooldown = 0;
    this.proximity = 0;
    this.state = 'flying';
    this.head.visible = true;
    this.headMat.uniforms.uColor.value.copy(this.colors[0]);
    this.updateHead(0);
    events.emit('meteor:spawn', { id: 0 });
    void t;
  }

  /** 触发 METEOR COLLAPSE 彩蛋 */
  collapse(anomalyPos: THREE.Vector3): void {
    if (this.state !== 'flying') return;
    this.state = 'collapse';
    this.freezeTimer = 0.42;
    const k = this.k;
    // 尾迹颗粒脱离轨迹，汇聚裂隙
    for (const tp of this.trail) {
      this.parts.push({
        x: tp.x, y: tp.y,
        vx: (Math.random() - 0.5) * 35 * k, vy: (Math.random() - 0.5) * 35 * k,
        tx: anomalyPos.x + (Math.random() - 0.5) * 16 * k,
        ty: anomalyPos.y + (Math.random() - 0.5) * 16 * k,
        color: tp.color, size: 1.5 + Math.random() * 2.5,
        phase: 'converge', timer: 0,
        glyph: Math.random() < 0.35 ? Math.floor(this.glyphCount * (0.5 + Math.random() * 0.45)) : -1,
      });
    }
    if (this.parts.length > MAX_PART) this.parts.splice(0, this.parts.length - MAX_PART);
    this.partPoints.visible = true;
    this.ghosts = [];
    events.emit('meteor:collapse', { id: 0 });
  }

  /** 点击命中：头部附近 */
  hitTest(pointerUV: THREE.Vector2): boolean {
    if (this.state !== 'flying') return false;
    const dx = (pointerUV.x - this.headUV.x) * this.sm.aspect;
    const dy = pointerUV.y - this.headUV.y;
    return Math.hypot(dx, dy) < 0.04;
  }

  private updateHead(t: number): void {
    const h = bez(this.path, t);
    this.headWorld.set(h.x, h.y, 0.9);
    this.headUV = this.sm.worldToUV(this.headWorld);
    const pos = this.head.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, h.x, h.y, 0.9);
    pos.needsUpdate = true;
  }

  /**
   * @returns 月球扰动强度、裂隙接近度、月尘推力方向
   */
  tick(dt: number, t: number, anomalyWorld: THREE.Vector3, anomalyRadius: number, moonUV: THREE.Vector2, moonRadiusSq: number, _introTime: number): { moonDisturb: number; proximity: number; push: THREE.Vector3 } {
    const k = this.k;
    const dpr = this.sm.renderer.getPixelRatio();
    this.headMat.uniforms.uSize.value = 32 * dpr;
    (this.partPoints.material as THREE.ShaderMaterial).uniforms.uPixelRatio.value = dpr;

    // 坍缩粒子（流星本体消失后仍继续更新）
    this.updateParticles(dt, k);

    let moonDisturb = 0;
    const push = new THREE.Vector3();
    if (!this.active) {
      this.proximity += (0 - this.proximity) * (1 - Math.exp(-dt * 6));
      return { moonDisturb, proximity: this.proximity, push };
    }

    if (this.state === 'flying') {
      this.t += this.speed * dt;
    } else {
      this.freezeTimer -= dt;
      if (this.freezeTimer <= 0) {
        this.deactivate();
        return { moonDisturb: 0, proximity: 0, push };
      }
    }

    this.updateHead(Math.min(this.t, 1.15));
    const head = new THREE.Vector2(this.headWorld.x, this.headWorld.y);

    // 销毁条件（屏幕 px，y 向下）：t ≥ 1.38，或（轨迹后半程）头部越过画面 180px 且尾迹基本消散。
    // 注：参考实现在入场瞬间即判定，左侧入场流星（起点 x < -180px）会被立即销毁；此处仅在 t > 0.5 后启用越界判定。
    if (this.state === 'flying' && this.t > 0.5) {
      const W = window.innerWidth;
      const H = window.innerHeight;
      const hx = head.x / k + W / 2;
      const hy = H / 2 - head.y / k;
      const pastBounds = hx > W + 180 || hx < -180 || hy > H + 180;
      if (this.t >= 1.38 || (pastBounds && this.trail.length <= 2)) {
        this.deactivate();
        return { moonDisturb: 0, proximity: 0, push };
      }
    }

    const distToAnom = head.distanceTo(new THREE.Vector2(anomalyWorld.x, anomalyWorld.y));
    const nearAnom = distToAnom < anomalyRadius * 1.45;
    this.proximity += ((nearAnom ? 1 : 0) - this.proximity) * (1 - Math.exp(-dt * 6));

    // 尾迹采样
    if (this.state === 'flying') {
      const colPick = this.colors[Math.floor((this.t * 10) % this.colors.length)];
      this.trail.push({ x: head.x, y: head.y, life: 1.0, color: colPick, shifted: nearAnom });
      if (this.trail.length > MAX_TRAIL) this.trail.shift();
    }
    const decay = (1.25 / (this.tailLength * 4.5)) * dt;
    for (let i = this.trail.length - 1; i >= 0; i--) {
      const tp = this.trail[i];
      if (this.state === 'flying') tp.life -= decay;
      if (tp.life <= 0) this.trail.splice(i, 1);
    }
    this.rebuildRibbon(k, t);

    // 近裂隙：运动对齐的色差残影
    if (nearAnom && this.state === 'flying') {
      this.crossCooldown -= dt;
      if (this.crossCooldown <= 0) {
        const prev = bez(this.path, Math.max(0, this.t - 0.02));
        const vx = head.x - prev.x, vy = head.y - prev.y;
        const vlen = Math.hypot(vx, vy) || 1;
        const nx = -vy / vlen, ny = vx / vlen;
        for (let g = 0; g < 3; g++) {
          const off = (g - 1) * this.px(8 + visual.dispersion * 10);
          this.ghosts.push({
            x: head.x + nx * off - (vx / vlen) * this.px(g * 7),
            y: head.y + ny * off - (vy / vlen) * this.px(g * 7),
            ang: Math.atan2(vy, vx),
            len: this.px(28 + visual.dispersion * 22),
            color: GHOST_COLORS[g], life: 1.0,
          });
        }
        this.crossCooldown = 0.065;
      }
    }
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      this.ghosts[i].life -= dt * 1.45;
      if (this.ghosts[i].life <= 0) this.ghosts.splice(i, 1);
    }
    this.rebuildGhosts();

    // 月球扰动与月尘推力
    const mdx = (this.headUV.x - moonUV.x) * this.sm.aspect;
    const mdy = this.headUV.y - moonUV.y;
    const md = Math.hypot(mdx, mdy);
    const fall = 1 - THREE.MathUtils.clamp((md - moonRadiusSq * 0.8) / (moonRadiusSq * 0.9), 0, 1);
    moonDisturb = fall * (this.state === 'collapse' ? 0.5 : 1);
    if (fall > 0) {
      const dirv = this.path.p2.clone().sub(this.path.p0).normalize();
      push.set(dirv.x, dirv.y, 0).multiplyScalar(fall * 0.35);
    }
    return { moonDisturb, proximity: this.proximity, push };
  }

  /** 尾迹丝带：宽度 max(0.7, frac×2.6)px，透明度 life×frac×0.78；穿越裂隙时抖动 */
  private rebuildRibbon(k: number, t: number): void {
    const n = this.trail.length;
    const pos = this.ribbonGeo.getAttribute('position') as THREE.BufferAttribute;
    const col = this.ribbonGeo.getAttribute('aColor') as THREE.BufferAttribute;
    const al = this.ribbonGeo.getAttribute('aA') as THREE.BufferAttribute;
    for (let j = 0; j < n; j++) {
      const p = this.trail[j];
      const prev = this.trail[Math.max(j - 1, 0)];
      const next = this.trail[Math.min(j + 1, n - 1)];
      let dx = next.x - prev.x, dy = next.y - prev.y;
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l, ny = dx / l;
      const frac = n > 1 ? j / (n - 1) : 1;
      let x = p.x, y = p.y;
      if (p.shifted) {
        const off = Math.sin(j * 0.9 + t * 12) * 3.5 * visual.distortionStrength * k;
        x += off; y += off * 0.6;
      }
      const w = Math.max(0.7, frac * 2.6) * k * 0.5;
      pos.setXYZ(j * 2, x + nx * w, y + ny * w, 0.9);
      pos.setXYZ(j * 2 + 1, x - nx * w, y - ny * w, 0.9);
      const a = THREE.MathUtils.clamp(p.life * frac * 0.78, 0, 0.85);
      col.setXYZ(j * 2, p.color.r, p.color.g, p.color.b);
      col.setXYZ(j * 2 + 1, p.color.r, p.color.g, p.color.b);
      al.setX(j * 2, a);
      al.setX(j * 2 + 1, a);
    }
    pos.needsUpdate = true; col.needsUpdate = true; al.needsUpdate = true;
    this.ribbonGeo.setDrawRange(0, Math.max(0, (n - 1)) * 6);
    this.ribbon.visible = n >= 2;
  }

  /** 残影：沿运动方向的渐变细线（尾端 0 → 头端 life×0.62） */
  private rebuildGhosts(): void {
    const k = this.k;
    const pos = this.ghostGeo.getAttribute('position') as THREE.BufferAttribute;
    const col = this.ghostGeo.getAttribute('aColor') as THREE.BufferAttribute;
    const al = this.ghostGeo.getAttribute('aA') as THREE.BufferAttribute;
    const n = Math.min(this.ghosts.length, MAX_GHOST);
    for (let g = 0; g < n; g++) {
      const im = this.ghosts[g];
      const dx = Math.cos(im.ang) * im.len, dy = Math.sin(im.ang) * im.len;
      const nx = -Math.sin(im.ang) * 0.8 * k, ny = Math.cos(im.ang) * 0.8 * k;
      const tx = im.x - dx, ty = im.y - dy;
      const a = im.life * 0.62;
      pos.setXYZ(g * 4, tx + nx, ty + ny, 0.9); al.setX(g * 4, 0);
      pos.setXYZ(g * 4 + 1, tx - nx, ty - ny, 0.9); al.setX(g * 4 + 1, 0);
      pos.setXYZ(g * 4 + 2, im.x + nx, im.y + ny, 0.9); al.setX(g * 4 + 2, a);
      pos.setXYZ(g * 4 + 3, im.x - nx, im.y - ny, 0.9); al.setX(g * 4 + 3, a);
      for (let q = 0; q < 4; q++) col.setXYZ(g * 4 + q, im.color.r, im.color.g, im.color.b);
    }
    pos.needsUpdate = true; col.needsUpdate = true; al.needsUpdate = true;
    this.ghostGeo.setDrawRange(0, n * 6);
    this.ghostMesh.visible = n > 0;
  }

  /** 坍缩粒子：汇聚（lerp 4.2）→ 迈出 12px 或 0.9s 后迸发（45–190 px/s，阻尼 0.97/帧），2.2s 后消失 */
  private updateParticles(dt: number, k: number): void {
    const n = Math.min(this.parts.length, MAX_PART);
    if (this.parts.length === 0) {
      this.partPoints.visible = false;
      return;
    }
    const pos = this.partGeo.getAttribute('position') as THREE.BufferAttribute;
    const col = this.partGeo.getAttribute('aColor') as THREE.BufferAttribute;
    const br = this.partGeo.getAttribute('aBright') as THREE.BufferAttribute;
    const sz = this.partGeo.getAttribute('aSize') as THREE.BufferAttribute;
    const gl = this.partGeo.getAttribute('aGlyph') as THREE.BufferAttribute;
    const kc = 1 - Math.exp(-dt * 4.2);
    const damp = Math.exp(-dt * 1.86);
    let w = 0;
    for (let i = 0; i < n; i++) {
      const cp = this.parts[i];
      cp.timer += dt;
      if (cp.phase === 'converge') {
        cp.x += (cp.tx - cp.x) * kc;
        cp.y += (cp.ty - cp.y) * kc;
        if (Math.hypot(cp.tx - cp.x, cp.ty - cp.y) < 12 * k || cp.timer > 0.9) {
          cp.phase = 'burst';
          const ang = Math.random() * Math.PI * 2;
          const spd = (45 + Math.random() * 145) * k;
          cp.vx = Math.cos(ang) * spd;
          cp.vy = Math.sin(ang) * spd;
          cp.timer = 0;
        }
      } else {
        cp.x += cp.vx * dt;
        cp.y += cp.vy * dt;
        cp.vx *= damp;
        cp.vy *= damp;
      }
      const alpha = cp.phase === 'converge' ? 0.9 : THREE.MathUtils.clamp(1 - cp.timer / 2.2, 0, 1);
      if (cp.phase === 'burst' && cp.timer > 2.2) continue;
      pos.setXYZ(w, cp.x, cp.y, 0.9);
      col.setXYZ(w, cp.color.r, cp.color.g, cp.color.b);
      br.setX(w, alpha);
      sz.setX(w, cp.size);
      gl.setX(w, cp.glyph);
      w++;
    }
    this.parts = this.parts.filter((cp) => !(cp.phase === 'burst' && cp.timer > 2.2));
    pos.needsUpdate = true; col.needsUpdate = true; br.needsUpdate = true; sz.needsUpdate = true; gl.needsUpdate = true;
    this.partGeo.setDrawRange(0, w);
    this.partPoints.visible = w > 0;
  }

  private deactivate(): void {
    this.state = 'idle';
    this.head.visible = false;
    this.ribbon.visible = false;
    this.ghostMesh.visible = false;
    this.ghosts = [];
    this.trail = [];
    events.emit('meteor:gone');
  }

  /** 立即清除（重置） */
  clear(): void {
    this.parts = [];
    this.partPoints.visible = false;
    if (this.active) this.deactivate();
  }

  dispose(): void {
    const o = this.sm.overlayScene;
    o.remove(this.ribbon); o.remove(this.ghostMesh); o.remove(this.head); o.remove(this.partPoints);
    this.ribbonGeo.dispose(); this.ghostGeo.dispose(); this.head.geometry.dispose(); this.partGeo.dispose();
    (this.ribbon.material as THREE.Material).dispose();
    (this.ghostMesh.material as THREE.Material).dispose();
    this.headMat.dispose();
    (this.partPoints.material as THREE.Material).dispose();
  }
}

/**
 * MeteorSystem — 偶发流星事件调度
 * 默认 12–25s 间隔（受 METEOR FREQUENCY 影响）；计时器到期即生成，最多同时 4 颗。
 */
export class MeteorSystem {
  private meteors: Meteor[] = [];
  private nextAt: number | null = null;
  private firstDelay: number;

  constructor(private sm: SceneManager, glyphTex: THREE.Texture, glyphCount: number) {
    for (let i = 0; i < 4; i++) this.meteors.push(new Meteor(sm, glyphTex, glyphCount));
    this.firstDelay = ENV.reducedMotion ? 20 : 7;
  }

  active(): Meteor | null {
    return this.meteors.find((m) => m.active) ?? null;
  }

  /** 当前所有活动流星（验证 / 多流星状态用） */
  activeList(): Meteor[] {
    return this.meteors.filter((m) => m.active);
  }

  /** 当前活动数量（验证用） */
  activeCount(): number {
    return this.meteors.filter((m) => m.active).length;
  }

  /** 点击命中任意活动流星 → 触发彩蛋 */
  tryCollapse(pointerUV: THREE.Vector2, anomalyWorld: THREE.Vector3): boolean {
    for (const m of this.meteors) {
      if (m.hitTest(pointerUV)) {
        m.collapse(anomalyWorld);
        return true;
      }
    }
    return false;
  }

  /** 立即生成一颗（控制台按钮） */
  spawnNow(anomalyWorld?: THREE.Vector3): boolean {
    const m = this.meteors.find((x) => !x.active);
    if (!m) return false;
    m.spawn(0, false, anomalyWorld ?? new THREE.Vector3(0, this.sm.viewH * 0.16, 0));
    return true;
  }

  schedule(now: number, first = false): void {
    const base = first ? this.firstDelay : 12 + Math.random() * 13;
    const freq = Math.max(0.05, visual.meteorFrequency);
    this.nextAt = now + base / freq;
  }

  tick(introStarted: boolean, ...args: Parameters<Meteor['tick']>): ReturnType<Meteor['tick']> {
    const t = args[1];
    const acc = { moonDisturb: 0, proximity: 0, push: new THREE.Vector3() };
    for (const m of this.meteors) {
      const r = m.tick(...args);
      acc.moonDisturb = Math.max(acc.moonDisturb, r.moonDisturb);
      acc.proximity = Math.max(acc.proximity, r.proximity);
      if (r.push.lengthSq() > 0) acc.push.copy(r.push);
    }
    // 调度：计时器到期即生成，与是否已有流星无关（允许同时存在多颗，上限 = 池大小 4）
    if (introStarted) {
      if (this.nextAt === null) this.schedule(t, true);
      const at = this.nextAt ?? 0;
      if (t > at) {
        this.spawnNow(args[2]);
        this.schedule(t);
      }
    }
    return acc;
  }

  clearAll(): void {
    for (const m of this.meteors) m.clear();
  }

  reset(): void {
    this.clearAll();
    this.nextAt = null;
  }

  dispose(): void {
    for (const m of this.meteors) m.dispose();
  }
}
