const vscode = require('vscode');
const { resolveActiveThemeContext, invalidateThemeCache } = require('../utils/themeEngine');

let sbGIcon, sbGWeekVal, sbG5h;
let sbCIcon, sbCWeekVal, sbC5h;
let sbSpeedIcon, sbSpeedVal;
let lastRenderSignature = '';

function getStatusBarPalette() {
    return resolveActiveThemeContext().statusBarPalette;
}

function getTooltipPalette() {
    return resolveActiveThemeContext().tooltipPalette;
}

function getThemePalette() {
    return getTooltipPalette();
}

function resolveStatusBarClickCommand(fallbackCmd) {
    try {
        const cfg = vscode.workspace.getConfiguration('agPrivateCockpit');
        const action = cfg.get('statusBarClickAction', 'dashboard');
        if (action === 'sidebar') return 'workbench.view.extension.agPrivateCockpitContainer';
        if (action === 'quickOverview') return 'agPrivateCockpit.quickOverview';
        if (action === 'refresh') return 'agPrivateCockpit.refresh';
    } catch (_) { /* Explicit safe fallback */ }
    return fallbackCmd || 'agPrivateCockpit.openDashboard';
}

function initStatusBarItems(context, onClickCommand) {
    sbGIcon    = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 10000);
    sbGWeekVal = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 9999);
    sbG5h      = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 9998);

    sbCIcon    = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 9997);
    sbCWeekVal = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 9996);
    sbC5h      = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 9995);

    sbSpeedIcon = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 9994);
    sbSpeedVal  = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 9993);

    lastRenderSignature = '';
    const resolvedCmd = resolveStatusBarClickCommand(onClickCommand);
    const allItems = [sbGIcon, sbGWeekVal, sbG5h, sbCIcon, sbCWeekVal, sbC5h, sbSpeedIcon, sbSpeedVal];
    allItems.forEach(item => {
        item.command = resolvedCmd;
        context.subscriptions.push(item);
    });
}

function getNumberAlertColor(pct, warnPct, critPct, palOverride) {
    if (pct === null || pct === undefined) return undefined;
    const pal = palOverride || getStatusBarPalette();
    if (pct < critPct) return pal.crit;
    if (pct < warnPct) return pal.warn;
    return pal.ok;
}

function getAlertBackgroundColor(pct, critPct, pal) {
    if (!pal || !pal.useErrorBgOnCrit || pct === null || pct === undefined || pct >= critPct) {
        return undefined;
    }
    if (typeof vscode.ThemeColor === 'function') {
        return new vscode.ThemeColor('statusBarItem.errorBackground');
    }
    return undefined;
}

function compactModelLabel(name, stripPrefix) {
    let s = String(name || '').replace(/\s*\(Thinking\)\s*/i, '').trim();
    if (stripPrefix) {
        s = s.replace(new RegExp(`^${stripPrefix}\\s+`, 'i'), '');
    }
    return escapeTooltipInlineText(s);
}

