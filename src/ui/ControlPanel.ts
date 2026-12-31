import { events } from '../core/EventManager';
import { visual, CHARSETS } from '../config/visualConfig';
import type { VisualMode } from '../config/visualConfig';

type Getter = () => number;
type Setter = (v: number) => void;

/**
 * ControlPanel — OPTICAL CONSOLE
 * 默认折叠为一个小入口；所有调节项直接写入 visual 状态 → 每帧生效。
 */
export class ControlPanel {
  readonly entry: HTMLElement;
  readonly panel: HTMLElement;
  private isOpen = false;
  private prismSlider: HTMLInputElement | null = null;
  private vals = new Map<HTMLInputElement, { get: Getter; fmt: (v: number) => string }>();
  private modeBtns: HTMLButtonElement[] = [];
  private select: HTMLSelectElement | null = null;

  constructor(
    parent: HTMLElement,
    private actions: { spawnMeteor: () => void; reset: () => void }
  ) {
    this.entry = document.createElement('button');
    this.entry.className = 'console-entry';
    this.entry.textContent = '◈ OPTICAL CONSOLE';
    this.entry.addEventListener('click', () => this.toggle());
    this.entry.style.pointerEvents = 'auto';

    this.panel = document.createElement('div');
    this.panel.className = 'console';
    this.panel.innerHTML = `
      <h2>OPTICAL CONSOLE</h2>
      <div class="console-sub">SECTOR 07-A · OBSERVATORY LINK</div>
      <div class="sec">OPTICS</div>
      <div data-rows="optics"></div>
      <div class="sec">ASCII MATRIX</div>
      <div data-rows="ascii"></div>
      <div class="sec">ADVANCED</div>
      <div data-rows="adv"></div>
      <div class="btns">
        <button data-act="meteor">SPAWN METEOR</button>
        <button data-act="reset">RESET (R)</button>
      </div>`;
    this.panel.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.panel.addEventListener('wheel', (e) => e.stopPropagation());
    this.panel.querySelector('[data-act="meteor"]')!.addEventListener('click', () => this.actions.spawnMeteor());
    this.panel.querySelector('[data-act="reset"]')!.addEventListener('click', () => this.actions.reset());

    const optics = this.panel.querySelector('[data-rows="optics"]') as HTMLElement;
    this.prismSlider = this.slider(optics, 'PRISM ANGLE', 0, 360, 1, () => visual.prismAngle, (v) => (visual.prismAngle = v), (v) => `${Math.round(v)}°`).first;
    this.slider(optics, 'DISPERSION', 0, 1, 0.01, () => visual.dispersion, (v) => (visual.dispersion = v), (v) => v.toFixed(2));
    this.slider(optics, 'LIGHT INTENSITY', 0, 2, 0.05, () => visual.lightIntensity, (v) => (visual.lightIntensity = v), (v) => `×${v.toFixed(2)}`);
    this.slider(optics, 'METEOR FREQUENCY', 0, 2, 0.05, () => visual.meteorFrequency, (v) => (visual.meteorFrequency = v), (v) => `×${v.toFixed(2)}`);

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
    charsetRow.innerHTML = `<label>ASCII CHARACTER SET</label><span class="val"></span>`;
    charsetRow.appendChild(this.select);
    ascii.appendChild(charsetRow);
    this.slider(ascii, 'ASCII DENSITY', 0.6, 1.6, 0.02, () => visual.asciiDensity, (v) => (visual.asciiDensity = v), (v) => v.toFixed(2));

    const modeRow = document.createElement('div');
    modeRow.className = 'row';
    modeRow.innerHTML = `<label>VISUAL MODE</label><span class="val"></span>`;
    const sw = document.createElement('div');
    sw.className = 'mode-switch';
    for (const m of ['mono', 'spectrum', 'density'] as VisualMode[]) {
      const b = document.createElement('button');
      b.textContent = m.toUpperCase();
      b.addEventListener('click', () => {
        visual.mode = m;
        this.syncMode();
      });
      sw.appendChild(b);
      this.modeBtns.push(b);
    }
    modeRow.appendChild(sw);
    ascii.appendChild(modeRow);

    const adv = this.panel.querySelector('[data-rows="adv"]') as HTMLElement;
    this.slider(adv, 'STARFIELD SPEED', 0, 3, 0.05, () => visual.starfieldSpeed, (v) => (visual.starfieldSpeed = v), (v) => `×${v.toFixed(2)}`);
    this.slider(adv, 'DISTORTION STRENGTH', 0, 2, 0.05, () => visual.distortionStrength, (v) => (visual.distortionStrength = v), (v) => v.toFixed(2));

    this.syncMode();
    events.on('anomaly:angle', (deg) => {
      if (this.prismSlider && !this.draggingSlider()) this.prismSlider.value = String(deg);
      this.refreshVals();
    });
    events.on('reset', () => this.apply());
    events.on('escape', () => this.close());

    parent.appendChild(this.entry);
    parent.appendChild(this.panel);
  }

  private draggingSlider(): boolean {
    return document.activeElement?.tagName === 'INPUT' && (document.activeElement as HTMLInputElement).type === 'range';
  }

  private slider(parent: HTMLElement, label: string, min: number, max: number, step: number, get: Getter, set: Setter, fmt: (v: number) => string): { first: HTMLInputElement } {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<label>${label}</label><span class="val">${fmt(get())}</span>`;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(get());
    const val = row.querySelector('.val') as HTMLElement;
    input.addEventListener('input', () => set(Number(input.value)));
    row.appendChild(input);
    parent.appendChild(row);
    this.vals.set(input, { get, fmt });
    void val;
    return { first: input };
  }

  private refreshVals(): void {
    for (const [input, { get, fmt }] of this.vals) {
      const val = (input.parentElement as HTMLElement).querySelector('.val') as HTMLElement;
      val.textContent = fmt(get());
    }
  }

  private syncMode(): void {
    this.modeBtns.forEach((b, i) => b.classList.toggle('active', ['mono', 'spectrum', 'density'][i] === visual.mode));
  }

  /** 从 visual 重新同步所有控件（R 重置后） */
  apply(): void {
    for (const [input, { get }] of this.vals) input.value = String(get());
    if (this.select) this.select.value = String(visual.charsetIndex);
    this.syncMode();
    this.refreshVals();
  }

  toggle(): void {
    this.isOpen ? this.close() : this.open();
  }

  open(): void {
    this.isOpen = true;
    this.panel.classList.add('open');
    this.entry.textContent = '◈ CLOSE CONSOLE  [ESC]';
    this.apply();
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.panel.classList.remove('open');
    this.entry.textContent = '◈ OPTICAL CONSOLE';
  }

  get openState(): boolean {
    return this.isOpen;
  }

  /** 每秒刷新数值显示（被动同步） */
  tick(): void {
    if (this.isOpen) this.refreshVals();
  }
}

