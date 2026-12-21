const vscode = require('vscode');

let currentPanel = undefined;
let lastRenderedLang = null;

function showDashboard(context, liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, onCommand) {
    if (currentPanel) {
        try {
            currentPanel.reveal(vscode.ViewColumn.One);
            updateDashboardIfOpen(liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, false);
            return currentPanel;
        } catch (_) {
            try { currentPanel.dispose(); } catch (_err) { /* Explicit safe fallback: non-blocking */ }
            currentPanel = undefined;
        }
    }

    try {
        currentPanel = vscode.window.createWebviewPanel(
            'agPrivateCockpit',
            currentLang === 'zh' ? 'Antigravity 隐私配额驾驶舱' : 'Antigravity Private Quota Cockpit',
            vscode.ViewColumn.One,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [context.extensionUri]
            }
        );

        lastRenderedLang = currentLang;
        currentPanel.webview.html = renderDashboardHtml(currentPanel.webview, liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang);

        currentPanel.webview.onDidReceiveMessage(msg => {
            if (onCommand && msg && msg.command) onCommand(msg.command);
        }, undefined, context.subscriptions);

        currentPanel.onDidDispose(() => {
            currentPanel = undefined;
        }, null, context.subscriptions);
        return currentPanel;
    } catch (err) {
        console.error('[Antigravity Private Cockpit] Webview create failed:', err);
        return null;
    }
}

function updateDashboardIfOpen(liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, forceFullRender = false) {
    if (currentPanel) {
        try {
            if (forceFullRender || currentLang !== lastRenderedLang) {
                lastRenderedLang = currentLang;
                currentPanel.webview.html = renderDashboardHtml(currentPanel.webview, liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang);
                return;
            }

            currentPanel.webview.postMessage({
                type: 'telemetryLiveSync',
                quota: liveQuotaState,
                speed: liveSpeedState,
                tokens: tokenAnalyticsState,
                lang: currentLang
            });
        } catch (_) { /* Explicit safe fallback: non-blocking */ }
    }
}

