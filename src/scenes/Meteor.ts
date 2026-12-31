import * as THREE from 'three';
import { GLOW_VERT, GLOW_FRAG } from '../shaders/atmosphere';
import { events } from '../core/EventManager';
import { ENV, visual } from '../config/visualConfig';
import type { SceneManager } from '../core/SceneManager';

const TRAIL_N = 72;
const TRAIL_VERT = /* glsl */ `
attribute float aT;
attribute float aSeed;
uniform vec3 uP0;
uniform vec3 uP1;
uniform vec3 uP2;
uniform float uS;        // 头部进度 0..1
uniform float uTrailFrac;
uniform float uGhost;     // 0 主尾迹 / 1,2 残影
uniform float uProximity;// 与裂隙的接近度
uniform float uCollapse; // 0..1 坍缩进度
uniform vec3 uAnomalyPos;
uniform float uTime;
uniform float uPixelRatio;
uniform float uIntro;
uniform vec3 uTail;     // 尾迹颜色：翠绿 或 少量金色
varying float vA;
varying vec3 vColor;

vec3 bez(vec3 a, vec3 b, vec3 c, float t) {
  float x = 1.0 - t;
  return x * x * a + 2.0 * x * t * b + t * t * c;
}

void main() {
  float s = clamp(uS - aT * uTrailFrac, 0.0, 1.0);
  vec3 p = bez(uP0, uP1, uP2, s);
  vec3 d = 2.0 * (1.0 - s) * (uP1 - uP0) + 2.0 * s * (uP2 - uP1);
  vec3 dir = normalize(d + vec3(1e-5));
  vec3 perp = normalize(vec3(-d.y, d.x, 0.0) + vec3(1e-5));

  // 尾迹横向微散 + 颗粒随机
  p += perp * (aSeed - 0.5) * 0.14 * aT;
  p += vec3(sin(aSeed * 50.0), cos(aSeed * 70.0), 0.0) * 0.03;

  // 穿越裂隙：尾迹颗粒空间偏移
  p += perp * sin(aSeed * 40.0 + uTime * 6.0) * 0.12 * uProximity * aT;

  // 残影：沿运动方向的滞后副本，带位置差异
  p -= dir * uGhost * (0.07 + aSeed * 0.03);

  float alpha = pow(1.0 - aT, 2.2) * (0.55 + 0.45 * aSeed);
  vec3 col = mix(vec3(0.49, 0.9, 1.0), uTail, aT * 0.7);
  if (uGhost > 0.5) {
    // 残影颜色差异
    col = uGhost < 1.5 ? vec3(0.3, 0.95, 1.0) : vec3(0.66, 0.54, 1.0);
    alpha *= uProximity * 0.8;
  }

  // METEOR COLLAPSE：颗粒脱离轨迹 → 汇聚裂隙 → 散开
  if (uCollapse > 0.0) {
    float ph = clamp(uCollapse - aT * 0.3, 0.0, 1.0);
    vec3 scatter = normalize(vec3(sin(aSeed * 90.0), cos(aSeed * 60.0), 0.3 * sin(aSeed * 30.0)));
    vec3 toAn = uAnomalyPos + scatter * 0.25;
    p = mix(p, toAn, smoothstep(0.0, 0.55, ph));
    p += scatter * smoothstep(0.55, 1.0, ph) * (1.2 + aSeed);
    alpha *= 1.0 - smoothstep(0.55, 1.0, ph);
  }

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (4.2 - 2.6 * aT) * (0.6 + 0.8 * aSeed) * uPixelRatio * (18.0 / -mv.z);
  vA = alpha * uIntro;
  vColor = col;
}
`;

// 占位：GLSL 不支持自定义函数在 main 之后定义，将 this_aSeed 内联
const TRAIL_FRAG = /* glsl */ `
precision highp float;
varying float vA;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = smoothstep(1.0, 0.1, d);
  a = a * a * vA;
  gl_FragColor = vec4(vColor * a, a);
}
`;

type MeteorState = 'idle' | 'flying' | 'collapse';

interface Path { p0: THREE.Vector3; p1: THREE.Vector3; p2: THREE.Vector3 }

