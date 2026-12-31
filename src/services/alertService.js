let vscode = null;
try {
    vscode = require('vscode');
} catch (_) {
    /* Explicit safe fallback: standalone unit tests */
    vscode = null;
}

/**
 * Edge-triggered quota threshold & 5h full-recovery alert engine.
 * Establishes baseline on first live sync so startup never spams notifications.
 */
const prevSnapshot = {
    initialized: false,
    gemini: { w: null, f: null, fLocked: false },
    claude: { w: null, f: null, fLocked: false }
};

let persistentAlertStorage = null;
const ALERT_DEDUPE_WINDOW_MS = 120000;

function initAlertServiceStorage(globalState) {
    persistentAlertStorage = globalState || null;
}

function resetAlertTracker(clearStorage = false) {
    prevSnapshot.initialized = false;
    prevSnapshot.gemini = { w: null, f: null, fLocked: false };
    prevSnapshot.claude = { w: null, f: null, fLocked: false };
    if (clearStorage) {
        persistentAlertStorage = null;
    }
}

function shouldSuppressCrossWindowAlert(ev, nowMs = Date.now()) {
    if (!persistentAlertStorage || typeof persistentAlertStorage.get !== 'function') return false;
    try {
        const key = `${ev.pool}:${ev.type}`;
        const raw = persistentAlertStorage.get('agPrivateCockpit.alertDedupeV1', {});
        const map = (raw && typeof raw === 'object') ? Object.assign({}, raw) : {};
        const lastTs = Number(map[key]) || 0;
        if (lastTs > 0 && (nowMs - lastTs) < ALERT_DEDUPE_WINDOW_MS) {
            return true;
        }
        map[key] = nowMs;
        // Prune expired keys
        for (const k of Object.keys(map)) {
            if (nowMs - (Number(map[k]) || 0) > ALERT_DEDUPE_WINDOW_MS * 4) delete map[k];
        }
        if (typeof persistentAlertStorage.update === 'function') {
            persistentAlertStorage.update('agPrivateCockpit.alertDedupeV1', map);
        }
    } catch (_) { /* Explicit safe fallback: non-blocking */ }
    return false;
}

function evaluatePoolTransitions(poolKey, displayName, pool, prev, critPct, isZh) {
    const events = [];
    if (!pool || pool.unavailable) return events;

    const w = typeof pool.weeklyPercent === 'number' ? pool.weeklyPercent : null;
    const fLocked = Boolean(pool.fiveHourDisabled);
    const f = (!fLocked && typeof pool.fiveHourPercent === 'number') ? pool.fiveHourPercent : null;

    // 1. Weekly Exhausted edge (dropped from >0 to 0)
    if (w === 0 && prev.w !== null && prev.w > 0) {
        const reset = isZh ? (pool.weeklyResetTimeZh || '') : (pool.weeklyResetTimeEn || '');
        events.push({
            level: 'warn',
            pool: poolKey,
            type: 'weekly-exhausted',
            message: isZh
                ? `[Antigravity 驾驶舱] ${displayName} 7 天周额度已耗尽 (0%)${reset ? `，预计 ${reset} 重置` : ''}。`
                : `[Antigravity Cockpit] ${displayName} weekly quota exhausted (0%)${reset ? ` — resets ${reset}` : ''}.`
        });
    } else if (w !== null && w > 0 && w < critPct && prev.w !== null && prev.w >= critPct) {
        // 2. Weekly Critical threshold crossing
        events.push({
            level: 'warn',
            pool: poolKey,
            type: 'weekly-critical',
            message: isZh
                ? `[Antigravity 驾驶舱] ${displayName} 7 天周额度降至 ${w}%（低于 ${critPct}% 告警线）。`
                : `[Antigravity Cockpit] ${displayName} weekly quota dropped to ${w}% (below ${critPct}% alert threshold).`
        });
    }

    // 3. 5h Sprint Critical threshold crossing (only if weekly isn't already exhausted)
    if (f !== null && f < critPct && prev.f !== null && prev.f >= critPct && (w === null || w > 0)) {
        const reset5 = isZh ? (pool.fiveHourResetTimeZh || '') : (pool.fiveHourResetTimeEn || '');
        events.push({
            level: 'warn',
            pool: poolKey,
            type: '5h-critical',
            message: isZh
                ? `[Antigravity 驾驶舱] ${displayName} 5 小时冲刺额度降至 ${f}%${reset5 ? `（${reset5} 刷新）` : ''}。`
                : `[Antigravity Cockpit] ${displayName} 5-hour sprint quota dropped to ${f}%${reset5 ? ` (resets ${reset5})` : ''}.`
        });
    }

    // 4. 5h Sprint Full Recovery edge (was depleted <= 70% or locked, now back to 100%)
    if (f === 100 && !fLocked && ((prev.f !== null && prev.f <= 70) || prev.fLocked)) {
        events.push({
            level: 'info',
            pool: poolKey,
            type: '5h-recovered',
            message: isZh
                ? `[Antigravity 驾驶舱] ${displayName} 5 小时冲刺额度已满血恢复 (100%)。`
                : `[Antigravity Cockpit] ${displayName} 5-hour sprint quota fully restored (100%).`
        });
    }

    return events;
}

