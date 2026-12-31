import type { VisualMode } from '../config/visualConfig';

/**
 * SpectrumMapper — 光谱通道 → 视觉映射（TS 侧）
 * 与 shaders/dispersion.ts 的 GLSL 映射保持同一艺术意图。
 */
export interface Channel {
  key: 'R' | 'G' | 'B' | 'V';
  label: string;
  color: [number, number, number];
  brightness: number;
  note: string;
}

export const CHANNELS: Channel[] = [
  { key: 'R', label: 'RED', color: [1.0, 0.42, 0.36], brightness: 1.0, note: '暖红 · 亮部突出' },
  { key: 'G', label: 'GREEN', color: [0.27, 0.84, 0.63], brightness: 0.84, note: '翠绿 · 对比明显' },
  { key: 'B', label: 'BLUE', color: [0.49, 0.62, 1.0], brightness: 0.9, note: '冷蓝 · 柔和清晰' },
  { key: 'V', label: 'VIOLET', color: [0.66, 0.54, 1.0], brightness: 0.7, note: '紫 · 边缘色差' },
];

export const MODES: VisualMode[] = ['mono', 'spectrum', 'density'];

export function modeToUniform(mode: VisualMode): number {
  switch (mode) {
    case 'mono':
      return 0;
    case 'density':
      return 2;
    default:
      return 1;
  }
}

/** 光照状态机：WHITE → REFRACTION → ILLUMINATION → DISPERSION → RESTORATION */
export type LightPhase = 'WHITE' | 'REFRACTION' | 'ILLUMINATION' | 'DISPERSION' | 'RESTORATION';

export function lightPhase(beamLevel: number, dispersion: number, resonance: boolean): LightPhase {
  if (beamLevel <= 0.01) return 'WHITE';
  if (resonance && dispersion > 0.2) return 'DISPERSION';
  if (beamLevel < 0.35) return beamLevel > 0 ? 'REFRACTION' : 'WHITE';
  if (beamLevel >= 0.98) return 'ILLUMINATION';
  return 'RESTORATION';
}
