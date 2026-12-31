const fs = require('fs');
const path = require('path');
const https = require('https');
const { exec, execFile } = require('child_process');
const { formatTime, formatClockHms, computeCountdownFromIso, formatLocalResetClock } = require('../utils/i18n');

const MODEL_SCHEMA_VERSION = 2200;
const WEEK_WINDOW_MS = 7 * 24 * 3600 * 1000;
const FIVE_HOUR_WINDOW_MS = 5 * 3600 * 1000;
const QUOTA_HISTORY_MAX_POINTS = 168;
const QUOTA_HISTORY_MIN_INTERVAL_MS = 30 * 60 * 1000;

let persistentQuotaStorage = null;
let quotaHistory = [];

function initQuotaServiceStorage(globalState) {
    persistentQuotaStorage = globalState || null;
    if (persistentQuotaStorage && typeof persistentQuotaStorage.get === 'function') {
        try {
            const saved = persistentQuotaStorage.get('agPrivateCockpit.quotaHistoryV1', []);
            if (Array.isArray(saved)) {
                const cutoff = Date.now() - WEEK_WINDOW_MS;
                quotaHistory = saved
                    .filter(p => p && typeof p.ts === 'number' && p.ts >= cutoff)
                    .slice(-QUOTA_HISTORY_MAX_POINTS);
            }
        } catch (_) { /* Explicit safe fallback */ }
    }
}

function getQuotaHistory() {
    return quotaHistory;
}

function recordQuotaHistorySample(gWeekly, cWeekly, nowMs = Date.now()) {
    const gW = (typeof gWeekly === 'number' && !isNaN(gWeekly)) ? gWeekly : null;
    const cW = (typeof cWeekly === 'number' && !isNaN(cWeekly)) ? cWeekly : null;
    if (gW === null && cW === null) return;

    const cutoff = nowMs - WEEK_WINDOW_MS;
    if (quotaHistory.length > 0 && quotaHistory[0].ts < cutoff) {
        quotaHistory = quotaHistory.filter(p => p && p.ts >= cutoff);
    }

    const last = quotaHistory[quotaHistory.length - 1];
    const significantDrop = last && (
        (gW !== null && last.gW !== null && Math.abs(gW - last.gW) >= 2) ||
        (cW !== null && last.cW !== null && Math.abs(cW - last.cW) >= 2)
    );
    if (!last || (nowMs - last.ts) >= QUOTA_HISTORY_MIN_INTERVAL_MS || significantDrop) {
        quotaHistory.push({ ts: nowMs, gW, cW });
        if (quotaHistory.length > QUOTA_HISTORY_MAX_POINTS) {
            quotaHistory = quotaHistory.slice(-QUOTA_HISTORY_MAX_POINTS);
        }
        if (persistentQuotaStorage && typeof persistentQuotaStorage.update === 'function') {
            try {
                persistentQuotaStorage.update('agPrivateCockpit.quotaHistoryV1', quotaHistory);
            } catch (_) { /* Explicit safe fallback */ }
        }
    }
}

function formatEtaDuration(etaHours) {
    if (etaHours < 1) {
        const mins = Math.max(15, Math.round(etaHours * 60));
        return { zh: `约 ${mins} 分钟后触底`, en: `~${mins}m to empty` };
    }
    if (etaHours < 24) {
        const h = etaHours >= 10 ? Math.round(etaHours) : Number(etaHours.toFixed(1));
        return { zh: `约 ${h} 小时后触底`, en: `~${h}h to empty` };
    }
    const d = Number((etaHours / 24).toFixed(1));
    return { zh: `约 ${d} 天后触底`, en: `~${d}d to empty` };
}

/**
 * Predicts whether the weekly quota pool is on track to last until its reset or when it will deplete.
 * Uses observed local history slope when available (>= 2h span & >= 3% drop in current cycle),
 * gracefully falling back to cycle-average burn rate when reset ISO is present.
 */
function computeQuotaDepletionEta(pool, historyArr = quotaHistory, fieldKey = 'gW', nowMs = Date.now()) {
    const empty = { status: 'none', etaHours: null, burnPerDay: null, textZh: '', textEn: '' };
    if (!pool || pool.unavailable) return empty;
    const curPct = typeof pool.weeklyPercent === 'number' ? pool.weeklyPercent : null;
    if (curPct === null || curPct <= 0 || curPct >= 100) return empty;

    let timeRemHours = null;
    let cycleStartMs = 0;
    if (pool.weeklyResetIso) {
        const resetMs = new Date(pool.weeklyResetIso).getTime();
        if (!isNaN(resetMs) && resetMs > nowMs) {
            timeRemHours = (resetMs - nowMs) / 3600000;
            cycleStartMs = resetMs - WEEK_WINDOW_MS;
        }
    }

    let burnPerHour = 0;

    // 1. Observed history slope inside current reset cycle (prefer up to last 48h window)
    if (Array.isArray(historyArr) && historyArr.length >= 2) {
        const validPts = historyArr.filter(p =>
            p && typeof p.ts === 'number' && p.ts <= nowMs &&
            (cycleStartMs === 0 || p.ts >= cycleStartMs) &&
            typeof p[fieldKey] === 'number'
        );
        if (validPts.length >= 2) {
            // Find earliest monotonic point without a reset jump (> +15% upward jump means previous cycle)
            let anchor = validPts[validPts.length - 1];
            const lookbackCutoff = nowMs - 48 * 3600000;
            for (let i = validPts.length - 2; i >= 0; i--) {
                const pt = validPts[i];
                if (pt[fieldKey] + 15 < anchor[fieldKey]) break;
                anchor = pt;
                if (pt.ts <= lookbackCutoff) break;
            }
            const spanHours = (nowMs - anchor.ts) / 3600000;
            const dropPct = anchor[fieldKey] - curPct;
            if (spanHours >= 2 && dropPct >= 3) {
                burnPerHour = dropPct / spanHours;
            }
        }
    }

    // 2. Cycle-average fallback if history doesn't yet span >= 2h
    if (burnPerHour <= 0 && cycleStartMs > 0) {
        const elapsedHours = (nowMs - cycleStartMs) / 3600000;
        const usedPct = 100 - curPct;
        if (elapsedHours >= 4 && usedPct >= 5) {
            burnPerHour = usedPct / elapsedHours;
        }
    }

    if (burnPerHour <= 0) return empty;

    const etaHours = curPct / burnPerHour;
    if (!Number.isFinite(etaHours) || etaHours <= 0) return empty;
    const burnPerDay = Number((burnPerHour * 24).toFixed(1));

    if (timeRemHours !== null && etaHours >= timeRemHours * 1.05) {
        if (curPct >= 88) return empty;
        return {
            status: 'safe',
            etaHours: Number(etaHours.toFixed(1)),
            burnPerDay,
            textZh: '预计可撑至重置 ✓',
            textEn: 'On track to reset ✓'
        };
    }

    if (timeRemHours === null || etaHours < timeRemHours) {
        const fmt = formatEtaDuration(etaHours);
        return {
            status: 'depleting',
            etaHours: Number(etaHours.toFixed(1)),
            burnPerDay,
            textZh: fmt.zh,
            textEn: fmt.en
        };
    }

    return empty;
}