function escapeTooltipInlineText(raw) {
    return String(raw || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/`/g, '&#96;')
        .replace(/_/g, '&#95;')
        .replace(/\*/g, '&#42;')
        .replace(/~/g, '&#126;')
        .replace(/\[/g, '&#91;')
        .replace(/\]/g, '&#93;');
}

function compactResetText(raw, isZh) {
    const s = String(raw || '').trim();
    if (!s) return isZh ? '滚动刷新' : 'Rolling';
    if (isZh) {
        return s
            .replace(/满额就绪\s*\(100%\s*充足\)/, '满额就绪')
            .replace(/后$/, '');
    }
    return s
        .replace(/Full\s*\(100%\s*Ready\)/i, 'Full')
        .replace(/Locked by weekly limit/i, 'Locked by weekly')
        .replace(/^in\s+/i, '')
        .replace(/\s*days?,?\s*/gi, 'd ')
        .replace(/\s*hours?,?\s*/gi, 'h ')
        .replace(/\s*minutes?\b|\s*mins?\b/gi, 'm')
        .replace(/\s+/g, ' ')
        .trim();
}

function renderHairlineBar(pct, fillColor, trackColor, isDisabled = false) {
    const total = 14;
    if (isDisabled) {
        return `<span style="color:${trackColor};">${'─'.repeat(total)}</span>`;
    }
    const val = (pct === null || pct === undefined) ? 0 : Math.max(0, Math.min(100, pct));
    const filled = Math.round((val / 100) * total);
    const empty = total - filled;
    const filledStr = filled > 0 ? `<span style="color:${fillColor};">${'━'.repeat(filled)}</span>` : '';
    const emptyStr = empty > 0 ? `<span style="color:${trackColor};">${'─'.repeat(empty)}</span>` : '';
    return `${filledStr}${emptyStr}`;
}

function formatTooltipPaceDelta(pct, timeRemPct, critPct, pal, isUnavailable = false) {
    if (isUnavailable || pct === null || pct === undefined || pct <= 0 || pct >= 100) return '';
    if (typeof timeRemPct !== 'number' || !Number.isFinite(timeRemPct)) return '';
    const delta = Math.round(pct - timeRemPct);
    if (Math.abs(delta) < 8) return '';
    const col = delta >= 8 ? pal.ok : (pct < critPct || delta <= -25 ? pal.crit : pal.warn);
    const sign = delta > 0 ? '+' : '';
    return `&nbsp;<span style="color:${pal.muted};">·</span>&nbsp;<span style="color:${col};">${sign}${delta}%</span>`;
}

function formatAlignedPct(pct, warnPct, critPct, pal, isDisabled = false) {
    if (isDisabled) {
        return `<span style="color:${pal.muted};">&#8199;&#8199;--</span>`;
    }
    if (pct === null || pct === undefined) {
        return `<span style="color:${pal.muted};">&#8199;--%</span>`;
    }
    const pad = pct < 10 ? '&#8199;&#8199;' : (pct < 100 ? '&#8199;' : '');
    const text = `${pad}${pct}%`;
    if (pct < critPct) return `<span style="color:${pal.crit};"><b>${text}</b></span>`;
    if (pct < warnPct) return `<span style="color:${pal.warn};"><b>${text}</b></span>`;
    return `<b>${text}</b>`;
}

