# 🛸 Antigravity Private Cockpit

<div align="center">

![Version](https://img.shields.io/open-vsx/v/df-guan/antigravity-cockpit?style=flat-square&color=38bdf8)
![Installs](https://img.shields.io/open-vsx/dt/df-guan/antigravity-cockpit?style=flat-square&color=blue)
![Antigravity](https://img.shields.io/badge/Antigravity_IDE-Native_Compatible-38bdf8.svg?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-green.svg?style=flat-square)
![Privacy](https://img.shields.io/badge/Privacy-100%25_Offline-success.svg?style=flat-square)
![Offline](https://img.shields.io/badge/Telemetry-ZERO-purple.svg?style=flat-square)

</div>

> 🔒 **100% Pure Local & Offline AI Quota Monitor, Physical Token Audit, and Real-time Velocity Telemetry Cockpit.**  
> Zero external network requests · Zero telemetry leaks · Cross-platform native port handshake · Native Gemini & Claude quota sync · Minimalist status bar HUD

[🌐 **切换至中文文档 (README_zh.md)**](README_zh.md)

---

## 📸 Visual Preview

### 📍 1. Universal Multi-Theme Status Bar HUD & Hairline-Bar Hover Tooltip
> Auto-adapts across all built-in & custom themes (WCAG 2.1 contrast guard) · Decoupled status bar & tooltip palettes · Dual-weight hairline bars with 7-day pace delta · Real step & differential velocity (`t/s`)
![Status Bar Integration](https://raw.githubusercontent.com/DF-Guan/antigravity-cockpit/main/assets/statusbar_banner_en.png)

### 🛸 2. Interactive Quota & Physical Token Dashboard
> Warm Precision Instrument v2 · Native theme-derived surfaces (`color-mix()`) · 12-tick `7D` chronograph dials & recessed `5h` bays · Interactive sparkline scrubber & 1-click workspace filtering
![Dashboard Preview](https://raw.githubusercontent.com/DF-Guan/antigravity-cockpit/main/assets/dashboard_preview_en.png)

---

## 💎 7 Key Architectural Pillars

### 1. 🔒 100% Offline & Private (Zero Outbound · Zero Telemetry)
* **0 External Network Calls**: Absolutely zero requests to third-party or cloud APIs; quota sync runs strictly via the local official `agy` CLI or `127.0.0.1` loopback IPC with the local Language Server;
* **0 Telemetry & Analytics**: No tracking scripts, ping telemetry, analytics, or remote log aggregators—100% physical privacy isolation;
* **Zero Account Credentials Stored**: Never requests or persists Google passwords or OAuth refresh tokens; legacy fallback only caches an ephemeral local CSRF token strictly for `127.0.0.1` loopback IPC.

### 2. ⚡ Official `agy` CLI Sync + Legacy Port Handshake Engine
* **Antigravity IDE 2.10+ & App 2.x First-Class Sync**: Reads real-time quota pools and active model lists directly via the official local `agy usage --json` CLI (`~/.gemini/bin/agy`) with zero credential scraping;
* **Automatic Legacy Fallback (< 2.10)**: Falls back seamlessly to PID-exact native network table mapping (`netstat -ano` on Windows, `lsof` on macOS, `ss`/`lsof` on Linux) for older Language Server builds;
* **Concurrency & Cache Protection**: Non-overlapping polling with schema-versioned cache migration so upgrades never resurrect stale quota or model entries.

### 3. ✨ Google Gemini Official Quota Live Sync (7-Day & 5h Windows)
* **Official Model Matrix & Deduplication**: Synchronized with **Gemini Neon**, **Gemini Carbon**, **Gemini Helium**, **Gemini Hydrogen**, and **Orchestrator** (plus Enterprise models **Gemini Argon**, **Gemini 3.8 / 3.7 / 3.6 Flash**, and **Gemini 3.1 Pro**), automatically deduplicating thinking-level variants (`Low` / `Medium` / `High` / `Extra`) into clean canonical families;
* **Second-Precision Countdown, Pace Chips & Dual Pace Ticks**: Live ISO-backed reset countdowns paired with local wall-clock reset times, weekly surplus/burn pace chips (`+10% ahead` / `-28% burn`), and needle-capped pace ticks on both 7-day and 5-hour bars;
* **4-Tier Adaptive Alerts, Exhausted Lock & Plan-Aware Fallback**: Optimal (Green), Watch (Amber), Low (Red), Exhausted (`0%`), and muted `Not in plan` (`--`) for tiers without partner pools—accurately rendering locked `5h` buckets (`disabled: true`) as paused rather than false `100%`, and flooring non-zero `<0.5%` remainders to `1%`.

### 4. 🎭 Anthropic Claude Partner Quota Tracker
* **Partner Reasoning Model Coverage**: Synchronized with **Claude Opus 5.5 (Thinking)** and **Claude Sonnet 5.5 (Thinking)** partner quota pools, automatically deduplicated across thinking levels (`Low` / `Medium` / `High` / `Max`);
* **Dual Progress Bars**: 7-Day and 5-Hour sprint capacity bars with live in-place updates;
* **Adaptive Status Pill**: Seamless color-coded transitions between Optimal, Watch, and Low Quota.

> ⚠️ **Special Notice on Model Availability & Subscription Tiers**:  
> This extension monitors the physical quota pools exposed by the local Language Server. **The specific models available to you are strictly governed by your official Google Antigravity plan** (Free / Google AI Plus / Paid Google AI Pro / Google AI Ultra / Gemini Team Standard & Premium / Workspace PAYG / Gemini Enterprise):  
> - **Free / Google AI Plus / Standard Google AI Pro Trial**: Includes **Gemini Helium** (default) and **Gemini Hydrogen**;  
> - **Paid Google AI Pro (and eligible device trials) / Google AI Ultra**: Unlocks **Gemini Neon** (default), **Gemini Carbon**, **Orchestrator**, plus **Claude Opus 5.5 / Sonnet 5.5 (Thinking)** (non-trial paid Pro & Ultra);  
> - **Gemini Team / Workspace PAYG / Gemini Enterprise**: Includes first-party **Gemini Neon**, **Gemini Carbon**, **Gemini Helium**, **Gemini Hydrogen**, and **Orchestrator** (Enterprise also adds **Gemini Argon**, **Gemini 3.8 / 3.7 / 3.6 Flash**, and **Gemini 3.1 Pro**; Claude models require administrator opt-in & PAYG credits).  
> - *Note: Google Workspace Team plans and Workspace PAYG accounts use organization quotas or API-priced prepaid credits rather than consumer 5-hour / weekly reset buckets.*  
> **If specific frontier or partner models do not appear in your picker, this reflects official plan entitlement rules rather than an extension defect.**  
> Official model availability matrix: 👉 **[Google Antigravity Official Models & Plans Documentation](https://antigravity.google/docs/models)**

---

### 5. 🎯 Active Session Isolation, Immutable SQLite Audit & Fast Scanner
* **Dual-Generation Data Root Deduplication**: Automatically discovers and deduplicates sessions across `~/.gemini/antigravity/` and legacy `~/.gemini/antigravity-ide/` (`conversations/` `.db`/`.db-wal`/`.pb` & `brain/`), excluding duplicate `chunks/` and temporary media directories;
* **Zero-Lock `?immutable=1` & PK-Chunked SQLite Audit**: Opens archived WAL databases via `?immutable=1` URI (preventing `0-byte` `.db-wal` timestamp drift) and hydrates 100MB+ DBs via bounded primary-key chunks (`~3ms/chunk`) to extract authentic fresh input, prefix-cache hit ratios, thinking tokens, `512K` context depth, real protobuf step timestamps, and workspace names;
* **Proportional Composition Strip, 7-Day Burn & Visibility-Gated Sync**: Displays an interactive cross-linked 3-segment token composition trough (hover highlights corresponding metric cards + 2px cache/thinking micro-meters), a **7-day daily token burn micro-histogram**, `512K` context micro-gauge, interactive crosshair Bezier velocity sparkline, and zero-IPC background-tab throttling;
* **Global Aggregate Separation & Native Sidebar View**: Independently tracks machine-wide cumulative totals and docks directly in the **Activity Bar / Secondary Sidebar** (`Antigravity Cockpit` view) alongside the full-width editor dashboard;
* **📁 Sessions / Workspaces Ledger & One-Click Audit Export**: Toggle between **Sessions** and **Workspaces** aggregated leaderboard, filter by workspace or UUID (`/`), click any workspace pill to filter that repo, sort/expand rows via click or `Enter`/`Space`, or press `C` (`Report`) to copy a clean sanitized Markdown summary to clipboard.

### 6. 🚀 Real SQLite Step TPS & Differential Velocity Engine (`t/s`)
* **Nanosecond Step TPS Measurement**: Decodes SQLite protobuf generation start/end timestamps (`f6 → f7`) alongside real output tokens to compute authentic per-step velocity (`lastStepTps`, `avgStepTps`, and a 20-step sparkline even when idle);
* **Byte Differential Streaming & 3.5× Faster Deep-Idle**: Samples physical byte differentials every 1.5s during active streaming with 35% inertia + 65% EMA smoothing, then skips redundant deep-idle directory sweeps (`~1.5ms` idle overhead) while keeping instant write wake-up;
* **Peak Burst Calibration**: Dynamically records and persists your real historical peak velocity (`t/s`) and smoothly lands at `0 t/s (Idle)` with last/average step speed visible beside it.

### 7. 🔌 Programmatic Public API for Agents & Tools
To empower autonomous agents, CLI scripts, and companion extensions without duplicating port/token probing, this extension exports a read-only programmatic API on activation:

```javascript
const vscode = require('vscode');

const cockpitExt = vscode.extensions.getExtension('DF-Guan.antigravity-cockpit');
if (cockpitExt) {
    const api = cockpitExt.isActive ? cockpitExt.exports : await cockpitExt.activate();

    // 1. Live quota state (Gemini & Claude 7d / 5h remaining, reset times, normalized models)
    const quota = api.getQuotaState();
    console.log('Gemini 5h Remaining:', quota.gemini.fiveHourPercent + '%');
    console.log('Claude 7d Remaining:', quota.claude.weeklyPercent + '%');

    // 2. Live generation velocity & local IPC latency
    const speed = api.getSpeedState();
    console.log('Live TPS:', speed.currentTps, 'Peak:', speed.peakTps, 'Latency:', speed.latencyMs + 'ms');

    // 3. Physical token audit state
    const tokens = api.getTokenAnalytics();
    console.log('Active Session Total:', tokens.activeTotalFormatted);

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
| `agPrivateCockpit.criticalThreshold` | `20` | Red critical threshold percentage (%) |
| `agPrivateCockpit.defaultLanguage` | `"auto"` | Display language (`auto` / `zh` / `en`) |

## ⌨️ Commands

| Command ID | Description |
| :--- | :--- |
| `agPrivateCockpit.openDashboard` | Open the interactive Quota & Token Dashboard |
| `agPrivateCockpit.quickOverview` | Open Quick Pick Quota & Velocity Overview |
| `agPrivateCockpit.refresh` | Force immediate quota refresh from Language Server |
| `agPrivateCockpit.toggleLang` | Toggle dashboard & tooltip language (中 / EN) |
| `agPrivateCockpit.openNativeSettings` | Open extension settings directly |
| `agPrivateCockpit.openModelsDoc` | Open Google Antigravity official models & plans documentation |

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