const DEFAULT_GEMINI_MODELS = [
    'Gemini Neon',
    'Gemini Carbon',
    'Gemini Helium',
    'Gemini Hydrogen',
    'Orchestrator'
];

const DEFAULT_CLAUDE_MODELS = [
    'Claude Opus 5.5 (Thinking)',
    'Claude Sonnet 5.5 (Thinking)'
];

function computeWindowTimeRemainingPct(isoResetTime, windowMs) {
    if (!isoResetTime || !windowMs) return null;
    try {
        const diffMs = new Date(isoResetTime).getTime() - Date.now();
        if (isNaN(diffMs) || diffMs <= 0) return 0;
        if (diffMs > windowMs) return 100;
        return Math.max(0, Math.min(100, Math.round((diffMs / windowMs) * 100)));
    } catch (_) {
        /* Explicit safe fallback: non-blocking */
        return null;
    }
}

function computeWeekTimeRemainingPct(isoResetTime) {
    return computeWindowTimeRemainingPct(isoResetTime, WEEK_WINDOW_MS);
}

function computeFiveHourTimeRemainingPct(isoResetTime) {
    return computeWindowTimeRemainingPct(isoResetTime, FIVE_HOUR_WINDOW_MS);
}

// 🔒 Shared state object across modules (Object reference preserved)
const liveQuotaState = {
    schemaVersion: MODEL_SCHEMA_VERSION,
    isLive: false,
    isLoading: true,
    dataSource: 'initializing',
    diagnosticCode: 'ok',
    diagnosticDetail: '',
    lastSyncTime: '--:--:--',
    availableModels: [],
    rawGroups: [],
    geminiModels: [...DEFAULT_GEMINI_MODELS],
    claudeModels: [...DEFAULT_CLAUDE_MODELS],
    gemini: {
        unavailable: false,
        weeklyPercent: 0,
        weeklyResetTimeZh: '7天周期',
        weeklyResetTimeEn: '7-Day Rolling',
        weeklyResetIso: '',
        weeklyResetClock: '',
        weeklyTimeRemPct: null,
        depletionEta: { status: 'none', etaHours: null, textZh: '', textEn: '' },
        fiveHourPercent: 0,
        fiveHourDisabled: false,
        fiveHourResetTimeZh: '5小时滚动刷新',
        fiveHourResetTimeEn: '5-hour rolling reset',
        fiveHourResetIso: '',
        fiveHourResetClock: '',
        fiveHourTimeRemPct: null
    },
    claude: {
        unavailable: false,
        weeklyPercent: 0,
        weeklyResetTimeZh: '7天周期',
        weeklyResetTimeEn: '7-Day Rolling',
        weeklyResetIso: '',
        weeklyResetClock: '',
        weeklyTimeRemPct: null,
        depletionEta: { status: 'none', etaHours: null, textZh: '', textEn: '' },
        fiveHourPercent: 0,
        fiveHourDisabled: false,
        fiveHourResetTimeZh: '5小时滚动刷新',
        fiveHourResetTimeEn: '5-hour rolling reset',
        fiveHourResetIso: '',
        fiveHourResetClock: '',
        fiveHourTimeRemPct: null
    }
};

let cachedPort = null;
let cachedToken = null;
let cachedAgyBin = null;
let agyMissingUntil = 0;
let isFetchingQuota = false;

function findAgyBinary() {
    if (Date.now() < agyMissingUntil) return null;
    if (cachedAgyBin) {
        if (cachedAgyBin === 'agy' || cachedAgyBin === 'agy.exe') return cachedAgyBin;
        try {
            if (fs.existsSync(cachedAgyBin)) return cachedAgyBin;
        } catch (_) { /* Explicit safe fallback: non-blocking */ }
        cachedAgyBin = null;
    }

    const userHome = process.env.USERPROFILE || process.env.HOME || '';
    const execDir = process.execPath ? path.dirname(process.execPath) : '';
    const candidates = process.platform === 'win32'
        ? [
            path.join(userHome, '.gemini', 'bin', 'agy.exe'),
            execDir ? path.resolve(execDir, 'resources', 'bin', 'agy.exe') : '',
            execDir ? path.resolve(execDir, '..', 'resources', 'bin', 'agy.exe') : '',
            path.join(process.env.LOCALAPPDATA || '', 'Programs', 'antigravity', 'resources', 'bin', 'agy.exe'),
            path.join(process.env.LOCALAPPDATA || '', 'Programs', 'antigravity-ide', 'resources', 'bin', 'agy.exe'),
            'agy.exe'
        ]
        : [
            path.join(userHome, '.gemini', 'bin', 'agy'),
            execDir ? path.resolve(execDir, '..', 'Resources', 'app', 'bin', 'agy') : '',
            execDir ? path.resolve(execDir, 'resources', 'bin', 'agy') : '',
            '/usr/local/bin/agy',
            '/opt/homebrew/bin/agy',
            '/Applications/Antigravity.app/Contents/Resources/app/bin/agy',
            'agy'
        ];

    for (const c of candidates) {
        if (!c) continue;
        if (c === 'agy' || c === 'agy.exe') {
            cachedAgyBin = c;
            return c;
        }
        try {
            if (fs.existsSync(c)) {
                cachedAgyBin = c;
                return c;
            }
        } catch (_) { /* Explicit safe fallback: non-blocking */ }
    }
    return null;
}

function queryAgyUsageCli() {
    return new Promise((resolve, reject) => {
        const bin = findAgyBinary();
        if (!bin) {
            const e = new Error('agy CLI binary not found');
            e.diagnosticCode = 'agy-not-found';
            return reject(e);
        }
        const start = Date.now();
        execFile(bin, ['usage', '--json'], { timeout: 8000, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
            const combinedOut = `${stdout || ''}\n${stderr || ''}`;
            const isAuthErr = /unauthenticated|not\s+signed\s+in|not\s+logged\s+in|sign\s+in|login\s+required|unauthorized|no\s+active\s+account/i.test(combinedOut);
            if (err || !stdout) {
                const wrapped = err || new Error('Empty agy usage output');
                if (err && err.code === 'ENOENT') {
                    cachedAgyBin = null;
                    agyMissingUntil = Date.now() + 60000;
                    wrapped.diagnosticCode = 'agy-not-found';
                } else if (isAuthErr) {
                    wrapped.diagnosticCode = 'not-signed-in';
                } else {
                    wrapped.diagnosticCode = 'sync-error';
                }
                return reject(wrapped);
            }
            const elapsed = Date.now() - start;
            try {
                const raw = stdout.trim();
                const jsonStart = raw.indexOf('{');
                const parsed = JSON.parse(jsonStart >= 0 ? raw.slice(jsonStart) : raw);
                if (parsed && parsed.command && parsed.command.data && Array.isArray(parsed.command.data.groups)) {
                    resolve({ source: 'agy-cli', json: parsed, elapsed });
                } else {
                    const e = new Error('Invalid agy usage JSON structure');
                    e.diagnosticCode = isAuthErr ? 'not-signed-in' : 'sync-error';
                    reject(e);
                }
            } catch (parseErr) {
                parseErr.diagnosticCode = isAuthErr ? 'not-signed-in' : 'sync-error';
                reject(parseErr);
            }
        });
    });
}

