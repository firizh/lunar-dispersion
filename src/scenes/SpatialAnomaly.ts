import * as THREE from 'three';
import { ANOMALY_VERT, ANOMALY_FRAG, GLOW_VERT, GLOW_FRAG, RING_VERT, RING_FRAG } from '../shaders/atmosphere';
import { LAYOUT, visual } from '../config/visualConfig';
import { events } from '../core/EventManager';
import type { SceneManager } from '../core/SceneManager';

const VERTEX_ANGLES = [Math.PI / 2, Math.PI / 2 + (2 * Math.PI) / 3, Math.PI / 2 + (4 * Math.PI) / 3];
const EDGE_COLORS = ['#54c8ff', '#45d6a0', '#a88aff'];
const VERTEX_BRIGHT = [0.85, 0.5, 0.68];
/** 顶点命中范围（CSS px） */
export const VERTEX_HIT_PX = 28;
/** 默认旋转角：射线穿过月球中心（约 -52°），共振彩光默认完整命中月面 */
export const DEFAULT_ANGLE = -0.9;

/** 破碎边缘：每条边的子段参数区间（含随机断裂与错位） */
function buildBrokenEdges(): { positions: number[]; edges: number[]; perps: number[] } {
  const V = VERTEX_ANGLES.map((a) => new THREE.Vector2(Math.cos(a), Math.sin(a)));
  const positions: number[] = [];
  const edges: number[] = [];
  const perps: number[] = [];
  for (let e = 0; e < 3; e++) {
    const a = V[e];
    const b = V[(e + 1) % 3];
    const dir = b.clone().sub(a);
    const n = dir.clone().normalize();
    const perp = new THREE.Vector2(-n.y, n.x);
    let u = 0.02 + Math.random() * 0.05;
    while (u < 0.95) {
      const segLen = 0.12 + Math.random() * 0.2;
      const u2 = Math.min(1 - 0.03 - Math.random() * 0.05, u + segLen);
      const off = (Math.random() - 0.5) * 0.05; // 局部错位
      const q0 = a.clone().addScaledVector(dir, u).addScaledVector(perp, off);
      const q1 = a.clone().addScaledVector(dir, u2).addScaledVector(perp, off + (Math.random() - 0.5) * 0.02);
      positions.push(q0.x, q0.y, 0, q1.x, q1.y, 0);
      edges.push(e, e);
      perps.push(perp.x, perp.y, perp.x, perp.y);
      u = u2 + 0.05 + Math.random() * 0.08; // 断裂间隙
    }
  }
  return { positions, edges, perps };
}

export type DragMode = 'none' | 'move' | 'rotate';

/**
 * SpatialAnomaly — 空间裂隙
 * 破碎三角形边界 + 三种显现状态（DORMANT / ACTIVE / RESONANCE）+ 位置拖拽 + 顶点旋转。
 * 可见的扇形光束已隐藏：共振态只向不可见方向性光锥（由 angle 决定）输出内部光学量。
 * 内部扭曲与逐字符染色在 ASCII 后处理里完成。
 */
export class SpatialAnomaly {
  readonly group = new THREE.Group();
  private lines: THREE.LineSegments;
  private lineMat: THREE.ShaderMaterial;
  private verts: THREE.Points;
  private vertMat: THREE.ShaderMaterial;
  private rings: THREE.Points;
  private ringMat: THREE.ShaderMaterial;

  /** 显现状态（浮点 0..2，缓动） */
  state = 0;
  private resonanceUntil = -1;
  private hover = false;
  private meteorNear = false;

  /** 旋转角（弧度）：由按住顶点拖拽驱动，同时决定共振彩光的发射方向 */
  angle = DEFAULT_ANGLE;

  /** 共振态强度 0..1（仅 RESONANCE 时升起，其余状态平滑归零） */
  resLevel = 0;

  // 拖拽
  dragging = false;
  dragMode: DragMode = 'none';
  private rotateIndex = -1;
  private grabOffset = 0;
  private vel = new THREE.Vector2();
  private lastPointer = new THREE.Vector3();

  // 悬停 / 拖动中的顶点（圆环提示）
  hintVertex = -1;

  // 边缘高光调度
  private glow = [0, 0, 0];
  private pulseEdge = -1;
  private pulseStart = 0;
  private nextPulse = 2;

