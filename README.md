# LUNAR DISPERSION

**AN INTERACTIVE STUDY OF LIGHT & COSMOS**

一件可被探索、被干扰、被重新塑造的数字宇宙：深空、ASCII 月球、流星、破碎三角空间裂隙与光谱色散。
核心设计理念——宇宙保持寂静，而用户的每一次操作都可能打破它的稳定。

## 技术栈

- Vite 5 · TypeScript 5 · Three.js r170（WebGL）
- GLSL / ShaderMaterial：空间扭曲（引力透镜）、色散、程序化月面、粒子
- Canvas 2D：ASCII 字形图集光栅化、HUD 控制台、WebGL 不可用时的降级画面
- 原生 Pointer Events · requestAnimationFrame + Delta Time

## 安装 / 启动 / 构建

```bash
npm install
npm run dev        # 开发：http://localhost:5180
npm run build      # tsc --noEmit 类型检查 + 生产构建 → dist/
npm run preview    # 本地预览生产构建
```

`vite.config.ts` 中 `base: './'`，`dist/` 可部署到任意静态路径（含子目录）。

## 目录结构

```
lunar-dispersion/
├── index.html                  # 骨架 + 实验启动加载层
├── src/
│   ├── main.ts                 # 组装、主循环、揭幕序列、resize、清理
│   ├── fallback.ts             # WebGL 不可用 → Canvas 2D ASCII 月球
│   ├── config/visualConfig.ts  # 全局视觉状态（唯一数据源）· 构图锚点 · 色板 · 质量档
│   ├── core/
│   │   ├── SceneManager.ts     # 渲染器/相机/RT/坐标换算；三段式管线
│   │   ├── AnimationManager.ts# rAF · Delta Time · 暂停 · 可见性 · FPS
│   │   ├── InteractionManager.ts # 视差 / 裂隙拖动 / 月球与流星点击 / 滚轮 / 快捷键
│   │   └── EventManager.ts     # 类型化事件总线
│   ├── ascii/
│   │   ├── ASCIIEngine.ts      # 全屏 ASCII 后处理材质，每帧同步参数
│   │   ├── CharacterMapper.ts  # Canvas 2D 字形图集（4 套字符集）
│   │   └── SpectrumMapper.ts   # 光谱通道映射 / 光照状态机（TS 侧）
│   ├── shaders/
│   │   ├── ascii.ts            # ASCII 后处理：字符矩阵 · 透镜扭曲 · 色散 · 光束染色 · 扰动
│   │   ├── distortion.ts       # 引力透镜（局部 UV）
│   │   ├── dispersion.ts       # R/G/B 通道 → 字符颜色映射
│   │   ├── moon.ts             # 程序化月面（噪声 + 沃罗诺伊陨石坑）
│   │   ├── atmosphere.ts       # 星点 / 星云 / 月尘 / 辉光点 / 裂隙边缘 / 光束
│   │   └── noise.ts
│   ├── scenes/
│   │   ├── StarField.ts        # 三层深度星点（含星团聚簇）
│   │   ├── Nebula.ts           # GPU 粒子星云（左上偏置）
│   │   ├── Moon.ts             # 月球（LUNAR MATRIX 灰度基底）
│   │   ├── LunarDust.ts        # 月缘脱落的字符颗粒
│   │   ├── SpatialAnomaly.ts   # 空间裂隙：破碎三角 · 状态机 · 拖拽 · 边缘高光
│   │   └── Meteor.ts           # 流星 + 流星调度 + METEOR COLLAPSE
│   ├── ui/ HUD.ts · ControlPanel.ts
│   └── styles/main.css
├── verify/                      # 无头浏览器验证脚本与截图（开发用，不参与构建）
└── README.md
```

## 渲染管线（每帧）