function extractModelsFromGroupDescription(desc) {
    if (!desc || typeof desc !== 'string') return [];
    const match = desc.match(/models?\s+within\s+this\s+group\s*:\s*(.+)$/i);
    if (!match) return [];
    return match[1]
        .split(/[,，]+/)
        .map(s => s.replace(/\.$/, '').trim())
        .filter(Boolean);
}

function getLiveQuotaState() {
    return liveQuotaState;
}

function stripEffortSuffix(label) {
    return String(label || '')
        .replace(/\s*\((?:low|medium|high|extra(?:\s+high)?|xhigh|max|thinking)\)\s*/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Canonicalize any Antigravity model label or CLI/API identifier into its official display family.
 * Deduplicates thinking-level variants (Low/Medium/High/Extra/XHigh/Max) and maps legacy/short IDs.
 */
function canonicalizeModelEntry(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();

    if (lower.includes('orchestrator')) {
        return { family: 'gemini', canonical: 'Orchestrator', priority: 50 };
    }

    if (/\bneon\b|gemini[-_ ]?4?[-_ ]?neon/i.test(raw)) {
        return { family: 'gemini', canonical: 'Gemini Neon', priority: 10 };
    }
    if (/\bcarbon\b|gemini[-_ ]?4?[-_ ]?carbon/i.test(raw)) {
        return { family: 'gemini', canonical: 'Gemini Carbon', priority: 20 };
    }
    if (/\bhelium\b|gemini[-_ ]?4?[-_ ]?helium/i.test(raw)) {
        return { family: 'gemini', canonical: 'Gemini Helium', priority: 30 };
    }
    if (/\bhydrogen\b|gemini[-_ ]?4?[-_ ]?hydrogen/i.test(raw)) {
        return { family: 'gemini', canonical: 'Gemini Hydrogen', priority: 40 };
    }
    if (/\bargon\b|gemini[-_ ]?4?[-_ ]?argon/i.test(raw)) {
        return { family: 'gemini', canonical: 'Gemini Argon', priority: 60 };
    }
    if (/3[.-]8[-_ ]?flash/i.test(raw)) {
        return { family: 'gemini', canonical: 'Gemini 3.8 Flash', priority: 70 };
    }
    if (/3[.-]7[-_ ]?flash/i.test(raw)) {
        return { family: 'gemini', canonical: 'Gemini 3.7 Flash', priority: 75 };
    }
    if (/3[.-]6[-_ ]?flash/i.test(raw)) {
        return { family: 'gemini', canonical: 'Gemini 3.6 Flash', priority: 80 };
    }
    if (/3[.-]1[-_ ]?pro/i.test(raw)) {
        return { family: 'gemini', canonical: 'Gemini 3.1 Pro', priority: 85 };
    }
    if (lower.includes('gemini')) {
        const cleaned = stripEffortSuffix(raw);
        return { family: 'gemini', canonical: cleaned || raw, priority: 90 };
    }

    if (lower.includes('claude') || /\bopus\b|\bsonnet\b|\bhaiku\b/i.test(raw)) {
        const opusMatch = raw.match(/opus[-_ ]*(\d+(?:[.-]\d+)?)/i);
        if (opusMatch) {
            const ver = opusMatch[1].replace(/-/g, '.');
            return { family: 'claude', canonical: `Claude Opus ${ver} (Thinking)`, priority: 10 };
        }
        const sonnetMatch = raw.match(/sonnet[-_ ]*(\d+(?:[.-]\d+)?)/i);
        if (sonnetMatch) {
            const ver = sonnetMatch[1].replace(/-/g, '.');
            return { family: 'claude', canonical: `Claude Sonnet ${ver} (Thinking)`, priority: 20 };
        }
        const haikuMatch = raw.match(/haiku[-_ ]*(\d+(?:[.-]\d+)?)/i);
        if (haikuMatch) {
            const ver = haikuMatch[1].replace(/-/g, '.');
            return { family: 'claude', canonical: `Claude Haiku ${ver}`, priority: 30 };
        }
        const cleaned = stripEffortSuffix(raw);
        return { family: 'claude', canonical: cleaned || raw, priority: 40 };
    }

    if (lower.includes('gpt') || lower.includes('openai')) {
        const cleaned = stripEffortSuffix(raw);
        return { family: 'claude', canonical: cleaned || raw, priority: 80 };
    }

    return null;
}

function extractRawModelLabel(item) {
    if (!item) return '';
    if (typeof item === 'string') return item.trim();
    if (typeof item === 'object') {
        const label = item.label || item.displayName || item.name ||
            (item.modelOrAlias && (item.modelOrAlias.model || item.modelOrAlias.alias)) ||
            item.model || item.id || '';
        return String(label).trim();
    }
    return '';
}

function isModelItemDisabled(item) {
    if (!item || typeof item !== 'object') return false;
    return item.disabled === true ||
        item.isDisabled === true ||
        item.enabled === false ||
        item.isSelectable === false ||
        item.selectable === false ||
        item.available === false;
}

function normalizeModelCatalog(configs) {
    if (!Array.isArray(configs) || configs.length === 0) {
        return { availableModels: [], geminiModels: [], claudeModels: [] };
    }

    const enabledEntries = configs.filter(item => !isModelItemDisabled(item));
    const effectiveConfigs = enabledEntries.length > 0 ? enabledEntries : configs;

    const availableModels = [];
    const geminiMap = new Map();
    const claudeMap = new Map();

    for (const item of effectiveConfigs) {
        const rawLabel = extractRawModelLabel(item);
        if (!rawLabel) continue;
        if (!availableModels.includes(rawLabel)) availableModels.push(rawLabel);

        const parsed = canonicalizeModelEntry(rawLabel);
        if (!parsed) continue;

        if (parsed.family === 'gemini') {
            if (!geminiMap.has(parsed.canonical)) {
                geminiMap.set(parsed.canonical, parsed.priority);
            }
        } else if (parsed.family === 'claude') {
            if (!claudeMap.has(parsed.canonical)) {
                claudeMap.set(parsed.canonical, parsed.priority);
            }
        }
    }

    const geminiModels = Array.from(geminiMap.entries())
        .sort((a, b) => a[1] - b[1])
        .map(e => e[0]);
    const claudeModels = Array.from(claudeMap.entries())
        .sort((a, b) => a[1] - b[1])
        .map(e => e[0]);

    return { availableModels, geminiModels, claudeModels };
}

function parseGroupBuckets(buckets) {
    let weekly = null;
    let fiveHour = null;

    for (const b of (buckets || [])) {
        const desc = String(b.description || '');
        const isBucketDisabled = b.disabled === true || /does\s+not\s+currently\s+apply/i.test(desc);
        const isHitLimit = /hit\s+your\s+(?:weekly|5-hour)\s+limit/i.test(desc);
        const rawFrac = (typeof b.remainingFraction === 'number' && !isNaN(b.remainingFraction))
            ? b.remainingFraction
            : ((typeof b.remaining_fraction === 'number' && !isNaN(b.remaining_fraction)) ? b.remaining_fraction : null);
        // Never round a positive non-zero remaining fraction (e.g. 0.004 = 0.4%) down to 0% Exhausted!
        const pct = rawFrac === null
            ? 0
            : (rawFrac <= 0 || isHitLimit ? 0 : Math.max(1, Math.min(100, Math.round(rawFrac * 100))));
        const resetIso = b.resetTime || b.reset_time || '';
        const resetClock = formatLocalResetClock(resetIso);
        const times = formatTime(desc, resetIso);
        const win = String(b.window || b.windowType || b.id || b.name || '').toLowerCase();

        if (win.includes('week') || win.includes('7d') || win.includes('7_day')) {
            const candidate = {
                pct: isBucketDisabled ? 0 : pct,
                exhausted: isBucketDisabled || pct <= 0,
                disabled: isBucketDisabled,
                resetIso,
                resetClock,
                timeRemPct: computeWeekTimeRemainingPct(resetIso),
                resetTimeZh: times.zh || '7天周期',
                resetTimeEn: times.en || '7-Day Rolling'
            };
            if (!weekly || candidate.pct < weekly.pct) weekly = candidate;
        } else if (win.includes('5h') || win.includes('five') || win.includes('hour')) {
            if (isBucketDisabled) {
                const lockedCandidate = {
                    pct: 0,
                    disabled: true,
                    resetIso: '',
                    resetClock: '',
                    resetTimeZh: '受周限额锁定',
                    resetTimeEn: 'Locked by weekly limit'
                };
                if (!fiveHour || !fiveHour.disabled) fiveHour = lockedCandidate;
            } else {
                const candidate = {
                    pct,
                    disabled: false,
                    resetIso,
                    resetClock,
                    timeRemPct: pct >= 100 ? null : computeFiveHourTimeRemainingPct(resetIso),
                    resetTimeZh: pct >= 100 ? '满额就绪 (100% 充足)' : (times.zh || '5小时滚动刷新'),
                    resetTimeEn: pct >= 100 ? 'Full (100% Ready)' : (times.en || '5-hour rolling reset')
                };
                if (!fiveHour || (!fiveHour.disabled && candidate.pct < fiveHour.pct)) fiveHour = candidate;
            }
        }
    }

    // Reconcile weekly exhaustion: only lock 5h if weekly truly hit 0% AND 5h is disabled or untouched 100%
    if (weekly && weekly.exhausted && fiveHour && (fiveHour.disabled || fiveHour.pct >= 100)) {
        fiveHour.disabled = true;
        fiveHour.pct = 0;
        fiveHour.resetIso = '';
        fiveHour.resetClock = '';
        fiveHour.resetTimeZh = '受周限额锁定';
        fiveHour.resetTimeEn = 'Locked by weekly limit';
    }

    return { weekly, fiveHour };
}

function scoreQuotaGroup(g, parsedBuckets, family) {
    const dn = String(g.displayName || g.name || g.id || '').trim().toLowerCase();
    const groupModels = Array.isArray(g.models) ? g.models : (Array.isArray(g.modelLabels) ? g.modelLabels : []);
    const descModels = extractModelsFromGroupDescription(g.description);
    const modelStr = [...groupModels.map(extractRawModelLabel), ...descModels].join(' ').toLowerCase();
    const fullKey = `${dn} ${modelStr}`.trim();

    let score = 0;
    if (family === 'gemini') {
        if (/^gemini(\s+models?)?$/i.test(dn)) score += 1000;
        else if (dn.includes('gemini') && /(neon|carbon|helium|hydrogen|pro|frontier|primary|core|all)/i.test(fullKey)) score += 750;
        else if (dn.includes('gemini')) score += 450;
        else if (/(neon|carbon|helium|hydrogen|orchestrator|google)/i.test(fullKey)) score += 300;

        if (/(image|banana|tab|autocomplete|embed|audio|video|legacy|flash|lite|3\.[0-9]|argon)/i.test(dn)) {
            score -= 550;
        }
    } else if (family === 'claude') {
        if (/claude.*gpt|claude(\s+models?)?$/i.test(dn)) score += 1000;
        else if (dn.includes('claude') || dn.includes('anthropic')) score += 750;
        else if (/(opus|sonnet|third[- ]?party|partner|gpt)/i.test(fullKey)) score += 450;
    }

    if (parsedBuckets.weekly !== null) score += 80;
    if (parsedBuckets.fiveHour !== null) score += 80;

    const wPct = parsedBuckets.weekly ? parsedBuckets.weekly.pct : 100;
    const fPct = parsedBuckets.fiveHour ? parsedBuckets.fiveHour.pct : 100;
    const minPct = Math.min(wPct, fPct);
    if (minPct < 100) score += 600 + (100 - minPct);

    return score;
}

function applyUserStatusResponse(userStatusRes, targetState = liveQuotaState) {
    if (!userStatusRes || typeof userStatusRes !== 'object') return false;
    const configs = (userStatusRes.userStatus && userStatusRes.userStatus.cascadeModelConfigData && userStatusRes.userStatus.cascadeModelConfigData.clientModelConfigs) ||
        (userStatusRes.cascadeModelConfigData && userStatusRes.cascadeModelConfigData.clientModelConfigs) ||
        userStatusRes.clientModelConfigs ||
        [];

    const normalized = normalizeModelCatalog(configs);
    if (normalized.availableModels.length > 0) targetState.availableModels = normalized.availableModels;
    if (normalized.geminiModels.length > 0) targetState.geminiModels = normalized.geminiModels;
    if (normalized.claudeModels.length > 0) targetState.claudeModels = normalized.claudeModels;

    let minGeminiQuota = null;
    let minClaudeQuota = null;
    for (const item of configs) {
        if (isModelItemDisabled(item) || !item || !item.quotaInfo) continue;
        const frac = item.quotaInfo.remainingFraction;
        if (typeof frac !== 'number' || isNaN(frac)) continue;
        const pct = Math.max(0, Math.min(100, Math.round(frac * 100)));
        const parsed = canonicalizeModelEntry(extractRawModelLabel(item));
        if (!parsed) continue;
        const entry = { pct, resetTime: item.quotaInfo.resetTime || '' };
        if (parsed.family === 'gemini' && (!minGeminiQuota || entry.pct < minGeminiQuota.pct)) {
            minGeminiQuota = entry;
        } else if (parsed.family === 'claude' && (!minClaudeQuota || entry.pct < minClaudeQuota.pct)) {
            minClaudeQuota = entry;
        }
    }
    targetState._modelQuotaHints = { gemini: minGeminiQuota, claude: minClaudeQuota };

    targetState.schemaVersion = MODEL_SCHEMA_VERSION;
    return normalized.availableModels.length > 0;
}

function applyQuotaSummaryResponse(summaryJson, targetState = liveQuotaState) {
    const groups = (summaryJson && summaryJson.command && summaryJson.command.data && Array.isArray(summaryJson.command.data.groups))
        ? summaryJson.command.data.groups
        : ((summaryJson && summaryJson.response && Array.isArray(summaryJson.response.groups))
            ? summaryJson.response.groups
            : (summaryJson && Array.isArray(summaryJson.groups) ? summaryJson.groups : null));

    if (!groups || groups.length === 0) return false;

    const discoveredModels = [];
    const rawGroups = [];
    let bestGemini = null;
    let bestClaude = null;

    for (const g of groups) {
        const groupModels = Array.isArray(g.models) ? g.models : (Array.isArray(g.modelLabels) ? g.modelLabels : []);
        for (const gm of groupModels) {
            const lbl = extractRawModelLabel(gm);
            if (lbl) discoveredModels.push(lbl);
        }
        const descModels = extractModelsFromGroupDescription(g.description);
        for (const dm of descModels) {
            discoveredModels.push(dm);
        }

        const parsedBuckets = parseGroupBuckets(g.buckets);
        const dn = String(g.displayName || g.name || g.id || '').trim();
        const groupKey = [dn, ...groupModels.map(extractRawModelLabel), ...descModels].join(' ').toLowerCase();

        const isClaude = /(claude|anthropic|opus|sonnet|haiku|third[- ]?party|partner|gpt)/i.test(groupKey);
        const isGemini = !isClaude && /(gemini|google|neon|carbon|helium|hydrogen|argon|orchestrator)/i.test(groupKey);

        rawGroups.push({
            displayName: dn || 'Unknown',
            family: isGemini ? 'gemini' : (isClaude ? 'claude' : 'other'),
            weeklyPercent: parsedBuckets.weekly ? parsedBuckets.weekly.pct : null,
            fiveHourPercent: parsedBuckets.fiveHour ? parsedBuckets.fiveHour.pct : null,
            fiveHourDisabled: Boolean(parsedBuckets.fiveHour && parsedBuckets.fiveHour.disabled),
            weeklyResetTimeZh: parsedBuckets.weekly ? parsedBuckets.weekly.resetTimeZh : '',
            weeklyResetTimeEn: parsedBuckets.weekly ? parsedBuckets.weekly.resetTimeEn : '',
            fiveHourResetTimeZh: parsedBuckets.fiveHour ? parsedBuckets.fiveHour.resetTimeZh : '',
            fiveHourResetTimeEn: parsedBuckets.fiveHour ? parsedBuckets.fiveHour.resetTimeEn : ''
        });

        if (isGemini) {
            const score = scoreQuotaGroup(g, parsedBuckets, 'gemini');
            if (!bestGemini || score > bestGemini.score) {
                bestGemini = { score, parsedBuckets, displayName: dn };
            }
        } else if (isClaude) {
            const score = scoreQuotaGroup(g, parsedBuckets, 'claude');
            if (!bestClaude || score > bestClaude.score) {
                bestClaude = { score, parsedBuckets, displayName: dn };
            }
        }
    }

    const hasBothFamiliesInPayload = Boolean(bestGemini && bestClaude);
    const writePool = (target, best, hint, otherFound) => {
        if (best) {
            target.unavailable = false;
            if (best.parsedBuckets.weekly) {
                const w = best.parsedBuckets.weekly;
                target.weeklyPercent = w.pct;
                target.weeklyResetTimeZh = w.resetTimeZh;
                target.weeklyResetTimeEn = w.resetTimeEn;
                target.weeklyResetIso = w.resetIso || '';
                target.weeklyResetClock = w.resetClock || '';
                target.weeklyTimeRemPct = w.timeRemPct;
            }
            if (best.parsedBuckets.fiveHour) {
                const f = best.parsedBuckets.fiveHour;
                target.fiveHourPercent = f.pct;
                target.fiveHourDisabled = Boolean(f.disabled);
                target.fiveHourResetTimeZh = f.resetTimeZh;
                target.fiveHourResetTimeEn = f.resetTimeEn;
                target.fiveHourResetIso = f.resetIso || '';
                target.fiveHourResetClock = f.resetClock || '';
                target.fiveHourTimeRemPct = f.disabled ? null : (typeof f.timeRemPct === 'number' ? f.timeRemPct : null);
            }
        } else if (!hasBothFamiliesInPayload && otherFound && !hint && !target.weeklyResetIso && (target.weeklyPercent === 0 || target.weeklyPercent === null)) {
            // Live account summary returned only one family (e.g. Free/Plus/Workspace plan without Claude pool):
            // mark unavailable instead of leaving initial `0%` (which falsely screams critical red `0% Exhausted`!)
            target.unavailable = true;
            target.weeklyPercent = null;
            target.fiveHourPercent = null;
            target.fiveHourDisabled = false;
            target.weeklyTimeRemPct = null;
            target.weeklyResetIso = '';
            target.weeklyResetClock = '';
            target.fiveHourResetIso = '';
            target.fiveHourResetClock = '';
            target.fiveHourTimeRemPct = null;
            target.weeklyResetTimeZh = '当前订阅未包含';
            target.weeklyResetTimeEn = 'Not in current plan';
            target.fiveHourResetTimeZh = '需升级付费订阅';
            target.fiveHourResetTimeEn = 'Requires eligible plan';
        }
        if (!target.unavailable && !target.fiveHourDisabled && hint && hint.pct < 100 && target.fiveHourPercent >= 100) {
            const times = formatTime('', hint.resetTime);
            const diffMs = hint.resetTime ? (new Date(hint.resetTime).getTime() - Date.now()) : 0;
            if (diffMs > 0 && diffMs <= 6 * 3600 * 1000) {
                target.fiveHourPercent = hint.pct;
                target.fiveHourResetIso = hint.resetTime;
                target.fiveHourResetClock = formatLocalResetClock(hint.resetTime);
                if (times.zh) target.fiveHourResetTimeZh = times.zh;
                if (times.en) target.fiveHourResetTimeEn = times.en;
            } else if (target.weeklyPercent >= 100 && diffMs > 6 * 3600 * 1000) {
                target.weeklyPercent = hint.pct;
                target.weeklyResetIso = hint.resetTime;
                target.weeklyResetClock = formatLocalResetClock(hint.resetTime);
                target.weeklyTimeRemPct = computeWeekTimeRemainingPct(hint.resetTime);
                if (times.zh) target.weeklyResetTimeZh = times.zh;
                if (times.en) target.weeklyResetTimeEn = times.en;
            }
        }
    };

    const hints = targetState._modelQuotaHints || {};
    writePool(targetState.gemini, bestGemini, hints.gemini, Boolean(bestClaude));
    writePool(targetState.claude, bestClaude, hints.claude, Boolean(bestGemini));
    if (targetState === liveQuotaState) {
        recordQuotaHistorySample(
            targetState.gemini.unavailable ? null : targetState.gemini.weeklyPercent,
            targetState.claude.unavailable ? null : targetState.claude.weeklyPercent
        );
    }
    targetState.gemini.depletionEta = computeQuotaDepletionEta(targetState.gemini, quotaHistory, 'gW');
    targetState.claude.depletionEta = computeQuotaDepletionEta(targetState.claude, quotaHistory, 'cW');
    targetState.rawGroups = rawGroups;

    if (discoveredModels.length > 0) {
        const normalized = normalizeModelCatalog(discoveredModels);
        if (normalized.availableModels.length > 0) targetState.availableModels = normalized.availableModels;
        if (normalized.geminiModels.length > 0) targetState.geminiModels = normalized.geminiModels;
        if (normalized.claudeModels.length > 0) targetState.claudeModels = normalized.claudeModels;
    }

    targetState.schemaVersion = MODEL_SCHEMA_VERSION;
    return true;
}

function refreshPoolLiveCountdowns(pool, historyKey) {
    if (!pool || typeof pool !== 'object') return;
    if (pool.weeklyResetIso) {
        const liveW = computeCountdownFromIso(pool.weeklyResetIso);
        if (liveW) {
            pool.weeklyResetTimeZh = liveW.zh;
            pool.weeklyResetTimeEn = liveW.en;
        }
        pool.weeklyResetClock = formatLocalResetClock(pool.weeklyResetIso);
        pool.weeklyTimeRemPct = computeWeekTimeRemainingPct(pool.weeklyResetIso);
    }
    if (historyKey) {
        pool.depletionEta = computeQuotaDepletionEta(pool, quotaHistory, historyKey);
    } else if (!pool.depletionEta) {
        pool.depletionEta = { status: 'none', etaHours: null, textZh: '', textEn: '' };
    }
    if (pool.fiveHourDisabled) {
        pool.fiveHourPercent = 0;
        pool.fiveHourResetTimeZh = '受周限额锁定';
        pool.fiveHourResetTimeEn = 'Locked by weekly limit';
        pool.fiveHourResetClock = '';
        pool.fiveHourTimeRemPct = null;
    } else if (pool.fiveHourResetIso && pool.fiveHourPercent < 100) {
        const live5 = computeCountdownFromIso(pool.fiveHourResetIso);
        if (live5) {
            pool.fiveHourResetTimeZh = live5.zh;
            pool.fiveHourResetTimeEn = live5.en;
        }
        pool.fiveHourResetClock = formatLocalResetClock(pool.fiveHourResetIso);
        pool.fiveHourTimeRemPct = computeFiveHourTimeRemainingPct(pool.fiveHourResetIso);
    }
}

/**
 * Safely restore cached quota state on startup, dynamically refreshing ISO countdowns
 * and preventing stale legacy model lists from overwriting the current model matrix.
 */
function restoreSavedQuotaState(lastSavedState, targetState = liveQuotaState) {
    if (!lastSavedState || typeof lastSavedState !== 'object') return false;
    if (!lastSavedState.gemini || !lastSavedState.claude) return false;

    Object.assign(targetState.gemini, lastSavedState.gemini);
    Object.assign(targetState.claude, lastSavedState.claude);
    refreshPoolLiveCountdowns(targetState.gemini, 'gW');
    refreshPoolLiveCountdowns(targetState.claude, 'cW');

    if (lastSavedState.lastSyncTime) targetState.lastSyncTime = lastSavedState.lastSyncTime;
    if (lastSavedState.dataSource) targetState.dataSource = lastSavedState.dataSource;
    if (typeof lastSavedState.isLive === 'boolean') targetState.isLive = lastSavedState.isLive;
    targetState.isLoading = false;

    if (lastSavedState.schemaVersion >= 2115) {
        if (Array.isArray(lastSavedState.availableModels) && lastSavedState.availableModels.length > 0) {
            const normalized = normalizeModelCatalog(lastSavedState.availableModels);
            if (normalized.availableModels.length > 0) targetState.availableModels = normalized.availableModels;
            if (normalized.geminiModels.length > 0) targetState.geminiModels = normalized.geminiModels;
            if (normalized.claudeModels.length > 0) targetState.claudeModels = normalized.claudeModels;
        } else {
            if (Array.isArray(lastSavedState.geminiModels) && lastSavedState.geminiModels.length > 0) {
                const gNorm = normalizeModelCatalog(lastSavedState.geminiModels);
                if (gNorm.geminiModels.length > 0) targetState.geminiModels = gNorm.geminiModels;
            }
            if (Array.isArray(lastSavedState.claudeModels) && lastSavedState.claudeModels.length > 0) {
                const cNorm = normalizeModelCatalog(lastSavedState.claudeModels);
                if (cNorm.claudeModels.length > 0) targetState.claudeModels = cNorm.claudeModels;
            }
        }
    } else {
        targetState.geminiModels = [...DEFAULT_GEMINI_MODELS];
        targetState.claudeModels = [...DEFAULT_CLAUDE_MODELS];
        targetState.availableModels = [];
    }

    targetState.schemaVersion = MODEL_SCHEMA_VERSION;
    return true;
}

// Low-level HTTPS query to local language server (< 25ms)
function queryEndpoint(port, token) {
    return new Promise((resolve, reject) => {
        const start = Date.now();
        const postData = JSON.stringify({ forceRefresh: true });
        const options = {
            hostname: '127.0.0.1',
            port: port,
            path: '/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-codeium-csrf-token': token,
                'X-CSRF-Token': token,
                'Content-Length': Buffer.byteLength(postData)
            },
            rejectUnauthorized: false,
            timeout: 800
        };

        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                const elapsed = Date.now() - start;
                try {
                    const parsed = JSON.parse(data);
                    if (parsed && ((parsed.response && parsed.response.groups) || Array.isArray(parsed.groups))) {
                        resolve({ port, token, json: parsed, elapsed });
                    } else {
                        reject(new Error('Invalid quota response structure'));
                    }
                } catch (err) {
                    reject(err);
                }
            });
        });

        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
        try {
            req.write(postData);
            req.end();
        } catch (e) {
            reject(e);
        }
    });
}

