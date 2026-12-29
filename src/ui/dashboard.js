const vscode = require('vscode');

let currentPanel = undefined;
let lastRenderedLang = null;
let pendingSyncSnapshot = null;

let currentSidebarView = undefined;
let lastSidebarLang = null;
let pendingSidebarSnapshot = null;

function flushPendingSync() {
    if (!currentPanel || !pendingSyncSnapshot) return;
    const snap = pendingSyncSnapshot;
    pendingSyncSnapshot = null;
    try {
        if (snap.forceFullRender || snap.lang !== lastRenderedLang) {
            lastRenderedLang = snap.lang;
            currentPanel.webview.html = renderDashboardHtml(currentPanel.webview, snap.quota, snap.speed, snap.tokens, snap.lang);
            return;
        }
        currentPanel.webview.postMessage({
            type: 'telemetryLiveSync',
            quota: snap.quota,
            speed: snap.speed,
            tokens: snap.tokens,
            lang: snap.lang
        });
    } catch (_) { /* Explicit safe fallback: non-blocking */ }
}

function flushPendingSidebarSync() {
    if (!currentSidebarView || !pendingSidebarSnapshot) return;
    const snap = pendingSidebarSnapshot;
    pendingSidebarSnapshot = null;
    try {
        if (snap.forceFullRender || snap.lang !== lastSidebarLang) {
            lastSidebarLang = snap.lang;
            currentSidebarView.webview.html = renderDashboardHtml(currentSidebarView.webview, snap.quota, snap.speed, snap.tokens, snap.lang);
            return;
        }
        currentSidebarView.webview.postMessage({
            type: 'telemetryLiveSync',
            quota: snap.quota,
            speed: snap.speed,
            tokens: snap.tokens,
            lang: snap.lang
        });
    } catch (_) { /* Explicit safe fallback: non-blocking */ }
}

function registerSidebarView(context, getStateFn, onCommand) {
    if (!vscode.window || typeof vscode.window.registerWebviewViewProvider !== 'function') return null;
    const provider = {
        resolveWebviewView(webviewView) {
            currentSidebarView = webviewView;
            webviewView.webview.options = {
                enableScripts: true,
                localResourceRoots: context && context.extensionUri ? [context.extensionUri] : []
            };
            const st = getStateFn();
            lastSidebarLang = st.lang;
            pendingSidebarSnapshot = null;
            webviewView.webview.html = renderDashboardHtml(webviewView.webview, st.quota, st.speed, st.tokens, st.lang);

            webviewView.webview.onDidReceiveMessage(msg => {
                if (onCommand && msg && msg.command) onCommand(msg.command, msg.text);
            }, undefined, context.subscriptions);

            if (typeof webviewView.onDidChangeVisibility === 'function') {
                webviewView.onDidChangeVisibility(() => {
                    if (webviewView.visible) flushPendingSidebarSync();
                }, null, context.subscriptions);
            }

            webviewView.onDidDispose(() => {
                if (currentSidebarView === webviewView) {
                    currentSidebarView = undefined;
                    pendingSidebarSnapshot = null;
                }
            }, null, context.subscriptions);
        }
    };
    const disp = vscode.window.registerWebviewViewProvider('agPrivateCockpit.sidebarView', provider, {
        webviewOptions: { retainContextWhenHidden: true }
    });
    if (context && Array.isArray(context.subscriptions)) {
        context.subscriptions.push(disp);
    }
    return disp;
}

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
        pendingSyncSnapshot = null;
        currentPanel.webview.html = renderDashboardHtml(currentPanel.webview, liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang);

        currentPanel.webview.onDidReceiveMessage(msg => {
            if (onCommand && msg && msg.command) onCommand(msg.command, msg.text);
        }, undefined, context.subscriptions);

        // Zero-cost background tab gating: flush latest snapshot instantly when tab regains visibility
        if (typeof currentPanel.onDidChangeViewState === 'function') {
            currentPanel.onDidChangeViewState(e => {
                if (e && e.webviewPanel && e.webviewPanel.visible) {
                    flushPendingSync();
                }
            }, null, context.subscriptions);
        }

        currentPanel.onDidDispose(() => {
            currentPanel = undefined;
            pendingSyncSnapshot = null;
        }, null, context.subscriptions);
        return currentPanel;
    } catch (err) {
        console.error('[Antigravity Private Cockpit] Webview create failed:', err);
        return null;
    }
}

function updateDashboardIfOpen(liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, forceFullRender = false) {
    if (currentPanel) {
        if (currentPanel.visible === false && !forceFullRender) {
            pendingSyncSnapshot = { quota: liveQuotaState, speed: liveSpeedState, tokens: tokenAnalyticsState, lang: currentLang, forceFullRender: false };
        } else {
            pendingSyncSnapshot = null;
            try {
                if (forceFullRender || currentLang !== lastRenderedLang) {
                    lastRenderedLang = currentLang;
                    currentPanel.webview.html = renderDashboardHtml(currentPanel.webview, liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang);
                } else {
                    currentPanel.webview.postMessage({
                        type: 'telemetryLiveSync',
                        quota: liveQuotaState,
                        speed: liveSpeedState,
                        tokens: tokenAnalyticsState,
                        lang: currentLang
                    });
                }
            } catch (_) { /* Explicit safe fallback: non-blocking */ }
        }
    }
    if (currentSidebarView) {
        if (currentSidebarView.visible === false && !forceFullRender) {
            pendingSidebarSnapshot = { quota: liveQuotaState, speed: liveSpeedState, tokens: tokenAnalyticsState, lang: currentLang, forceFullRender: false };
        } else {
            pendingSidebarSnapshot = null;
            try {
                if (forceFullRender || currentLang !== lastSidebarLang) {
                    lastSidebarLang = currentLang;
                    currentSidebarView.webview.html = renderDashboardHtml(currentSidebarView.webview, liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang);
                } else {
                    currentSidebarView.webview.postMessage({
                        type: 'telemetryLiveSync',
                        quota: liveQuotaState,
                        speed: liveSpeedState,
                        tokens: tokenAnalyticsState,
                        lang: currentLang
                    });
                }
            } catch (_) { /* Explicit safe fallback: non-blocking */ }
        }
    }
}

function showQuickOverview(context, liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, callbacks) {
    const isZh = currentLang === 'zh';
    const g = liveQuotaState.gemini;
    const c = liveQuotaState.claude;

    const gW = g.unavailable ? '--' : (g.weeklyPercent !== null ? `${g.weeklyPercent}%` : '--%');
    const g5 = g.unavailable ? '--' : (g.fiveHourDisabled ? (isZh ? '锁定' : 'Locked') : (g.fiveHourPercent !== null ? `${g.fiveHourPercent}%` : '--%'));
    const cW = c.unavailable ? '--' : (c.weeklyPercent !== null ? `${c.weeklyPercent}%` : '--%');
    const c5 = c.unavailable ? '--' : (c.fiveHourDisabled ? (isZh ? '锁定' : 'Locked') : (c.fiveHourPercent !== null ? `${c.fiveHourPercent}%` : '--%'));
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
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const WEEK_RING_CIRC = 103.673; // 2 * PI * 16.5 (44x44 primary chronograph dial)

function ringOffset(pct, circ) {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    return (circ * (1 - clamped / 100)).toFixed(2);
}

function compactCardChip(name, brandPrefix, index) {
    let s = String(name || '').replace(/\s*\(Thinking\)\s*/i, '').trim();
    if (index > 0 && brandPrefix) {
        s = s.replace(new RegExp(`^${brandPrefix}\\s+`, 'i'), '');
    }
    return s;
}

function buildSparklinePoints(history, width = 112, height = 36) {
    const arr = Array.isArray(history) && history.length >= 2 ? history : new Array(20).fill(0);
    const rawPeak = Math.max(0, ...arr);
    const maxVal = Math.max(60, rawPeak);
    const stepX = width / (arr.length - 1);
    const coords = arr.map((v, idx) => ({
        x: Number((idx * stepX).toFixed(1)),
        y: Number((height - 3.5 - (Math.max(0, v) / maxVal) * (height - 17)).toFixed(1))
    }));
    let line = `M ${coords[0].x},${coords[0].y}`;
    for (let i = 1; i < coords.length - 1; i++) {
        const mx = Number(((coords[i].x + coords[i + 1].x) / 2).toFixed(1));
        const my = Number(((coords[i].y + coords[i + 1].y) / 2).toFixed(1));
        line += ` Q ${coords[i].x},${coords[i].y} ${mx},${my}`;
    }
    const last = coords[coords.length - 1] || { x: width, y: height - 3.5 };
    if (coords.length >= 2) {
        line += ` L ${last.x},${last.y}`;
    }
    const area = `${line} L ${width},${height} L 0,${height} Z`;
    const peakLabel = rawPeak > 0 ? `${Math.round(rawPeak)} t/s` : '';
    return { line, area, lastX: last.x, lastY: last.y, peakLabel };
}

function computeTokenMixSegments(tokens) {
    const tot = Math.max(1, Number(tokens.activeTotalNum) || 0);
    const cached = Math.max(0, Number(tokens.activeCachedNum) || 0);
    const out = Math.max(0, Number(tokens.activeOutputNum) || 0);
    const fresh = Math.max(0, (Number(tokens.activeInputNum) || 0) - cached);

    if ((Number(tokens.activeTotalNum) || 0) <= 0) {
        return { cachePct: 0, freshPct: 0, outPct: 0, rawCache: '0%', rawFresh: '0%', rawOut: '0%' };
    }
    const rawCache = ((cached / tot) * 100).toFixed(1) + '%';
    const rawFresh = ((fresh / tot) * 100).toFixed(1) + '%';
    const rawOut = ((out / tot) * 100).toFixed(1) + '%';

    let outVis = out > 0 ? Math.max(2.6, (out / tot) * 100) : 0;
    let freshVis = fresh > 0 ? Math.max(3.4, (fresh / tot) * 100) : 0;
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
        outPct: Number(outVis.toFixed(1)),
        rawCache,
        rawFresh,
        rawOut
    };
}

