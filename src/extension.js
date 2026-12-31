const vscode = require('vscode');
const { getEffectiveLang } = require('./utils/i18n');
const { liveQuotaState, fetchLiveQuota, restoreSavedQuotaState, refreshPoolLiveCountdowns, initQuotaServiceStorage } = require('./services/quotaService');
const { liveSpeedState, updateLiveSpeedEngine, initSpeedEngineStorage } = require('./services/speedEngine');
const { tokenAnalyticsState, computeLiveTokenAnalytics, initTokenScannerStorage, buildAuditExportData } = require('./services/tokenScanner');
const { initAlertServiceStorage, evaluateQuotaAlerts } = require('./services/alertService');
const { initStatusBarItems, renderStatusBar, invalidateThemeCache } = require('./ui/statusBar');
const { showDashboard, registerSidebarView, updateDashboardIfOpen, exportAuditDialog, showQuickOverview } = require('./ui/dashboard');

let refreshTimer;
let speedTimer;
let currentLang = 'auto';
let lastQuotaFetchAt = 0;
let wasStreaming = false;

function activate(context) {
    const extVersion = (context.extension && context.extension.packageJSON) ? context.extension.packageJSON.version : '2.2.0';
    console.log(`[Antigravity Private Cockpit] v${extVersion} 激活`);

    initQuotaServiceStorage(context.globalState);
    initTokenScannerStorage(context.globalState);
    initSpeedEngineStorage(context.globalState);
    initAlertServiceStorage(context.globalState);

    currentLang = context.globalState.get('agPrivateCockpit.lang', getEffectiveLang());
    computeLiveTokenAnalytics();

    const lastSavedState = context.globalState.get('agPrivateCockpit.lastLiveState', null);
    if (lastSavedState) {
        restoreSavedQuotaState(lastSavedState, liveQuotaState);
    }

    initStatusBarItems(context, 'agPrivateCockpit.openDashboard');

    const runExportAudit = () => {
        const payload = buildAuditExportData(tokenAnalyticsState, liveQuotaState, liveSpeedState);
        exportAuditDialog(payload, currentLang);
    };

    const handleDashboardCommand = (cmd, payload) => {
        if (cmd === 'refresh') fetchAndRefresh(context, true);
        else if (cmd === 'openSettings') vscode.commands.executeCommand('agPrivateCockpit.openNativeSettings');
        else if (cmd === 'toggleLang') setLanguage(context, currentLang === 'zh' ? 'en' : 'zh');
        else if (cmd === 'openOfficialModelsDoc') vscode.env.openExternal(vscode.Uri.parse('https://antigravity.google/docs/models'));
        else if (cmd === 'exportAudit') runExportAudit();
        else if (cmd === 'copyText' && payload && vscode.env && vscode.env.clipboard) {
            vscode.env.clipboard.writeText(String(payload));
        }
    };

    registerSidebarView(
        context,
        () => ({ quota: liveQuotaState, speed: liveSpeedState, tokens: tokenAnalyticsState, lang: currentLang }),
        handleDashboardCommand
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('agPrivateCockpit.openDashboard', () => {
            showDashboard(context, liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, handleDashboardCommand);
        }),
        vscode.commands.registerCommand('agPrivateCockpit.quickOverview', () => {
            showQuickOverview(context, liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, {
                onOpenDashboard: () => vscode.commands.executeCommand('agPrivateCockpit.openDashboard'),
                onExportAudit: runExportAudit,
                onOpenModelsDoc: () => vscode.commands.executeCommand('agPrivateCockpit.openModelsDoc'),
                onToggleLang: () => setLanguage(context, currentLang === 'zh' ? 'en' : 'zh'),
                onOpenSettings: () => vscode.commands.executeCommand('agPrivateCockpit.openNativeSettings'),
                onRefresh: () => fetchAndRefresh(context, true)
            });
        }),
        vscode.commands.registerCommand('agPrivateCockpit.exportAudit', runExportAudit),
        vscode.commands.registerCommand('agPrivateCockpit.refresh', () => fetchAndRefresh(context, true)),
        vscode.commands.registerCommand('agPrivateCockpit.toggleLang', () => {
            setLanguage(context, currentLang === 'zh' ? 'en' : 'zh');
        }),
        vscode.commands.registerCommand('agPrivateCockpit.openNativeSettings', () => {
            vscode.commands.executeCommand('workbench.action.openSettings', '@ext:DF-Guan.antigravity-cockpit');
        }),
        vscode.commands.registerCommand('agPrivateCockpit.openModelsDoc', () => {
            vscode.env.openExternal(vscode.Uri.parse('https://antigravity.google/docs/models'));
        })
    );

    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration(e => {
            if (e.affectsConfiguration('workbench.colorTheme') || e.affectsConfiguration('workbench.colorCustomizations')) {
                invalidateThemeCache();
                renderStatusBar(currentLang, liveQuotaState, liveSpeedState, tokenAnalyticsState, true);
                updateDashboardIfOpen(liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, true);
            }
            if (e.affectsConfiguration('agPrivateCockpit')) {
                if (e.affectsConfiguration('agPrivateCockpit.defaultLanguage')) {
                    currentLang = getEffectiveLang();
                    context.globalState.update('agPrivateCockpit.lang', currentLang);
                }
                restartAutoRefresh(context);
                renderStatusBar(currentLang, liveQuotaState, liveSpeedState, tokenAnalyticsState, true);
                updateDashboardIfOpen(liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, true);
            }
        })
    );

    const onThemeSurfaceChanged = () => {
        invalidateThemeCache();
        renderStatusBar(currentLang, liveQuotaState, liveSpeedState, tokenAnalyticsState, true);
    };
    if (typeof vscode.window.onDidChangeActiveColorTheme === 'function') {
        context.subscriptions.push(vscode.window.onDidChangeActiveColorTheme(onThemeSurfaceChanged));
    }
    if (typeof vscode.workspace.onDidChangeWorkspaceFolders === 'function') {
        context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(onThemeSurfaceChanged));
    }
    if (vscode.debug && typeof vscode.debug.onDidChangeActiveDebugSession === 'function') {
        context.subscriptions.push(vscode.debug.onDidChangeActiveDebugSession(onThemeSurfaceChanged));
    }

    renderStatusBar(currentLang, liveQuotaState, liveSpeedState, tokenAnalyticsState, true);
    fetchAndRefresh(context, false);
    restartAutoRefresh(context);

    // ⚡ Ultra-low-overhead velocity & adaptive hydration loop (3s while hydrating DBs, 30s deep idle)
    let idleHeartbeatCount = 0;
    speedTimer = setInterval(() => {
        const speed = updateLiveSpeedEngine();
        const isStreaming = Boolean(speed && speed.isStreaming);
        const isLanding = Boolean(speed && speed.consecutiveIdleCount <= 2);
        const hasDelta = Boolean(speed && speed.hasPhysicalDelta);
        const hydrationDue = Boolean(tokenAnalyticsState.hasPendingHydration) && idleHeartbeatCount >= 1;

        if (wasStreaming && !isStreaming) {
            fetchAndRefresh(context, false);
        }
        wasStreaming = isStreaming;

        if (isStreaming || isLanding || hasDelta || hydrationDue || idleHeartbeatCount >= 19) {
            idleHeartbeatCount = 0;
            computeLiveTokenAnalytics();
            refreshPoolLiveCountdowns(liveQuotaState.gemini, 'gW');
            refreshPoolLiveCountdowns(liveQuotaState.claude, 'cW');
            renderStatusBar(currentLang, liveQuotaState, liveSpeedState, tokenAnalyticsState, false);
            updateDashboardIfOpen(liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, false);
        } else {
            idleHeartbeatCount++;
        }
    }, 1500);
    context.subscriptions.push({ dispose: () => { if (speedTimer) clearInterval(speedTimer); } });

    return {
        getQuotaState: () => liveQuotaState,
        getSpeedState: () => liveSpeedState,
        getTokenAnalytics: () => tokenAnalyticsState,
        refresh: () => fetchAndRefresh(context, true)
    };
}