1. `scene`（星点 / 星云 / 月球 / 流星尾迹）→ 离屏渲染目标
2. **ASCII 后处理**：以字符矩阵重采样场景（字形来自 Canvas 2D 图集），同时施加
   - 裂隙内部局部引力透镜扭曲（不影响整幅画面）
   - 裂隙边缘 / 光束内的 RGB 通道分离采样
   - 光束区域字符的光谱染色（仅 SPECTRUM 模式；颜色作用于字符而非贴图）
   - 流星经过月球附近时的局部字符位置抖动
3. `overlayScene`：裂隙破碎边缘、顶点辉光、折射光束、流星核心、月尘字形（保持锐利，不参与重采样）

## 交互

| 操作 | 效果 |
| --- | --- |
| 鼠标移动 | 星云 / 星点阻尼视差；靠近裂隙 → ACTIVE 显现 |
| 按住拖动裂隙 | 改变位置与方向（PRISM ANGLE 同步），松手后带惯性 |
| 点击月球 | 柔和的月面环形脉冲，月尘短暂外扩 |
| 点击流星 | **METEOR COLLAPSE**：定格 → 颗粒汇聚裂隙 → RESONANCE → 散开；显示 `AN EVENT HAS BEEN RECORDED.` |
| 滚轮 | 平滑缩放观察尺度 |
| `SPACE` | 暂停 / 恢复 |
| `R` | 重置场景与参数 |
| `A` | 切换 ASCII 模式（直出原始场景） |
| `H` | 显示 / 隐藏 HUD |
| `G` | 辅助网格 |
| `ESC` | 关闭控制台 / 取消拖动 |

快捷键在 `<input>/<select>` 聚焦时不触发（ESC 除外），避免与浏览器默认行为冲突。

## OPTICAL CONSOLE（所有调节项真实生效）

- **PRISM ANGLE** 裂隙旋转（与拖拽双向同步）
- **DISPERSION** RGB 通道分离强度
- **LIGHT INTENSITY** 光谱照射亮度
- **METEOR FREQUENCY** 流星出现频率（基础间隔 12–25s ÷ 倍率）
- **ASCII CHARACTER SET** CLASSIC / DENSE / MINIMAL / GLYPH
- **ASCII DENSITY** 字符矩阵密度
- **VISUAL MODE** MONO（全灰度）/ SPECTRUM（默认：仅被照射字符染色）/ DENSITY（亮度色带）
- **ADVANCED** STARFIELD SPEED · DISTORTION STRENGTH
- **SPAWN METEOR** 立即生成 · **RESET (R)**

## 显现状态与光照状态

- 裂隙：`DORMANT`（几乎不可见，偶发边缘闪烁）→ `ACTIVE`（靠近 / 流星接近）→ `RESONANCE`（流星穿越 / 彩蛋：三顶点高光、色散增强），全部缓动过渡。
- 光照：`WHITE → REFRACTION → ILLUMINATION → DISPERSION → RESTORATION`，由光束强度派生，离开后字符自然恢复黑白灰。

## 性能与适配

- dpr 上限 1.75（移动 / 低核设备 1.5），粒子数按设备分档
- `prefers-reduced-motion`：时间流速降至 0.35，首个流星延后
- 页面不可见时停摆；`pagehide` 释放几何体 / 材质 / 渲染器
- WebGL 不可用或上下文丢失 → Canvas 2D 降级画面
- 移动端：HUD 精简、控制台变为底部面板、触控复用 Pointer Events

## 已知限制

- 月面为程序化噪声（无外部贴图），细节尺度以 ASCII 字符矩阵为准；高频陨石坑在低密度设置下不可见。
- 无头软件渲染（SwiftShader）帧率约 20 FPS，揭幕按累计时钟推进；真实 GPU 上为 60 FPS 级。
- 流星点击命中区域为头部约 4% 视口高度，高速流星需要预判。
- `MONO` 模式下流星尾迹亦为灰度（设计取舍：该模式即"全灰度艺术模式"）。
