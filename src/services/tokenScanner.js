const fs = require('fs');
const path = require('path');
const { getStreamingInFlightTokens, getAntigravityDataRoots } = require('./speedEngine');

// 🔍 Native SQLite reader (Node 22+ built-in `node:sqlite`, graceful fallback on Node 18/20)
let NodeDatabaseSync = null;
try {
    NodeDatabaseSync = require('node:sqlite').DatabaseSync;
} catch (_) { /* Explicit safe fallback: non-blocking DB read */ }

/**
 * 53-bit safe varint decoder (eliminates JavaScript 32-bit `<<` / `|=` signed overflow on large counters).
 */
function decodeVarint(buf, offset) {
    let res = 0;
    let shift = 0;
    while (offset < buf.length) {
        const b = buf[offset++];
        res += (b & 0x7F) * Math.pow(2, shift);
        if (!(b & 0x80)) break;
        shift += 7;
        if (shift > 53) break;
    }
    return [res, offset];
}

/**
 * Parse exact per-step LLM usage metadata from `steps.metadata` (`step_type = 15`, field 9):
 *   f2 = freshInputTokens, f3 = totalOutputTokens, f5 = cachedInputTokens,
 *   f9 = thoughtTokens, f10 = responseTokens.
 */
function parseModelStepMetadata(rawBuf) {
    if (!rawBuf) return null;
    const buf = Buffer.from(rawBuf);
    let offset = 0;
    while (offset < buf.length) {
        try {
            let tag;
            [tag, offset] = decodeVarint(buf, offset);
            const fieldNum = Math.floor(tag / 8);
            const wireType = tag & 0x07;
            if (wireType === 2) {
                let length;
                [length, offset] = decodeVarint(buf, offset);
                const subBuf = buf.subarray(offset, offset + length);
                offset += length;
                if (fieldNum === 9) {
                    let sOff = 0;
                    let freshTokens = 0;
                    let outputTokens = 0;
                    let cachedTokens = 0;
                    let thoughtTokens = 0;
                    let responseTokens = 0;
                    while (sOff < subBuf.length) {
                        let sTag;
                        [sTag, sOff] = decodeVarint(subBuf, sOff);
                        const sNum = Math.floor(sTag / 8);
                        const sWire = sTag & 0x07;
                        if (sWire === 0) {
                            let sVal;
                            [sVal, sOff] = decodeVarint(subBuf, sOff);
                            if (sNum === 2) freshTokens = sVal;
                            else if (sNum === 3) outputTokens = sVal;
                            else if (sNum === 5) cachedTokens = sVal;
                            else if (sNum === 9) thoughtTokens = sVal;
                            else if (sNum === 10) responseTokens = sVal;
                        } else if (sWire === 2) {
                            let sLen;
                            [sLen, sOff] = decodeVarint(subBuf, sOff);
                            sOff += sLen;
                        } else if (sWire === 5) {
                            sOff += 4;
                        } else if (sWire === 1) {
                            sOff += 8;
                        } else {
                            break;
                        }
                    }
                    const resolvedOut = outputTokens > 0 ? outputTokens : (thoughtTokens + responseTokens);
                    return {
                        freshTokens,
                        cachedTokens,
                        promptTokens: freshTokens + cachedTokens,
                        outputTokens: resolvedOut,
                        thoughtTokens,
                        responseTokens
                    };
                }
            } else if (wireType === 0) {
                [, offset] = decodeVarint(buf, offset);
            } else if (wireType === 5) {
                offset += 4;
            } else if (wireType === 1) {
                offset += 8;
            } else {
                break;
            }
        } catch (_) {
            /* Explicit safe fallback: stop malformed varint decode */
            break;
        }
    }
    return null;
}

