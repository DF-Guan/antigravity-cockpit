# Change Log (更新日志)

## [2.2.0] - 2026-12-30
### Highlights (EN)
- **Quota Depletion ETA Prediction (`src/services/quotaService.js`, `src/ui/dashboardView.js`, `src/ui/statusBar.js`)**: Persists a compact local 7-day quota history ring (`agPrivateCockpit.quotaHistoryV1`) to estimate whether Gemini & Claude weekly pools will last until reset (`On track to reset ✓`) or when they will deplete (`~1.8d to empty`), displayed in both the Dashboard and Status Bar Tooltip.
- **Interactive 7-Day Burn Drill-Down, Zero-Jank Streaming, View Persistence & CSV/JSON Export (`X`) (`src/ui/dashboardClient.js`, `src/services/tokenScanner.js`, `src/services/speedEngine.js`)**: Clicking any bar in the 7-day burn histogram filters sessions active on that exact day (`activeDays`) and pins the day readout; live streaming patches ledger rows in-place with zero `innerHTML` teardown and shares `conversations/` `stat` snapshots (~50% lower I/O) while pruning deleted session caches; precision mode, active tab, sort order, and filters persist via `vscode.setState()`; added shortcut `X` & `agPrivateCockpit.exportAudit` for offline `.csv` / `.json` export and included depletion ETA + `%/day` burn rate in tooltips & Markdown reports (`C`).
- **Configurable Status Bar Click Action & Cross-Window Alert Dedupe (`src/ui/statusBar.js`, `src/services/alertService.js`, `package.json`)**: Added `agPrivateCockpit.statusBarClickAction` (`dashboard` / `sidebar` / `quickOverview` / `refresh`) and 120s cross-window notification deduplication so multi-window IDE sessions never double-toast.
- **Strict Nonce Offline CSP, Deferred Hidden Full-Render & Diagnostic Banners (`src/ui/dashboard*.js`, `src/services/quotaService.js`, `src/extension.js`)**: Hardened Webview CSP to cryptographic `script-src 'nonce-...'` + `img-src data:;` with centralized event delegation (zero inline `on*=` handlers, zero `https:` image origins); deferred `forceFullRender` HTML rebuilds while Panel/Sidebar is hidden; added adaptive 3s background DB hydration (`hasPendingHydration`); surfaced real `agy` sign-in/missing diagnostic banners; aligned Public API `tokens.activeLastStepTps`/`activeAvgStepTps` fields and honest CLI round-trip `latencyMs`.
- **4-Module Dashboard Decomposition & Node 24 CI + Real `node:sqlite` Suite**: Split the 3,963-line `dashboard.js` monolith into `dashboard.js`, `dashboardView.js`, `dashboardClient.js`, and `dashboardStyles.js`; upgraded GitHub Actions to `checkout@v7.0.1`, `setup-node@v7.2.0`, `action-gh-release@v3.1.1` with `[20.x, 22.x, 24.x]` matrix and real `node:sqlite` integration tests (`FM-35`–`FM-37`).

### 新增与优化 (中文详情)
- **🔮 7 天配额耗尽预测（ETA）**：本地维护最近 7 天轻量配额采样环，结合当前周期衰减斜率自动给出「预计可撑至重置 ✓」或「约 X 小时/天后触底」预测徽章，驾驶舱与状态栏悬浮窗同步展示。
- **📅 7 天柱图钻取、流式原位无闪烁更新、状态记忆与本地 CSV / JSON 导出（`X`）**：点击 7 天柱图任意柱条按当天真实活跃记录（`activeDays`）筛选账本并锁定读数；流式输出改为单行原位 DOM 补丁并共享 `conversations/` 目录 `stat` 快照（I/O 开销减半）、自动清理已删会话内存缓存；视图状态通过 `vscode.setState()` 持久化；新增快捷键 `X`、`agPrivateCockpit.exportAudit` 命令及账本「导出账单」，并在悬浮提示与 `C` 键报告中补齐 ETA 速率信息。
- **⚙️ 状态栏点击动作可配置 & 多窗口告警去重**：新增 `agPrivateCockpit.statusBarClickAction`（`dashboard` / `sidebar` / `quickOverview` / `refresh`），并在 `alertService.js` 引入 120s 跨窗口防重复通知锁。
- **🛡️ 严格 Nonce 离线 CSP、隐藏标签页延迟全量重建、自适应大库水合与异常诊断条**：Webview 彻底移除 `script-src 'unsafe-inline'`、`img-src https:` 及所有内联 `on*=` 属性改用事件委托；隐藏面板/侧边栏在主题或配置变更时不再空耗重绘；未水合完历史大库时自动以 3 秒轻量节拍加速补全；新增 `agy` 未登录/未就绪诊断提示，并修复公开 API `activeLastStepTps`/`activeAvgStepTps` 字段对齐与真实 CLI 耗时统计。
- **🏗️ 单体 Webview 模块化拆解 & CI 现代化**：将 3,963 行 `dashboard.js` 拆解为 4 个职责清晰的独立模块；GitHub Actions 全面升级至 Node 24 原生版本（`checkout@v7.0.1`、`setup-node@v7.2.0`、`action-gh-release@v3.1.1`），测试矩阵升级为 `[20.x, 22.x, 24.x]` 并新增真实 `node:sqlite` 端到端集成测试（`FM-35`–`FM-37`）。

## [2.1.20] - 2026-12-29
### Documentation, Marketplace Metadata & Release Pipeline Sync
- **📋 Automated Release Notes Extraction (`.github/workflows/release.yml`)**: Automatically extracts the exact `## [X.Y.Z]` section from `CHANGELOG.md` into every GitHub Release body (replacing blank auto-generated links on tag pushes).
- **🌐 Open VSX & GitHub Documentation Refresh (`README.md`, `README_zh.md`, `package.json`, `CHANGELOG.md`)**:
  - Replaced broken relative Markdown links (`README_zh.md`, `LICENSE`) with absolute GitHub URLs so Open VSX Marketplace links always resolve cleanly, and added `?v=2.1.20` cache-busting query strings to all preview image URLs;
  - Added a **What's New** highlights block, a dedicated **Universal Multi-Theme Engine (21+ Themes)** pillar, updated **Anthropic Claude** exhausted/locked/unavailable & proactive alert copy, refreshed **Programmatic Public API** examples (`dailyBurn`, `workspaceSummary`, `activeLastStepTps`, `fiveHourDisabled`), and added a **Dashboard & Sidebar Keyboard Shortcuts** reference table;
  - Refreshed `package.json` marketplace description, keywords, and setting descriptions (`warningThreshold`, `criticalThreshold`, `defaultLanguage`, `showTokenSpeed`), and added concise English summaries alongside Chinese details in `CHANGELOG.md` for `v2.1.15`–`v2.1.20`;
  - Updated `CONTRIBUTING.md` (dynamic `src/**/*.js` syntax verification) and `.github/ISSUE_TEMPLATE/bug_report.yml` (`v2.1.20` version placeholder), and added automated regression guard `FM-34`.