function buildUnifiedTooltip(lang, liveQuotaState, liveSpeedState, tokenAnalyticsState) {
    const isZh = lang === 'zh';
    const cfg = vscode.workspace.getConfiguration('agPrivateCockpit');
    const warnPct = cfg.get('warningThreshold', 50);
    const critPct = cfg.get('criticalThreshold', 20);
    const pal = getTooltipPalette();

    const tip = new vscode.MarkdownString();
    tip.isTrusted = true;
    tip.supportThemeIcons = true;
    tip.supportHtml = true;

    const gPool = liveQuotaState.gemini || {};
    const cPool = liveQuotaState.claude || {};

    const gW = gPool.weeklyPercent;
    const g5 = gPool.fiveHourPercent;
    const g5Locked = Boolean(gPool.fiveHourDisabled || gPool.unavailable);
    const gUnavail = Boolean(gPool.unavailable);
    const cW = cPool.weeklyPercent;
    const c5 = cPool.fiveHourPercent;
    const c5Locked = Boolean(cPool.fiveHourDisabled || cPool.unavailable);
    const cUnavail = Boolean(cPool.unavailable);

    const pickBarColor = (pct, brandColor) => {
        if (pct === null || pct === undefined) return pal.muted;
        if (pct < critPct) return pal.crit;
        if (pct < warnPct) return pal.warn;
        return brandColor;
    };

    const gModelsArr = (liveQuotaState.geminiModels && liveQuotaState.geminiModels.length > 0)
        ? liveQuotaState.geminiModels.slice(0, 5)
        : ['Gemini Neon', 'Gemini Carbon', 'Gemini Helium', 'Gemini Hydrogen', 'Orchestrator'];
    const cModelsArr = (liveQuotaState.claudeModels && liveQuotaState.claudeModels.length > 0)
        ? liveQuotaState.claudeModels.slice(0, 3)
        : ['Claude Opus 5.5 (Thinking)', 'Claude Sonnet 5.5 (Thinking)'];

    const gModelsShort = gModelsArr.map(m => compactModelLabel(m, 'Gemini')).join(' · ');
    const cModelsShort = cModelsArr.map(m => compactModelLabel(m, 'Claude')).join(' · ');

    const gWReset = gUnavail
        ? (isZh ? '当前订阅未包含' : 'Not in plan')
        : compactResetText(isZh ? gPool.weeklyResetTimeZh : gPool.weeklyResetTimeEn, isZh);
    const g5Reset = gUnavail
        ? (isZh ? '需付费订阅' : 'Eligible plan only')
        : (g5Locked
            ? (isZh ? '受周限额锁定' : 'Locked by weekly')
            : compactResetText(isZh ? gPool.fiveHourResetTimeZh : gPool.fiveHourResetTimeEn, isZh));
    const cWReset = cUnavail
        ? (isZh ? '当前订阅未包含' : 'Not in plan')
        : compactResetText(isZh ? cPool.weeklyResetTimeZh : cPool.weeklyResetTimeEn, isZh);
    const c5Reset = cUnavail
        ? (isZh ? '需付费订阅' : 'Eligible plan only')
        : (c5Locked
            ? (isZh ? '受周限额锁定' : 'Locked by weekly')
            : compactResetText(isZh ? cPool.fiveHourResetTimeZh : cPool.fiveHourResetTimeEn, isZh));

    const gWCol = pickBarColor(gW, pal.gemini);
    const g5Col = pickBarColor(g5, pal.gemini);
    const cWCol = pickBarColor(cW, pal.claude);
    const c5Col = pickBarColor(c5, pal.claude);

    const title = isZh ? 'Antigravity 配额驾驶舱' : 'Antigravity Quota Cockpit';
    const isAgy = liveQuotaState.dataSource === 'agy-cli';
    const syncText = liveQuotaState.isLive
        ? (isZh ? (isAgy ? 'agy 实时同频' : '实时同频') : (isAgy ? 'agy Live' : 'Live'))
        : (liveQuotaState.isLoading ? (isZh ? '同步中' : 'Syncing') : (isZh ? '就绪' : 'Ready'));
    const syncColor = liveQuotaState.isLive ? pal.ok : pal.muted;

    const lbl7d = isZh ? '7 天额度' : 'Weekly';
    const lbl5h = isZh ? '5 小时' : '5-Hour';
    const dotSep = `<span style="color:${pal.muted};">&nbsp;&nbsp;·&nbsp;&nbsp;</span>`;

    const gExhaustTag = (!gUnavail && gW !== null && gW <= 0)
        ? `&nbsp;&nbsp;<span style="color:${pal.crit};">● ${isZh ? '已耗尽' : 'Exhausted'}</span>`
        : '';
    const cExhaustTag = cUnavail
        ? `&nbsp;&nbsp;<span style="color:${pal.muted};">● ${isZh ? '未启用' : 'Not in plan'}</span>`
        : ((cW !== null && cW <= 0)
            ? `&nbsp;&nbsp;<span style="color:${pal.crit};">● ${isZh ? '已耗尽' : 'Exhausted'}</span>`
            : '');

    const formatTooltipEta = (pool, isUnavail) => {
        const eta = (!isUnavail && pool && pool.depletionEta) ? pool.depletionEta : null;
        if (!eta || eta.status !== 'depleting') return '';
        const txt = isZh ? eta.textZh : eta.textEn;
        if (!txt) return '';
        const col = (eta.etaHours !== null && eta.etaHours < 24) ? pal.crit : pal.warn;
        return `&nbsp;<span style="color:${pal.muted};">·</span>&nbsp;<span style="color:${col};">${escapeTooltipInlineText(txt)}</span>`;
    };

    const gWPace = formatTooltipPaceDelta(gW, gPool.weeklyTimeRemPct, critPct, pal, gUnavail) + formatTooltipEta(gPool, gUnavail);
    const cWPace = formatTooltipPaceDelta(cW, cPool.weeklyTimeRemPct, critPct, pal, cUnavail) + formatTooltipEta(cPool, cUnavail);

    // Header
    tip.appendMarkdown(
        `$(dashboard) **${title}**&nbsp;&nbsp;&nbsp;` +
        `<span style="color:${syncColor};">● ${syncText}</span>` +
        `<span style="color:${pal.muted};">&nbsp;·&nbsp;${liveQuotaState.lastSyncTime}</span>\n\n`
    );

    if (!liveQuotaState.isLive && liveQuotaState.diagnosticCode && liveQuotaState.diagnosticCode !== 'ok') {
        const diagMsg = liveQuotaState.diagnosticCode === 'not-signed-in'
            ? (isZh ? 'agy CLI 未登录，当前显示缓存数据' : 'agy CLI not signed in — showing cached data')
            : (liveQuotaState.diagnosticCode === 'agy-not-found'
                ? (isZh ? '未检测到本地 agy CLI / Language Server' : 'Local agy CLI / Language Server not detected')
                : (isZh ? '本地同步暂不可用，显示上次缓存' : 'Local sync unavailable — showing cached data'));
        tip.appendMarkdown(`<span style="color:${pal.warn};">$(warning) ${diagMsg}</span>\n\n`);
    }

    tip.appendMarkdown(`---\n\n`);

    // Google Gemini Block
    tip.appendMarkdown(
        `<span style="color:${pal.gemini};">$(gemini-icon)</span> **Google Gemini**${gExhaustTag}  \n` +
        `<span style="color:${pal.muted};">${gModelsShort}</span>\n\n`
    );
    tip.appendMarkdown(
        `<table>` +
        `<tr>` +
        `<td><span style="color:${pal.muted};">${lbl7d}</span>&nbsp;&nbsp;&nbsp;</td>` +
        `<td>${renderHairlineBar(gW, gWCol, pal.track, false)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td align="right">${formatAlignedPct(gW, warnPct, critPct, pal, false)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td><span style="color:${gW >= 100 ? pal.ok : pal.muted};">${gWReset}</span>${gWPace}</td>` +
        `</tr>` +
        `<tr>` +
        `<td><span style="color:${pal.muted};">${lbl5h}</span>&nbsp;&nbsp;&nbsp;</td>` +
        `<td>${renderHairlineBar(g5, g5Col, pal.track, g5Locked)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td align="right">${formatAlignedPct(g5, warnPct, critPct, pal, g5Locked)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td><span style="color:${!g5Locked && g5 >= 100 ? pal.ok : pal.muted};">${g5Reset}</span></td>` +
        `</tr>` +
        `</table>\n\n`
    );

    // Anthropic Claude Block
    tip.appendMarkdown(
        `<span style="color:${pal.claude};">$(claude-icon)</span> **Anthropic Claude**${cExhaustTag}  \n` +
        `<span style="color:${pal.muted};">${cModelsShort}</span>\n\n`
    );
    tip.appendMarkdown(
        `<table>` +
        `<tr>` +
        `<td><span style="color:${pal.muted};">${lbl7d}</span>&nbsp;&nbsp;&nbsp;</td>` +
        `<td>${renderHairlineBar(cW, cWCol, pal.track, cUnavail)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td align="right">${formatAlignedPct(cW, warnPct, critPct, pal, cUnavail)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td><span style="color:${!cUnavail && cW >= 100 ? pal.ok : pal.muted};">${cWReset}</span>${cWPace}</td>` +
        `</tr>` +
        `<tr>` +
        `<td><span style="color:${pal.muted};">${lbl5h}</span>&nbsp;&nbsp;&nbsp;</td>` +
        `<td>${renderHairlineBar(c5, c5Col, pal.track, c5Locked)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td align="right">${formatAlignedPct(c5, warnPct, critPct, pal, c5Locked)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td><span style="color:${!c5Locked && c5 >= 100 ? pal.ok : pal.muted};">${c5Reset}</span></td>` +
        `</tr>` +
        `</table>\n\n`
    );

    tip.appendMarkdown(`---\n\n`);

    // Compact Velocity & Session Telemetry (truncates long workspace names so 500px tooltip never wraps awkwardly)
    const speedCol = liveSpeedState.isStreaming ? pal.speedActive : pal.muted;
    const speedVal = liveSpeedState.isStreaming ? `${liveSpeedState.currentTps} t/s` : '0 t/s';
    const speedStateLbl = liveSpeedState.isStreaming ? (isZh ? '生成中' : 'Streaming') : (isZh ? '待机' : 'Idle');
    const lastStepPart = (!liveSpeedState.isStreaming && liveSpeedState.lastStepTps > 0)
        ? (isZh ? ` · 上步 ${liveSpeedState.lastStepTps} t/s` : ` · Last ${liveSpeedState.lastStepTps} t/s`)
        : '';
    const rawWs = String(tokenAnalyticsState.activeWorkspace || '');
    const clippedWs = rawWs.length > 22 ? rawWs.slice(0, 21) + '…' : rawWs;
    const safeWs = clippedWs ? escapeTooltipInlineText(clippedWs) : '';
    const wsPrefix = safeWs ? `${safeWs} · ` : '';
    const ctxPart = tokenAnalyticsState.activeContextNum > 0
        ? (isZh ? `上下文 ${tokenAnalyticsState.activeContextFormatted} · ` : `Ctx ${tokenAnalyticsState.activeContextFormatted} · `)
        : '';
    const cachePart = tokenAnalyticsState.activeCachedPercent && tokenAnalyticsState.activeCachedPercent !== '0%'
        ? (isZh ? `缓存 ${tokenAnalyticsState.activeCachedPercent}` : `${tokenAnalyticsState.activeCachedPercent} hit`)
        : (isZh ? `输出 ${tokenAnalyticsState.activeOutputFormatted}` : `Out ${tokenAnalyticsState.activeOutputFormatted}`);

    if (isZh) {
        tip.appendMarkdown(
            `<span style="color:${speedCol};">$(zap)</span> **${speedVal}**&nbsp;&nbsp;` +
            `<span style="color:${pal.muted};">${speedStateLbl}${lastStepPart} · 峰值 ${liveSpeedState.peakTps} t/s · ${liveSpeedState.latencyMs}ms</span>  \n` +
            `<span style="color:${pal.muted};">$(database)</span> **${tokenAnalyticsState.activeTotalFormatted}**&nbsp;&nbsp;` +
            `<span style="color:${pal.muted};">${wsPrefix}${ctxPart}${cachePart} · 全局 ${tokenAnalyticsState.globalTotalFormatted}</span>\n\n`
        );
        tip.appendMarkdown(`---\n\n`);
        tip.appendMarkdown(
            `[$(sync) 刷新](command:agPrivateCockpit.refresh)${dotSep}` +
            `[$(dashboard) 驾驶舱](command:agPrivateCockpit.openDashboard)${dotSep}` +
            `[$(book) 模型](command:agPrivateCockpit.openModelsDoc)${dotSep}` +
            `[$(globe) EN](command:agPrivateCockpit.toggleLang)${dotSep}` +
            `[$(settings-gear) 设置](command:agPrivateCockpit.openNativeSettings)`
        );
    } else {
        tip.appendMarkdown(
            `<span style="color:${speedCol};">$(zap)</span> **${speedVal}**&nbsp;&nbsp;` +
            `<span style="color:${pal.muted};">${speedStateLbl}${lastStepPart} · Peak ${liveSpeedState.peakTps} t/s · ${liveSpeedState.latencyMs}ms</span>  \n` +
            `<span style="color:${pal.muted};">$(database)</span> **${tokenAnalyticsState.activeTotalFormatted}**&nbsp;&nbsp;` +
            `<span style="color:${pal.muted};">${wsPrefix}${ctxPart}${cachePart} · Global ${tokenAnalyticsState.globalTotalFormatted}</span>\n\n`
        );
        tip.appendMarkdown(`---\n\n`);
        tip.appendMarkdown(
            `[$(sync) Refresh](command:agPrivateCockpit.refresh)${dotSep}` +
            `[$(dashboard) Dashboard](command:agPrivateCockpit.openDashboard)${dotSep}` +
            `[$(book) Models](command:agPrivateCockpit.openModelsDoc)${dotSep}` +
            `[$(globe) 中文](command:agPrivateCockpit.toggleLang)${dotSep}` +
            `[$(settings-gear) Settings](command:agPrivateCockpit.openNativeSettings)`
        );
    }

    return tip;
}

