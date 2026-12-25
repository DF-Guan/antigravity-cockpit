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
            if (onCommand && msg && msg.command) onCommand(msg.command, msg.text);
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
    const g5 = g.fiveHourDisabled ? (isZh ? '锁定' : 'Locked') : (g.fiveHourPercent !== null ? `${g.fiveHourPercent}%` : '--%');
    const cW = c.weeklyPercent !== null ? `${c.weeklyPercent}%` : '--%';
    const c5 = c.fiveHourDisabled ? (isZh ? '锁定' : 'Locked') : (c.fiveHourPercent !== null ? `${c.fiveHourPercent}%` : '--%');
    const gModelsStr = (liveQuotaState.geminiModels && liveQuotaState.geminiModels.length > 0)
        ? liveQuotaState.geminiModels.slice(0, 5).join(' · ')
        : 'Gemini Neon · Gemini Carbon · Gemini Helium · Gemini Hydrogen · Orchestrator';
    const cModelsStr = (liveQuotaState.claudeModels && liveQuotaState.claudeModels.length > 0)
        ? liveQuotaState.claudeModels.slice(0, 3).join(' · ')
        : 'Claude Opus 5.5 (Thinking) · Claude Sonnet 5.5 (Thinking)';

    const wsTag = tokenAnalyticsState.activeWorkspace ? `${tokenAnalyticsState.activeWorkspace} · ` : '';

    const items = isZh ? [
        { label: `$(gemini-icon) Google Gemini: ${gW} (5h ${g5})`, description: `7天 ${g.weeklyResetTimeZh} | 5h ${g.fiveHourResetTimeZh}`, detail: gModelsStr },
        { label: `$(claude-icon) Anthropic Claude: ${cW} (5h ${c5})`, description: `7天 ${c.weeklyResetTimeZh} | 5h ${c.fiveHourResetTimeZh}`, detail: cModelsStr },
        { label: `$(zap) 实时流速: ${liveSpeedState.isStreaming ? liveSpeedState.currentTps + ' t/s (生成中)' : '0 t/s (待机)'} | 峰值 ${liveSpeedState.peakTps} t/s`, description: `延迟 ${liveSpeedState.latencyMs}ms | ${liveSpeedState.lastMeasuredTime}`, detail: '物理字节增量微分测速' },
        { label: `$(database) 当前会话: ${tokenAnalyticsState.activeTotalFormatted} (${tokenAnalyticsState.activeTotalExact})`, description: `${wsTag}ID ${tokenAnalyticsState.activeConvShort} | 缓存 ${tokenAnalyticsState.activeCachedPercent} | 输出 ${tokenAnalyticsState.activeOutputFormatted}`, detail: '严格仅统计当前活跃会话' },
        { label: `$(archive) 全局累计: ${tokenAnalyticsState.globalTotalFormatted} (${tokenAnalyticsState.globalTotalExact})`, description: `共 ${tokenAnalyticsState.globalConvsCount} 个会话`, detail: '本机所有 Antigravity 历史会话物理总和' },
        { label: `$(sync) 立即强制刷新`, description: '实时同步官方配额池与模型清单' },
        { label: `$(dashboard) 打开可视化驾驶舱`, description: '查看精密配额仪表与物理会话账本' },
        { label: `$(book) 官方模型与订阅说明`, description: '打开 antigravity.google/docs/models' },
        { label: `$(globe) 切换为 English`, description: '当前: 中文' },
        { label: `$(settings-gear) 打开插件设置`, description: '自定义预警阈值与刷新频率' }
    ] : [
        { label: `$(gemini-icon) Google Gemini: ${gW} (5h ${g5})`, description: `7d ${g.weeklyResetTimeEn} | 5h ${g.fiveHourResetTimeEn}`, detail: gModelsStr },
        { label: `$(claude-icon) Anthropic Claude: ${cW} (5h ${c5})`, description: `7d ${c.weeklyResetTimeEn} | 5h ${c.fiveHourResetTimeEn}`, detail: cModelsStr },
        { label: `$(zap) Velocity: ${liveSpeedState.isStreaming ? liveSpeedState.currentTps + ' t/s (Streaming)' : '0 t/s (Idle)'} | Peak ${liveSpeedState.peakTps} t/s`, description: `IPC ${liveSpeedState.latencyMs}ms | ${liveSpeedState.lastMeasuredTime}`, detail: 'Physical byte differential velocity' },
        { label: `$(database) Active Session: ${tokenAnalyticsState.activeTotalFormatted} (${tokenAnalyticsState.activeTotalExact})`, description: `${wsTag}ID ${tokenAnalyticsState.activeConvShort} | ${tokenAnalyticsState.activeCachedPercent} hit | Out ${tokenAnalyticsState.activeOutputFormatted}`, detail: 'Strictly isolated to active conversation' },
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

function buildSparklinePoints(history, width = 76, height = 24) {
    const arr = Array.isArray(history) && history.length >= 2 ? history : new Array(20).fill(0);
    const maxVal = Math.max(60, ...arr);
    const stepX = width / (arr.length - 1);
    const pts = arr.map((v, idx) => {
        const x = (idx * stepX).toFixed(1);
        const y = (height - 2.5 - (Math.max(0, v) / maxVal) * (height - 5)).toFixed(1);
        return `${x},${y}`;
    });
    const line = pts.join(' ');
    const area = `0,${height} ${line} ${width},${height}`;
    return { line, area };
}

function computeTokenMixSegments(tokens) {
    const tot = Math.max(1, Number(tokens.activeTotalNum) || 0);
    const cached = Math.max(0, Number(tokens.activeCachedNum) || 0);
    const out = Math.max(0, Number(tokens.activeOutputNum) || 0);
    const fresh = Math.max(0, (Number(tokens.activeInputNum) || 0) - cached);

    if ((Number(tokens.activeTotalNum) || 0) <= 0) {
        return { cachePct: 0, freshPct: 0, outPct: 0 };
    }
    let outVis = out > 0 ? Math.max(2.2, (out / tot) * 100) : 0;
    let freshVis = fresh > 0 ? Math.max(3.0, (fresh / tot) * 100) : 0;
    let cacheVis = Math.max(0, 100 - outVis - freshVis);
    if (cached === 0) {
        cacheVis = 0;
        const rem = Math.max(1, fresh + out);
        freshVis = (fresh / rem) * 100;
        outVis = 100 - freshVis;
    }
    return {
        cachePct: Number(cacheVis.toFixed(1)),
        freshPct: Number(freshVis.toFixed(1)),
        outPct: Number(outVis.toFixed(1))
    };
}

function renderDashboardHtml(webview, data, speed, tokens, lang) {
    const isZh = lang === 'zh';
    const cfg = vscode.workspace.getConfiguration('agPrivateCockpit');
    const warnPct = cfg.get('warningThreshold', 50);
    const critPct = cfg.get('criticalThreshold', 20);

    const gW = data.gemini.weeklyPercent !== null ? data.gemini.weeklyPercent : 0;
    const g5 = data.gemini.fiveHourPercent !== null ? data.gemini.fiveHourPercent : 0;
    const g5Locked = Boolean(data.gemini.fiveHourDisabled);
    const gPace = typeof data.gemini.weeklyTimeRemPct === 'number' ? data.gemini.weeklyTimeRemPct : null;

    const cW = data.claude.weeklyPercent !== null ? data.claude.weeklyPercent : 0;
    const c5 = data.claude.fiveHourPercent !== null ? data.claude.fiveHourPercent : 0;
    const c5Locked = Boolean(data.claude.fiveHourDisabled);
    const cPace = typeof data.claude.weeklyTimeRemPct === 'number' ? data.claude.weeklyTimeRemPct : null;

    const gModelsList = (data.geminiModels && data.geminiModels.length > 0)
        ? data.geminiModels.slice(0, 5)
        : ['Gemini Neon', 'Gemini Carbon', 'Gemini Helium', 'Gemini Hydrogen', 'Orchestrator'];
    const cModelsList = (data.claudeModels && data.claudeModels.length > 0)
        ? data.claudeModels.slice(0, 3)
        : ['Claude Opus 5.5 (Thinking)', 'Claude Sonnet 5.5 (Thinking)'];

    const sourceBadge = data.dataSource === 'agy-cli'
        ? (isZh ? 'agy CLI 直连' : 'agy CLI')
        : (data.isLive ? (isZh ? '127.0.0.1 回环' : 'Loopback IPC') : (isZh ? '本地缓存' : 'Local Cache'));

    const formatWeekResetDisplay = (pool) => {
        const base = isZh ? pool.weeklyResetTimeZh : pool.weeklyResetTimeEn;
        return pool.weeklyResetClock ? `${base} · ${pool.weeklyResetClock}` : base;
    };
    const formatFiveResetDisplay = (pool) => {
        if (pool.fiveHourDisabled) return isZh ? '受周限额锁定' : 'Locked by weekly limit';
        const base = isZh ? pool.fiveHourResetTimeZh : pool.fiveHourResetTimeEn;
        return (pool.fiveHourPercent < 100 && pool.fiveHourResetClock) ? `${base} · ${pool.fiveHourResetClock}` : base;
    };

    const t = {
        title:          isZh ? 'Antigravity 配额驾驶舱' : 'Antigravity Quota Cockpit',
        liveTag:        data.isLive ? (isZh ? '实时同频' : 'Live Sync') : (isZh ? '同步中' : 'Syncing'),
        btnLang:        isZh ? 'EN' : '中文',
        btnSettings:    isZh ? '设置' : 'Settings',
        btnRefresh:     isZh ? '刷新' : 'Refresh',

        quotaSecTitle:  isZh ? '官方配额池' : 'Quota pools',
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
        statusZero:     isZh ? '已耗尽' : 'Exhausted',
        pausedLbl:      isZh ? '暂停' : 'Paused',
        paceTip:        isZh ? '竖线代表 7 天周期剩余时间比例；色条超过竖线代表额度余量领先于时间进度' : 'Tick mark indicates remaining % of the 7-day window; bar ahead of tick means surplus pace',
        weekLabel:      isZh ? '7 天周额度' : 'Weekly limit',
        fiveLabel:      isZh ? '5 小时冲刺' : '5h limit',
        resetTimeG:     formatWeekResetDisplay(data.gemini),
        resetTimeC:     formatWeekResetDisplay(data.claude),
        fiveResetG:     formatFiveResetDisplay(data.gemini),
        fiveResetC:     formatFiveResetDisplay(data.claude),

        tokenTitle:     isZh ? '会话物理遥测' : 'Session telemetry',
        tokenMeta:      tokens.isExactSqlite ? (isZh ? 'SQLite 精确账本' : 'SQLite exact audit') : (isZh ? '物理字节审计' : 'Physical byte audit'),
        activePillLbl:  isZh ? '活跃会话' : 'Active',
        ctxLabel:       isZh ? '上下文' : 'Context',
        copyTip:        isZh ? '点击复制完整会话 UUID' : 'Click to copy full session UUID',
        copiedLbl:      isZh ? '已复制' : 'Copied',
        btnPrecExact:   isZh ? '切换全精度整数与简写格式' : 'Toggle compact and exact token precision',
        precExactLbl:   isZh ? '全精度' : 'Exact',

        heroTotLbl:     isZh ? '当前会话总吞吐' : 'Active session',
        heroTotSub:     isZh ? '输入 + 输出累计' : 'Cumulative input & output',
        heroTotTip:     isZh ? `严格仅统计当前活跃会话 (${tokens.activeConvId}) 的全部物理吞吐。` : `Strictly isolated to the active session (${tokens.activeConvId}).`,

        heroSpdLbl:     isZh ? '实时生成流速' : 'Generation speed',
        heroSpdSub:     isZh ? `峰值 ${speed.peakTps} t/s · 延迟 ${speed.latencyMs}ms` : `Peak ${speed.peakTps} t/s · ${speed.latencyMs}ms IPC`,
        idleText:       isZh ? '待机' : 'Idle',
        streamText:     isZh ? '生成中' : 'Streaming',

        heroGlobLbl:    isZh ? '本机全局累计' : 'Machine total',
        heroGlobSub:    isZh ? `共 ${tokens.globalConvsCount} 个本地会话` : `Across ${tokens.globalConvsCount} sessions`,
        heroGlobTip:    isZh ? '本机磁盘上所有 Antigravity 历史会话的物理 Token 总和。' : 'Cumulative total across all local Antigravity sessions.',

        mixCacheLbl:    isZh ? '前缀缓存命中' : 'Prefix cache',
        mixFreshLbl:    isZh ? '新增上下文输入' : 'Fresh input',
        mixOutLbl:      isZh ? '思考与输出' : 'Reasoning & output',

        inTitle:        isZh ? '输入 Token' : 'Input',
        inSubHint:      tokens.isExactSqlite && tokens.activeFreshNum > 0
            ? (isZh ? `新增输入 ${tokens.activeFreshFormatted}` : `${tokens.activeFreshFormatted} fresh uncached`)
            : tokens.activeInputExact,
        inTip:          isZh ? `当前会话上下文与历史消息（含 ${tokens.activeCachedPercent} 前缀缓存）。` : `Context tokens for active session (${tokens.activeCachedPercent} prefix cache).`,
        cacheTitle:     isZh ? '前缀缓存' : 'Prefix cache',
        cacheHint:      isZh ? `命中率 ${tokens.activeCachedPercent}` : `${tokens.activeCachedPercent} hit`,
        cacheTip:       isZh ? '底层 KV-Cache 直接命中的上下文部分。' : 'Portion served directly from KV prefix cache.',
        outTitle:       isZh ? '输出 Token' : 'Output',
        outSubHint:     tokens.activeThoughtNum > 0
            ? (isZh ? `含思考 ${tokens.activeThoughtFormatted}` : `incl. ${tokens.activeThoughtFormatted} thinking`)
            : `${tokens.activeOutputExact} Tokens`,
        outTip:         isZh ? '当前会话生成的思考链、代码与执行产物。' : 'Generated reasoning traces, code, and artifacts.',
        reqTitle:       isZh ? '交互轮次' : 'Turns',
        reqHint:        tokens.activeModelSteps > tokens.activeRequests
            ? (isZh ? `${tokens.activeModelSteps} 次模型调用` : `${tokens.activeModelSteps} model calls`)
            : (isZh ? '提问与工具调度' : 'Prompts & steps'),
        unitTimes:      isZh ? '轮' : 'turns',

        historyTitle:   isZh ? '本机会话账本' : 'Session ledger',
        historyCount:   isZh ? `${tokens.globalConvsCount} 个会话 · 物理隔离` : `${tokens.globalConvsCount} sessions · Isolated`,
        filterPh:       isZh ? '筛选项目或会话 ID...' : 'Filter workspace or ID...',
        colSession:     isZh ? '会话 / 工作区' : 'Session & workspace',
        colTurns:       isZh ? '轮次' : 'Turns',
        colOut:         isZh ? '输出' : 'Output',
        colTotal:       isZh ? '总吞吐' : 'Total',

        footerSafe:     isZh ? '100% 纯本地离线运行 · 零外部遥测' : '100% Local & Offline · Zero Telemetry',
        footerSync:     isZh ? '最后同步' : 'Last sync'
    };

    function poolStatusMeta(wPct, fPct, fLocked) {
        if (wPct <= 0 || (!fLocked && fPct <= 0)) return { label: t.statusZero, tone: 'zero' };
        const eff = fLocked ? wPct : Math.min(wPct, fPct);
        if (eff < critPct) return { label: t.statusCrit, tone: 'crit' };
        if (eff < warnPct) return { label: t.statusWarn, tone: 'warn' };
        return { label: t.statusOk, tone: 'ok' };
    }

    function toneForPct(pct, brandTone) {
        if (pct < critPct) return 'var(--c-crit)';
        if (pct < warnPct) return 'var(--c-warn)';
        return brandTone;
    }

    const gStat = poolStatusMeta(gW, g5, g5Locked);
    const cStat = poolStatusMeta(cW, c5, c5Locked);

    const gWColor = toneForPct(gW, 'var(--c-gemini)');
    const g5Color = g5Locked ? 'transparent' : toneForPct(g5, 'var(--c-gemini)');
    const cWColor = toneForPct(cW, 'var(--c-claude)');
    const c5Color = c5Locked ? 'transparent' : toneForPct(c5, 'var(--c-claude)');

    const gChipsHtml = gModelsList.map(m => `<span class="model-chip">${escapeHtml(m)}</span>`).join('');
    const cChipsHtml = cModelsList.map(m => `<span class="model-chip">${escapeHtml(m)}</span>`).join('');

    const spark = buildSparklinePoints(speed.history, 76, 24);
    const mix = computeTokenMixSegments(tokens);

    const realHistoryHtml = (tokens.conversationsList || []).map(r => {
        const dotClass = r.isActive ? 'row-dot is-active' : 'row-dot';
        const activeTag = r.isActive ? `<span class="row-tag">${isZh ? '当前' : 'Active'}</span>` : '';
        const wsBadge = r.workspace ? `<span class="row-ws" title="${escapeHtml(r.workspace)}">${escapeHtml(r.workspace)}</span>` : '';
        const share = Math.max(3, Math.min(100, Number(r.sharePct) || 4));
        const searchKey = `${r.cid} ${r.workspace || ''}`.toLowerCase();
        return `<div class="ledger-row${r.isActive ? ' is-current' : ''}" data-search="${escapeHtml(searchKey)}">
          <div class="ledger-id">
            <span class="${dotClass}"></span>
            <button type="button" class="mono-copy-btn" onclick="copyCid('${escapeHtml(r.cid)}', this)" title="${escapeHtml(t.copyTip)} (${escapeHtml(r.cid)})">
              <span class="mono-id">${escapeHtml(r.cidShort)}</span>
              <svg class="copy-ico" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            </button>
            ${activeTag}
            ${wsBadge}
            <span class="ledger-time">${escapeHtml(r.timeStr)}</span>
          </div>
          <div class="ledger-nums">
            <span class="num-col num-turns" data-label="${escapeHtml(t.colTurns)}">${r.msgs}</span>
            <span class="num-col num-out token-val" data-label="${escapeHtml(t.colOut)}" data-compact="${escapeHtml(r.outFormatted)}" data-exact="${escapeHtml(r.outExact)}">${escapeHtml(r.outFormatted)}</span>
            <span class="num-col num-tot-wrap" data-label="${escapeHtml(t.colTotal)}">
              <span class="num-tot token-val" data-compact="${escapeHtml(r.totalFormatted)}" data-exact="${escapeHtml(r.totalExact)}">${escapeHtml(r.totalFormatted)}</span>
              <span class="row-vol-track" aria-hidden="true"><span class="row-vol-fill" style="width:${share}%;"></span></span>
            </span>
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
  /* Named Concentric Border-Radius System (5px / 8px / 12px / pill) */
  --r-xs: 5px;
  --r-sm: 8px;
  --r-md: 12px;
  --r-pill: 999px;

  /* Obsidian Tactile Dark Surface Hierarchy */
  --bg-canvas: var(--vscode-editor-background, #121211);
  --bg-surface: rgba(255, 255, 255, 0.033);
  --bg-surface-alt: rgba(255, 255, 255, 0.018);
  --bg-elevated: rgba(255, 255, 255, 0.052);
  --bg-hover: rgba(255, 255, 255, 0.058);
  --bg-chip: rgba(255, 255, 255, 0.054);
  --border-subtle: rgba(255, 255, 255, 0.078);
  --border-strong: rgba(255, 255, 255, 0.155);
  --shadow-card: inset 0 1px 0 rgba(255, 255, 255, 0.055), 0 8px 22px rgba(0, 0, 0, 0.20);

  --ink-primary: var(--vscode-editor-foreground, #EFECE6);
  --ink-secondary: #B8B2A7;
  --ink-muted: var(--vscode-descriptionForeground, #878178);

  --c-gemini: #60A5FA;
  --c-gemini-soft: #93C5FD;
  --c-gemini-well: rgba(96, 165, 250, 0.125);
  --c-cache-seg: rgba(148, 163, 184, 0.52);
  --c-claude: #E07A57;
  --c-claude-well: rgba(224, 122, 87, 0.13);
  --c-ok: #4ADE80;
  --c-ok-bg: rgba(74, 222, 128, 0.12);
  --c-warn: #FBBF24;
  --c-warn-bg: rgba(251, 191, 36, 0.135);
  --c-crit: #F87171;
  --c-crit-bg: rgba(248, 113, 113, 0.14);
  --c-zero-border: rgba(248, 113, 113, 0.34);
  --track-bg: rgba(255, 255, 255, 0.085);
  --track-locked: repeating-linear-gradient(-45deg, rgba(255,255,255,0.05), rgba(255,255,255,0.05) 4px, rgba(255,255,255,0.11) 4px, rgba(255,255,255,0.11) 8px);
  --ring-track: rgba(255, 255, 255, 0.13);
  --pace-tick: rgba(255, 255, 255, 0.62);
}

body.vscode-light, body.vscode-high-contrast-light {
  --bg-canvas: var(--vscode-editor-background, #F3F1EA);
  --bg-surface: #FFFFFF;
  --bg-surface-alt: rgba(28, 25, 23, 0.025);
  --bg-elevated: #FAF9F5;
  --bg-hover: rgba(28, 25, 23, 0.048);
  --bg-chip: rgba(28, 25, 23, 0.052);
  --border-subtle: rgba(28, 25, 23, 0.095);
  --border-strong: rgba(28, 25, 23, 0.18);
  --shadow-card: 0 1px 3px rgba(28, 25, 23, 0.10), 0 6px 18px rgba(28, 25, 23, 0.042);

  --ink-primary: #1C1917;
  --ink-secondary: #524D47;
  --ink-muted: #767069;

  --c-gemini: #2563EB;
  --c-gemini-soft: #3B82F6;
  --c-gemini-well: rgba(37, 99, 235, 0.09);
  --c-cache-seg: rgba(100, 116, 139, 0.42);
  --c-claude: #C25532;
  --c-claude-well: rgba(194, 85, 50, 0.095);
  --c-ok: #15803D;
  --c-ok-bg: rgba(21, 128, 61, 0.095);
  --c-warn: #B45309;
  --c-warn-bg: rgba(180, 83, 9, 0.105);
  --c-crit: #DC2626;
  --c-crit-bg: rgba(220, 38, 38, 0.105);
  --c-zero-border: rgba(220, 38, 38, 0.30);
  --track-bg: rgba(28, 25, 23, 0.088);
  --track-locked: repeating-linear-gradient(-45deg, rgba(28,25,23,0.045), rgba(28,25,23,0.045) 4px, rgba(28,25,23,0.105) 4px, rgba(28,25,23,0.105) 8px);
  --ring-track: rgba(28, 25, 23, 0.13);
  --pace-tick: rgba(28, 25, 23, 0.55);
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
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif;
  font-size: 13px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

body {
  padding: 20px 18px 26px;
  overflow-x: hidden;
}

.cockpit-shell {
  width: 100%;
  max-width: 840px;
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

@keyframes enterSection {
  from { opacity: 0; transform: translateY(6px); }
  to   { opacity: 1; transform: translateY(0); }
}

.enter-s1 { animation: enterSection 220ms cubic-bezier(0.16, 1, 0.3, 1) both; }
.enter-s2 { animation: enterSection 240ms cubic-bezier(0.16, 1, 0.3, 1) 45ms both; }
.enter-s3 { animation: enterSection 260ms cubic-bezier(0.16, 1, 0.3, 1) 90ms both; }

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
  width: 30px;
  height: 30px;
  border-radius: var(--r-sm);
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
  font-size: 15.5px;
  font-weight: 600;
  letter-spacing: -0.016em;
  color: var(--ink-primary);
  white-space: nowrap;
  text-wrap: balance;
}

.live-indicator {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 500;
  color: var(--c-ok);
  background: var(--c-ok-bg);
  padding: 2px 8.5px;
  border-radius: var(--r-pill);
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
  50% { opacity: 0.38; transform: scale(0.82); }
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
  height: 30px;
  padding: 0 10.5px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
  color: var(--ink-secondary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  touch-action: manipulation;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 120ms cubic-bezier(0.16, 1, 0.3, 1);
}

@media (hover: hover) {
  .tool-btn:hover {
    background: var(--bg-hover);
    border-color: var(--border-strong);
    color: var(--ink-primary);
  }
  .doc-link:hover {
    color: var(--ink-primary);
    background: var(--bg-hover);
  }
  .metric-action:hover {
    background: var(--bg-hover);
  }
  .ledger-row:hover {
    background: var(--bg-hover);
  }
  .mono-copy-btn:hover {
    color: var(--c-gemini);
    background: var(--bg-chip);
  }
}

.tool-btn:active,
.mono-copy-btn:active {
  transform: scale(0.96);
}

.tool-btn:focus-visible,
.doc-link:focus-visible,
.metric-action:focus-visible,
.mono-copy-btn:focus-visible,
.ledger-filter:focus-visible {
  outline: 2px solid var(--c-gemini);
  outline-offset: 2px;
}

.refresh-svg {
  transition: transform 420ms cubic-bezier(0.16, 1, 0.3, 1);
}

.refresh-svg.is-spinning {
  transform: rotate(360deg);
}

/* Section Headers (Sentence case, crisp hierarchy) */
.sec-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
  flex-wrap: wrap;
}

.sec-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}

.sec-title {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.008em;
  color: var(--ink-primary);
}

.sec-meta {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.prov-pill {
  font-family: "SF Mono", "Cascadia Code", Consolas, monospace;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ink-secondary);
  background: var(--bg-chip);
  border: 1px solid var(--border-subtle);
  padding: 1.5px 7px;
  border-radius: var(--r-pill);
  white-space: nowrap;
}

/* Primary Quota Grid */
.quota-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.quota-card {
  position: relative;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--r-md);
  box-shadow: var(--shadow-card);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  overflow: hidden;
}

.quota-card::before {
  content: "";
  position: absolute;
  top: 0; left: 0; right: 0;
  height: 2px;
  opacity: 0.72;
}

.quota-card.card-gemini::before {
  background: linear-gradient(90deg, var(--c-gemini), transparent 82%);
}

.quota-card.card-claude::before {
  background: linear-gradient(90deg, var(--c-claude), transparent 82%);
}

.quota-card.is-exhausted {
  border-color: var(--c-zero-border);
}

.quota-card.is-exhausted::before {
  background: linear-gradient(90deg, var(--c-crit), transparent 88%);
  opacity: 0.9;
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
  width: 31px;
  height: 31px;
  border-radius: var(--r-sm);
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
  border-radius: var(--r-xs);
  padding: 1px 4px;
  transition: color 140ms ease, background-color 140ms ease;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8.5px;
  border-radius: var(--r-pill);
  white-space: nowrap;
  flex-shrink: 0;
}

.status-pill.tone-ok   { color: var(--c-ok);   background: var(--c-ok-bg); }
.status-pill.tone-warn { color: var(--c-warn); background: var(--c-warn-bg); }
.status-pill.tone-crit { color: var(--c-crit); background: var(--c-crit-bg); }
.status-pill.tone-zero { color: var(--c-crit); background: var(--c-crit-bg); box-shadow: inset 0 0 0 1px var(--c-zero-border); }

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
  margin-top: -3px;
}

.model-chip {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ink-secondary);
  background: var(--bg-chip);
  padding: 2px 7.5px;
  border-radius: var(--r-xs);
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

.window-item.is-locked {
  opacity: 0.76;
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

.window-reset.is-locked-txt {
  color: var(--ink-muted);
}

.window-gauge {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  flex-shrink: 0;
}

.window-pct {
  font-size: 16.5px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
  min-width: 44px;
  text-align: right;
}

.window-pct.is-zero {
  color: var(--c-crit);
}

.window-pct.is-paused {
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0;
  color: var(--ink-muted);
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

.ring-bg.is-dashed {
  stroke-dasharray: 2.4 2.4;
}

.ring-fg {
  fill: none;
  stroke-width: 2.5;
  stroke-linecap: round;
  transition: stroke-dashoffset 280ms cubic-bezier(0.16, 1, 0.3, 1), stroke 200ms ease;
}

.bar-track {
  position: relative;
  height: 4.5px;
  width: 100%;
  border-radius: var(--r-pill);
  background: var(--track-bg);
  overflow: visible;
}

.bar-track.is-locked-bar {
  background: var(--track-locked);
}

.bar-clip {
  position: absolute;
  inset: 0;
  border-radius: var(--r-pill);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: var(--r-pill);
  transition: width 280ms cubic-bezier(0.16, 1, 0.3, 1), background-color 200ms ease;
}

.pace-tick {
  position: absolute;
  top: -2.5px;
  bottom: -2.5px;
  width: 2px;
  border-radius: 1px;
  background: var(--pace-tick);
  transform: translateX(-1px);
  pointer-events: auto;
}

.quota-footnote {
  margin-top: 9px;
  padding: 0 2px;
  font-size: 11px;
  color: var(--ink-muted);
  line-height: 1.55;
  text-wrap: pretty;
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

@media (hover: hover) {
  .quota-footnote a:hover {
    color: var(--ink-primary);
    border-color: var(--ink-primary);
  }
}

/* Telemetry Panel */
.telemetry-panel {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--r-md);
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
  flex-wrap: wrap;
}

.ws-pill {
  font-size: 11px;
  font-weight: 600;
  color: var(--c-gemini);
  background: var(--c-gemini-well);
  padding: 1.5px 7.5px;
  border-radius: var(--r-xs);
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ctx-pill {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ink-muted);
  background: var(--bg-chip);
  padding: 1.5px 7px;
  border-radius: var(--r-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.mono-copy-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: transparent;
  border: 0;
  color: var(--ink-primary);
  padding: 1.5px 6px;
  border-radius: var(--r-xs);
  cursor: pointer;
  font-family: inherit;
  transition: color 130ms ease, background-color 130ms ease, transform 120ms ease;
}

.session-id-pill {
  background: var(--bg-chip);
}

.copy-ico {
  opacity: 0.55;
  flex-shrink: 0;
}

.mono-copy-btn.is-copied {
  color: var(--c-ok);
  background: var(--c-ok-bg);
}

.mono-copy-btn.is-copied .copy-ico {
  opacity: 1;
}

.telemetry-primary {
  display: grid;
  grid-template-columns: 1fr 1.18fr 1fr;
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
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.speed-left {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
  flex-wrap: wrap;
}

.metric-value {
  font-size: 22.5px;
  font-weight: 600;
  letter-spacing: -0.024em;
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

.spark-svg {
  width: 76px;
  height: 24px;
  flex-shrink: 0;
  overflow: visible;
}

.spark-area {
  fill: var(--c-gemini-well);
  opacity: 0.75;
}

.spark-line {
  fill: none;
  stroke: var(--c-gemini);
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.spark-svg.is-idle .spark-line {
  stroke: var(--border-strong);
  stroke-dasharray: 2 2;
}

.spark-svg.is-idle .spark-area {
  opacity: 0;
}

.speed-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  font-weight: 500;
  padding: 1.5px 7px;
  border-radius: var(--r-pill);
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

/* Proportional Token Composition Strip */
.mix-strip {
  padding: 9px 16px 10px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-surface-alt);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mix-bar {
  height: 5.5px;
  width: 100%;
  border-radius: var(--r-pill);
  background: var(--track-bg);
  display: flex;
  overflow: hidden;
  gap: 1.5px;
}

.mix-seg {
  height: 100%;
  transition: width 280ms cubic-bezier(0.16, 1, 0.3, 1);
}

.mix-seg.seg-cache { background: var(--c-cache-seg); }
.mix-seg.seg-fresh { background: var(--c-gemini); }
.mix-seg.seg-out   { background: var(--c-ok); }

.mix-legend {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 10.5px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.mix-items {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.mix-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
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
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.012em;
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
.ledger-filter-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.ledger-filter-ico {
  position: absolute;
  left: 8px;
  color: var(--ink-muted);
  pointer-events: none;
}

.ledger-filter {
  height: 26px;
  width: 176px;
  padding: 0 8px 0 25px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--ink-primary);
  font-family: inherit;
  font-size: 11.5px;
  transition: border-color 140ms ease, width 180ms ease;
}

.ledger-filter::placeholder {
  color: var(--ink-muted);
}

.ledger-panel {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--r-md);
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
  grid-template-columns: 54px 74px 86px;
  gap: 12px;
  text-align: right;
}

.ledger-body {
  max-height: 224px;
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

.ledger-row.is-hidden { display: none; }
.ledger-row:last-child { border-bottom: 0; }
.ledger-row.is-current { background: var(--bg-surface-alt); }

.ledger-id {
  display: flex;
  align-items: center;
  gap: 6px;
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
  white-space: nowrap;
}

.row-tag {
  font-size: 10px;
  font-weight: 600;
  color: var(--c-ok);
  background: var(--c-ok-bg);
  padding: 1px 6px;
  border-radius: var(--r-pill);
  white-space: nowrap;
  flex-shrink: 0;
}

.row-ws {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ink-secondary);
  background: var(--bg-chip);
  padding: 1px 6.5px;
  border-radius: var(--r-xs);
  max-width: 145px;
  overflow: hidden;
  text-overflow: ellipsis;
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
  grid-template-columns: 54px 74px 86px;
  gap: 12px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
  align-items: center;
}

.num-col { font-size: 12px; color: var(--ink-secondary); }

.num-tot-wrap {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2.5px;
}

.num-tot {
  font-weight: 600;
  color: var(--ink-primary);
  line-height: 1.2;
}

.row-vol-track {
  width: 64px;
  height: 2.5px;
  border-radius: var(--r-pill);
  background: var(--track-bg);
  overflow: hidden;
}

.row-vol-fill {
  display: block;
  height: 100%;
  border-radius: var(--r-pill);
  background: var(--c-gemini);
  opacity: 0.72;
}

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

/* Container-Query & Media-Query Multi-Viewport Adaptation (260px sidebar -> 900px+ wide tab) */
@container cockpit (max-width: 600px) {
  .quota-grid { grid-template-columns: 1fr; }
  .telemetry-primary { grid-template-columns: 1fr; }
  .metric-cell + .metric-cell { border-left: 0; border-top: 1px solid var(--border-subtle); }
  .telemetry-breakdown { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sub-cell:nth-child(odd) { border-left: 0; }
  .sub-cell:nth-child(n+3) { border-top: 1px solid var(--border-subtle); }
  .ledger-cols, .ledger-nums { grid-template-columns: 44px 62px 72px; gap: 6px; }
  .ledger-time { display: none; }
}

@container cockpit (max-width: 430px) {
  .topbar { flex-direction: column; align-items: stretch; gap: 10px; }
  .toolbar { justify-content: flex-end; }
  .quota-card { padding: 14px; }
  .metric-cell, .sub-cell, .mix-strip { padding-left: 13px; padding-right: 13px; }
  .telemetry-head, .ledger-head, .ledger-row { padding-left: 13px; padding-right: 13px; }
  .ledger-filter { width: 140px; }
  .row-ws { max-width: 96px; }
}

@container cockpit (max-width: 340px) {
  .btn-label { display: none; }
  .tool-btn { padding: 0 8px; }
  .spark-svg { display: none; }
  .telemetry-breakdown { grid-template-columns: 1fr; }
  .sub-cell + .sub-cell { border-left: 0; border-top: 1px solid var(--border-subtle); }
  .ledger-head { display: none; }
  .ledger-row { flex-direction: column; align-items: flex-start; gap: 5px; }
  .ledger-nums { width: 100%; grid-template-columns: repeat(3, 1fr); text-align: left; }
  .num-tot-wrap { align-items: flex-start; }
  .row-vol-track { display: none; }
  .num-col::before { content: attr(data-label) " "; font-size: 10px; color: var(--ink-muted); font-weight: 400; }
}

@media (max-width: 580px) {
  body { padding: 14px 12px 20px; }
}

@media (prefers-reduced-motion: reduce) {
  .enter-s1, .enter-s2, .enter-s3 { animation: none; }
  .live-dot, .speed-badge.is-streaming .speed-dot { animation: none; }
  .tool-btn, .bar-fill, .ring-fg, .mix-seg, .ledger-row, .metric-action, .refresh-svg, .mono-copy-btn { transition: none; }
}
</style>
</head>
<body>
<div class="cockpit-shell">
<main class="cockpit">
  <header class="topbar">
    <div class="brand-cluster">
      <span class="app-mark" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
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

  <section class="enter-s1" aria-label="${escapeHtml(t.quotaSecTitle)}">
    <div class="sec-bar">
      <div class="sec-heading">
        <h2 class="sec-title">${escapeHtml(t.quotaSecTitle)}</h2>
        <span class="sec-meta">${escapeHtml(t.quotaSecSub)}</span>
      </div>
      <span class="prov-pill" id="dataSourcePill">${escapeHtml(sourceBadge)}</span>
    </div>

    <div class="quota-grid">
      <article class="quota-card card-gemini${gStat.tone === 'zero' ? ' is-exhausted' : ''}" id="gQuotaCard">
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
                <span class="window-pct${gW <= 0 ? ' is-zero' : ''}" id="gWeekVal">${data.gemini.weeklyPercent !== null ? data.gemini.weeklyPercent + '%' : '--'}</span>
                <svg class="ring-svg" viewBox="0 0 24 24" aria-hidden="true">
                  <circle class="ring-bg" cx="12" cy="12" r="9.5"/>
                  <circle class="ring-fg" id="gWeekRing" cx="12" cy="12" r="9.5" stroke="${gWColor}" stroke-dasharray="${RING_CIRCUMFERENCE}" stroke-dashoffset="${ringOffset(gW)}"/>
                </svg>
              </div>
            </div>
            <div class="bar-track">
              <span class="bar-clip"><span class="bar-fill" id="gWeekBar" style="display:block;width:${gW}%;background:${gWColor};"></span></span>
              <span class="pace-tick" id="gPaceTick" title="${escapeHtml(t.paceTip)}" style="${gPace !== null && gPace > 1 && gPace < 99 ? `left:${gPace}%;` : 'display:none;'}"></span>
            </div>
          </div>

          <div class="window-item${g5Locked ? ' is-locked' : ''}" id="g5hItem">
            <div class="window-top">
              <div class="window-labels">
                <span class="window-name">${escapeHtml(t.fiveLabel)}</span>
                <span class="window-reset${!g5Locked && g5 >= 100 ? ' is-full' : (g5Locked ? ' is-locked-txt' : '')}" id="g5hReset">${escapeHtml(t.fiveResetG)}</span>
              </div>
              <div class="window-gauge">
                <span class="window-pct${g5Locked ? ' is-paused' : ''}" id="g5hVal">${g5Locked ? escapeHtml(t.pausedLbl) : (data.gemini.fiveHourPercent !== null ? data.gemini.fiveHourPercent + '%' : '--')}</span>
                <svg class="ring-svg" viewBox="0 0 24 24" aria-hidden="true">
                  <circle class="ring-bg${g5Locked ? ' is-dashed' : ''}" id="g5hRingBg" cx="12" cy="12" r="9.5"/>
                  <circle class="ring-fg" id="g5hRing" cx="12" cy="12" r="9.5" stroke="${g5Color}" stroke-dasharray="${RING_CIRCUMFERENCE}" stroke-dashoffset="${ringOffset(g5Locked ? 0 : g5)}"/>
                </svg>
              </div>
            </div>
            <div class="bar-track${g5Locked ? ' is-locked-bar' : ''}" id="g5hTrack">
              <span class="bar-clip"><span class="bar-fill" id="g5hBar" style="display:block;width:${g5Locked ? 0 : g5}%;background:${g5Color};"></span></span>
            </div>
          </div>
        </div>
      </article>

      <article class="quota-card card-claude${cStat.tone === 'zero' ? ' is-exhausted' : ''}" id="cQuotaCard">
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
                <span class="window-pct${cW <= 0 ? ' is-zero' : ''}" id="cWeekVal">${data.claude.weeklyPercent !== null ? data.claude.weeklyPercent + '%' : '--'}</span>
                <svg class="ring-svg" viewBox="0 0 24 24" aria-hidden="true">
                  <circle class="ring-bg" cx="12" cy="12" r="9.5"/>
                  <circle class="ring-fg" id="cWeekRing" cx="12" cy="12" r="9.5" stroke="${cWColor}" stroke-dasharray="${RING_CIRCUMFERENCE}" stroke-dashoffset="${ringOffset(cW)}"/>
                </svg>
              </div>
            </div>
            <div class="bar-track">
              <span class="bar-clip"><span class="bar-fill" id="cWeekBar" style="display:block;width:${cW}%;background:${cWColor};"></span></span>
              <span class="pace-tick" id="cPaceTick" title="${escapeHtml(t.paceTip)}" style="${cPace !== null && cPace > 1 && cPace < 99 ? `left:${cPace}%;` : 'display:none;'}"></span>
            </div>
          </div>

          <div class="window-item${c5Locked ? ' is-locked' : ''}" id="c5hItem">
            <div class="window-top">
              <div class="window-labels">
                <span class="window-name">${escapeHtml(t.fiveLabel)}</span>
                <span class="window-reset${!c5Locked && c5 >= 100 ? ' is-full' : (c5Locked ? ' is-locked-txt' : '')}" id="c5hReset">${escapeHtml(t.fiveResetC)}</span>
              </div>
              <div class="window-gauge">
                <span class="window-pct${c5Locked ? ' is-paused' : ''}" id="c5hVal">${c5Locked ? escapeHtml(t.pausedLbl) : (data.claude.fiveHourPercent !== null ? data.claude.fiveHourPercent + '%' : '--')}</span>
                <svg class="ring-svg" viewBox="0 0 24 24" aria-hidden="true">
                  <circle class="ring-bg${c5Locked ? ' is-dashed' : ''}" id="c5hRingBg" cx="12" cy="12" r="9.5"/>
                  <circle class="ring-fg" id="c5hRing" cx="12" cy="12" r="9.5" stroke="${c5Color}" stroke-dasharray="${RING_CIRCUMFERENCE}" stroke-dashoffset="${ringOffset(c5Locked ? 0 : c5)}"/>
                </svg>
              </div>
            </div>
            <div class="bar-track${c5Locked ? ' is-locked-bar' : ''}" id="c5hTrack">
              <span class="bar-clip"><span class="bar-fill" id="c5hBar" style="display:block;width:${c5Locked ? 0 : c5}%;background:${c5Color};"></span></span>
            </div>
          </div>
        </div>
      </article>
    </div>

    <p class="quota-footnote">
      <span>${escapeHtml(t.modelsNotice)}</span>
      <a href="https://antigravity.google/docs/models" target="_blank" onclick="openOfficialModelsDoc(); return false;"><span>${escapeHtml(t.modelsDocLink)}</span><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 17L17 7"/><path d="M7 7h10v10"/></svg></a>
    </p>
  </section>

  <section class="enter-s2" aria-label="${escapeHtml(t.tokenTitle)}">
    <div class="sec-bar">
      <div class="sec-heading">
        <h2 class="sec-title">${escapeHtml(t.tokenTitle)}</h2>
        <span class="sec-meta" id="tokenAuditMeta">${escapeHtml(t.tokenMeta)}</span>
      </div>
    </div>

    <div class="telemetry-panel">
      <div class="telemetry-head">
        <div class="session-tag">
          <span class="row-dot is-active"></span>
          <span>${escapeHtml(t.activePillLbl)}</span>
          <span class="ws-pill" id="activeWsPill" style="${tokens.activeWorkspace ? '' : 'display:none;'}">${escapeHtml(tokens.activeWorkspace)}</span>
          <button type="button" class="mono-copy-btn session-id-pill" id="activeSessionBtn" data-cid="${escapeHtml(tokens.activeConvId)}" onclick="copyCid(this.getAttribute('data-cid'), this)" title="${escapeHtml(t.copyTip)} (${escapeHtml(tokens.activeConvId)})">
            <span class="mono-id" id="activeSessionPill">${escapeHtml(tokens.activeConvShort)}</span>
            <svg class="copy-ico" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </button>
          <span class="ctx-pill" id="activeCtxPill" style="${tokens.activeContextNum > 0 ? '' : 'display:none;'}">${escapeHtml(t.ctxLabel)} ${escapeHtml(tokens.activeContextFormatted)}</span>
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
            <div class="speed-left">
              <span id="heroSpeedVal" class="metric-value" style="color:${speed.isStreaming ? 'var(--c-gemini)' : 'var(--ink-primary)'};">${speed.isStreaming ? speed.currentTps : 0} <span class="metric-unit">t/s</span></span>
              <span id="heroSpeedBadge" class="speed-badge${speed.isStreaming ? ' is-streaming' : ''}"><span class="speed-dot"></span><span id="heroSpeedBadgeTxt">${escapeHtml(speed.isStreaming ? t.streamText : t.idleText)}</span></span>
            </div>
            <svg id="speedSparkSvg" class="spark-svg${speed.isStreaming ? '' : ' is-idle'}" viewBox="0 0 76 24" aria-hidden="true">
              <polygon id="speedSparkArea" class="spark-area" points="${spark.area}"/>
              <polyline id="speedSparkLine" class="spark-line" points="${spark.line}"/>
            </svg>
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

      <div class="mix-strip" aria-hidden="true">
        <div class="mix-bar">
          <span class="mix-seg seg-cache" id="mixSegCache" style="width:${mix.cachePct}%;"></span>
          <span class="mix-seg seg-fresh" id="mixSegFresh" style="width:${mix.freshPct}%;"></span>
          <span class="mix-seg seg-out"   id="mixSegOut"   style="width:${mix.outPct}%;"></span>
        </div>
        <div class="mix-legend">
          <div class="mix-items">
            <span class="mix-item"><span class="swatch" style="background:var(--c-cache-seg);"></span>${escapeHtml(t.mixCacheLbl)}</span>
            <span class="mix-item"><span class="swatch" style="background:var(--c-gemini);"></span>${escapeHtml(t.mixFreshLbl)}</span>
            <span class="mix-item"><span class="swatch" style="background:var(--c-ok);"></span>${escapeHtml(t.mixOutLbl)}</span>
          </div>
          <span id="mixRatioLabel">${escapeHtml(tokens.activeCachedPercent)} KV-Cache</span>
        </div>
      </div>

      <div class="telemetry-breakdown">
        <button type="button" class="sub-cell metric-action" onclick="togglePrecision()" title="${escapeHtml(t.inTip)}">
          <span class="sub-label"><span class="swatch" style="background:var(--c-gemini);"></span>${escapeHtml(t.inTitle)}</span>
          <span id="liveInputVal" class="sub-value token-val" data-compact="${escapeHtml(tokens.activeInputFormatted)}" data-exact="${escapeHtml(tokens.activeInputExact)}">${escapeHtml(tokens.activeInputFormatted)}</span>
          <span class="sub-hint" id="liveInSubHint">${escapeHtml(t.inSubHint)}</span>
        </button>
        <button type="button" class="sub-cell metric-action" onclick="togglePrecision()" title="${escapeHtml(t.cacheTip)}">
          <span class="sub-label"><span class="swatch" style="background:var(--c-cache-seg);"></span>${escapeHtml(t.cacheTitle)}</span>
          <span id="liveCacheVal" class="sub-value token-val" data-compact="${escapeHtml(tokens.activeCachedFormatted)}" data-exact="${escapeHtml(tokens.activeCachedExact)}">${escapeHtml(tokens.activeCachedFormatted)}</span>
          <span class="sub-hint" id="liveCacheHint">${escapeHtml(t.cacheHint)}</span>
        </button>
        <button type="button" class="sub-cell metric-action" onclick="togglePrecision()" title="${escapeHtml(t.outTip)}">
          <span class="sub-label"><span class="swatch" style="background:var(--c-ok);"></span>${escapeHtml(t.outTitle)}</span>
          <span id="liveOutputVal" class="sub-value token-val" data-compact="${escapeHtml(tokens.activeOutputFormatted)}" data-exact="${escapeHtml(tokens.activeOutputExact)}">${escapeHtml(tokens.activeOutputFormatted)}</span>
          <span class="sub-hint" id="liveOutSubHint">${escapeHtml(t.outSubHint)}</span>
        </button>
        <div class="sub-cell">
          <span class="sub-label"><span class="swatch" style="background:var(--c-claude);"></span>${escapeHtml(t.reqTitle)}</span>
          <span id="liveReqVal" class="sub-value">${tokens.activeRequests} ${escapeHtml(t.unitTimes)}</span>
          <span class="sub-hint" id="liveReqHint">${escapeHtml(t.reqHint)}</span>
        </div>
      </div>
    </div>
  </section>

  <section class="enter-s3" aria-label="${escapeHtml(t.historyTitle)}">
    <div class="sec-bar">
      <div class="sec-heading">
        <h2 class="sec-title">${escapeHtml(t.historyTitle)}</h2>
        <span class="sec-meta" id="ledgerCountMeta">${escapeHtml(t.historyCount)}</span>
      </div>
      <div class="ledger-filter-wrap">
        <svg class="ledger-filter-ico" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="search" id="ledgerFilterInput" class="ledger-filter" placeholder="${escapeHtml(t.filterPh)}" oninput="applyLedgerFilter()" aria-label="${escapeHtml(t.filterPh)}"/>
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
const COPY_SVG = '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>';
const CHECK_SVG = '<polyline points="20 6 9 17 4 12"/>';
let isExact = false;
let lastLedgerSig = '';
try {
  isExact = localStorage.getItem('ag_cockpit_exact_mode') === 'true';
} catch (_) { /* Explicit safe fallback: non-blocking */ }

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function copyCid(cid, btnEl) {
  if (!cid) return;
  vscode.postMessage({ command: 'copyText', text: cid });
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(cid);
    }
  } catch (_) { /* Host clipboard handles fallback */ }
  if (btnEl) {
    btnEl.classList.add('is-copied');
    const ico = btnEl.querySelector('.copy-ico');
    const lbl = btnEl.querySelector('.mono-id');
    const origTxt = lbl ? (btnEl.getAttribute('data-orig') || lbl.innerText) : '';
    if (lbl && !btnEl.getAttribute('data-orig')) btnEl.setAttribute('data-orig', origTxt);
    if (ico) ico.innerHTML = CHECK_SVG;
    if (lbl) lbl.innerText = isZh ? '已复制' : 'Copied';
    clearTimeout(btnEl._copyTimer);
    btnEl._copyTimer = setTimeout(() => {
      btnEl.classList.remove('is-copied');
      if (ico) ico.innerHTML = COPY_SVG;
      if (lbl && btnEl.getAttribute('data-orig')) lbl.innerText = btnEl.getAttribute('data-orig');
    }, 1350);
  }
}

function applyLedgerFilter() {
  const inp = document.getElementById('ledgerFilterInput');
  const q = inp ? String(inp.value || '').trim().toLowerCase() : '';
  document.querySelectorAll('#sessionLedgerBody .ledger-row').forEach(row => {
    const key = String(row.getAttribute('data-search') || '');
    row.classList.toggle('is-hidden', Boolean(q && !key.includes(q)));
  });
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

function calcSparkPoints(history) {
  const W = 76, H = 24;
  const arr = Array.isArray(history) && history.length >= 2 ? history : new Array(20).fill(0);
  const maxVal = Math.max(60, ...arr);
  const stepX = W / (arr.length - 1);
  const pts = arr.map((v, i) => (i * stepX).toFixed(1) + ',' + (H - 2.5 - (Math.max(0, v) / maxVal) * (H - 5)).toFixed(1));
  const line = pts.join(' ');
  return { line, area: '0,' + H + ' ' + line + ' ' + W + ',' + H };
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

    const auditMeta = document.getElementById('tokenAuditMeta');
    if (auditMeta) auditMeta.innerText = tok.isExactSqlite ? (isZh ? 'SQLite 精确账本' : 'SQLite exact audit') : (isZh ? '物理字节审计' : 'Physical byte audit');

    const inSubHint = document.getElementById('liveInSubHint');
    if (inSubHint) {
      inSubHint.innerText = (tok.isExactSqlite && tok.activeFreshNum > 0)
        ? (isZh ? ('新增输入 ' + tok.activeFreshFormatted) : (tok.activeFreshFormatted + ' fresh uncached'))
        : tok.activeInputExact;
    }

    const cacheHint = document.getElementById('liveCacheHint');
    if (cacheHint && tok.activeCachedPercent) {
      cacheHint.innerText = isZh ? ('命中率 ' + tok.activeCachedPercent) : (tok.activeCachedPercent + ' hit');
    }

    const outSubHint = document.getElementById('liveOutSubHint');
    if (outSubHint) {
      outSubHint.innerText = tok.activeThoughtNum > 0
        ? (isZh ? ('含思考 ' + tok.activeThoughtFormatted) : ('incl. ' + tok.activeThoughtFormatted + ' thinking'))
        : (tok.activeOutputExact + ' Tokens');
    }

    const reqEl = document.getElementById('liveReqVal');
    if (reqEl) reqEl.innerText = tok.activeRequests + ' ' + (isZh ? '轮' : 'turns');

    const reqHintEl = document.getElementById('liveReqHint');
    if (reqHintEl) {
      reqHintEl.innerText = tok.activeModelSteps > tok.activeRequests
        ? (isZh ? (tok.activeModelSteps + ' 次模型调用') : (tok.activeModelSteps + ' model calls'))
        : (isZh ? '提问与工具调度' : 'Prompts & steps');
    }

    const wsPill = document.getElementById('activeWsPill');
    if (wsPill) {
      if (tok.activeWorkspace) {
        wsPill.innerText = tok.activeWorkspace;
        wsPill.style.display = '';
      } else {
        wsPill.style.display = 'none';
      }
    }

    const ctxPill = document.getElementById('activeCtxPill');
    if (ctxPill) {
      if (tok.activeContextNum > 0) {
        ctxPill.innerText = (isZh ? '上下文 ' : 'Context ') + tok.activeContextFormatted;
        ctxPill.style.display = '';
      } else {
        ctxPill.style.display = 'none';
      }
    }

    const actBtn = document.getElementById('activeSessionBtn');
    const pillEl = document.getElementById('activeSessionPill');
    if (actBtn && tok.activeConvId) {
      actBtn.setAttribute('data-cid', tok.activeConvId);
      actBtn.setAttribute('data-orig', tok.activeConvShort || '');
      if (pillEl && !actBtn.classList.contains('is-copied')) {
        pillEl.innerText = tok.activeConvShort;
      }
    }

    // Update proportional mix strip
    const totN = Math.max(1, Number(tok.activeTotalNum) || 0);
    const cacheN = Math.max(0, Number(tok.activeCachedNum) || 0);
    const outN = Math.max(0, Number(tok.activeOutputNum) || 0);
    const freshN = Math.max(0, (Number(tok.activeInputNum) || 0) - cacheN);
    let oPct = outN > 0 ? Math.max(2.2, (outN / totN) * 100) : 0;
    let fPct = freshN > 0 ? Math.max(3.0, (freshN / totN) * 100) : 0;
    let cPct = Math.max(0, 100 - oPct - fPct);
    const segC = document.getElementById('mixSegCache');
    const segF = document.getElementById('mixSegFresh');
    const segO = document.getElementById('mixSegOut');
    const mixLbl = document.getElementById('mixRatioLabel');
    if (segC) segC.style.width = cPct.toFixed(1) + '%';
    if (segF) segF.style.width = fPct.toFixed(1) + '%';
    if (segO) segO.style.width = oPct.toFixed(1) + '%';
    if (mixLbl && tok.activeCachedPercent) mixLbl.innerText = tok.activeCachedPercent + ' KV-Cache';

    const globSub = document.getElementById('liveGlobalSub');
    if (globSub) globSub.innerText = isZh ? ('共 ' + tok.globalConvsCount + ' 个本地会话') : ('Across ' + tok.globalConvsCount + ' sessions');

    const countMeta = document.getElementById('ledgerCountMeta');
    if (countMeta) countMeta.innerText = isZh ? (tok.globalConvsCount + ' 个会话 · 物理隔离') : (tok.globalConvsCount + ' sessions · Isolated');

    // In-place session ledger update ONLY when data changed (preserves scroll position & live filter!)
    if (Array.isArray(tok.conversationsList)) {
      const ledgerSig = tok.conversationsList.map(r => r.cid + ':' + r.isActive + ':' + r.msgs + ':' + r.totalNum + ':' + (r.workspace || '')).join('|');
      if (ledgerSig !== lastLedgerSig) {
        lastLedgerSig = ledgerSig;
        const bodyEl = document.getElementById('sessionLedgerBody');
        if (bodyEl) {
          const colT = isZh ? '轮次' : 'Turns';
          const colO = isZh ? '输出' : 'Output';
          const colTot = isZh ? '总吞吐' : 'Total';
          const cpTip = isZh ? '点击复制完整会话 UUID' : 'Click to copy full session UUID';
          const rowsHtml = tok.conversationsList.map(r => {
            const dotCls = r.isActive ? 'row-dot is-active' : 'row-dot';
            const tag = r.isActive ? ('<span class="row-tag">' + (isZh ? '当前' : 'Active') + '</span>') : '';
            const ws = r.workspace ? ('<span class="row-ws" title="' + esc(r.workspace) + '">' + esc(r.workspace) + '</span>') : '';
            const outShow = isExact ? r.outExact : r.outFormatted;
            const totShow = isExact ? r.totalExact : r.totalFormatted;
            const share = Math.max(3, Math.min(100, Number(r.sharePct) || 4));
            const sKey = esc((r.cid + ' ' + (r.workspace || '')).toLowerCase());
            return '<div class="ledger-row' + (r.isActive ? ' is-current' : '') + '" data-search="' + sKey + '">'
              + '<div class="ledger-id"><span class="' + dotCls + '"></span>'
              + '<button type="button" class="mono-copy-btn" onclick="copyCid(\'' + esc(r.cid) + '\', this)" title="' + cpTip + ' (' + esc(r.cid) + ')">'
              + '<span class="mono-id">' + esc(r.cidShort) + '</span>'
              + '<svg class="copy-ico" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + COPY_SVG + '</svg></button>'
              + tag + ws + '<span class="ledger-time">' + esc(r.timeStr) + '</span></div>'
              + '<div class="ledger-nums"><span class="num-col num-turns" data-label="' + colT + '">' + r.msgs + '</span>'
              + '<span class="num-col num-out token-val" data-label="' + colO + '" data-compact="' + esc(r.outFormatted) + '" data-exact="' + esc(r.outExact) + '">' + esc(outShow) + '</span>'
              + '<span class="num-col num-tot-wrap" data-label="' + colTot + '"><span class="num-tot token-val" data-compact="' + esc(r.totalFormatted) + '" data-exact="' + esc(r.totalExact) + '">' + esc(totShow) + '</span>'
              + '<span class="row-vol-track"><span class="row-vol-fill" style="width:' + share + '%;"></span></span></span></div></div>';
          }).join('');
          bodyEl.innerHTML = rowsHtml || ('<div class="ledger-empty">' + (isZh ? '暂未检测到本地会话记录' : 'No local sessions detected yet') + '</div>');
          applyLedgerFilter();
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
    const sparkSvg = document.getElementById('speedSparkSvg');
    const sparkLine = document.getElementById('speedSparkLine');
    const sparkArea = document.getElementById('speedSparkArea');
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
    if (sparkSvg && sparkLine && sparkArea) {
      const pts = calcSparkPoints(spd.history);
      sparkSvg.className = isStreaming ? 'spark-svg' : 'spark-svg is-idle';
      sparkLine.setAttribute('points', pts.line);
      sparkArea.setAttribute('points', pts.area);
    }
  }

  if (qta && qta.gemini && qta.claude) {
    const liveBadge = document.getElementById('liveBadge');
    if (liveBadge) {
      liveBadge.innerHTML = '<span class="live-dot"></span>' + (qta.isLive ? (isZh ? '实时同频' : 'Live Sync') : (isZh ? '同步中' : 'Syncing'));
    }
    const dsPill = document.getElementById('dataSourcePill');
    if (dsPill) {
      dsPill.innerText = qta.dataSource === 'agy-cli'
        ? (isZh ? 'agy CLI 直连' : 'agy CLI')
        : (qta.isLive ? (isZh ? '127.0.0.1 回环' : 'Loopback IPC') : (isZh ? '本地缓存' : 'Local Cache'));
    }

    const warnThr = ${warnPct};
    const critThr = ${critPct};
    const pickStroke = (pct, brand) => pct < critThr ? 'var(--c-crit)' : (pct < warnThr ? 'var(--c-warn)' : brand);
    const pickPoolTone = (wPct, fPct, fLocked) => {
      if (wPct <= 0 || (!fLocked && fPct <= 0)) return { tone: 'zero', label: isZh ? '已耗尽' : 'Exhausted' };
      const eff = fLocked ? wPct : Math.min(wPct, fPct);
      if (eff < critThr) return { tone: 'crit', label: isZh ? '偏低' : 'Low' };
      if (eff < warnThr) return { tone: 'warn', label: isZh ? '注意' : 'Watch' };
      return { tone: 'ok', label: isZh ? '充裕' : 'Optimal' };
    };
    const syncPool = (prefix, pool, models, maxShow, brandVar, cardCls) => {
      const wPct = pool.weeklyPercent !== null ? pool.weeklyPercent : 0;
      const fPct = pool.fiveHourPercent !== null ? pool.fiveHourPercent : 0;
      const fLocked = Boolean(pool.fiveHourDisabled);
      const st = pickPoolTone(wPct, fPct, fLocked);

      const card = document.getElementById(prefix + 'QuotaCard');
      if (card) card.className = 'quota-card ' + cardCls + (st.tone === 'zero' ? ' is-exhausted' : '');

      const pill = document.getElementById(prefix + 'StatusPill');
      if (pill) {
        pill.className = 'status-pill tone-' + st.tone;
        pill.innerHTML = '<span class="status-dot"></span>' + st.label;
      }

      const wCol = pickStroke(wPct, brandVar);
      const fCol = fLocked ? 'transparent' : pickStroke(fPct, brandVar);

      const wVal = document.getElementById(prefix + 'WeekVal');
      const wBar = document.getElementById(prefix + 'WeekBar');
      const wRing = document.getElementById(prefix + 'WeekRing');
      const paceTick = document.getElementById(prefix + 'PaceTick');
      const fItem = document.getElementById(prefix + '5hItem');
      const fVal = document.getElementById(prefix + '5hVal');
      const fBar = document.getElementById(prefix + '5hBar');
      const fTrack = document.getElementById(prefix + '5hTrack');
      const fRing = document.getElementById(prefix + '5hRing');
      const fRingBg = document.getElementById(prefix + '5hRingBg');
      const wRst = document.getElementById(prefix + 'WeekReset');
      const fRst = document.getElementById(prefix + '5hReset');

      if (wVal) {
        wVal.innerText = pool.weeklyPercent !== null ? pool.weeklyPercent + '%' : '--';
        wVal.className = 'window-pct' + (wPct <= 0 ? ' is-zero' : '');
      }
      if (wBar) { wBar.style.width = wPct + '%'; wBar.style.background = wCol; }
      if (wRing) { wRing.setAttribute('stroke', wCol); wRing.setAttribute('stroke-dashoffset', computeOffset(wPct)); }
      if (paceTick) {
        const p = typeof pool.weeklyTimeRemPct === 'number' ? pool.weeklyTimeRemPct : null;
        if (p !== null && p > 1 && p < 99) {
          paceTick.style.left = p + '%';
          paceTick.style.display = '';
        } else {
          paceTick.style.display = 'none';
        }
      }

      if (fItem) fItem.className = 'window-item' + (fLocked ? ' is-locked' : '');
      if (fVal) {
        fVal.innerText = fLocked ? (isZh ? '暂停' : 'Paused') : (pool.fiveHourPercent !== null ? pool.fiveHourPercent + '%' : '--');
        fVal.className = 'window-pct' + (fLocked ? ' is-paused' : '');
      }
      if (fTrack) fTrack.className = 'bar-track' + (fLocked ? ' is-locked-bar' : '');
      if (fBar) { wPct; fBar.style.width = (fLocked ? 0 : fPct) + '%'; fBar.style.background = fCol; }
      if (fRingBg) fRingBg.setAttribute('class', 'ring-bg' + (fLocked ? ' is-dashed' : ''));
      if (fRing) { fRing.setAttribute('stroke', fCol); fRing.setAttribute('stroke-dashoffset', computeOffset(fLocked ? 0 : fPct)); }

      if (wRst) {
        const wBase = isZh ? pool.weeklyResetTimeZh : pool.weeklyResetTimeEn;
        wRst.innerText = pool.weeklyResetClock ? (wBase + ' · ' + pool.weeklyResetClock) : wBase;
      }
      if (fRst) {
        if (fLocked) {
          fRst.innerText = isZh ? '受周限额锁定' : 'Locked by weekly limit';
          fRst.className = 'window-reset is-locked-txt';
        } else {
          const fBase = isZh ? pool.fiveHourResetTimeZh : pool.fiveHourResetTimeEn;
          fRst.innerText = (fPct < 100 && pool.fiveHourResetClock) ? (fBase + ' · ' + pool.fiveHourResetClock) : fBase;
          fRst.className = fPct >= 100 ? 'window-reset is-full' : 'window-reset';
        }
      }

      const subEl = document.getElementById(prefix === 'g' ? 'geminiModelsSub' : 'claudeModelsSub');
      if (subEl && Array.isArray(models) && models.length > 0) {
        subEl.title = models.join(' · ');
        subEl.innerHTML = models.slice(0, maxShow).map(m => '<span class="model-chip">' + esc(m) + '</span>').join('');
      }
    };

    syncPool('g', qta.gemini, qta.geminiModels, 5, 'var(--c-gemini)', 'card-gemini');
    syncPool('c', qta.claude, qta.claudeModels, 3, 'var(--c-claude)', 'card-claude');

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
