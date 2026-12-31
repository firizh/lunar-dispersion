import * as THREE from 'three';
import { ANOMALY_VERT, ANOMALY_FRAG, GLOW_VERT, GLOW_FRAG, BEAM_VERT, BEAM_FRAG } from '../shaders/atmosphere';
import { LAYOUT, COLORS, visual } from '../config/visualConfig';
import { events } from '../core/EventManager';
import type { SceneManager } from '../core/SceneManager';

const VERTEX_ANGLES = [Math.PI / 2, Math.PI / 2 + (2 * Math.PI) / 3, Math.PI / 2 + (4 * Math.PI) / 3];
const EDGE_COLORS = ['#54c8ff', '#45d6a0', '#a88aff'];
const VERTEX_BRIGHT = [0.85, 0.5, 0.68];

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
    const len = dir.length();
    const n = dir.clone().normalize();
    const perp = new THREE.Vector2(-n.y, n.x);
    // 不完全连续：随机 4–5 个子段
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

/**
 * SpatialAnomaly — 空间裂隙
 * 破碎三角形边界 + 三种显现状态（DORMANT / ACTIVE / RESONANCE）+ 拖拽 + 折射光束。
 * 内部扭曲与色散在 ASCII 后处理里完成；本类负责几何、状态机与屏幕坐标同步。
 */
export class SpatialAnomaly {
  readonly group = new THREE.Group();
  private lines: THREE.LineSegments;
  private lineMat: THREE.ShaderMaterial;
  private verts: THREE.Points;
  private vertMat: THREE.ShaderMaterial;
  private beam: THREE.Mesh;
  private beamMat: THREE.ShaderMaterial;

  /** 显现状态（浮点 0..2，缓动） */
  state = 0;
  private resonanceUntil = -1;
  private hover = false;
  private meteorNear = false;

  /** 旋转角（弧度），同时驱动拖拽、PRISM ANGLE 滑块与后处理扭曲 */
  angle = 0;

  beamLevel = 0;

  // 拖拽
  dragging = false;
  private vel = new THREE.Vector2();
  private lastPointer = new THREE.Vector3();

  // 边缘高光调度
  private glow = [0, 0, 0];
  private pulseEdge = -1;
  private pulseStart = 0;
  private nextPulse = 2;

  private lastLabel = '';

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

