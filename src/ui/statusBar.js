const vscode = require('vscode');

let sbGIcon, sbGWeekVal, sbG5h;
let sbCIcon, sbCWeekVal, sbC5h;
let sbSpeedIcon, sbSpeedVal;
let lastRenderSignature = '';

function isLightTheme() {
    try {
        const theme = vscode.window && vscode.window.activeColorTheme;
        if (!theme) return false;
        const kind = theme.kind;
        const ctk = vscode.ColorThemeKind || { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 };
        return kind === ctk.Light || kind === ctk.HighContrastLight;
    } catch (_) {
        /* Explicit safe fallback: default to dark palette */
        return false;
    }
}

function getThemePalette() {
    if (isLightTheme()) {
        return {
            mode: 'light',
            gemini: '#2563EB',
            claude: '#C25532',
            ok: '#15803D',
            warn: '#B45309',
            crit: '#DC2626',
            muted: '#59534A',
            track: '#9E9689',
            speedActive: '#2563EB'
        };
    }
    return {
        mode: 'dark',
        gemini: '#60A5FA',
        claude: '#E07A57',
        ok: '#4ADE80',
        warn: '#FBBF24',
        crit: '#F87171',
        muted: '#9CA3AF',
        track: '#3E4450',
        speedActive: '#60A5FA'
    };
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
    const allItems = [sbGIcon, sbGWeekVal, sbG5h, sbCIcon, sbCWeekVal, sbC5h, sbSpeedIcon, sbSpeedVal];
    allItems.forEach(item => {
        item.command = onClickCommand || 'agPrivateCockpit.openDashboard';
        context.subscriptions.push(item);
    });
}

function getNumberAlertColor(pct, warnPct, critPct) {
    if (pct === null || pct === undefined) return undefined;
    const pal = getThemePalette();
    if (pct < critPct) return pal.crit;
    if (pct < warnPct) return pal.warn;
    return pal.ok;
}

function compactModelLabel(name, stripPrefix) {
    let s = String(name || '').replace(/\s*\(Thinking\)\s*/i, '').trim();
    if (stripPrefix) {
        s = s.replace(new RegExp(`^${stripPrefix}\\s+`, 'i'), '');
    }
    return s;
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
        .replace(/^in\s+/i, '')
        .replace(/\s*days?,?\s*/gi, 'd ')
        .replace(/\s*hours?,?\s*/gi, 'h ')
        .replace(/\s*minutes?\b|\s*mins?\b/gi, 'm')
        .replace(/\s+/g, ' ')
        .trim();
}

function renderHairlineBar(pct, fillColor, trackColor) {
    const total = 14;
    const val = (pct === null || pct === undefined) ? 0 : Math.max(0, Math.min(100, pct));
    const filled = Math.round((val / 100) * total);
    const empty = total - filled;
    const filledStr = filled > 0 ? `<span style="color:${fillColor};">${'━'.repeat(filled)}</span>` : '';
    const emptyStr = empty > 0 ? `<span style="color:${trackColor};">${'━'.repeat(empty)}</span>` : '';
    return `${filledStr}${emptyStr}`;
}