function renderStatusBar(lang, liveQuotaState, liveSpeedState, tokenAnalyticsState, force = false) {
    if (!sbGIcon || !sbGWeekVal || !sbG5h || !sbCIcon || !sbCWeekVal || !sbC5h || !sbSpeedIcon || !sbSpeedVal) return;

    const cfg = vscode.workspace.getConfiguration('agPrivateCockpit');
    const showGemini = cfg.get('showGemini', true);
    const showClaude = cfg.get('showClaude', true);
    const showSpeed  = cfg.get('showTokenSpeed', true);
    const hideIdleSpd = cfg.get('hideIdleSpeed', false);
    const compact    = cfg.get('compactStatusBar', false);
    const clickCmd   = resolveStatusBarClickCommand('agPrivateCockpit.openDashboard');
    const warnPct    = cfg.get('warningThreshold', 50);
    const critPct    = cfg.get('criticalThreshold', 20);
    const themeCtx   = resolveActiveThemeContext();
    const pal        = themeCtx.statusBarPalette;
    const tipPal     = themeCtx.tooltipPalette;

    const gW = liveQuotaState.gemini.weeklyPercent;
    const g5 = liveQuotaState.gemini.fiveHourPercent;
    const gUnavail = Boolean(liveQuotaState.gemini.unavailable);
    const g5Locked = Boolean(liveQuotaState.gemini.fiveHourDisabled || gUnavail);
    const cW = liveQuotaState.claude.weeklyPercent;
    const c5 = liveQuotaState.claude.fiveHourPercent;
    const cUnavail = Boolean(liveQuotaState.claude.unavailable);
    const c5Locked = Boolean(liveQuotaState.claude.fiveHourDisabled || cUnavail);

    // ⚡ Dirty-check signature: eliminates redundant StatusBar IPC broadcasts every 1.5s when idle
    const sig = [
        lang, pal.mode, pal.bgHex, tipPal.mode, tipPal.bgHex, showGemini, showClaude, showSpeed, hideIdleSpd, compact, clickCmd, warnPct, critPct,
        liveQuotaState.isLive, liveQuotaState.isLoading, liveQuotaState.dataSource, liveQuotaState.diagnosticCode, liveQuotaState.lastSyncTime,
        gW, g5, g5Locked, gUnavail, cW, c5, c5Locked, cUnavail,
        liveQuotaState.gemini.weeklyTimeRemPct, liveQuotaState.claude.weeklyTimeRemPct,
        liveQuotaState.gemini.depletionEta && liveQuotaState.gemini.depletionEta.textEn,
        liveQuotaState.claude.depletionEta && liveQuotaState.claude.depletionEta.textEn,
        liveQuotaState.gemini.weeklyResetTimeZh, liveQuotaState.gemini.fiveHourResetTimeZh,
        liveQuotaState.claude.weeklyResetTimeZh, liveQuotaState.claude.fiveHourResetTimeZh,
        liveSpeedState.isStreaming, liveSpeedState.currentTps, liveSpeedState.lastStepTps, liveSpeedState.peakTps, liveSpeedState.latencyMs,
        tokenAnalyticsState.activeTotalFormatted, tokenAnalyticsState.activeWorkspace,
        tokenAnalyticsState.activeContextFormatted, tokenAnalyticsState.activeCachedPercent,
        tokenAnalyticsState.globalTotalFormatted
    ].join('|');

    if (!force && sig === lastRenderSignature) return;
    lastRenderSignature = sig;

    [sbGIcon, sbGWeekVal, sbG5h, sbCIcon, sbCWeekVal, sbC5h, sbSpeedIcon, sbSpeedVal].forEach(it => {
        it.command = clickCmd;
    });

    const tip = buildUnifiedTooltip(lang, liveQuotaState, liveSpeedState, tokenAnalyticsState);

    // 1. Google Gemini
    if (showGemini) {
        sbGIcon.text = `$(gemini-icon)`;
        sbGIcon.color = pal.gemini;
        sbGIcon.backgroundColor = undefined;
        sbGIcon.tooltip = tip;
        sbGIcon.show();

        sbGWeekVal.text = gW !== null ? `${gW}%` : (liveQuotaState.isLoading ? `...` : `--%`);
        sbGWeekVal.color = getNumberAlertColor(gW, warnPct, critPct, pal);
        sbGWeekVal.backgroundColor = getAlertBackgroundColor(gW, critPct, pal);
        sbGWeekVal.tooltip = tip;
        sbGWeekVal.show();

        if (compact) {
            sbG5h.hide();
        } else if (g5Locked) {
            sbG5h.text = `(5h --)`;
            sbG5h.color = pal.muted;
            sbG5h.backgroundColor = undefined;
            sbG5h.tooltip = tip;
            sbG5h.show();
        } else {
            const g5Str = g5 !== null ? `${g5}%` : (liveQuotaState.isLoading ? `...` : `--%`);
            sbG5h.text = `(5h ${g5Str})`;
            sbG5h.color = getNumberAlertColor(g5, warnPct, critPct, pal);
            sbG5h.backgroundColor = getAlertBackgroundColor(g5, critPct, pal);
            sbG5h.tooltip = tip;
            sbG5h.show();
        }
    } else {
        sbGIcon.hide();
        sbGWeekVal.hide();
        sbG5h.hide();
    }

    // 2. Anthropic Claude
    if (showClaude) {
        sbCIcon.text = `$(claude-icon)`;
        sbCIcon.color = pal.claude;
        sbCIcon.backgroundColor = undefined;
        sbCIcon.tooltip = tip;
        sbCIcon.show();

        sbCWeekVal.text = cUnavail ? `--` : (cW !== null ? `${cW}%` : (liveQuotaState.isLoading ? `...` : `--%`));
        sbCWeekVal.color = cUnavail ? pal.muted : getNumberAlertColor(cW, warnPct, critPct, pal);
        sbCWeekVal.backgroundColor = cUnavail ? undefined : getAlertBackgroundColor(cW, critPct, pal);
        sbCWeekVal.tooltip = tip;
        sbCWeekVal.show();

        if (compact || cUnavail) {
            sbC5h.hide();
        } else if (c5Locked) {
            sbC5h.text = `(5h --)`;
            sbC5h.color = pal.muted;
            sbC5h.backgroundColor = undefined;
            sbC5h.tooltip = tip;
            sbC5h.show();
        } else {
            const c5Str = c5 !== null ? `${c5}%` : (liveQuotaState.isLoading ? `...` : `--%`);
            sbC5h.text = `(5h ${c5Str})`;
            sbC5h.color = getNumberAlertColor(c5, warnPct, critPct, pal);
            sbC5h.backgroundColor = getAlertBackgroundColor(c5, critPct, pal);
            sbC5h.tooltip = tip;
            sbC5h.show();
        }
    } else {
        sbCIcon.hide();
        sbCWeekVal.hide();
        sbC5h.hide();
    }

    // 3. Speed (optionally auto-hides when idle to save status bar width)
    if (showSpeed && (!hideIdleSpd || liveSpeedState.isStreaming)) {
        sbSpeedIcon.text = `$(zap)`;
        sbSpeedIcon.color = liveSpeedState.isStreaming ? pal.speedActive : pal.muted;
        sbSpeedIcon.backgroundColor = undefined;
        sbSpeedIcon.tooltip = tip;
        sbSpeedIcon.show();

        if (liveSpeedState.isStreaming) {
            sbSpeedVal.text = `${liveSpeedState.currentTps} t/s`;
            sbSpeedVal.color = pal.speedActive;
        } else {
            sbSpeedVal.text = `0 t/s`;
            sbSpeedVal.color = pal.muted;
        }
        sbSpeedVal.backgroundColor = undefined;
        sbSpeedVal.tooltip = tip;
        sbSpeedVal.show();
    } else {
        sbSpeedIcon.hide();
        sbSpeedVal.hide();
    }
}

module.exports = {
    initStatusBarItems,
    resolveStatusBarClickCommand,
    renderStatusBar,
    buildUnifiedTooltip,
    escapeTooltipInlineText,
    getNumberAlertColor,
    getStatusBarPalette,
    getTooltipPalette,
    getThemePalette,
    invalidateThemeCache
};