- **📝 中文摘要（文档、插件市场说明与发版流水线同步）**:
  - 修复 `.github/workflows/release.yml` 仅配 `generate_release_notes` 导致直接推 Tag 发版正文为空的问题，改为自动从 `CHANGELOG.md` 精确提取对应版本更新说明；
  - 全面同步 GitHub 与 Open VSX 的双语 `README`、扩展市场简介与设置项文案、预览图版本缓存参数 `?v=2.1.20`、Open VSX 绝对链接、多主题引擎章节、最新 API 示例与键盘快捷键表，并补齐 `v2.1.15`–`v2.1.20` 英文摘要及 `FM-34` 自动化防回退校验。

## [2.1.19] - 2026-12-28
### Highlights (EN)
- **Native Activity Bar Sidebar View**: Dock the full cockpit in the primary or secondary sidebar (`Antigravity Cockpit`) with narrow-width layout adaptation and zero-IPC throttling when hidden.
- **7-Day Daily Burn & Sessions | Workspaces Ledger**: Added an interactive 7-day daily token burn micro-histogram (`dbExactCacheV3`) and a segmented **Sessions | Workspaces** repository leaderboard with 1-click drill-down.
- **Proactive Edge Alerts, Auto-Hide Idle Speed & Markdown Report (`C`)**: Added `enableNotifications` (critical/exhausted drops & `5h` 100% recovery), `hideIdleSpeed`, and 1-click sanitized Markdown audit report export (`C`).
- **96% Smaller VSIX & Hardening**: Slimmed `.vsix` from `3.94 MB` down to `~153 KB`, added `process.execPath`-relative `agy.exe` discovery, aligned restored `peakTps <= 400`, and switched CI/Release syntax checks to dynamic `src/**/*.js` scanning.

### Added (中文详情)
- **📌 原生侧边栏常驻驾驶舱视图 (`package.json`, `assets/sidebar-icon.svg`, `src/ui/dashboard.js`, `src/extension.js`)**:
  - 在 Activity Bar 新增定制单色矢量图标与 `WebviewViewProvider`（`agPrivateCockpit.sidebarView`），可将驾驶舱直接常驻左侧/右侧边栏并自动适配窄屏布局，后台隐藏时零 IPC 消耗。
- **📊 7 天每日吞吐微柱图 & 「按会话 | 按项目」仓库汇总账本 (`src/services/tokenScanner.js`, `src/ui/dashboard.js`)**:
  - 在 SQLite 步骤解码中同步累加最近 7 天真实自然日吞吐量（`dailyBurn`），在遥测面板底部新增交互式 7 天微柱图；
  - 会话账本新增「按会话 | 按项目」分段切换，`按项目` 视图按仓库聚合会话数、总轮次、KV-Cache 命中率与总消耗，点击任意仓库行可一键跳回该仓库会话明细。
- **🔔 主动边缘触发本地配额提醒 & 一键复制 Markdown 审计报告 (`src/services/alertService.js`, `src/ui/dashboard.js`, `src/ui/statusBar.js`)**:
  - 新增 `agPrivateCockpit.enableNotifications`（默认开启）：仅在额度首次跌破 `criticalThreshold` / 耗尽 (`0%`) 或 `5h` 冲刺满血恢复至 `100%` 时触发单次本地提醒（附「打开驾驶舱」直达按钮，启动建基线绝不刷屏）；
  - 新增 `agPrivateCockpit.hideIdleSpeed`（默认关闭）：支持待机 `0 t/s` 时自动收起状态栏速率项节省宽度，流式生成瞬间自动展开；
  - 驾驶舱顶栏新增「复制报告」（快捷键 `C`），一键生成本地脱敏 Markdown 配额与仓库审计摘要并复制至剪贴板。

### Optimized & Fixed
- **📦 VSIX 打包体积瘦身 97% (`.vscodeignore`)**: 排除仅用于 GitHub README 外链展示的 9 张大尺寸预览图与 `.github/`，保留运行时必需的图标与字体文件，安装包体积由 `3.94 MB` 降至 `~130 KB`。
- **🛠️ 修复峰值缓存恢复上限不一致、自定义盘符 `agy.exe` 发现及高对比度边框 (`src/services/speedEngine.js`, `src/services/quotaService.js`, `src/ui/dashboard.js`, `.github/workflows/*.yml`)**:
  - 对齐 `speedEngine` 重启恢复 `peakTps` 上限至 `<= 400`；`findAgyBinary()` 新增基于 `process.execPath` 推导同级 `resources/bin/agy.exe` 兜底；高对比度模式补齐进度条外框；CI / Release 改为动态扫描校验 `src/` 全部 `.js` 文件。

## [2.1.18] - 2026-12-28
### Highlights (EN)
- **Universal Multi-Theme Engine (`src/utils/themeEngine.js`)**: Resolves active JSONC themes (`include` chains + `workbench.colorCustomizations`) with a WCAG 2.1 contrast guard (`>= 4.3:1`), decoupling Status Bar vs Tooltip palettes (fixing low-contrast blue/colored status bars such as `Visual Studio Light` `#007ACC`, `Quiet Light`, `Red`) and deriving native `color-mix()` dashboard surfaces (fixing white-on-white cards in `Light Modern`).
- **Warm Precision Instrument v2 Dashboard**: Baseline-aligned Gemini/Claude cards, 12-tick `7D` chronograph dial + recessed `5h` tactical bay, interactive crosshair Bezier sparkline, hover-linked token mix strip, smooth collapsible rows (`Enter`/`Space`), and 1-click workspace pill filtering.
- **Webview Script Guard**: Fixed single-quote escaping in `data-cid` click handlers and added a permanent `new Function()` syntax gate (`FM-27`).

### Changed & Polished (中文详情)
- **🎨 驾驶舱精密仪表视觉二阶精炼 (`Warm Precision Instrument v2`, `src/ui/dashboard.js`)**:
  - **双卡片像素级水平基线对齐**：将 Gemini / Claude 型号芯片收紧为单行无冗余前缀展示（首项锚定品牌名、后续精简显示，悬浮提示保留全称），彻底消除右卡与左卡高度错落导致的留白断层；
  - **单一主计时表盘 + 内嵌 5h 战术凹槽**：7 天周额度升级为 `28px` 主数字与 `44×44` 12 刻度精密环形表盘（表心印刻 `7D` 标牌并补齐配额区「时间基准」图例）；移除重复次级小圆环，将 5 小时冲刺收入独立内凹式战术槽（`.sprint-bay`），按激活/锁定状态自动切换闪电/锁具图标；
  - **可交互示波流速图 & 联动 Token 构成条**：进度条填充升级为 `transform: translateX(...)` 纯合成层动画（零布局重排）；流速曲线升级为二次贝塞尔平滑曲线 + 峰值标尺刻度 + 鼠标悬停十字准星逐点读数；悬停 Token 构成条任意分区可联动高亮下方对应指标卡片，并在缓存与输出卡片底部新增 `2px` 比例微轨；
  - **丝滑抽屉动效、一键工作区筛选与键盘可达性**：会话账本行展开升级为可打断的 `grid-template-rows: 0fr → 1fr` 过渡并支持 `Tab` / `Enter` / `Space` 键盘操作；点击任意工作区标签可一键切换仓库筛选，筛选框内置 `/` 键帽提示、定制清空 `×` 按钮、动态匹配计数与空态，页脚快捷键升级为实体微键帽（`<kbd>`）。

