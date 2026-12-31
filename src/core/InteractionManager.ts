import * as THREE from 'three';
import { visual, resetVisual, CHARSETS } from '../config/visualConfig';
import { events } from './EventManager';
import type { SceneManager } from './SceneManager';
import type { AnimationManager } from './AnimationManager';
import type { SpatialAnomaly } from '../scenes/SpatialAnomaly';
import type { Moon } from '../scenes/Moon';
import type { MeteorSystem } from '../scenes/Meteor';

/**
 * InteractionManager — 原生 Pointer Events + 键盘
 * 鼠标移动（阻尼视差）/ 裂隙拖动（惯性）/ 月球点击 / 流星点击 / 滚轮缩放 / 快捷键
 */
export class InteractionManager {
  /** 阻尼后的视差（NDC 尺度） */
  readonly parallax = new THREE.Vector2();
  private targetNDC = new THREE.Vector2();
  private pointerUV = new THREE.Vector2(-10, -10);
  private raycaster = new THREE.Raycaster();
  private zoomTarget = 1;
  private moved = 0;
  private touch = false;
  private prevProx = 0;

  onReset: (() => void) | null = null;
  onMoonPulse: ((x: number, y: number) => void) | null = null;

  constructor(
    private sm: SceneManager,
    private anim: AnimationManager,
    private anomaly: SpatialAnomaly,
    private moon: Moon,
    private meteors: MeteorSystem
  ) {
    const el = sm.renderer.domElement;
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);
    el.addEventListener('pointerleave', this.onLeave);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('touchstart', () => (this.touch = true), { passive: true });
    window.addEventListener('keydown', this.onKey);
  }

  // ---------------- 指针 ----------------
  private onMove = (e: PointerEvent): void => {
    const uv = this.sm.pointerToUV(e.clientX, e.clientY);
    this.pointerUV.copy(uv);
    this.targetNDC.set(uv.x * 2 - 1, uv.y * 2 - 1);
    this.moved += Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0);
    if (this.anomaly.dragging) {
      this.anomaly.dragTo(this.sm.uvToWorld(uv));
      return;
    }
    // hover：靠近裂隙 → ACTIVE；光标样式
    const world = this.sm.uvToWorld(uv);
    const nearAnomaly = this.anomaly.hitTest(world, 1.7);
    this.anomaly.setHover(nearAnomaly || this.touch);
    this.raycaster.setFromCamera(new THREE.Vector2(uv.x * 2 - 1, uv.y * 2 - 1), this.sm.camera);
    const overMoon = this.moon.hitTest(this.raycaster) !== null;
    const overMeteor = this.meteors.active()?.hitTest(uv) ?? false;
    this.sm.renderer.domElement.style.cursor =
      overMeteor || overMoon || nearAnomaly ? 'pointer' : 'default';
  };

  private onDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const uv = this.sm.pointerToUV(e.clientX, e.clientY);
    this.moved = 0;
    (e.target as Element).setPointerCapture?.(e.pointerId);

    // 1. 流星点击 → METEOR COLLAPSE
    if (this.meteors.tryCollapse(uv, this.anomaly.center)) return;

    // 2. 空间裂隙拖动
    const world = this.sm.uvToWorld(uv);
    if (this.anomaly.hitTest(world, 1.25)) {
      this.anomaly.beginDrag(world);
      return;
    }

    // 3. 月球点击 → 柔和脉冲
    this.raycaster.setFromCamera(new THREE.Vector2(uv.x * 2 - 1, uv.y * 2 - 1), this.sm.camera);
    const dir = this.moon.hitTest(this.raycaster);
    if (dir) {
      this.moon.pulse(dir);
      events.emit('moon:pulse', { x: uv.x, y: uv.y });
      this.onMoonPulse?.(uv.x, uv.y);
    }
  };

  private onUp = (e: PointerEvent): void => {
    if (this.anomaly.dragging) this.anomaly.endDrag();
    void e;
  };

  private onLeave = (): void => {
    this.anomaly.setHover(false);
    this.targetNDC.set(0, 0);
  };

  // ---------------- 滚轮：平滑缩放 ----------------
  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.zoomTarget = THREE.MathUtils.clamp(this.zoomTarget * (1 - e.deltaY * 0.0008), 0.6, 1.6);
  };

  // ---------------- 键盘 ----------------
  private onKey = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target as HTMLElement)?.tagName;
    const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    if (typing && e.key !== 'Escape') return;

    switch (e.key) {
      case ' ':
        e.preventDefault();
        visual.paused = !visual.paused;
        break;
      case 'r':
      case 'R':
        this.resetAll();
        break;
      case 'a':
      case 'A':
        if (typing) return; // select 内输入不受影响
        visual.asciiEnabled = !visual.asciiEnabled;
        break;
      case 'h':
      case 'H':
        if (typing) return;
        visual.hudVisible = !visual.hudVisible;
        break;
      case 'g':
      case 'G':
        if (typing) return;
        visual.gridVisible = !visual.gridVisible;
        break;
      case 'Escape':
        if (this.anomaly.dragging) this.anomaly.endDrag();
        events.emit('escape');
        break;
    }
  }

  resetAll(): void {
    resetVisual();
    this.zoomTarget = 1;
    this.anomaly.reset();
    this.meteors.reset();
    this.moon.mesh.rotation.y = 0;
    this.onReset?.();
    events.emit('reset');
  }

  /** 每帧：视差阻尼、缩放缓动 */
  tick(dt: number): void {
    const k = 1 - Math.exp(-dt * 3);
    this.parallax.lerp(this.targetNDC, k);
    const z = this.sm.camera.position.z;
    const targetZ = 12 / this.zoomTarget;
    if (Math.abs(z - targetZ) > 0.001) {
      this.sm.camera.position.z = z + (targetZ - z) * (1 - Math.exp(-dt * 4));
      this.sm.updateView();
      this.moon.layout();
    }
  }

  /** 流星穿越裂隙时由 main 调用 */
  noteMeteorProximity(prox: number, resonanceSeconds = 1.5): void {
    if (prox > 0.5 && this.prevProx <= 0.5) this.anomaly.resonance(resonanceSeconds);
    this.anomaly.setMeteorNear(prox > 0.3);
    this.prevProx = prox;
  }

  get pointer(): THREE.Vector2 {
    return this.pointerUV;
  }

  dispose(): void {
    const el = this.sm.renderer.domElement;
    el.removeEventListener('pointermove', this.onMove);
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointercancel', this.onUp);
    el.removeEventListener('pointerleave', this.onLeave);
    el.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKey);
    void this.anim;
    void CHARSETS;
  }
}
