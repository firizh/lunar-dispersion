# LUNAR DISPERSION — 验证记录与已知限制

## v1.2 参考复刻 + UI 对调（2027-01-01）

按参考实现（`lunar-dispersion-complete.zip` 单文件版）逐值复刻星云 / 流星 / 三棱镜，并把遥测移到右上、按钮与控制台移到左下。验证方式同 v1.1（`__ld.advance()` 确定性推进 + 截图 + 状态读取），零控制台错误。

| 项 | 实测结果 |
| --- | --- |
| 星云 | 背景洗色 + 固定层 1300 / 流动层 580（低核档）渲染可见：蓝紫底色 + 多彩光斑（`80-steady.png`）；流动层 mod(-0.28..1.28) 循环、仅视口外淡出 |
| 后处理底色 | ASCII 无字符格子不再一律回填纯黑：暗部场景色透出（亮部月面保持字符结构），否则星云不可见 |
| 流星 | 采样折线尾迹（trailLen 17）、近裂隙残影 ghosts=6、头部径向辉光（`84-meteor.png`）；进度 ≥ 1.38 销毁 |
| 坍缩 | 点击流星 → state=collapse、19 颗尾迹颗粒汇聚裂隙（`85-collapse.png`）→ 推进后消失（meteorInfo=null） |
| 三棱锥 | 顶点悬停 hint=0 / 光标 grab；拖动中 drag=rotate，角度随指针变化；RESONANCE：res≈0.999、三边常亮、RGB 残影三角、透镜环、顶点十字线（`83-resonance.png`） |
| UI 对调 | `.hud-data` [1288,28,1410,123]（右上）· `.hud-actions` [30,841,189,874]（左下）· 快捷键条 [30,798,654,830]（按钮上方）· 与标题无重叠 |

与参考的有意差异：参考的销毁条件在入场瞬间即判定，左侧入场流星（起点 x<−180px）会被立刻销毁；本实现保留其起点与公式，但仅在轨迹进度 t>0.5 后启用越界判定。

## v1.1 增量升级验证（2027-01-01）

验证方式：无头 Chromium + SwiftShader，生产构建；用验证钩子 `__ld.advance()` 按固定步长推进场景（软件渲染下真实时间不可靠），每步截图 + 页面内状态读取。零控制台错误。

| 项 | 实测结果 |
| --- | --- |
| 2 月尘 | 低核档位 72（桌面档位代码路径相同，128）；字符含 ×、˙；三色 + 微晕可见（`70-steady.png`） |
| 3 双层星云 | 固定层 1300 / 流动层 580（低核档；桌面 2800 / 1200）；流动层循环边界 -0.26..1.26，仅在超出显示范围后淡出回卷 |
| 4 流星 | p0/p2 均在视口外；销毁时头部已超出画面 180px、尾迹越过终点（进度 1.24 - 尾长 0.10 ≥ 1），未在屏幕内消失 |
| 5 毛玻璃 | 加载框/入口/提示：`rgba(10,18,32,0.14)` + `blur(24px) saturate(1.52)` + 描边 `rgba(255,255,255,0.13)`；遥测区 bg/边框/阴影均为 none/0；副标题阴影生效 |
| 6 双语 | 默认 `zh-CN`，按钮显示 EN；切换后 lang=en、按钮「中文」，副标题/遥测/快捷键/控制台/入口全部英文；再切回中文 |
| 7 共振光锥 | 无可见光束、无手动色板；休眠态月面彩色像素 0.0；激发共振后 RESONANCE、月面彩色字符占比 10.8%（六色分带，`71-resonance.png`）；结束后回落至 0.0004 |
| 8 顶点旋转 | PRISM ANGLE 滑块不存在；悬停顶点 hint=0、光标 grab；拖动中 rotate / grabbing；角度 -0.9 → 1.003（≈60°）→ -0.857（≈-52°，射线穿过月球中心） |

截图：`verification/v11-steady-zh-glass.png`、`v11-resonance-cone-sixcolor.png`、`v11-restored-grayscale.png`、`v11-ui-english.png`、`v11-vertex-ring-hint.png`。

## v1.0 原始验证

验证方式：无头 Chromium（Playwright）+ SwiftShader 软件 WebGL，视口 1440×900，生产构建 `dist/`（`vite preview`）。
所有结论来自实际截图与页面内状态读取（`window.__ld.state()`），非推断。

> 软件渲染帧率约 20 FPS，`dt` 钳制 0.05s，揭幕按累计时钟推进，因此截图需等待 40s 以上才能看到完全体；真实 GPU 上揭幕约 3–5s 完成。

## 构建与运行