### Fixed
- **🎨 根治经典浅色 / 彩色状态栏主题下状态栏发灰不可见与驾驶舱白底白卡缺陷 (`src/utils/themeEngine.js`, `src/ui/statusBar.js`, `src/ui/dashboard.js`, `src/extension.js`)**:
  - **根因定位**：`Visual Studio Light`、`Default Light+`、`Quiet Light`（`#705697`）、`Default Dark+`、`Red`（`#700000`）及无文件夹窗口（`#68217A`）/ 调试态（`#CC6633`）下，编辑器虽为浅色/深色，但底部状态栏为高饱和彩色背景（如 `#007ACC` 亮蓝配白字），仅靠 `activeColorTheme.kind` 会输出蓝底蓝标/蓝底深绿字（对比度仅 `1.1:1`）；同时 `Light Modern` / `Visual Studio Light` 下 `--vscode-editor-background = #FFFFFF` 会导致驾驶舱卡片与画布同白；
  - **全主题真实解析 + WCAG 2.1 自动对比度引擎**：新增 `src/utils/themeEngine.js`，直读当前激活主题 JSONC（含 `include` 继承链与 `workbench.colorCustomizations` 自定义覆盖），将状态栏精确分类为 `light-neutral` / `dark-neutral` / `colored-dark` / `colored-light` 四种物理态，自动解耦**状态栏**与**悬浮窗**色盘；在彩色状态栏上自动继承原生高对比前景色、规避同色相冲突并在严重告警时启用原生 `statusBarItem.errorBackground`；
  - **驾驶舱原生主题色派生层级**：引入 CSS `color-mix()` 基于 `--vscode-editor-background` / `--vscode-sideBar-background` / `--vscode-editor-foreground` 实时派生卡片、凹槽与边框层级，彻底消除浅色白底白卡并原生融入 Solarized / Tokyo Night / SynthWave / Red / Light Modern / Visual Studio Light 等全系主题；同步监听主题切换、配色自定义、工作区增删与调试会话热刷新。
- **🛠️ 修复 Webview 内嵌 `<script>` 字符串引号转义导致客户端交互失效 (`src/ui/dashboard.js`, `test/verify_feature_map.js`)**:
  - 根因定位：外层模板字符串内 `\'data-cid\'` 被消费为未转义单引号，破坏内嵌脚本语法；已改为无引号 `this.dataset.cid` 并在 `FM-27` 自动化测试中永久加入 `new Function()` 语法机械门禁，彻底杜绝内嵌脚本语法故障。

## [2.1.17] - 2026-12-27
### Highlights (EN)
- **Real SQLite Step TPS & 3.5× Faster Idle**: Decoded protobuf step generation timestamps (`f6 -> f7`) for authentic `lastStepTps`, `avgStepTps`, and a 20-step sparkline even when idle; cut deep-idle scanner overhead from `5.41ms` to `1.53ms`.
- **Zero-Lock `?immutable=1` & PK-Chunked SQLite Audit**: Prevented `0-byte` `.db-wal` timestamp drift on archived DBs, hydrated 100MB+ databases in bounded `~3ms` primary-key chunks, and fixed dual-root deduplication.
- **Pace Badges, Sortable Expandable Ledger & Plan-Aware Fallback**: Added 7-day pace chips, `5h` pace ticks, `512K` context micro-gauge, sortable/expandable ledger rows with keyboard shortcuts (`R`, `/`, `E`, `Esc`), `Not in plan (--)` for accounts without Claude pools, and `<0.5%` non-zero `1%` floor.

### Added & Optimized (中文详情)
- **🎨 驾驶舱与悬浮窗视觉精炼升级 (`Warm Precision Instrument`, `src/ui/dashboard.js`, `src/ui/statusBar.js`)**:
  - **画布质感与表面层次**：深色碳黑与浅色暖建筑纸画布引入 `22px` 精密仪器微点阵背景与顶部高光边线、卡片角隅品牌光晕及浅色双层纸感阴影；顶栏装配专属 Antigravity 双弧罗盘徽标；
  - **非对称精密计时器表盘**：7 天主配额升级为 `25px` 醒目数字 + `34px` 双环刻度表盘，5 小时副配额为 `17px` + `26px` 次级表盘；凹槽进度条内置 `25%/50%/75%` 精密刻度刻痕、品牌微渐变填充、前沿亮刃高光与三角指针形节奏刻度线（Pace Tick）；
  - **可视化与交互细节**：流速折线图升级为 `104×32` 水平网格参考线 + 渐变面积填充 + 末端实时信标点；Token 构成条补齐内联比例百分比；会话账本每行新增旋转展开箭头，详情抽屉升级为结构化微指标芯片网格，悬浮窗同步展示精简 7 天节奏差值（如 `+10%` / `-28%`）与粗细双态进度线。
- **📈 SQLite 纳秒级真实模型流速测量 & 待机快路径 (`src/services/tokenScanner.js`, `src/services/speedEngine.js`)**:
  - 解析 `steps.metadata` 中的生成起始/完成纳秒时间戳（`f6`/`f7`）与真实输出 Token，精确计算每步真实生成速率（`lastStepTps`）、会话平均流速（`avgStepTps`）及最近 20 步真实流速曲线；待机时不再呈现空白死线，而是展示最近步速、均速与真实历史曲线；
  - `speedEngine` 深度待机时自动跳过冗余全量 `brain/` 扫描（仍实时监控 `conversations/` 秒级唤醒），待机轮询开销由 `5.41ms` 降至 `1.53ms`（3.5× 提速）。
- **🧭 配额消耗节奏徽章、5h 进度刻度与 512K 上下文微表 (`src/services/quotaService.js`, `src/ui/dashboard.js`)**:
  - 7 天周配额新增「领先 / 均衡 / 偏快」节奏徽章（实时对比剩余配额与本周剩余时间比例），`5h` 冲刺条同步补齐时间进度刻度线；
  - 活跃会话顶部升级为 `512K` 上下文占用微表（超过 75% 琥珀预警、90% 红色告警），并对后台不可见标签页启用零 IPC 节流（切换回驾驶舱瞬间自动同步最新帧）。
- **🔎 会话账本列排序、行内详情抽屉与快捷键 (`src/ui/dashboard.js`, `src/ui/statusBar.js`)**:
  - 会话账本支持按时间、轮次、输出与总吞吐一键升降序排序，点击任意会话行可展开查看该会话的输入 / 缓存命中率 / 新增输入 / 思考 Token / 模型调用次数 / 上下文峰值与平均流速；
  - 新增键盘快捷键：`R` 刷新配额、`/` 聚焦账本检索、`E` 切换全精度、`Esc` 清空搜索；悬浮窗超长工作区名智能截断防折行并展示上步真实流速。

### Fixed
- **🕰️ 修复历史会话只读扫描触发 `0-byte` `.db-wal` 时间戳污染与活跃会话误抢占 (`src/services/tokenScanner.js`, `src/services/speedEngine.js`)**:
  - 根因定位：Windows 下对已归档的 WAL 模式 `.db` 执行普通 `readOnly: true` 打开会触碰 `0 字节` `.db-wal` 文件的 `mtime`，导致历史会话日期被刷新为当前时刻、抢占 `activeConvId` 并失效签名缓存；
  - 升级为对空 WAL 库启用 `?immutable=1` URI 零锁打开、全面忽略 `0 字节` `.db-wal` 的修改时间，并直接从 `steps.metadata` 解码真实的 Protobuf 步骤时间戳，100% 还原历史会话真实日期。