  private clock = 0;
  private lastLabel = '';
  private vWorld = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  constructor(private sm: SceneManager) {
    const { positions, edges, perps } = buildBrokenEdges();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edges, 1));
    geo.setAttribute('aPerp', new THREE.Float32BufferAttribute(perps, 2));
    this.lineMat = new THREE.ShaderMaterial({
      vertexShader: ANOMALY_VERT,
      fragmentShader: ANOMALY_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uEdgeCol0: { value: new THREE.Color(EDGE_COLORS[0]) },
        uEdgeCol1: { value: new THREE.Color(EDGE_COLORS[1]) },
        uEdgeCol2: { value: new THREE.Color(EDGE_COLORS[2]) },
        uGlow0: { value: 0 },
        uGlow1: { value: 0 },
        uGlow2: { value: 0 },
        uBase: { value: 0.12 },
        uIntro: { value: 0 },
      },
    });
    this.lines = new THREE.LineSegments(geo, this.lineMat);
    this.lines.frustumCulled = false;

    // 三个顶点辉光：亮度不同
    const vp = new Float32Array(9);
    const vsize = new Float32Array(3);
    const vb = new Float32Array(3);
    const vc = new Float32Array(9);
    for (let i = 0; i < 3; i++) {
      vp[i * 3] = Math.cos(VERTEX_ANGLES[i]);
      vp[i * 3 + 1] = Math.sin(VERTEX_ANGLES[i]);
      vsize[i] = 0.55 + VERTEX_BRIGHT[i] * 0.5;
      vb[i] = VERTEX_BRIGHT[i];
      const c = new THREE.Color(EDGE_COLORS[i]);
      vc[i * 3] = c.r; vc[i * 3 + 1] = c.g; vc[i * 3 + 2] = c.b;
    }
    const vgeo = new THREE.BufferGeometry();
    vgeo.setAttribute('position', new THREE.BufferAttribute(vp, 3));
    vgeo.setAttribute('aSize', new THREE.BufferAttribute(vsize, 1));
    vgeo.setAttribute('aBright', new THREE.BufferAttribute(vb, 1));
    vgeo.setAttribute('aColor', new THREE.BufferAttribute(vc, 3));
    this.vertMat = new THREE.ShaderMaterial({
      vertexShader: GLOW_VERT,
      fragmentShader: GLOW_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uPixelRatio: { value: 1 } },
    });
    this.verts = new THREE.Points(vgeo, this.vertMat);
    this.verts.frustumCulled = false;

    this.group.add(this.lines);
    this.group.add(this.verts);
    this.sm.overlayScene.add(this.group);

    // 顶点圆环提示（世界坐标，不在 group 内）
    const rp = new Float32Array(9);
    const rb = new Float32Array([0, 0, 0]);
    const rc = new Float32Array(9);
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Color(EDGE_COLORS[i]);
      rc[i * 3] = c.r; rc[i * 3 + 1] = c.g; rc[i * 3 + 2] = c.b;
    }
    const rgeo = new THREE.BufferGeometry();
    rgeo.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    rgeo.setAttribute('aBright', new THREE.BufferAttribute(rb, 1));
    rgeo.setAttribute('aColor', new THREE.BufferAttribute(rc, 3));
    this.ringMat = new THREE.ShaderMaterial({
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uPixelRatio: { value: 1 } },
    });
    this.rings = new THREE.Points(rgeo, this.ringMat);
    this.rings.frustumCulled = false;
    this.rings.visible = false;
    this.sm.overlayScene.add(this.rings);

    this.layout();
  }

  get center(): THREE.Vector3 {
    return this.group.position;
  }

  get uv(): THREE.Vector2 {
    return this.sm.worldToUV(this.group.position);
  }

  get radius(): number {
    return LAYOUT.anomaly.radius * this.sm.viewH;
  }

  get radiusSq(): number {
    return this.radius / this.sm.viewH;
  }

  /** 根据当前视口定位（中心 ≈ 50% X, 34% Y）；半径每帧由 viewH 派生 */
  layout(): void {
    const c = this.sm.fractionToWorld(LAYOUT.anomaly.x, LAYOUT.anomaly.y);
    this.group.position.set(c.x, c.y, 0.6);
    this.group.rotation.z = this.angle;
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

  get label(): string {
    return this.state < 0.5 ? 'DORMANT' : this.state < 1.5 ? 'ACTIVE' : 'RESONANCE';
  }

  /** 当前是否处于激发共振 */
  get inResonance(): boolean {
    return this.resonanceUntil > this.clock;
  }

  // ---------------- 顶点 / 命中 ----------------
  /** 第 i 个顶点的世界坐标 */
  vertexWorld(i: number): THREE.Vector3 {
    return this.vWorld[i];
  }

  private updateVertexWorld(): void {
    const r = this.radius;
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    for (let i = 0; i < 3; i++) {
      const ux = Math.cos(VERTEX_ANGLES[i]) * r;
      const uy = Math.sin(VERTEX_ANGLES[i]) * r;
      this.vWorld[i].set(
        this.group.position.x + ux * c - uy * s,
        this.group.position.y + ux * s + uy * c,
        this.group.position.z
      );
    }
  }

  /** 命中半径（世界单位） */
  get vertexHitRadius(): number {
    return (VERTEX_HIT_PX / Math.max(1, window.innerHeight)) * this.sm.viewH;
  }

  /** 指针命中的顶点索引（28px），无则 -1 */
  hitTestVertex(worldPoint: THREE.Vector3): number {
    const rr = this.vertexHitRadius;
    for (let i = 0; i < 3; i++) {
      const dx = worldPoint.x - this.vWorld[i].x;
      const dy = worldPoint.y - this.vWorld[i].y;
      if (dx * dx + dy * dy < rr * rr) return i;
    }
    return -1;
  }

  /** 指针是否落在裂隙内部（用于 hover 与平移拖拽命中） */
  hitTest(worldPoint: THREE.Vector3, margin = 1.25): boolean {
    const d = worldPoint.distanceTo(this.group.position);
    return d < this.radius * margin;
  }

  // ---------------- 拖拽 ----------------
  /** 按住内部：平移 */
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
    const a = Math.atan2(worldPoint.y - this.group.position.y, worldPoint.x - this.group.position.x);
    this.grabOffset = a - this.angle;
    this.vel.set(0, 0);
  }

  dragTo(worldPoint: THREE.Vector3): void {
    if (!this.dragging) return;
    if (this.dragMode === 'rotate') {
      const a = Math.atan2(worldPoint.y - this.group.position.y, worldPoint.x - this.group.position.x);
      // 最短路径角度插值，避免 ±π 处跳变
      const target = a - this.grabOffset;
      let diff = target - this.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.angle += diff;
      return;
    }
    const dx = worldPoint.x - this.lastPointer.x;
    const dy = worldPoint.y - this.lastPointer.y;
    this.vel.set(dx, dy);
    this.group.position.x += dx;
    this.group.position.y += dy;
    this.lastPointer.copy(worldPoint);
  }

  endDrag(): void {
    this.dragging = false;
    this.dragMode = 'none';
    this.rotateIndex = -1;
    if (this.hintVertex >= 0 && !this.vertexHovered) this.hintVertex = -1;
  }

  private vertexHovered = false;

  /** 由 InteractionManager 设置顶点悬停索引（-1 无） */
  setVertexHover(index: number): void {
    this.vertexHovered = index >= 0;
    if (index >= 0) this.hintVertex = index;
    else if (!this.dragging || this.dragMode !== 'rotate') this.hintVertex = -1;
  }

  // ---------------- 每帧 ----------------
  tick(dt: number, t: number, introTime: number): void {
    this.clock = t;
    const u = this.lineMat.uniforms;
    u.uTime.value = t;

    // 状态缓动（禁止闪现）
    const inRes = this.inResonance;
    const target = inRes ? 2 : this.hover || this.meteorNear ? 1 : 0;
    this.state += (target - this.state) * (1 - Math.exp(-dt * 2.2));

    // 惯性
    if (!this.dragging && this.vel.lengthSq() > 1e-8) {
      this.group.position.x += this.vel.x;
      this.group.position.y += this.vel.y;
      this.vel.multiplyScalar(Math.exp(-dt * 3.5));
      const m = this.radius * 0.8;
      const hw = this.sm.viewW / 2 - m;
      const hh = this.sm.viewH / 2 - m;
      if (Math.abs(this.group.position.x) > hw) {
        this.group.position.x = Math.sign(this.group.position.x) * hw;
        this.vel.x *= -0.4;
      }
      if (Math.abs(this.group.position.y) > hh) {
        this.group.position.y = Math.sign(this.group.position.y) * hh;
        this.vel.y *= -0.4;
      }
    }
    this.group.rotation.z = this.angle;
    this.group.scale.setScalar(this.radius);
    this.updateVertexWorld();

    // 边缘低频随机高光（同一时刻只有一条边脉冲）
    if (inRes) {
      this.glow = [1, 1, 1];
    } else {
      if (this.pulseEdge < 0 && t > this.nextPulse) {
        this.pulseEdge = (Math.random() * 3) | 0;
        this.pulseStart = t;
      }
      if (this.pulseEdge >= 0) {
        const ph = (t - this.pulseStart) / 1.3;
        if (ph >= 1) {
          this.pulseEdge = -1;
          this.nextPulse = t + 1.5 + Math.random() * 2.5;
          this.glow = [0, 0, 0];
        } else {
          const amp = this.state > 0.5 ? 1 : 0.45;
          for (let i = 0; i < 3; i++) this.glow[i] = i === this.pulseEdge ? Math.sin(ph * Math.PI) ** 2 * amp : 0;
        }
      }
    }
    u.uGlow0.value = this.glow[0];
    u.uGlow1.value = this.glow[1];
    u.uGlow2.value = this.glow[2];
    u.uBase.value = 0.1 + this.state * 0.22;

    const k = THREE.MathUtils.clamp((introTime - 1.0) / 2.4, 0, 1);
    u.uIntro.value = k * k * (3 - 2 * k);

    // 顶点辉光：DORMANT 偶尔微弱闪烁，RESONANCE 三顶点同时高光
    this.vertMat.uniforms.uPixelRatio.value =
      this.sm.renderer.getPixelRatio() * (0.12 + 0.35 * this.state + 0.1 * Math.sin(t * 1.7));
    const vgeo = this.verts.geometry.getAttribute('aBright') as THREE.BufferAttribute;
    for (let i = 0; i < 3; i++) {
      const flick = 0.5 + 0.5 * Math.sin(t * (0.7 + i * 0.3) + i * 2.0);
      vgeo.setX(i, VERTEX_BRIGHT[i] * (0.25 + 0.35 * flick * (this.state < 0.5 ? 1 : 0.2) + 0.9 * this.state));
    }
    vgeo.needsUpdate = true;

    // 共振强度：仅 RESONANCE（state ≥ 1.5）时升起，其余状态平滑归零 → 月面恢复黑白灰
    const resTarget = THREE.MathUtils.smoothstep(this.state, 1.35, 1.9) * (inRes ? 1 : 0.9);
    this.resLevel += (resTarget - this.resLevel) * (1 - Math.exp(-dt * 2.5));

    // 顶点圆环提示
    this.rings.visible = this.hintVertex >= 0;
    if (this.rings.visible) {
      const rp = this.rings.geometry.getAttribute('position') as THREE.BufferAttribute;
      const rb = this.rings.geometry.getAttribute('aBright') as THREE.BufferAttribute;
      for (let i = 0; i < 3; i++) {
        rp.setXYZ(i, this.vWorld[i].x, this.vWorld[i].y, this.vWorld[i].z + 0.2);
        rb.setX(i, i === this.hintVertex ? 1 : 0);
      }
      rp.needsUpdate = true;
      rb.needsUpdate = true;
      this.ringMat.uniforms.uPixelRatio.value = this.sm.renderer.getPixelRatio();
    }

    if (this.label !== this.lastLabel) {
      this.lastLabel = this.label;
      events.emit('anomaly:state', { state: this.state, label: this.label });
    }
  }

  dispose(): void {
    this.sm.overlayScene.remove(this.group);
    this.sm.overlayScene.remove(this.rings);
    this.lines.geometry.dispose();
    this.lineMat.dispose();
    this.verts.geometry.dispose();
    this.vertMat.dispose();
    this.rings.geometry.dispose();
    this.ringMat.dispose();
  }
}