function extractWorkspaceFromBlob(rawBuf) {
    if (!rawBuf) return '';
    try {
        const text = Buffer.from(rawBuf).toString('utf8');
        const uriMatches = text.match(/file:\/\/\/[A-Za-z0-9%_:/.-]+/g);
        if (uriMatches && uriMatches.length > 0) {
            const decoded = decodeURIComponent(uriMatches[0]).replace(/\/+$/, '');
            const segs = decoded.split('/').filter(Boolean);
            const last = segs[segs.length - 1] || '';
            if (last && last.length <= 42 && !last.endsWith('.git')) {
                return last;
            }
        }
    } catch (_) { /* Explicit safe fallback: non-blocking */ }
    return '';
}

// ⚡ Incremental cursor-cached SQLite ledger: sums append-only `steps` once, then reads ONLY `idx > lastIdx` (< 0.5ms)
let dbExactCache = {};
const DB_ACTIVE_MIN_POLL_MS = 3500;
const INACTIVE_HYDRATE_BUDGET_MS = 16;

function readIncrementalDbTelemetry(cid, dbPath, dbSig, isActiveSession) {
    if (!NodeDatabaseSync || !dbPath) return null;
    const now = Date.now();
    const prev = dbExactCache[cid];

    if (prev && prev.dbSig === dbSig) {
        return prev;
    }
    if (prev && isActiveSession && prev.lastPollTs && (now - prev.lastPollTs) < DB_ACTIVE_MIN_POLL_MS) {
        return prev;
    }
    if (!fs.existsSync(dbPath)) return prev || null;

    let db = null;
    try {
        db = new NodeDatabaseSync(dbPath, { readOnly: true });
        const startIdx = prev && typeof prev.lastIdx === 'number' ? prev.lastIdx : -1;

        const rows = db.prepare('SELECT idx, metadata FROM steps WHERE step_type = 15 AND idx > ? ORDER BY idx ASC;').all(startIdx);
        const turnRow = db.prepare('SELECT COUNT(*) as userTurns FROM steps WHERE step_type = 14;').get();

        let workspace = prev && prev.workspace ? prev.workspace : '';
        if (!workspace) {
            try {
                const metaRow = db.prepare('SELECT data FROM trajectory_metadata_blob LIMIT 1;').get();
                if (metaRow && metaRow.data) {
                    workspace = extractWorkspaceFromBlob(metaRow.data);
                }
            } catch (_) { /* Optional table */ }
        }

        let sumFresh = prev ? (prev.sumFresh || 0) : 0;
        let sumCached = prev ? (prev.sumCached || 0) : 0;
        let sumOut = prev ? (prev.sumOut || 0) : 0;
        let sumThought = prev ? (prev.sumThought || 0) : 0;
        let modelSteps = prev ? (prev.modelSteps || 0) : 0;
        let lastPrompt = prev ? (prev.lastPrompt || 0) : 0;
        let lastIdx = startIdx;

        for (const r of rows) {
            if (typeof r.idx === 'number' && r.idx > lastIdx) lastIdx = r.idx;
            modelSteps++;
            if (r.metadata) {
                const u = parseModelStepMetadata(r.metadata);
                if (u) {
                    sumFresh += u.freshTokens;
                    sumCached += u.cachedTokens;
                    sumOut += u.outputTokens;
                    sumThought += u.thoughtTokens;
                    if (u.promptTokens > 0) lastPrompt = u.promptTokens;
                }
            }
        }

        const entry = {
            dbSig,
            lastPollTs: now,
            lastIdx,
            userTurns: turnRow ? (turnRow.userTurns || 0) : 0,
            modelSteps,
            sumFresh,
            sumCached,
            sumIn: sumFresh + sumCached,
            sumOut,
            sumThought,
            lastPrompt,
            workspace
        };
        dbExactCache[cid] = entry;
        return entry;
    } catch (_) {
        /* Explicit safe fallback: non-blocking DB read */
        return prev || null;
    } finally {
        if (db) {
            try { db.close(); } catch (_) { /* Explicit safe fallback */ }
        }
    }
}

