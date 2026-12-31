'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const vscode = require('vscode');
const { renderDashboardHtml } = require('./dashboardView');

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

        // Zero-cost background tab gating: flush deferred full or live update instantly when tab regains visibility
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
        if (currentPanel.visible === false) {
            const prevForce = Boolean(pendingSyncSnapshot && pendingSyncSnapshot.forceFullRender);
            pendingSyncSnapshot = {
                quota: liveQuotaState,
                speed: liveSpeedState,
                tokens: tokenAnalyticsState,
                lang: currentLang,
                forceFullRender: Boolean(forceFullRender || prevForce || currentLang !== lastRenderedLang)
            };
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
        if (currentSidebarView.visible === false) {
            const prevForce = Boolean(pendingSidebarSnapshot && pendingSidebarSnapshot.forceFullRender);
            pendingSidebarSnapshot = {
                quota: liveQuotaState,
                speed: liveSpeedState,
                tokens: tokenAnalyticsState,
                lang: currentLang,
                forceFullRender: Boolean(forceFullRender || prevForce || currentLang !== lastSidebarLang)
            };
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

async function exportAuditDialog(exportPayload, currentLang) {
    if (!exportPayload || !vscode.window) return false;
    const isZh = currentLang === 'zh';
    const picked = await vscode.window.showQuickPick(
        isZh ? [
            { label: '$(table) 导出 CSV 表格 (.csv)', description: '适合 Excel / 表格分析本机各会话 Token 与 KV-Cache 明细', format: 'csv' },
            { label: '$(json) 导出 JSON 完整快照 (.json)', description: '包含配额、预测 ETA、7 天每日吞吐、项目汇总与会话明细', format: 'json' }
        ] : [
            { label: '$(table) Export CSV Ledger (.csv)', description: 'Spreadsheet-ready per-session tokens, turns & KV-Cache table', format: 'csv' },
            { label: '$(json) Export JSON Audit Snapshot (.json)', description: 'Full quota, depletion ETA, 7-day burn, workspaces & session ledger', format: 'json' }
        ],
        { placeHolder: isZh ? '选择本地审计导出格式（100% 本地落盘，不含本机路径）' : 'Choose local audit export format (100% offline, sanitized)' }
    );
    if (!picked || !picked.format) return false;

    const ext = picked.format;
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const defaultDir = (vscode.workspace && Array.isArray(vscode.workspace.workspaceFolders) && vscode.workspace.workspaceFolders[0])
        ? vscode.workspace.workspaceFolders[0].uri.fsPath
        : os.homedir();
    const defaultUri = vscode.Uri && typeof vscode.Uri.file === 'function'
        ? vscode.Uri.file(path.join(defaultDir, `antigravity-cockpit-audit-${stamp}.${ext}`))
        : undefined;

    if (typeof vscode.window.showSaveDialog !== 'function') return false;
    const targetUri = await vscode.window.showSaveDialog({
        defaultUri,
        saveLabel: isZh ? '保存本地审计文件' : 'Save Local Audit File',
        filters: ext === 'csv'
            ? { 'CSV Files': ['csv'] }
            : { 'JSON Files': ['json'] }
    });
    if (!targetUri || !targetUri.fsPath) return false;

    try {
        const content = ext === 'csv' ? exportPayload.csv : exportPayload.json;
        fs.writeFileSync(targetUri.fsPath, content, 'utf8');
        vscode.window.showInformationMessage(
            isZh
                ? `[Antigravity 驾驶舱] 已保存本地审计文件: ${path.basename(targetUri.fsPath)}`
                : `[Antigravity Cockpit] Saved local audit file: ${path.basename(targetUri.fsPath)}`
        );
        return true;
    } catch (err) {
        if (typeof vscode.window.showErrorMessage === 'function') {
            vscode.window.showErrorMessage(`[Antigravity Private Cockpit] Export failed: ${err.message}`);
        }
        return false;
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
        { label: `$(export) 导出本地审计账单 (CSV / JSON)`, description: '将本机会话与项目统计保存为离线文件' },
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
        { label: `$(export) Export Local Audit (CSV / JSON)`, description: 'Save sanitized session & workspace ledger offline' },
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
        } else if (txt.includes('导出本地审计') || txt.includes('Export Local Audit')) {
            if (callbacks.onExportAudit) callbacks.onExportAudit();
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

module.exports = {
    showDashboard,
    registerSidebarView,
    updateDashboardIfOpen,
    exportAuditDialog,
    showQuickOverview,
    renderDashboardHtml
};