function evaluateQuotaAlerts(liveQuotaState, lang, onOpenDashboard) {
    if (!liveQuotaState || !liveQuotaState.isLive) return [];

    let enabled = true;
    let critPct = 20;
    try {
        if (vscode && vscode.workspace) {
            const cfg = vscode.workspace.getConfiguration('agPrivateCockpit');
            enabled = cfg.get('enableNotifications', true);
            critPct = cfg.get('criticalThreshold', 20);
        }
    } catch (_) { /* Explicit safe fallback */ }

    const g = liveQuotaState.gemini || {};
    const c = liveQuotaState.claude || {};
    const nextG = {
        w: (!g.unavailable && typeof g.weeklyPercent === 'number') ? g.weeklyPercent : null,
        f: (!g.unavailable && !g.fiveHourDisabled && typeof g.fiveHourPercent === 'number') ? g.fiveHourPercent : null,
        fLocked: Boolean(g.fiveHourDisabled)
    };
    const nextC = {
        w: (!c.unavailable && typeof c.weeklyPercent === 'number') ? c.weeklyPercent : null,
        f: (!c.unavailable && !c.fiveHourDisabled && typeof c.fiveHourPercent === 'number') ? c.fiveHourPercent : null,
        fLocked: Boolean(c.fiveHourDisabled)
    };

    if (!prevSnapshot.initialized) {
        prevSnapshot.initialized = true;
        prevSnapshot.gemini = nextG;
        prevSnapshot.claude = nextC;
        return [];
    }

    const isZh = lang === 'zh';
    const events = [
        ...evaluatePoolTransitions('gemini', 'Google Gemini', g, prevSnapshot.gemini, critPct, isZh),
        ...evaluatePoolTransitions('claude', 'Anthropic Claude', c, prevSnapshot.claude, critPct, isZh)
    ];

    prevSnapshot.gemini = nextG;
    prevSnapshot.claude = nextC;

    const emitted = [];
    const nowMs = Date.now();
    for (const ev of events) {
        if (!shouldSuppressCrossWindowAlert(ev, nowMs)) {
            emitted.push(ev);
        }
    }

    if (!enabled || emitted.length === 0 || !vscode || !vscode.window) {
        return emitted;
    }

    const actionLbl = isZh ? '打开驾驶舱' : 'Open Dashboard';
    for (const ev of emitted) {
        const showFn = ev.level === 'warn'
            ? vscode.window.showWarningMessage
            : vscode.window.showInformationMessage;
        if (typeof showFn === 'function') {
            Promise.resolve(showFn.call(vscode.window, ev.message, actionLbl)).then(sel => {
                if (sel === actionLbl && typeof onOpenDashboard === 'function') {
                    onOpenDashboard();
                }
            }).catch(() => { /* Explicit safe fallback */ });
        }
    }

    return emitted;
}

module.exports = {
    initAlertServiceStorage,
    evaluateQuotaAlerts,
    evaluatePoolTransitions,
    resetAlertTracker
};