function formatAlignedPct(pct, warnPct, critPct, pal) {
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
    const pal = getThemePalette();

    const tip = new vscode.MarkdownString();
    tip.isTrusted = true;
    tip.supportThemeIcons = true;
    tip.supportHtml = true;

    const gW = liveQuotaState.gemini.weeklyPercent;
    const g5 = liveQuotaState.gemini.fiveHourPercent;
    const cW = liveQuotaState.claude.weeklyPercent;
    const c5 = liveQuotaState.claude.fiveHourPercent;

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

    const gWReset = compactResetText(isZh ? liveQuotaState.gemini.weeklyResetTimeZh : liveQuotaState.gemini.weeklyResetTimeEn, isZh);
    const g5Reset = compactResetText(isZh ? liveQuotaState.gemini.fiveHourResetTimeZh : liveQuotaState.gemini.fiveHourResetTimeEn, isZh);
    const cWReset = compactResetText(isZh ? liveQuotaState.claude.weeklyResetTimeZh : liveQuotaState.claude.weeklyResetTimeEn, isZh);
    const c5Reset = compactResetText(isZh ? liveQuotaState.claude.fiveHourResetTimeZh : liveQuotaState.claude.fiveHourResetTimeEn, isZh);

    const gWCol = pickBarColor(gW, pal.gemini);
    const g5Col = pickBarColor(g5, pal.gemini);
    const cWCol = pickBarColor(cW, pal.claude);
    const c5Col = pickBarColor(c5, pal.claude);

    const title = isZh ? 'Antigravity 配额驾驶舱' : 'Antigravity Quota Cockpit';
    const syncText = liveQuotaState.isLive
        ? (isZh ? '实时同频' : 'Live')
        : (liveQuotaState.isLoading ? (isZh ? '同步中' : 'Syncing') : (isZh ? '就绪' : 'Ready'));
    const syncColor = liveQuotaState.isLive ? pal.ok : pal.muted;

    const lbl7d = isZh ? '7 天额度' : 'Weekly';
    const lbl5h = isZh ? '5 小时' : '5-Hour';
    const dotSep = `<span style="color:${pal.muted};">&nbsp;&nbsp;·&nbsp;&nbsp;</span>`;

    // Header
    tip.appendMarkdown(
        `$(dashboard) **${title}**&nbsp;&nbsp;&nbsp;` +
        `<span style="color:${syncColor};">● ${syncText}</span>` +
        `<span style="color:${pal.muted};">&nbsp;·&nbsp;${liveQuotaState.lastSyncTime}</span>\n\n`
    );

    tip.appendMarkdown(`---\n\n`);

    // Google Gemini Block
    tip.appendMarkdown(
        `<span style="color:${pal.gemini};">$(gemini-icon)</span> **Google Gemini**  \n` +
        `<span style="color:${pal.muted};">${gModelsShort}</span>\n\n`
    );
    tip.appendMarkdown(
        `<table>` +
        `<tr>` +
        `<td><span style="color:${pal.muted};">${lbl7d}</span>&nbsp;&nbsp;&nbsp;</td>` +
        `<td>${renderHairlineBar(gW, gWCol, pal.track)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td align="right">${formatAlignedPct(gW, warnPct, critPct, pal)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td><span style="color:${gW >= 100 ? pal.ok : pal.muted};">${gWReset}</span></td>` +
        `</tr>` +
        `<tr>` +
        `<td><span style="color:${pal.muted};">${lbl5h}</span>&nbsp;&nbsp;&nbsp;</td>` +
        `<td>${renderHairlineBar(g5, g5Col, pal.track)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td align="right">${formatAlignedPct(g5, warnPct, critPct, pal)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td><span style="color:${g5 >= 100 ? pal.ok : pal.muted};">${g5Reset}</span></td>` +
        `</tr>` +
        `</table>\n\n`
    );

    // Anthropic Claude Block
    tip.appendMarkdown(
        `<span style="color:${pal.claude};">$(claude-icon)</span> **Anthropic Claude**  \n` +
        `<span style="color:${pal.muted};">${cModelsShort}</span>\n\n`
    );
    tip.appendMarkdown(
        `<table>` +
        `<tr>` +
        `<td><span style="color:${pal.muted};">${lbl7d}</span>&nbsp;&nbsp;&nbsp;</td>` +
        `<td>${renderHairlineBar(cW, cWCol, pal.track)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td align="right">${formatAlignedPct(cW, warnPct, critPct, pal)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td><span style="color:${cW >= 100 ? pal.ok : pal.muted};">${cWReset}</span></td>` +
        `</tr>` +
        `<tr>` +
        `<td><span style="color:${pal.muted};">${lbl5h}</span>&nbsp;&nbsp;&nbsp;</td>` +
        `<td>${renderHairlineBar(c5, c5Col, pal.track)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td align="right">${formatAlignedPct(c5, warnPct, critPct, pal)}&nbsp;&nbsp;&nbsp;</td>` +
        `<td><span style="color:${c5 >= 100 ? pal.ok : pal.muted};">${c5Reset}</span></td>` +
        `</tr>` +
        `</table>\n\n`
    );

    tip.appendMarkdown(`---\n\n`);

    // Compact Velocity & Session Telemetry
    const speedCol = liveSpeedState.isStreaming ? pal.speedActive : pal.muted;
    const speedVal = liveSpeedState.isStreaming ? `${liveSpeedState.currentTps} t/s` : '0 t/s';
    const speedStateLbl = liveSpeedState.isStreaming ? (isZh ? '生成中' : 'Streaming') : (isZh ? '待机' : 'Idle');

    if (isZh) {
        tip.appendMarkdown(
            `<span style="color:${speedCol};">$(zap)</span> **${speedVal}**&nbsp;&nbsp;` +
            `<span style="color:${pal.muted};">${speedStateLbl} · 峰值 ${liveSpeedState.peakTps} t/s · ${liveSpeedState.latencyMs}ms</span>  \n` +
            `<span style="color:${pal.muted};">$(database)</span> **${tokenAnalyticsState.activeTotalFormatted}**&nbsp;&nbsp;` +
            `<span style="color:${pal.muted};">当前 ${tokenAnalyticsState.activeRequests}轮 · 输出 ${tokenAnalyticsState.activeOutputFormatted} · 全局 ${tokenAnalyticsState.globalTotalFormatted}</span>\n\n`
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
            `<span style="color:${pal.muted};">${speedStateLbl} · Peak ${liveSpeedState.peakTps} t/s · ${liveSpeedState.latencyMs}ms</span>  \n` +
            `<span style="color:${pal.muted};">$(database)</span> **${tokenAnalyticsState.activeTotalFormatted}**&nbsp;&nbsp;` +
            `<span style="color:${pal.muted};">session · ${tokenAnalyticsState.activeRequests} turns · Out ${tokenAnalyticsState.activeOutputFormatted} · Global ${tokenAnalyticsState.globalTotalFormatted}</span>\n\n`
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
    const compact    = cfg.get('compactStatusBar', false);
    const warnPct    = cfg.get('warningThreshold', 50);
    const critPct    = cfg.get('criticalThreshold', 20);
    const pal        = getThemePalette();

    const gW = liveQuotaState.gemini.weeklyPercent;
    const g5 = liveQuotaState.gemini.fiveHourPercent;
    const cW = liveQuotaState.claude.weeklyPercent;
    const c5 = liveQuotaState.claude.fiveHourPercent;

    // ⚡ Dirty-check signature: eliminates redundant StatusBar IPC broadcasts every 1.5s when idle
    const sig = [
        lang, pal.mode, showGemini, showClaude, showSpeed, compact, warnPct, critPct,
        liveQuotaState.isLive, liveQuotaState.isLoading, liveQuotaState.lastSyncTime,
        gW, g5, cW, c5,
        liveQuotaState.gemini.weeklyResetTimeZh, liveQuotaState.gemini.fiveHourResetTimeZh,
        liveQuotaState.claude.weeklyResetTimeZh, liveQuotaState.claude.fiveHourResetTimeZh,
        liveSpeedState.isStreaming, liveSpeedState.currentTps, liveSpeedState.peakTps, liveSpeedState.latencyMs,
        tokenAnalyticsState.activeTotalFormatted, tokenAnalyticsState.activeRequests, tokenAnalyticsState.globalTotalFormatted
    ].join('|');

    if (!force && sig === lastRenderSignature) return;
    lastRenderSignature = sig;

    const tip = buildUnifiedTooltip(lang, liveQuotaState, liveSpeedState, tokenAnalyticsState);

    // 1. Google Gemini
    if (showGemini) {
        sbGIcon.text = `$(gemini-icon)`;
        sbGIcon.color = pal.gemini;
        sbGIcon.tooltip = tip;
        sbGIcon.show();

        sbGWeekVal.text = gW !== null ? `${gW}%` : (liveQuotaState.isLoading ? `...` : `--%`);
        sbGWeekVal.color = getNumberAlertColor(gW, warnPct, critPct);
        sbGWeekVal.tooltip = tip;
        sbGWeekVal.show();

        if (compact) {
            sbG5h.hide();
        } else {
            const g5Str = g5 !== null ? `${g5}%` : (liveQuotaState.isLoading ? `...` : `--%`);
            sbG5h.text = `(5h ${g5Str})`;
            sbG5h.color = getNumberAlertColor(g5, warnPct, critPct);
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
        sbCIcon.tooltip = tip;
        sbCIcon.show();

        sbCWeekVal.text = cW !== null ? `${cW}%` : (liveQuotaState.isLoading ? `...` : `--%`);
        sbCWeekVal.color = getNumberAlertColor(cW, warnPct, critPct);
        sbCWeekVal.tooltip = tip;
        sbCWeekVal.show();

        if (compact) {
            sbC5h.hide();
        } else {
            const c5Str = c5 !== null ? `${c5}%` : (liveQuotaState.isLoading ? `...` : `--%`);
            sbC5h.text = `(5h ${c5Str})`;
            sbC5h.color = getNumberAlertColor(c5, warnPct, critPct);
            sbC5h.tooltip = tip;
            sbC5h.show();
        }
    } else {
        sbCIcon.hide();
        sbCWeekVal.hide();
        sbC5h.hide();
    }

    // 3. Speed
    if (showSpeed) {
        sbSpeedIcon.text = `$(zap)`;
        sbSpeedIcon.color = liveSpeedState.isStreaming ? pal.speedActive : pal.muted;
        sbSpeedIcon.tooltip = tip;
        sbSpeedIcon.show();

        if (liveSpeedState.isStreaming) {
            sbSpeedVal.text = `${liveSpeedState.currentTps} t/s`;
            sbSpeedVal.color = pal.speedActive;
        } else {
            sbSpeedVal.text = `0 t/s`;
            sbSpeedVal.color = pal.muted;
        }
        sbSpeedVal.tooltip = tip;
        sbSpeedVal.show();
    } else {
        sbSpeedIcon.hide();
        sbSpeedVal.hide();
    }
}

module.exports = {
    initStatusBarItems,
    renderStatusBar,
    buildUnifiedTooltip,
    getNumberAlertColor,
    getThemePalette
};
