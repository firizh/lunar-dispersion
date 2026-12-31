import { COLORS, QUALITY } from './config/visualConfig';
import { t } from './i18n';

/**
 * fallback — WebGL 不可用时的 Canvas 2D 降级画面
 * 一帧式 ASCII 月球 + 静态星点 + 低频闪烁。保持构图关系：月球右下、星点分层。
 */
let fbTimer = 0;

export function showFallback(): void {
  const fb = document.getElementById('fallback') as HTMLElement;
  fb.hidden = false;
  const canvas = document.createElement('canvas');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  fb.appendChild(canvas);
  const note = document.createElement('div');
  note.className = 'fb-note';
  note.setAttribute('data-i18n', 'fallback.note');
  note.textContent = t('fallback.note');
  fb.appendChild(note);
  window.addEventListener('resize', () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    draw();
  });
  const ctx = canvas.getContext('2d')!;
  const chars = '.,:;-~+*x%#@W';
  const cell = QUALITY.cell + 2;

  // 星点（一次生成）
  const stars: { x: number; y: number; s: number; p: number }[] = [];
  for (let i = 0; i < 400; i++) {
    stars.push({ x: Math.random(), y: Math.random(), s: Math.random(), p: Math.random() * 6.28 });
  }

  function draw(): void {
    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = COLORS.void;
    ctx.fillRect(0, 0, W, H);
    // 星点
    const t = performance.now() / 1000;
    for (const s of stars) {
      const a = 0.2 + 0.25 * (0.5 + 0.5 * Math.sin(t * (0.5 + s.s) + s.p));
      ctx.fillStyle = `rgba(200,215,235,${a})`;
      ctx.fillRect(s.x * W, s.y * H, 1.2, 1.2);
    }
    // ASCII 月球：右下，直径 ≈ 70% 视口高
    const R = H * 0.35;
    const cx = W * 0.78;
    const cy = H * 0.91;
    const lx = -0.55, ly = 0.62, lz = 0.6;
    const ll = Math.hypot(lx, ly, lz);
    ctx.font = `${Math.round(cell * 0.9)}px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let y = cy - R; y < Math.min(cy + R, H); y += cell) {
      for (let x = cx - R; x < Math.min(cx + R, W); x += cell) {
        const nx = (x - cx) / R, ny = (y - cy) / R;
        const rr = nx * nx + ny * ny;
        if (rr > 1) continue;
        const nz = Math.sqrt(1 - rr);
        const d = (nx * lx + ny * -ly + nz * lz) / ll;
        const lum = Math.max(0, d) * (0.6 + 0.4 * nz);
        const idx = Math.min(chars.length - 1, Math.round(lum * (chars.length - 1)));
        ctx.fillStyle = `rgba(212,222,233,${0.25 + 0.75 * lum})`;
        ctx.fillText(chars[idx], x, y);
      }
    }
    void t;
  }

  draw();
  clearInterval(fbTimer);
  fbTimer = window.setInterval(() => {
    if (!document.hidden) draw();
  }, 120);
}