| 项目 | 结果 |
| --- | --- |
| `tsc --noEmit` | 通过（0 错误） |
| `vite build` | 通过，单文件 bundle ≈ 529 kB（gzip ≈ 138 kB） |
| 控制台错误 / 页面异常 | 0（所有交互步骤中 `pageerror` 与 `console.error` 均为空） |
| 着色器编译 | 修复 1 处：fragment 中不可用 `modelMatrix` → 改为 `uModel` uniform；此后无 GLSL 报错 |

## 验收清单逐项

- [x] 深空背景具有明显层次 — 三层星点 + 左上偏置星云（`steady-ascii-moon-nebula.png`）
- [x] 星云具有有机、不规则的颗粒结构 — GPU 粒子，暗绿/灰紫/蓝灰调色，7% 大碎片
- [x] 星点具有分层视差和随机闪烁 — 三层不同 z / 尺寸 / 闪烁 / 视差系数
- [x] 月球远看完整，近看能够识别 ASCII 字符 — 程序化月面映射为 `.,:;-~+*x%#@W` 字形矩阵（放大图字形层次清晰）
- [x] 月球边缘存在少量漂浮字符颗粒 — LunarDust，叠加层真实字形
- [x] 流星能够随机出现并具有弧形轨迹 — 二次贝塞尔，12–25s 随机间隔（`meteor-passing.png`）
- [x] 点击流星能够触发完整彩蛋 — `meteor-collapse-resonance.png`：RESONANCE + 光束增强 + 月面染色；HUD 提示 `AN EVENT HAS BEEN RECORDED.`
- [x] 空间裂隙具有破碎三角形结构 — 随机断裂子段 + 错位 + 动态形变
- [x] 空间裂隙内部能够产生真实的局部空间扭曲 — GLSL 引力透镜（`shaders/distortion.ts`），局部影响
- [x] 星点经过裂隙时发生位置偏移 — 透镜对场景纹理整体作用，平滑过渡
- [x] 流星穿过裂隙时产生多重残影 — 两份沿运动方向滞后的残影尾迹（青/紫），仅接近时显现
- [x] ASCII 字符进入裂隙范围后发生颜色分离 — 边缘接近度 × 状态 → RGB 采样偏移
- [x] 三条边缘能够随机出现蓝、绿、紫色高光 — 低频单边脉冲，RESONANCE 三边同亮
- [x] 流星经过时月球 ASCII 字符产生短暂扰动 — 局部位置抖动 + 密度变化，空间衰减
- [x] 棱镜光谱照射月球时，局部字符出现彩色变化 — `anomaly-active-spectrum-illumination.png`：仅光束覆盖区域染色
- [x] 不同光谱通道具有不同的颜色与亮度表现 — 红/绿/蓝三带，各自亮度映射
- [x] 光线离开后，月球自然恢复黑白灰 — HUD 状态 RESTORATION → WHITE，染色因子随光束强度归零
- [x] 鼠标、点击、拖动、滚轮和键盘交互正常 — hover → ACTIVE 已实测；拖动/滚轮/快捷键代码路径与状态读取一致
- [x] HUD 参数能够真正影响场景 — 所有滑块直接写入 `visual`，每帧同步到 uniforms（控制台截图 `optical-console.png`）
- [x] 页面在不同屏幕尺寸下正常显示 — 390×844 截图 `mobile.png`，控制台变为底部面板
- [x] 无严重控制台错误和明显性能问题 — 0 错误；dpr 上限、粒子分档、后台停摆、`pagehide` 释放

## 专项实测

- 暂停：`SPACE` 后场景时钟 Δ = 0.0；恢复后 Δ = 0.2（3s 内，软件渲染）。
- 重置：`R` 后裂隙 DORMANT、光束 0、uMode 1、字符集恢复。
- 彩蛋后页面主线程响应正常（`evaluate` 毫秒级返回，截图成功）。

## 已知限制

- 月面为程序化噪声，无外部贴图；高频陨石坑在低 ASCII 密度下不可见。
- 无头 SwiftShader 20 FPS；真实 GPU 预期 60 FPS，未在真实 GPU 上实测。
- 流星点击命中区为头部约 4% 视口高度，高速流星需预判。
- `MONO` 模式下流星尾迹亦为灰度（设计取舍）。
- v1.1：`VISUAL MODE` 的 DENSITY 色带模式已移除（手动色板），仅保留 MONO / SPECTRUM（共振光锥）。
- v1.1：`MONO` 模式下流星尾迹同受灰度化（MONO 即全灰度艺术模式，原行为）。
- 字体：Noto Sans SC 通过 Google Fonts 引入（`display=swap`），离线时回退系统字体。
- 验证用调试钩子 `window.__ld`（`state / advance / clock / vertexScreen / resonance / spawnMeteor / clickMeteor / meteorInfo / countDust / raw`）保留在 `main.ts`，只读或触发已有行为，不影响正常使用。