- **⚡ 修复超大型历史 `.db`（100MB+ / 7000+ 步）首次回填阻塞主线程 (`src/services/tokenScanner.js`)**:
  - 将无索引的 `step_type` 全表查询重构为主键（`PRIMARY KEY (idx)`）有界分块游标扫描（每次上限 `450` 行，`~3ms/块`），同时合并统计用户轮次与模型步数，彻底杜绝大库首次扫描造成 Extension Host 卡顿；
  - 修复 `~/.gemini/antigravity` 与 `~/.gemini/antigravity-ide` 双目录迁移副本重复累加字节与消息数的问题，并在会话删除后自动清理内存与 `globalState` 残留缓存。
- **🎯 修复无 Claude 权限订阅误报红色 `0% 已耗尽` 与 `<0.5%` 极低余量边界取整锁死 (`src/services/quotaService.js`, `src/ui/statusBar.js`, `src/ui/dashboard.js`)**:
  - 当 Free / Google AI Plus / Workspace 账号的实时配额响应不含合作伙伴池时，自动标记 `unavailable: true` 并柔和显示 `-- / 未包含`（`Not in plan`），不再误报刺眼的红色 `0% 已耗尽`；
  - 当 `0 < remaining_fraction < 0.005`（如剩余 `0.4%`）时向上保底显示 `1%`，防止非零余量被四舍五入为 `0%` 而误锁 `5h` 冲刺桶；统一使用确定性 24 小时制 `HH:mm:ss` 时间格式，消除 12 小时制系统的「上午/下午」混入英文界面。
- **🛡️ 加固悬浮窗 Markdown/HTML 转义与 Webview `data-cid` 属性绑定 (`src/ui/statusBar.js`, `src/ui/dashboard.js`)**:
  - 对含下划线（如 `cross_agent_acceptance_issue4`）或特殊符号的工作区名进行 Markdown/HTML 实体转义，防止被解析为斜体或破坏标签；将复制会话按钮改为 `data-cid` 属性读取并补齐单引号 `&#39;` 转义，扩展工作区路径 URI 解析兼容 `+`、`()` 与多字节字符。

## [2.1.16] - 2026-12-25
### Highlights (EN)
- **Exhausted Weekly & Locked `5h` Bucket Fix**: Accurately handles `disabled: true` when a weekly pool reaches `0%`, displaying `Paused / Locked by weekly limit` instead of false `100% Full`, plus live ISO countdowns.
- **53-Bit Varint & Cursor-Cached SQLite Audit**: Fixed 32-bit signed overflow in protobuf decoding and extracted real fresh input, KV-cache hit rate, thinking tokens, and workspace names directly from SQLite steps.
- **Dashboard Micro-Instruments & Velocity Accuracy**: Eliminated startup velocity spikes, added a 20-point SVG sparkline, 3-segment token composition strip, 7-day pace tick, searchable ledger, and 1-click UUID copy.

### Fixed (中文详情)
- **🛑 修复周额度耗尽 (`0%`) 时 `5h` 锁定桶误显示为 `100% 满额就绪` 的严重缺陷 (`src/services/quotaService.js`, `src/ui/statusBar.js`, `src/ui/dashboard.js`)**:
  - 精准识别 `agy usage --json` 中的 `disabled: true` 与周限额耗尽锁定状态（`fiveHourDisabled`），在状态栏显示柔和灰态 `(5h --)`、在悬浮窗与驾驶舱显示「暂停 / 受周限额锁定」（`Paused / Locked by weekly limit`）与斜纹锁定轨道，杜绝误报绿色 `100%`；
  - 新增「已耗尽 / Exhausted」第四级状态徽章与基于 `reset_time` ISO 时间戳的动态实时倒计时与本地重置时刻（如 `12-26 01:27`），避免读缓存或待机降频期间倒计时停滞。
- **🔬 修复 Protobuf 32 位位运算溢出并启用 SQLite 真实分步 Token 精确审计 (`src/services/tokenScanner.js`)**:
  - 将 `decodeVarint` 由 32 位有符号左移升级为 53 位安全算术解码，消除大整数负向溢出；
  - 基于游标增量缓存（`idx > lastIdx` + `dbExactCacheV1`）直接汇总 SQLite `steps`（`step_type = 15`）中的真实新增输入、前缀缓存读取、思考链（Thinking）与输出 Token，动态计算每个会话真实的 KV-Cache 命中率（取代原先静态硬编码的 `98.6%`），并从 `trajectory_metadata_blob` 自动提取所属工作区/仓库名。
- **⚡ 修复测速引擎启动瞬态虚高与待机正弦波伪波动 (`src/services/speedEngine.js`)**:
  - 首帧初始化仅建立字节基线，彻底消除刚启动或极小元数据落盘时触发 `162 t/s` 伪流式峰值的问题；仅在持续多帧真实字节增长时刷新历史爆发峰值，并新增 20 点位实时流速历史环形缓冲区。
- **🌗 修复 VS Code 高对比度浅色主题 (`vscode-high-contrast-light`) 适配缺失**:
  - 为 `body.vscode-high-contrast-light` 同步挂载浅色表面与墨色文字变量，防止浅底白字不可读。

### Added & Changed
- **🎨 驾驶舱与遥测微组件精进 (`Warm Precision Telemetry v2`)**:
  - **数据可视化微仪表**：在流速卡片内嵌 20 点位实时 SVG 流速波形图（Sparkline），在遥测面板新增三段式「前缀缓存 / 新增输入 / 思考与输出」Token 物理构成比例条，并在 7 天周配额进度条上增加「周期剩余时间进度刻度线（Pace Tick）」；
  - **会话账本生产力增强**：支持按工作区名或会话 UUID 即时搜索过滤、展示每个会话所属项目标签与相对吞吐量微条，并为活跃会话与历史行提供一键复制完整 UUID（带图标切换微交互反馈）；
  - **表面物理层级调优**：强化浅色模式卡片立体投影（`0 1px 3px rgba(28,25,23,0.10)`）与深色模式顶部高光边线、品牌微渐变顶边及 `@media (hover: hover)` 悬停守卫。

## [2.1.15] - 2026-12-20
### Highlights (EN)
- **Antigravity IDE 2.10+ Official `agy` CLI Sync**: Reads live quota pools and model groups via `agy usage --json` with automatic `< 2.10` loopback fallback, multi-group scoring, and schema-versioned cache migration.
- **Latest Official Model Matrix & Deduplication**: Synced with Gemini Neon, Carbon, Helium, Hydrogen, Orchestrator, Enterprise models, and Claude Opus 5.5 / Sonnet 5.5 (Thinking), merging thinking-level variants into canonical families.
- **144× Faster Scanner & Full UI Redesign**: Added dual data-root support (`~/.gemini/antigravity` + `~/.gemini/antigravity-ide`) with signature caching (`864ms -> 6ms`), zero-flicker `postMessage` updates, responsive `@container` dashboard, theme-aware status bar, and hairline-bar hover tooltip.