function queryUserStatus(port, token) {
    return new Promise((resolve) => {
        const postData = JSON.stringify({});
        const options = {
            hostname: '127.0.0.1',
            port: port,
            path: '/exa.language_server_pb.LanguageServerService/GetUserStatus',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-codeium-csrf-token': token,
                'X-CSRF-Token': token,
                'Content-Length': Buffer.byteLength(postData)
            },
            rejectUnauthorized: false,
            timeout: 1200
        };

        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(data);
                    resolve(parsed);
                } catch (_) {
                    /* Explicit safe fallback: non-blocking */
                    resolve(null);
                }
            });
        });

        req.on('error', () => resolve(null));
        req.on('timeout', () => { req.destroy(); resolve(null); });
        try {
            req.write(postData);
            req.end();
        } catch (_) {
            /* Explicit safe fallback: non-blocking */
            resolve(null);
        }
    });
}

function probeWindows() {
    return new Promise((resolve, reject) => {
        const psCmd = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match "csrf_token" } | Select-Object ProcessId, CommandLine | ConvertTo-Json -Compress`;
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], { timeout: 3000, windowsHide: true }, (err, stdout) => {
            if (err || !stdout) return reject(err || new Error("No language server found on Windows"));

            let procs = [];
            try {
                const parsed = JSON.parse(stdout.trim());
                procs = Array.isArray(parsed) ? parsed : [parsed];
                procs.sort((a, b) => {
                    const aIde = /antigravity-ide/i.test(a.CommandLine || '') ? 1 : 0;
                    const bIde = /antigravity-ide/i.test(b.CommandLine || '') ? 1 : 0;
                    if (aIde !== bIde) return bIde - aIde;
                    return (Number(b.ProcessId) || 0) - (Number(a.ProcessId) || 0);
                });
            } catch (_) {
                /* Explicit safe fallback: non-blocking */
                return reject(new Error("Failed to parse Windows process JSON"));
            }

            exec('netstat -ano', { timeout: 2000, windowsHide: true }, async (netErr, netStdout) => {
                const listeningByPid = {};
                if (!netErr && netStdout) {
                    const lines = netStdout.split('\n');
                    for (const l of lines) {
                        if (l.includes('LISTENING')) {
                            const parts = l.trim().split(/\s+/);
                            if (parts.length >= 5) {
                                const addr = parts[1];
                                const pid = parts[4];
                                const pnum = parseInt(addr.split(':').pop());
                                if (!isNaN(pnum)) {
                                    if (!listeningByPid[pid]) listeningByPid[pid] = [];
                                    listeningByPid[pid].push(pnum);
                                }
                            }
                        }
                    }
                }

                let resolved = false;
                for (const p of procs) {
                    if (resolved) break;
                    const pid = String(p.ProcessId);
                    const cmd = p.CommandLine || '';
                    const tm = cmd.match(/--csrf_token[\s=]+([a-zA-Z0-9-]+)/);
                    if (!tm) continue;
                    const token = tm[1];

                    const directPorts = listeningByPid[pid] || [];
                    for (const port of directPorts) {
                        try {
                            const res = await queryEndpoint(port, token);
                            if (res && res.json && !resolved) {
                                resolved = true;
                                cachedPort = res.port;
                                cachedToken = res.token;
                                resolve(res);
                                return;
                            }
                        } catch (_) { /* Explicit safe fallback: non-blocking */ }
                    }
                }

                if (!resolved) reject(new Error("Windows netstat port scan failed"));
            });
        });
    });
}

function probeDarwin() {
    return new Promise((resolve, reject) => {
        exec('ps -eo pid,command | grep -i language_server', { timeout: 3000 }, (err, stdout) => {
            if (err || !stdout) return reject(err || new Error("No language server process on macOS"));

            const lines = stdout.split('\n');
            const targetProcs = [];

            for (const line of lines) {
                if (line.includes('grep')) continue;
                const tm = line.match(/--csrf_token[\s=]+([a-zA-Z0-9-]+)/);
                const pidMatch = line.trim().match(/^(\d+)/);
                if (tm && pidMatch) {
                    targetProcs.push({ pid: pidMatch[1], token: tm[1], line });
                }
            }

            if (targetProcs.length === 0) return reject(new Error("No matching language_server token found on macOS"));

            let completed = 0;
            let resolved = false;

            targetProcs.forEach(tp => {
                exec(`lsof -nP -iTCP -sTCP:LISTEN -p ${tp.pid}`, { timeout: 2000 }, async (lsofErr, lsofOut) => {
                    if (resolved) return;
                    const ports = [];

                    if (!lsofErr && lsofOut) {
                        const lLines = lsofOut.split('\n');
                        for (const ll of lLines) {
                            const pm = ll.match(/[:.](\d+)\s+\(LISTEN\)/);
                            if (pm) {
                                const p = parseInt(pm[1]);
                                if (!isNaN(p) && !ports.includes(p)) ports.push(p);
                            }
                        }
                    }

                    for (const p of ports) {
                        try {
                            const res = await queryEndpoint(p, tp.token);
                            if (res && res.json && !resolved) {
                                resolved = true;
                                cachedPort = res.port;
                                cachedToken = res.token;
                                resolve(res);
                                return;
                            }
                        } catch (_) { /* Explicit safe fallback: non-blocking */ }
                    }

                    const basePortMatch = tp.line.match(/--extension_server_port\s+(\d+)/);
                    if (basePortMatch && !resolved) {
                        const basePort = parseInt(basePortMatch[1]);
                        for (let delta = 0; delta <= 30; delta++) {
                            try {
                                const res = await queryEndpoint(basePort + delta, tp.token);
                                if (res && res.json && !resolved) {
                                    resolved = true;
                                    cachedPort = res.port;
                                    cachedToken = res.token;
                                    resolve(res);
                                    return;
                                }
                            } catch (_) { /* Explicit safe fallback: non-blocking */ }
                        }
                    }

                    completed++;
                    if (completed >= targetProcs.length && !resolved) {
                        reject(new Error("macOS lsof/scan probe failed"));
                    }
                });
            });
        });
    });
}

function probeLinux() {
    return new Promise((resolve, reject) => {
        exec('ps -eo pid,command | grep -i language_server', { timeout: 3000 }, (err, stdout) => {
            if (err || !stdout) return reject(err || new Error("No language server process on Linux"));

            const lines = stdout.split('\n');
            const targetProcs = [];

            for (const line of lines) {
                if (line.includes('grep')) continue;
                const tm = line.match(/--csrf_token[\s=]+([a-zA-Z0-9-]+)/);
                const pidMatch = line.trim().match(/^(\d+)/);
                if (tm && pidMatch) {
                    targetProcs.push({ pid: pidMatch[1], token: tm[1], line });
                }
            }

            if (targetProcs.length === 0) return reject(new Error("No matching language_server token found on Linux"));

            let completed = 0;
            let resolved = false;

            targetProcs.forEach(tp => {
                exec(`ss -tulpn 2>/dev/null | grep ${tp.pid} || lsof -nP -iTCP -sTCP:LISTEN -p ${tp.pid} 2>/dev/null`, { timeout: 2000 }, async (cmdErr, cmdOut) => {
                    if (resolved) return;
                    const ports = [];

                    if (!cmdErr && cmdOut) {
                        const cLines = cmdOut.split('\n');
                        for (const cl of cLines) {
                            const ssMatch = cl.match(/(?:127\.0\.0\.1|0\.0\.0\.0|\*|::):(\d+)/);
                            const lsofMatch = cl.match(/[:.](\d+)\s+\(LISTEN\)/);
                            const foundPort = ssMatch ? parseInt(ssMatch[1]) : (lsofMatch ? parseInt(lsofMatch[1]) : null);
                            if (foundPort && !isNaN(foundPort) && !ports.includes(foundPort)) {
                                ports.push(foundPort);
                            }
                        }
                    }

                    for (const p of ports) {
                        try {
                            const res = await queryEndpoint(p, tp.token);
                            if (res && res.json && !resolved) {
                                resolved = true;
                                cachedPort = res.port;
                                cachedToken = res.token;
                                resolve(res);
                                return;
                            }
                        } catch (_) { /* Explicit safe fallback: non-blocking */ }
                    }

                    const basePortMatch = tp.line.match(/--extension_server_port\s+(\d+)/);
                    if (basePortMatch && !resolved) {
                        const basePort = parseInt(basePortMatch[1]);
                        for (let delta = 0; delta <= 30; delta++) {
                            try {
                                const res = await queryEndpoint(basePort + delta, tp.token);
                                if (res && res.json && !resolved) {
                                    resolved = true;
                                    cachedPort = res.port;
                                    cachedToken = res.token;
                                    resolve(res);
                                    return;
                                }
                            } catch (_) { /* Explicit safe fallback: non-blocking */ }
                        }
                    }

                    completed++;
                    if (completed >= targetProcs.length && !resolved) {
                        reject(new Error("Linux ss/lsof probe failed"));
                    }
                });
            });
        });
    });
}

async function probeLanguageServerQuota() {
    if (cachedPort && cachedToken) {
        try {
            const hit = await queryEndpoint(cachedPort, cachedToken);
            return hit;
        } catch (_) {
            /* Explicit safe fallback: invalidate stale cache */
            cachedPort = null;
            cachedToken = null;
        }
    }

    const platform = process.platform;
    if (platform === 'win32') {
        return probeWindows();
    } else if (platform === 'darwin') {
        return probeDarwin();
    } else {
        return probeLinux();
    }
}

async function fetchLiveQuota(context, speedState) {
    if (isFetchingQuota) {
        refreshPoolLiveCountdowns(liveQuotaState.gemini, 'gW');
        refreshPoolLiveCountdowns(liveQuotaState.claude, 'cW');
        return liveQuotaState;
    }
    isFetchingQuota = true;
    const nowTime = formatClockHms();
    if (speedState) speedState.lastMeasuredTime = nowTime;

    let agyErrCode = '';
    let agyErrMsg = '';
    try {
        const tStart = Date.now();
        let res = null;

        try {
            res = await queryAgyUsageCli();
        } catch (agyErr) {
            agyErrCode = (agyErr && agyErr.diagnosticCode) ? agyErr.diagnosticCode : 'sync-error';
            agyErrMsg = (agyErr && agyErr.message) ? String(agyErr.message).slice(0, 140) : '';
            /* Explicit safe fallback: try legacy Language Server local IPC */
            res = await probeLanguageServerQuota();
        }

        const roundTrip = Date.now() - tStart;
        if (speedState && roundTrip > 0) {
            speedState.latencyMs = Math.min(5000, Math.max(1, roundTrip));
        }

        if (res && res.json) {
            if (res.source !== 'agy-cli' && cachedPort && cachedToken) {
                try {
                    const userStatusRes = await queryUserStatus(cachedPort, cachedToken);
                    applyUserStatusResponse(userStatusRes, liveQuotaState);
                } catch (_) {
                    /* Explicit safe fallback: non-blocking */
                }
            }

            if (applyQuotaSummaryResponse(res.json, liveQuotaState)) {
                liveQuotaState.isLive = true;
                liveQuotaState.isLoading = false;
                liveQuotaState.dataSource = res.source || 'language-server';
                liveQuotaState.diagnosticCode = 'ok';
                liveQuotaState.diagnosticDetail = '';
                if (Array.isArray(liveQuotaState.rawGroups) && liveQuotaState.rawGroups.length > 0) {
                    const summaryLine = liveQuotaState.rawGroups
                        .map(g => `${g.displayName} [${g.family}] (7d:${g.weeklyPercent ?? '--'}%, 5h:${g.fiveHourDisabled ? 'locked' : (g.fiveHourPercent ?? '--') + '%'})`)
                        .join(' | ');
                    console.log(`[Antigravity Private Cockpit] Quota synced via ${liveQuotaState.dataSource}: ${summaryLine}`);
                }
            }

            if (speedState && typeof res.elapsed === 'number' && res.elapsed > 0) {
                speedState.latencyMs = Math.min(5000, Math.max(1, Math.round(res.elapsed)));
            }

            if (context) {
                context.globalState.update('agPrivateCockpit.lastLiveState', liveQuotaState);
                if (cachedPort && cachedToken) {
                    context.globalState.update('agPrivateCockpit.cachedPort', cachedPort);
                    context.globalState.update('agPrivateCockpit.cachedToken', cachedToken);
                }
            }
        }
    } catch (syncErr) {
        /* Explicit safe fallback: refresh live ISO countdowns even when offline */
        refreshPoolLiveCountdowns(liveQuotaState.gemini, 'gW');
        refreshPoolLiveCountdowns(liveQuotaState.claude, 'cW');
        liveQuotaState.isLoading = false;
        liveQuotaState.diagnosticCode = agyErrCode || 'sync-error';
        liveQuotaState.diagnosticDetail = agyErrMsg || (syncErr && syncErr.message ? String(syncErr.message).slice(0, 140) : '');
    } finally {
        isFetchingQuota = false;
    }

    liveQuotaState.lastSyncTime = nowTime;
    return liveQuotaState;
}

module.exports = {
    MODEL_SCHEMA_VERSION,
    DEFAULT_GEMINI_MODELS,
    DEFAULT_CLAUDE_MODELS,
    liveQuotaState,
    initQuotaServiceStorage,
    getQuotaHistory,
    recordQuotaHistorySample,
    computeQuotaDepletionEta,
    getLiveQuotaState,
    findAgyBinary,
    queryAgyUsageCli,
    extractModelsFromGroupDescription,
    canonicalizeModelEntry,
    normalizeModelCatalog,
    parseGroupBuckets,
    scoreQuotaGroup,
    applyUserStatusResponse,
    applyQuotaSummaryResponse,
    restoreSavedQuotaState,
    refreshPoolLiveCountdowns,
    computeWeekTimeRemainingPct,
    computeFiveHourTimeRemainingPct,
    queryEndpoint,
    queryUserStatus,
    probeWindows,
    probeDarwin,
    probeLinux,
    probeLanguageServerQuota,
    fetchLiveQuota
};
