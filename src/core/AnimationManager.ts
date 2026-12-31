import { ENV } from '../config/visualConfig';

/**
 * AnimationManager — requestAnimationFrame 驱动
 * - Delta Time（钳制 0.05s，避免后台切回跳帧）
 * - 暂停（SPACE）时冻结场景时间，但仍持续渲染交互反馈
 * - 页面不可见时停摆，恢复时重置时钟
 * - prefers-reduced-motion 降低时间流速
 */
export type Tick = (dt: number, t: number) => void;

export class AnimationManager {
  private ticks: Tick[] = [];
  private raf = 0;
  private last = 0;
  private clock = 0;
  private running = false;
  private visibilityHandler = () => this.onVisibility();

  timeScale = ENV.reducedMotion ? 0.35 : 1;
  paused = false;
  /** 外部暂停条件（如 visual.paused），每帧查询 */
  pauseFlag: (() => boolean) | null = null;

  fps = 60;
  private fpsAccum = 0;
  private fpsFrames = 0;

  start(): void {
    if (this.running) return;
    this.running = true;
    document.addEventListener('visibilitychange', this.visibilityHandler);
    this.last = performance.now();
    this.loop(this.last);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.visibilityHandler);
  }

  add(tick: Tick): () => void {
    this.ticks.push(tick);
    return () => {
      const i = this.ticks.indexOf(tick);
      if (i >= 0) this.ticks.splice(i, 1);
    };
  }

  /** 场景累计时间（暂停时冻结） */
  get time(): number {
    return this.clock;
  }

  /** 验证用：直接推进场景时钟（无头软件渲染下避免按真实时间等待） */
  advance(seconds: number): void {
    this.clock += seconds;
  }

  private onVisibility(): void {
    if (document.hidden) {
      cancelAnimationFrame(this.raf);
      this.running = false;
    } else if (!this.running) {
      this.running = true;
      this.last = performance.now();
      this.loop(this.last);
    }
  }

  private loop = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);

    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.05) dt = 0.05;

    // FPS
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    const scaled = dt * this.timeScale;
    const frozen = this.paused || (this.pauseFlag?.() ?? false);
    if (!frozen) this.clock += scaled;

    for (const tick of this.ticks) tick(frozen ? 0 : scaled, this.clock);
  };
}