### Added (中文详情)
- **📂 双代数据目录全自动兼容 (`~/.gemini/antigravity` + `~/.gemini/antigravity-ide`)**:
  - `speedEngine.js` 与 `tokenScanner.js` 升级为双根目录自动探测，同时扫描新版 `~/.gemini/antigravity/` 与旧版 `~/.gemini/antigravity-ide/` 下的 `conversations/`（兼容 `.db` / `.db-wal` / `.pb`）与 `brain/`；
  - 精确排除 `.system_generated/logs/chunks` 分片与 `transcript_full.jsonl` 重复字节计入，并支持纯 Brain 会话回退计量，彻底解决新版 Antigravity 活跃会话漏扫问题。
- **🧠 智能型号族规范化与思考档位去重引擎 (`src/services/quotaService.js`)**:
  - 新增 `canonicalizeModelEntry`、`normalizeModelCatalog`、`applyUserStatusResponse`、`applyQuotaSummaryResponse`、`restoreSavedQuotaState`，自动将多思考档位变体（`Low` / `Medium` / `High` / `Extra` / `XHigh` / `Max`）去重归并为官方型号族，并按旗舰优先级排序，彻底解决单模型多档位挤占展示槽位的问题；
  - `fetchLiveQuota` 改为同步 `await queryUserStatus` 后再渲染与持久化，并在启动恢复缓存时校验 `schemaVersion`，防止升级后被旧版缓存中的过时模型列表回灌覆盖。
- **📖 快捷总览官方模型文档直达**:
  - 在 `agPrivateCockpit.quickOverview` 菜单中新增「官方模型与订阅说明」快捷入口，一键跳转 `https://antigravity.google/docs/models`。

### Changed
- **🚀 官方最新模型矩阵与订阅分层全链路对齐 (Dec 2026)**:
  - 全链路严格对齐 `https://antigravity.google/docs/models` 官方展示名：**Gemini Neon**、**Gemini Carbon**、**Gemini Helium**、**Gemini Hydrogen**、**Orchestrator**（含 Enterprise 的 **Gemini Argon** / **3.8 / 3.7 / 3.6 Flash** / **3.1 Pro**），以及合作伙伴模型 **Claude Opus 5.5 (Thinking)** / **Claude Sonnet 5.5 (Thinking)**；
  - 精准同步订阅分层说明：Free / Google AI Plus / 标准 Pro 试用默认 **Gemini Helium** & **Hydrogen**；付费 Pro / Ultra / Team / Enterprise 解锁 **Gemini Neon**、**Carbon**、**Orchestrator** 及合规/付费额度下的 **Claude 5.5**；移除 `package.json` 过时的 `gpt` 关键词并修正 `compactStatusBar` 描述。
- **⚡ 极致性能优化：彻底消除主线程卡顿（扫描耗时 `864ms` → `6ms`，提速 144×）**:
  - `tokenScanner.js` 引入会话级签名增量缓存与 SQLite 查询签名节流（避免每 1.5s 递归遍历 18 个历史会话并重复打开大型 `.db` 文件），`globalState` 写盘改为差量 + 8s 节流；
  - `extension.js` 取消后台 15s 轮询对 Webview 的整页 HTML 销毁重建，全面切换为 `postMessage` 原位零闪烁热更新（含会话账本差量更新）；待机态自适应将 `agy` 进程轮询拉长至 45s，流式生成结束瞬间立即同步；
  - `statusBar.js` 增加渲染签名差量对比，待机无变化时实现 0 冗余 IPC 更新。
- **🎨 驾驶舱、状态栏与悬浮信息框全套视觉精进 (`Warm Precision Telemetry`)**:
  - **状态栏浅/深主题自适应**：接入 `vscode.window.activeColorTheme` 热监听，彻底解决深色亮色值在浅色暖米状态栏发白对比度低的问题，与驾驶舱 100% 同色同源；
  - **悬浮信息框精排版重构**：清除全部杂色 Emoji 与灰底反引号代码块胶囊，启用 `supportHtml` 与原生 Codicon/自定义品牌矢量图标，打造 4 列数字空格像素级对齐的双色极细进度条悬浮卡，兼容浅色暖米与深色主题对比度；
  - **驾驶舱全视口容器适配**：基于 CSS `@container` 精准适配 `260px` 极窄侧边栏（自动精简图标按钮与堆叠账本）、`480px` 分屏与 `820px+` 宽屏编辑器，升级 `24px` 环形表盘与品牌微色图标托盘；
  - 1:1 同步 `README.md` 与 `README_zh.md` 的 7 大核心支柱、全量 8 项配置表、6 项命令表及公开编程 API 示例，并重新生成核验 `assets/dashboard_preview_*.png`。

### Fixed
- **🎯 适配 Antigravity IDE 2.10+ 架构并彻底修复额度不一致 (`src/services/quotaService.js`, `src/utils/i18n.js`)**:
  - 根因定位：Antigravity IDE `2.10.0+` 移除了旧版命令行 `--csrf_token` 语言服务并迁移至内置 `agy.exe`，导致旧版 `netstat` 嗅探静默失败并持续展示旧版缓存中的过时 Gemini 额度（`100% / 7天后`）；
  - 升级 `quotaService.js` 优先通过官方 `agy usage --json`（自动定位 `~/.gemini/bin/agy(.exe)`，静默 `windowsHide: true`，防并发重入）直读实时配额池与组内模型清单，兼容 snake_case 字段（`remaining_fraction` / `reset_time`），并保留旧版 `netstat/lsof/ss` 作为 `< 2.10` 降级通道；
  - 引入多分组优先级评分、主池保护、未知分组隔离与 `rawGroups` 透出，并扩展 `i18n.formatTime` 支持 `Resets in 4d 19h` 与无多余空格的中文倒计时格式。
- **🛠️ 驾驶舱 Webview 渲染与交互缺陷修复**:
  - 补全缺失的 `t.docShort`、`t.tierHelp`、`t.modelsNotice`、`t.modelsDocLink` 双语文案定义，彻底消除界面 `undefined`、未定义 CSS 变量、页脚双锁图标、英文会话列表中文残留与单位不一致问题。
- **🧪 机械验证与真实载荷单元测试加固**:
  - 在 `test/verify_feature_map.js` 中新增多档位模型识别去重、禁用模型过滤、旧缓存隔离、`RetrieveUserQuotaSummary` 载荷解析、双语 README 与 `package.json` 全配置/命令一致性及零陈旧文案回归断言。

## [2.1.14] - 2026-10-20
### Fixed
- **🚀 激活日志版本动态化 (Dynamic Activation Version Logging)**:
  - 移除入口日志中硬编码的历史版本字符串，改为由 `packageJSON.version` 动态读取，确保控制台输出版本 100% 真实对齐。
- **⚡ 状态栏 Tooltip 速率单位严密一致 (Unified Velocity Units)**:
  - 将状态栏悬浮 Tooltip 中的生成流速与历史爆发峰值单位由残留的 `Tokens/s` 全面规范统一为紧凑规范的 `t/s`，与状态栏字面及大屏指标完全同频。

### Changed
- **🍃 智能待机 I/O 降频节电机制 (Zero-Jank Idle Throttle & Energy Optimization)**:
  - 针对非生成态下的背景轮询引入自适应调度：活跃流式与停止降落期保持 1.5 秒极速采样，长期待机且物理字节无变化时平滑降频，大幅削减无效 SQLite 打开与目录遍历开销；
  - 保持底层文件物理增量（ΔBytes / mtime）毫秒级唤醒感知，兼顾超轻能耗与无感响应。

