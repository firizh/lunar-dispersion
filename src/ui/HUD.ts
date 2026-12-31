import { events } from '../core/EventManager';
import { visual } from '../config/visualConfig';
import type { LightPhase } from '../ascii/SpectrumMapper';

/**
 * HUD — 极简抬头显示
 * 标题 / 辅助数据 / 快捷键提示 / 事件提示；不破坏沉浸感。
 */
export class HUD {
  readonly el: HTMLElement;
  private toastEl: HTMLElement;
  private prism: HTMLElement;
  private light: HTMLElement;
  private spectrum: HTMLElement;
  private system: HTMLElement;
  private toastTimer = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.innerHTML = `
      <div class="hud-title">
        <h1>LUNAR DISPERSION</h1>
        <p>AN INTERACTIVE STUDY<br/>OF LIGHT &amp; COSMOS</p>
      </div>
      <div class="hud-data">
        <div>SECTOR<b>07-A</b></div>
        <div>LIGHT<b class="lit" data-k="light">WHITE</b></div>
        <div>PRISM<b data-k="prism">DORMANT</b></div>
        <div>SPECTRUM<b data-k="spectrum">RGB · SPECTRUM</b></div>
        <div>SYSTEM<b data-k="system">ONLINE</b></div>
      </div>
      <div class="hud-hint">
        <kbd>SPACE</kbd> 暂停 · <kbd>A</kbd> ASCII · <kbd>H</kbd> HUD · <kbd>G</kbd> 网格 · <kbd>R</kbd> 重置 · 拖动裂隙 / 点击月球与流星 · 滚轮缩放
      </div>
      <div class="hud-toast"></div>`;
    parent.appendChild(this.el);
    this.toastEl = this.el.querySelector('.hud-toast') as HTMLElement;
    this.prism = this.el.querySelector('[data-k="prism"]') as HTMLElement;
    this.light = this.el.querySelector('[data-k="light"]') as HTMLElement;
    this.spectrum = this.el.querySelector('[data-k="spectrum"]') as HTMLElement;
    this.system = this.el.querySelector('[data-k="system"]') as HTMLElement;

    events.on('anomaly:state', ({ label }) => this.setPrism(label));
    events.on('toast', (msg) => this.toast(msg));
    events.on('reset', () => this.applyVisibility());
  }

  setPrism(label: string): void {
    this.prism.textContent = label;
    this.prism.className = label === 'RESONANCE' ? 'warn' : label === 'ACTIVE' ? 'lit' : '';
  }

  setLight(phase: LightPhase, level: number): void {
    this.light.textContent = phase === 'WHITE' ? 'WHITE' : `${phase} ${(level * 100) | 0}%`;
    this.light.className = phase === 'WHITE' ? '' : 'lit';
  }

  /** 每秒刷新：FPS / 光照状态 / 模式 */
  refresh(fps: number, phase: LightPhase, beamLevel: number): void {
    this.setLight(phase, beamLevel);
    this.spectrum.textContent = `${visual.mode.toUpperCase()} · ${visual.asciiEnabled ? 'ASCII ON' : 'ASCII OFF'}`;
    const paused = visual.paused;
    this.system.textContent = paused ? 'PAUSED' : `ONLINE · ${fps} FPS`;
    this.system.className = paused ? 'warn' : '';
    this.applyVisibility();
  }

  applyVisibility(): void {
    this.el.classList.toggle('hidden', !visual.hudVisible);
  }

  /** 不打断观察的短暂事件提示（如：AN EVENT HAS BEEN RECORDED.） */
  toast(msg: string, seconds = 3.6): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), seconds * 1000);
  }

  dispose(): void {
    this.el.remove();
  }
}
