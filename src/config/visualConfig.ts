/**
 * visualConfig — 全局视觉状态（唯一数据源）
 * 所有 HUD / 控制台调节项直接写入此对象，各渲染模块每帧读取。
 */

export type VisualMode = 'mono' | 'spectrum' | 'density';
export type PrismState = 'DORMANT' | 'ACTIVE' | 'RESONANCE';

export interface VisualState {
  // 光学
  prismAngle: number; // 空间裂隙旋转角（度）
  dispersion: number; // RGB 通道分离强度 0–1
  lightIntensity: number; // 光谱照射强度 0–2
  meteorFrequency: number; // 流星出现频率倍率 0–2

  // ASCII
  charsetIndex: number; // 字符集索引
  asciiDensity: number; // 字符矩阵密度（cell 尺寸的倒数因子）
  mode: VisualMode;
  asciiEnabled: boolean;

  // 高级
  starfieldSpeed: number; // 星场/星云漂浮速度
  distortionStrength: number; // 裂隙内部空间扭曲强度

  // 系统开关（键盘）
  hudVisible: boolean;
  gridVisible: boolean;
  paused: boolean;
}

export const visual: VisualState = {
  prismAngle: 0,
  dispersion: 0.55,
  lightIntensity: 1.0,
  meteorFrequency: 1.0,
  charsetIndex: 0,
  asciiDensity: 1.0,
  mode: 'spectrum',
  asciiEnabled: true,
  starfieldSpeed: 1.0,
  distortionStrength: 1.0,
  hudVisible: true,
  gridVisible: false,
  paused: false,
};

export const DEFAULT_VISUAL: Readonly<VisualState> = { ...visual };

export function resetVisual(): void {
  Object.assign(visual, DEFAULT_VISUAL);
}

/** 按亮度递增排列的 ASCII 字符集（进入图集） */
export const CHARSETS: { name: string; chars: string }[] = [
  { name: 'CLASSIC', chars: '.,:;-~+*x%#@W' },
  { name: 'DENSE', chars: ".`'\"^:;!i|/\\tf#%@" },
  { name: 'MINIMAL', chars: '.,:;+*#@' },
  { name: 'GLYPH', chars: '·:;≠≈+×%#≡W' },
];

/** 设计基准下的构图锚点（视口分数坐标） */
export const LAYOUT = {
  moon: { x: 0.78, y: 0.91, diameter: 0.7 }, // 月球中心 / 直径（占视口高度）
  anomaly: { x: 0.5, y: 0.34, radius: 0.13 }, // 裂隙中心 / 外接圆半径（占视口高度）
};

/** 首屏构图基准 */
export const DESIGN = { width: 1440, height: 900 };

/** 颜色常量（与 CSS :root 对齐） */
export const COLORS = {
  void: '#04060b',
  space: '#080d17',
  moon: '#d4dee9',
  ascii: '#a7b8cc',
  cyan: '#7de3f5',
  blue: '#7d9eff',
  violet: '#a99aff',
  gold: '#f0c98c',
  electricBlue: '#54c8ff',
  emerald: '#45d6a0',
  anomalyViolet: '#a88aff',
} as const;

/** 环境探测 */
export const ENV = {
  mobile: /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent),
  reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  lowPower: (navigator.hardwareConcurrency ?? 8) <= 4,
};

/** 质量档位：粒子数量、dpr 上限 */
export const QUALITY = ENV.mobile || ENV.lowPower
  ? { dprCap: 1.5, nebula: 4200, stars: [1500, 700, 160], dust: 46, cell: 8 }
  : { dprCap: 1.75, nebula: 11000, stars: [2600, 1100, 240], dust: 90, cell: 7 };