export class Meteor {
  state: MeteorState = 'idle';
  private trail: THREE.Points[] = [];
  private mats: THREE.ShaderMaterial[] = [];
  private geo: THREE.BufferGeometry;
  private head: THREE.Points;
  private headMat: THREE.ShaderMaterial;
  private path: Path = { p0: new THREE.Vector3(), p1: new THREE.Vector3(), p2: new THREE.Vector3() };
  private duration = 3;
  private elapsed = 0;
  private trailFrac = 0.14;
  private collapseT = 0;
  private proximity = 0;
  /** 轨迹进度（可超过 1，直到 1.38 才销毁） */
  private x = 0;

  headWorld = new THREE.Vector3();
  headUV = new THREE.Vector2(-10, -10);

  constructor(private sm: SceneManager) {
    const aT = new Float32Array(TRAIL_N);
    const aSeed = new Float32Array(TRAIL_N);
    const pos = new Float32Array(TRAIL_N * 3);
    for (let i = 0; i < TRAIL_N; i++) {
      aT[i] = i / (TRAIL_N - 1);
      aSeed[i] = Math.random();
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geo.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    this.geo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));

    for (let g = 0; g < 3; g++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: TRAIL_VERT,
        fragmentShader: TRAIL_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uP0: { value: this.path.p0 },
          uP1: { value: this.path.p1 },
          uP2: { value: this.path.p2 },
          uS: { value: 0 },
          uTrailFrac: { value: 0.14 },
          uGhost: { value: g },
          uProximity: { value: 0 },
          uCollapse: { value: 0 },
          uAnomalyPos: { value: new THREE.Vector3() },
          uTime: { value: 0 },
          uPixelRatio: { value: 1 },
          uIntro: { value: 1 },
          uTail: { value: new THREE.Color(0.27, 0.84, 0.63) },
        },
      });
      const pts = new THREE.Points(this.geo, mat);
      pts.frustumCulled = false;
      pts.visible = false;
      this.sm.scene.add(pts);
      this.trail.push(pts);
      this.mats.push(mat);
    }

    // 头部核心辉光（叠加层，保持锐利）
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    hg.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array([1.1]), 1));
    hg.setAttribute('aBright', new THREE.BufferAttribute(new Float32Array([1.2]), 1));
    hg.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array([0.7, 0.95, 1]), 3));
    this.headMat = new THREE.ShaderMaterial({
      vertexShader: GLOW_VERT,
      fragmentShader: GLOW_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uPixelRatio: { value: 1 } },
    });
    this.head = new THREE.Points(hg, this.headMat);
    this.head.frustumCulled = false;
    this.head.visible = false;
    this.sm.overlayScene.add(this.head);
  }

  get active(): boolean {
    return this.state !== 'idle';
  }

  /** 只读状态（验证用）：轨迹进度 / 尾迹长度 / 头部位置与画面边界 */
  info(): Record<string, unknown> {
    const margin = (180 / Math.max(1, window.innerHeight)) * this.sm.viewH;
    return {
      state: this.state,
      progress: +this.x.toFixed(3),
      trailFrac: +this.trailFrac.toFixed(3),
      head: [Math.round(this.headWorld.x), Math.round(this.headWorld.y)],
      half: [Math.round(this.sm.viewW / 2), Math.round(this.sm.viewH / 2)],
      margin: Math.round(margin),
      p0: [Math.round(this.path.p0.x), Math.round(this.path.p0.y)],
      p2: [Math.round(this.path.p2.x), Math.round(this.path.p2.y)],
    };
  }

  /**
   * 随机弧形轨迹：起点 p0 与终点 p2 延伸到视口之外，入场/离场均不可见
   */
  spawn(t: number, colorGold: boolean): void {
    const W = this.sm.viewW;
    const H = this.sm.viewH;
    const up = Math.random() < 0.5;
    const p0 = new THREE.Vector3(
      (-0.82 + Math.random() * 0.22) * W,
      ((up ? 0.08 : -0.45) + Math.random() * 0.3) * H,
      0.9
    );
    const p2 = new THREE.Vector3(
      (1.22 + Math.random() * 0.2) * W,
      ((up ? -0.42 : 0.08) + Math.random() * 0.32) * H,
      0.9
    );
    const mid = p0.clone().add(p2).multiplyScalar(0.5);
    const dirv = p2.clone().sub(p0).normalize();
    const perp = new THREE.Vector3(-dirv.y, dirv.x, 0);
    const sign = Math.random() < 0.5 ? -1 : 1;
    const p1 = mid.addScaledVector(perp, sign * (0.12 + Math.random() * 0.22) * H);
    this.path.p0.copy(p0);
    this.path.p1.copy(p1);
    this.path.p2.copy(p2);
    this.duration = 2.4 + Math.random() * 1.8;
    this.elapsed = 0;
    this.trailFrac = 0.1 + Math.random() * 0.1;
    this.collapseT = 0;
    this.proximity = 0;
    this.state = 'flying';
    for (const m of this.mats) {
      m.uniforms.uTrailFrac.value = this.trailFrac;
      m.uniforms.uCollapse.value = 0;
      (m.uniforms.uTail.value as THREE.Color).set(colorGold ? 0xf0c98c : 0x45d6a0);
    }
    this.head.visible = true;
    this.trail[0].visible = true;
    events.emit('meteor:spawn', { id: 0 });
    void t;
  }

  /** 触发 METEOR COLLAPSE 彩蛋 */
  collapse(anomalyPos: THREE.Vector3): void {
    if (this.state !== 'flying') return;
    this.state = 'collapse';
    this.collapseT = 0;
    for (const m of this.mats) m.uniforms.uAnomalyPos.value.copy(anomalyPos);
    this.trail[1].visible = false;
    this.trail[2].visible = false;
    events.emit('meteor:collapse', { id: 0 });
  }

  /** 点击命中：头部附近 */
  hitTest(pointerUV: THREE.Vector2): boolean {
    if (this.state !== 'flying') return false;
    const dx = (pointerUV.x - this.headUV.x) * this.sm.aspect;
    const dy = pointerUV.y - this.headUV.y;
    return Math.hypot(dx, dy) < 0.04;
  }

  /**
   * @returns 本帧对外状态：月球扰动强度、裂隙接近度、月尘推力方向
   */
  tick(dt: number, t: number, anomalyWorld: THREE.Vector3, anomalyRadius: number, moonUV: THREE.Vector2, moonRadiusSq: number, introTime: number): { moonDisturb: number; proximity: number; push: THREE.Vector3 } {
    const intro = THREE.MathUtils.clamp((introTime - 1.4) / 1.5, 0, 1);
    let moonDisturb = 0;
    let push = new THREE.Vector3();
    if (!this.active) return { moonDisturb, proximity: 0, push };

    if (this.state === 'flying') {
      this.elapsed += dt;
      this.x = this.elapsed / this.duration;
      const s = 1 - Math.pow(1 - Math.min(this.x, 1), 1.15); // 轻微减速
      for (const m of this.mats) m.uniforms.uS.value = s;
    } else {
      this.collapseT += dt / 1.4;
      for (const m of this.mats) m.uniforms.uCollapse.value = Math.min(this.collapseT, 1);
      if (this.collapseT >= 1.2) {
        this.deactivate();
        return { moonDisturb: 0, proximity: 0, push: new THREE.Vector3() };
      }
    }

    // 头部世界坐标
    const { p0, p1, p2 } = this.path;
    const sHead = this.mats[0].uniforms.uS.value;
    const xh = 1 - sHead;
    this.headWorld.set(0, 0, 0)
      .addScaledVector(p0, xh * xh)
      .addScaledVector(p1, 2 * xh * sHead)
      .addScaledVector(p2, sHead * sHead);
    this.headUV = this.sm.worldToUV(this.headWorld);

    // 销毁条件：进度 ≥ 1.38，或头部超出画面 180px 且尾迹已基本越界（末端完全离开轨迹终点）
    if (this.state === 'flying') {
      const margin = (180 / Math.max(1, window.innerHeight)) * this.sm.viewH;
      const headOut =
        Math.abs(this.headWorld.x) > this.sm.viewW / 2 + margin ||
        Math.abs(this.headWorld.y) > this.sm.viewH / 2 + margin;
      const tailPassed = this.x - this.trailFrac >= 1.0;
      if (this.x >= 1.38 || (headOut && tailPassed)) {
        this.deactivate();
        return { moonDisturb: 0, proximity: 0, push: new THREE.Vector3() };
      }
    }

    const posAttr = this.head.geometry.getAttribute('position') as THREE.BufferAttribute;
    posAttr.setXYZ(0, this.headWorld.x, this.headWorld.y, this.headWorld.z);
    posAttr.needsUpdate = true;
    this.headMat.uniforms.uPixelRatio.value = this.sm.renderer.getPixelRatio() * (this.state === 'collapse' ? 1.6 : 1.0);
    const bright = this.head.geometry.getAttribute('aBright') as THREE.BufferAttribute;
    bright.setX(0, this.state === 'collapse' ? 0.6 + Math.sin(this.collapseT * 10) * 0.4 : 1.2);
    bright.needsUpdate = true;

    // 与裂隙的接近度（缓动）
    const dAn = this.headWorld.distanceTo(anomalyWorld);
    const near = dAn < anomalyRadius * 1.7 ? 1 : 0;
    this.proximity += (near - this.proximity) * (1 - Math.exp(-dt * 6));

    // 月球扰动：空间衰减（仅在月球附近）
    const mdx = (this.headUV.x - moonUV.x) * this.sm.aspect;
    const mdy = this.headUV.y - moonUV.y;
    const md = Math.hypot(mdx, mdy);
    const fall = 1 - THREE.MathUtils.clamp((md - moonRadiusSq * 0.8) / (moonRadiusSq * 0.9), 0, 1);
    moonDisturb = fall * (this.state === 'collapse' ? 0.5 : 1);
    if (fall > 0) {
      const dirv = p2.clone().sub(p0).normalize();
      push.set(dirv.x, dirv.y, 0).multiplyScalar(fall * 0.35);
    }

    for (const m of this.mats) {
      const u = m.uniforms;
      u.uTime.value = t;
      u.uPixelRatio.value = this.sm.renderer.getPixelRatio();
      u.uIntro.value = intro;
      u.uProximity.value = this.proximity;
    }
    // 残影：仅在裂隙附近显现
    this.trail[1].visible = this.proximity > 0.03;
    this.trail[2].visible = this.proximity > 0.03;

    return { moonDisturb, proximity: this.proximity, push };
  }

  private deactivate(): void {
    this.state = 'idle';
    this.head.visible = false;
    for (const p of this.trail) p.visible = false;
    events.emit('meteor:gone');
  }

  /** 立即清除（重置） */
  clear(): void {
    if (this.active) this.deactivate();
  }

  dispose(): void {
    this.sm.overlayScene.remove(this.head);
    for (const p of this.trail) this.sm.scene.remove(p);
    this.geo.dispose();
    for (const m of this.mats) m.dispose();
    this.headMat.dispose();
    this.head.geometry.dispose();
  }
}

