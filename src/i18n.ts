import { events, type Lang } from './core/EventManager';

/**
 * i18n — 集中式双语字典
 * 每个键按 [中文, English] 存放；默认中文。
 * 任何带 data-i18n 属性的元素由 applyI18n 实时重写文本。
 */
const DICT: Record<string, [string, string]> = {
  // 副标题 / 加载
  'app.subtitle.a': ['一项关于光与宇宙的', 'AN INTERACTIVE STUDY'],
  'app.subtitle.b': ['交互研究', 'OF LIGHT & COSMOS'],
  'loader.init': ['正在初始化观测站', 'INITIALIZING OBSERVATORY'],
  'loader.stars': ['正在加载星场', 'LOADING STAR FIELD'],
  'loader.anomaly': ['正在校准空间裂隙', 'CALIBRATING ANOMALY'],
  'loader.ascii': ['正在生成 ASCII 矩阵', 'GENERATING ASCII MATRIX'],
  'loader.ready': ['光学系统就绪。', 'OPTICAL SYSTEM READY.'],
  // 遥测标签
  'hud.sector': ['扇区', 'SECTOR'],
  'hud.light': ['光照', 'LIGHT'],
  'hud.prism': ['棱镜', 'PRISM'],
  'hud.spectrum': ['光谱', 'SPECTRUM'],
  'hud.system': ['系统', 'SYSTEM'],
  // 状态词
  'state.dormant': ['休眠', 'DORMANT'],
  'state.active': ['活跃', 'ACTIVE'],
  'state.resonance': ['共振', 'RESONANCE'],
  'light.white': ['白光', 'WHITE'],
  'light.refraction': ['折射', 'REFRACTION'],
  'light.illumination': ['照射', 'ILLUMINATION'],
  'light.dispersion': ['色散', 'DISPERSION'],
  'light.restoration': ['恢复', 'RESTORATION'],
  'sys.online': ['在线', 'ONLINE'],
  'sys.paused': ['已暂停', 'PAUSED'],
  'mode.mono': ['单色', 'MONO'],
  'mode.spectrum': ['光谱', 'SPECTRUM'],
  // 提示
  'hints.keys': [
    'SPACE 暂停 · A 切换 ASCII · H 显隐 HUD · G 网格 · R 重置 · 按住顶点旋转 / 拖动裂隙 / 点击月球与流星 · 滚轮缩放',
    'SPACE pause · A ASCII · H HUD · G grid · R reset · drag a vertex to rotate / drag inside to move · click moon & meteor · wheel zoom',
  ],
  'toast.event': ['一次事件已被记录。', 'AN EVENT HAS BEEN RECORDED.'],
  'toast.context': ['渲染上下文丢失——切换到降级画面。', 'RENDERER CONTEXT LOST — SWITCHING TO FALLBACK.'],
  // 控制台
  'console.entry': ['◈ 光学控制台', '◈ OPTICAL CONSOLE'],
  'console.close': ['◈ 关闭控制台  [ESC]', '◈ CLOSE CONSOLE  [ESC]'],
  'console.title': ['光学控制台', 'OPTICAL CONSOLE'],
  'console.sub': ['07-A 扇区 · 观测站链路', 'SECTOR 07-A · OBSERVATORY LINK'],
  'console.sec.optics': ['光学', 'OPTICS'],
  'console.sec.ascii': ['ASCII 矩阵', 'ASCII MATRIX'],
  'console.sec.adv': ['高级', 'ADVANCED'],
  'p.dispersion': ['色散强度', 'DISPERSION'],
  'p.light': ['光照强度', 'LIGHT INTENSITY'],
  'p.meteor': ['流星频率', 'METEOR FREQUENCY'],
  'p.charset': ['ASCII 字符集', 'ASCII CHARACTER SET'],
  'p.density': ['ASCII 密度', 'ASCII DENSITY'],
  'p.mode': ['视觉模式', 'VISUAL MODE'],
  'p.starfield': ['星场速度', 'STARFIELD SPEED'],
  'p.distortion': ['扭曲强度', 'DISTORTION STRENGTH'],
  'b.meteor': ['生成流星', 'SPAWN METEOR'],
  'b.resonance': ['激发共振', 'TRIGGER RESONANCE'],
  'b.reset': ['重置 (R)', 'RESET (R)'],
  'lang.switch': ['EN', '中文'],
  // 降级
  'fallback.note': ['WebGL 不可用——Canvas 2D 降级画面', 'WEBGL UNAVAILABLE — CANVAS 2D DEGRADED VIEW'],
};

export const i18n = { lang: 'zh' as Lang };

export function t(key: string): string {
  const row = DICT[key];
  if (!row) return key;
  return row[i18n.lang === 'zh' ? 0 : 1];
}

export function isZh(): boolean {
  return i18n.lang === 'zh';
}

/** 重写 root 下所有 data-i18n 元素的文本 */
export function applyI18n(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n as string);
  });
}

export function setLang(lang: Lang): void {
  if (i18n.lang === lang) return;
  i18n.lang = lang;
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  applyI18n(document);
  events.emit('lang', lang);
}

export function toggleLang(): Lang {
  setLang(i18n.lang === 'zh' ? 'en' : 'zh');
  return i18n.lang;
}