function showQuickOverview(context, liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, callbacks) {
    const isZh = currentLang === 'zh';
    const g = liveQuotaState.gemini;
    const c = liveQuotaState.claude;

    const gW = g.weeklyPercent !== null ? `${g.weeklyPercent}%` : '--%';
    const g5 = g.fiveHourPercent !== null ? `${g.fiveHourPercent}%` : '--%';
    const cW = c.weeklyPercent !== null ? `${c.weeklyPercent}%` : '--%';
    const c5 = c.fiveHourPercent !== null ? `${c.fiveHourPercent}%` : '--%';
    const gModelsStr = (liveQuotaState.geminiModels && liveQuotaState.geminiModels.length > 0)
        ? liveQuotaState.geminiModels.slice(0, 5).join(' · ')
        : 'Gemini Neon · Gemini Carbon · Gemini Helium · Gemini Hydrogen · Orchestrator';
    const cModelsStr = (liveQuotaState.claudeModels && liveQuotaState.claudeModels.length > 0)
        ? liveQuotaState.claudeModels.slice(0, 3).join(' · ')
        : 'Claude Opus 5.5 (Thinking) · Claude Sonnet 5.5 (Thinking)';

    const items = isZh ? [
        { label: `$(sparkle) Google Gemini: ${gW} (5h ${g5})`, description: `7天 ${g.weeklyResetTimeZh} | 5h ${g.fiveHourResetTimeZh}`, detail: gModelsStr },
        { label: `$(hubot) Anthropic Claude: ${cW} (5h ${c5})`, description: `7天 ${c.weeklyResetTimeZh} | 5h ${c.fiveHourResetTimeZh}`, detail: cModelsStr },
        { label: `$(zap) 实时流速: ${liveSpeedState.isStreaming ? liveSpeedState.currentTps + ' t/s (生成中)' : '0 t/s (待机)'} | 峰值 ${liveSpeedState.peakTps} t/s`, description: `延迟 ${liveSpeedState.latencyMs}ms | ${liveSpeedState.lastMeasuredTime}`, detail: '物理字节增量微分测速' },
        { label: `$(database) 当前会话: ${tokenAnalyticsState.activeTotalFormatted} (${tokenAnalyticsState.activeTotalExact})`, description: `ID ${tokenAnalyticsState.activeConvShort} | 输出 ${tokenAnalyticsState.activeOutputFormatted} | ${tokenAnalyticsState.activeRequests}轮`, detail: '严格仅统计当前活跃会话' },
        { label: `$(archive) 全局累计: ${tokenAnalyticsState.globalTotalFormatted} (${tokenAnalyticsState.globalTotalExact})`, description: `共 ${tokenAnalyticsState.globalConvsCount} 个会话`, detail: '本机所有 Antigravity 历史会话物理总和' },
        { label: `$(sync) 立即强制刷新`, description: '实时同步官方配额池与模型清单' },
        { label: `$(dashboard) 打开可视化驾驶舱`, description: '查看精密配额仪表与物理会话账本' },
        { label: `$(book) 官方模型与订阅说明`, description: '打开 antigravity.google/docs/models' },
        { label: `$(globe) 切换为 English`, description: '当前: 中文' },
        { label: `$(settings-gear) 打开插件设置`, description: '自定义预警阈值与刷新频率' }
    ] : [
        { label: `$(sparkle) Google Gemini: ${gW} (5h ${g5})`, description: `7d ${g.weeklyResetTimeEn} | 5h ${g.fiveHourResetTimeEn}`, detail: gModelsStr },
        { label: `$(hubot) Anthropic Claude: ${cW} (5h ${c5})`, description: `7d ${c.weeklyResetTimeEn} | 5h ${c.fiveHourResetTimeEn}`, detail: cModelsStr },
        { label: `$(zap) Velocity: ${liveSpeedState.isStreaming ? liveSpeedState.currentTps + ' t/s (Streaming)' : '0 t/s (Idle)'} | Peak ${liveSpeedState.peakTps} t/s`, description: `IPC ${liveSpeedState.latencyMs}ms | ${liveSpeedState.lastMeasuredTime}`, detail: 'Physical byte differential velocity' },
        { label: `$(database) Active Session: ${tokenAnalyticsState.activeTotalFormatted} (${tokenAnalyticsState.activeTotalExact})`, description: `ID ${tokenAnalyticsState.activeConvShort} | Out ${tokenAnalyticsState.activeOutputFormatted} | ${tokenAnalyticsState.activeRequests} turns`, detail: 'Strictly isolated to active conversation' },
        { label: `$(archive) Machine Global Total: ${tokenAnalyticsState.globalTotalFormatted} (${tokenAnalyticsState.globalTotalExact})`, description: `${tokenAnalyticsState.globalConvsCount} sessions`, detail: 'Cumulative total across local Antigravity sessions' },
        { label: `$(sync) Force Refresh Now`, description: 'Sync live quota pools and model catalog' },
        { label: `$(dashboard) Open Visual Dashboard`, description: 'View live quota cockpit & session ledger' },
        { label: `$(book) Official Models & Plans Docs`, description: 'Open antigravity.google/docs/models' },
        { label: `$(globe) Switch to Chinese (中文)`, description: 'Current: English' },
        { label: `$(settings-gear) Open Extension Settings`, description: 'Customize thresholds & polling rate' }
    ];

    vscode.window.showQuickPick(items, {
        placeHolder: isZh ? 'Antigravity 配额与速率总览' : 'Antigravity Quota & Velocity Overview'
    }).then(sel => {
        if (!sel) return;
        const txt = sel.label;
        if (txt.includes('可视化') || txt.includes('Visual')) {
            if (callbacks.onOpenDashboard) callbacks.onOpenDashboard();
        } else if (txt.includes('模型与订阅') || txt.includes('Models & Plans')) {
            if (callbacks.onOpenModelsDoc) callbacks.onOpenModelsDoc();
        } else if (txt.includes('切换') || txt.includes('Switch')) {
            if (callbacks.onToggleLang) callbacks.onToggleLang();
        } else if (txt.includes('设置') || txt.includes('Settings')) {
            if (callbacks.onOpenSettings) callbacks.onOpenSettings();
        } else if (txt.includes('刷新') || txt.includes('Refresh')) {
            if (callbacks.onRefresh) callbacks.onRefresh();
        }
    });
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

const RING_CIRCUMFERENCE = 59.690; // 2 * PI * 9.5

function ringOffset(pct) {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    return (RING_CIRCUMFERENCE * (1 - clamped / 100)).toFixed(2);
}

function renderDashboardHtml(webview, data, speed, tokens, lang) {
    const isZh = lang === 'zh';
    const cfg = vscode.workspace.getConfiguration('agPrivateCockpit');
    const warnPct = cfg.get('warningThreshold', 50);
    const critPct = cfg.get('criticalThreshold', 20);

    const gW = data.gemini.weeklyPercent !== null ? data.gemini.weeklyPercent : 0;
    const g5 = data.gemini.fiveHourPercent !== null ? data.gemini.fiveHourPercent : 0;
    const cW = data.claude.weeklyPercent !== null ? data.claude.weeklyPercent : 0;
    const c5 = data.claude.fiveHourPercent !== null ? data.claude.fiveHourPercent : 0;

    const gModelsList = (data.geminiModels && data.geminiModels.length > 0)
        ? data.geminiModels.slice(0, 5)
        : ['Gemini Neon', 'Gemini Carbon', 'Gemini Helium', 'Gemini Hydrogen', 'Orchestrator'];
    const cModelsList = (data.claudeModels && data.claudeModels.length > 0)
        ? data.claudeModels.slice(0, 3)
        : ['Claude Opus 5.5 (Thinking)', 'Claude Sonnet 5.5 (Thinking)'];

    const t = {
        title:          isZh ? 'Antigravity 配额驾驶舱' : 'Antigravity Quota Cockpit',
        liveTag:        data.isLive ? (isZh ? '实时同频' : 'Live Sync') : (isZh ? '同步中' : 'Syncing'),
        btnLang:        isZh ? 'EN' : '中文',
        btnSettings:    isZh ? '设置' : 'Settings',
        btnRefresh:     isZh ? '刷新' : 'Refresh',

        quotaSecTitle:  isZh ? '官方配额池' : 'Quota Pools',
        quotaSecSub:    isZh ? '官方 agy 实时同步 · 本地回环兜底' : 'Official agy CLI live sync & loopback fallback',

        geminiBrand:    'Google Gemini',
        geminiSub:      gModelsList.join(' · '),
        geminiSubFull:  (data.geminiModels && data.geminiModels.length > 0 ? data.geminiModels : gModelsList).join(' · '),
        claudeBrand:    'Anthropic Claude',
        claudeSub:      cModelsList.join(' · '),
        claudeSubFull:  (data.claudeModels && data.claudeModels.length > 0 ? data.claudeModels : cModelsList).join(' · '),
        docShort:       isZh ? '模型文档' : 'Models',
        tierHelp:       isZh ? '查看 Google Antigravity 官方模型支持与订阅方案说明' : 'View official Google Antigravity supported models and subscription plans',
        modelsNotice:   isZh
            ? '可用模型与配额受 Google Antigravity 订阅层级约束（Free / Plus / 标准 Pro 试用默认 Gemini Helium & Hydrogen；付费 Pro / Ultra / Team / Enterprise 解锁 Gemini Neon、Carbon、Orchestrator 及 Claude 5.5）。'
            : 'Model availability follows your Google Antigravity plan (Free / Plus / standard Pro trial includes Gemini Helium & Hydrogen; paid Pro / Ultra / Team / Enterprise unlocks Gemini Neon, Carbon, Orchestrator & Claude 5.5).',
        modelsDocLink:  isZh ? '官方模型矩阵' : 'Models matrix',

        statusOk:       isZh ? '充裕' : 'Optimal',
        statusWarn:     isZh ? '注意' : 'Watch',
        statusCrit:     isZh ? '偏低' : 'Low',
        weekLabel:      isZh ? '7 天周额度' : 'Weekly limit',
        fiveLabel:      isZh ? '5 小时冲刺' : '5h limit',
        resetTimeG:     isZh ? data.gemini.weeklyResetTimeZh : data.gemini.weeklyResetTimeEn,
        resetTimeC:     isZh ? data.claude.weeklyResetTimeZh : data.claude.weeklyResetTimeEn,
        fiveResetG:     isZh ? data.gemini.fiveHourResetTimeZh : data.gemini.fiveHourResetTimeEn,
        fiveResetC:     isZh ? data.claude.fiveHourResetTimeZh : data.claude.fiveHourResetTimeEn,

        tokenTitle:     isZh ? '会话物理遥测' : 'Session Telemetry',
        activePillLbl:  isZh ? '活跃会话' : 'Active',
        btnPrecExact:   isZh ? '切换全精度整数与简写格式' : 'Toggle compact and exact token precision',
        precExactLbl:   isZh ? '全精度' : 'Exact',

        heroTotLbl:     isZh ? '当前会话总吞吐' : 'Active session',
        heroTotSub:     isZh ? '输入 + 输出物理累计' : 'Cumulative input & output',
        heroTotTip:     isZh ? `严格仅统计当前活跃会话 (${tokens.activeConvId}) 的全部物理吞吐。` : `Strictly isolated to the active session (${tokens.activeConvId}).`,

        heroSpdLbl:     isZh ? '实时生成流速' : 'Generation speed',
        heroSpdSub:     isZh ? `峰值 ${speed.peakTps} t/s · 延迟 ${speed.latencyMs}ms` : `Peak ${speed.peakTps} t/s · ${speed.latencyMs}ms IPC`,
        idleText:       isZh ? '待机' : 'Idle',
        streamText:     isZh ? '生成中' : 'Streaming',

        heroGlobLbl:    isZh ? '本机全局累计' : 'Machine total',
        heroGlobSub:    isZh ? `共 ${tokens.globalConvsCount} 个本地会话` : `Across ${tokens.globalConvsCount} sessions`,
        heroGlobTip:    isZh ? '本机磁盘上所有 Antigravity 历史会话的物理 Token 总和。' : 'Cumulative total across all local Antigravity sessions.',

        inTitle:        isZh ? '输入 Token' : 'Input',
        inTip:          isZh ? `当前会话上下文与历史消息（含 ${tokens.activeCachedPercent} 前缀缓存）。` : `Context tokens for active session (${tokens.activeCachedPercent} prefix cache).`,
        cacheTitle:     isZh ? '前缀缓存' : 'Prefix cache',
        cacheHint:      isZh ? `命中率 ${tokens.activeCachedPercent}` : `${tokens.activeCachedPercent} hit`,
        cacheTip:       isZh ? '底层 KV-Cache 直接命中的上下文部分。' : 'Portion served directly from KV prefix cache.',
        outTitle:       isZh ? '输出 Token' : 'Output',
        outTip:         isZh ? '当前会话生成的思考链、代码与执行产物。' : 'Generated reasoning traces, code, and artifacts.',
        reqTitle:       isZh ? '交互轮次' : 'Turns',
        reqHint:        isZh ? '提问与工具调度' : 'Prompts & steps',
        unitTimes:      isZh ? '轮' : 'turns',

        historyTitle:   isZh ? '本机会话账本' : 'Session Ledger',
        historyCount:   isZh ? `${tokens.globalConvsCount} 个会话 · 物理隔离` : `${tokens.globalConvsCount} sessions · Isolated`,
        colSession:     isZh ? '会话 ID' : 'Session',
        colTurns:       isZh ? '轮次' : 'Turns',
        colOut:         isZh ? '输出' : 'Output',
        colTotal:       isZh ? '总计' : 'Total',

        footerSafe:     isZh ? '100% 纯本地离线运行 · 零外部遥测' : '100% Local & Offline · Zero Telemetry',
        footerSync:     isZh ? '最后同步' : 'Last sync'
    };

    function statusMeta(pct) {
        if (pct < critPct) return { label: t.statusCrit, tone: 'crit' };
        if (pct < warnPct) return { label: t.statusWarn, tone: 'warn' };
        return { label: t.statusOk, tone: 'ok' };
    }

    function toneForPct(pct, brandTone) {
        if (pct < critPct) return 'var(--c-crit)';
        if (pct < warnPct) return 'var(--c-warn)';
        return brandTone;
    }

    const gStat = statusMeta(Math.min(gW, g5));
    const cStat = statusMeta(Math.min(cW, c5));

    const gWColor = toneForPct(gW, 'var(--c-gemini)');
    const g5Color = toneForPct(g5, 'var(--c-gemini)');
    const cWColor = toneForPct(cW, 'var(--c-claude)');
    const c5Color = toneForPct(c5, 'var(--c-claude)');

    const gChipsHtml = gModelsList.map(m => `<span class="model-chip">${escapeHtml(m)}</span>`).join('');
    const cChipsHtml = cModelsList.map(m => `<span class="model-chip">${escapeHtml(m)}</span>`).join('');

    const realHistoryHtml = (tokens.conversationsList || []).map(r => {
        const dotClass = r.isActive ? 'row-dot is-active' : 'row-dot';
        const activeTag = r.isActive ? `<span class="row-tag">${isZh ? '当前' : 'Active'}</span>` : '';
        return `<div class="ledger-row${r.isActive ? ' is-current' : ''}">
          <div class="ledger-id">
            <span class="${dotClass}"></span>
            <span class="mono-id" title="${escapeHtml(r.cid)}">${escapeHtml(r.cidShort)}</span>
            ${activeTag}
            <span class="ledger-time">${escapeHtml(r.timeStr)}</span>
          </div>
          <div class="ledger-nums">
            <span class="num-col num-turns" data-label="${escapeHtml(t.colTurns)}">${r.msgs}</span>
            <span class="num-col num-out token-val" data-label="${escapeHtml(t.colOut)}" data-compact="${escapeHtml(r.outFormatted)}" data-exact="${escapeHtml(r.outExact)}">${escapeHtml(r.outFormatted)}</span>
            <span class="num-col num-tot token-val" data-label="${escapeHtml(t.colTotal)}" data-compact="${escapeHtml(r.totalFormatted)}" data-exact="${escapeHtml(r.totalExact)}">${escapeHtml(r.totalFormatted)}</span>
          </div>
        </div>`;
    }).join('');

    const emptyLedgerHtml = `<div class="ledger-empty">${isZh ? '暂未检测到本地会话记录' : 'No local sessions detected yet'}</div>`;

    return `<!DOCTYPE html>
<html lang="${isZh ? 'zh-CN' : 'en'}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: https:;">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(t.title)}</title>
<style>
:root {
  --radius-sm: 6px;
  --radius-md: 11px;
  --radius-pill: 999px;

  /* Obsidian Warm Dark Palette */
  --bg-canvas: var(--vscode-editor-background, #141413);
  --bg-surface: rgba(255, 255, 255, 0.036);
  --bg-surface-alt: rgba(255, 255, 255, 0.018);
  --bg-hover: rgba(255, 255, 255, 0.06);
  --bg-chip: rgba(255, 255, 255, 0.055);
  --border-subtle: rgba(255, 255, 255, 0.08);
  --border-strong: rgba(255, 255, 255, 0.15);
  --shadow-card: none;

  --ink-primary: var(--vscode-editor-foreground, #EFECE6);
  --ink-secondary: #B4AEA4;
  --ink-muted: var(--vscode-descriptionForeground, #858077);

  --c-gemini: #60A5FA;
  --c-gemini-well: rgba(96, 165, 250, 0.12);
  --c-claude: #E07A57;
  --c-claude-well: rgba(224, 122, 87, 0.13);
  --c-ok: #4ADE80;
  --c-ok-bg: rgba(74, 222, 128, 0.12);
  --c-warn: #FBBF24;
  --c-warn-bg: rgba(251, 191, 36, 0.14);
  --c-crit: #F87171;
  --c-crit-bg: rgba(248, 113, 113, 0.14);
  --track-bg: rgba(255, 255, 255, 0.08);
  --ring-track: rgba(255, 255, 255, 0.13);
}

body.vscode-light {
  --bg-canvas: var(--vscode-editor-background, #F5F4EE);
  --bg-surface: #FFFFFF;
  --bg-surface-alt: rgba(28, 25, 23, 0.024);
  --bg-hover: rgba(28, 25, 23, 0.048);
  --bg-chip: rgba(28, 25, 23, 0.048);
  --border-subtle: rgba(28, 25, 23, 0.09);
  --border-strong: rgba(28, 25, 23, 0.17);
  --shadow-card: 0 1px 2px rgba(28, 25, 23, 0.05), 0 4px 12px rgba(28, 25, 23, 0.03);

  --ink-primary: #1C1917;
  --ink-secondary: #57534E;
  --ink-muted: #78716C;

  --c-gemini: #2563EB;
  --c-gemini-well: rgba(37, 99, 235, 0.085);
  --c-claude: #C96442;
  --c-claude-well: rgba(201, 100, 66, 0.095);
  --c-ok: #15803D;
  --c-ok-bg: rgba(21, 128, 61, 0.09);
  --c-warn: #B45309;
  --c-warn-bg: rgba(180, 83, 9, 0.10);
  --c-crit: #DC2626;
  --c-crit-bg: rgba(220, 38, 38, 0.10);
  --track-bg: rgba(28, 25, 23, 0.08);
  --ring-track: rgba(28, 25, 23, 0.13);
}

body.vscode-high-contrast, body.vscode-high-contrast-light {
  --border-subtle: var(--vscode-contrastBorder, currentColor);
  --border-strong: var(--vscode-contrastBorder, currentColor);
  --shadow-card: none;
}

*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

html, body {
  background: var(--bg-canvas);
  color: var(--ink-primary);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  font-size: 13px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

body {
  padding: 20px 18px 24px;
  overflow-x: hidden;
}

.cockpit-shell {
  width: 100%;
  max-width: 820px;
  margin: 0 auto;
  container-type: inline-size;
  container-name: cockpit;
}

.cockpit {
  width: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

/* Header */
.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border-subtle);
}

.brand-cluster {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.app-mark {
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm);
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-card);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-primary);
  flex-shrink: 0;
}

.title-stack {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}

.page-title {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--ink-primary);
  white-space: nowrap;
}

.live-indicator {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 500;
  color: var(--c-ok);
  background: var(--c-ok-bg);
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  white-space: nowrap;
}

.live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  animation: pulseDot 2.2s ease-in-out infinite;
}

@keyframes pulseDot {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.4; transform: scale(0.82); }
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.tool-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 29px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--ink-secondary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  touch-action: manipulation;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 120ms cubic-bezier(0.16, 1, 0.3, 1);
}

.tool-btn:hover {
  background: var(--bg-hover);
  border-color: var(--border-strong);
  color: var(--ink-primary);
}

.tool-btn:active {
  transform: scale(0.96);
}

.tool-btn:focus-visible,
.doc-link:focus-visible,
.metric-action:focus-visible {
  outline: 2px solid var(--c-gemini);
  outline-offset: 2px;
}

.refresh-svg {
  transition: transform 420ms cubic-bezier(0.16, 1, 0.3, 1);
}

.refresh-svg.is-spinning {
  transform: rotate(360deg);
}

/* Section Headers */
.sec-bar {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
  flex-wrap: wrap;
}

.sec-heading {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}

.sec-title {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.025em;
  text-transform: uppercase;
  color: var(--ink-secondary);
}

.sec-meta {
  font-size: 11px;
  color: var(--ink-muted);
}

/* Primary Quota Grid */
.quota-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.quota-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-card);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.quota-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.provider-id {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.provider-logo {
  width: 30px;
  height: 30px;
  border-radius: 7px;
  background: var(--bg-chip);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.provider-logo.logo-gemini { background: var(--c-gemini-well); }
.provider-logo.logo-claude { background: var(--c-claude-well); }

.provider-name-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex-wrap: wrap;
}

.provider-name {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.012em;
  color: var(--ink-primary);
  white-space: nowrap;
}

.doc-link {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-muted);
  text-decoration: none;
  border-radius: 4px;
  padding: 1px 4px;
  transition: color 140ms ease, background-color 140ms ease;
}

.doc-link:hover {
  color: var(--ink-primary);
  background: var(--bg-hover);
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  white-space: nowrap;
  flex-shrink: 0;
}

.status-pill.tone-ok { color: var(--c-ok); background: var(--c-ok-bg); }
.status-pill.tone-warn { color: var(--c-warn); background: var(--c-warn-bg); }
.status-pill.tone-crit { color: var(--c-crit); background: var(--c-crit-bg); }

.status-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.model-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: -4px;
}

.model-chip {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ink-secondary);
  background: var(--bg-chip);
  padding: 2px 7px;
  border-radius: 5px;
  line-height: 1.4;
}

/* Quota Window Rows */
.window-list {
  display: flex;
  flex-direction: column;
  gap: 13px;
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--border-subtle);
}

.window-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.window-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.window-labels {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.window-name {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-primary);
}

.window-reset {
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.window-reset.is-full {
  color: var(--c-ok);
}

.window-gauge {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  flex-shrink: 0;
}

.window-pct {
  font-size: 16px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.018em;
  min-width: 42px;
  text-align: right;
}

.ring-svg {
  width: 24px;
  height: 24px;
  transform: rotate(-90deg);
  flex-shrink: 0;
}

.ring-bg {
  fill: none;
  stroke: var(--ring-track);
  stroke-width: 2.5;
}

.ring-fg {
  fill: none;
  stroke-width: 2.5;
  stroke-linecap: round;
  transition: stroke-dashoffset 280ms cubic-bezier(0.16, 1, 0.3, 1), stroke 200ms ease;
}

.bar-track {
  height: 3.5px;
  width: 100%;
  border-radius: var(--radius-pill);
  background: var(--track-bg);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: var(--radius-pill);
  transition: width 280ms cubic-bezier(0.16, 1, 0.3, 1), background-color 200ms ease;
}

.quota-footnote {
  margin-top: 9px;
  padding: 0 2px;
  font-size: 11px;
  color: var(--ink-muted);
  line-height: 1.55;
}

.quota-footnote a {
  color: var(--ink-secondary);
  text-decoration: none;
  font-weight: 500;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: 6px;
  border-bottom: 1px solid var(--border-strong);
  transition: color 140ms ease, border-color 140ms ease;
}

.quota-footnote a:hover {
  color: var(--ink-primary);
  border-color: var(--ink-primary);
}

/* Telemetry Ledger */
.telemetry-panel {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-card);
  overflow: hidden;
}

.telemetry-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border-subtle);
  flex-wrap: wrap;
}

.session-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ink-secondary);
  min-width: 0;
}

.session-id-pill {
  font-family: "SF Mono", "Cascadia Code", Consolas, monospace;
  font-size: 11px;
  color: var(--ink-primary);
  background: var(--bg-chip);
  padding: 1px 6px;
  border-radius: 4px;
}

.telemetry-primary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.metric-cell {
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.metric-cell + .metric-cell {
  border-left: 1px solid var(--border-subtle);
}

.metric-action {
  background: transparent;
  border: 0;
  text-align: left;
  font-family: inherit;
  cursor: pointer;
  transition: background-color 140ms ease;
}

.metric-action:hover {
  background: var(--bg-hover);
}

.metric-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-muted);
  display: flex;
  align-items: center;
  gap: 6px;
}

.metric-value-row {
  display: flex;
  align-items: baseline;
  gap: 7px;
  flex-wrap: wrap;
}

.metric-value {
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.022em;
  line-height: 1.15;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.metric-unit {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-secondary);
}

.metric-sub {
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.speed-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  font-weight: 500;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  color: var(--ink-muted);
  background: var(--bg-chip);
  white-space: nowrap;
}

.speed-badge.is-streaming {
  color: var(--c-gemini);
  background: var(--c-gemini-well);
}

.speed-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
  display: none;
}

.speed-badge.is-streaming .speed-dot {
  display: inline-block;
  animation: pulseDot 1.4s ease-in-out infinite;
}

.telemetry-breakdown {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-surface-alt);
}

.sub-cell {
  padding: 11px 16px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.sub-cell + .sub-cell {
  border-left: 1px solid var(--border-subtle);
}

.sub-label {
  font-size: 11px;
  color: var(--ink-muted);
  display: flex;
  align-items: center;
  gap: 6px;
}

.swatch {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.sub-value {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.01em;
}

.sub-hint {
  font-size: 10.5px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Session Ledger Table */
.ledger-panel {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-card);
  overflow: hidden;
}

.ledger-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 16px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-surface-alt);
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-muted);
}

.ledger-cols {
  display: grid;
  grid-template-columns: 56px 76px 76px;
  gap: 10px;
  text-align: right;
}

.ledger-body {
  max-height: 210px;
  overflow-y: auto;
}

.ledger-body::-webkit-scrollbar { width: 5px; }
.ledger-body::-webkit-scrollbar-track { background: transparent; }
.ledger-body::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 3px; }

.ledger-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 16px;
  font-size: 12px;
  border-bottom: 1px solid var(--border-subtle);
  transition: background-color 120ms ease;
}

.ledger-row:last-child { border-bottom: 0; }
.ledger-row:hover { background: var(--bg-hover); }
.ledger-row.is-current { background: var(--bg-surface-alt); }

.ledger-id {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 auto;
}

.row-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--border-strong);
  flex-shrink: 0;
}

.row-dot.is-active {
  background: var(--c-ok);
}

.mono-id {
  font-family: "SF Mono", "Cascadia Code", Consolas, monospace;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-primary);
  white-space: nowrap;
}

.row-tag {
  font-size: 10px;
  font-weight: 600;
  color: var(--c-ok);
  background: var(--c-ok-bg);
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  white-space: nowrap;
}

.ledger-time {
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ledger-nums {
  display: grid;
  grid-template-columns: 56px 76px 76px;
  gap: 10px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.num-col { font-size: 12px; color: var(--ink-secondary); }
.num-tot { font-weight: 600; color: var(--ink-primary); }

.ledger-empty {
  padding: 18px 16px;
  text-align: center;
  font-size: 12px;
  color: var(--ink-muted);
}

/* Footer */
.footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--border-subtle);
  font-size: 11px;
  color: var(--ink-muted);
  flex-wrap: wrap;
}

.footer-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.footer-sync {
  font-variant-numeric: tabular-nums;
  color: var(--ink-secondary);
  font-weight: 500;
}

/* Container-Query & Media-Query Multi-Viewport Adaptation (240px sidebar -> 900px+ wide tab) */
@container cockpit (max-width: 580px) {
  .quota-grid { grid-template-columns: 1fr; }
  .telemetry-primary { grid-template-columns: 1fr; }
  .metric-cell + .metric-cell { border-left: 0; border-top: 1px solid var(--border-subtle); }
  .telemetry-breakdown { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sub-cell:nth-child(odd) { border-left: 0; }
  .sub-cell:nth-child(n+3) { border-top: 1px solid var(--border-subtle); }
  .ledger-cols, .ledger-nums { grid-template-columns: 44px 62px 62px; gap: 6px; }
  .ledger-time { display: none; }
}

@container cockpit (max-width: 420px) {
  .topbar { flex-direction: column; align-items: stretch; gap: 10px; }
  .toolbar { justify-content: flex-end; }
  .quota-card { padding: 14px; }
  .metric-cell, .sub-cell { padding: 11px 13px; }
  .telemetry-head, .ledger-head, .ledger-row { padding-left: 13px; padding-right: 13px; }
}

@container cockpit (max-width: 340px) {
  .btn-label { display: none; }
  .tool-btn { padding: 0 8px; }
  .telemetry-breakdown { grid-template-columns: 1fr; }
  .sub-cell + .sub-cell { border-left: 0; border-top: 1px solid var(--border-subtle); }
  .ledger-head { display: none; }
  .ledger-row { flex-direction: column; align-items: flex-start; gap: 5px; }
  .ledger-nums { width: 100%; grid-template-columns: repeat(3, 1fr); text-align: left; }
  .num-col::before { content: attr(data-label) " "; font-size: 10px; color: var(--ink-muted); font-weight: 400; }
}

@media (max-width: 580px) {
  body { padding: 14px 12px 20px; }
}

@media (prefers-reduced-motion: reduce) {
  .live-dot, .speed-badge.is-streaming .speed-dot { animation: none; }
  .tool-btn, .bar-fill, .ring-fg, .ledger-row, .metric-action, .refresh-svg { transition: none; }
}
</style>
</head>
<body>
<div class="cockpit-shell">
<main class="cockpit">
  <header class="topbar">
    <div class="brand-cluster">
      <span class="app-mark" aria-hidden="true">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9"/>
          <path d="M12 12l4-3"/>
          <path d="M7.5 16.5h9"/>
        </svg>
      </span>
      <div class="title-stack">
        <h1 class="page-title">${escapeHtml(t.title)}</h1>
        <span class="live-indicator" id="liveBadge"><span class="live-dot"></span>${escapeHtml(t.liveTag)}</span>
      </div>
    </div>
    <div class="toolbar">
      <button type="button" class="tool-btn" onclick="toggleLang()" title="${isZh ? 'Switch to English' : '切换中文'}" aria-label="Toggle language">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
        <span class="btn-label">${escapeHtml(t.btnLang)}</span>
      </button>
      <button type="button" class="tool-btn" onclick="openSettings()" title="${escapeHtml(t.btnSettings)}" aria-label="${escapeHtml(t.btnSettings)}">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        <span class="btn-label">${escapeHtml(t.btnSettings)}</span>
      </button>
      <button type="button" class="tool-btn" onclick="refresh()" title="${escapeHtml(t.btnRefresh)}" aria-label="${escapeHtml(t.btnRefresh)}">
        <svg id="refreshSvg" class="refresh-svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>
        <span class="btn-label">${escapeHtml(t.btnRefresh)}</span>
      </button>
    </div>
  </header>

  <section aria-label="${escapeHtml(t.quotaSecTitle)}">
    <div class="sec-bar">
      <div class="sec-heading">
        <h2 class="sec-title">${escapeHtml(t.quotaSecTitle)}</h2>
        <span class="sec-meta">${escapeHtml(t.quotaSecSub)}</span>
      </div>
    </div>

    <div class="quota-grid">
      <article class="quota-card">
        <div class="quota-head">
          <div class="provider-id">
            <span class="provider-logo logo-gemini" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <defs>
                  <linearGradient id="geminiGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#38BDF8"/>
                    <stop offset="55%" stop-color="#3B82F6"/>
                    <stop offset="100%" stop-color="#6366F1"/>
                  </linearGradient>
                </defs>
                <path d="M12 2C12 7.5 7.5 12 2 12C7.5 12 12 16.5 12 22C12 16.5 16.5 12 22 12C16.5 12 12 7.5 12 2Z" fill="url(#geminiGrad)"/>
              </svg>
            </span>
            <div class="provider-name-wrap">
              <span class="provider-name">${escapeHtml(t.geminiBrand)}</span>
              <a href="https://antigravity.google/docs/models" target="_blank" class="doc-link" title="${escapeHtml(t.tierHelp)}" onclick="openOfficialModelsDoc(); return false;">
                <span>${escapeHtml(t.docShort)}</span>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 17L17 7"/><path d="M7 7h10v10"/></svg>
              </a>
            </div>
          </div>
          <span class="status-pill tone-${gStat.tone}" id="gStatusPill"><span class="status-dot"></span>${escapeHtml(gStat.label)}</span>
        </div>

        <div class="model-chips" id="geminiModelsSub" title="${escapeHtml(t.geminiSubFull)}">${gChipsHtml}</div>

        <div class="window-list">
          <div class="window-item">
            <div class="window-top">
              <div class="window-labels">
                <span class="window-name">${escapeHtml(t.weekLabel)}</span>
                <span class="window-reset" id="gWeekReset">${escapeHtml(t.resetTimeG)}</span>
              </div>
              <div class="window-gauge">
                <span class="window-pct" id="gWeekVal">${data.gemini.weeklyPercent !== null ? data.gemini.weeklyPercent + '%' : '--'}</span>
                <svg class="ring-svg" viewBox="0 0 24 24" aria-hidden="true">
                  <circle class="ring-bg" cx="12" cy="12" r="9.5"/>
                  <circle class="ring-fg" id="gWeekRing" cx="12" cy="12" r="9.5" stroke="${gWColor}" stroke-dasharray="${RING_CIRCUMFERENCE}" stroke-dashoffset="${ringOffset(gW)}"/>
                </svg>
              </div>
            </div>
            <div class="bar-track"><div class="bar-fill" id="gWeekBar" style="width:${gW}%; background:${gWColor};"></div></div>
          </div>

          <div class="window-item">
            <div class="window-top">
              <div class="window-labels">
                <span class="window-name">${escapeHtml(t.fiveLabel)}</span>
                <span class="window-reset${g5 >= 100 ? ' is-full' : ''}" id="g5hReset">${escapeHtml(t.fiveResetG)}</span>
              </div>
              <div class="window-gauge">
                <span class="window-pct" id="g5hVal">${data.gemini.fiveHourPercent !== null ? data.gemini.fiveHourPercent + '%' : '--'}</span>
                <svg class="ring-svg" viewBox="0 0 24 24" aria-hidden="true">
                  <circle class="ring-bg" cx="12" cy="12" r="9.5"/>
                  <circle class="ring-fg" id="g5hRing" cx="12" cy="12" r="9.5" stroke="${g5Color}" stroke-dasharray="${RING_CIRCUMFERENCE}" stroke-dashoffset="${ringOffset(g5)}"/>
                </svg>
              </div>
            </div>
            <div class="bar-track"><div class="bar-fill" id="g5hBar" style="width:${g5}%; background:${g5Color};"></div></div>
          </div>
        </div>
      </article>

      <article class="quota-card">
        <div class="quota-head">
          <div class="provider-id">
            <span class="provider-logo logo-claude" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <path d="M13.5 2.5L12 7L10.5 2.5C10.3 1.9 9.7 1.5 9 1.5C8.2 1.5 7.5 2.2 7.5 3C7.5 3.3 7.6 3.6 7.8 3.9L10.2 8.5L5.5 6.2C5.2 6.1 4.9 6 4.6 6C3.7 6 3 6.7 3 7.6C3 8.3 3.5 8.9 4.1 9.1L8.7 10.6L4.2 12.1C3.6 12.3 3.1 12.9 3.1 13.6C3.1 14.5 3.8 15.2 4.7 15.2C5 15.2 5.3 15.1 5.6 15L10.2 12.7L7.8 17.3C7.6 17.6 7.5 17.9 7.5 18.2C7.5 19 8.2 19.7 9 19.7C9.7 19.7 10.3 19.3 10.5 18.7L12 14.2L13.5 18.7C13.7 19.3 14.3 19.7 15 19.7C15.8 19.7 16.5 19 16.5 18.2C16.5 17.9 16.4 17.6 16.2 17.3L13.8 12.7L18.4 15C18.7 15.1 19 15.2 19.3 15.2C20.2 15.2 20.9 14.5 20.9 13.6C20.9 12.9 20.4 12.3 19.8 12.1L15.3 10.6L19.9 9.1C20.5 8.9 21 8.3 21 7.6C21 6.7 20.3 6 19.4 6C19.1 6 18.8 6.1 18.5 6.2L13.8 8.5L16.2 3.9C16.4 3.6 16.5 3.3 16.5 3C16.5 2.2 15.8 1.5 15 1.5C14.3 1.5 13.7 1.9 13.5 2.5Z" fill="var(--c-claude)"/>
              </svg>
            </span>
            <div class="provider-name-wrap">
              <span class="provider-name">${escapeHtml(t.claudeBrand)}</span>
              <a href="https://antigravity.google/docs/models" target="_blank" class="doc-link" title="${escapeHtml(t.tierHelp)}" onclick="openOfficialModelsDoc(); return false;">
                <span>${escapeHtml(t.docShort)}</span>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 17L17 7"/><path d="M7 7h10v10"/></svg>
              </a>
            </div>
          </div>
          <span class="status-pill tone-${cStat.tone}" id="cStatusPill"><span class="status-dot"></span>${escapeHtml(cStat.label)}</span>
        </div>

        <div class="model-chips" id="claudeModelsSub" title="${escapeHtml(t.claudeSubFull)}">${cChipsHtml}</div>

        <div class="window-list">
          <div class="window-item">
            <div class="window-top">
              <div class="window-labels">
                <span class="window-name">${escapeHtml(t.weekLabel)}</span>
                <span class="window-reset" id="cWeekReset">${escapeHtml(t.resetTimeC)}</span>
              </div>
              <div class="window-gauge">
                <span class="window-pct" id="cWeekVal">${data.claude.weeklyPercent !== null ? data.claude.weeklyPercent + '%' : '--'}</span>
                <svg class="ring-svg" viewBox="0 0 24 24" aria-hidden="true">
                  <circle class="ring-bg" cx="12" cy="12" r="9.5"/>
                  <circle class="ring-fg" id="cWeekRing" cx="12" cy="12" r="9.5" stroke="${cWColor}" stroke-dasharray="${RING_CIRCUMFERENCE}" stroke-dashoffset="${ringOffset(cW)}"/>
                </svg>
              </div>
            </div>
            <div class="bar-track"><div class="bar-fill" id="cWeekBar" style="width:${cW}%; background:${cWColor};"></div></div>
          </div>

          <div class="window-item">
            <div class="window-top">
              <div class="window-labels">
                <span class="window-name">${escapeHtml(t.fiveLabel)}</span>
                <span class="window-reset${c5 >= 100 ? ' is-full' : ''}" id="c5hReset">${escapeHtml(t.fiveResetC)}</span>
              </div>
              <div class="window-gauge">
                <span class="window-pct" id="c5hVal">${data.claude.fiveHourPercent !== null ? data.claude.fiveHourPercent + '%' : '--'}</span>
                <svg class="ring-svg" viewBox="0 0 24 24" aria-hidden="true">
                  <circle class="ring-bg" cx="12" cy="12" r="9.5"/>
                  <circle class="ring-fg" id="c5hRing" cx="12" cy="12" r="9.5" stroke="${c5Color}" stroke-dasharray="${RING_CIRCUMFERENCE}" stroke-dashoffset="${ringOffset(c5)}"/>
                </svg>
              </div>
            </div>
            <div class="bar-track"><div class="bar-fill" id="c5hBar" style="width:${c5}%; background:${c5Color};"></div></div>
          </div>
        </div>
      </article>
    </div>

    <p class="quota-footnote">
      <span>${escapeHtml(t.modelsNotice)}</span>
      <a href="https://antigravity.google/docs/models" target="_blank" onclick="openOfficialModelsDoc(); return false;"><span>${escapeHtml(t.modelsDocLink)}</span><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 17L17 7"/><path d="M7 7h10v10"/></svg></a>
    </p>
  </section>

  <section aria-label="${escapeHtml(t.tokenTitle)}">
    <div class="sec-bar">
      <div class="sec-heading">
        <h2 class="sec-title">${escapeHtml(t.tokenTitle)}</h2>
      </div>
    </div>

    <div class="telemetry-panel">
      <div class="telemetry-head">
        <div class="session-tag">
          <span class="row-dot is-active"></span>
          <span>${escapeHtml(t.activePillLbl)}</span>
          <span class="session-id-pill" id="activeSessionPill" title="${escapeHtml(tokens.activeConvId)}">${escapeHtml(tokens.activeConvShort)}</span>
        </div>
        <button type="button" class="tool-btn" onclick="togglePrecision()" title="${escapeHtml(t.btnPrecExact)}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>
          <span id="precText">${escapeHtml(t.precExactLbl)}</span>
        </button>
      </div>

      <div class="telemetry-primary">
        <button type="button" class="metric-cell metric-action" onclick="togglePrecision()" title="${escapeHtml(t.heroTotTip)}">
          <span class="metric-label">${escapeHtml(t.heroTotLbl)}</span>
          <span class="metric-value-row">
            <span id="liveActiveTotal" class="metric-value token-val" data-compact="${escapeHtml(tokens.activeTotalFormatted)}" data-exact="${escapeHtml(tokens.activeTotalExact)}" title="${escapeHtml(tokens.activeTotalExact)} Tokens">${escapeHtml(tokens.activeTotalFormatted)}</span>
          </span>
          <span class="metric-sub">${escapeHtml(t.heroTotSub)}</span>
        </button>

        <div class="metric-cell">
          <span class="metric-label">${escapeHtml(t.heroSpdLbl)}</span>
          <div class="metric-value-row" id="liveSpeedBox">
            <span id="heroSpeedVal" class="metric-value" style="color:${speed.isStreaming ? 'var(--c-gemini)' : 'var(--ink-primary)'};">${speed.isStreaming ? speed.currentTps : 0} <span class="metric-unit">t/s</span></span>
            <span id="heroSpeedBadge" class="speed-badge${speed.isStreaming ? ' is-streaming' : ''}"><span class="speed-dot"></span><span id="heroSpeedBadgeTxt">${escapeHtml(speed.isStreaming ? t.streamText : t.idleText)}</span></span>
          </div>
          <span class="metric-sub" id="heroSpeedSub">${escapeHtml(t.heroSpdSub)}</span>
        </div>

        <button type="button" class="metric-cell metric-action" onclick="togglePrecision()" title="${escapeHtml(t.heroGlobTip)}">
          <span class="metric-label">${escapeHtml(t.heroGlobLbl)}</span>
          <span class="metric-value-row">
            <span id="liveGlobalTotal" class="metric-value token-val" data-compact="${escapeHtml(tokens.globalTotalFormatted)}" data-exact="${escapeHtml(tokens.globalTotalExact)}" title="${escapeHtml(tokens.globalTotalExact)} Tokens">${escapeHtml(tokens.globalTotalFormatted)}</span>
          </span>
          <span class="metric-sub" id="liveGlobalSub">${escapeHtml(t.heroGlobSub)}</span>
        </button>
      </div>

      <div class="telemetry-breakdown">
        <button type="button" class="sub-cell metric-action" onclick="togglePrecision()" title="${escapeHtml(t.inTip)}">
          <span class="sub-label"><span class="swatch" style="background:var(--c-gemini);"></span>${escapeHtml(t.inTitle)}</span>
          <span id="liveInputVal" class="sub-value token-val" data-compact="${escapeHtml(tokens.activeInputFormatted)}" data-exact="${escapeHtml(tokens.activeInputExact)}">${escapeHtml(tokens.activeInputFormatted)}</span>
          <span class="sub-hint" id="liveInSubHint">${escapeHtml(tokens.activeInputExact)}</span>
        </button>
        <button type="button" class="sub-cell metric-action" onclick="togglePrecision()" title="${escapeHtml(t.cacheTip)}">
          <span class="sub-label"><span class="swatch" style="background:var(--ink-muted);"></span>${escapeHtml(t.cacheTitle)}</span>
          <span id="liveCacheVal" class="sub-value token-val" data-compact="${escapeHtml(tokens.activeCachedFormatted)}" data-exact="${escapeHtml(tokens.activeCachedExact)}">${escapeHtml(tokens.activeCachedFormatted)}</span>
          <span class="sub-hint">${escapeHtml(t.cacheHint)}</span>
        </button>
        <button type="button" class="sub-cell metric-action" onclick="togglePrecision()" title="${escapeHtml(t.outTip)}">
          <span class="sub-label"><span class="swatch" style="background:var(--c-ok);"></span>${escapeHtml(t.outTitle)}</span>
          <span id="liveOutputVal" class="sub-value token-val" data-compact="${escapeHtml(tokens.activeOutputFormatted)}" data-exact="${escapeHtml(tokens.activeOutputExact)}">${escapeHtml(tokens.activeOutputFormatted)}</span>
          <span class="sub-hint" id="liveOutSubHint">${escapeHtml(tokens.activeOutputExact)} Tokens</span>
        </button>
        <div class="sub-cell">
          <span class="sub-label"><span class="swatch" style="background:var(--c-claude);"></span>${escapeHtml(t.reqTitle)}</span>
          <span id="liveReqVal" class="sub-value">${tokens.activeRequests} ${escapeHtml(t.unitTimes)}</span>
          <span class="sub-hint">${escapeHtml(t.reqHint)}</span>
        </div>
      </div>
    </div>
  </section>

  <section aria-label="${escapeHtml(t.historyTitle)}">
    <div class="sec-bar">
      <div class="sec-heading">
        <h2 class="sec-title">${escapeHtml(t.historyTitle)}</h2>
        <span class="sec-meta" id="ledgerCountMeta">${escapeHtml(t.historyCount)}</span>
      </div>
    </div>

    <div class="ledger-panel">
      <div class="ledger-head">
        <span>${escapeHtml(t.colSession)}</span>
        <div class="ledger-cols">
          <span>${escapeHtml(t.colTurns)}</span>
          <span>${escapeHtml(t.colOut)}</span>
          <span>${escapeHtml(t.colTotal)}</span>
        </div>
      </div>
      <div class="ledger-body" id="sessionLedgerBody">
        ${realHistoryHtml || emptyLedgerHtml}
      </div>
    </div>
  </section>

  <footer class="footer">
    <span class="footer-left">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
      <span>${escapeHtml(t.footerSafe)}</span>
    </span>
    <span id="liveSyncFooter" class="footer-sync">${escapeHtml(t.footerSync)}: ${escapeHtml(data.lastSyncTime)}</span>
  </footer>
</main>
</div>

<script>
const vscode = acquireVsCodeApi();
const isZh = "${isZh}" === "true";
const CIRC = ${RING_CIRCUMFERENCE};
let isExact = false;
let lastLedgerSig = '';
try {
  isExact = localStorage.getItem('ag_cockpit_exact_mode') === 'true';
} catch (_) { /* Explicit safe fallback: non-blocking */ }

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function updatePrecisionView() {
  document.querySelectorAll('.token-val').forEach(el => {
    const compact = el.getAttribute('data-compact');
    const exact = el.getAttribute('data-exact');
    el.innerText = isExact ? exact : compact;
  });
  const btn = document.getElementById('precText');
  if (btn) {
    btn.innerText = isExact ? (isZh ? '简写' : 'Compact') : (isZh ? '全精度' : 'Exact');
  }
}

function togglePrecision() {
  isExact = !isExact;
  try { localStorage.setItem('ag_cockpit_exact_mode', isExact); } catch (_) { /* Explicit safe fallback: non-blocking */ }
  updatePrecisionView();
}

updatePrecisionView();

function refresh() {
  const icon = document.getElementById('refreshSvg');
  if (icon) {
    icon.classList.remove('is-spinning');
    void icon.offsetWidth;
    icon.classList.add('is-spinning');
  }
  vscode.postMessage({ command: 'refresh' });
}
function openSettings()          { vscode.postMessage({ command: 'openSettings' }); }
function toggleLang()            { vscode.postMessage({ command: 'toggleLang' }); }
function openOfficialModelsDoc() { vscode.postMessage({ command: 'openOfficialModelsDoc' }); }

function computeOffset(pct) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  return (CIRC * (1 - clamped / 100)).toFixed(2);
}

window.addEventListener('message', event => {
  const msg = event.data;
  if (!msg || msg.type !== 'telemetryLiveSync') return;
  const tok = msg.tokens;
  const spd = msg.speed;
  const qta = msg.quota;

  const setTok = (id, compact, exact) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.setAttribute('data-compact', compact);
    el.setAttribute('data-exact', exact);
    el.innerText = isExact ? exact : compact;
    el.title = exact + ' Tokens';
  };

  if (tok) {
    setTok('liveActiveTotal', tok.activeTotalFormatted, tok.activeTotalExact);
    setTok('liveGlobalTotal', tok.globalTotalFormatted, tok.globalTotalExact);
    setTok('liveInputVal', tok.activeInputFormatted, tok.activeInputExact);
    setTok('liveCacheVal', tok.activeCachedFormatted, tok.activeCachedExact);
    setTok('liveOutputVal', tok.activeOutputFormatted, tok.activeOutputExact);

    const inSubHint = document.getElementById('liveInSubHint');
    if (inSubHint && tok.activeInputExact) inSubHint.innerText = tok.activeInputExact;

    const outSubHint = document.getElementById('liveOutSubHint');
    if (outSubHint && tok.activeOutputExact) outSubHint.innerText = tok.activeOutputExact + ' Tokens';

    const reqEl = document.getElementById('liveReqVal');
    if (reqEl) reqEl.innerText = tok.activeRequests + ' ' + (isZh ? '轮' : 'turns');

    const pillEl = document.getElementById('activeSessionPill');
    if (pillEl && tok.activeConvShort) {
      pillEl.innerText = tok.activeConvShort;
      pillEl.title = tok.activeConvId || '';
    }

    const globSub = document.getElementById('liveGlobalSub');
    if (globSub) globSub.innerText = isZh ? ('共 ' + tok.globalConvsCount + ' 个本地会话') : ('Across ' + tok.globalConvsCount + ' sessions');

    const countMeta = document.getElementById('ledgerCountMeta');
    if (countMeta) countMeta.innerText = isZh ? (tok.globalConvsCount + ' 个会话 · 物理隔离') : (tok.globalConvsCount + ' sessions · Isolated');

    // In-place session ledger update ONLY when data actually changed (preserves scroll position!)
    if (Array.isArray(tok.conversationsList)) {
      const ledgerSig = tok.conversationsList.map(r => r.cid + ':' + r.isActive + ':' + r.msgs + ':' + r.totalNum).join('|');
      if (ledgerSig !== lastLedgerSig) {
        lastLedgerSig = ledgerSig;
        const bodyEl = document.getElementById('sessionLedgerBody');
        if (bodyEl) {
          const colT = isZh ? '轮次' : 'Turns';
          const colO = isZh ? '输出' : 'Output';
          const colTot = isZh ? '总计' : 'Total';
          const rowsHtml = tok.conversationsList.map(r => {
            const dotCls = r.isActive ? 'row-dot is-active' : 'row-dot';
            const tag = r.isActive ? ('<span class="row-tag">' + (isZh ? '当前' : 'Active') + '</span>') : '';
            const outShow = isExact ? r.outExact : r.outFormatted;
            const totShow = isExact ? r.totalExact : r.totalFormatted;
            return '<div class="ledger-row' + (r.isActive ? ' is-current' : '') + '">'
              + '<div class="ledger-id"><span class="' + dotCls + '"></span><span class="mono-id" title="' + esc(r.cid) + '">' + esc(r.cidShort) + '</span>' + tag + '<span class="ledger-time">' + esc(r.timeStr) + '</span></div>'
              + '<div class="ledger-nums"><span class="num-col num-turns" data-label="' + colT + '">' + r.msgs + '</span>'
              + '<span class="num-col num-out token-val" data-label="' + colO + '" data-compact="' + esc(r.outFormatted) + '" data-exact="' + esc(r.outExact) + '">' + esc(outShow) + '</span>'
              + '<span class="num-col num-tot token-val" data-label="' + colTot + '" data-compact="' + esc(r.totalFormatted) + '" data-exact="' + esc(r.totalExact) + '">' + esc(totShow) + '</span></div></div>';
          }).join('');
          bodyEl.innerHTML = rowsHtml || ('<div class="ledger-empty">' + (isZh ? '暂未检测到本地会话记录' : 'No local sessions detected yet') + '</div>');
        }
      }
    }
  }

  if (spd) {
    const isStreaming = Boolean(spd.isStreaming);
    const spdValEl = document.getElementById('heroSpeedVal');
    const spdBadgeEl = document.getElementById('heroSpeedBadge');
    const spdBadgeTxt = document.getElementById('heroSpeedBadgeTxt');
    const spdSubEl = document.getElementById('heroSpeedSub');
    if (spdValEl) {
      spdValEl.innerHTML = (isStreaming ? spd.currentTps : '0') + ' <span class="metric-unit">t/s</span>';
      spdValEl.style.color = isStreaming ? 'var(--c-gemini)' : 'var(--ink-primary)';
    }
    if (spdBadgeEl) {
      spdBadgeEl.className = isStreaming ? 'speed-badge is-streaming' : 'speed-badge';
    }
    if (spdBadgeTxt) {
      spdBadgeTxt.innerText = isStreaming ? (isZh ? '生成中' : 'Streaming') : (isZh ? '待机' : 'Idle');
    }
    if (spdSubEl) {
      spdSubEl.innerText = (isZh ? '峰值 ' : 'Peak ') + spd.peakTps + ' t/s · ' + (isZh ? '延迟 ' : '') + spd.latencyMs + (isZh ? 'ms' : 'ms IPC');
    }
  }

  if (qta && qta.gemini && qta.claude) {
    const liveBadge = document.getElementById('liveBadge');
    if (liveBadge) {
      liveBadge.innerHTML = '<span class="live-dot"></span>' + (qta.isLive ? (isZh ? '实时同频' : 'Live Sync') : (isZh ? '同步中' : 'Syncing'));
    }

    const warnThr = ${warnPct};
    const critThr = ${critPct};
    const pickStroke = (pct, brand) => pct < critThr ? 'var(--c-crit)' : (pct < warnThr ? 'var(--c-warn)' : brand);
    const pickTone = (pct) => {
      if (pct < critThr) return { tone: 'crit', label: isZh ? '偏低' : 'Low' };
      if (pct < warnThr) return { tone: 'warn', label: isZh ? '注意' : 'Watch' };
      return { tone: 'ok', label: isZh ? '充裕' : 'Optimal' };
    };
    const syncPool = (prefix, pool, models, maxShow, brandVar) => {
      const wPct = pool.weeklyPercent !== null ? pool.weeklyPercent : 0;
      const fPct = pool.fiveHourPercent !== null ? pool.fiveHourPercent : 0;
      const st = pickTone(Math.min(wPct, fPct));

      const pill = document.getElementById(prefix + 'StatusPill');
      if (pill) {
        pill.className = 'status-pill tone-' + st.tone;
        pill.innerHTML = '<span class="status-dot"></span>' + st.label;
      }

      const wCol = pickStroke(wPct, brandVar);
      const fCol = pickStroke(fPct, brandVar);

      const wVal = document.getElementById(prefix + 'WeekVal');
      const wBar = document.getElementById(prefix + 'WeekBar');
      const wRing = document.getElementById(prefix + 'WeekRing');
      const fVal = document.getElementById(prefix + '5hVal');
      const fBar = document.getElementById(prefix + '5hBar');
      const fRing = document.getElementById(prefix + '5hRing');
      const wRst = document.getElementById(prefix + 'WeekReset');
      const fRst = document.getElementById(prefix + '5hReset');

      if (wVal) wVal.innerText = pool.weeklyPercent !== null ? pool.weeklyPercent + '%' : '--';
      if (wBar) { wBar.style.width = wPct + '%'; wBar.style.background = wCol; }
      if (wRing) { wRing.setAttribute('stroke', wCol); wRing.setAttribute('stroke-dashoffset', computeOffset(wPct)); }
      if (fVal) fVal.innerText = pool.fiveHourPercent !== null ? pool.fiveHourPercent + '%' : '--';
      if (fBar) { fBar.style.width = fPct + '%'; fBar.style.background = fCol; }
      if (fRing) { fRing.setAttribute('stroke', fCol); fRing.setAttribute('stroke-dashoffset', computeOffset(fPct)); }
      if (wRst) wRst.innerText = isZh ? pool.weeklyResetTimeZh : pool.weeklyResetTimeEn;
      if (fRst) {
        fRst.innerText = isZh ? pool.fiveHourResetTimeZh : pool.fiveHourResetTimeEn;
        fRst.className = fPct >= 100 ? 'window-reset is-full' : 'window-reset';
      }

      const subEl = document.getElementById(prefix === 'g' ? 'geminiModelsSub' : 'claudeModelsSub');
      if (subEl && Array.isArray(models) && models.length > 0) {
        subEl.title = models.join(' · ');
        subEl.innerHTML = models.slice(0, maxShow).map(m => '<span class="model-chip">' + esc(m) + '</span>').join('');
      }
    };

    syncPool('g', qta.gemini, qta.geminiModels, 5, 'var(--c-gemini)');
    syncPool('c', qta.claude, qta.claudeModels, 3, 'var(--c-claude)');

    const syncFooter = document.getElementById('liveSyncFooter');
    if (syncFooter) {
      syncFooter.innerText = (isZh ? '最后同步: ' : 'Last sync: ') + (qta.lastSyncTime || '--:--:--');
    }
  }
});
</script>
</body>
</html>`;
}

module.exports = {
    showDashboard,
    updateDashboardIfOpen,
    showQuickOverview,
    renderDashboardHtml
};
