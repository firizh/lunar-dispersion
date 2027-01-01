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
│   │   ├── atmosphere.ts       # 星点 / 双层星云 / 背景光晕 / 月尘 / 辉光点 / 顶点圆环 / 裂隙边缘
│   │   └── noise.ts
│   ├── scenes/
│   │   ├── StarField.ts        # 三层深度星点（含星团聚簇）
│   │   ├── Nebula.ts           # 双层 GPU 粒子星云：固定层 + 流动层（视口外回卷）
│   │   ├── BackgroundHalo.ts   # 背景左上角多色呼吸光晕
│   │   ├── Moon.ts             # 月球（LUNAR MATRIX 灰度基底 + 射线命中晕染）
│   │   ├── LunarDust.ts        # 月缘脱落的字符颗粒（三色 + 微晕）
│   │   ├── SpatialAnomaly.ts   # 空间裂隙：破碎三角 · 状态机 · 平移/顶点旋转 · 边缘高光 · 圆环提示
│   │   └── Meteor.ts           # 流星 + 流星调度 + METEOR COLLAPSE
│   ├── i18n.ts                 # 集中式中英双语字典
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
| 按住拖动裂隙内部 | 平移裂隙位置，松手后带惯性 |
| 按住裂隙顶点 | 绕中心自由旋转三棱镜，实时改变共振彩光的发射方向；悬停/拖动时顶点处显示彩色圆环，光标 grab / grabbing |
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

## OPTICAL CONSOLE（所有调节项真实生效 · 中英双语）

- **DISPERSION** 共振光锥半宽与 RGB 重影强度（半宽 = along × (0.14 + dispersion × 0.24) + 24px）
- **LIGHT INTENSITY** 光谱照射亮度
- **METEOR FREQUENCY** 流星出现频率（基础间隔 12–25s ÷ 倍率）
- **ASCII CHARACTER SET** CLASSIC / DENSE / MINIMAL / GLYPH
- **ASCII DENSITY** 字符矩阵密度
- **VISUAL MODE** MONO（全灰度）/ SPECTRUM（默认：仅共振光锥内字符被染色）
- **ADVANCED** STARFIELD SPEED · DISTORTION STRENGTH
- **SPAWN METEOR** 立即生成 · **TRIGGER RESONANCE** 激发共振 4.6s · **RESET (R)**
- 右上角 **EN / 中文** 按钮：全界面实时切换（副标题、遥测、快捷键提示、控制台、Toast、降级提示）

> PRISM ANGLE 滑块已移除：裂隙角度只由「按住顶点拖拽」驱动。

## 光照与共振（v1.1）

- 可见的扇形色散光束已隐藏，只保留内部光学计算；没有手动"字符染色"色板。
- 月球未受光照的 ASCII 字符始终是纯净黑白灰。
- 彩光只在三棱镜处于 **RESONANCE**（激发共振按钮 / 点击流星，持续 4.6s）时发出：
  逐字符与不可见方向性光锥求交，只有落入光锥的字符被 **蓝 / 青 / 翠绿 / 金 / 珊瑚粉 / 紫** 六色硬分带染亮
  （`lerp(银灰, 色, pow(s, 0.55))` 保证饱和不发灰）并产生 RGB 色差重影；月面暗色遮罩内同步铺设克制的命中晕染。
- 休眠 / 活跃态下共振强度平滑归零，月面自然恢复黑白灰。

## 显现状态与光照状态

- 裂隙：`DORMANT`（几乎不可见，偶发边缘闪烁）→ `ACTIVE`（靠近 / 流星接近）→ `RESONANCE`（流星穿越 / 彩蛋 / 激发共振按钮：三顶点高光、彩光发射），全部缓动过渡。
- 光照：`WHITE → REFRACTION → ILLUMINATION → DISPERSION → RESTORATION`，由共振强度派生，离开后字符自然恢复黑白灰。

## v1.2 参考复刻 + UI 对调（2027-01-01）

- **星云**：按参考实现逐值复刻——背景深空渐变 + 左上多色流动洗色（青绿 / 蓝宝石 / 紫 / 玫瑰），固定层与流动层均为簇状高斯散布的有机形状粒子（2.2–22px），裂隙附近透镜拉伸；ASCII 后处理改为"暗部场景色透出"，星云得以可见。
- **流星**：采样折线尾迹（三色循环、线宽 max(0.7, frac×2.6)px、透明度 life×frac×0.78）、近裂隙每 0.065s 三条运动对齐色差残影、16px 径向辉光头部；METEOR COLLAPSE：定格 0.42s → 尾迹颗粒汇聚裂隙 → 迸发（35% 为 ASCII 字符）。
- **三棱镜**：不对称三顶点（-90°/+34°/+155°，半径 1.08/0.96/1.12r，带 wobble）、每边 3 段错位碎片、低频边缘脉冲、内部青→紫透镜环、RGB 三重残影三角、顶点不等亮点、拖拽手柄环（热态 9px / 0.85）、RESONANCE 顶点十字线；resonanceAmount 上升 4.5 / 衰减 2.4。
- **UI**：遥测 → 右上角；语言 / 控制台按钮 → 左下角，控制台向上展开，快捷键条位于按钮上方。

## v1.1 增量升级（2027-01-01）

- **月尘 LUNAR DUST**：上限桌面 128 / 移动 72；字符 10.5–16.7px；字符池加入 ×、˙；逸散弧度与漂浮速度略增；银白 / 青蓝 / 翠绿三色 + 发光微晕（着色器高斯光环，等效 shadowBlur≈7）。
- **双层星云**：固定层 `staticNebula`（桌面 2800 / 移动 1300，锚定不动，微弱视差 + 低频呼吸）与流动层 `nebula`（1200 / 580，连续卷流漂移，循环边界 -0.26..1.26，仅在超出显示范围后淡出回卷，屏幕内部永不消失）；色板扩充青绿 / 靛蓝 / 灰紫 / 翠绿 / 玫瑰洋红 / 暖金微尘；背景 Shader 左上角多色呼吸光晕。
- **流星**：贝塞尔起终点延伸到视口外；仅在进度 ≥ 1.38 或「头部超出画面 180px 且尾迹末端完全越界」时移除。
- **UI**：加载框 / 右上角按钮 / 光学控制台 / 快捷键栏 / Toast 统一高透明毛玻璃（底色 0.14、blur 24px saturate 152%、高光描边 0.13）；遥测区纯净无框；副标题深色文字阴影。
- **双语**：Noto Sans SC + 集中式 I18N 字典，默认中文，右上角实时切换。
- **共振彩光**：见上节；**顶点旋转**：按住任一顶点（28px 命中）绕中心旋转，移除 PRISM ANGLE 滑块。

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