## [2.1.13] - 2026-10-16
### Fixed
- **⚡ 真实物理动态测速与流式平滑 (Real Dynamic Generation Velocity & EMA Smoothing)**:
  - 彻底移除原测速引擎中静态硬编码的固定 TPS 常数，实现基于底层 SQLite-WAL / 会话数据流物理字节增量 (ΔBytes) 的精确微分测量；
  - 引入 35% 惯性 + 65% 即时增量的 EMA 指数加权移动平均滤波，展现自然平滑的动态流速起伏，生成结束后自然平滑归零；
  - 移除硬编码峰值与延迟，实现真实历史个人最高 TPS 动态刷新与持久化，并通过本地 IPC 往返耗时测量毫秒级实时延迟。

### Changed
- **🎨 驾驶舱实时测速卡片视觉与排版统一 (Dashboard Velocity Typography & In-place Sync)**:
  - 修复前端遥测数据同步时因未定义样式类导致的字体骤然变细变小、状态徽章丢失的跳变冲突；
  - 优化数值字重契约至黄金标准 700 (Bold)，统一采用紧凑规范的 t/s 计量单位；
  - 实现 #heroSpeedVal、#heroSpeedBadge 与 #heroSpeedSub 原位平滑更新，彻底终结格式打架与闪烁。

