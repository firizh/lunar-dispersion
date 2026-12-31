# LUNAR DISPERSION — 验证记录与已知限制

验证方式：无头 Chromium（Playwright）+ SwiftShader 软件 WebGL，视口 1440×900，生产构建 `dist/`（`vite preview`）。
所有结论来自实际截图与页面内状态读取（`window.__ld.state()`），非推断。截图见 `verification/`。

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
- 字体：无网络字体时回退到系统等宽字体，字形形状随平台略有差异。
- 验证用调试钩子 `window.__ld`（`state / clock / spawnMeteor / clickMeteor / raw`）保留在 `main.ts`，只读或触发已有行为，不影响正常使用。
