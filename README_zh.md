# 🛸 Antigravity Private Cockpit

<div align="center">

![Version](https://img.shields.io/open-vsx/v/df-guan/antigravity-cockpit?style=flat-square&color=38bdf8)
![Installs](https://img.shields.io/open-vsx/dt/df-guan/antigravity-cockpit?style=flat-square&color=blue)
![Antigravity](https://img.shields.io/badge/Antigravity_IDE-Native_Compatible-38bdf8.svg?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-green.svg?style=flat-square)
![Privacy](https://img.shields.io/badge/Privacy-100%25_Offline-success.svg?style=flat-square)
![Offline](https://img.shields.io/badge/Telemetry-ZERO-purple.svg?style=flat-square)

</div>

> 🔒 **专为开发者打造的 100% 纯本地物理离线 AI 配额、Token 消耗事实审计与实时流速监控驾驶舱。**  
> 零外部网络请求 · 零遥测泄露 · 跨平台原生网络表直连 · 官方 Gemini & Claude 配额同频 · 极简状态栏 HUD

[🌐 **English Documentation (README.md)**](README.md)

---

## 📸 界面实测预览 (Visual Preview)

### 📍 1. 全主题 WCAG 自适应底部状态栏与极细进度条悬浮窗 (Status Bar HUD & Tooltip)
> 实时解析全系内置/第三方主题与自定义配色（状态栏与悬浮窗解耦算色） · 粗细双态进度线与 7 天节奏差值 · 真实分步与物理微分测速 (`t/s`)
![底部状态栏效果](https://raw.githubusercontent.com/DF-Guan/antigravity-cockpit/main/assets/statusbar_banner_zh.png)

### 🛸 2. 交互式可视化配额与纯物理 Token 驾驶舱 (Interactive Dashboard)
> Warm Precision Instrument v2 · 原生主题色派生表面 (`color-mix()`) · 12 刻度 `7D` 计时表盘与内凹 `5h` 槽 · 可交互示波流速图与一键工作区筛选
![可视化驾驶舱](https://raw.githubusercontent.com/DF-Guan/antigravity-cockpit/main/assets/dashboard_preview_zh.png)

---

## 💎 核心产品力 7 大支柱（为什么选择 Private Cockpit？）

### 1. 🔒 100% 纯本地离线安全（零外发 · 零泄露 · 零遥测）
* **0 外部网络调用**：不向任何第三方或云端 API 发送请求，仅通过本地官方 `agy` CLI 或本机回环地址（`127.0.0.1`）与本地 Language Server 守护进程通信；
* **0 遥测与行为追踪**：不植入任何统计代码、打点分析或远程日志收集，隐私安全绝对闭环；
* **零账号凭据落盘**：不索取、不访问也不保存任何 Google 账号密码或 OAuth Refresh Token，旧版降级通道仅将临时本地 CSRF Token 用于 `127.0.0.1` 本地回环鉴权。

### 2. ⚡ 官方 `agy` CLI 直连 + 旧版原生端口探测双通道引擎
* **Antigravity IDE 2.10+ 与 App 2.x 原生适配**：优先通过官方本地 `agy usage --json`（`~/.gemini/bin/agy`）直读实时配额池与组内模型矩阵，无需嗅探进程令牌；
* **旧版自动降级兼容（< 2.10）**：针对旧版客户端自动回退至跨平台 PID 网络表直连（Windows `netstat -ano`、macOS `lsof`、Linux `ss` / `lsof`）；
* **并发防重入与缓存隔离**：内置轮询防重入锁与版本化缓存迁移，杜绝版本升级后旧缓存配额与模型回灌。

### 3. ✨ Google Gemini 官方配额全同频（周周期 & 5h 冲刺双窗口）
* **官方模型矩阵对齐与智能去重**：同频 **Gemini Neon**、**Gemini Carbon**、**Gemini Helium**、**Gemini Hydrogen** 与 **Orchestrator**（以及 Enterprise 专属的 **Gemini Argon**、**Gemini 3.8 / 3.7 / 3.6 Flash**、**Gemini 3.1 Pro**），自动合并 `Low` / `Medium` / `High` / `Extra` 思考档位变体，清晰呈现真实型号族；
* **实时重置时刻、节奏徽章与双窗口进度指针**：基于 ISO 时间戳动态刷新倒计时与本地重置时刻，提供周额度「领先 / 均衡 / 偏快」节奏徽章，并在 7 天与 5 小时进度条同步展示三角指针形时间进度刻度；
* **四级状态预警、耗尽锁定与订阅态区分**：支持充裕（绿）、注意（琥珀）、偏低（红）、已耗尽（`0%`）以及无合作伙伴池订阅的「未包含（`--`）」柔和灰态；周限额耗尽导致 `5h` 桶 `disabled: true` 时精准呈现「暂停 / 受周限额锁定」，并对 `<0.5%` 非零余量保底显示 `1%`。

### 4. 🎭 Anthropic Claude 合作伙伴专属配额监控
* **高级推理模型覆盖**：同频 **Claude Opus 5.5 (Thinking)** 与 **Claude Sonnet 5.5 (Thinking)** 合作伙伴配额池状态，自动合并 `Low` / `Medium` / `High` / `Max` 思考档位变体；
* **双窗口独立进度条**：7 天周期与 5 小时高频冲刺双进度条原位实时刷新；
* **动态状态胶囊**：运行良好 / 注意额度 / 额度偏低自动按阈值联动变色。

> ⚠️ **关于模型可用性与官方订阅层级的特别说明**：  
> 本插件监控的是 Language Server 本地暴露的物理配额池。**您实际能够选择和使用的模型严格取决于您的 Google Antigravity 官方订阅方案**（Free / Google AI Plus / 付费 Google AI Pro / Google AI Ultra / Gemini Team Standard & Premium / Workspace PAYG / Gemini Enterprise）：  
> - **Free / Google AI Plus / 标准 Google AI Pro 试用**：默认提供 **Gemini Helium** 与 **Gemini Hydrogen**；  
> - **付费 Google AI Pro（及合规设备试用）/ Google AI Ultra**：解锁 **Gemini Neon**（默认）、**Gemini Carbon**、**Orchestrator**，以及非试用付费 Pro / Ultra 下的 **Claude Opus 5.5 / Sonnet 5.5 (Thinking)**；  
> - **Gemini Team / Workspace PAYG / Gemini Enterprise**：包含第一方 **Gemini Neon**、**Gemini Carbon**、**Gemini Helium**、**Gemini Hydrogen** 与 **Orchestrator**（Enterprise 另含 **Gemini Argon**、**Gemini 3.8 / 3.7 / 3.6 Flash** 与 **Gemini 3.1 Pro**；Claude 模型需管理员启用并配合 PAYG 预付积分）。  
> - *注：Google Workspace Team 与 Workspace PAYG 账号采用组织额度或按量预付积分，不适用个人消费级 5 小时 / 周周期重置。*  
> **若您在模型列表中未看到特定前沿或合作伙伴模型，属官方订阅权限划分，并非插件功能缺陷。**  
> 详情请查阅官方完整模型支持矩阵：👉 **[Google Antigravity 官方模型与订阅方案文档 (Models Docs)](https://antigravity.google/docs/models)**

---

### 5. 🎯 当前活跃会话隔离、零锁 SQLite 精确审计与极速扫描
* **双代数据目录自动去重**：自动探测并去重合并新版 `~/.gemini/antigravity/` 与旧版 `~/.gemini/antigravity-ide/` 下的 `conversations/`（`.db` / `.db-wal` / `.pb`）与 `brain/` 目录，排除重复 `chunks/` 与临时媒体目录；
* **零锁 `?immutable=1` 与主键分块 SQLite 审计**：对已归档的 WAL 库启用 `?immutable=1` URI 只读打开（彻底避免触碰 `0 字节` `.db-wal` 导致历史日期漂移），并对 100MB+ 大库按主键有界分块增量扫描（`~3ms/块`），精准还原新增输入、真实 KV-Cache 命中率、思考 Token、`512K` 上下文深度、真实步骤时间戳及所属工作区；
* **联动比例构成条、7 天每日吞吐图与后台零 IPC 节流**：内置可悬停联动高亮下方指标卡的三段式构成条（含缓存/思考 `2px` 比例微轨）、**7 天每日吞吐微柱图**、`512K` 上下文微表及带十字准星逐点读数的平滑贝塞尔流速曲线；驾驶舱切入后台不可见时自动停发 IPC，切回瞬间同步最新帧；
* **全局累计隔离 & 原生侧边栏常驻视图**：独立呈现本机所有历史会话累加总和，并支持在 **左侧 Activity Bar / 右侧辅助侧边栏** 常驻微缩版 `Antigravity Cockpit` 视图；
* **📁 按会话 / 按项目双态账本与一键复制审计报告**：一键切换「**按会话 | 按项目**」仓库汇总榜，支持按项目名或会话 ID 即时筛选（`/`）、点击任意工作区胶囊一键过滤、鼠标或 `Enter`/`Space` 丝滑展开明细，以及快捷键 `C` 一键复制脱敏 Markdown 本地审计报告。

### 6. 🚀 SQLite 真实分步流速 & 物理微分引擎 (`t/s`)
* **纳秒级真实分步流速测量**：直接解码 SQLite Protobuf 步骤的生成起止纳秒时间戳（`f6 → f7`）与真实输出 Token，精确计算上步真实流速（`lastStepTps`）、会话平均流速（`avgStepTps`）与最近 20 步真实流速波形，待机态同样清晰可读；
* **物理字节微分测速 & 待机 3.5× 轻量化**：流式生成期间按 1.5s 采集物理字节增量并辅以 35% 惯性 + 65% EMA 滤波；深度待机时自动跳过冗余全量目录扫描（待机耗时降至 `~1.5ms`），同时保持写入瞬间唤醒；
* **历史爆发峰值标定**：自动标定本机历史最高爆发流速（Peak Burst，`t/s`）并持久化记忆，生成完毕后平滑归零至 `0 t/s (待机)` 并并行展示上步/均速参考。

### 7. 🔌 开放生态编程接口 (Programmatic Public API for Agents & Tools)
为赋能开发者构建自主 Agent、CLI 脚本与自动化流水线，本插件在激活时向 VS Code / Antigravity 宿主暴露了**免嗅探的公开只读 API**。其他插件或脚本无需自行通过 `netstat` 抓取端口与 Token，即可一键直连获取本机的最新实时配额与测速状态：

```javascript
const vscode = require('vscode');

// 获取 Antigravity Cockpit 扩展实例
const cockpitExt = vscode.extensions.getExtension('DF-Guan.antigravity-cockpit');
if (cockpitExt) {
    const api = cockpitExt.isActive ? cockpitExt.exports : await cockpitExt.activate();

    // 1. 获取最新实时配额大盘 (Gemini & Claude 周额度 / 5h 冲刺 / 重置时间 / 规范化模型列表)
    const quota = api.getQuotaState();
    console.log('Gemini 5h 冲刺余量:', quota.gemini.fiveHourPercent + '%');
    console.log('Claude 7天周预算余量:', quota.claude.weeklyPercent + '%');

    // 2. 获取实时生成流速与本地 IPC 延迟
    const speed = api.getSpeedState();
    console.log('当前生成 TPS:', speed.currentTps, '峰值:', speed.peakTps, '本地延迟:', speed.latencyMs + 'ms');

    // 3. 获取物理 Token 统计状态
    const tokens = api.getTokenAnalytics();
    console.log('活跃会话总消耗:', tokens.activeTotalFormatted);

    // 4. 手动触发一次强制与底层守护进程刷新
    await api.refresh();
}
```

---

## 🛠️ 配置项说明 (Configuration)

您可以在 Antigravity IDE / VS Code 设置中搜索 `agPrivateCockpit` 进行自定义：

| 配置项 | 默认值 | 说明 |
| :--- | :---: | :--- |
| `agPrivateCockpit.showGemini` | `true` | 是否在状态栏显示 Google Gemini 原生配额 |
| `agPrivateCockpit.showClaude` | `true` | 是否在状态栏显示 Anthropic Claude 合作伙伴配额 |
| `agPrivateCockpit.showTokenSpeed` | `true` | 是否在状态栏显示实时 Token 响应速率 (`t/s`) |
| `agPrivateCockpit.hideIdleSpeed` | `false` | 待机 (`0 t/s`) 时自动隐藏速率项，开始流式生成时自动展开 |
| `agPrivateCockpit.enableNotifications` | `true` | 额度跌破临界/耗尽或 5h 冲刺满血恢复 (`100%`) 时弹出边缘触发本地提醒 |
| `agPrivateCockpit.compactStatusBar` | `false` | 极简模式（隐藏 5h 冲刺指标，仅显示图标与周配额） |
| `agPrivateCockpit.refreshIntervalSeconds` | `15` | 后台探测刷新周期（秒，最低 5 秒） |
| `agPrivateCockpit.warningThreshold` | `50` | 额度告警琥珀色预警阈值（%） |
| `agPrivateCockpit.criticalThreshold` | `20` | 额度严重不足红色预警阈值（%） |
| `agPrivateCockpit.defaultLanguage` | `"auto"` | 默认显示语言（`auto` / `zh` / `en`） |

## ⌨️ 命令清单 (Commands)

| 命令 ID | 说明 |
| :--- | :--- |
| `agPrivateCockpit.openDashboard` | 打开交互式配额与物理 Token 驾驶舱 |
| `agPrivateCockpit.quickOverview` | 打开快捷配额与速率总览菜单 |
| `agPrivateCockpit.refresh` | 立即向底层 Language Server 强制刷新配额 |
| `agPrivateCockpit.toggleLang` | 一键切换中/英文界面（中 / EN） |
| `agPrivateCockpit.openNativeSettings` | 直接打开插件配置页 |
| `agPrivateCockpit.openModelsDoc` | 打开 Google Antigravity 官方模型与订阅方案文档 |

---

## 📄 开源许可证 (License)

本项目采用 [MIT License](LICENSE) 开源许可证。