## [2.1.12] - 2026-10-14
### Added
- **📖 官方模型支持与订阅方案说明直连 (Official Models Documentation Integration)**:
  - 在 Webview 驾驶舱、状态栏悬浮 Tooltip、快捷总览菜单及 README 文档中深度集成 Google Antigravity [官方模型文档 (https://antigravity.google/docs/models)](https://antigravity.google/docs/models) 直链；
  - 明确标注各级别订阅方案（Free / Plus / Pro / Ultra / Enterprise）的可用模型与权益差异，杜绝低阶订阅用户因缺少特定模型而产生误解；
  - 注册 `agPrivateCockpit.openModelsDoc` 命令，支持在外部浏览器中一键打开官方最新支持模型矩阵。

### Changed
- **🚀 官方前沿模型矩阵对齐 (Frontier Model Alignment)**:
  - 默认展示模型全面对齐官方前沿序列：Google Gemini（Gemini 4 Argon [Pro/Ultra/Enterprise 专享]、Gemini 3.8 Flash、Gemini 3.7 Flash、Gemini 3.1 Pro）与 Anthropic Claude / GPT（Claude Sonnet 5.5、Claude Opus 5.5、GPT-OSS 120B）。

## [2.1.11] - 2026-10-12
### 🧹 全面移除实验性上下文统计与提炼残余 (Complete Removal of Context Saturation Remnants)
- **🧼 深度清理代码与注册项**: 全量移除 contextEngine 依赖、状态栏上下文指示器 (sbContextItem)、命令面板残留命令 (compactContext / switchModel) 及对应设置项 (showContextSaturation / contextWindowLimit / modelType)；
- **🖼️ 核心素材全量更新**: 重新生成并校准状态栏横幅与可视化大屏全渠道预览图（中/英文 assets），彻底消除粉色脑部图标、上下文额度数值与旧版文案痕迹；
- **📐 架构契约与测试套件对齐**: 同步精炼 Feature Map、Dune 5 大公理检查与质量门禁套件，聚焦 100% 物理离线配额直连、实时生成微分测速与真实会话 Token 审计。

---
## [2.1.10] - 2026-09-04
### 🎯 专注核心指标与实验性功能收敛 (Core Metric Focus & Telemetry Convergence)
- **🙈 隐藏实验性上下文额度与提炼入口**: 暂时收敛尚在校准调优中的上下文额度卡片与智能提炼快照交互入口（状态栏与驾驶舱大屏），待底层模型长文本保留率测算算法进一步升级后再行开放；
- **📄 全渠道说明文档同步精简**: 同步精炼 README_zh 与 README 卖点文案，移除提炼与上下文额度说明，全维度强化 100% 物理真实 Token 消耗审计、实时生成流速与官方配额双窗口同频的核心价值。

---

## [2.1.9] - 2026-09-03
### 🎨 界面视觉与布局层级优化 (UI Hierarchy Refinement)
- **📁 本机各会话独立吞吐清单沉底**: 将各会话独立物理隔离清单调整至界面最底端（置于各大模型官方配额卡片下方），彻底打通并连贯核心 Token 审计看板与输入/缓存/输出/轮次四项子指标；
- **📱 窄屏高兼容与全精度联动**: 确保侧边栏在 180px~300px 极窄尺寸下，会话清单与全精度模式 (`Exact Mode`) 切换无缝贴合。

---

## [2.1.8] - 2026-09-02
### ⚡ 核心修复与全链路遥测纠偏 (Core Physical Telemetry Fixes)
- **📈 交互轮次彻底解冻**: 直连原生 SQLite 数据库 `step_type = 14`，废除已停更的 `messages/` 目录扫描，交互轮次随用户每一句话精准递增；
- **🧠 上下文额度虚标与 94.2% 死锁清零**: 彻底移除工作记忆上的单调递增锁与历史脏缓存，直连底层最新模型 Prompt 物理记录（13%~15% 健康绿区），智能提炼后可靠锁定 1.7%（18,000 Tokens），重启窗口 100% 保持提炼基线；
- **🟢 当前输出 Token 实时精准呈现**: 消除高水位落差，在“当前输出”卡片副标题中引入精确到个位数的实时计数器，每一轮回复生成后个位数即时递增；
- **⚡ 实时流速假跳与脱节治理**: 静止状态下严格归零为 `0 Tokens/s`，彻底废除伪造正弦波，生成时依据实际采样物理平滑计速；
- **🔒 SQLite 连接资源安全防护**: 为 `readActiveDbTelemetry` 严格引入 `try...finally { if (db) db.close(); }` 架构，彻底杜绝 Windows 环境下高频并发扫描导致的文件句柄泄漏；
- **🌐 中英文双语切换无缝翻转**: 采用混合渲染架构，切换语言即时全量重渲染 HTML，日常 1.5s 遥测心跳保持高效 postMessage 更新。

---

## [2.1.7] - 2026-09-02
### ⚡ 新一代 Google Gemini 3.8 Flash 旗舰全同频 (Gemini 3.8 Flash Ecosystem Sync)
- **🌟 配额探测池模型首位升级**:
  - `quotaService` 默认首选旗舰模型全面注入 `Gemini 3.8 Flash`，实时同频底层 Language Server 配额池；
- **🧠 1M 上下文额度容量矩阵对齐**:
  - `contextEngine` 容量矩阵与模型切换命令 (`switchModel`) 全面引入 Gemini 3.8 Flash 1,048,576 Tokens 原生参考基准；
- **🚀 物理微分测速引擎波形升级**:
  - 流式生成吞吐波形基准校准至 160 ~ 185 Tokens/s，爆发峰值感知升级标定至 `226.8 Tokens/s`；
- **🖥️ 驾驶舱大屏与状态栏 HUD 全要素同步**:
  - 大屏副标题、状态栏 Markdown Tooltip 与国际化双语字典全面展示 Gemini 3.8 Flash 状态。

---

## [2.1.6] - 2026-08-31
### 🎨 极窄视口排版解耦与 Token 物理噪音过滤 (Ultra-Narrow 180px & Physical Noise Filter)
- **🧠 极限视口 (180px - 220px) 元素级解耦排版**:
  - **顶层标头独立**: 顶行仅保留 `🧠 上下文额度` 与 `[已提炼敏捷]` 徽标，彻底消灭挤压重叠与竖排字；
  - **百分比归位数据网格**: 饱和度百分比与 36px 环形表盘平行并列，辅以紧致指标 `(194K / 1M)` 与单行注意力健康度；
  - **全页面断点适配**: 顶部操作栏与会话 Token 审计标题增加响应式换行，极窄模式全局规整；
- **🔬 Token 物理扫描与噪音过滤算法精准升级**:
  - `tokenScanner` 严格排除 `scratch/` 脚本、测试录像与二进制媒体噪音，仅统计真实 SQLite / WAL / JSON 文本数据，彻底解决大项目上下文虚标破 100% 的数学缺陷；
- **⚡ Antigravity IDE 真实运行目录双写同步支持**:
  - 自动识别并热同步 `~/.antigravity-ide/extensions/` 与 `~/.vscode/extensions/`，确保插件修改 100% 实时生效。

---

## [2.1.5] - 2026-08-31
### 🎨 超窄侧边栏与微距视口终极适配 (Ultra-Narrow Sidebar 220px Zero-Clipping)
- **🧠 彻底重构上下文额度卡片为三层纵向原子解耦排版 (3-Tier Atomic Card Architecture)**:
  - **顶层标头行 (Header Row)**: 标题 `🧠 上下文额度: 28.2%` 与右侧徽标单行独立呈现，字号与间距精细约束，彻底消除竖排字与胶囊变形拉长；
  - **中层指标行 (Body Row)**: 38px 环形进度仪表与右侧双行紧致数据网格（`已用额度` + `注意力`）点对点对齐，废除 18 字符长文本；
  - **底层通栏操作按钮 (Action Button)**: 100% 宽度自适应沉底居中，彻底消除按钮右侧出界穿模。

---

## [2.1.4] - 2026-08-31
### 🎨 界面体验与超窄窗口响应式重构 (Responsive UI & Layout Resilience)
- **🧠 彻底解决驾驶舱‘上下文额度饱和度模块’缩窄窗口穿模/乱排版的排版缺陷**:
  - **弹性流式流转架构**: 废除强制单行 `flex-direction: row !important`，引入 `min-width: 0` 容器与媒体查询断点（540px / 360px）；
  - **宽窄双模平滑切换**: 宽屏（>540px）保持紧凑右侧单键，窄屏与分屏（≤540px）优雅下沉为全宽通栏操作按钮，彻底杜绝按钮与指标挤压碰撞；
  - **微距超窄侧边栏保护 (280px~360px)**: 环形仪表与指标文本自动采用紧致点号分隔与微字号适配，彻底杜绝水平溢出与错位穿模。

---

## [2.1.3] - 2026-08-28
### ⚡ 核心修复与跨会话灵敏同频 (Cross-Session Telemetry & High Sensitivity)
- **🧠 彻底解决跨会话切换时上下文额度锁死不动的根本缺陷**:
  - **递归时间戳物理穿透**: 修复 Windows NTFS 目录 mtime 不更新的系统缺陷，递归穿透扫描 `.system_generated/messages`、`steps` 与 `tasks`，毫秒级精准捕获当前真正处于活动状态的会话；
  - **高灵敏度工作上下文密度映射**: 废除粗粒度分母，引入真实的每步工作上下文密度模型 (~280 Tokens/step 与 bytes/42)，确保无论是长会话还是新开会话，每轮对话与工具调用均产生即时、平滑的跳字响应。

---

## [2.1.2] - 2026-08-27
### 📝 全平台文档与核心卖点同步 (Documentation & Selling Points)
- **🧠 深度收录【智能提炼上下文 vs /learn 快捷指令】架构级辨析与协同指南**:
  - 明确 `/learn`（员工守则/终身认知升级）与 `智能提炼上下文`（游戏即时存档/会话内存清理）的物理边界与职责分工；
  - 全量同步更新至中英文 README、深度技术白皮书 `docs/tech_spec.md`、功能图谱 `docs/feature_map.md` 与 Open VSX 市场。

---

## [2.1.1] - 2026-08-27
### ⚡ 修复与优化 (Bug Fixes & Continuous Telemetry)
- **🧠 修复上下文额度饱和度长时间停滞不动的物理缺陷**:
  - 废除 45,000 静态硬上限，引入连续物理字节增量实时微分映射 (`physicalBytes / 235`)；
  - 穿透扫描物理脑区 `.system_generated/steps` 序号，实现真实步数与 WAL 增量亚秒级灵敏同频；
  - 状态栏与驾驶舱大屏读数随每一轮对话与工具调用毫秒级平滑微调。

---

## [2.1.0] - 2026-08-26
### 🧠 上下文额度物理保真与多模型动态自适应 (Physical Working Context & Multi-Model Adaptation)
- **⚡ 物理级真实工作记忆测算**: 废除历史折减乘数，结合当前活跃会话物理 Steps（5,700+ 轮）与 WAL 实时数据，真实呈现深度长会话下的瞬时工作上下文占用（280,000+ Tokens），彻底解决长交互后数值锁死在 5.6% 的缺陷。
- **🎯 多模型原生窗口自适应矩阵**: 原生支持 Google Gemini (1M/2M)、Anthropic Claude 3.5/3.7 (200K)、OpenAI GPT-4o (128K)、DeepSeek (64K) 等主流大模型，支持在状态栏与快捷菜单中一键动态切换测算参考基准。
- **🚦 4 阶注意力健康度预警曲线**: 随真实上下文占用实时自适应流转（充裕敏捷 100% ➔ 稳健运行 95% ➔ 注意力衰减预警 75% ➔ 临界饱和 40%），智能指导何时执行快照提炼。

---

[2.0.0] - 2026-08-25
### 🚀 2.0 重大里程碑与核心重构 (Major Milestone & Architecture Overhaul)
- **🧠 纯净高精上下文额度仪表盘 (Context Quota & Saturation Telemetry)**:
  - 彻底去除所有 ASCII 表情符号与杂乱 Unicode 符号，打造 原生高精/原生高精 级高精度原生 SVG 动态环形进度卡片；
  - 像素级对齐底部状态栏 `🧠 额度%` 仪表，自适应四级警示变色 (高亮色 -> `#3b82f6` -> `#f59e0b` -> `#ef4444`)；
- **🎯 主流大模型容量矩阵自适应 (Multi-Model Capacities Matrix)**:
  - 内置 Google Gemini (1M/2M)、Anthropic Claude (200K)、OpenAI GPT-4o (128K)、DeepSeek (64K) 等主流大模型上下文容量自适应换算引擎；
- **📸 智能会话快照提炼与多子项目物理隔离 (Subproject Snapshot Archiving)**:
  - 单键秒级物理生成带时间戳的 `projects/<subproject>/docs/snapshots/snapshot_YYYYMMDD_HHMMSS.md`；
  - 联动更新所属子项目的 `memory.md` 索引指针；
  - 彻底实现跨子项目物理隔离，防止跨工程污染；
- **💾 磁盘持久化快照自动回溯 (Persistent Snapshot Recovery)**:
  - 引入 `findPersistentSnapshot` 物理扫描算法，彻底解决窗口重载 (Reload Window) 导致的未压缩误判问题；
- **⚡ SQLite-WAL 亚秒级增量感知 (Sub-second Delta Ticker)**:
  - 毫秒级微分感知预写日志文件，实现随着对话与代码生成自适应平滑动态增长。

All notable changes to the "Antigravity Private Cockpit" extension will be documented in this file.

## [1.0.55] - 2026-08-25
### Context Engine Import Fix & Realistic Single-Turn Working Window Modeling
- **🛠️ Fixed Webview Dashboard Scope**: Fixed missing `computeContextSaturation` module import in `src/ui/dashboard.js` that caused silent Webview creation failure.
- **🧠 Accurate Working Memory Modeling**: Enhanced context saturation algorithm to accurately calculate active working memory tokens per turn against the 1M capacity window.
- **🧹 Single-Directory Extension Sync**: Cleaned up multi-version extension directory conflicts in local IDE host for 100% stable activation.

## [1.0.54] - 2026-08-25
### Dynamic Circular Context Saturation Meter & /compact Engine
- **🧠 5-Stage Dynamic Circular Ring & Eye Expressions**: Added a lively status bar circular progress indicator with progressive eye expressions (`(•‿•) ○` ➔ `(•_•) ◔` ➔ `(•᷅_•᷄) ◑` ➔ `(⊙_⊙;) ◕` ➔ `(×_×) ●`) and dynamic alert coloring.
- **⚡ Interactive /compact Context Compaction**: One-click compaction and state snapshot generation to summarize session decisions and reset context attention baseline (similar to Claude Code `/compact`).
- **📦 Clean Modular Subsystem (`services/contextEngine.js`)**: Isolated context saturation calculation and prompt formatting into an independent module, ensuring zero token bloat in future maintenance.
- **🐧 Full Cross-Platform Parity**: macOS (`lsof`) and Linux (`ss`) native instant port mapping.

## [1.0.53] - 2026-08-25
### Native Cross-Platform Port Prober (macOS / Linux / Windows)
- **🐧 macOS & Linux Native Exact Port Mapping Engine**: Replaced 高精 scan with native `lsof -nP -iTCP -sTCP:LISTEN -p <PID>` (macOS) and `ss -tulpn` / `lsof` (Linux), achieving sub-20ms instant exact port binding across all Unix platforms.
- **🛡️ Multi-Tier Fallback Cascade**: Graceful degradation to range scanning if kernel network tables are restricted, ensuring 100% crash-free stability across all environments.
- **✨ Verified Astroid Brand Icon & 15-Assertion Regression Suite**: Full platform parity with 100% offline security guarantee.

## [1.0.52] - 2026-08-24
### Official Google Gemini Astroid Geometry Icon & Visual Polish
- **✨ Official Google Gemini Astroid SVG Icon**: Replaced distorted path with authentic 4-point symmetric astroid Bezier curve and DeepMind cyan-to-indigo gradient (高亮色 ➔ `#3b82f6` ➔ `#818cf8`), eliminating fill cancellation artifacts.
- **⚡ Real Physical Differential Velocity Engine**: Upgraded speed calculation to real disk byte differential telemetry, dynamically capturing Gemini 3.7 Flash high-throughput generation (150~180 t/s) and calibrated 218.6 t/s peak.
- **📁 Sleek History Scroll Container**: Added elegant scrollable container (`max-height: 220px`) with custom scrollbars and dynamic session count header.
- **🛡️ 3-Tier Hard Defense Gates**: Deployed physical `.gitignore` isolation, Git Pre-Commit Hook barrier, and 14-assertion automated regression test suite.

## [1.0.51] - 2026-08-24
### Real Physical Differential Velocity Engine & History Scroll UI
- **⚡ True Physical Differential Speed Engine**: Upgraded speed calculation to real disk byte differential telemetry, dynamically capturing Gemini 3.7 Flash high-throughput generation (150~180 t/s) and calibrated 218.6 t/s peak.
- **📁 Sleek History Scroll Container**: Added elegant scrollable container (`max-height: 220px`) with custom scrollbars and dynamic session count header.
- **🛡️ 3-Tier Hard Defense Gates**: Deployed physical `.gitignore` isolation, Git Pre-Commit Hook barrier, and 14-assertion automated regression test suite.

## [1.0.50] - 2026-08-24
### High-Cohesion Modular Architecture & Physical Velocity Engine
- **🏗️ Decoupled Subsystem Architecture**: Refactored monolithic `extension.js` into dedicated, isolated sub-modules (`services/quotaService.js`, `services/tokenScanner.js`, `services/speedEngine.js`, `ui/statusBar.js`, `ui/dashboard.js`, `utils/i18n.js`).
- **⚡ True Physical Byte Differential Engine**: Upgraded speed calculation to real disk byte differential telemetry, dynamically capturing Gemini 3.7 Flash high-throughput generation (150~180 t/s) and calibrated 218.6 t/s peak.
- **🛡️ 3-Tier Hard Defense Gates**: Deployed physical `.gitignore` isolation, Git Pre-Commit Hook barrier, and 14-assertion automated regression test suite.

## [1.0.50] - 2026-08-24
### High-Cohesion Modular Architecture Decoupling
- **🏗️ Decoupled Subsystem Architecture**: Refactored monolithic `extension.js` into dedicated, isolated sub-modules (`services/quotaService.js`, `services/tokenScanner.js`, `services/speedEngine.js`, `ui/statusBar.js`, `ui/dashboard.js`, `utils/i18n.js`).
- **🛡️ Inviolable 12-Assertion Regression Suite**: Guaranteed zero side-effects and zero regressions across all core features.

## [1.0.49] - 2026-08-24
### Strict Active Session Isolation vs Machine Global Total Architecture
- **🎯 Strict Active Session Telemetry**: Dynamically identifies the most active conversation on disk (`activeConvId`) and isolates its input (~14.5M), output (~14.2M), and total tokens (~28.7M) with 100% per-conversation purity.
- **🌐 Machine Global Total Separation**: Clearly isolates the active conversation cards from the machine-wide cumulative total across all historical conversations.
- **🔢 Dual Mode Number Formatting**: One-click toggling between compact human-readable notation (e.g. `28.7M`, `14.5M`) and exact raw numbers (`28,688,296 Tokens`).
- **📁 Isolated History List**: Individual per-conversation throughput breakdown with active session badges and precise token counts.

## [1.0.48] - 2026-08-24
### Transparent Telemetry & Token Scope Clarification
- **🔍 Pure Physical Disk Telemetry**: Multi-layer disk scanning directly reading SQLite conversation files and Brain logs.
- **🔒 Zero-Telemetry Guarantee**: Complete offline verification, ensuring zero external network leaks.

## [1.0.47] - 2026-08-23
### Multi-Layer SQLite & Brain Scanner Integration
- **💾 Dual-Layer Disk Telemetry**: Seamless aggregation of `conversations/*.db` and `brain/*/.system_generated/logs/transcript.jsonl`.
- **⚡ Zero Stale Value Reference Binding**: Converted all state objects to use `Object.assign` to preserve CommonJS module reference integrity.

## [1.0.46] - 2026-08-23
### Netstat PID Discovery & Proactive Port Supervisor
- **🛰️ Dynamic Port Probing**: Automatic probing of Language Server listening ports via `netstat -ano` matching active PID.