// ⚡ Per-conversation Brain metadata cache: O(1) stat (< 3ms)
const brainScanCache = new Map();

function inspectBrainConversationFast(cdir) {
    let dirMtime = 0;
    try {
        dirMtime = fs.statSync(cdir).mtimeMs;
    } catch (_) {
        /* Explicit safe fallback: non-blocking */
        return { brainSize: 0, msgCount: 0, maxStep: 0, mtime: 0 };
    }

    const logsDir = path.join(cdir, '.system_generated', 'logs');
    const stepsDir = path.join(cdir, '.system_generated', 'steps');
    const msgsDir = path.join(cdir, 'messages');
    const transcriptPath = path.join(logsDir, 'transcript.jsonl');
    const transcriptFullPath = path.join(logsDir, 'transcript_full.jsonl');

    let logSize = 0;
    let logMtime = 0;
    let hasPrimaryTranscript = false;

    try {
        const st = fs.statSync(transcriptPath);
        logSize = st.size;
        logMtime = st.mtimeMs;
        hasPrimaryTranscript = true;
    } catch (_) { /* Optional file */ }

    try {
        const stFull = fs.statSync(transcriptFullPath);
        if (stFull.mtimeMs > logMtime) logMtime = stFull.mtimeMs;
        if (!hasPrimaryTranscript) logSize = stFull.size;
    } catch (_) { /* Optional file */ }

    let stepsDirMtime = 0;
    try {
        stepsDirMtime = fs.statSync(stepsDir).mtimeMs;
    } catch (_) { /* Optional dir */ }

    let msgsDirMtime = 0;
    try {
        msgsDirMtime = fs.statSync(msgsDir).mtimeMs;
    } catch (_) { /* Optional dir */ }

    const sig = `${dirMtime}|${logMtime}|${logSize}|${stepsDirMtime}|${msgsDirMtime}`;
    const cached = brainScanCache.get(cdir);
    if (cached && cached.sig === sig) {
        return cached.data;
    }

    let brainSize = logSize;
    let mtime = Math.max(dirMtime, logMtime, stepsDirMtime, msgsDirMtime);
    let maxStep = 0;
    let msgCount = 0;

    if (stepsDirMtime > 0) {
        try {
            const stepNames = fs.readdirSync(stepsDir);
            for (const name of stepNames) {
                const n = Number(name);
                if (!isNaN(n) && n > maxStep) maxStep = n;
            }
        } catch (_) { /* Explicit safe fallback */ }
    }

    if (msgsDirMtime > 0) {
        try {
            const msgFiles = fs.readdirSync(msgsDir);
            msgCount = msgFiles.length;
        } catch (_) { /* Explicit safe fallback */ }
    }

    try {
        const topEntries = fs.readdirSync(cdir, { withFileTypes: true });
        for (const entry of topEntries) {
            if (entry.isFile()) {
                const ext = path.extname(entry.name).toLowerCase();
                if (['.json', '.jsonl', '.md', '.txt', '.log'].includes(ext) || !ext) {
                    try {
                        const fst = fs.statSync(path.join(cdir, entry.name));
                        brainSize += fst.size;
                        if (fst.mtimeMs > mtime) mtime = fst.mtimeMs;
                    } catch (_) { /* Safe fallback */ }
                }
            }
        }
    } catch (_) { /* Explicit safe fallback */ }

    const result = { brainSize, msgCount, maxStep, mtime };
    brainScanCache.set(cdir, { sig, data: result });
    return result;
}

// 🛡️ V2 High-Water Mark Cache (cleanly isolated from V1 heuristic marks so exact SQLite telemetry shines accurately)
let sessionHighWaterMarks = {};
let maxPhysicalBytes = {};
let globalHighWaterMark = 0;
let persistentTokenStorage = null;
let lastPersistedSig = '';
let lastPersistTimestamp = 0;
let scanInvocationCount = 0;