async function fetchAndRefresh(context, manual = false) {
    const now = Date.now();
    if (!manual && liveQuotaState.isLive && !liveSpeedState.isStreaming && !liveSpeedState.hasPhysicalDelta) {
        const cfg = vscode.workspace.getConfiguration('agPrivateCockpit');
        const configuredMs = Math.max(5, cfg.get('refreshIntervalSeconds', 15)) * 1000;
        const idleMinInterval = Math.max(configuredMs, 45000);
        if (lastQuotaFetchAt > 0 && (now - lastQuotaFetchAt) < idleMinInterval) {
            refreshPoolLiveCountdowns(liveQuotaState.gemini, 'gW');
            refreshPoolLiveCountdowns(liveQuotaState.claude, 'cW');
            renderStatusBar(currentLang, liveQuotaState, liveSpeedState, tokenAnalyticsState, false);
            updateDashboardIfOpen(liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, false);
            return;
        }
    }

    lastQuotaFetchAt = now;
    computeLiveTokenAnalytics();
    await fetchLiveQuota(context, liveSpeedState);
    evaluateQuotaAlerts(liveQuotaState, currentLang, () => vscode.commands.executeCommand('agPrivateCockpit.openDashboard'));
    renderStatusBar(currentLang, liveQuotaState, liveSpeedState, tokenAnalyticsState, false);
    updateDashboardIfOpen(liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, false);

    if (manual) {
        const isZh = currentLang === 'zh';
        const statusText = liveQuotaState.isLive
            ? (isZh ? '实时数据同步成功' : 'Native live quota synced')
            : (isZh ? '配额已更新' : 'Quota updated');
        vscode.window.showInformationMessage(`[Antigravity Private Cockpit] ${statusText} (${liveQuotaState.lastSyncTime})`);
    }
}

function restartAutoRefresh(context) {
    if (refreshTimer) clearInterval(refreshTimer);
    const cfg = vscode.workspace.getConfiguration('agPrivateCockpit');
    const interval = Math.max(5, cfg.get('refreshIntervalSeconds', 15)) * 1000;
    refreshTimer = setInterval(() => fetchAndRefresh(context, false), interval);
    if (context && !context._cockpitDisposeAdded) {
        context._cockpitDisposeAdded = true;
        context.subscriptions.push({
            dispose: () => {
                if (refreshTimer) clearInterval(refreshTimer);
            }
        });
    }
}

function setLanguage(context, lang) {
    currentLang = lang;
    context.globalState.update('agPrivateCockpit.lang', lang);
    renderStatusBar(currentLang, liveQuotaState, liveSpeedState, tokenAnalyticsState, true);
    updateDashboardIfOpen(liveQuotaState, liveSpeedState, tokenAnalyticsState, currentLang, true);
    vscode.window.showInformationMessage(lang === 'zh' ? '已切换至中文' : 'Switched to English');
}

function deactivate() {
    if (refreshTimer) clearInterval(refreshTimer);
    if (speedTimer) clearInterval(speedTimer);
}

module.exports = { activate, deactivate };