function renderDashboardHtml(webview, data, speed, tokens, lang) {
    const isZh = lang === 'zh';
    const cfg = vscode.workspace.getConfiguration('agPrivateCockpit');
    const warnPct = cfg.get('warningThreshold', 50);
    const critPct = cfg.get('criticalThreshold', 20);

    const gUnavail = Boolean(data.gemini.unavailable);
    const gW = data.gemini.weeklyPercent !== null ? data.gemini.weeklyPercent : 0;
    const g5 = data.gemini.fiveHourPercent !== null ? data.gemini.fiveHourPercent : 0;
    const g5Locked = Boolean(data.gemini.fiveHourDisabled || gUnavail);
    const gPace = typeof data.gemini.weeklyTimeRemPct === 'number' ? data.gemini.weeklyTimeRemPct : null;
    const g5Pace = typeof data.gemini.fiveHourTimeRemPct === 'number' ? data.gemini.fiveHourTimeRemPct : null;

    const cUnavail = Boolean(data.claude.unavailable);
    const cW = data.claude.weeklyPercent !== null ? data.claude.weeklyPercent : 0;
    const c5 = data.claude.fiveHourPercent !== null ? data.claude.fiveHourPercent : 0;
    const c5Locked = Boolean(data.claude.fiveHourDisabled || cUnavail);
    const cPace = typeof data.claude.weeklyTimeRemPct === 'number' ? data.claude.weeklyTimeRemPct : null;
    const c5Pace = typeof data.claude.fiveHourTimeRemPct === 'number' ? data.claude.fiveHourTimeRemPct : null;

    const buildPaceBadge = (pct, timeRem, unavail) => {
        if (unavail || pct <= 0 || timeRem === null || timeRem <= 1 || timeRem >= 99) return { show: false, text: '', cls: '' };
        const delta = pct - timeRem;
        if (delta >= 8) return { show: true, text: isZh ? `+${delta}% 领先` : `+${delta}% ahead`, cls: 'pace-ahead' };
        if (delta <= -8) return { show: true, text: isZh ? `${delta}% 偏快` : `${delta}% burn`, cls: 'pace-fast' };
        return { show: true, text: isZh ? '节奏均衡' : 'On pace', cls: 'pace-even' };
    };
    const gPaceChip = buildPaceBadge(gW, gPace, gUnavail);
    const cPaceChip = buildPaceBadge(cW, cPace, cUnavail);

    const ctxLimit = 512000;
    const ctxPct = tokens.activeContextNum > 0 ? Math.min(100, Math.round((tokens.activeContextNum / ctxLimit) * 100)) : 0;
    const ctxToneClass = ctxPct >= 90 ? ' ctx-crit' : (ctxPct >= 75 ? ' ctx-warn' : '');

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
        if (pool.unavailable) return isZh ? '需升级付费订阅' : 'Requires eligible plan';
        if (pool.fiveHourDisabled) return isZh ? '受周限额锁定' : 'Locked by weekly limit';
        const base = isZh ? pool.fiveHourResetTimeZh : pool.fiveHourResetTimeEn;
        return (pool.fiveHourPercent < 100 && pool.fiveHourResetClock) ? `${base} · ${pool.fiveHourResetClock}` : base;
    };

    const t = {
        title:          isZh ? 'Antigravity 配额驾驶舱' : 'Antigravity Quota Cockpit',
        liveTag:        data.isLive ? (isZh ? '实时同频' : 'Live Sync') : (isZh ? '同步中' : 'Syncing'),
        btnLang:        isZh ? 'EN' : '中文',
        btnExport:      isZh ? '复制报告' : 'Report',
        btnExportTip:   isZh ? '复制本地脱敏 Markdown 审计摘要 (快捷键 C)' : 'Copy local Markdown telemetry report (Key: C)',
        btnSettings:    isZh ? '设置' : 'Settings',
        btnRefresh:     isZh ? '刷新' : 'Refresh',

        quotaSecTitle:  isZh ? '官方配额池' : 'Quota pools',
        quotaSecSub:    isZh ? '官方 agy 实时同步 · 本地回环兜底' : 'Official agy CLI live sync & loopback fallback',

        geminiBrand:    'Google Gemini',
        geminiSubFull:  (data.geminiModels && data.geminiModels.length > 0 ? data.geminiModels : gModelsList).join(' · '),
        claudeBrand:    'Anthropic Claude',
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
        statusMuted:    isZh ? '未包含' : 'Not in plan',
        pausedLbl:      isZh ? '暂停' : 'Paused',
        paceTip:        isZh ? '刻度指针代表周期剩余时间比例；进度条位于指针右侧代表额度余量领先于时间进度' : 'Marker needle indicates remaining % of the reset window; bar past needle means surplus pace',
        paceLegend:     isZh ? '时间基准' : 'Time pace',
        wsFilterTip:    isZh ? '点击按此工作区一键筛选会话' : 'Click to filter sessions by this workspace',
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
        btnPrecExact:   isZh ? '切换全精度整数与简写格式 (快捷键 E)' : 'Toggle compact & exact precision (Key: E)',
        precExactLbl:   isZh ? '全精度' : 'Exact',

        heroTotLbl:     isZh ? '当前会话总吞吐' : 'Active session',
        heroTotSub:     isZh ? '输入 + 输出物理累计' : 'Cumulative input & output',
        heroTotTip:     isZh ? `严格仅统计当前活跃会话 (${tokens.activeConvId}) 的全部物理吞吐。` : `Strictly isolated to the active session (${tokens.activeConvId}).`,

        heroSpdLbl:     isZh ? '实时生成流速' : 'Generation speed',
        heroSpdSub:     (!speed.isStreaming && speed.lastStepTps > 0)
            ? (isZh ? `上步 ${speed.lastStepTps} · 均速 ${speed.avgStepTps || speed.lastStepTps} · 峰值 ${speed.peakTps} t/s` : `Last ${speed.lastStepTps} · Avg ${speed.avgStepTps || speed.lastStepTps} · Peak ${speed.peakTps} t/s`)
            : (isZh ? `峰值 ${speed.peakTps} t/s · 延迟 ${speed.latencyMs}ms` : `Peak ${speed.peakTps} t/s · ${speed.latencyMs}ms IPC`),
        idleText:       isZh ? '待机' : 'Idle',
        streamText:     isZh ? '生成中' : 'Streaming',

        heroGlobLbl:    isZh ? '本机全局累计' : 'Machine total',
        heroGlobSub:    isZh ? `共 ${tokens.globalConvsCount} 个本地会话` : `Across ${tokens.globalConvsCount} sessions`,
        heroGlobTip:    isZh ? '本机磁盘上所有 Antigravity 历史会话的物理 Token 总和。' : 'Cumulative total across all local Antigravity sessions.',

        mixCacheLbl:    isZh ? '前缀缓存' : 'Prefix cache',
        mixFreshLbl:    isZh ? '新增输入' : 'Fresh input',
        mixOutLbl:      isZh ? '思考与输出' : 'Reasoning & out',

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
        historyCount:   isZh ? `${tokens.globalConvsCount} 个会话 · 点击展开明细` : `${tokens.globalConvsCount} sessions · Click row to inspect`,
        tabSessions:    isZh ? '按会话' : 'Sessions',
        tabWorkspaces:  isZh ? '按项目' : 'Workspaces',
        burnTitle:      isZh ? '7 天每日吞吐' : '7-day burn',
        burnTodayLbl:   isZh ? '今日' : 'Today',
        wsUnassigned:   isZh ? '未关联工作区' : 'Unassigned',
        colWsSessions:  isZh ? '会话 / 缓存' : 'Sessions / Cache',
        filterPh:       isZh ? '筛选项目或会话 ID...' : 'Filter workspace or ID...',
        noMatchTxt:     isZh ? '没有匹配的会话记录' : 'No matching sessions',
        clearFilterTxt: isZh ? '清空筛选' : 'Clear filter',
        colSession:     isZh ? '会话 / 工作区' : 'Session & workspace',
        colTurns:       isZh ? '轮次' : 'Turns',
        colOut:         isZh ? '输出' : 'Output',
        colTotal:       isZh ? '总吞吐' : 'Total',

        footerSafe:     isZh ? '100% 纯本地离线运行 · 零外部遥测' : '100% Local & Offline · Zero Telemetry',
        footerKeyR:     isZh ? '刷新' : 'refresh',
        footerKeyF:     isZh ? '筛选' : 'filter',
        footerKeyE:     isZh ? '精度' : 'exact',
        footerKeyC:     isZh ? '报告' : 'report',
        footerSync:     isZh ? '最后同步' : 'Last sync'
    };

    function poolStatusMeta(wPct, fPct, fLocked, unavail) {
        if (unavail) return { label: t.statusMuted, tone: 'muted' };
        if (wPct <= 0 || (!fLocked && fPct <= 0)) return { label: t.statusZero, tone: 'zero' };
        const eff = fLocked ? wPct : Math.min(wPct, fPct);
        if (eff < critPct) return { label: t.statusCrit, tone: 'crit' };
        if (eff < warnPct) return { label: t.statusWarn, tone: 'warn' };
        return { label: t.statusOk, tone: 'ok' };
    }

    function strokeTone(pct, brandTone) {
        if (pct < critPct) return 'var(--c-crit)';
        if (pct < warnPct) return 'var(--c-warn)';
        return brandTone;
    }

    function barFillClass(pct, brandKey) {
        if (pct < critPct) return 'fill-crit';
        if (pct < warnPct) return 'fill-warn';
        return `fill-${brandKey}`;
    }

    const gStat = poolStatusMeta(gW, g5, g5Locked, gUnavail);
    const cStat = poolStatusMeta(cW, c5, c5Locked, cUnavail);

    const gWColor = (gUnavail || gW <= 0) ? 'transparent' : strokeTone(gW, 'var(--c-gemini)');
    const g5Color = (g5Locked || g5 <= 0) ? 'transparent' : strokeTone(g5, 'var(--c-gemini)');
    const cWColor = (cUnavail || cW <= 0) ? 'transparent' : strokeTone(cW, 'var(--c-claude)');
    const c5Color = (c5Locked || c5 <= 0) ? 'transparent' : strokeTone(c5, 'var(--c-claude)');

    const gWFillCls = gUnavail ? '' : barFillClass(gW, 'gemini');
    const g5FillCls = g5Locked ? '' : barFillClass(g5, 'gemini');
    const cWFillCls = cUnavail ? '' : barFillClass(cW, 'claude');
    const c5FillCls = c5Locked ? '' : barFillClass(c5, 'claude');

    const gChipsHtml = gModelsList.map((m, idx) => `<span class="model-chip" title="${escapeHtml(m)}">${escapeHtml(compactCardChip(m, 'Gemini', idx))}</span>`).join('');
    const cHasThinking = cModelsList.some(m => /thinking/i.test(m));
    const cChipsHtml = cModelsList.map((m, idx) => `<span class="model-chip" title="${escapeHtml(m)}">${escapeHtml(compactCardChip(m, 'Claude', idx))}</span>`).join('')
        + (cHasThinking ? `<span class="model-chip is-meta">Thinking</span>` : '');

    const sparkSource = speed.isStreaming
        ? speed.history
        : ((Array.isArray(speed.recentStepTps) && speed.recentStepTps.length >= 2) ? speed.recentStepTps : speed.history);
    const hasMeasuredIdleSpark = !speed.isStreaming && Array.isArray(speed.recentStepTps) && speed.recentStepTps.length >= 2;
    const spark = buildSparklinePoints(sparkSource, 112, 36);
    const mix = computeTokenMixSegments(tokens);
    const cacheHitMeterPct = tokens.activeInputNum > 0
        ? Math.max(0, Math.min(100, Math.round((tokens.activeCachedNum / tokens.activeInputNum) * 100)))
        : 0;
    const thoughtMeterPct = tokens.activeOutputNum > 0
        ? Math.max(0, Math.min(100, Math.round((tokens.activeThoughtNum / tokens.activeOutputNum) * 100)))
        : 0;

    const realHistoryHtml = (tokens.conversationsList || []).map(r => {
        const dotClass = r.isActive ? 'row-dot is-active' : 'row-dot';
        const activeTag = r.isActive ? `<span class="row-tag">${isZh ? '当前' : 'Active'}</span>` : '';
        const wsBadge = r.workspace ? `<button type="button" class="row-ws" data-ws="${escapeHtml(r.workspace)}" onclick="event.stopPropagation(); filterByWorkspace(this.dataset.ws)" title="${escapeHtml(t.wsFilterTip)} (${escapeHtml(r.workspace)})">${escapeHtml(r.workspace)}</button>` : '';
        const share = Math.max(3, Math.min(100, Number(r.sharePct) || 4));
        const searchKey = `${r.cid} ${r.workspace || ''}`.toLowerCase();
        const detailHtml = `<div class="ledger-drawer"><div class="ledger-drawer-inner"><div class="ledger-detail">
          <div class="det-chip"><span class="det-k">${isZh ? '输入' : 'Input'}</span><span class="det-v">${escapeHtml(r.inFormatted || '--')}</span></div>
          <div class="det-chip"><span class="det-k">${isZh ? '缓存命中' : 'Cache hit'}</span><span class="det-v">${escapeHtml(r.cachedFormatted || '--')} <em>${escapeHtml(r.cacheHitPct || '0%')}</em></span></div>
          <div class="det-chip"><span class="det-k">${isZh ? '新增输入' : 'Fresh in'}</span><span class="det-v">${escapeHtml(r.freshFormatted || '--')}</span></div>
          <div class="det-chip"><span class="det-k">${isZh ? '思考输出' : 'Thinking'}</span><span class="det-v">${escapeHtml(r.thoughtFormatted || '--')}</span></div>
          <div class="det-chip"><span class="det-k">${isZh ? '模型调用' : 'Calls'}</span><span class="det-v">${r.modelSteps || r.msgs || 0}</span></div>
          <div class="det-chip"><span class="det-k">${isZh ? '上下文' : 'Context'}</span><span class="det-v">${escapeHtml(r.contextFormatted || '--')}</span></div>
          ${r.avgTps > 0 ? `<div class="det-chip"><span class="det-k">${isZh ? '平均流速' : 'Avg TPS'}</span><span class="det-v">${r.avgTps} t/s</span></div>` : ''}
        </div></div></div>`;
        return `<div class="ledger-entry${r.isActive ? ' is-current' : ''}" data-cid="${escapeHtml(r.cid)}" data-search="${escapeHtml(searchKey)}" data-mtime="${r.mtime || 0}" data-turns="${r.msgs || 0}" data-out="${r.outNum || 0}" data-tot="${r.totalNum || 0}">
          <div class="ledger-row" role="button" tabindex="0" aria-expanded="false" onclick="toggleLedgerRow(this, event)" onkeydown="onLedgerRowKey(this, event)">
            <div class="ledger-id">
              <svg class="row-chev" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
              <span class="${dotClass}"></span>
              <button type="button" class="mono-copy-btn" data-cid="${escapeHtml(r.cid)}" onclick="event.stopPropagation(); copyCid(this.getAttribute('data-cid'), this)" title="${escapeHtml(t.copyTip)} (${escapeHtml(r.cid)})">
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
                <span class="row-vol-track" aria-hidden="true"><span class="row-vol-fill${r.isActive ? ' is-active' : ''}" style="width:${share}%;"></span></span>
              </span>
            </div>
          </div>
          ${detailHtml}
        </div>`;
    }).join('');

    const emptyLedgerHtml = `<div class="ledger-empty">${isZh ? '暂未检测到本地会话记录' : 'No local sessions detected yet'}</div>`;
    const noMatchHtml = `<div class="ledger-nomatch" id="ledgerNoMatch" style="display:none;"><span>${escapeHtml(t.noMatchTxt)}</span><button type="button" class="clear-filter-btn" onclick="clearLedgerFilter()">${escapeHtml(t.clearFilterTxt)}</button></div>`;

    const burnArr = Array.isArray(tokens.dailyBurn) && tokens.dailyBurn.length === 7 ? tokens.dailyBurn : [];
    const todayBurn = burnArr.find(d => d.isToday) || { label: '', totalFormatted: '0' };
    const burnDefaultText = `${t.burnTodayLbl} ${todayBurn.totalFormatted}`;
    const burnBarsHtml = burnArr.map(d => {
        const h = d.pctHeight > 0 ? d.pctHeight : 0;
        const barCls = d.isToday ? 'burn-bar is-today' : (h > 0 ? 'burn-bar' : 'burn-bar is-zero');
        const tipLbl = `${d.label} · ${d.totalFormatted}`;
        return `<div class="burn-col" data-tip="${escapeHtml(tipLbl)}" onmouseenter="hoverBurnDay(this.dataset.tip)" title="${escapeHtml(tipLbl)}">
          <div class="burn-track"><span class="${barCls}" style="height:${h > 0 ? h : 8}%;"></span></div>
          <span class="burn-day${d.isToday ? ' is-today' : ''}">${escapeHtml(d.label.slice(3))}</span>
        </div>`;
    }).join('');

    const wsSummaryArr = Array.isArray(tokens.workspaceSummary) ? tokens.workspaceSummary : [];
    const wsRowsHtml = wsSummaryArr.map(w => {
        const label = w.isUnassigned ? t.wsUnassigned : w.workspace;
        const clickAttr = w.isUnassigned ? '' : `onclick="jumpWorkspaceToSessions(this.dataset.ws)"`;
        const dotCls = w.hasActive ? 'row-dot is-active' : 'row-dot';
        const share = Math.max(4, Math.min(100, Number(w.sharePct) || 4));
        const sessTxt = isZh ? `${w.sessions} 会话` : `${w.sessions} sess`;
        return `<div class="ws-row${w.isUnassigned ? '' : ' is-clickable'}" data-ws="${escapeHtml(w.workspace)}" ${clickAttr}>
          <div class="ws-row-main">
            <span class="${dotCls}"></span>
            <span class="ws-row-name">${escapeHtml(label)}</span>
            <span class="ws-row-meta">${escapeHtml(sessTxt)} · ${escapeHtml(w.cacheHitPct)} KV</span>
          </div>
          <div class="ledger-nums">
            <span class="num-col" data-label="${escapeHtml(t.colTurns)}">${w.turns}</span>
            <span class="num-col token-val" data-label="${escapeHtml(t.colOut)}" data-compact="${escapeHtml(w.outFormatted)}" data-exact="${escapeHtml(w.outExact)}">${escapeHtml(w.outFormatted)}</span>
            <span class="num-col num-tot-wrap" data-label="${escapeHtml(t.colTotal)}">
              <span class="num-tot token-val" data-compact="${escapeHtml(w.totalFormatted)}" data-exact="${escapeHtml(w.totalExact)}">${escapeHtml(w.totalFormatted)}</span>
              <span class="row-vol-track" aria-hidden="true"><span class="row-vol-fill${w.hasActive ? ' is-active' : ''}" style="width:${share}%;"></span></span>
            </span>
          </div>
        </div>`;
    }).join('');

    return `<!DOCTYPE html>
<html lang="${isZh ? 'zh-CN' : 'en'}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: https:;">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(t.title)}</title>
<style>
:root {
  /* Named Concentric Border-Radius System (5px / 8px / 13px / pill) */
  --r-xs: 5px;
  --r-sm: 8px;
  --r-md: 13px;
  --r-pill: 999px;
}

body {
  /* Native Theme-Derived Dark Surface Hierarchy (scoped on body so --vscode-* variables on html OR body always resolve!) */
  --theme-ed-bg: var(--vscode-editor-background, #0D0D0C);
  --theme-ed-fg: var(--vscode-editor-foreground, #F3F0EA);
  --bg-canvas: var(--theme-ed-bg);
  --dot-grid: rgba(244, 240, 232, 0.032);
  --bg-surface: #161614;
  --bg-surface-alt: #111110;
  --bg-well: #121210;
  --bg-hover: rgba(244, 240, 232, 0.055);
  --bg-chip: rgba(244, 240, 232, 0.055);
  --border-subtle: rgba(244, 240, 232, 0.08);
  --border-strong: rgba(244, 240, 232, 0.165);
  --shadow-card: inset 0 1px 0 rgba(255, 252, 245, 0.065), 0 10px 28px rgba(0, 0, 0, 0.30);
  --shadow-trough: inset 0 1px 2px rgba(0, 0, 0, 0.45);
  --shadow-bay: inset 0 1px 3px rgba(0, 0, 0, 0.28);

  --ink-primary: var(--theme-ed-fg);
  --ink-secondary: #B8B2A7;
  --ink-muted: var(--vscode-descriptionForeground, #857F76);

  --c-gemini: #60A5FA;
  --c-gemini-deep: #3B82F6;
  --c-gemini-soft: #93C5FD;
  --c-gemini-well: rgba(96, 165, 250, 0.13);
  --c-gemini-ambient: rgba(59, 130, 246, 0.10);
  --c-cache-seg: rgba(148, 163, 184, 0.56);
  --c-claude: #E07A57;
  --c-claude-deep: #C45A36;
  --c-claude-soft: #F2A082;
  --c-claude-well: rgba(224, 122, 87, 0.135);
  --c-claude-ambient: rgba(224, 122, 87, 0.10);
  --c-ok: #4ADE80;
  --c-ok-bg: rgba(74, 222, 128, 0.12);
  --c-warn: #FBBF24;
  --c-warn-deep: #D97706;
  --c-warn-bg: rgba(251, 191, 36, 0.14);
  --c-crit: #F87171;
  --c-crit-deep: #DC2626;
  --c-crit-bg: rgba(248, 113, 113, 0.14);
  --c-crit-ambient: rgba(248, 113, 113, 0.11);
  --c-zero-border: rgba(248, 113, 113, 0.36);

  --track-bg: rgba(255, 255, 255, 0.08);
  --track-notch: rgba(255, 255, 255, 0.14);
  --track-locked: repeating-linear-gradient(-45deg, rgba(255,255,255,0.045), rgba(255,255,255,0.045) 4px, rgba(255,255,255,0.115) 4px, rgba(255,255,255,0.115) 8px);
  --ring-track: rgba(255, 255, 255, 0.11);
  --ring-ticks: rgba(255, 255, 255, 0.18);
  --pace-tick: rgba(255, 255, 255, 0.78);
  --bar-tip-glint: rgba(255, 255, 255, 0.82);
}

@supports (background: color-mix(in srgb, #000, #fff)) {
  body {
    --bg-surface: color-mix(in srgb, var(--theme-ed-bg) 93.5%, #FFFFFF);
    --bg-surface-alt: color-mix(in srgb, var(--theme-ed-bg) 91%, #000000);
    --bg-well: color-mix(in srgb, var(--theme-ed-bg) 82%, #000000);
    --bg-hover: color-mix(in srgb, var(--theme-ed-fg) 6%, transparent);
    --bg-chip: color-mix(in srgb, var(--theme-ed-fg) 5.5%, transparent);
    --border-subtle: color-mix(in srgb, var(--theme-ed-fg) 8.5%, transparent);
    --border-strong: color-mix(in srgb, var(--theme-ed-fg) 18%, transparent);
    --dot-grid: color-mix(in srgb, var(--theme-ed-fg) 4%, transparent);
    --ink-secondary: color-mix(in srgb, var(--theme-ed-fg) 76%, var(--bg-surface));
    --ink-muted: color-mix(in srgb, var(--theme-ed-fg) 58%, var(--bg-surface));
    --track-bg: color-mix(in srgb, var(--theme-ed-fg) 9%, transparent);
    --track-notch: color-mix(in srgb, var(--theme-ed-fg) 15%, transparent);
    --ring-track: color-mix(in srgb, var(--theme-ed-fg) 12%, transparent);
    --ring-ticks: color-mix(in srgb, var(--theme-ed-fg) 20%, transparent);
    --pace-tick: color-mix(in srgb, var(--theme-ed-fg) 80%, transparent);
  }
}

body.vscode-light, body.vscode-high-contrast-light {
  --theme-ed-bg: var(--vscode-editor-background, #FFFFFF);
  --theme-sb-bg: var(--vscode-sideBar-background, var(--vscode-editorWidget-background, #F2EFE8));
  --theme-ed-fg: var(--vscode-editor-foreground, #1A1715);
  --bg-canvas: var(--theme-sb-bg);
  --dot-grid: rgba(28, 25, 23, 0.045);
  --bg-surface: #FFFFFF;
  --bg-surface-alt: #F6F3EC;
  --bg-well: #EFECE3;
  --bg-hover: rgba(28, 25, 23, 0.046);
  --bg-chip: rgba(28, 25, 23, 0.052);
  --border-subtle: rgba(28, 25, 23, 0.088);
  --border-strong: rgba(28, 25, 23, 0.175);
  --shadow-card: 0 1px 3px rgba(28, 25, 23, 0.10), 0 10px 24px rgba(28, 25, 23, 0.05);
  --shadow-trough: inset 0 1px 1.5px rgba(28, 25, 23, 0.11);
  --shadow-bay: inset 0 1px 2px rgba(28, 25, 23, 0.04);

  --ink-primary: var(--theme-ed-fg);
  --ink-secondary: #504B45;
  --ink-muted: #767069;

  --c-gemini: #2563EB;
  --c-gemini-deep: #1D4ED8;
  --c-gemini-soft: #60A5FA;
  --c-gemini-well: rgba(37, 99, 235, 0.09);
  --c-gemini-ambient: rgba(37, 99, 235, 0.065);
  --c-cache-seg: rgba(100, 116, 139, 0.48);
  --c-claude: #C25532;
  --c-claude-deep: #9E3F20;
  --c-claude-soft: #E07A57;
  --c-claude-well: rgba(194, 85, 50, 0.095);
  --c-claude-ambient: rgba(194, 85, 50, 0.065);
  --c-ok: #15803D;
  --c-ok-bg: rgba(21, 128, 61, 0.095);
  --c-warn: #B45309;
  --c-warn-deep: #92400E;
  --c-warn-bg: rgba(180, 83, 9, 0.105);
  --c-crit: #DC2626;
  --c-crit-deep: #B91C1C;
  --c-crit-bg: rgba(220, 38, 38, 0.10);
  --c-crit-ambient: rgba(220, 38, 38, 0.065);
  --c-zero-border: rgba(220, 38, 38, 0.30);

  --track-bg: rgba(28, 25, 23, 0.09);
  --track-notch: rgba(28, 25, 23, 0.16);
  --track-locked: repeating-linear-gradient(-45deg, rgba(28,25,23,0.045), rgba(28,25,23,0.045) 4px, rgba(28,25,23,0.11) 4px, rgba(28,25,23,0.11) 8px);
  --ring-track: rgba(28, 25, 23, 0.12);
  --ring-ticks: rgba(28, 25, 23, 0.20);
  --pace-tick: rgba(28, 25, 23, 0.68);
  --bar-tip-glint: rgba(255, 255, 255, 0.90);
}

@supports (background: color-mix(in srgb, #000, #fff)) {
  body.vscode-light, body.vscode-high-contrast-light {
    /* Prevents white-on-white cards in Visual Studio Light & Light Modern while harmonizing with Solarized Light & Tokyo Night Light */
    --bg-canvas: color-mix(in srgb, var(--theme-sb-bg) 96.5%, var(--theme-ed-fg));
    --bg-surface: color-mix(in srgb, var(--theme-ed-bg) 68%, #FFFFFF);
    --bg-surface-alt: color-mix(in srgb, var(--bg-canvas) 55%, var(--bg-surface));
    --bg-well: color-mix(in srgb, var(--bg-canvas) 82%, var(--bg-surface));
    --bg-hover: color-mix(in srgb, var(--theme-ed-fg) 5%, transparent);
    --bg-chip: color-mix(in srgb, var(--theme-ed-fg) 5.5%, transparent);
    --border-subtle: color-mix(in srgb, var(--theme-ed-fg) 10%, transparent);
    --border-strong: color-mix(in srgb, var(--theme-ed-fg) 20%, transparent);
    --dot-grid: color-mix(in srgb, var(--theme-ed-fg) 5%, transparent);
    --ink-secondary: color-mix(in srgb, var(--theme-ed-fg) 74%, var(--bg-surface));
    --ink-muted: color-mix(in srgb, var(--theme-ed-fg) 56%, var(--bg-surface));
    --track-bg: color-mix(in srgb, var(--theme-ed-fg) 9.5%, transparent);
    --track-notch: color-mix(in srgb, var(--theme-ed-fg) 17%, transparent);
    --ring-track: color-mix(in srgb, var(--theme-ed-fg) 13%, transparent);
    --ring-ticks: color-mix(in srgb, var(--theme-ed-fg) 22%, transparent);
    --pace-tick: color-mix(in srgb, var(--theme-ed-fg) 72%, transparent);
  }
}

body.vscode-high-contrast, body.vscode-high-contrast-light {
  --bg-canvas: var(--vscode-editor-background);
  --bg-surface: var(--vscode-editor-background);
  --bg-surface-alt: var(--vscode-editor-background);
  --bg-well: var(--vscode-editor-background);
  --dot-grid: transparent;
  --border-subtle: var(--vscode-contrastBorder, currentColor);
  --border-strong: var(--vscode-contrastBorder, currentColor);
  --shadow-card: none;
  --shadow-trough: none;
  --shadow-bay: none;
}

body.vscode-high-contrast .bar-track,
body.vscode-high-contrast-light .bar-track,
body.vscode-high-contrast .mix-bar,
body.vscode-high-contrast-light .mix-bar,
body.vscode-high-contrast .row-vol-track,
body.vscode-high-contrast-light .row-vol-track {
  border: 1px solid var(--border-subtle);
}

*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

html {
  background-color: var(--vscode-editor-background, #0D0D0C);
}

body {
  min-height: 100vh;
  background-color: var(--bg-canvas);
  background-image: radial-gradient(var(--dot-grid) 1px, transparent 1px);
  background-size: 22px 22px;
  color: var(--ink-primary);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif;
  font-size: 13px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  padding: 20px 18px 26px;
  overflow-x: hidden;
}

.cockpit-shell {
  width: 100%;
  max-width: 856px;
  margin: 0 auto;
  container-type: inline-size;
  container-name: cockpit;
}

.cockpit {
  width: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

@keyframes enterSection {
  from { opacity: 0; transform: translateY(7px); }
  to   { opacity: 1; transform: translateY(0); }
}

.enter-s1 { animation: enterSection 240ms cubic-bezier(0.16, 1, 0.3, 1) both; }
.enter-s2 { animation: enterSection 260ms cubic-bezier(0.16, 1, 0.3, 1) 50ms both; }
.enter-s3 { animation: enterSection 280ms cubic-bezier(0.16, 1, 0.3, 1) 100ms both; }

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
  gap: 11px;
  min-width: 0;
}

.app-mark {
  width: 32px;
  height: 32px;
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
  gap: 9px;
  flex-wrap: wrap;
  min-width: 0;
}

.page-title {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--ink-primary);
  white-space: nowrap;
  text-wrap: balance;
}

.live-indicator {
  display: inline-flex;
  align-items: center;
  gap: 5.5px;
  font-size: 11px;
  font-weight: 600;
  color: var(--c-ok);
  background: var(--c-ok-bg);
  padding: 2.5px 9px;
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
  50% { opacity: 0.38; transform: scale(0.8); }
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
  gap: 5.5px;
  height: 30px;
  padding: 0 11px 0 9px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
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
  .sort-btn:hover {
    color: var(--ink-primary);
  }
  .quota-card:hover {
    border-color: var(--border-strong);
  }
  .ws-pill:hover,
  .row-ws:hover {
    border-color: var(--c-gemini);
    color: var(--c-gemini);
  }
  .filter-clear-ico:hover {
    color: var(--ink-primary);
    background: var(--bg-hover);
  }
  .det-chip:hover {
    border-color: var(--border-strong);
  }
  .quota-footnote a:hover {
    color: var(--ink-primary);
    border-color: var(--ink-primary);
  }
}

.tool-btn:active,
.mono-copy-btn:active,
.row-ws:active,
.ws-pill:active {
  transform: scale(0.96);
}

.tool-btn:focus-visible,
.doc-link:focus-visible,
.metric-action:focus-visible,
.mono-copy-btn:focus-visible,
.sort-btn:focus-visible,
.ledger-row:focus-visible,
.clear-filter-btn:focus-visible,
.filter-clear-ico:focus-visible,
.row-ws:focus-visible,
.ws-pill:focus-visible,
.ledger-filter:focus-visible {
  outline: 2px solid var(--c-gemini);
  outline-offset: -2px;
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
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.012em;
  color: var(--ink-primary);
}

.sec-meta {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.sec-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.pace-legend {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  color: var(--ink-muted);
  cursor: help;
  white-space: nowrap;
}

.pace-legend-pin {
  position: relative;
  display: inline-block;
  width: 2px;
  height: 10px;
  border-radius: 1px;
  background: var(--pace-tick);
  margin-top: 2px;
}

.pace-legend-pin::before {
  content: "";
  position: absolute;
  top: -3.5px;
  left: 50%;
  transform: translateX(-50%);
  border-left: 2.5px solid transparent;
  border-right: 2.5px solid transparent;
  border-top: 3px solid var(--pace-tick);
}

.prov-pill {
  font-family: "SF Mono", "Cascadia Code", Consolas, monospace;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ink-secondary);
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  padding: 2px 8px;
  border-radius: var(--r-pill);
  white-space: nowrap;
}

/* Primary Quota Instrument Cards */
.quota-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.quota-card {
  position: relative;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--r-md);
  box-shadow: var(--shadow-card);
  padding: 17px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  overflow: hidden;
  transition: border-color 180ms ease;
}

/* Subtle backlit top specular hairline */
.quota-card::before {
  content: "";
  position: absolute;
  top: 0; left: 0; right: 0;
  height: 2px;
  opacity: 0.82;
  z-index: 1;
}

/* Ultra-restrained ambient corner reflection behind brand logo */
.quota-card::after {
  content: "";
  position: absolute;
  top: -36px; left: -36px;
  width: 190px; height: 150px;
  border-radius: 50%;
  pointer-events: none;
  z-index: 0;
}

.quota-card > * {
  position: relative;
  z-index: 1;
}

.quota-card.card-gemini::before {
  background: linear-gradient(90deg, var(--c-gemini), var(--c-gemini-soft) 40%, transparent 86%);
}

.quota-card.card-gemini::after {
  background: radial-gradient(circle, var(--c-gemini-ambient) 0%, transparent 70%);
}

.quota-card.card-claude::before {
  background: linear-gradient(90deg, var(--c-claude), var(--c-claude-soft) 40%, transparent 86%);
}

.quota-card.card-claude::after {
  background: radial-gradient(circle, var(--c-claude-ambient) 0%, transparent 70%);
}

.quota-card.is-exhausted {
  border-color: var(--c-zero-border);
}

.quota-card.is-exhausted::before {
  background: linear-gradient(90deg, var(--c-crit), transparent 88%);
  opacity: 0.95;
}

.quota-card.is-exhausted::after {
  background: radial-gradient(circle, var(--c-crit-ambient) 0%, transparent 70%);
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
  width: 34px;
  height: 34px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-chip);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.provider-logo.logo-gemini { background: var(--c-gemini-well); border-color: rgba(96, 165, 250, 0.22); }
.provider-logo.logo-claude { background: var(--c-claude-well); border-color: rgba(224, 122, 87, 0.24); }

.provider-name-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex-wrap: wrap;
}

.provider-name {
  font-size: 14.5px;
  font-weight: 600;
  letter-spacing: -0.015em;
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
  padding: 1.5px 5px;
  transition: color 140ms ease, background-color 140ms ease;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  padding: 2.5px 9px;
  border-radius: var(--r-pill);
  white-space: nowrap;
  flex-shrink: 0;
}

.status-pill.tone-ok    { color: var(--c-ok);   background: var(--c-ok-bg); }
.status-pill.tone-warn  { color: var(--c-warn); background: var(--c-warn-bg); }
.status-pill.tone-crit  { color: var(--c-crit); background: var(--c-crit-bg); }
.status-pill.tone-zero  { color: var(--c-crit); background: var(--c-crit-bg); box-shadow: inset 0 0 0 1px var(--c-zero-border); }
.status-pill.tone-muted { color: var(--ink-muted); background: var(--bg-chip); }

.status-dot {
  width: 5.5px;
  height: 5.5px;
  border-radius: 50%;
  background: currentColor;
}

.model-chips {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 4.5px;
  margin-top: -3px;
  min-height: 22px;
  overflow-x: auto;
  scrollbar-width: none;
}

.model-chips::-webkit-scrollbar { display: none; }

.model-chip {
  font-size: 10px;
  font-weight: 500;
  color: var(--ink-secondary);
  background: var(--bg-chip);
  border: 1px solid var(--border-subtle);
  padding: 1.5px 6.5px;
  border-radius: var(--r-xs);
  line-height: 1.45;
  white-space: nowrap;
  flex-shrink: 0;
}

.model-chip.is-meta {
  color: var(--ink-muted);
  background: transparent;
  border-style: dashed;
}

/* Quota Window Rows — Singular Weekly Chronograph Focal Anchor + Recessed 5h Tactical Sub-Bay */
.window-list {
  display: flex;
  flex-direction: column;
  gap: 13px;
  margin-top: auto;
  padding-top: 13px;
  border-top: 1px solid var(--border-subtle);
}

.window-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.window-item.sprint-bay {
  background: var(--bg-surface-alt);
  border: 1px solid var(--border-subtle);
  border-radius: var(--r-sm);
  box-shadow: var(--shadow-bay);
  padding: 9.5px 12px 11px;
  gap: 7px;
}

.window-item.is-locked {
  opacity: 0.78;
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
  gap: 2.5px;
  min-width: 0;
}

.window-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.window-item.sprint-bay .window-name {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.sprint-ico {
  opacity: 0.72;
  flex-shrink: 0;
}

.window-reset-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.window-reset {
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.window-reset.is-full { color: var(--c-ok); font-weight: 500; }
.window-reset.is-locked-txt { color: var(--ink-muted); }

.pace-chip {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--r-xs);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.pace-chip.pace-ahead { color: var(--c-ok); background: var(--c-ok-bg); }
.pace-chip.pace-fast  { color: var(--c-warn); background: var(--c-warn-bg); }
.pace-chip.pace-even  { color: var(--ink-muted); background: var(--bg-chip); }

.window-gauge {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.window-pct {
  font-weight: 700;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  text-align: right;
  line-height: 1;
}

.window-pct.is-primary {
  font-size: 28px;
  letter-spacing: -0.038em;
  min-width: 62px;
}

.window-pct.is-secondary {
  font-size: 15.5px;
  font-weight: 600;
  letter-spacing: -0.02em;
  min-width: 44px;
}

.window-pct.is-zero { color: var(--c-crit); }

.window-pct.is-paused {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0;
  color: var(--ink-muted);
  background: var(--bg-chip);
  border: 1px solid var(--border-subtle);
  padding: 2px 7px;
  border-radius: var(--r-xs);
  min-width: auto;
}

.ring-wrap {
  position: relative;
  width: 44px;
  height: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.ring-center {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: "SF Mono", "Cascadia Code", Consolas, monospace;
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--ink-muted);
  pointer-events: none;
  user-select: none;
}

.ring-center.is-zero { color: var(--c-crit); opacity: 0.85; }

.ring-svg {
  transform: rotate(-90deg);
  flex-shrink: 0;
  overflow: visible;
}

.ring-svg.ring-lg { width: 44px; height: 44px; }

.ring-ticks {
  fill: none;
  stroke: var(--ring-ticks);
  stroke-width: 1.25;
  stroke-dasharray: 1.1 9.5814;
}

.ring-bg {
  fill: none;
  stroke: var(--ring-track);
  stroke-width: 3.1;
}

.ring-fg {
  fill: none;
  stroke-width: 3.3;
  stroke-linecap: round;
  transition: stroke-dashoffset 320ms cubic-bezier(0.16, 1, 0.3, 1), stroke 200ms ease;
}

/* Precision Calibrated Trough Progress Bars (100% GPU-Composited transform fill) */
.bar-track {
  position: relative;
  height: 6px;
  width: 100%;
  border-radius: var(--r-pill);
  background: var(--track-bg);
  box-shadow: var(--shadow-trough);
  overflow: visible;
}

.bar-track.is-secondary-bar {
  height: 5px;
}

.bar-track.is-locked-bar {
  background: var(--track-locked);
  box-shadow: none;
}

.bar-notches {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: linear-gradient(90deg, transparent calc(25% - 0.5px), var(--track-notch) 25%, transparent calc(25% + 0.5px), transparent calc(50% - 0.5px), var(--track-notch) 50%, transparent calc(50% + 0.5px), transparent calc(75% - 0.5px), var(--track-notch) 75%, transparent calc(75% + 0.5px));
  border-radius: var(--r-pill);
  z-index: 1;
}

.bar-clip {
  position: absolute;
  inset: 0;
  border-radius: var(--r-pill);
  overflow: hidden;
  z-index: 2;
}

.bar-fill {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  border-radius: var(--r-pill);
  transform: translateX(calc(var(--fill, 0%) - 100%));
  transition: transform 320ms cubic-bezier(0.16, 1, 0.3, 1);
  will-change: transform;
}

.bar-fill::after {
  content: "";
  position: absolute;
  top: 0; right: 0; bottom: 0;
  width: 2px;
  background: var(--bar-tip-glint);
  border-radius: 1px;
  opacity: 0.65;
}

.bar-fill.fill-gemini { background: linear-gradient(90deg, var(--c-gemini-deep), var(--c-gemini) 60%, var(--c-gemini-soft)); }
.bar-fill.fill-claude { background: linear-gradient(90deg, var(--c-claude-deep), var(--c-claude) 60%, var(--c-claude-soft)); }
.bar-fill.fill-warn   { background: linear-gradient(90deg, var(--c-warn-deep), var(--c-warn)); }
.bar-fill.fill-crit   { background: linear-gradient(90deg, var(--c-crit-deep), var(--c-crit)); }

.pace-tick {
  position: absolute;
  top: -3px;
  bottom: -3px;
  width: 2px;
  border-radius: 1px;
  background: var(--pace-tick);
  transform: translateX(-1px);
  z-index: 3;
  pointer-events: auto;
}

.pace-tick::before {
  content: "";
  position: absolute;
  top: -4px;
  left: 50%;
  transform: translateX(-50%);
  border-left: 3px solid transparent;
  border-right: 3px solid transparent;
  border-top: 3.5px solid var(--pace-tick);
}

.quota-footnote {
  margin-top: 10px;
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

/* Telemetry Instrument Console */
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
  padding: 10px 18px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-surface-alt);
  flex-wrap: wrap;
}

.session-tag {
  display: inline-flex;
  align-items: center;
  gap: 6.5px;
  font-size: 11.5px;
  color: var(--ink-secondary);
  min-width: 0;
  flex-wrap: wrap;
}

.ws-pill {
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  color: var(--c-gemini);
  background: var(--c-gemini-well);
  border: 1px solid transparent;
  padding: 1.5px 8px;
  border-radius: var(--r-xs);
  max-width: 185px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 140ms ease, color 140ms ease, transform 120ms ease;
}

.ctx-pill {
  display: inline-flex;
  align-items: center;
  gap: 6.5px;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ink-secondary);
  background: var(--bg-chip);
  border: 1px solid var(--border-subtle);
  padding: 1.5px 8px;
  border-radius: var(--r-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ctx-pill.ctx-warn { color: var(--c-warn); background: var(--c-warn-bg); border-color: transparent; }
.ctx-pill.ctx-crit { color: var(--c-crit); background: var(--c-crit-bg); border-color: transparent; }

.ctx-mini-track {
  width: 32px;
  height: 4px;
  border-radius: var(--r-pill);
  background: var(--track-bg);
  overflow: hidden;
  display: inline-block;
}

.ctx-mini-fill {
  display: block;
  height: 100%;
  border-radius: var(--r-pill);
  background: currentColor;
  opacity: 0.85;
}

.mono-copy-btn {
  display: inline-flex;
  align-items: center;
  gap: 4.5px;
  background: transparent;
  border: 0;
  color: var(--ink-primary);
  padding: 2px 6.5px;
  border-radius: var(--r-xs);
  cursor: pointer;
  font-family: inherit;
  transition: color 130ms ease, background-color 130ms ease, transform 120ms ease;
}

.session-id-pill {
  background: var(--bg-chip);
  border: 1px solid var(--border-subtle);
}

.copy-ico { opacity: 0.55; flex-shrink: 0; }
.mono-copy-btn.is-copied { color: var(--c-ok); background: var(--c-ok-bg); }
.mono-copy-btn.is-copied .copy-ico { opacity: 1; }

.telemetry-primary {
  display: grid;
  grid-template-columns: 0.96fr 1.32fr 0.96fr;
}

.metric-cell {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 5px;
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
  gap: 10px;
  flex-wrap: wrap;
}

.speed-left {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
  flex-wrap: wrap;
}

.metric-value {
  font-size: 25.5px;
  font-weight: 700;
  letter-spacing: -0.032em;
  line-height: 1.1;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.metric-unit {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-muted);
  letter-spacing: 0;
}

.metric-sub {
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Precision 112x36 Interactive Smooth Spline SVG Sparkline with Quantitative Scale */
.spark-svg {
  width: 112px;
  height: 36px;
  flex-shrink: 0;
  overflow: visible;
  cursor: crosshair;
}

.spark-svg.is-idle { cursor: default; }

.spark-crosshair {
  stroke: var(--border-strong);
  stroke-width: 1;
  stroke-dasharray: 2 2;
  pointer-events: none;
}

.spark-hover-dot {
  fill: var(--ink-primary);
  stroke: var(--bg-surface);
  stroke-width: 1.4;
  pointer-events: none;
}

.spark-guide {
  stroke: var(--border-subtle);
  stroke-width: 1;
  stroke-dasharray: 2 3;
}

.spark-scale {
  font-family: "SF Mono", "Cascadia Code", Consolas, monospace;
  font-size: 8.5px;
  fill: var(--ink-muted);
  opacity: 0.72;
  text-anchor: end;
}

.spark-area {
  fill: url(#sparkGradActive);
}

.spark-line {
  fill: none;
  stroke: var(--c-gemini);
  stroke-width: 1.85;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.spark-dot {
  fill: var(--c-gemini);
}

.spark-halo {
  fill: none;
  stroke: var(--c-gemini);
  stroke-width: 1.2;
  opacity: 0.55;
  transform-box: fill-box;
  transform-origin: center;
  animation: pulseDot 1.6s ease-in-out infinite;
}

.spark-svg.is-idle .spark-line {
  stroke: var(--border-strong);
  stroke-dasharray: 2 2;
}

.spark-svg.is-idle .spark-area,
.spark-svg.is-idle .spark-dot,
.spark-svg.is-idle .spark-halo,
.spark-svg.is-idle .spark-scale {
  opacity: 0;
}

.spark-svg.is-measured-idle .spark-line {
  stroke: var(--ink-secondary);
  opacity: 0.74;
}

.spark-svg.is-measured-idle .spark-area {
  fill: url(#sparkGradIdle);
}

.spark-svg.is-measured-idle .spark-dot {
  fill: var(--ink-secondary);
  opacity: 0.88;
}

.spark-svg.is-measured-idle .spark-halo {
  opacity: 0;
  animation: none;
}

.speed-badge {
  display: inline-flex;
  align-items: center;
  gap: 4.5px;
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 7.5px;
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
  padding: 10px 18px 11px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-surface-alt);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.mix-bar {
  height: 8px;
  width: 100%;
  border-radius: var(--r-pill);
  background: var(--track-bg);
  box-shadow: var(--shadow-trough);
  display: flex;
  overflow: hidden;
  gap: 2px;
  padding: 1px;
}

.mix-seg {
  height: 100%;
  border-radius: var(--r-pill);
  cursor: pointer;
  transition: opacity 150ms ease, width 300ms cubic-bezier(0.16, 1, 0.3, 1);
}

.mix-seg.seg-cache { background: var(--c-cache-seg); }
.mix-seg.seg-fresh { background: linear-gradient(90deg, var(--c-gemini-deep), var(--c-gemini)); }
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
  gap: 14px;
  flex-wrap: wrap;
}

.mix-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  border-radius: 4px;
  padding: 1px 3px;
  margin: -1px -3px;
  transition: opacity 150ms ease, color 150ms ease;
}

.mix-item em {
  font-style: normal;
  color: var(--ink-secondary);
  font-weight: 600;
}

.telemetry-panel[data-focus="cache"] .mix-seg:not(.seg-cache),
.telemetry-panel[data-focus="fresh"] .mix-seg:not(.seg-fresh),
.telemetry-panel[data-focus="out"]   .mix-seg:not(.seg-out) { opacity: 0.25; }

.telemetry-panel[data-focus="cache"] .mix-item:not([data-seg="cache"]),
.telemetry-panel[data-focus="fresh"] .mix-item:not([data-seg="fresh"]),
.telemetry-panel[data-focus="out"]   .mix-item:not([data-seg="out"]) { opacity: 0.42; }

.telemetry-panel[data-focus="cache"] #subCellCache,
.telemetry-panel[data-focus="fresh"] #subCellInput,
.telemetry-panel[data-focus="out"]   #subCellOutput { background: var(--bg-hover); }

.telemetry-breakdown {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-surface);
}

.sub-cell {
  position: relative;
  padding: 12px 18px 13px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  transition: background-color 140ms ease;
}

.sub-meter {
  position: absolute;
  left: 18px;
  right: 18px;
  bottom: 0;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--track-bg);
  overflow: hidden;
  opacity: 0.85;
}

.sub-meter-fill {
  display: block;
  width: 100%;
  height: 100%;
  transform: translateX(calc(var(--fill, 0%) - 100%));
  transition: transform 320ms cubic-bezier(0.16, 1, 0.3, 1);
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
  font-size: 15.5px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.015em;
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
  left: 9px;
  color: var(--ink-muted);
  pointer-events: none;
}

.ledger-filter {
  height: 28px;
  width: 204px;
  padding: 0 28px 0 27px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--ink-primary);
  font-family: inherit;
  font-size: 11.5px;
  transition: border-color 140ms ease, background-color 140ms ease;
}

.ledger-filter::-webkit-search-cancel-button { display: none; }
.ledger-filter::placeholder { color: var(--ink-muted); }

.filter-kbd {
  position: absolute;
  right: 7px;
  font-family: "SF Mono", "Cascadia Code", Consolas, monospace;
  font-size: 10px;
  font-weight: 600;
  color: var(--ink-muted);
  background: var(--bg-chip);
  border: 1px solid var(--border-subtle);
  border-radius: 4px;
  padding: 0 5px;
  line-height: 17px;
  pointer-events: none;
  transition: opacity 120ms ease;
}

.filter-clear-ico {
  position: absolute;
  right: 5px;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ink-muted);
  display: none;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: color 120ms ease, background-color 120ms ease;
}

.ledger-filter-wrap.has-value .filter-clear-ico { display: inline-flex; }

.ledger-filter:focus + .filter-kbd,
.ledger-filter-wrap.has-value .filter-kbd {
  opacity: 0;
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
  padding: 8px 18px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-surface-alt);
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-muted);
}

.ledger-cols {
  display: grid;
  grid-template-columns: 54px 74px 92px;
  gap: 12px;
  text-align: right;
}

.ledger-body {
  max-height: 280px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.ledger-body::-webkit-scrollbar { width: 5px; }
.ledger-body::-webkit-scrollbar-track { background: transparent; }
.ledger-body::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 3px; }

.sort-btn {
  background: transparent;
  border: 0;
  padding: 2px 3px;
  color: inherit;
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border-radius: 4px;
  transition: color 120ms ease;
}

.sort-btn.is-sorted {
  color: var(--ink-primary);
  font-weight: 600;
}

.ledger-cols .sort-btn { justify-content: flex-end; }

.ledger-entry {
  border-bottom: 1px solid var(--border-subtle);
}

.ledger-entry:last-child { border-bottom: 0; }
.ledger-entry.is-hidden { display: none; }
.ledger-entry.is-current { background: var(--bg-surface-alt); }

.ledger-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 18px;
  font-size: 12px;
  cursor: pointer;
  transition: background-color 120ms ease;
}

.row-chev {
  color: var(--ink-muted);
  opacity: 0.6;
  flex-shrink: 0;
  transition: transform 160ms cubic-bezier(0.16, 1, 0.3, 1), opacity 140ms ease;
}

.ledger-entry.is-expanded .row-chev {
  transform: rotate(90deg);
  opacity: 1;
  color: var(--ink-primary);
}

.ledger-drawer {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 200ms cubic-bezier(0.16, 1, 0.3, 1), opacity 160ms ease;
}

.ledger-entry.is-expanded .ledger-drawer {
  grid-template-rows: 1fr;
  opacity: 1;
}

.ledger-drawer-inner {
  overflow: hidden;
}

.ledger-detail {
  display: grid;
  padding: 10px 18px 12px 36px;
  background: var(--bg-well);
  border-top: 1px dashed var(--border-subtle);
  gap: 7px;
  grid-template-columns: repeat(auto-fit, minmax(94px, 1fr));
}

.det-chip {
  display: flex;
  flex-direction: column;
  gap: 1.5px;
  padding: 5.5px 9px;
  border-radius: var(--r-xs);
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  min-width: 0;
  transition: border-color 140ms ease;
}

.det-k {
  font-size: 9.5px;
  font-weight: 500;
  color: var(--ink-muted);
}

.det-v {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.det-v em {
  font-style: normal;
  font-weight: 500;
  color: var(--c-ok);
  margin-left: 3px;
}

.ledger-id {
  display: flex;
  align-items: center;
  gap: 6.5px;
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

.row-dot.is-active { background: var(--c-ok); }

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
  padding: 1px 6.5px;
  border-radius: var(--r-pill);
  white-space: nowrap;
  flex-shrink: 0;
}

.row-ws {
  font-family: inherit;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ink-secondary);
  background: var(--bg-chip);
  border: 1px solid var(--border-subtle);
  padding: 1px 6.5px;
  border-radius: var(--r-xs);
  max-width: 145px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 130ms ease, color 130ms ease, background-color 130ms ease, transform 120ms ease;
}

.row-ws.is-filtered,
.ws-pill.is-filtered {
  border-color: var(--c-gemini);
  background: var(--c-gemini-well);
  color: var(--c-gemini);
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
  grid-template-columns: 54px 74px 92px;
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
  gap: 3px;
}

.num-tot {
  font-weight: 600;
  color: var(--ink-primary);
  line-height: 1.2;
}

.row-vol-track {
  width: 72px;
  height: 3.5px;
  border-radius: var(--r-pill);
  background: var(--track-bg);
  overflow: hidden;
}

.row-vol-fill {
  display: block;
  height: 100%;
  border-radius: var(--r-pill);
  background: linear-gradient(90deg, var(--c-gemini-deep), var(--c-gemini-soft));
  opacity: 0.78;
}

.row-vol-fill.is-active {
  background: var(--c-ok);
  opacity: 0.85;
}

.ledger-empty,
.ledger-nomatch {
  padding: 18px 16px;
  text-align: center;
  font-size: 12px;
  color: var(--ink-muted);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.clear-filter-btn {
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-primary);
  background: var(--bg-chip);
  border: 1px solid var(--border-subtle);
  border-radius: var(--r-xs);
  padding: 3px 9px;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, transform 120ms ease;
}

.clear-filter-btn:active { transform: scale(0.96); }

/* 7-Day Daily Burn Micro-Histogram Strip */
.burn-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 10px 18px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-surface-alt);
}

.burn-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.burn-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.burn-readout {
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.burn-bars {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  height: 36px;
}

.burn-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  width: 24px;
  cursor: default;
}

.burn-track {
  width: 14px;
  height: 22px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.burn-bar {
  display: block;
  width: 100%;
  border-radius: 3px 3px 1px 1px;
  background: var(--c-cache-seg);
  opacity: 0.72;
  transition: opacity 140ms ease, transform 140ms ease;
}

.burn-bar.is-today {
  background: linear-gradient(180deg, var(--c-gemini-soft), var(--c-gemini-deep));
  opacity: 0.95;
}

.burn-bar.is-zero {
  opacity: 0.25;
}

@media (hover: hover) {
  .burn-col:hover .burn-bar { opacity: 1; transform: scaleY(1.06); transform-origin: bottom; }
  .ws-row.is-clickable:hover { background: var(--bg-hover); }
  .seg-tab:hover:not(.is-active) { color: var(--ink-primary); }
}

.burn-day {
  font-family: "SF Mono", "Cascadia Code", Consolas, monospace;
  font-size: 9px;
  color: var(--ink-muted);
  line-height: 1;
}

.burn-day.is-today {
  color: var(--c-gemini);
  font-weight: 600;
}

/* Segmented Ledger View Tabs (Sessions | Workspaces) */
.ledger-controls {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.seg-tabs {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: var(--r-sm);
  background: var(--bg-surface-alt);
  border: 1px solid var(--border-subtle);
  gap: 2px;
}

.seg-tab {
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-muted);
  background: transparent;
  border: 0;
  border-radius: calc(var(--r-sm) - 2px);
  padding: 3.5px 9px;
  cursor: pointer;
  white-space: nowrap;
  transition: color 130ms ease, background-color 130ms ease;
}

.seg-tab.is-active {
  color: var(--ink-primary);
  background: var(--bg-surface);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  font-weight: 600;
}

.ws-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 18px;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 12px;
  transition: background-color 120ms ease;
}

.ws-row:last-child { border-bottom: 0; }
.ws-row.is-clickable { cursor: pointer; }

.ws-row-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 auto;
  flex-wrap: wrap;
}

.ws-row-name {
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}

.ws-row-meta {
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.tool-btn.is-copied {
  color: var(--c-ok);
  border-color: var(--c-ok);
}

/* Footer */
.footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 11px;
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

.footer-right {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.footer-keys {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 10.5px;
  color: var(--ink-muted);
}

.key-hint {
  display: inline-flex;
  align-items: center;
  gap: 3.5px;
}

.keycap {
  font-family: "SF Mono", "Cascadia Code", Consolas, monospace;
  font-size: 9.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: 0 1px 0 var(--border-strong);
  border-radius: 4px;
  padding: 0 4.5px;
  line-height: 15px;
}

.footer-sync {
  font-variant-numeric: tabular-nums;
  color: var(--ink-secondary);
  font-weight: 500;
}

/* Container-Query & Media-Query Multi-Viewport Adaptation (260px sidebar -> 900px+ wide tab) */
@container cockpit (max-width: 620px) {
  .quota-grid { grid-template-columns: 1fr; }
  .telemetry-primary { grid-template-columns: 1fr; }
  .metric-cell + .metric-cell { border-left: 0; border-top: 1px solid var(--border-subtle); }
  .telemetry-breakdown { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sub-cell:nth-child(odd) { border-left: 0; }
  .sub-cell:nth-child(n+3) { border-top: 1px solid var(--border-subtle); }
  .ledger-cols, .ledger-nums { grid-template-columns: 44px 62px 76px; gap: 6px; }
  .ledger-time, .footer-keys { display: none; }
}

@container cockpit (max-width: 430px) {
  .topbar { flex-direction: column; align-items: stretch; gap: 10px; }
  .toolbar { justify-content: flex-end; }
  .pace-legend { display: none; }
  .quota-card { padding: 15px; }
  .window-pct.is-primary { font-size: 22px; min-width: 50px; }
  .metric-cell, .sub-cell, .mix-strip, .burn-strip { padding-left: 14px; padding-right: 14px; }
  .burn-strip { flex-direction: column; align-items: stretch; gap: 8px; }
  .burn-meta { flex-direction: row; justify-content: space-between; align-items: center; }
  .burn-bars { justify-content: space-between; gap: 4px; width: 100%; }
  .burn-col { flex: 1 1 0; width: auto; min-width: 16px; max-width: 28px; }
  .burn-track { width: 100%; max-width: 14px; }
  .telemetry-head, .ledger-row, .ws-row { padding-left: 14px; padding-right: 14px; }
  .ledger-detail { padding: 9px 14px 11px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ledger-controls { width: 100%; justify-content: space-between; }
  .ledger-filter-wrap { flex: 1 1 140px; }
  .ledger-filter { width: 100%; }
  .ledger-head { display: none; }
  .ledger-row, .ws-row { flex-direction: column; align-items: flex-start; gap: 6px; }
  .ledger-id, .ws-row-main { width: 100%; flex-wrap: wrap; }
  .ledger-nums { width: 100%; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; text-align: left; padding-left: 17px; }
  .num-tot-wrap { align-items: flex-start; }
  .row-vol-track { display: none; }
  .num-col::before { content: attr(data-label) " "; font-size: 10px; color: var(--ink-muted); font-weight: 400; display: block; line-height: 1.2; margin-bottom: 1px; }
  .row-ws { max-width: 120px; }
}

@container cockpit (max-width: 320px) {
  .btn-label { display: none; }
  .tool-btn { padding: 0 8px; }
  .provider-logo { width: 28px; height: 28px; }
  .provider-name { font-size: 13px; }
  .ring-wrap, .ring-svg.ring-lg { width: 34px; height: 34px; }
  .ring-center { font-size: 7.5px; }
  .window-pct.is-primary { font-size: 20px; min-width: 44px; }
  .window-gauge { gap: 7px; }
  .spark-svg { display: none; }
  .telemetry-breakdown { grid-template-columns: 1fr; }
  .sub-cell + .sub-cell { border-left: 0; border-top: 1px solid var(--border-subtle); }
}

@media (max-width: 580px) {
  body { padding: 14px 12px 20px; }
}

@media (prefers-reduced-motion: reduce) {
  .enter-s1, .enter-s2, .enter-s3 { animation: none; }
  .live-dot, .speed-badge.is-streaming .speed-dot, .spark-halo { animation: none; }
  .tool-btn, .bar-fill, .ring-fg, .mix-seg, .ledger-row, .ledger-drawer, .row-chev, .metric-action, .refresh-svg, .mono-copy-btn { transition: none; }
}
</style>
</head>
<body>
<div class="cockpit-shell">
<main class="cockpit">
  <header class="topbar">
    <div class="brand-cluster">
      <span class="app-mark" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
          <path d="M5.5 16.5A8 8 0 1 1 18.5 16.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
          <path d="M8.2 14.4A4.8 4.8 0 0 1 15.8 14.4" stroke="var(--c-gemini)" stroke-width="1.6" stroke-linecap="round"/>
          <path d="M12 13L15.6 8.8" stroke="var(--c-claude)" stroke-width="1.9" stroke-linecap="round"/>
          <circle cx="12" cy="13" r="1.7" fill="currentColor"/>
        </svg>
      </span>
      <div class="title-stack">
        <h1 class="page-title">${escapeHtml(t.title)}</h1>
        <span class="live-indicator" id="liveBadge"><span class="live-dot"></span>${escapeHtml(t.liveTag)}</span>
      </div>
    </div>
    <div class="toolbar">
      <button type="button" class="tool-btn" id="exportReportBtn" onclick="copyReport(this)" title="${escapeHtml(t.btnExportTip)}" aria-label="${escapeHtml(t.btnExport)}">
        <svg id="exportIco" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>
        <span class="btn-label" id="exportBtnLbl">${escapeHtml(t.btnExport)}</span>
      </button>
      <button type="button" class="tool-btn" onclick="toggleLang()" title="${isZh ? 'Switch to English' : '切换中文'}" aria-label="Toggle language">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
        <span class="btn-label">${escapeHtml(t.btnLang)}</span>
      </button>
      <button type="button" class="tool-btn" onclick="openSettings()" title="${escapeHtml(t.btnSettings)}" aria-label="${escapeHtml(t.btnSettings)}">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        <span class="btn-label">${escapeHtml(t.btnSettings)}</span>
      </button>
      <button type="button" class="tool-btn" onclick="refresh()" title="${escapeHtml(t.btnRefresh)} (R)" aria-label="${escapeHtml(t.btnRefresh)}">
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
      <div class="sec-right">
        <span class="pace-legend" title="${escapeHtml(t.paceTip)}"><span class="pace-legend-pin" aria-hidden="true"></span>${escapeHtml(t.paceLegend)}</span>
        <span class="prov-pill" id="dataSourcePill">${escapeHtml(sourceBadge)}</span>
      </div>
    </div>

    <div class="quota-grid">
      <article class="quota-card card-gemini${gStat.tone === 'zero' ? ' is-exhausted' : ''}" id="gQuotaCard">
        <div class="quota-head">
          <div class="provider-id">
            <span class="provider-logo logo-gemini" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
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
                <div class="window-reset-row">
                  <span class="window-reset" id="gWeekReset">${escapeHtml(t.resetTimeG)}</span>
                  <span class="pace-chip ${gPaceChip.cls}" id="gPaceChip" title="${escapeHtml(t.paceTip)}" style="${gPaceChip.show ? '' : 'display:none;'}">${escapeHtml(gPaceChip.text)}</span>
                </div>
              </div>
              <div class="window-gauge">
                <span class="window-pct is-primary${!gUnavail && gW <= 0 ? ' is-zero' : (gUnavail ? ' is-paused' : '')}" id="gWeekVal">${gUnavail ? '--' : (data.gemini.weeklyPercent !== null ? data.gemini.weeklyPercent + '%' : '--')}</span>
                <span class="ring-wrap" aria-hidden="true">
                  <svg class="ring-svg ring-lg" viewBox="0 0 44 44">
                    <circle class="ring-ticks" cx="22" cy="22" r="20.4"/>
                    <circle class="ring-bg" cx="22" cy="22" r="16.5"/>
                    <circle class="ring-fg" id="gWeekRing" cx="22" cy="22" r="16.5" stroke="${gWColor}" stroke-dasharray="${WEEK_RING_CIRC}" stroke-dashoffset="${ringOffset(gUnavail ? 0 : gW, WEEK_RING_CIRC)}"/>
                  </svg>
                  <span class="ring-center${!gUnavail && gW <= 0 ? ' is-zero' : ''}" id="gWeekDialLbl">${gUnavail ? '—' : (gW <= 0 ? '0' : '7D')}</span>
                </span>
              </div>
            </div>
            <div class="bar-track">
              <span class="bar-notches" aria-hidden="true"></span>
              <span class="bar-clip"><span class="bar-fill ${gWFillCls}" id="gWeekBar" style="--fill:${gUnavail ? 0 : gW}%;"></span></span>
              <span class="pace-tick" id="gPaceTick" title="${escapeHtml(t.paceTip)}" style="${!gUnavail && gPace !== null && gPace > 1 && gPace < 99 ? `left:${gPace}%;` : 'display:none;'}"></span>
            </div>
          </div>

          <div class="window-item sprint-bay${g5Locked ? ' is-locked' : ''}" id="g5hItem">
            <div class="window-top">
              <div class="window-labels">
                <span class="window-name">
                  <svg class="sprint-ico" id="g5hIco" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${g5Locked ? '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>' : '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>'}</svg>
                  <span>${escapeHtml(t.fiveLabel)}</span>
                </span>
                <span class="window-reset${!g5Locked && g5 >= 100 ? ' is-full' : (g5Locked ? ' is-locked-txt' : '')}" id="g5hReset">${escapeHtml(t.fiveResetG)}</span>
              </div>
              <div class="window-gauge">
                <span class="window-pct is-secondary${g5Locked ? ' is-paused' : ''}" id="g5hVal">${gUnavail ? '--' : (g5Locked ? escapeHtml(t.pausedLbl) : (data.gemini.fiveHourPercent !== null ? data.gemini.fiveHourPercent + '%' : '--'))}</span>
              </div>
            </div>
            <div class="bar-track is-secondary-bar${g5Locked ? ' is-locked-bar' : ''}" id="g5hTrack">
              <span class="bar-notches" aria-hidden="true"></span>
              <span class="bar-clip"><span class="bar-fill ${g5FillCls}" id="g5hBar" style="--fill:${g5Locked ? 0 : g5}%;"></span></span>
              <span class="pace-tick" id="g5hPaceTick" title="${escapeHtml(t.paceTip)}" style="${!g5Locked && g5Pace !== null && g5Pace > 1 && g5Pace < 99 ? `left:${g5Pace}%;` : 'display:none;'}"></span>
            </div>
          </div>
        </div>
      </article>

      <article class="quota-card card-claude${cStat.tone === 'zero' ? ' is-exhausted' : ''}" id="cQuotaCard">
        <div class="quota-head">
          <div class="provider-id">
            <span class="provider-logo logo-claude" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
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
                <div class="window-reset-row">
                  <span class="window-reset" id="cWeekReset">${escapeHtml(t.resetTimeC)}</span>
                  <span class="pace-chip ${cPaceChip.cls}" id="cPaceChip" title="${escapeHtml(t.paceTip)}" style="${cPaceChip.show ? '' : 'display:none;'}">${escapeHtml(cPaceChip.text)}</span>
                </div>
              </div>
              <div class="window-gauge">
                <span class="window-pct is-primary${!cUnavail && cW <= 0 ? ' is-zero' : (cUnavail ? ' is-paused' : '')}" id="cWeekVal">${cUnavail ? '--' : (data.claude.weeklyPercent !== null ? data.claude.weeklyPercent + '%' : '--')}</span>
                <span class="ring-wrap" aria-hidden="true">
                  <svg class="ring-svg ring-lg" viewBox="0 0 44 44">
                    <circle class="ring-ticks" cx="22" cy="22" r="20.4"/>
                    <circle class="ring-bg" cx="22" cy="22" r="16.5"/>
                    <circle class="ring-fg" id="cWeekRing" cx="22" cy="22" r="16.5" stroke="${cWColor}" stroke-dasharray="${WEEK_RING_CIRC}" stroke-dashoffset="${ringOffset(cUnavail ? 0 : cW, WEEK_RING_CIRC)}"/>
                  </svg>
                  <span class="ring-center${!cUnavail && cW <= 0 ? ' is-zero' : ''}" id="cWeekDialLbl">${cUnavail ? '—' : (cW <= 0 ? '0' : '7D')}</span>
                </span>
              </div>
            </div>
            <div class="bar-track">
              <span class="bar-notches" aria-hidden="true"></span>
              <span class="bar-clip"><span class="bar-fill ${cWFillCls}" id="cWeekBar" style="--fill:${cUnavail ? 0 : cW}%;"></span></span>
              <span class="pace-tick" id="cPaceTick" title="${escapeHtml(t.paceTip)}" style="${!cUnavail && cPace !== null && cPace > 1 && cPace < 99 ? `left:${cPace}%;` : 'display:none;'}"></span>
            </div>
          </div>

          <div class="window-item sprint-bay${c5Locked ? ' is-locked' : ''}" id="c5hItem">
            <div class="window-top">
              <div class="window-labels">
                <span class="window-name">
                  <svg class="sprint-ico" id="c5hIco" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${c5Locked ? '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>' : '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>'}</svg>
                  <span>${escapeHtml(t.fiveLabel)}</span>
                </span>
                <span class="window-reset${!c5Locked && c5 >= 100 ? ' is-full' : (c5Locked ? ' is-locked-txt' : '')}" id="c5hReset">${escapeHtml(t.fiveResetC)}</span>
              </div>
              <div class="window-gauge">
                <span class="window-pct is-secondary${c5Locked ? ' is-paused' : ''}" id="c5hVal">${cUnavail ? '--' : (c5Locked ? escapeHtml(t.pausedLbl) : (data.claude.fiveHourPercent !== null ? data.claude.fiveHourPercent + '%' : '--'))}</span>
              </div>
            </div>
            <div class="bar-track is-secondary-bar${c5Locked ? ' is-locked-bar' : ''}" id="c5hTrack">
              <span class="bar-notches" aria-hidden="true"></span>
              <span class="bar-clip"><span class="bar-fill ${c5FillCls}" id="c5hBar" style="--fill:${c5Locked ? 0 : c5}%;"></span></span>
              <span class="pace-tick" id="c5hPaceTick" title="${escapeHtml(t.paceTip)}" style="${!c5Locked && c5Pace !== null && c5Pace > 1 && c5Pace < 99 ? `left:${c5Pace}%;` : 'display:none;'}"></span>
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

    <div class="telemetry-panel" id="telemetryPanel">
      <div class="telemetry-head">
        <div class="session-tag">
          <span class="row-dot is-active"></span>
          <span>${escapeHtml(t.activePillLbl)}</span>
          <button type="button" class="ws-pill" id="activeWsPill" data-ws="${escapeHtml(tokens.activeWorkspace || '')}" onclick="filterByWorkspace(this.dataset.ws)" title="${escapeHtml(t.wsFilterTip)}" style="${tokens.activeWorkspace ? '' : 'display:none;'}">${escapeHtml(tokens.activeWorkspace)}</button>
          <button type="button" class="mono-copy-btn session-id-pill" id="activeSessionBtn" data-cid="${escapeHtml(tokens.activeConvId)}" onclick="copyCid(this.getAttribute('data-cid'), this)" title="${escapeHtml(t.copyTip)} (${escapeHtml(tokens.activeConvId)})">
            <span class="mono-id" id="activeSessionPill">${escapeHtml(tokens.activeConvShort)}</span>
            <svg class="copy-ico" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </button>
          <span class="ctx-pill${ctxToneClass}" id="activeCtxPill" title="${escapeHtml(t.ctxLabel)}: ${escapeHtml(tokens.activeContextExact)} / 512K (${ctxPct}%)" style="${tokens.activeContextNum > 0 ? '' : 'display:none;'}">
            <span id="activeCtxTxt">${escapeHtml(t.ctxLabel)} ${escapeHtml(tokens.activeContextFormatted)}</span>
            <span class="ctx-mini-track" aria-hidden="true"><span class="ctx-mini-fill" id="activeCtxBar" style="width:${ctxPct}%;"></span></span>
          </span>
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
            <svg id="speedSparkSvg" class="spark-svg${speed.isStreaming ? '' : (hasMeasuredIdleSpark ? ' is-measured-idle' : ' is-idle')}" viewBox="0 0 112 36" onmousemove="scrubSpark(event)" onmouseleave="unscrubSpark()" aria-hidden="true">
              <defs>
                <linearGradient id="sparkGradActive" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="var(--c-gemini)" stop-opacity="0.30"/>
                  <stop offset="100%" stop-color="var(--c-gemini)" stop-opacity="0"/>
                </linearGradient>
                <linearGradient id="sparkGradIdle" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="var(--ink-secondary)" stop-opacity="0.18"/>
                  <stop offset="100%" stop-color="var(--ink-secondary)" stop-opacity="0"/>
                </linearGradient>
              </defs>
              <line class="spark-guide" x1="0" y1="13" x2="112" y2="13"/>
              <line class="spark-guide" x1="0" y1="23" x2="112" y2="23"/>
              <line class="spark-guide" x1="0" y1="33" x2="112" y2="33"/>
              <text id="speedSparkPeak" class="spark-scale" x="112" y="8.5">${escapeHtml(spark.peakLabel)}</text>
              <path id="speedSparkArea" class="spark-area" d="${spark.area}"/>
              <path id="speedSparkLine" class="spark-line" d="${spark.line}"/>
              <line id="sparkCrosshair" class="spark-crosshair" x1="0" y1="12" x2="0" y2="34" opacity="0"/>
              <circle id="speedSparkHalo" class="spark-halo" cx="${spark.lastX}" cy="${spark.lastY}" r="5"/>
              <circle id="speedSparkDot" class="spark-dot" cx="${spark.lastX}" cy="${spark.lastY}" r="2.4"/>
              <circle id="sparkHoverDot" class="spark-hover-dot" cx="${spark.lastX}" cy="${spark.lastY}" r="3" opacity="0"/>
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

      <div class="mix-strip" onmouseleave="focusMixSeg('')">
        <div class="mix-bar">
          <span class="mix-seg seg-cache" id="mixSegCache" data-seg="cache" onmouseenter="focusMixSeg('cache')" style="width:${mix.cachePct}%;"></span>
          <span class="mix-seg seg-fresh" id="mixSegFresh" data-seg="fresh" onmouseenter="focusMixSeg('fresh')" style="width:${mix.freshPct}%;"></span>
          <span class="mix-seg seg-out"   id="mixSegOut"   data-seg="out"   onmouseenter="focusMixSeg('out')"   style="width:${mix.outPct}%;"></span>
        </div>
        <div class="mix-legend">
          <div class="mix-items">
            <span class="mix-item" data-seg="cache" onmouseenter="focusMixSeg('cache')"><span class="swatch" style="background:var(--c-cache-seg);"></span>${escapeHtml(t.mixCacheLbl)} <em id="mixPctCache">${escapeHtml(mix.rawCache)}</em></span>
            <span class="mix-item" data-seg="fresh" onmouseenter="focusMixSeg('fresh')"><span class="swatch" style="background:var(--c-gemini);"></span>${escapeHtml(t.mixFreshLbl)} <em id="mixPctFresh">${escapeHtml(mix.rawFresh)}</em></span>
            <span class="mix-item" data-seg="out"   onmouseenter="focusMixSeg('out')"><span class="swatch" style="background:var(--c-ok);"></span>${escapeHtml(t.mixOutLbl)} <em id="mixPctOut">${escapeHtml(mix.rawOut)}</em></span>
          </div>
          <span id="mixRatioLabel">${escapeHtml(tokens.activeCachedPercent)} KV-Cache</span>
        </div>
      </div>

      <div class="telemetry-breakdown">
        <button type="button" class="sub-cell metric-action" id="subCellInput" onclick="togglePrecision()" title="${escapeHtml(t.inTip)}">
          <span class="sub-label"><span class="swatch" style="background:var(--c-gemini);"></span>${escapeHtml(t.inTitle)}</span>
          <span id="liveInputVal" class="sub-value token-val" data-compact="${escapeHtml(tokens.activeInputFormatted)}" data-exact="${escapeHtml(tokens.activeInputExact)}">${escapeHtml(tokens.activeInputFormatted)}</span>
          <span class="sub-hint" id="liveInSubHint">${escapeHtml(t.inSubHint)}</span>
        </button>
        <button type="button" class="sub-cell metric-action" id="subCellCache" onclick="togglePrecision()" title="${escapeHtml(t.cacheTip)}">
          <span class="sub-label"><span class="swatch" style="background:var(--c-cache-seg);"></span>${escapeHtml(t.cacheTitle)}</span>
          <span id="liveCacheVal" class="sub-value token-val" data-compact="${escapeHtml(tokens.activeCachedFormatted)}" data-exact="${escapeHtml(tokens.activeCachedExact)}">${escapeHtml(tokens.activeCachedFormatted)}</span>
          <span class="sub-hint" id="liveCacheHint">${escapeHtml(t.cacheHint)}</span>
          <span class="sub-meter" aria-hidden="true"><span class="sub-meter-fill" id="cacheHitMeter" style="--fill:${cacheHitMeterPct}%;background:var(--c-cache-seg);"></span></span>
        </button>
        <button type="button" class="sub-cell metric-action" id="subCellOutput" onclick="togglePrecision()" title="${escapeHtml(t.outTip)}">
          <span class="sub-label"><span class="swatch" style="background:var(--c-ok);"></span>${escapeHtml(t.outTitle)}</span>
          <span id="liveOutputVal" class="sub-value token-val" data-compact="${escapeHtml(tokens.activeOutputFormatted)}" data-exact="${escapeHtml(tokens.activeOutputExact)}">${escapeHtml(tokens.activeOutputFormatted)}</span>
          <span class="sub-hint" id="liveOutSubHint">${escapeHtml(t.outSubHint)}</span>
          <span class="sub-meter" aria-hidden="true"><span class="sub-meter-fill" id="thoughtMeter" style="--fill:${thoughtMeterPct}%;background:var(--c-ok);"></span></span>
        </button>
        <div class="sub-cell">
          <span class="sub-label"><span class="swatch" style="background:var(--c-claude);"></span>${escapeHtml(t.reqTitle)}</span>
          <span id="liveReqVal" class="sub-value">${tokens.activeRequests} ${escapeHtml(t.unitTimes)}</span>
          <span class="sub-hint" id="liveReqHint">${escapeHtml(t.reqHint)}</span>
        </div>
      </div>

      <div class="burn-strip" id="dailyBurnStrip" onmouseleave="resetBurnReadout()" style="${burnArr.length === 7 ? '' : 'display:none;'}">
        <div class="burn-meta">
          <span class="burn-title">${escapeHtml(t.burnTitle)}</span>
          <span class="burn-readout" id="burnReadout" data-default="${escapeHtml(burnDefaultText)}">${escapeHtml(burnDefaultText)}</span>
        </div>
        <div class="burn-bars" id="dailyBurnBars">${burnBarsHtml}</div>
      </div>
    </div>
  </section>

  <section class="enter-s3" aria-label="${escapeHtml(t.historyTitle)}">
    <div class="sec-bar">
      <div class="sec-heading">
        <h2 class="sec-title">${escapeHtml(t.historyTitle)}</h2>
        <span class="sec-meta" id="ledgerCountMeta">${escapeHtml(t.historyCount)}</span>
      </div>
      <div class="ledger-controls">
        <div class="seg-tabs" role="tablist" aria-label="Ledger view">
          <button type="button" class="seg-tab is-active" id="tabBtnSessions" role="tab" aria-selected="true" onclick="switchLedgerTab('sessions')">${escapeHtml(t.tabSessions)}</button>
          <button type="button" class="seg-tab" id="tabBtnWorkspaces" role="tab" aria-selected="false" onclick="switchLedgerTab('workspaces')">${escapeHtml(t.tabWorkspaces)}</button>
        </div>
        <div class="ledger-filter-wrap" id="ledgerFilterWrap">
          <svg class="ledger-filter-ico" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input type="search" id="ledgerFilterInput" class="ledger-filter" placeholder="${escapeHtml(t.filterPh)}" oninput="applyLedgerFilter()" aria-label="${escapeHtml(t.filterPh)}"/>
          <kbd class="filter-kbd" aria-hidden="true">/</kbd>
          <button type="button" class="filter-clear-ico" id="filterClearBtn" onclick="clearLedgerFilter()" aria-label="${escapeHtml(t.clearFilterTxt)}" title="${escapeHtml(t.clearFilterTxt)}">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      </div>
    </div>

    <div class="ledger-panel">
      <div class="ledger-head" id="sessionsLedgerHead">
        <button type="button" class="sort-btn is-sorted" data-sort="mtime" onclick="sortLedger('mtime', this)"><span>${escapeHtml(t.colSession)}</span><span class="sort-arrow">↓</span></button>
        <div class="ledger-cols">
          <button type="button" class="sort-btn" data-sort="turns" onclick="sortLedger('turns', this)"><span>${escapeHtml(t.colTurns)}</span><span class="sort-arrow"></span></button>
          <button type="button" class="sort-btn" data-sort="out" onclick="sortLedger('out', this)"><span>${escapeHtml(t.colOut)}</span><span class="sort-arrow"></span></button>
          <button type="button" class="sort-btn" data-sort="tot" onclick="sortLedger('tot', this)"><span>${escapeHtml(t.colTotal)}</span><span class="sort-arrow"></span></button>
        </div>
      </div>
      <div class="ledger-head" id="workspacesLedgerHead" style="display:none;">
        <span>${escapeHtml(t.colWsSessions)}</span>
        <div class="ledger-cols">
          <span>${escapeHtml(t.colTurns)}</span>
          <span>${escapeHtml(t.colOut)}</span>
          <span>${escapeHtml(t.colTotal)}</span>
        </div>
      </div>
      <div class="ledger-body" id="sessionLedgerBody">
        ${realHistoryHtml || emptyLedgerHtml}
        ${noMatchHtml}
      </div>
      <div class="ledger-body" id="workspaceLedgerBody" style="display:none;">
        ${wsRowsHtml || emptyLedgerHtml}
      </div>
    </div>
  </section>

  <footer class="footer">
    <span class="footer-left">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
      <span>${escapeHtml(t.footerSafe)}</span>
    </span>
    <span class="footer-right">
      <span class="footer-keys">
        <span class="key-hint"><kbd class="keycap">R</kbd>${escapeHtml(t.footerKeyR)}</span>
        <span class="key-hint"><kbd class="keycap">/</kbd>${escapeHtml(t.footerKeyF)}</span>
        <span class="key-hint"><kbd class="keycap">E</kbd>${escapeHtml(t.footerKeyE)}</span>
        <span class="key-hint"><kbd class="keycap">C</kbd>${escapeHtml(t.footerKeyC)}</span>
      </span>
      <span id="liveSyncFooter" class="footer-sync">${escapeHtml(t.footerSync)}: ${escapeHtml(data.lastSyncTime)}</span>
    </span>
  </footer>
</main>
</div>

<script>
const vscode = acquireVsCodeApi();
const isZh = "${isZh}" === "true";
const WEEK_CIRC = ${WEEK_RING_CIRC};
const COPY_SVG = '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>';
const CHECK_SVG = '<polyline points="20 6 9 17 4 12"/>';
const CHEV_SVG = '<polyline points="9 18 15 12 9 6"/>';
const BOLT_SVG = '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>';
const LOCK_SVG = '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>';
let isExact = false;
let lastLedgerSig = '';
let lastWsSig = '';
let lastBurnSig = '';
let ledgerMode = 'sessions';
let ledgerSortKey = 'mtime';
let ledgerSortDir = -1;
let totalLedgerCount = ${tokens.globalConvsCount || 0};
let latestWsSummary = ${JSON.stringify(wsSummaryArr.slice(0, 8))};
let latestDailyBurn = ${JSON.stringify(burnArr)};
let sparkRawValues = ${JSON.stringify(Array.isArray(sparkSource) ? sparkSource.map(v => Number(v) || 0) : [])};
let sparkCoordsCache = [];
let sparkDefaultPeak = ${JSON.stringify(spark.peakLabel || '')};
const expandedCids = new Set();
try {
  isExact = localStorage.getItem('ag_cockpit_exact_mode') === 'true';
} catch (_) { /* Explicit safe fallback: non-blocking */ }

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function compactChip(name, brandPrefix, idx) {
  let s = String(name || '').replace(/\\s*\\(Thinking\\)\\s*/i, '').trim();
  if (idx > 0 && brandPrefix) {
    s = s.replace(new RegExp('^' + brandPrefix + '\\\\s+', 'i'), '');
  }
  return s;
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

function toggleLedgerRow(rowEl, evt) {
  if (evt && evt.target && evt.target.closest && evt.target.closest('button')) return;
  const entry = rowEl && rowEl.closest ? rowEl.closest('.ledger-entry') : null;
  if (!entry) return;
  const cid = entry.getAttribute('data-cid') || '';
  const nowExp = entry.classList.toggle('is-expanded');
  if (rowEl && rowEl.setAttribute) rowEl.setAttribute('aria-expanded', nowExp ? 'true' : 'false');
  if (cid) {
    if (nowExp) expandedCids.add(cid);
    else expandedCids.delete(cid);
  }
}

function onLedgerRowKey(rowEl, evt) {
  if (!evt) return;
  if (evt.key === 'Enter' || evt.key === ' ') {
    if (evt.target && evt.target.closest && evt.target.closest('button')) return;
    evt.preventDefault();
    toggleLedgerRow(rowEl, evt);
  }
}

function applyLedgerSortDom() {
  const bodyEl = document.getElementById('sessionLedgerBody');
  if (!bodyEl) return;
  const entries = Array.from(bodyEl.querySelectorAll('.ledger-entry'));
  if (entries.length <= 1) return;
  const noMatch = document.getElementById('ledgerNoMatch');
  const attr = 'data-' + ledgerSortKey;
  entries.sort((a, b) => {
    const va = Number(a.getAttribute(attr)) || 0;
    const vb = Number(b.getAttribute(attr)) || 0;
    return (va - vb) * ledgerSortDir;
  });
  entries.forEach(el => bodyEl.appendChild(el));
  if (noMatch) bodyEl.appendChild(noMatch);
}

function sortLedger(key, btnEl) {
  if (ledgerSortKey === key) {
    ledgerSortDir = -ledgerSortDir;
  } else {
    ledgerSortKey = key;
    ledgerSortDir = -1;
  }
  document.querySelectorAll('.ledger-head .sort-btn').forEach(b => {
    const isMe = b === btnEl;
    b.classList.toggle('is-sorted', isMe);
    const arrow = b.querySelector('.sort-arrow');
    if (arrow) arrow.innerText = isMe ? (ledgerSortDir < 0 ? '↓' : '↑') : '';
  });
  applyLedgerSortDom();
}

function applyLedgerFilter() {
  const inp = document.getElementById('ledgerFilterInput');
  const wrap = document.getElementById('ledgerFilterWrap');
  const q = inp ? String(inp.value || '').trim().toLowerCase() : '';
  if (wrap) wrap.classList.toggle('has-value', Boolean(q));
  const entries = document.querySelectorAll('#sessionLedgerBody .ledger-entry');
  let shown = 0;
  entries.forEach(entry => {
    const key = String(entry.getAttribute('data-search') || '');
    const hide = Boolean(q && !key.includes(q));
    entry.classList.toggle('is-hidden', hide);
    if (!hide) shown++;
  });
  const noMatch = document.getElementById('ledgerNoMatch');
  if (noMatch) {
    noMatch.style.display = (q && entries.length > 0 && shown === 0) ? '' : 'none';
  }
  const countMeta = document.getElementById('ledgerCountMeta');
  if (countMeta) {
    if (ledgerMode === 'workspaces') {
      const wsCnt = Array.isArray(latestWsSummary) ? latestWsSummary.length : 0;
      countMeta.innerText = isZh ? (wsCnt + ' 个项目 · 点击筛选会话') : (wsCnt + ' workspaces · Click to filter');
    } else if (q) {
      countMeta.innerText = isZh ? ('匹配 ' + shown + ' / ' + totalLedgerCount + ' 个会话') : ('Showing ' + shown + ' / ' + totalLedgerCount + ' sessions');
    } else {
      countMeta.innerText = isZh ? (totalLedgerCount + ' 个会话 · 点击展开明细') : (totalLedgerCount + ' sessions · Click row to inspect');
    }
  }
  document.querySelectorAll('.row-ws, .ws-pill').forEach(el => {
    const wsVal = String(el.getAttribute('data-ws') || '').toLowerCase();
    el.classList.toggle('is-filtered', Boolean(q && wsVal && wsVal === q));
  });
}

function clearLedgerFilter() {
  const inp = document.getElementById('ledgerFilterInput');
  if (inp) {
    inp.value = '';
    applyLedgerFilter();
    inp.focus();
  }
}

function filterByWorkspace(ws) {
  const inp = document.getElementById('ledgerFilterInput');
  if (!inp || !ws) return;
  if (ledgerMode !== 'sessions') switchLedgerTab('sessions');
  const cur = String(inp.value || '').trim().toLowerCase();
  const target = String(ws).trim();
  inp.value = (cur === target.toLowerCase()) ? '' : target;
  applyLedgerFilter();
}

function switchLedgerTab(mode) {
  ledgerMode = mode === 'workspaces' ? 'workspaces' : 'sessions';
  const isWs = ledgerMode === 'workspaces';
  const sBtn = document.getElementById('tabBtnSessions');
  const wBtn = document.getElementById('tabBtnWorkspaces');
  const sHead = document.getElementById('sessionsLedgerHead');
  const wHead = document.getElementById('workspacesLedgerHead');
  const sBody = document.getElementById('sessionLedgerBody');
  const wBody = document.getElementById('workspaceLedgerBody');
  const fWrap = document.getElementById('ledgerFilterWrap');
  if (sBtn) { sBtn.classList.toggle('is-active', !isWs); sBtn.setAttribute('aria-selected', !isWs ? 'true' : 'false'); }
  if (wBtn) { wBtn.classList.toggle('is-active', isWs); wBtn.setAttribute('aria-selected', isWs ? 'true' : 'false'); }
  if (sHead) sHead.style.display = isWs ? 'none' : '';
  if (wHead) wHead.style.display = isWs ? '' : 'none';
  if (sBody) sBody.style.display = isWs ? 'none' : '';
  if (wBody) wBody.style.display = isWs ? '' : 'none';
  if (fWrap) fWrap.style.display = isWs ? 'none' : '';
  applyLedgerFilter();
}

function jumpWorkspaceToSessions(ws) {
  if (!ws) return;
  switchLedgerTab('sessions');
  const inp = document.getElementById('ledgerFilterInput');
  if (inp) {
    inp.value = ws;
    applyLedgerFilter();
  }
}

function hoverBurnDay(tip) {
  const el = document.getElementById('burnReadout');
  if (el && tip) el.innerText = tip;
}

function resetBurnReadout() {
  const el = document.getElementById('burnReadout');
  if (el) el.innerText = el.getAttribute('data-default') || '';
}

function copyReport(btnEl) {
  const txt = (id) => { const e = document.getElementById(id); return e ? String(e.innerText || '').trim() : '--'; };
  const bt = String.fromCharCode(96);
  const lines = [
    isZh ? '# Antigravity 本地配额与物理遥测摘要' : '# Antigravity Local Quota & Telemetry Report',
    '',
    '- **Google Gemini**: 7d ' + bt + txt('gWeekVal') + bt + ' (' + txt('gWeekReset') + ') · 5h ' + bt + txt('g5hVal') + bt + ' (' + txt('g5hReset') + ')',
    '- **Anthropic Claude**: 7d ' + bt + txt('cWeekVal') + bt + ' (' + txt('cWeekReset') + ') · 5h ' + bt + txt('c5hVal') + bt + ' (' + txt('c5hReset') + ')',
    '- **' + (isZh ? '当前会话' : 'Active Session') + '**: ' + bt + txt('liveActiveTotal') + bt + ' (' + txt('mixRatioLabel') + ', ' + (isZh ? '输出 ' : 'Out ') + txt('liveOutputVal') + ', ' + txt('liveReqVal') + ')',
    '- **' + (isZh ? '本机全局累计' : 'Machine Global') + '**: ' + bt + txt('liveGlobalTotal') + bt + ' (' + txt('liveGlobalSub') + ')',
    '- **' + (isZh ? '流速' : 'Velocity') + '**: ' + txt('heroSpeedSub')
  ];
  if (Array.isArray(latestWsSummary) && latestWsSummary.length > 0) {
    lines.push('', isZh ? '## 项目消耗 Top' : '## Top Workspaces');
    latestWsSummary.slice(0, 5).forEach(w => {
      const name = w.isUnassigned ? (isZh ? '未关联工作区' : 'Unassigned') : w.workspace;
      lines.push('- ' + bt + name + bt + ': **' + w.totalFormatted + '** (' + w.sessions + (isZh ? ' 会话' : ' sessions') + ', ' + w.cacheHitPct + ' KV-Cache)');
    });
  }
  if (Array.isArray(latestDailyBurn) && latestDailyBurn.length === 7) {
    lines.push('', (isZh ? '## 7 天每日吞吐: ' : '## 7-Day Daily Burn: ') + latestDailyBurn.map(d => d.label + ' ' + bt + d.totalFormatted + bt).join(' · '));
  }
  const md = lines.join('\\n');
  vscode.postMessage({ command: 'copyText', text: md });
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(md);
  } catch (_) { /* Host clipboard handles fallback */ }
  const b = btnEl || document.getElementById('exportReportBtn');
  if (b) {
    b.classList.add('is-copied');
    const lbl = document.getElementById('exportBtnLbl');
    const orig = lbl ? (b.getAttribute('data-orig') || lbl.innerText) : '';
    if (lbl && !b.getAttribute('data-orig')) b.setAttribute('data-orig', orig);
    if (lbl) lbl.innerText = isZh ? '已复制' : 'Copied';
    clearTimeout(b._expTimer);
    b._expTimer = setTimeout(() => {
      b.classList.remove('is-copied');
      if (lbl && b.getAttribute('data-orig')) lbl.innerText = b.getAttribute('data-orig');
    }, 1500);
  }
}

function focusMixSeg(seg) {
  const panel = document.getElementById('telemetryPanel');
  if (!panel) return;
  if (seg) panel.setAttribute('data-focus', seg);
  else panel.removeAttribute('data-focus');
}

function scrubSpark(evt) {
  const svg = document.getElementById('speedSparkSvg');
  if (!svg || svg.classList.contains('is-idle') || !sparkCoordsCache.length) return;
  const rect = svg.getBoundingClientRect();
  if (!rect || rect.width <= 0) return;
  const ratio = Math.max(0, Math.min(1, (evt.clientX - rect.left) / rect.width));
  const idx = Math.round(ratio * (sparkCoordsCache.length - 1));
  const pt = sparkCoordsCache[idx];
  const val = sparkRawValues[idx] || 0;
  if (!pt) return;
  const ch = document.getElementById('sparkCrosshair');
  const hd = document.getElementById('sparkHoverDot');
  const pk = document.getElementById('speedSparkPeak');
  if (ch) { ch.setAttribute('x1', pt.x); ch.setAttribute('x2', pt.x); ch.setAttribute('opacity', '1'); }
  if (hd) { hd.setAttribute('cx', pt.x); hd.setAttribute('cy', pt.y); hd.setAttribute('opacity', '1'); }
  if (pk) pk.textContent = '#' + (idx + 1) + ' · ' + Math.round(val) + ' t/s';
}

function unscrubSpark() {
  const ch = document.getElementById('sparkCrosshair');
  const hd = document.getElementById('sparkHoverDot');
  const pk = document.getElementById('speedSparkPeak');
  if (ch) ch.setAttribute('opacity', '0');
  if (hd) hd.setAttribute('opacity', '0');
  if (pk) pk.textContent = sparkDefaultPeak;
}

document.addEventListener('keydown', e => {
  const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
  const isTyping = tag === 'input' || tag === 'textarea';
  if (e.key === 'Escape' && isTyping) {
    e.target.value = '';
    applyLedgerFilter();
    e.target.blur();
    return;
  }
  if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '/') {
    e.preventDefault();
    if (ledgerMode !== 'sessions') switchLedgerTab('sessions');
    const inp = document.getElementById('ledgerFilterInput');
    if (inp) inp.focus();
  } else if (e.key === 'r' || e.key === 'R') {
    refresh();
  } else if (e.key === 'e' || e.key === 'E') {
    togglePrecision();
  } else if (e.key === 'c' || e.key === 'C') {
    copyReport();
  }
});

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

function computeOffset(pct, circ) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  return (circ * (1 - clamped / 100)).toFixed(2);
}

function calcSparkPoints(history) {
  const W = 112, H = 36;
  const arr = Array.isArray(history) && history.length >= 2 ? history : new Array(20).fill(0);
  const rawPeak = Math.max(0, ...arr);
  const maxVal = Math.max(60, rawPeak);
  const stepX = W / (arr.length - 1);
  const coords = arr.map((v, i) => ({
    x: Number((i * stepX).toFixed(1)),
    y: Number((H - 3.5 - (Math.max(0, v) / maxVal) * (H - 17)).toFixed(1))
  }));
  let line = 'M ' + coords[0].x + ',' + coords[0].y;
  for (let i = 1; i < coords.length - 1; i++) {
    const mx = Number(((coords[i].x + coords[i + 1].x) / 2).toFixed(1));
    const my = Number(((coords[i].y + coords[i + 1].y) / 2).toFixed(1));
    line += ' Q ' + coords[i].x + ',' + coords[i].y + ' ' + mx + ',' + my;
  }
  const last = coords[coords.length - 1] || { x: W, y: H - 3.5 };
  if (coords.length >= 2) line += ' L ' + last.x + ',' + last.y;
  return { line, area: line + ' L ' + W + ',' + H + ' L 0,' + H + ' Z', lastX: last.x, lastY: last.y, peakLabel: rawPeak > 0 ? (Math.round(rawPeak) + ' t/s') : '', coords, rawValues: arr };
}

(function initSparkCache() {
  const initPts = calcSparkPoints(sparkRawValues);
  sparkCoordsCache = initPts.coords;
  sparkRawValues = initPts.rawValues;
  sparkDefaultPeak = initPts.peakLabel;
})();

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
        wsPill.setAttribute('data-ws', tok.activeWorkspace);
        wsPill.style.display = '';
      } else {
        wsPill.setAttribute('data-ws', '');
        wsPill.style.display = 'none';
      }
    }

    const cacheMeter = document.getElementById('cacheHitMeter');
    if (cacheMeter) {
      const cRatio = tok.activeInputNum > 0 ? Math.max(0, Math.min(100, Math.round((tok.activeCachedNum / tok.activeInputNum) * 100))) : 0;
      cacheMeter.style.setProperty('--fill', cRatio + '%');
    }
    const thoughtMeter = document.getElementById('thoughtMeter');
    if (thoughtMeter) {
      const tRatio = tok.activeOutputNum > 0 ? Math.max(0, Math.min(100, Math.round((tok.activeThoughtNum / tok.activeOutputNum) * 100))) : 0;
      thoughtMeter.style.setProperty('--fill', tRatio + '%');
    }

    const ctxPill = document.getElementById('activeCtxPill');
    const ctxTxt = document.getElementById('activeCtxTxt');
    const ctxBar = document.getElementById('activeCtxBar');
    if (ctxPill) {
      if (tok.activeContextNum > 0) {
        const cPct = Math.min(100, Math.round((tok.activeContextNum / 512000) * 100));
        ctxPill.className = 'ctx-pill' + (cPct >= 90 ? ' ctx-crit' : (cPct >= 75 ? ' ctx-warn' : ''));
        ctxPill.title = (isZh ? '上下文: ' : 'Context: ') + (tok.activeContextExact || '') + ' / 512K (' + cPct + '%)';
        if (ctxTxt) ctxTxt.innerText = (isZh ? '上下文 ' : 'Context ') + tok.activeContextFormatted;
        if (ctxBar) ctxBar.style.width = cPct + '%';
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

    const totN = Math.max(1, Number(tok.activeTotalNum) || 0);
    const cacheN = Math.max(0, Number(tok.activeCachedNum) || 0);
    const outN = Math.max(0, Number(tok.activeOutputNum) || 0);
    const freshN = Math.max(0, (Number(tok.activeInputNum) || 0) - cacheN);
    let oPct = outN > 0 ? Math.max(2.6, (outN / totN) * 100) : 0;
    let fPct = freshN > 0 ? Math.max(3.4, (freshN / totN) * 100) : 0;
    let cPct = Math.max(0, 100 - oPct - fPct);
    const segC = document.getElementById('mixSegCache');
    const segF = document.getElementById('mixSegFresh');
    const segO = document.getElementById('mixSegOut');
    const pctC = document.getElementById('mixPctCache');
    const pctF = document.getElementById('mixPctFresh');
    const pctO = document.getElementById('mixPctOut');
    const mixLbl = document.getElementById('mixRatioLabel');
    if (segC) segC.style.width = cPct.toFixed(1) + '%';
    if (segF) segF.style.width = fPct.toFixed(1) + '%';
    if (segO) segO.style.width = oPct.toFixed(1) + '%';
    if (pctC) pctC.innerText = ((cacheN / totN) * 100).toFixed(1) + '%';
    if (pctF) pctF.innerText = ((freshN / totN) * 100).toFixed(1) + '%';
    if (pctO) pctO.innerText = ((outN / totN) * 100).toFixed(1) + '%';
    if (mixLbl && tok.activeCachedPercent) mixLbl.innerText = tok.activeCachedPercent + ' KV-Cache';

    const globSub = document.getElementById('liveGlobalSub');
    if (globSub) globSub.innerText = isZh ? ('共 ' + tok.globalConvsCount + ' 个本地会话') : ('Across ' + tok.globalConvsCount + ' sessions');
    totalLedgerCount = tok.globalConvsCount || 0;

    if (Array.isArray(tok.conversationsList)) {
      const ledgerSig = tok.conversationsList.map(r => r.cid + ':' + r.isActive + ':' + r.msgs + ':' + r.totalNum + ':' + (r.workspace || '') + ':' + (r.avgTps || 0)).join('|');
      if (ledgerSig !== lastLedgerSig) {
        lastLedgerSig = ledgerSig;
        const bodyEl = document.getElementById('sessionLedgerBody');
        if (bodyEl) {
          const colT = isZh ? '轮次' : 'Turns';
          const colO = isZh ? '输出' : 'Output';
          const colTot = isZh ? '总吞吐' : 'Total';
          const cpTip = isZh ? '点击复制完整会话 UUID' : 'Click to copy full session UUID';
          const noMatchMarkup = '<div class="ledger-nomatch" id="ledgerNoMatch" style="display:none;"><span>' + (isZh ? '没有匹配的会话记录' : 'No matching sessions') + '</span><button type="button" class="clear-filter-btn" onclick="clearLedgerFilter()">' + (isZh ? '清空筛选' : 'Clear filter') + '</button></div>';
          const rowsHtml = tok.conversationsList.map(r => {
            const dotCls = r.isActive ? 'row-dot is-active' : 'row-dot';
            const tag = r.isActive ? ('<span class="row-tag">' + (isZh ? '当前' : 'Active') + '</span>') : '';
            const wsTip = isZh ? '点击按此工作区一键筛选会话' : 'Click to filter sessions by this workspace';
            const ws = r.workspace ? ('<button type="button" class="row-ws" data-ws="' + esc(r.workspace) + '" onclick="event.stopPropagation(); filterByWorkspace(this.dataset.ws)" title="' + wsTip + ' (' + esc(r.workspace) + ')">' + esc(r.workspace) + '</button>') : '';
            const outShow = isExact ? r.outExact : r.outFormatted;
            const totShow = isExact ? r.totalExact : r.totalFormatted;
            const share = Math.max(3, Math.min(100, Number(r.sharePct) || 4));
            const sKey = esc((r.cid + ' ' + (r.workspace || '')).toLowerCase());
            const isExp = expandedCids.has(r.cid);
            const expCls = isExp ? ' is-expanded' : '';
            const detHtml = '<div class="ledger-drawer"><div class="ledger-drawer-inner"><div class="ledger-detail">'
              + '<div class="det-chip"><span class="det-k">' + (isZh ? '输入' : 'Input') + '</span><span class="det-v">' + esc(r.inFormatted || '--') + '</span></div>'
              + '<div class="det-chip"><span class="det-k">' + (isZh ? '缓存命中' : 'Cache hit') + '</span><span class="det-v">' + esc(r.cachedFormatted || '--') + ' <em>' + esc(r.cacheHitPct || '0%') + '</em></span></div>'
              + '<div class="det-chip"><span class="det-k">' + (isZh ? '新增输入' : 'Fresh in') + '</span><span class="det-v">' + esc(r.freshFormatted || '--') + '</span></div>'
              + '<div class="det-chip"><span class="det-k">' + (isZh ? '思考输出' : 'Thinking') + '</span><span class="det-v">' + esc(r.thoughtFormatted || '--') + '</span></div>'
              + '<div class="det-chip"><span class="det-k">' + (isZh ? '模型调用' : 'Calls') + '</span><span class="det-v">' + (r.modelSteps || r.msgs || 0) + '</span></div>'
              + '<div class="det-chip"><span class="det-k">' + (isZh ? '上下文' : 'Context') + '</span><span class="det-v">' + esc(r.contextFormatted || '--') + '</span></div>'
              + (r.avgTps > 0 ? ('<div class="det-chip"><span class="det-k">' + (isZh ? '平均流速' : 'Avg TPS') + '</span><span class="det-v">' + r.avgTps + ' t/s</span></div>') : '')
              + '</div></div></div>';
            return '<div class="ledger-entry' + (r.isActive ? ' is-current' : '') + expCls + '" data-cid="' + esc(r.cid) + '" data-search="' + sKey + '" data-mtime="' + (r.mtime || 0) + '" data-turns="' + (r.msgs || 0) + '" data-out="' + (r.outNum || 0) + '" data-tot="' + (r.totalNum || 0) + '">'
              + '<div class="ledger-row" role="button" tabindex="0" aria-expanded="' + (isExp ? 'true' : 'false') + '" onclick="toggleLedgerRow(this, event)" onkeydown="onLedgerRowKey(this, event)">'
              + '<div class="ledger-id"><svg class="row-chev" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + CHEV_SVG + '</svg><span class="' + dotCls + '"></span>'
              + '<button type="button" class="mono-copy-btn" data-cid="' + esc(r.cid) + '" onclick="event.stopPropagation(); copyCid(this.dataset.cid, this)" title="' + cpTip + ' (' + esc(r.cid) + ')">'
              + '<span class="mono-id">' + esc(r.cidShort) + '</span>'
              + '<svg class="copy-ico" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + COPY_SVG + '</svg></button>'
              + tag + ws + '<span class="ledger-time">' + esc(r.timeStr) + '</span></div>'
              + '<div class="ledger-nums"><span class="num-col num-turns" data-label="' + colT + '">' + r.msgs + '</span>'
              + '<span class="num-col num-out token-val" data-label="' + colO + '" data-compact="' + esc(r.outFormatted) + '" data-exact="' + esc(r.outExact) + '">' + esc(outShow) + '</span>'
              + '<span class="num-col num-tot-wrap" data-label="' + colTot + '"><span class="num-tot token-val" data-compact="' + esc(r.totalFormatted) + '" data-exact="' + esc(r.totalExact) + '">' + esc(totShow) + '</span>'
              + '<span class="row-vol-track"><span class="row-vol-fill' + (r.isActive ? ' is-active' : '') + '" style="width:' + share + '%;"></span></span></span></div></div>'
              + detHtml + '</div>';
          }).join('');
          bodyEl.innerHTML = (rowsHtml || ('<div class="ledger-empty">' + (isZh ? '暂未检测到本地会话记录' : 'No local sessions detected yet') + '</div>')) + noMatchMarkup;
          applyLedgerSortDom();
        }
      }
      applyLedgerFilter();
    }

    if (Array.isArray(tok.workspaceSummary)) {
      latestWsSummary = tok.workspaceSummary.slice(0, 8);
      const wsSig = tok.workspaceSummary.map(w => w.workspace + ':' + w.sessions + ':' + w.totalNum + ':' + w.hasActive).join('|');
      if (wsSig !== lastWsSig) {
        lastWsSig = wsSig;
        const wsBody = document.getElementById('workspaceLedgerBody');
        if (wsBody) {
          const colT = isZh ? '轮次' : 'Turns';
          const colO = isZh ? '输出' : 'Output';
          const colTot = isZh ? '总吞吐' : 'Total';
          const wsHtml = tok.workspaceSummary.map(w => {
            const lbl = w.isUnassigned ? (isZh ? '未关联工作区' : 'Unassigned') : w.workspace;
            const clickAttr = w.isUnassigned ? '' : ' onclick="jumpWorkspaceToSessions(this.dataset.ws)"';
            const dotCls = w.hasActive ? 'row-dot is-active' : 'row-dot';
            const share = Math.max(4, Math.min(100, Number(w.sharePct) || 4));
            const sessTxt = isZh ? (w.sessions + ' 会话') : (w.sessions + ' sess');
            const outShow = isExact ? w.outExact : w.outFormatted;
            const totShow = isExact ? w.totalExact : w.totalFormatted;
            return '<div class="ws-row' + (w.isUnassigned ? '' : ' is-clickable') + '" data-ws="' + esc(w.workspace) + '"' + clickAttr + '>'
              + '<div class="ws-row-main"><span class="' + dotCls + '"></span><span class="ws-row-name">' + esc(lbl) + '</span><span class="ws-row-meta">' + esc(sessTxt) + ' · ' + esc(w.cacheHitPct) + ' KV</span></div>'
              + '<div class="ledger-nums"><span class="num-col" data-label="' + colT + '">' + w.turns + '</span>'
              + '<span class="num-col token-val" data-label="' + colO + '" data-compact="' + esc(w.outFormatted) + '" data-exact="' + esc(w.outExact) + '">' + esc(outShow) + '</span>'
              + '<span class="num-col num-tot-wrap" data-label="' + colTot + '"><span class="num-tot token-val" data-compact="' + esc(w.totalFormatted) + '" data-exact="' + esc(w.totalExact) + '">' + esc(totShow) + '</span>'
              + '<span class="row-vol-track"><span class="row-vol-fill' + (w.hasActive ? ' is-active' : '') + '" style="width:' + share + '%;"></span></span></span></div></div>';
          }).join('');
          wsBody.innerHTML = wsHtml || ('<div class="ledger-empty">' + (isZh ? '暂未检测到本地会话记录' : 'No local sessions detected yet') + '</div>');
        }
      }
      if (ledgerMode === 'workspaces') applyLedgerFilter();
    }

    if (Array.isArray(tok.dailyBurn) && tok.dailyBurn.length === 7) {
      latestDailyBurn = tok.dailyBurn;
      const bSig = tok.dailyBurn.map(d => d.dateKey + ':' + d.totalNum).join('|');
      if (bSig !== lastBurnSig) {
        lastBurnSig = bSig;
        const strip = document.getElementById('dailyBurnStrip');
        const barsEl = document.getElementById('dailyBurnBars');
        const rdEl = document.getElementById('burnReadout');
        const td = tok.dailyBurn.find(d => d.isToday) || { totalFormatted: '0' };
        const defTxt = (isZh ? '今日 ' : 'Today ') + td.totalFormatted;
        if (strip) strip.style.display = '';
        if (rdEl) { rdEl.setAttribute('data-default', defTxt); rdEl.innerText = defTxt; }
        if (barsEl) {
          barsEl.innerHTML = tok.dailyBurn.map(d => {
            const h = d.pctHeight > 0 ? d.pctHeight : 0;
            const cls = d.isToday ? 'burn-bar is-today' : (h > 0 ? 'burn-bar' : 'burn-bar is-zero');
            const tip = d.label + ' · ' + d.totalFormatted;
            return '<div class="burn-col" data-tip="' + esc(tip) + '" onmouseenter="hoverBurnDay(this.dataset.tip)" title="' + esc(tip) + '">'
              + '<div class="burn-track"><span class="' + cls + '" style="height:' + (h > 0 ? h : 8) + '%;"></span></div>'
              + '<span class="burn-day' + (d.isToday ? ' is-today' : '') + '">' + esc(d.label.slice(3)) + '</span></div>';
          }).join('');
        }
      }
    }
  }

  if (spd) {
    const isStreaming = Boolean(spd.isStreaming);
    const hasMeas = !isStreaming && Array.isArray(spd.recentStepTps) && spd.recentStepTps.length >= 2;
    const spdValEl = document.getElementById('heroSpeedVal');
    const spdBadgeEl = document.getElementById('heroSpeedBadge');
    const spdBadgeTxt = document.getElementById('heroSpeedBadgeTxt');
    const spdSubEl = document.getElementById('heroSpeedSub');
    const sparkSvg = document.getElementById('speedSparkSvg');
    const sparkLine = document.getElementById('speedSparkLine');
    const sparkArea = document.getElementById('speedSparkArea');
    const sparkDot = document.getElementById('speedSparkDot');
    const sparkHalo = document.getElementById('speedSparkHalo');
    const sparkPeak = document.getElementById('speedSparkPeak');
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
      if (!isStreaming && spd.lastStepTps > 0) {
        spdSubEl.innerText = isZh
          ? ('上步 ' + spd.lastStepTps + ' · 均速 ' + (spd.avgStepTps || spd.lastStepTps) + ' · 峰值 ' + spd.peakTps + ' t/s')
          : ('Last ' + spd.lastStepTps + ' · Avg ' + (spd.avgStepTps || spd.lastStepTps) + ' · Peak ' + spd.peakTps + ' t/s');
      } else {
        spdSubEl.innerText = (isZh ? '峰值 ' : 'Peak ') + spd.peakTps + ' t/s · ' + (isZh ? '延迟 ' : '') + spd.latencyMs + (isZh ? 'ms' : 'ms IPC');
      }
    }
    if (sparkSvg && sparkLine && sparkArea) {
      const pts = calcSparkPoints(isStreaming ? spd.history : (hasMeas ? spd.recentStepTps : spd.history));
      sparkCoordsCache = pts.coords;
      sparkRawValues = pts.rawValues;
      sparkDefaultPeak = pts.peakLabel;
      sparkSvg.className = isStreaming ? 'spark-svg' : (hasMeas ? 'spark-svg is-measured-idle' : 'spark-svg is-idle');
      sparkLine.setAttribute('d', pts.line);
      sparkArea.setAttribute('d', pts.area);
      if (sparkPeak) sparkPeak.textContent = pts.peakLabel;
      if (sparkDot) {
        sparkDot.setAttribute('cx', pts.lastX);
        sparkDot.setAttribute('cy', pts.lastY);
      }
      if (sparkHalo) {
        sparkHalo.setAttribute('cx', pts.lastX);
        sparkHalo.setAttribute('cy', pts.lastY);
      }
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
    const pickFillCls = (pct, brandKey) => pct < critThr ? 'fill-crit' : (pct < warnThr ? 'fill-warn' : 'fill-' + brandKey);
    const pickPoolTone = (wPct, fPct, fLocked, unavail) => {
      if (unavail) return { tone: 'muted', label: isZh ? '未包含' : 'Not in plan' };
      if (wPct <= 0 || (!fLocked && fPct <= 0)) return { tone: 'zero', label: isZh ? '已耗尽' : 'Exhausted' };
      const eff = fLocked ? wPct : Math.min(wPct, fPct);
      if (eff < critThr) return { tone: 'crit', label: isZh ? '偏低' : 'Low' };
      if (eff < warnThr) return { tone: 'warn', label: isZh ? '注意' : 'Watch' };
      return { tone: 'ok', label: isZh ? '充裕' : 'Optimal' };
    };
    const syncPool = (prefix, pool, models, maxShow, brandVar, brandKey, cardCls) => {
      const unavail = Boolean(pool.unavailable);
      const wPct = pool.weeklyPercent !== null ? pool.weeklyPercent : 0;
      const fPct = pool.fiveHourPercent !== null ? pool.fiveHourPercent : 0;
      const fLocked = Boolean(pool.fiveHourDisabled || unavail);
      const st = pickPoolTone(wPct, fPct, fLocked, unavail);

      const card = document.getElementById(prefix + 'QuotaCard');
      if (card) card.className = 'quota-card ' + cardCls + (st.tone === 'zero' ? ' is-exhausted' : '');

      const pill = document.getElementById(prefix + 'StatusPill');
      if (pill) {
        pill.className = 'status-pill tone-' + st.tone;
        pill.innerHTML = '<span class="status-dot"></span>' + st.label;
      }

      const wCol = (unavail || wPct <= 0) ? 'transparent' : pickStroke(wPct, brandVar);
      const wFillCls = unavail ? '' : pickFillCls(wPct, brandKey);
      const fFillCls = fLocked ? '' : pickFillCls(fPct, brandKey);

      const wVal = document.getElementById(prefix + 'WeekVal');
      const wBar = document.getElementById(prefix + 'WeekBar');
      const wRing = document.getElementById(prefix + 'WeekRing');
      const paceTick = document.getElementById(prefix + 'PaceTick');
      const paceChip = document.getElementById(prefix + 'PaceChip');
      const fPaceTick = document.getElementById(prefix + '5hPaceTick');
      const fItem = document.getElementById(prefix + '5hItem');
      const fIco = document.getElementById(prefix + '5hIco');
      const fVal = document.getElementById(prefix + '5hVal');
      const fBar = document.getElementById(prefix + '5hBar');
      const fTrack = document.getElementById(prefix + '5hTrack');
      const wRst = document.getElementById(prefix + 'WeekReset');
      const fRst = document.getElementById(prefix + '5hReset');

      if (wVal) {
        wVal.innerText = unavail ? '--' : (pool.weeklyPercent !== null ? pool.weeklyPercent + '%' : '--');
        wVal.className = 'window-pct is-primary' + (!unavail && wPct <= 0 ? ' is-zero' : (unavail ? ' is-paused' : ''));
      }
      if (wBar) {
        wBar.className = 'bar-fill ' + wFillCls;
        wBar.style.setProperty('--fill', (unavail ? 0 : wPct) + '%');
      }
      if (wRing) { wRing.setAttribute('stroke', wCol); wRing.setAttribute('stroke-dashoffset', computeOffset(unavail ? 0 : wPct, WEEK_CIRC)); }
      const dialLbl = document.getElementById(prefix + 'WeekDialLbl');
      if (dialLbl) {
        dialLbl.innerText = unavail ? '—' : (wPct <= 0 ? '0' : '7D');
        dialLbl.className = 'ring-center' + (!unavail && wPct <= 0 ? ' is-zero' : '');
      }
      const p = typeof pool.weeklyTimeRemPct === 'number' ? pool.weeklyTimeRemPct : null;
      if (paceTick) {
        if (!unavail && p !== null && p > 1 && p < 99) {
          paceTick.style.left = p + '%';
          paceTick.style.display = '';
        } else {
          paceTick.style.display = 'none';
        }
      }
      if (paceChip) {
        if (!unavail && wPct > 0 && p !== null && p > 1 && p < 99) {
          const delta = wPct - p;
          if (delta >= 8) {
            paceChip.className = 'pace-chip pace-ahead';
            paceChip.innerText = isZh ? ('+' + delta + '% 领先') : ('+' + delta + '% ahead');
          } else if (delta <= -8) {
            paceChip.className = 'pace-chip pace-fast';
            paceChip.innerText = isZh ? (delta + '% 偏快') : (delta + '% burn');
          } else {
            paceChip.className = 'pace-chip pace-even';
            paceChip.innerText = isZh ? '节奏均衡' : 'On pace';
          }
          paceChip.style.display = '';
        } else {
          paceChip.style.display = 'none';
        }
      }
      if (fPaceTick) {
        const fp = typeof pool.fiveHourTimeRemPct === 'number' ? pool.fiveHourTimeRemPct : null;
        if (!fLocked && fp !== null && fp > 1 && fp < 99) {
          fPaceTick.style.left = fp + '%';
          fPaceTick.style.display = '';
        } else {
          fPaceTick.style.display = 'none';
        }
      }

      if (fItem) fItem.className = 'window-item sprint-bay' + (fLocked ? ' is-locked' : '');
      if (fIco) fIco.innerHTML = fLocked ? LOCK_SVG : BOLT_SVG;
      if (fVal) {
        fVal.innerText = unavail ? '--' : (fLocked ? (isZh ? '暂停' : 'Paused') : (pool.fiveHourPercent !== null ? pool.fiveHourPercent + '%' : '--'));
        fVal.className = 'window-pct is-secondary' + (fLocked ? ' is-paused' : '');
      }
      if (fTrack) fTrack.className = 'bar-track is-secondary-bar' + (fLocked ? ' is-locked-bar' : '');
      if (fBar) {
        fBar.className = 'bar-fill ' + fFillCls;
        fBar.style.setProperty('--fill', (fLocked ? 0 : fPct) + '%');
      }

      if (wRst) {
        const wBase = isZh ? pool.weeklyResetTimeZh : pool.weeklyResetTimeEn;
        wRst.innerText = pool.weeklyResetClock ? (wBase + ' · ' + pool.weeklyResetClock) : wBase;
      }
      if (fRst) {
        if (unavail) {
          fRst.innerText = isZh ? '需升级付费订阅' : 'Requires eligible plan';
          fRst.className = 'window-reset is-locked-txt';
        } else if (fLocked) {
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
        const bPrefix = prefix === 'g' ? 'Gemini' : 'Claude';
        const hasThink = prefix === 'c' && models.some(m => /thinking/i.test(m));
        subEl.title = models.join(' · ');
        subEl.innerHTML = models.slice(0, maxShow).map((m, idx) => '<span class="model-chip" title="' + esc(m) + '">' + esc(compactChip(m, bPrefix, idx)) + '</span>').join('')
          + (hasThink ? '<span class="model-chip is-meta">Thinking</span>' : '');
      }
    };

    syncPool('g', qta.gemini, qta.geminiModels, 5, 'var(--c-gemini)', 'gemini', 'card-gemini');
    syncPool('c', qta.claude, qta.claudeModels, 3, 'var(--c-claude)', 'claude', 'card-claude');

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
    registerSidebarView,
    updateDashboardIfOpen,
    showQuickOverview,
    renderDashboardHtml
};
