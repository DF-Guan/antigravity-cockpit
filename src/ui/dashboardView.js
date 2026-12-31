'use strict';

const crypto = require('crypto');
const vscode = require('vscode');
const { DASHBOARD_CSS } = require('./dashboardStyles');
const { getDashboardClientScript } = require('./dashboardClient');

const WEEK_RING_CIRC = 103.673; // 2 * PI * 16.5 (44x44 primary chronograph dial)

function generateCspNonce() {
    return crypto.randomBytes(16).toString('base64');
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function safeInlineJson(obj) {
    return JSON.stringify(obj)
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}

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

function buildEtaMeta(pool, isZh) {
    const eta = pool && !pool.unavailable ? pool.depletionEta : null;
    if (!eta || (eta.status !== 'depleting' && eta.status !== 'safe')) {
        return { show: false, text: '', cls: '', tip: '' };
    }
    const text = isZh ? (eta.textZh || '') : (eta.textEn || '');
    if (!text) return { show: false, text: '', cls: '', tip: '' };
    const cls = eta.status === 'safe'
        ? 'eta-safe'
        : ((eta.etaHours !== null && eta.etaHours < 24) ? 'eta-urgent' : 'eta-depleting');
    const ratePart = (typeof eta.burnPerDay === 'number' && eta.burnPerDay > 0)
        ? (isZh ? `（当前消耗速率约 ${eta.burnPerDay}%/天）` : ` (~${eta.burnPerDay}%/day burn rate)`)
        : '';
    const tip = (isZh ? '基于本地近 7 天配额消耗速率推算' : 'Estimated from local 7-day quota burn rate') + ratePart;
    return { show: true, text, cls, tip };
}

function buildDiagnosticMeta(data, isZh) {
    const code = data && data.diagnosticCode ? data.diagnosticCode : 'ok';
    if (!code || code === 'ok' || (data && data.isLive)) {
        return { show: false, text: '' };
    }
    if (code === 'not-signed-in') {
        return {
            show: true,
            text: isZh
                ? '检测到本地 agy CLI 尚未登录账号，当前展示缓存数据。请在 Antigravity IDE 登录 Google 账号后点击刷新。'
                : 'Local agy CLI is not signed in. Showing cached values — sign in to Antigravity IDE and click Refresh.'
        };
    }
    if (code === 'agy-not-found') {
        return {
            show: true,
            text: isZh
                ? '未检测到本地 agy CLI 或 Language Server 回环端口，请确认 Antigravity IDE 已启动。'
                : 'Local agy CLI / Language Server loopback not detected. Ensure Antigravity IDE is running.'
        };
    }
    return {
        show: true,
        text: isZh
            ? '本地配额同步暂不可用，当前保留上次同步缓存；可点击右侧重试。'
            : 'Local quota sync temporarily unavailable; showing cached data. Click Retry to resync.'
    };
}

function renderDashboardHtml(webview, data, speed, tokens, lang) {
    const isZh = lang === 'zh';
    const nonce = generateCspNonce();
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
    const gEtaChip = buildEtaMeta(data.gemini, isZh);
    const cEtaChip = buildEtaMeta(data.claude, isZh);
    const diagMeta = buildDiagnosticMeta(data, isZh);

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
        liveTag:        data.isLive ? (isZh ? '实时同频' : 'Live Sync') : (isZh ? '缓存模式' : 'Cached'),
        btnLang:        isZh ? 'EN' : '中文',
        btnExport:      isZh ? '复制报告' : 'Report',
        btnExportTip:   isZh ? '复制本地脱敏 Markdown 审计摘要 (快捷键 C)' : 'Copy local Markdown telemetry report (Key: C)',
        btnExportFile:  isZh ? '导出账单' : 'Export',
        btnExportFileTip: isZh ? '保存本地 CSV / JSON 审计账单文件 (快捷键 X)' : 'Save local CSV / JSON audit ledger file (Key: X)',
        btnSettings:    isZh ? '设置' : 'Settings',
        btnRefresh:     isZh ? '刷新' : 'Refresh',
        btnRetry:       isZh ? '重试同步' : 'Retry',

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
        etaTip:         isZh ? '基于本地近 7 天配额消耗速率推算的预计触底时间' : 'Estimated depletion horizon based on your local weekly burn rate',
        paceLegend:     isZh ? '时间基准' : 'Time pace',
        wsFilterTip:    isZh ? '点击按此工作区一键筛选会话' : 'Click to filter sessions by this workspace',
        burnClickTip:   isZh ? '点击柱条可按该日筛选下方会话账本' : 'Click any bar to filter sessions active on that day',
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
        clearDayTip:    isZh ? '点击取消日期筛选' : 'Click to clear date filter',
        colSession:     isZh ? '会话 / 工作区' : 'Session & workspace',
        colTurns:       isZh ? '轮次' : 'Turns',
        colOut:         isZh ? '输出' : 'Output',
        colTotal:       isZh ? '总吞吐' : 'Total',

        footerSafe:     isZh ? '100% 纯本地离线运行 · 零外部遥测' : '100% Local & Offline · Zero Telemetry',
        footerKeyR:     isZh ? '刷新' : 'refresh',
        footerKeyF:     isZh ? '筛选' : 'filter',
        footerKeyE:     isZh ? '精度' : 'exact',
        footerKeyC:     isZh ? '报告' : 'report',
        footerKeyX:     isZh ? '导出' : 'export',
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
    const cWColor = (cUnavail || cW <= 0) ? 'transparent' : strokeTone(cW, 'var(--c-claude)');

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
        const wsBadge = r.workspace ? `<button type="button" class="row-ws" data-action="filterWs" data-ws="${escapeHtml(r.workspace)}" title="${escapeHtml(t.wsFilterTip)} (${escapeHtml(r.workspace)})">${escapeHtml(r.workspace)}</button>` : '';
        const share = Math.max(3, Math.min(100, Number(r.sharePct) || 4));
        const searchKey = `${r.cid} ${r.workspace || ''}`.toLowerCase();
        const dayStr = Array.isArray(r.activeDays) ? r.activeDays.join(',') : '';
        const detailHtml = `<div class="ledger-drawer"><div class="ledger-drawer-inner"><div class="ledger-detail">
          <div class="det-chip"><span class="det-k">${isZh ? '输入' : 'Input'}</span><span class="det-v">${escapeHtml(r.inFormatted || '--')}</span></div>
          <div class="det-chip"><span class="det-k">${isZh ? '缓存命中' : 'Cache hit'}</span><span class="det-v">${escapeHtml(r.cachedFormatted || '--')} <em>${escapeHtml(r.cacheHitPct || '0%')}</em></span></div>
          <div class="det-chip"><span class="det-k">${isZh ? '新增输入' : 'Fresh in'}</span><span class="det-v">${escapeHtml(r.freshFormatted || '--')}</span></div>
          <div class="det-chip"><span class="det-k">${isZh ? '思考输出' : 'Thinking'}</span><span class="det-v">${escapeHtml(r.thoughtFormatted || '--')}</span></div>
          <div class="det-chip"><span class="det-k">${isZh ? '模型调用' : 'Calls'}</span><span class="det-v">${r.modelSteps || r.msgs || 0}</span></div>
          <div class="det-chip"><span class="det-k">${isZh ? '上下文' : 'Context'}</span><span class="det-v">${escapeHtml(r.contextFormatted || '--')}</span></div>
          ${r.avgTps > 0 ? `<div class="det-chip"><span class="det-k">${isZh ? '平均流速' : 'Avg TPS'}</span><span class="det-v">${r.avgTps} t/s</span></div>` : ''}
        </div></div></div>`;
        return `<div class="ledger-entry${r.isActive ? ' is-current' : ''}" data-cid="${escapeHtml(r.cid)}" data-search="${escapeHtml(searchKey)}" data-days="${escapeHtml(dayStr)}" data-mtime="${r.mtime || 0}" data-turns="${r.msgs || 0}" data-out="${r.outNum || 0}" data-tot="${r.totalNum || 0}">
          <div class="ledger-row" role="button" tabindex="0" aria-expanded="false" data-action="toggleRow">
            <div class="ledger-id">
              <svg class="row-chev" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
              <span class="${dotClass}"></span>
              <button type="button" class="mono-copy-btn" data-action="copyCid" data-cid="${escapeHtml(r.cid)}" title="${escapeHtml(t.copyTip)} (${escapeHtml(r.cid)})">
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
    const noMatchHtml = `<div class="ledger-nomatch" id="ledgerNoMatch" style="display:none;"><span>${escapeHtml(t.noMatchTxt)}</span><button type="button" class="clear-filter-btn" data-action="clearFilter">${escapeHtml(t.clearFilterTxt)}</button></div>`;

    const burnArr = Array.isArray(tokens.dailyBurn) && tokens.dailyBurn.length === 7 ? tokens.dailyBurn : [];
    const todayBurn = burnArr.find(d => d.isToday) || { label: '', totalFormatted: '0' };
    const burnDefaultText = `${t.burnTodayLbl} ${todayBurn.totalFormatted}`;
    const burnBarsHtml = burnArr.map(d => {
        const h = d.pctHeight > 0 ? d.pctHeight : 0;
        const barCls = d.isToday ? 'burn-bar is-today' : (h > 0 ? 'burn-bar' : 'burn-bar is-zero');
        const tipLbl = `${d.label} · ${d.totalFormatted}`;
        return `<button type="button" class="burn-col" data-action="selectDay" data-day="${escapeHtml(d.dateKey)}" data-tip="${escapeHtml(tipLbl)}" aria-pressed="false" title="${escapeHtml(tipLbl)} · ${escapeHtml(t.burnClickTip)}">
          <div class="burn-track"><span class="${barCls}" style="height:${h > 0 ? h : 8}%;"></span></div>
          <span class="burn-day${d.isToday ? ' is-today' : ''}">${escapeHtml(d.label.slice(3))}</span>
        </button>`;
    }).join('');

    const wsSummaryArr = Array.isArray(tokens.workspaceSummary) ? tokens.workspaceSummary : [];
    const wsRowsHtml = wsSummaryArr.map(w => {
        const label = w.isUnassigned ? t.wsUnassigned : w.workspace;
        const actAttr = w.isUnassigned ? '' : 'data-action="jumpWs"';
        const dotCls = w.hasActive ? 'row-dot is-active' : 'row-dot';
        const share = Math.max(4, Math.min(100, Number(w.sharePct) || 4));
        const sessTxt = isZh ? `${w.sessions} 会话` : `${w.sessions} sess`;
        return `<div class="ws-row${w.isUnassigned ? '' : ' is-clickable'}" data-ws="${escapeHtml(w.workspace)}" ${actAttr}>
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

    const bootPayload = {
        isZh,
        weekCirc: WEEK_RING_CIRC,
        warnPct,
        critPct,
        totalLedgerCount: tokens.globalConvsCount || 0,
        wsSummary: wsSummaryArr.slice(0, 8),
        dailyBurn: burnArr,
        sparkValues: Array.isArray(sparkSource) ? sparkSource.map(v => Number(v) || 0) : [],
        sparkPeakLabel: spark.peakLabel || ''
    };
    const clientScript = getDashboardClientScript();

    return `<!DOCTYPE html>
<html lang="${isZh ? 'zh-CN' : 'en'}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data:;">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(t.title)}</title>
<style>
${DASHBOARD_CSS}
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
        <span class="live-indicator${data.isLive ? '' : ' is-cached'}" id="liveBadge"><span class="live-dot"></span>${escapeHtml(t.liveTag)}</span>
      </div>
    </div>
    <div class="toolbar">
      <button type="button" class="tool-btn" id="exportReportBtn" data-action="copyReport" title="${escapeHtml(t.btnExportTip)}" aria-label="${escapeHtml(t.btnExport)}">
        <svg id="exportIco" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>
        <span class="btn-label" id="exportBtnLbl">${escapeHtml(t.btnExport)}</span>
      </button>
      <button type="button" class="tool-btn" data-action="toggleLang" title="${isZh ? 'Switch to English' : '切换中文'}" aria-label="Toggle language">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
        <span class="btn-label">${escapeHtml(t.btnLang)}</span>
      </button>
      <button type="button" class="tool-btn" data-action="openSettings" title="${escapeHtml(t.btnSettings)}" aria-label="${escapeHtml(t.btnSettings)}">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        <span class="btn-label">${escapeHtml(t.btnSettings)}</span>
      </button>
      <button type="button" class="tool-btn" data-action="refresh" title="${escapeHtml(t.btnRefresh)} (R)" aria-label="${escapeHtml(t.btnRefresh)}">
        <svg id="refreshSvg" class="refresh-svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>
        <span class="btn-label">${escapeHtml(t.btnRefresh)}</span>
      </button>
    </div>
  </header>

  <div class="diag-banner" id="diagBanner" role="status" style="${diagMeta.show ? '' : 'display:none;'}">
    <div class="diag-banner-main">
      <span class="diag-banner-dot" aria-hidden="true"></span>
      <span id="diagBannerTxt">${escapeHtml(diagMeta.text)}</span>
    </div>
    <button type="button" class="diag-banner-btn" data-action="refresh">${escapeHtml(t.btnRetry)}</button>
  </div>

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
              <a href="https://antigravity.google/docs/models" target="_blank" class="doc-link" title="${escapeHtml(t.tierHelp)}" data-action="openModelsDoc">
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
                  <span class="eta-chip ${gEtaChip.cls}" id="gEtaChip" title="${escapeHtml(gEtaChip.tip || t.etaTip)}" style="${gEtaChip.show ? '' : 'display:none;'}">${escapeHtml(gEtaChip.text)}</span>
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
              <a href="https://antigravity.google/docs/models" target="_blank" class="doc-link" title="${escapeHtml(t.tierHelp)}" data-action="openModelsDoc">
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
                  <span class="eta-chip ${cEtaChip.cls}" id="cEtaChip" title="${escapeHtml(cEtaChip.tip || t.etaTip)}" style="${cEtaChip.show ? '' : 'display:none;'}">${escapeHtml(cEtaChip.text)}</span>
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
      <a href="https://antigravity.google/docs/models" target="_blank" data-action="openModelsDoc"><span>${escapeHtml(t.modelsDocLink)}</span><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 17L17 7"/><path d="M7 7h10v10"/></svg></a>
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
          <button type="button" class="ws-pill" id="activeWsPill" data-action="filterWs" data-ws="${escapeHtml(tokens.activeWorkspace || '')}" title="${escapeHtml(t.wsFilterTip)}" style="${tokens.activeWorkspace ? '' : 'display:none;'}">${escapeHtml(tokens.activeWorkspace)}</button>
          <button type="button" class="mono-copy-btn session-id-pill" id="activeSessionBtn" data-action="copyCid" data-cid="${escapeHtml(tokens.activeConvId)}" title="${escapeHtml(t.copyTip)} (${escapeHtml(tokens.activeConvId)})">
            <span class="mono-id" id="activeSessionPill">${escapeHtml(tokens.activeConvShort)}</span>
            <svg class="copy-ico" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </button>
          <span class="ctx-pill${ctxToneClass}" id="activeCtxPill" title="${escapeHtml(t.ctxLabel)}: ${escapeHtml(tokens.activeContextExact)} / 512K (${ctxPct}%)" style="${tokens.activeContextNum > 0 ? '' : 'display:none;'}">
            <span id="activeCtxTxt">${escapeHtml(t.ctxLabel)} ${escapeHtml(tokens.activeContextFormatted)}</span>
            <span class="ctx-mini-track" aria-hidden="true"><span class="ctx-mini-fill" id="activeCtxBar" style="width:${ctxPct}%;"></span></span>
          </span>
        </div>
        <button type="button" class="tool-btn" data-action="togglePrecision" title="${escapeHtml(t.btnPrecExact)}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>
          <span id="precText">${escapeHtml(t.precExactLbl)}</span>
        </button>
      </div>

      <div class="telemetry-primary">
        <button type="button" class="metric-cell metric-action" data-action="togglePrecision" title="${escapeHtml(t.heroTotTip)}">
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
            <svg id="speedSparkSvg" class="spark-svg${speed.isStreaming ? '' : (hasMeasuredIdleSpark ? ' is-measured-idle' : ' is-idle')}" viewBox="0 0 112 36" aria-hidden="true">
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

        <button type="button" class="metric-cell metric-action" data-action="togglePrecision" title="${escapeHtml(t.heroGlobTip)}">
          <span class="metric-label">${escapeHtml(t.heroGlobLbl)}</span>
          <span class="metric-value-row">
            <span id="liveGlobalTotal" class="metric-value token-val" data-compact="${escapeHtml(tokens.globalTotalFormatted)}" data-exact="${escapeHtml(tokens.globalTotalExact)}" title="${escapeHtml(tokens.globalTotalExact)} Tokens">${escapeHtml(tokens.globalTotalFormatted)}</span>
          </span>
          <span class="metric-sub" id="liveGlobalSub">${escapeHtml(t.heroGlobSub)}</span>
        </button>
      </div>

      <div class="mix-strip" id="mixStrip">
        <div class="mix-bar">
          <span class="mix-seg seg-cache" id="mixSegCache" data-seg="cache" style="width:${mix.cachePct}%;"></span>
          <span class="mix-seg seg-fresh" id="mixSegFresh" data-seg="fresh" style="width:${mix.freshPct}%;"></span>
          <span class="mix-seg seg-out"   id="mixSegOut"   data-seg="out"   style="width:${mix.outPct}%;"></span>
        </div>
        <div class="mix-legend">
          <div class="mix-items">
            <span class="mix-item" data-seg="cache"><span class="swatch" style="background:var(--c-cache-seg);"></span>${escapeHtml(t.mixCacheLbl)} <em id="mixPctCache">${escapeHtml(mix.rawCache)}</em></span>
            <span class="mix-item" data-seg="fresh"><span class="swatch" style="background:var(--c-gemini);"></span>${escapeHtml(t.mixFreshLbl)} <em id="mixPctFresh">${escapeHtml(mix.rawFresh)}</em></span>
            <span class="mix-item" data-seg="out"><span class="swatch" style="background:var(--c-ok);"></span>${escapeHtml(t.mixOutLbl)} <em id="mixPctOut">${escapeHtml(mix.rawOut)}</em></span>
          </div>
          <span id="mixRatioLabel">${escapeHtml(tokens.activeCachedPercent)} KV-Cache</span>
        </div>
      </div>

      <div class="telemetry-breakdown">
        <button type="button" class="sub-cell metric-action" id="subCellInput" data-action="togglePrecision" title="${escapeHtml(t.inTip)}">
          <span class="sub-label"><span class="swatch" style="background:var(--c-gemini);"></span>${escapeHtml(t.inTitle)}</span>
          <span id="liveInputVal" class="sub-value token-val" data-compact="${escapeHtml(tokens.activeInputFormatted)}" data-exact="${escapeHtml(tokens.activeInputExact)}">${escapeHtml(tokens.activeInputFormatted)}</span>
          <span class="sub-hint" id="liveInSubHint">${escapeHtml(t.inSubHint)}</span>
        </button>
        <button type="button" class="sub-cell metric-action" id="subCellCache" data-action="togglePrecision" title="${escapeHtml(t.cacheTip)}">
          <span class="sub-label"><span class="swatch" style="background:var(--c-cache-seg);"></span>${escapeHtml(t.cacheTitle)}</span>
          <span id="liveCacheVal" class="sub-value token-val" data-compact="${escapeHtml(tokens.activeCachedFormatted)}" data-exact="${escapeHtml(tokens.activeCachedExact)}">${escapeHtml(tokens.activeCachedFormatted)}</span>
          <span class="sub-hint" id="liveCacheHint">${escapeHtml(t.cacheHint)}</span>
          <span class="sub-meter" aria-hidden="true"><span class="sub-meter-fill" id="cacheHitMeter" style="--fill:${cacheHitMeterPct}%;background:var(--c-cache-seg);"></span></span>
        </button>
        <button type="button" class="sub-cell metric-action" id="subCellOutput" data-action="togglePrecision" title="${escapeHtml(t.outTip)}">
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

      <div class="burn-strip" id="dailyBurnStrip" style="${burnArr.length === 7 ? '' : 'display:none;'}">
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
        <button type="button" class="day-filter-chip" id="dayFilterChip" data-action="clearDay" title="${escapeHtml(t.clearDayTip)}" style="display:none;">
          <span id="dayFilterChipTxt"></span>
          <span aria-hidden="true">×</span>
        </button>
        <div class="seg-tabs" role="tablist" aria-label="Ledger view">
          <button type="button" class="seg-tab is-active" id="tabBtnSessions" role="tab" aria-selected="true" data-action="switchTab" data-tab="sessions">${escapeHtml(t.tabSessions)}</button>
          <button type="button" class="seg-tab" id="tabBtnWorkspaces" role="tab" aria-selected="false" data-action="switchTab" data-tab="workspaces">${escapeHtml(t.tabWorkspaces)}</button>
        </div>
        <div class="ledger-filter-wrap" id="ledgerFilterWrap">
          <svg class="ledger-filter-ico" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input type="search" id="ledgerFilterInput" class="ledger-filter" placeholder="${escapeHtml(t.filterPh)}" aria-label="${escapeHtml(t.filterPh)}"/>
          <kbd class="filter-kbd" aria-hidden="true">/</kbd>
          <button type="button" class="filter-clear-ico" id="filterClearBtn" data-action="clearFilter" aria-label="${escapeHtml(t.clearFilterTxt)}" title="${escapeHtml(t.clearFilterTxt)}">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <button type="button" class="ledger-export-btn" id="exportFileBtn" data-action="exportAudit" title="${escapeHtml(t.btnExportFileTip)}">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span>${escapeHtml(t.btnExportFile)}</span>
        </button>
      </div>
    </div>

    <div class="ledger-panel">
      <div class="ledger-head" id="sessionsLedgerHead">
        <button type="button" class="sort-btn is-sorted" data-action="sortLedger" data-sort="mtime"><span>${escapeHtml(t.colSession)}</span><span class="sort-arrow">↓</span></button>
        <div class="ledger-cols">
          <button type="button" class="sort-btn" data-action="sortLedger" data-sort="turns"><span>${escapeHtml(t.colTurns)}</span><span class="sort-arrow"></span></button>
          <button type="button" class="sort-btn" data-action="sortLedger" data-sort="out"><span>${escapeHtml(t.colOut)}</span><span class="sort-arrow"></span></button>
          <button type="button" class="sort-btn" data-action="sortLedger" data-sort="tot"><span>${escapeHtml(t.colTotal)}</span><span class="sort-arrow"></span></button>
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
        <span class="key-hint"><kbd class="keycap">X</kbd>${escapeHtml(t.footerKeyX)}</span>
      </span>
      <span id="liveSyncFooter" class="footer-sync">${escapeHtml(t.footerSync)}: ${escapeHtml(data.lastSyncTime)}</span>
    </span>
  </footer>
</main>
</div>

<script nonce="${nonce}">window.__COCKPIT_BOOT__ = ${safeInlineJson(bootPayload)};</script>
<script nonce="${nonce}">
${clientScript}
</script>
</body>
</html>`;
}

module.exports = {
    WEEK_RING_CIRC,
    generateCspNonce,
    escapeHtml,
    safeInlineJson,
    ringOffset,
    compactCardChip,
    buildSparklinePoints,
    computeTokenMixSegments,
    buildEtaMeta,
    buildDiagnosticMeta,
    renderDashboardHtml
};