let stableActiveCid = '';
const sessionStepTracker = {};

function initTokenScannerStorage(globalState) {
    if (globalState) {
        persistentTokenStorage = globalState;
        const savedDbCache = globalState.get('agPrivateCockpit.dbExactCacheV1', {});
        if (savedDbCache && typeof savedDbCache === 'object') {
            dbExactCache = Object.assign({}, savedDbCache);
        }
        const savedHwm = globalState.get('agPrivateCockpit.sessionHighWaterMarksV2', {});
        if (savedHwm && typeof savedHwm === 'object') {
            sessionHighWaterMarks = Object.assign({}, savedHwm);
        }
        const savedBytes = globalState.get('agPrivateCockpit.maxPhysicalBytes', {});
        if (savedBytes && typeof savedBytes === 'object') {
            maxPhysicalBytes = Object.assign({}, savedBytes);
        }
        const savedGlobal = globalState.get('agPrivateCockpit.globalHighWaterMarkV2', 0);
        if (typeof savedGlobal === 'number' && savedGlobal > 0) {
            globalHighWaterMark = savedGlobal;
        }
    }
}

const tokenAnalyticsState = {
    isExactSqlite: false,
    activeConvId: '',
    activeConvShort: '当前会话',
    activeWorkspace: '',
    activeRequests: 0,
    activeUserTurns: 0,
    activeModelSteps: 0,
    activeSteps: 0,
    activePhysicalBytes: 0,
    activeWalBytes: 0,
    activeDbBytes: 0,
    activeBrainBytes: 0,
    activeContextFormatted: '0',
    activeContextExact: '0',
    activeContextNum: 0,
    activeInputFormatted: '0',
    activeInputExact: '0',
    activeInputNum: 0,
    activeFreshFormatted: '0',
    activeFreshExact: '0',
    activeFreshNum: 0,
    activeOutputFormatted: '0',
    activeOutputExact: '0',
    activeOutputNum: 0,
    activeThoughtFormatted: '0',
    activeThoughtExact: '0',
    activeThoughtNum: 0,
    activeCachedFormatted: '0',
    activeCachedExact: '0',
    activeCachedNum: 0,
    activeCachedPercent: '0%',
    activeTotalFormatted: '0',
    activeTotalExact: '0',
    activeTotalNum: 0,

    globalConvsCount: 0,
    globalTotalFormatted: '0',
    globalTotalExact: '0',
    globalTotalNum: 0,

    conversationsList: []
};

function getTokenAnalyticsState() {
    return tokenAnalyticsState;
}

function fmt(n) {
    if (n >= 1000000000) return (n / 1000000000).toFixed(2) + 'B';
    if (n >= 1000000) return (n / 1000000).toFixed(2) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
    return String(Math.max(0, Math.round(n || 0)));
}

function fmtExact(n) {
    return Math.max(0, Math.round(n || 0)).toLocaleString('en-US');
}

function formatHitRatio(cached, totalIn) {
    if (!totalIn || totalIn <= 0) return '0%';
    const pct = Math.max(0, Math.min(100, (cached / totalIn) * 100));
    return pct.toFixed(1) + '%';
}

/**
 * ⚡ Incremental Exact SQLite + Physical Fallback Token Audit Engine (< 5ms steady-state)
 */
