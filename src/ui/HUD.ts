import { events } from '../core/EventManager';
import { visual } from '../config/visualConfig';
import { t, applyI18n, toggleLang } from '../i18n';
import { lightPhase, type LightPhase } from '../ascii/SpectrumMapper';

const PHASE_KEY: Record<LightPhase, string> = {
  WHITE: 'light.white',
  REFRACTION: 'light.refraction',
  ILLUMINATION: 'light.illumination',
  DISPERSION: 'light.dispersion',
  RESTORATION: 'light.restoration',
};
const PRISM_KEY: Record<string, string> = { DORMANT: 'state.dormant', ACTIVE: 'state.active', RESONANCE: 'state.resonance' };

/**
 * HUD — 极简抬头显示（双语实时切换）
 * 标题 / 副标题 / 纯净无框遥测 / 快捷键提示 / 语言切换 / 事件提示
 */
export class HUD {
  readonly el: HTMLElement;
  /** 右上角按钮组（语言切换 + 控制台入口） */
  readonly topright: HTMLElement;
  readonly langButton: HTMLButtonElement;
  private toastEl: HTMLElement;
  private prism: HTMLElement;
  private light: HTMLElement;
  private spectrum: HTMLElement;
  private system: HTMLElement;
  private toastTimer = 0;
  private lastPrism = 'DORMANT';
  private lastPhase: LightPhase = 'WHITE';
  private lastLevel = -1;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.innerHTML = `
      <div class="hud-title">
        <h1>LUNAR DISPERSION</h1>
        <p><span data-i18n="app.subtitle.a"></span><br/><span data-i18n="app.subtitle.b"></span></p>
      </div>
      <div class="hud-topright"></div>
      <div class="hud-data">
        <div><span data-i18n="hud.sector"></span><b>07-A</b></div>
        <div><span data-i18n="hud.light"></span><b class="lit" data-k="light">WHITE</b></div>
        <div><span data-i18n="hud.prism"></span><b data-k="prism">DORMANT</b></div>
        <div><span data-i18n="hud.spectrum"></span><b data-k="spectrum">SPECTRUM</b></div>
        <div><span data-i18n="hud.system"></span><b data-k="system">ONLINE</b></div>
      </div>
      <div class="hud-hint glass"><kbd>SPACE</kbd><span data-i18n="hints.keys"></span></div>
      <div class="hud-toast glass"></div>`;
    parent.appendChild(this.el);
    this.topright = this.el.querySelector('.hud-topright') as HTMLElement;

    this.langButton = document.createElement('button');
    this.langButton.className = 'lang-button glass';
    this.langButton.setAttribute('data-i18n', 'lang.switch');
    this.langButton.addEventListener('click', () => {
      toggleLang();
    });
    this.topright.appendChild(this.langButton);

    this.toastEl = this.el.querySelector('.hud-toast') as HTMLElement;
    this.prism = this.el.querySelector('[data-k="prism"]') as HTMLElement;
    this.light = this.el.querySelector('[data-k="light"]') as HTMLElement;
    this.spectrum = this.el.querySelector('[data-k="spectrum"]') as HTMLElement;
    this.system = this.el.querySelector('[data-k="system"]') as HTMLElement;

    events.on('anomaly:state', ({ label }) => {
      this.lastPrism = label;
      this.renderPrism();
    });
    events.on('toast', (msg) => this.toast(msg));
    events.on('reset', () => this.applyVisibility());
    events.on('lang', () => this.applyLang());
    this.applyLang();
  }

  private renderPrism(): void {
    this.prism.textContent = t(PRISM_KEY[this.lastPrism]);
    this.prism.className = this.lastPrism === 'RESONANCE' ? 'warn' : this.lastPrism === 'ACTIVE' ? 'lit' : '';
  }

  private applyLang(): void {
    applyI18n(this.el);
    this.renderPrism();
    this.refresh(-1, this.lastPhase, Math.max(0, this.lastLevel));
  }

  setLight(phase: LightPhase, level: number): void {
    this.lastPhase = phase;
    this.light.textContent = phase === 'WHITE' ? t(PHASE_KEY[phase]) : `${t(PHASE_KEY[phase])} ${(level * 100) | 0}%`;
    this.light.className = phase === 'WHITE' ? '' : 'lit';
  }

  /** 每秒刷新：FPS / 光照状态 / 模式 */
  refresh(fps: number, phase: LightPhase, resLevel: number): void {
    this.setLight(phase, resLevel);
    const mode = t(visual.mode === 'mono' ? 'mode.mono' : 'mode.spectrum');
    const ascii = `${visual.asciiEnabled ? 'ASCII ON' : 'ASCII OFF'}`;
    this.spectrum.textContent = `${mode} · ${ascii}`;
    const paused = visual.paused;
    this.system.textContent = paused ? t('sys.paused') : `${t('sys.online')} · ${fps} FPS`;
    this.system.className = paused ? 'warn' : '';
    this.applyVisibility();
  }

  applyVisibility(): void {
    this.el.classList.toggle('hidden', !visual.hudVisible);
  }

  /** 不打断观察的短暂事件提示（如：一次事件已被记录。） */
  toast(key: string, seconds = 3.6): void {
    this.toastEl.textContent = t(key);
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), seconds * 1000);
  }

  dispose(): void {
    this.el.remove();
  }
}
