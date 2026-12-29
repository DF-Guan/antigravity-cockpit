# 🛸 Antigravity Private Cockpit

<div align="center">

![Version](https://img.shields.io/open-vsx/v/df-guan/antigravity-cockpit?style=flat-square&color=38bdf8)
![Installs](https://img.shields.io/open-vsx/dt/df-guan/antigravity-cockpit?style=flat-square&color=blue)
![Antigravity](https://img.shields.io/badge/Antigravity_IDE-Native_Compatible-38bdf8.svg?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-green.svg?style=flat-square)
![Privacy](https://img.shields.io/badge/Privacy-100%25_Offline-success.svg?style=flat-square)
![Offline](https://img.shields.io/badge/Telemetry-ZERO-purple.svg?style=flat-square)

</div>

> 🔒 **100% Local & Offline AI Quota Monitor, SQLite Exact Token Audit, Native Sidebar View & Real-Time Velocity HUD for Antigravity IDE and VS Code.**  
> Zero external network requests · Zero telemetry · Universal 21+ theme WCAG contrast · Official Gemini & Claude dual-window sync · 7-day burn & workspace ledger

[🌐 **切换至中文文档 (README_zh.md)**](https://github.com/DF-Guan/antigravity-cockpit/blob/main/README_zh.md) · [📋 **Changelog**](https://github.com/DF-Guan/antigravity-cockpit/blob/main/CHANGELOG.md) · [🛡️ **Security Policy**](https://github.com/DF-Guan/antigravity-cockpit/blob/main/SECURITY.md)

---

## ✨ What's New (`v2.1.17` – `v2.1.20`)

- **📌 Native Activity Bar Sidebar View**: Dock the full cockpit directly in the primary or secondary sidebar (`Antigravity Cockpit` container) with zero-IPC throttling when hidden.
- **🎨 Universal Multi-Theme WCAG 2.1 Engine**: Reads your active theme JSONC (including `include` inheritance & `workbench.colorCustomizations`) to decouple Status Bar vs Tooltip palettes and derive native `color-mix()` dashboard surfaces across all 21 built-in + custom themes (fixing blue/colored status bars like `Visual Studio Light` `#007ACC` and white-on-white cards in `Light Modern`).
- **📊 7-Day Daily Burn & Sessions | Workspaces Ledger**: Interactive 7-day daily token burn micro-histogram, segmented **Sessions | Workspaces** repository leaderboard, 1-click workspace pill filtering, and instant keyboard search (`/`).
- **🔔 Proactive Edge Alerts & 1-Click Markdown Report (`C`)**: Optional local notifications when quota drops below `criticalThreshold` / exhausts (`0%`) or when a `5h` bucket fully restores to `100%`; press `C` to copy a sanitized Markdown audit summary.
- **📦 96% Smaller VSIX & Automated Release Notes**: Slimmed `.vsix` package from `3.94 MB` down to `~153 KB`, with automated bilingual release notes extracted directly from `CHANGELOG.md`.

---

## 📸 Visual Preview

### 📍 1. Universal Multi-Theme Status Bar HUD & Hairline-Bar Hover Tooltip
> Auto-adapts across all built-in & custom themes (WCAG 2.1 contrast guard) · Decoupled status bar & tooltip palettes · Dual-weight hairline bars with 7-day pace delta · Optional `hideIdleSpeed` mode · Real SQLite step & differential velocity (`t/s`)
![Status Bar Integration](https://raw.githubusercontent.com/DF-Guan/antigravity-cockpit/main/assets/statusbar_banner_en.png?v=2.1.20)

### 🛸 2. Interactive Quota & Physical Token Dashboard (+ Native Sidebar View)
> Warm Precision Instrument v2 · Native theme-derived surfaces (`color-mix()`) · 12-tick `7D` chronograph dials & recessed `5h` bays · Interactive sparkline scrubber · 7-day daily burn histogram · **Sessions | Workspaces** ledger · 1-click Markdown audit report (`C`)
![Dashboard Preview](https://raw.githubusercontent.com/DF-Guan/antigravity-cockpit/main/assets/dashboard_preview_en.png?v=2.1.20)

---

## 💎 8 Key Architectural Pillars

### 1. 🔒 100% Offline & Private (Zero Outbound · Zero Telemetry)
* **0 External Network Calls**: Absolutely zero requests to third-party or cloud APIs; quota sync runs strictly via the local official `agy` CLI or `127.0.0.1` loopback IPC with the local Language Server;
* **0 Telemetry & Analytics**: No tracking scripts, ping telemetry, analytics, or remote log aggregators—100% physical privacy isolation;
* **Zero Account Credentials Stored**: Never requests or persists Google passwords or OAuth refresh tokens; legacy fallback only caches an ephemeral local CSRF token strictly for `127.0.0.1` loopback IPC.

### 2. ⚡ Official `agy` CLI Sync + Legacy Port Handshake Engine
* **Antigravity IDE 2.10+ & App 2.x First-Class Sync**: Reads real-time quota pools and active model lists directly via the official local `agy usage --json` CLI (`~/.gemini/bin/agy`, plus `process.execPath`-relative fallback for custom install drives) with zero credential scraping;
* **Automatic Legacy Fallback (< 2.10)**: Falls back seamlessly to PID-exact native network table mapping (`netstat -ano` on Windows, `lsof` on macOS, `ss`/`lsof` on Linux) for older Language Server builds;
* **Concurrency & Cache Protection**: Non-overlapping polling with schema-versioned cache migration so upgrades never resurrect stale quota or model entries.

### 3. ✨ Google Gemini Official Quota Live Sync (7-Day & 5h Windows)
* **Official Model Matrix & Deduplication**: Synchronized with **Gemini Neon**, **Gemini Carbon**, **Gemini Helium**, **Gemini Hydrogen**, and **Orchestrator** (plus Enterprise models **Gemini Argon**, **Gemini 3.8 / 3.7 / 3.6 Flash**, and **Gemini 3.1 Pro**), automatically deduplicating thinking-level variants (`Low` / `Medium` / `High` / `Extra`) into clean canonical families;
* **12-Tick `7D` Chronograph Dial & Dual Pace Ticks**: Live ISO-backed reset countdowns paired with local wall-clock reset times, weekly surplus/burn pace chips (`+10% ahead` / `-28% burn`), and needle-capped pace ticks on both 7-day and 5-hour bars;
* **4-Tier Adaptive Alerts, Exhausted Lock & Plan-Aware Fallback**: Optimal (Green), Watch (Amber), Low (Red), Exhausted (`0%`), and muted `Not in plan` (`--`) for tiers without partner pools—accurately rendering locked `5h` buckets (`disabled: true`) as paused rather than false `100%`, and flooring non-zero `<0.5%` remainders to `1%`.

### 4. 🎭 Anthropic Claude Partner Quota Tracker & Proactive Alerts
* **Partner Reasoning Model Coverage**: Synchronized with **Claude Opus 5.5 (Thinking)** and **Claude Sonnet 5.5 (Thinking)** partner quota pools, automatically deduplicated across thinking levels (`Low` / `Medium` / `High` / `Max`);
* **Recessed `5h` Sprint Bay & Lock Awareness**: Independently tracks 7-day and 5-hour windows with live in-place updates; automatically switches the `5h` bay to a striped locked state (`Paused · Locked by weekly limit`) when weekly quota hits `0%` (`disabled: true`), and gracefully renders `Not in plan (--)` on accounts without partner pools;
* **Edge-Triggered Local Quota Alerts**: Optional `enableNotifications` fires once (zero startup or repeat spam) when Gemini or Claude drops below `criticalThreshold`, reaches `0% Exhausted`, or when a `5h` sprint bucket fully restores to `100%`.

> ⚠️ **Special Notice on Model Availability & Subscription Tiers**:  
> This extension monitors the physical quota pools exposed by the local Language Server. **The specific models available to you are strictly governed by your official Google Antigravity plan** (Free / Google AI Plus / Paid Google AI Pro / Google AI Ultra / Gemini Team Standard & Premium / Workspace PAYG / Gemini Enterprise):  
> - **Free / Google AI Plus / Standard Google AI Pro Trial**: Includes **Gemini Helium** (default) and **Gemini Hydrogen**;  
> - **Paid Google AI Pro (and eligible device trials) / Google AI Ultra**: Unlocks **Gemini Neon** (default), **Gemini Carbon**, **Orchestrator**, plus **Claude Opus 5.5 / Sonnet 5.5 (Thinking)** (non-trial paid Pro & Ultra);  
> - **Gemini Team / Workspace PAYG / Gemini Enterprise**: Includes first-party **Gemini Neon**, **Gemini Carbon**, **Gemini Helium**, **Gemini Hydrogen**, and **Orchestrator** (Enterprise also adds **Gemini Argon**, **Gemini 3.8 / 3.7 / 3.6 Flash**, and **Gemini 3.1 Pro**; Claude models require administrator opt-in & PAYG credits).  
> - *Note: Google Workspace Team plans and Workspace PAYG accounts use organization quotas or API-priced prepaid credits rather than consumer 5-hour / weekly reset buckets.*  
> **If specific frontier or partner models do not appear in your picker, this reflects official plan entitlement rules rather than an extension defect.**  
> Official model availability matrix: 👉 **[Google Antigravity Official Models & Plans Documentation](https://antigravity.google/docs/models)**

---

### 5. 🎨 Universal Multi-Theme Engine (21 Built-In + Custom Themes)
* **True JSONC Theme Resolution**: Inspects your active theme definition (resolving `include` inheritance chains and `workbench.colorCustomizations` overrides) alongside workspace no-folder and active debug-session states;
* **Decoupled Status Bar vs Tooltip Palettes (`WCAG 2.1 >= 4.3:1`)**: Classifies the status bar into `light-neutral`, `dark-neutral`, `colored-dark` (e.g. `Visual Studio Light` `#007ACC`, `Quiet Light` `#705697`, `Red` `#700000`), or `colored-light`, guaranteeing crisp foreground contrast without hue clash while keeping the hover tooltip matched to the editor surface;
* **Native Theme-Derived Dashboard Surfaces**: Uses body-scoped CSS `color-mix()` over `--vscode-editor-background`, `--vscode-sideBar-background`, and `--vscode-editor-foreground` so cards, recessed bays, borders, and high-contrast frames blend organically into `Light Modern`, `Dark Modern`, `Solarized`, `Tokyo Night`, `SynthWave '84`, `Monokai`, `Abyss`, and custom themes.

### 6. 🎯 Active Session Isolation, Immutable SQLite Audit & Native Sidebar View
* **Dual-Generation Data Root Deduplication**: Automatically discovers and deduplicates sessions across `~/.gemini/antigravity/` and legacy `~/.gemini/antigravity-ide/` (`conversations/` `.db`/`.db-wal`/`.pb` & `brain/`), excluding duplicate `chunks/` and temporary media directories;
* **Zero-Lock `?immutable=1` & PK-Chunked SQLite Audit**: Opens archived WAL databases via `?immutable=1` URI (preventing `0-byte` `.db-wal` timestamp drift) and hydrates 100MB+ DBs via bounded primary-key chunks (`~3ms/chunk`) to extract authentic fresh input, prefix-cache hit ratios, thinking tokens, `512K` context depth, real protobuf step timestamps, daily burn totals, and workspace names;
* **Interactive Data-Viz & Visibility-Gated Sync**: Features a cross-linked 3-segment token composition strip (hover highlights metric cards + `2px` cache/output micro-meters), **7-day daily burn micro-histogram**, `512K` context micro-gauge, interactive crosshair Bezier sparkline, and zero-IPC background-tab throttling;
* **Native Activity Bar Sidebar + Sessions / Workspaces Ledger**: Dock permanently in the **Activity Bar / Secondary Sidebar** (`Antigravity Cockpit`) or open full-width; switch between **Sessions** and **Workspaces** aggregated leaderboard, filter by workspace or UUID (`/`), click any workspace pill to filter that repo, expand rows (`Enter`/`Space`), or press `C` (`Report`) to copy a clean sanitized Markdown summary.

### 7. 🚀 Real SQLite Step TPS & Differential Velocity Engine (`t/s`)
* **Nanosecond Step TPS Measurement**: Decodes SQLite protobuf generation start/end timestamps (`f6 → f7`) alongside real output tokens to compute authentic per-step velocity (`lastStepTps`, `avgStepTps`, and a 20-step sparkline even when idle);
* **Byte Differential Streaming & 3.5× Faster Deep-Idle**: Samples physical byte differentials every 1.5s during active streaming with 35% inertia + 65% EMA smoothing, then skips redundant deep-idle directory sweeps (`~1.5ms` idle overhead) while keeping instant write wake-up;
* **Peak Burst Calibration & Optional Auto-Hide**: Dynamically records and persists your real historical peak velocity (`t/s`), smoothly lands at `0 t/s (Idle)` with last/average step speed beside it, and supports `hideIdleSpeed` to reclaim status bar width while idle.

### 8. 🔌 Programmatic Public API for Agents & Tools
To empower autonomous agents, CLI scripts, and companion extensions without duplicating port/token probing, this extension exports a read-only programmatic API on activation:

```javascript
const vscode = require('vscode');

const cockpitExt = vscode.extensions.getExtension('DF-Guan.antigravity-cockpit');
if (cockpitExt) {
    const api = cockpitExt.isActive ? cockpitExt.exports : await cockpitExt.activate();

    // 1. Live quota state (Gemini & Claude 7d / 5h remaining, lock state, reset ISO, normalized models)
    const quota = api.getQuotaState();
    console.log('Gemini 5h Remaining:', quota.gemini.fiveHourPercent + '%');
    console.log('Claude 7d Remaining:', quota.claude.weeklyPercent + '%', '5h Locked:', quota.claude.fiveHourDisabled);

    // 2. Live streaming velocity, SQLite step TPS & local IPC latency
    const speed = api.getSpeedState();
    console.log('Live TPS:', speed.currentTps, 'Peak:', speed.peakTps, 'Latency:', speed.latencyMs + 'ms');

    // 3. Physical SQLite token audit, KV-cache hit rate, 7-day daily burn & workspace summary
    const tokens = api.getTokenAnalytics();
    console.log('Active Total:', tokens.activeTotalFormatted, 'KV-Cache:', tokens.activeCachedPercent + '%');
    console.log('Last / Avg Step TPS:', tokens.activeLastStepTps, '/', tokens.activeAvgStepTps);
    console.log('7-Day Burn Points:', tokens.dailyBurn.length, 'Workspaces:', tokens.workspaceSummary.length);

    // 4. Force an immediate live refresh
    await api.refresh();
}
```

---

## 🛠️ Configuration

Customize the extension in Antigravity IDE / VS Code Settings (`agPrivateCockpit`):

| Setting | Default | Description |
| :--- | :---: | :--- |
| `agPrivateCockpit.showGemini` | `true` | Show Google Gemini quota on status bar |
| `agPrivateCockpit.showClaude` | `true` | Show Anthropic Claude partner quota on status bar |
| `agPrivateCockpit.showTokenSpeed` | `true` | Show real-time Token generation velocity (`t/s`) |
| `agPrivateCockpit.hideIdleSpeed` | `false` | Auto-hide speed indicator when idle (`0 t/s`) and reveal while streaming |
| `agPrivateCockpit.enableNotifications` | `true` | Edge-triggered local alerts on critical/exhausted drops and 5h 100% recovery |
| `agPrivateCockpit.compactStatusBar` | `false` | Compact mode (hide 5h sprint indicator; show weekly quota only) |
| `agPrivateCockpit.refreshIntervalSeconds` | `15` | Background polling interval in seconds (minimum 5s) |
| `agPrivateCockpit.warningThreshold` | `50` | Amber warning threshold percentage (%) |
| `agPrivateCockpit.criticalThreshold` | `20` | Red critical threshold percentage (%) & proactive alert trigger |
| `agPrivateCockpit.defaultLanguage` | `"auto"` | Display language for dashboard, sidebar, tooltip & alerts (`auto` / `zh` / `en`) |

## ⌨️ Commands & Dashboard Shortcuts

### Command Palette

| Command ID | Description |
| :--- | :--- |
| `agPrivateCockpit.openDashboard` | Open the interactive Quota & Token Dashboard |
| `agPrivateCockpit.quickOverview` | Open Quick Pick Quota & Velocity Overview |
| `agPrivateCockpit.refresh` | Force immediate quota refresh from Language Server |
| `agPrivateCockpit.toggleLang` | Toggle dashboard, sidebar & tooltip language (中 / EN) |
| `agPrivateCockpit.openNativeSettings` | Open extension settings directly |
| `agPrivateCockpit.openModelsDoc` | Open Google Antigravity official models & plans documentation |

### Dashboard & Sidebar Keyboard Shortcuts

| Key | Action |
| :---: | :--- |
| `R` | Refresh live quota immediately |
| `/` | Focus the Sessions / Workspaces search filter |
| `E` | Toggle compact vs exact raw token numbers |
| `C` | Copy sanitized Markdown quota & workspace audit report to clipboard |
| `Esc` | Clear active ledger search filter |
| `Enter` / `Space` | Expand or collapse the focused session row |

---

## 📄 License

This project is licensed under the [MIT License](https://github.com/DF-Guan/antigravity-cockpit/blob/main/LICENSE).