/**
 * MeteorSystem — 偶发流星事件调度
 * 默认 12–25s 间隔（受 METEOR FREQUENCY 影响），最多同时 2 颗。
 */
export class MeteorSystem {
  private meteors: Meteor[] = [];
  private nextAt: number | null = null;
  private firstDelay: number;

  constructor(private sm: SceneManager) {
    for (let i = 0; i < 2; i++) this.meteors.push(new Meteor(sm));
    this.firstDelay = ENV.reducedMotion ? 20 : 7;
  }

  active(): Meteor | null {
    return this.meteors.find((m) => m.active) ?? null;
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
  spawnNow(): boolean {
    const m = this.meteors.find((x) => !x.active);
    if (!m) return false;
    m.spawn(0, Math.random() < 0.3);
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
    let any = false;
    for (const m of this.meteors) {
      const r = m.tick(...args);
      acc.moonDisturb = Math.max(acc.moonDisturb, r.moonDisturb);
      acc.proximity = Math.max(acc.proximity, r.proximity);
      if (r.push.lengthSq() > 0) acc.push.copy(r.push);
      any = any || m.active;
    }
    // 调度
    if (introStarted) {
      if (this.nextAt === null) this.schedule(t, true);
      const at = this.nextAt ?? 0;
      if (t > at && !any) {
        this.spawnNow();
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