    // 三个顶点：亮度不同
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
      uniforms: { uPixelRatio: { value: 1 }, uScale: { value: 0.15 } },
    });
    this.verts = new THREE.Points(vgeo, this.vertMat);
    this.verts.frustumCulled = false;
    // 顶点辉光尺寸不随 group 缩放（gl_PointSize 不受 scale 影响），用 uPixelRatio 间接控制

    this.group.add(this.lines);
    this.group.add(this.verts);
    this.sm.overlayScene.add(this.group);

    // 折射光束（叠加层，四边形，JS 每帧摆放）
    this.beamMat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uLevel: { value: 0 }, uTime: { value: 0 }, uIntensity: { value: 1 } },
      side: THREE.DoubleSide,
    });
    this.beam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.beamMat);
    this.beam.frustumCulled = false;
    this.sm.overlayScene.add(this.beam);

    this.layout();
  }

  get center(): THREE.Vector3 {
    return this.group.position;
  }

  get uv(): THREE.Vector2 {
    return this.sm.worldToUV(this.group.position);
  }

  get radiusSq(): number {
    return this.radius / this.sm.viewH;
  }

  /** 裂隙到月球的光束 */
  private beamWidthWorld(): number {
    return this.radius * 0.42;
  }

  /** 根据当前视口定位（中心 ≈ 50% X, 34% Y）；半径每帧由 viewH 派生 */
  layout(): void {
    const c = this.sm.fractionToWorld(LAYOUT.anomaly.x, LAYOUT.anomaly.y);
    this.group.position.set(c.x, c.y, 0.6);
    this.group.rotation.z = this.angle;
  }

  get radius(): number {
    return LAYOUT.anomaly.radius * this.sm.viewH;
  }

  reset(): void {
    this.layout();
    this.angle = 0;
    this.vel.set(0, 0);
    this.dragging = false;
    this.resonanceUntil = -1;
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

  private clock = 0;

  get label(): string {
    return this.state < 0.5 ? 'DORMANT' : this.state < 1.5 ? 'ACTIVE' : 'RESONANCE';
  }

  // ---------------- 拖拽 ----------------
  beginDrag(worldPoint: THREE.Vector3): void {
    this.dragging = true;
    this.lastPointer.copy(worldPoint);
    this.vel.set(0, 0);
  }

  dragTo(worldPoint: THREE.Vector3): void {
    if (!this.dragging) return;
    const dx = worldPoint.x - this.lastPointer.x;
    const dy = worldPoint.y - this.lastPointer.y;
    this.vel.set(dx, dy);
    this.group.position.x += dx;
    this.group.position.y += dy;
    this.angle += dx * 0.004; // 拖动改变方向
    const deg = ((this.angle * 180) / Math.PI) % 360;
    visual.prismAngle = deg < 0 ? deg + 360 : deg;
    events.emit('anomaly:angle', visual.prismAngle);
    this.lastPointer.copy(worldPoint);
  }

  endDrag(): void {
    this.dragging = false;
  }

  /** 指针是否落在裂隙附近（用于 hover 与拖拽命中） */
  hitTest(worldPoint: THREE.Vector3, margin = 1.25): boolean {
    const d = worldPoint.distanceTo(this.group.position);
    return d < this.radius * margin;
  }

  // ---------------- 每帧 ----------------
  tick(dt: number, t: number, introTime: number): void {
    this.clock = t;
    const u = this.lineMat.uniforms;
    u.uTime.value = t;

    // 状态缓动（禁止闪现）
    const inRes = this.resonanceUntil > t;
    const target = inRes ? 2 : this.hover || this.meteorNear ? 1 : 0;
    this.state += (target - this.state) * (1 - Math.exp(-dt * 2.2));

    // 惯性
    if (!this.dragging && this.vel.lengthSq() > 1e-8) {
      this.group.position.x += this.vel.x;
      this.group.position.y += this.vel.y;
      this.vel.multiplyScalar(Math.exp(-dt * 3.5));
      // 边界约束（留在视口内）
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
    // 用户拖拽 / 滑块 → 旋转；PRISM ANGLE 滑块由 HUD 同步到此
    if (!this.dragging) this.angle = (visual.prismAngle * Math.PI) / 180;
    this.group.rotation.z = this.angle;
    this.group.scale.setScalar(this.radius);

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

    // 光束强度：随状态平滑
    const beamTarget = THREE.MathUtils.smoothstep(this.state, 0.3, 1.2) * (inRes ? 1 : 0.8);
    this.beamLevel += (beamTarget - this.beamLevel) * (1 - Math.exp(-dt * 2.5));

    // 光束几何：裂隙 → 月球
    const bu = this.beamMat.uniforms;
    bu.uLevel.value = this.beamLevel;
    bu.uTime.value = t;
    bu.uIntensity.value = visual.lightIntensity;
    this.beam.visible = this.beamLevel > 0.01;
    if (this.beam.visible) {
      const target = this.beamTarget ?? this.group.position;
      const mid = this.group.position.clone().add(target).multiplyScalar(0.5);
      const dir = target.clone().sub(this.group.position);
      const len = dir.length();
      this.beam.position.set(mid.x, mid.y, 0.5);
      this.beam.rotation.z = Math.atan2(dir.y, dir.x);
      this.beam.scale.set(len, this.beamWidthWorld() * 2, 1);
    }

    if (this.label !== this.lastLabel) {
      this.lastLabel = this.label;
      events.emit('anomaly:state', { state: this.state, label: this.label });
    }
  }

  /** 光束目标（月球中心），由 main 设置 */
  beamTarget: THREE.Vector3 | null = null;

  get beamWidthSq(): number {
    return this.beamWidthWorld() / this.sm.viewH;
  }

  dispose(): void {
    this.sm.overlayScene.remove(this.group);
    this.sm.overlayScene.remove(this.beam);
    this.lines.geometry.dispose();
    this.lineMat.dispose();
    this.verts.geometry.dispose();
    this.vertMat.dispose();
    this.beam.geometry.dispose();
    this.beamMat.dispose();
  }
}

export { EDGE_COLORS };
