/**
 * visualConfig — 全局视觉状态（唯一数据源）
 * 所有 HUD / 控制台调节项直接写入此对象，各渲染模块每帧读取。
 */

export type VisualMode = 'mono' | 'spectrum';
export type PrismState = 'DORMANT' | 'ACTIVE' | 'RESONANCE';

export interface VisualState {
  // 光学（裂隙旋转角不在此处：仅由按住顶点拖拽驱动，见 SpatialAnomaly）
  dispersion: number; // 共振光锥半宽 / RGB 重影强度 0–1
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

/** 质量档位：粒子数量、dpr 上限（月尘：桌面 128 / 移动 72；星云固定层 2800/1300，流动层 1200/580） */
export const QUALITY = ENV.mobile || ENV.lowPower
  ? { dprCap: 1.5, nebulaFlow: 580, nebulaStatic: 1300, stars: [1500, 700, 160], dust: 72, cell: 8 }
  : { dprCap: 1.75, nebulaFlow: 1200, nebulaStatic: 2800, stars: [2600, 1100, 240], dust: 128, cell: 7 };

/** 星云：流动层循环边界（视口分数，超出显示范围后才淡出回卷） */
export const NEBULA_WRAP = { min: -0.26, max: 1.26, fadeBand: 0.1 };

/** 共振态持续秒数（激发共振按钮 / 点击流星） */
export const RESONANCE_SECONDS = 4.6;

/** 不可见彩光射线：半宽 = along * (0.14 + dispersion * 0.24) + 24px */
export const CONE = { spreadBase: 0.14, spreadDisp: 0.24, px: 24 };
