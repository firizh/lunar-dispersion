import { events } from '../core/EventManager';
import { visual, CHARSETS } from '../config/visualConfig';
import type { VisualMode } from '../config/visualConfig';
import { t, applyI18n } from '../i18n';

type Getter = () => number;
type Setter = (v: number) => void;

/**
 * ControlPanel — OPTICAL CONSOLE（高透明毛玻璃 · 双语实时切换）
 * 默认折叠为一个小入口；所有调节项直接写入 visual 状态 → 每帧生效。
 * 注：PRISM ANGLE 滑块已移除——裂隙角度仅由按住顶点拖拽驱动。
 */
export class ControlPanel {
  readonly entry: HTMLElement;
  readonly panel: HTMLElement;
  private isOpen = false;
  private vals = new Map<HTMLInputElement, { get: Getter; fmt: (v: number) => string }>();
  private modeBtns: { btn: HTMLButtonElement; mode: VisualMode }[] = [];
  private select: HTMLSelectElement | null = null;

  constructor(
    entryParent: HTMLElement,
    private actions: { spawnMeteor: () => void; resonance: () => void; reset: () => void }
  ) {
    this.entry = document.createElement('button');
    this.entry.className = 'console-entry glass';
    this.entry.setAttribute('data-i18n', 'console.entry');
    this.entry.addEventListener('click', () => this.toggle());

    this.panel = document.createElement('div');
    this.panel.className = 'console glass';
    this.panel.innerHTML = `
      <h2 data-i18n="console.title">OPTICAL CONSOLE</h2>
      <div class="console-sub" data-i18n="console.sub">SECTOR 07-A · OBSERVATORY LINK</div>
      <div class="sec" data-i18n="console.sec.optics">OPTICS</div>
      <div data-rows="optics"></div>
      <div class="sec" data-i18n="console.sec.ascii">ASCII MATRIX</div>
      <div data-rows="ascii"></div>
      <div class="sec" data-i18n="console.sec.adv">ADVANCED</div>
      <div data-rows="adv"></div>
      <div class="btns">
        <button data-act="meteor" data-i18n="b.meteor">SPAWN METEOR</button>
        <button data-act="resonance" data-i18n="b.resonance">TRIGGER RESONANCE</button>
        <button data-act="reset" data-i18n="b.reset">RESET (R)</button>
      </div>`;
    this.panel.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.panel.addEventListener('wheel', (e) => e.stopPropagation());
    this.panel.querySelector('[data-act="meteor"]')!.addEventListener('click', () => this.actions.spawnMeteor());
    this.panel.querySelector('[data-act="resonance"]')!.addEventListener('click', () => this.actions.resonance());
    this.panel.querySelector('[data-act="reset"]')!.addEventListener('click', () => this.actions.reset());

    const optics = this.panel.querySelector('[data-rows="optics"]') as HTMLElement;
    this.slider(optics, 'p.dispersion', 0, 1, 0.01, () => visual.dispersion, (v) => (visual.dispersion = v), (v) => v.toFixed(2));
    this.slider(optics, 'p.light', 0, 2, 0.05, () => visual.lightIntensity, (v) => (visual.lightIntensity = v), (v) => `×${v.toFixed(2)}`);
    this.slider(optics, 'p.meteor', 0, 2, 0.05, () => visual.meteorFrequency, (v) => (visual.meteorFrequency = v), (v) => `×${v.toFixed(2)}`);

    const ascii = this.panel.querySelector('[data-rows="ascii"]') as HTMLElement;
    this.select = document.createElement('select');
    for (let i = 0; i < CHARSETS.length; i++) {
      const o = document.createElement('option');
      o.value = String(i);
      o.textContent = `${CHARSETS[i].name}  ${CHARSETS[i].chars}`;
      this.select.appendChild(o);
    }
    this.select.addEventListener('change', () => {
      visual.charsetIndex = Number(this.select!.value);
      events.emit('charset:change');
    });
    const charsetRow = document.createElement('div');
    charsetRow.className = 'row';
    charsetRow.innerHTML = `<label data-i18n="p.charset">ASCII CHARACTER SET</label><span class="val"></span>`;
    charsetRow.appendChild(this.select);
    ascii.appendChild(charsetRow);
    this.slider(ascii, 'p.density', 0.6, 1.6, 0.02, () => visual.asciiDensity, (v) => (visual.asciiDensity = v), (v) => v.toFixed(2));

    const modeRow = document.createElement('div');
    modeRow.className = 'row';
    modeRow.innerHTML = `<label data-i18n="p.mode">VISUAL MODE</label><span class="val"></span>`;
    const sw = document.createElement('div');
    sw.className = 'mode-switch';
    for (const m of ['mono', 'spectrum'] as VisualMode[]) {
      const b = document.createElement('button');
      b.setAttribute('data-i18n', `mode.${m}`);
      b.addEventListener('click', () => {
        visual.mode = m;
        this.syncMode();
      });
      sw.appendChild(b);
      this.modeBtns.push({ btn: b, mode: m });
    }
    modeRow.appendChild(sw);
    ascii.appendChild(modeRow);

    const adv = this.panel.querySelector('[data-rows="adv"]') as HTMLElement;
    this.slider(adv, 'p.starfield', 0, 3, 0.05, () => visual.starfieldSpeed, (v) => (visual.starfieldSpeed = v), (v) => `×${v.toFixed(2)}`);
    this.slider(adv, 'p.distortion', 0, 2, 0.05, () => visual.distortionStrength, (v) => (visual.distortionStrength = v), (v) => v.toFixed(2));

    this.syncMode();
    events.on('reset', () => this.apply());
    events.on('escape', () => this.close());
    events.on('lang', () => this.applyLang());
    this.applyLang();

    entryParent.appendChild(this.entry);
    document.getElementById('hud')!.appendChild(this.panel);
  }

  private slider(parent: HTMLElement, key: string, min: number, max: number, step: number, get: Getter, set: Setter, fmt: (v: number) => string): void {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<label data-i18n="${key}"></label><span class="val">${fmt(get())}</span>`;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(get());
    input.addEventListener('input', () => set(Number(input.value)));
    row.appendChild(input);
    parent.appendChild(row);
    this.vals.set(input, { get, fmt });
  }

  private refreshVals(): void {
    for (const [input, { get, fmt }] of this.vals) {
      const val = (input.parentElement as HTMLElement).querySelector('.val') as HTMLElement;
      val.textContent = fmt(get());
    }
  }

  private syncMode(): void {
    this.modeBtns.forEach(({ btn, mode }) => btn.classList.toggle('active', mode === visual.mode));
  }

  /** 从 visual 重新同步所有控件（R 重置后） */
  apply(): void {
    for (const [input, { get }] of this.vals) input.value = String(get());
    if (this.select) this.select.value = String(visual.charsetIndex);
    this.syncMode();
    this.refreshVals();
  }

  /** 语言切换：重写所有 data-i18n 文本（入口按钮自身也需显式重写） */
  private applyLang(): void {
    applyI18n(this.panel);
    this.entry.textContent = t(this.isOpen ? 'console.close' : 'console.entry');
    this.refreshVals();
  }

  toggle(): void {
    this.isOpen ? this.close() : this.open();
  }

  open(): void {
    this.isOpen = true;
    this.panel.classList.add('open');
    this.entry.textContent = t('console.close');
    this.apply();
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.panel.classList.remove('open');
    this.entry.textContent = t('console.entry');
  }

  get openState(): boolean {
    return this.isOpen;
  }

  /** 每秒刷新数值显示（被动同步） */
  tick(): void {
    if (this.isOpen) this.refreshVals();
  }
}
