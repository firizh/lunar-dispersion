import * as THREE from 'three';
import { CHARSETS } from '../config/visualConfig';

/**
 * CharacterMapper — ASCII 字符图集（Canvas 2D 预渲染）
 * 职责：把"亮度 → 字符"的映射固化到一张字形纹理中，供 GPU 采样。
 * 这是 Canvas 2D 在本项目中的正当用途：字形光栅化，而非逐帧绘制 DOM/文本。
 */
export class CharacterMapper {
  readonly cellPx = 64;
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  chars = '';
  glyphCount = 14;

  /** 月尘专用图集：字符集 + 逸散字符池（×、˙） */
  readonly DUST_EXTRA = ['×', '˙'];
  dustCanvas = document.createElement('canvas');
  dustTexture: THREE.CanvasTexture;
  dustCount = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.colorSpace = THREE.SRGBColorSpace;

    this.dustTexture = new THREE.CanvasTexture(this.dustCanvas);
    this.dustTexture.minFilter = THREE.LinearFilter;
    this.dustTexture.magFilter = THREE.LinearFilter;
    this.dustTexture.generateMipmaps = false;
    this.dustTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.dustTexture.wrapT = THREE.ClampToEdgeWrapping;

    this.build(0);
  }

  build(index: number): void {
    const set = CHARSETS[Math.max(0, Math.min(CHARSETS.length - 1, index))];
    this.chars = set.chars;
    this.glyphCount = set.chars.length;
    this.rasterize(this.canvas, this.texture, this.chars);
    // 月尘图集 = 字符集 + ×、˙
    this.dustCount = this.chars.length + this.DUST_EXTRA.length;
    this.rasterize(this.dustCanvas, this.dustTexture, this.chars + this.DUST_EXTRA.join(''));
  }

  private rasterize(canvas: HTMLCanvasElement, texture: THREE.CanvasTexture, chars: string): void {
    const ctx = canvas.getContext('2d')!;
    canvas.width = chars.length * this.cellPx;
    canvas.height = this.cellPx;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 ${Math.round(this.cellPx * 0.78)}px "JetBrains Mono", "IBM Plex Mono", ui-monospace, Menlo, Consolas, "Noto Sans SC", monospace`;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], i * this.cellPx + this.cellPx / 2, this.cellPx / 2 + 2);
    }
    texture.needsUpdate = true;
  }

  /** 亮度(0..1) → 字形索引（CPU 侧工具，HUD 调试用） */
  luminanceToIndex(lum: number): number {
    const c = Math.max(0, Math.min(1, lum));
    return Math.min(this.glyphCount - 1, Math.round(c * (this.glyphCount - 1)));
  }

  charFor(lum: number): string {
    return this.chars[this.luminanceToIndex(lum)] ?? ' ';
  }
}
