import * as THREE from 'three';
import { LAYOUT, ENV, visual } from '../config/visualConfig';
import { events } from '../core/EventManager';
import type { SceneManager } from '../core/SceneManager';

/** 边缘/顶点专属颜色：电光蓝 · 翠绿 · 紫罗兰 */
export const EDGE_COLORS = ['#54c8ff', '#45d6a0', '#a88aff'];
const VERTEX_WEIGHTS = [1.0, 0.65, 0.82];
/** 顶点基础方位（相对裂隙角）：不对称破碎三角 */
const VERTEX_BASE = [-Math.PI / 2, Math.PI * 0.19, Math.PI * 0.86];
const VERTEX_RADII = [1.08, 0.96, 1.12];
/** 顶点命中范围（CSS px） */
export const VERTEX_HIT_PX = 26;
/** 默认旋转角：射线穿过月球中心（约 -52°） */
export const DEFAULT_ANGLE = -0.9;

const MOON_RGB = new THREE.Color('#d4dee9');
const GRAY = new THREE.Color(167 / 255, 184 / 255, 204 / 255);

const EDGE_VERT = /* glsl */ `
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
const EDGE_FRAG = /* glsl */ `
precision highp float;
varying float vA;
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, vA);
}
`;

const DOT_VERT = /* glsl */ `
attribute float aSize;
attribute float aBright;
attribute vec3 aColor;
uniform float uPixelRatio;
varying float vA;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPixelRatio;
  vA = aBright;
  vColor = aColor;
}
`;
const DOT_FRAG = /* glsl */ `
precision highp float;
varying float vA;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = (1.0 - smoothstep(0.7, 1.0, d)) * vA;
  gl_FragColor = vec4(vColor, a);
}
`;
const RING_FRAG = /* glsl */ `
precision highp float;
varying float vA;
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float ring = smoothstep(0.80, 0.90, r) * (1.0 - smoothstep(0.96, 1.0, r));
  float a = ring * vA;
  gl_FragColor = vec4(vColor, a);
}
`;

export type DragMode = 'none' | 'move' | 'rotate';

/** 内部透镜环纹理：中心青 → 0.55 紫 → 边缘透明 */
function makeRingTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, 'rgba(84,200,255,1)');
  g.addColorStop(0.55, 'rgba(168,138,255,0.55)');
  g.addColorStop(1, 'rgba(4,6,11,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/**
 * SpatialAnomaly — 空间裂隙（破碎三角 / 三棱镜，完全复刻参考实现）
 *  - 不对称三角顶点（随时间轻微 wobble），每条边拆成 3 段错位碎片（宽度 0.9 / 1.35px）
 *  - 低频随机边缘脉冲（1.6–5.4s，35% 概率高亮），RESONANCE 时三边常亮
 *  - 内部青→紫透镜环、RGB 三重残影三角（ACTIVE / RESONANCE 时）
 *  - 顶点不等亮点、可拖拽手柄环（热态 9px / 0.85）、RESONANCE 十字线
 *  - 状态：activeAmount（lerp 2.8）、resonanceAmount（上升 4.5 / 衰减 2.4）
 *  - 交互：按住顶点绕中心旋转（决定共振彩光方向）；按住内部平移
 */
export class SpatialAnomaly {
  /** 位置（世界系） */
  private pos = new THREE.Vector3();
  /** 旋转角（弧度）：由按住顶点拖拽驱动，同时决定共振彩光的发射方向 */
  angle = DEFAULT_ANGLE;
  /** activeAmount 0..1（0 休眠）；resonanceAmount 0..1（仅 RESONANCE 时升起） */
  state = 0;
  resLevel = 0;

  private hover = false;
  private meteorNear = false;
  private resonanceUntil = -1;
  private clock = 0;
  private lastLabel = '';
  private edgeTimers = [1.6, 3.2, 4.8];
  private edgePhase = [0.08, 0.08, 0.08];

  // 拖拽
  dragging = false;
  dragMode: DragMode = 'none';
  private rotateIndex = -1;
  private grabOffset = 0;
  private vel = new THREE.Vector2();
  private lastPointer = new THREE.Vector3();
  /** 悬停中的顶点（-1 无） */
  hintVertex = -1;

  private vWorld = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private vPx = [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()];

  // 渲染对象
  private ringSprite: THREE.Mesh;
  private ringMat: THREE.MeshBasicMaterial;
  private ringTex: THREE.CanvasTexture;
  private ghosts: THREE.LineLoop[] = [];
  private ghostMats: THREE.LineBasicMaterial[] = [];
  private edges: THREE.Mesh;
  private edgeGeo: THREE.BufferGeometry;
  private edgeMat: THREE.ShaderMaterial;
  private dots: THREE.Points;
  private dotsMat: THREE.ShaderMaterial;
  private rings: THREE.Points;
  private ringsMat: THREE.ShaderMaterial;
  private cross: THREE.LineSegments;
  private crossMat: THREE.LineBasicMaterial;

  constructor(private sm: SceneManager) {
    const o = sm.overlayScene;
    const dpr = () => sm.renderer.getPixelRatio();

    // 内部透镜环
    this.ringTex = makeRingTexture();
    this.ringMat = new THREE.MeshBasicMaterial({ map: this.ringTex, transparent: true, depthTest: false, depthWrite: false, opacity: 0 });
    this.ringSprite = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.ringMat);
    this.ringSprite.frustumCulled = false;
    this.ringSprite.renderOrder = 10;
    o.add(this.ringSprite);

    // RGB 残影三角
    for (let g = 0; g < 3; g++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
      const mat = new THREE.LineBasicMaterial({ color: new THREE.Color(EDGE_COLORS[g]), transparent: true, opacity: 0, depthTest: false, depthWrite: false });
      const loop = new THREE.LineLoop(geo, mat);
      loop.frustumCulled = false;
      loop.renderOrder = 11;
      o.add(loop);
      this.ghosts.push(loop);
      this.ghostMats.push(mat);
    }

    // 碎片边丝带（3 边 × 3 段 × 4 顶点）
    this.edgeGeo = new THREE.BufferGeometry();
    const idx: number[] = [];
    for (let s = 0; s < 9; s++) {
      const a = s * 4;
      idx.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
    }
    this.edgeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(36 * 3), 3));
    this.edgeGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(36 * 3), 3));
    this.edgeGeo.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(36), 1));
    this.edgeGeo.setIndex(idx);
    this.edgeMat = new THREE.ShaderMaterial({ vertexShader: EDGE_VERT, fragmentShader: EDGE_FRAG, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    this.edges = new THREE.Mesh(this.edgeGeo, this.edgeMat);
    this.edges.frustumCulled = false;
    this.edges.renderOrder = 12;
    o.add(this.edges);

    // 顶点亮点
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    dg.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(3), 1));
    dg.setAttribute('aBright', new THREE.BufferAttribute(new Float32Array(3), 1));
    const dc = new Float32Array(9);
    for (let i = 0; i < 3; i++) { const c = new THREE.Color(EDGE_COLORS[i]); dc[i * 3] = c.r; dc[i * 3 + 1] = c.g; dc[i * 3 + 2] = c.b; }
    dg.setAttribute('aColor', new THREE.BufferAttribute(dc, 3));
    this.dotsMat = new THREE.ShaderMaterial({ vertexShader: DOT_VERT, fragmentShader: DOT_FRAG, transparent: true, depthTest: false, depthWrite: false, uniforms: { uPixelRatio: { value: dpr() } } });
    this.dots = new THREE.Points(dg, this.dotsMat);
    this.dots.frustumCulled = false;
    this.dots.renderOrder = 14;
    o.add(this.dots);

    // 手柄环
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    rg.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(3), 1));
    rg.setAttribute('aBright', new THREE.BufferAttribute(new Float32Array(3), 1));
    rg.setAttribute('aColor', new THREE.BufferAttribute(dc.slice(), 3));
    this.ringsMat = new THREE.ShaderMaterial({ vertexShader: DOT_VERT, fragmentShader: RING_FRAG, transparent: true, depthTest: false, depthWrite: false, uniforms: { uPixelRatio: { value: dpr() } } });
    this.rings = new THREE.Points(rg, this.ringsMat);
    this.rings.frustumCulled = false;
    this.rings.renderOrder = 15;
    o.add(this.rings);

    // 共振十字线
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 3), 3));
    cg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12 * 3), 3));
    this.crossMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
    this.cross = new THREE.LineSegments(cg, this.crossMat);
    this.cross.frustumCulled = false;
    this.cross.renderOrder = 13;
    o.add(this.cross);

    this.layout();
  }

  private get k(): number {
    return this.sm.viewH / Math.max(1, window.innerHeight);
  }

  get center(): THREE.Vector3 {
    return this.pos;
  }

  get uv(): THREE.Vector2 {
    return this.sm.worldToUV(this.pos);
  }

  /** 半径（CSS px）：clamp(min(w,h)×0.088, 52, 92)，移动端 ×0.76 */
  get radiusPx(): number {
    const m = Math.min(window.innerWidth, window.innerHeight);
    return THREE.MathUtils.clamp(m * 0.088, 52, 92) * (ENV.mobile ? 0.76 : 1);
  }

  /** 半径（世界单位） */
  get radius(): number {
    return this.radiusPx * this.k;
  }

  /** 半径（aspect 修正 uv 单位，供后处理透镜使用） */
  get radiusSq(): number {
    return this.radiusPx / Math.max(1, window.innerHeight);
  }

  /** 根据当前视口定位（中心 ≈ 50% X, 34% Y 自上而下） */
  layout(): void {
    const c = this.sm.fractionToWorld(LAYOUT.anomaly.x, LAYOUT.anomaly.y);
    this.pos.set(c.x, c.y, 0.6);
  }

  reset(): void {
    this.layout();
    this.angle = DEFAULT_ANGLE;
    this.vel.set(0, 0);
    this.dragging = false;
    this.dragMode = 'none';
    this.resonanceUntil = -1;
    this.hintVertex = -1;
  }

  // ---------------- 状态控制 ----------------
  setHover(v: boolean): void {
    this.hover = v;
  }

  setMeteorNear(v: boolean): void {
    this.meteorNear = v;
  }

  /** 触发 RESONANCE（秒） */
  resonance(seconds: number): void {
    this.resonanceUntil = Math.max(this.resonanceUntil, this.clock + seconds);
  }

  get inResonance(): boolean {
    return this.resonanceUntil > this.clock;
  }

  get label(): string {
    if (this.inResonance) return 'RESONANCE';
    if (this.dragging || this.hover || this.meteorNear) return 'ACTIVE';
    return 'DORMANT';
  }

  // ---------------- 顶点 / 命中 ----------------
  vertexWorld(i: number): THREE.Vector3 {
    return this.vWorld[i];
  }

  get vertexHitRadius(): number {
    return (VERTEX_HIT_PX / Math.max(1, window.innerHeight)) * this.sm.viewH;
  }

  /** 指针命中的顶点索引（26px），无则 -1 */
  hitTestVertex(worldPoint: THREE.Vector3): number {
    const rr = this.vertexHitRadius;
    for (let i = 0; i < 3; i++) {
      const dx = worldPoint.x - this.vWorld[i].x;
      const dy = worldPoint.y - this.vWorld[i].y;
      if (dx * dx + dy * dy < rr * rr) return i;
    }
    return -1;
  }

  /** 指针是否落在裂隙附近（margin 为半径倍数；参考：2.4 内 ACTIVE） */
  hitTest(worldPoint: THREE.Vector3, margin = 1): boolean {
    const dx = worldPoint.x - this.pos.x;
    const dy = worldPoint.y - this.pos.y;
    return Math.hypot(dx, dy) < this.radius * margin;
  }

  // ---------------- 拖拽 ----------------
  beginDrag(worldPoint: THREE.Vector3): void {
    this.dragging = true;
    this.dragMode = 'move';
    this.rotateIndex = -1;
    this.lastPointer.copy(worldPoint);
    this.vel.set(0, 0);
  }

  /** 按住顶点：绕中心旋转，实时改变共振彩光的发射角度 */
  beginRotate(worldPoint: THREE.Vector3, index: number): void {
    this.dragging = true;
    this.dragMode = 'rotate';
    this.rotateIndex = index;
    this.hintVertex = index;
    this.grabOffset = Math.atan2(worldPoint.y - this.pos.y, worldPoint.x - this.pos.x) - this.angle;
    this.vel.set(0, 0);
  }

  dragTo(worldPoint: THREE.Vector3): void {
    if (!this.dragging) return;
    if (this.dragMode === 'rotate') {
      const a = Math.atan2(worldPoint.y - this.pos.y, worldPoint.x - this.pos.x);
      let target = a - this.grabOffset;
      // 归一到 ±π，避免累积
      while (target > Math.PI) target -= Math.PI * 2;
      while (target < -Math.PI) target += Math.PI * 2;
      this.angle = target;
      return;
    }
    const dx = worldPoint.x - this.lastPointer.x;
    const dy = worldPoint.y - this.lastPointer.y;
    this.vel.set(dx, dy);
    this.pos.x += dx;
    this.pos.y += dy;
    this.lastPointer.copy(worldPoint);
  }

  endDrag(): void {
    this.dragging = false;
    this.dragMode = 'none';
    this.rotateIndex = -1;
    if (!this.vertexHovered) this.hintVertex = -1;
  }

  private vertexHovered = false;

  setVertexHover(index: number): void {
    this.vertexHovered = index >= 0;
    if (index >= 0) this.hintVertex = index;
    else if (this.dragMode !== 'rotate') this.hintVertex = -1;
  }

  get rotating(): boolean {
    return this.dragging && this.dragMode === 'rotate';
  }

  // ---------------- 每帧 ----------------
  tick(dt: number, t: number, introTime: number): void {
    this.clock = t;
    const k = this.k;
    const dpr = this.sm.renderer.getPixelRatio();
    const introK = THREE.MathUtils.clamp((introTime - 1.0) / 2.0, 0, 1);
    const intro = introK * introK * (3 - 2 * introK);

    // ---- 状态：activeAmount（lerp 2.8）/ resonanceAmount（上升 4.5 / 衰减 2.4） ----
    const inRes = this.inResonance;
    const actTarget = inRes ? 1.0 : this.dragging || this.hover || this.meteorNear ? 0.88 : 0;
    this.state += (actTarget - this.state) * (1 - Math.exp(-dt * 2.8));
    const resTarget = inRes ? 1 : 0;
    this.resLevel += (resTarget - this.resLevel) * (1 - Math.exp(-dt * (inRes ? 4.5 : 2.4)));
    const act = this.state;
    const res = this.resLevel;

    // ---- 惯性（松手后位置钳制在 0.10..0.88 / 0.12..0.82）----
    if (!this.dragging && this.vel.lengthSq() > 1e-10) {
      this.pos.x += this.vel.x;
      this.pos.y += this.vel.y;
      this.vel.multiplyScalar(Math.exp(-dt * 1.8));
      const W = this.sm.viewW, H = this.sm.viewH;
      this.pos.x = THREE.MathUtils.clamp(this.pos.x, -W * 0.4, W * 0.38);
      this.pos.y = THREE.MathUtils.clamp(this.pos.y, -H * 0.38, H * 0.38);
    }

    // ---- 顶点（不对称 + wobble）----
    const r = this.radius;
    const wobble = Math.sin(t * 0.55) * 0.04;
    const wob = [wobble, -wobble * 0.8, wobble * 0.5];
    for (let i = 0; i < 3; i++) {
      const a = this.angle + VERTEX_BASE[i] + wob[i];
      const rr = r * VERTEX_RADII[i];
      this.vWorld[i].set(this.pos.x + Math.cos(a) * rr, this.pos.y + Math.sin(a) * rr, 0.6);
    }
    const z = 0.6;

    // ---- 内部透镜环 ----
    this.ringSprite.position.set(this.pos.x, this.pos.y, z - 0.1);
    this.ringSprite.scale.setScalar(r * 1.25 * 2);
    this.ringMat.opacity = (0.025 + act * 0.055 + res * 0.08) * 4.0 * intro;

    // ---- RGB 残影三角 ----
    const showGhost = act > 0.18 || res > 0.05;
    const shift = (1.5 + visual.dispersion * 4.5) * (act * 0.55 + res * 1.1) * visual.distortionStrength * k;
    for (let g = 0; g < 3; g++) {
      const loop = this.ghosts[g];
      loop.visible = showGhost;
      if (!showGhost) continue;
      const ang = (g / 3) * Math.PI * 2 + t * 0.2;
      const ox = Math.cos(ang) * shift, oy = -Math.sin(ang) * shift;
      const pos = loop.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < 3; i++) pos.setXYZ(i, this.vWorld[i].x + ox, this.vWorld[i].y + oy, z);
      pos.needsUpdate = true;
      this.ghostMats[g].opacity = (0.08 + act * 0.10 + res * 0.22) * intro;
    }

    // ---- 边缘脉冲 ----
    for (let i = 0; i < 3; i++) {
      this.edgeTimers[i] -= dt;
      if (this.edgeTimers[i] <= 0) {
        this.edgePhase[i] = Math.random() < 0.35 ? 1.0 : 0.12;
        this.edgeTimers[i] = 1.6 + Math.random() * 3.8;
      }
      this.edgePhase[i] += (0.08 - this.edgePhase[i]) * (1 - Math.exp(-dt * 1.2));
    }

    // ---- 碎片边丝带 ----
    const baseAlpha = THREE.MathUtils.clamp(0.14 + act * 0.42 + res * 0.45, 0.12, 0.92);
    const ep = this.edgeGeo.getAttribute('position') as THREE.BufferAttribute;
    const ec = this.edgeGeo.getAttribute('aColor') as THREE.BufferAttribute;
    const ea = this.edgeGeo.getAttribute('aA') as THREE.BufferAttribute;
    let s = 0;
    for (let i = 0; i < 3; i++) {
      const v1 = this.vWorld[i], v2 = this.vWorld[(i + 1) % 3];
      const ex = v2.x - v1.x, ey = v2.y - v1.y;
      const len = Math.hypot(ex, ey) || 1;
      const nx = -ey / len, ny = ex / len;
      const glow = Math.max(this.edgePhase[i], res * 0.95);
      const edgeColor = new THREE.Color(EDGE_COLORS[i]);
      const col = glow > 0.38 ? edgeColor : GRAY;
      const alpha = glow > 0.38 ? THREE.MathUtils.clamp(baseAlpha * 0.9 + glow * 0.45, 0, 0.98) : baseAlpha * 0.75;
      const width = (glow > 0.4 ? 1.35 : 0.9) * k * 0.5;
      const fo = Math.sin(t * 0.9 + i * 2.1) * 1.6 * (0.4 + act) * k;
      const segs: [number, number, number][] = [[0, 0.36, 0], [0.43, 0.72, fo], [0.78, 0.98, -fo * 0.55]];
      for (const [t0, t1, off] of segs) {
        const x0 = v1.x + ex * t0 + nx * off, y0 = v1.y + ey * t0 + ny * off;
        const x1 = v1.x + ex * t1 + nx * off, y1 = v1.y + ey * t1 + ny * off;
        ep.setXYZ(s, x0 + nx * width, y0 + ny * width, z);
        ep.setXYZ(s + 1, x0 - nx * width, y0 - ny * width, z);
        ep.setXYZ(s + 2, x1 + nx * width, y1 + ny * width, z);
        ep.setXYZ(s + 3, x1 - nx * width, y1 - ny * width, z);
        for (let q = 0; q < 4; q++) {
          ec.setXYZ(s + q, col.r, col.g, col.b);
          ea.setX(s + q, alpha * intro);
        }
        s += 4;
      }
    }
    ep.needsUpdate = true; ec.needsUpdate = true; ea.needsUpdate = true;

    // ---- 顶点亮点 / 手柄环 ----
    const hotAll = this.rotating;
    const dp = this.dots.geometry.getAttribute('position') as THREE.BufferAttribute;
    const ds = this.dots.geometry.getAttribute('aSize') as THREE.BufferAttribute;
    const db = this.dots.geometry.getAttribute('aBright') as THREE.BufferAttribute;
    const dcAttr = this.dots.geometry.getAttribute('aColor') as THREE.BufferAttribute;
    const rp = this.rings.geometry.getAttribute('position') as THREE.BufferAttribute;
    const rs = this.rings.geometry.getAttribute('aSize') as THREE.BufferAttribute;
    const rb = this.rings.geometry.getAttribute('aBright') as THREE.BufferAttribute;
    for (let i = 0; i < 3; i++) {
      const v = this.vWorld[i];
      const w = VERTEX_WEIGHTS[i];
      const ecol = new THREE.Color(EDGE_COLORS[i]);
      dp.setXYZ(i, v.x, v.y, z + 0.2);
      ds.setX(i, 2 * (1.6 + (res > 0.2 ? 1.8 : act) * w));
      db.setX(i, THREE.MathUtils.clamp((0.32 + act * 0.45 + res * 0.6) * w, 0, 1) * intro);
      const vc = res > 0.15 ? ecol : MOON_RGB;
      dcAttr.setXYZ(i, vc.r, vc.g, vc.b);

      const hot = hotAll || this.hintVertex === i;
      const show = act > 0.28 || res > 0.12 || this.hintVertex === i || hotAll;
      rp.setXYZ(i, v.x, v.y, z + 0.3);
      rs.setX(i, (hot ? 9 : 6.5) * 2 / 0.88);
      rb.setX(i, show ? (hot ? 0.85 : THREE.MathUtils.clamp(act * 0.45, 0, 0.5)) * intro : 0);
    }
    dp.needsUpdate = true; ds.needsUpdate = true; db.needsUpdate = true; dcAttr.needsUpdate = true;
    rp.needsUpdate = true; rs.needsUpdate = true; rb.needsUpdate = true;
    this.dotsMat.uniforms.uPixelRatio.value = dpr;
    this.ringsMat.uniforms.uPixelRatio.value = dpr;
    // ---- 共振十字线：每顶点 ±14×res px 的水平/垂直线 ----
    this.rebuildCross(k, res);
    this.crossMat.opacity = res * 0.45 * intro;
    this.cross.visible = res > 0.12;

    const label = this.label;
    if (label !== this.lastLabel) {
      this.lastLabel = label;
      events.emit('anomaly:state', { state: act, label });
    }
  }

  /** 共振十字线：每顶点 ±14×res px 的水平/垂直线（12 顶点） */
  private rebuildCross(k: number, res: number): void {
    const pos = this.cross.geometry.getAttribute('position') as THREE.BufferAttribute;
    const cc = this.cross.geometry.getAttribute('color') as THREE.BufferAttribute;
    const arm = 14 * res * k;
    for (let i = 0; i < 3; i++) {
      const v = this.vWorld[i];
      const c = new THREE.Color(EDGE_COLORS[i]);
      const base = i * 4;
      pos.setXYZ(base, v.x - arm, v.y, 0.85);
      pos.setXYZ(base + 1, v.x + arm, v.y, 0.85);
      pos.setXYZ(base + 2, v.x, v.y - arm, 0.85);
      pos.setXYZ(base + 3, v.x, v.y + arm, 0.85);
      for (let q = 0; q < 4; q++) cc.setXYZ(base + q, c.r, c.g, c.b);
    }
    pos.needsUpdate = true;
    cc.needsUpdate = true;
  }

  dispose(): void {
    const o = this.sm.overlayScene;
    o.remove(this.ringSprite); o.remove(this.edges); o.remove(this.dots); o.remove(this.rings); o.remove(this.cross);
    for (const g of this.ghosts) o.remove(g);
    this.ringSprite.geometry.dispose(); this.ringTex.dispose(); this.ringMat.dispose();
    for (let i = 0; i < 3; i++) { this.ghosts[i].geometry.dispose(); this.ghostMats[i].dispose(); }
    this.edgeGeo.dispose(); this.edgeMat.dispose();
    this.dots.geometry.dispose(); this.dotsMat.dispose();
    this.rings.geometry.dispose(); this.ringsMat.dispose();
    this.cross.geometry.dispose(); this.crossMat.dispose();
  }
}