function computeLiveTokenAnalytics() {
    scanInvocationCount++;
    try {
        const userHome = process.env.USERPROFILE || process.env.HOME || '';
        const dataRoots = typeof getAntigravityDataRoots === 'function'
            ? getAntigravityDataRoots(userHome)
            : [path.join(userHome, '.gemini', 'antigravity'), path.join(userHome, '.gemini', 'antigravity-ide')].filter(r => fs.existsSync(r));

        const convMap = {};

        for (const root of dataRoots) {
            const convDir = path.join(root, 'conversations');
            const brainDir = path.join(root, 'brain');

            if (fs.existsSync(convDir)) {
                try {
                    const files = fs.readdirSync(convDir);
                    for (const f of files) {
                        if (f.endsWith('.db')) {
                            const cid = f.slice(0, -3);
                            const dbPath = path.join(convDir, f);
                            const walPath = path.join(convDir, f + '-wal');
                            try {
                                const stDb = fs.statSync(dbPath);
                                let mtime = stDb.mtimeMs;
                                let walSize = 0;
                                let walMtime = 0;
                                try {
                                    const stWal = fs.statSync(walPath);
                                    walSize = stWal.size;
                                    walMtime = stWal.mtimeMs;
                                    if (walMtime > mtime) mtime = walMtime;
                                } catch (_) { /* Optional WAL */ }

                                if (!convMap[cid]) convMap[cid] = { cid, dbPath: '', dbSig: '', dbSize: 0, walSize: 0, brainSize: 0, msgCount: 0, maxStep: 0, mtime: 0 };
                                if (mtime >= convMap[cid].mtime || !convMap[cid].dbPath) {
                                    convMap[cid].dbPath = dbPath;
                                    convMap[cid].dbSig = `${stDb.mtimeMs}:${stDb.size}:${walMtime}:${walSize}`;
                                    convMap[cid].dbSize = stDb.size;
                                    convMap[cid].walSize = walSize;
                                }
                                if (mtime > convMap[cid].mtime) convMap[cid].mtime = mtime;
                            } catch (_) { /* Explicit safe fallback */ }
                        } else if (f.endsWith('.pb')) {
                            const cid = f.slice(0, -3);
                            const pbPath = path.join(convDir, f);
                            try {
                                const stPb = fs.statSync(pbPath);
                                if (!convMap[cid]) convMap[cid] = { cid, dbPath: '', dbSig: '', dbSize: 0, walSize: 0, brainSize: 0, msgCount: 0, maxStep: 0, mtime: 0 };
                                if (stPb.size > convMap[cid].dbSize) convMap[cid].dbSize = stPb.size;
                                if (stPb.mtimeMs > convMap[cid].mtime) convMap[cid].mtime = stPb.mtimeMs;
                            } catch (_) { /* Explicit safe fallback */ }
                        }
                    }
                } catch (_) { /* Explicit safe fallback */ }
            }

            if (fs.existsSync(brainDir)) {
                try {
                    const brainConvs = fs.readdirSync(brainDir).filter(f => f.includes('-'));
                    for (const cid of brainConvs) {
                        const cdir = path.join(brainDir, cid);
                        if (!convMap[cid]) convMap[cid] = { cid, dbPath: '', dbSig: '', dbSize: 0, walSize: 0, brainSize: 0, msgCount: 0, maxStep: 0, mtime: 0 };
                        const info = inspectBrainConversationFast(cdir);
                        convMap[cid].brainSize += info.brainSize;
                        convMap[cid].msgCount += info.msgCount;
                        if (info.maxStep > convMap[cid].maxStep) convMap[cid].maxStep = info.maxStep;
                        if (info.mtime > convMap[cid].mtime) convMap[cid].mtime = info.mtime;
                    }
                } catch (_) { /* Explicit safe fallback */ }
            }
        }

        const convList = Object.values(convMap).sort((a, b) => b.mtime - a.mtime);
        if (convList.length === 0) return tokenAnalyticsState;

        let active = convList[0];
        const now = Date.now();

        if (stableActiveCid) {
            const currentInList = convList.find(c => c.cid === stableActiveCid);
            if (currentInList && active.cid !== stableActiveCid) {
                const isBrandNew = (now - active.mtime < 60000) && (active.maxStep <= 5 || active.msgCount <= 2);
                const prevStep = sessionStepTracker[active.cid] || 0;
                const hasStepGrowth = active.maxStep > prevStep;
                const hasActiveStreaming = active.walSize > 0 && (now - active.mtime < 10000);
                const currentIsIdle = (now - currentInList.mtime > 30000);

                if (isBrandNew || hasStepGrowth || hasActiveStreaming || currentIsIdle) {
                    stableActiveCid = active.cid;
                } else {
                    active = currentInList;
                }
            } else {
                stableActiveCid = active.cid;
            }
        } else {
            stableActiveCid = active.cid;
        }

        for (const c of convList) {
            sessionStepTracker[c.cid] = c.maxStep;
            const dbWalBytes = c.dbSize + c.walSize;
            const currentBytes = dbWalBytes > 0 ? dbWalBytes : c.brainSize;
            maxPhysicalBytes[c.cid] = Math.max(maxPhysicalBytes[c.cid] || 0, currentBytes);
        }

        // 1. Always read exact incremental SQLite usage for the Active Session immediately (~0.3-4ms)
        const activeDbTelem = active.dbPath ? readIncrementalDbTelemetry(active.cid, active.dbPath, active.dbSig, true) : null;

        // 2. Budgeted background hydration for historical inactive DBs (skips first 2 calls so startup & FM-22 stay < 8ms)
        let hydrateStart = Date.now();
        let hydratedCount = 0;

        let currentScanGlobalSum = 0;
        const liveStreamingTokens = typeof getStreamingInFlightTokens === 'function' ? getStreamingInFlightTokens() : 0;

        const rawRows = convList.map(c => {
            const isTargetActive = c.cid === active.cid;
            let dbTelem = isTargetActive ? activeDbTelem : dbExactCache[c.cid];

            if (!isTargetActive && c.dbPath && NodeDatabaseSync) {
                const needsHydrate = !dbTelem || dbTelem.dbSig !== c.dbSig;
                if (needsHydrate && scanInvocationCount > 3 && hydratedCount < 1 && (Date.now() - hydrateStart) < INACTIVE_HYDRATE_BUDGET_MS) {
                    dbTelem = readIncrementalDbTelemetry(c.cid, c.dbPath, c.dbSig, false);
                    hydratedCount++;
                }
            }

            const activeStreamBonus = isTargetActive ? liveStreamingTokens : 0;
            let inTok = 0;
            let cachedTok = 0;
            let freshTok = 0;
            let outTok = 0;
            let thoughtTok = 0;
            let lastPromptTok = 0;
            let reqs = 0;
            let modelSteps = 0;
            let workspace = '';
            let isExact = false;

            if (dbTelem && dbTelem.modelSteps > 0) {
                isExact = true;
                inTok = dbTelem.sumIn;
                cachedTok = dbTelem.sumCached;
                freshTok = dbTelem.sumFresh;
                outTok = dbTelem.sumOut + activeStreamBonus;
                thoughtTok = dbTelem.sumThought;
                lastPromptTok = dbTelem.lastPrompt;
                modelSteps = dbTelem.modelSteps;
                reqs = dbTelem.userTurns > 0 ? dbTelem.userTurns : dbTelem.modelSteps;
                workspace = dbTelem.workspace || '';
            } else {
                const stableBytes = maxPhysicalBytes[c.cid] || ((c.dbSize + c.walSize) > 0 ? (c.dbSize + c.walSize) : c.brainSize);
                reqs = Math.max(c.msgCount || 1, Math.round(stableBytes / (390 * 1024)));
                modelSteps = Math.max(c.maxStep || 1, reqs, Math.round(stableBytes / 11800));
                const inFlight = c.walSize % (256 * 1024);
                const strOut = Math.round(inFlight / 3.8) + activeStreamBonus;
                outTok = Math.max(500, Math.round(modelSteps * 240 + reqs * 180 + strOut));
                const avgIn = Math.min(420000, Math.round(32000 + modelSteps * 60));
                inTok = Math.max(1000, Math.round(reqs * avgIn));
                cachedTok = Math.round(inTok * 0.91);
                freshTok = Math.max(0, inTok - cachedTok);
            }

            if (!sessionHighWaterMarks[c.cid] || (isExact && !sessionHighWaterMarks[c.cid].exact)) {
                // Upgrade seamlessly from fallback estimate to exact SQLite truth when hydrated
                sessionHighWaterMarks[c.cid] = {
                    exact: isExact,
                    in: inTok,
                    cached: cachedTok,
                    fresh: freshTok,
                    out: outTok,
                    thought: thoughtTok,
                    tot: inTok + outTok,
                    lastPrompt: lastPromptTok,
                    reqs,
                    steps: modelSteps,
                    workspace
                };
            } else {
                const hwm = sessionHighWaterMarks[c.cid];
                hwm.in = Math.max(hwm.in || 0, inTok);
                hwm.cached = Math.max(hwm.cached || 0, cachedTok);
                hwm.fresh = Math.max(0, hwm.in - hwm.cached);
                hwm.out = Math.max(hwm.out || 0, outTok);
                hwm.thought = Math.max(hwm.thought || 0, thoughtTok);
                hwm.tot = Math.max(hwm.tot || 0, hwm.in + hwm.out);
                if (lastPromptTok > 0) hwm.lastPrompt = lastPromptTok;
                hwm.reqs = Math.max(hwm.reqs || 0, reqs);
                hwm.steps = Math.max(hwm.steps || 0, modelSteps);
                if (workspace) hwm.workspace = workspace;
            }

            const sHwm = sessionHighWaterMarks[c.cid];
            currentScanGlobalSum += sHwm.tot;

            const d = new Date(c.mtime);
            const mm = (d.getMonth() + 1).toString().padStart(2, '0');
            const dd = d.getDate().toString().padStart(2, '0');
            const hh = d.getHours().toString().padStart(2, '0');
            const mi = d.getMinutes().toString().padStart(2, '0');
            const timeStr = `${d.getFullYear()}-${mm}-${dd} ${hh}:${mi}`;

            return {
                cid: c.cid,
                cidShort: c.cid.slice(0, 8) + '...',
                workspace: sHwm.workspace || '',
                isExact: Boolean(sHwm.exact),
                isActive: isTargetActive,
                timeStr,
                msgs: sHwm.reqs || reqs,
                modelSteps: sHwm.steps || modelSteps,
                cacheHitPct: formatHitRatio(sHwm.cached, sHwm.in),
                outFormatted: fmt(sHwm.out),
                outExact: fmtExact(sHwm.out),
                totalFormatted: fmt(sHwm.tot),
                totalExact: fmtExact(sHwm.tot),
                totalNum: sHwm.tot
            };
        });

        const maxSessionTot = rawRows.reduce((acc, r) => Math.max(acc, r.totalNum || 0), 1);
        const renderedList = rawRows.map(r => Object.assign(r, {
            sharePct: Math.max(3, Math.min(100, Math.round((r.totalNum / maxSessionTot) * 100)))
        }));

        // Only lock global monotonic watermark once all DBs hydrated, otherwise use live sum so exact hydration settles cleanly
        const allDbsHydrated = convList.every(c => !c.dbPath || !NodeDatabaseSync || Boolean(dbExactCache[c.cid]));
        if (allDbsHydrated) {
            globalHighWaterMark = Math.max(globalHighWaterMark, currentScanGlobalSum);
        } else {
            globalHighWaterMark = Math.max(currentScanGlobalSum, 0);
        }

        const activeHwm = sessionHighWaterMarks[active.cid] || {
            exact: false, in: 1000, cached: 900, fresh: 100, out: 500, thought: 0, tot: 1500, lastPrompt: 0, reqs: 1, steps: 1, workspace: ''
        };

        const activeInTokens = activeHwm.in;
        const activeCachedTokens = activeHwm.cached;
        const activeFreshTokens = Math.max(0, activeInTokens - activeCachedTokens);
        const activeOutTokens = activeHwm.out;
        const activeThoughtTokens = activeHwm.thought || 0;
        const activeTotTokens = activeHwm.tot;
        const activeContextTokens = activeHwm.lastPrompt || 0;
        const totalPhysicalBytes = maxPhysicalBytes[active.cid] || (active.dbSize + active.walSize + active.brainSize);

        const persistSig = `${active.cid}:${activeTotTokens}:${globalHighWaterMark}:${convList.length}:${Object.keys(dbExactCache).length}`;
        if (persistentTokenStorage && persistSig !== lastPersistedSig && (now - lastPersistTimestamp) >= 8000) {
            lastPersistedSig = persistSig;
            lastPersistTimestamp = now;
            persistentTokenStorage.update('agPrivateCockpit.dbExactCacheV1', dbExactCache);
            persistentTokenStorage.update('agPrivateCockpit.sessionHighWaterMarksV2', sessionHighWaterMarks);
            persistentTokenStorage.update('agPrivateCockpit.maxPhysicalBytes', maxPhysicalBytes);
            persistentTokenStorage.update('agPrivateCockpit.globalHighWaterMarkV2', globalHighWaterMark);
        }

        Object.assign(tokenAnalyticsState, {
            isExactSqlite: Boolean(activeHwm.exact),
            activeConvId: active.cid,
            activeConvShort: active.cid.slice(0, 8) + '...',
            activeWorkspace: activeHwm.workspace || '',
            activeRequests: activeHwm.reqs || 1,
            activeUserTurns: (activeDbTelem && activeDbTelem.userTurns) ? activeDbTelem.userTurns : (activeHwm.reqs || 1),
            activeModelSteps: activeHwm.steps || 1,
            activeSteps: activeHwm.steps || 1,
            activePhysicalBytes: totalPhysicalBytes,
            activeWalBytes: active.walSize,
            activeDbBytes: active.dbSize,
            activeBrainBytes: active.brainSize,
            activeContextFormatted: fmt(activeContextTokens),
            activeContextExact: fmtExact(activeContextTokens),
            activeContextNum: activeContextTokens,
            activeInputFormatted: fmt(activeInTokens),
            activeInputExact: fmtExact(activeInTokens),
            activeInputNum: activeInTokens,
            activeFreshFormatted: fmt(activeFreshTokens),
            activeFreshExact: fmtExact(activeFreshTokens),
            activeFreshNum: activeFreshTokens,
            activeOutputFormatted: fmt(activeOutTokens),
            activeOutputExact: fmtExact(activeOutTokens),
            activeOutputNum: activeOutTokens,
            activeThoughtFormatted: fmt(activeThoughtTokens),
            activeThoughtExact: fmtExact(activeThoughtTokens),
            activeThoughtNum: activeThoughtTokens,
            activeCachedFormatted: fmt(activeCachedTokens),
            activeCachedExact: fmtExact(activeCachedTokens),
            activeCachedNum: activeCachedTokens,
            activeCachedPercent: formatHitRatio(activeCachedTokens, activeInTokens),
            activeTotalFormatted: fmt(activeTotTokens),
            activeTotalExact: fmtExact(activeTotTokens),
            activeTotalNum: activeTotTokens,
            streamingInFlight: liveStreamingTokens,
            activeDbPromptTokens: activeContextTokens,

            globalConvsCount: convList.length,
            globalTotalFormatted: fmt(globalHighWaterMark),
            globalTotalExact: fmtExact(globalHighWaterMark),
            globalTotalNum: globalHighWaterMark,

            conversationsList: renderedList
        });

        return tokenAnalyticsState;
    } catch (_) {
        /* Explicit safe fallback: non-blocking */
        return tokenAnalyticsState;
    }
}

module.exports = {
    decodeVarint,
    parseModelStepMetadata,
    initTokenScannerStorage,
    tokenAnalyticsState,
    getTokenAnalyticsState,
    computeLiveTokenAnalytics
};
