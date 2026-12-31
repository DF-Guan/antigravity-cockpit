const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { getStreamingInFlightTokens, getAntigravityDataRoots, getRecentConvDirSnapshot, syncMeasuredStepVelocity } = require('./speedEngine');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_CID_RE = /^[A-Za-z0-9._-]+$/;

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

function parseTimestampSubmsg(subBuf) {
    let off = 0;
    let sec = 0;
    let nsec = 0;
    while (off < subBuf.length) {
        try {
            let tag;
            [tag, off] = decodeVarint(subBuf, off);
            const fn = Math.floor(tag / 8);
            const wt = tag & 7;
            if (wt === 0) {
                let v;
                [v, off] = decodeVarint(subBuf, off);
                if (fn === 1) sec = v;
                else if (fn === 2) nsec = v;
            } else {
                break;
            }
        } catch (_) {
            /* Explicit safe fallback */
            break;
        }
    }
    if (sec > 1577836800 && sec < 4102444800) {
        return sec * 1000 + Math.floor(nsec / 1e6);
    }
    return 0;
}

/**
 * Parse exact per-step LLM usage metadata AND authentic protobuf timestamps from `steps.metadata`:
 *   f1 / f7 / f8 = google.protobuf.Timestamp (epoch seconds + nanos)
 *   f9 = { f2: freshInputTokens, f3: totalOutputTokens, f5: cachedInputTokens, f9: thoughtTokens, f10: responseTokens }
 */
function parseModelStepMetadata(rawBuf) {
    if (!rawBuf) return null;
    const buf = Buffer.from(rawBuf);
    let offset = 0;
    let usage = null;
    let stepTimeMs = 0;
    let reqStartMs = 0;
    let genStartMs = 0;
    let genEndMs = 0;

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

                if (fieldNum === 1 || fieldNum === 6 || fieldNum === 7 || fieldNum === 8) {
                    const ts = parseTimestampSubmsg(subBuf);
                    if (ts > stepTimeMs) stepTimeMs = ts;
                    if (fieldNum === 1 && ts > 0) reqStartMs = ts;
                    else if (fieldNum === 6 && ts > 0) genStartMs = ts;
                    else if (fieldNum === 7 && ts > 0) genEndMs = ts;
                } else if (fieldNum === 9) {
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
                    usage = {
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
    if (!usage && stepTimeMs === 0) return null;
    const genSec = (genEndMs > genStartMs && genStartMs > 0) ? (genEndMs - genStartMs) / 1000 : 0;
    const ttftSec = (genStartMs > reqStartMs && reqStartMs > 0) ? (genStartMs - reqStartMs) / 1000 : 0;
    const outTok = usage ? usage.outputTokens : 0;
    // Measure real step TPS when generation window is statistically stable (>= 1.0s and >= 80 output tokens)
    const measuredTps = (genSec >= 1.0 && outTok >= 80)
        ? Math.min(380, Number((outTok / genSec).toFixed(1)))
        : 0;
    return Object.assign(usage || {
        freshTokens: 0,
        cachedTokens: 0,
        promptTokens: 0,
        outputTokens: 0,
        thoughtTokens: 0,
        responseTokens: 0
    }, { stepTimeMs, genSec, ttftSec, measuredTps });
}

/**
 * Extract workspace / repository basename from `trajectory_metadata_blob` (supports RFC-3986 special chars & UTF-8 CJK).
 */
function extractWorkspaceFromBlob(rawBuf) {
    if (!rawBuf) return '';
    try {
        const text = Buffer.from(rawBuf).toString('utf8');
        const uriMatches = text.match(/file:\/\/\/[^\x00-\x20"'<>|\\^`{}]+/g);
        if (uriMatches && uriMatches.length > 0) {
            let rawUri = uriMatches[0].replace(/[:;,.]+$/, '');
            // Strip trailing non-URI protobuf tag bytes if glued at boundary (e.g. `...cockpitz$4f0e...`)
            const dollarIdx = rawUri.indexOf('$');
            if (dollarIdx > 10) {
                rawUri = rawUri.slice(0, dollarIdx - 1);
            }
            let decoded = rawUri;
            try {
                decoded = decodeURIComponent(rawUri);
            } catch (_) { /* Keep rawUri if partial percent sequence */ }
            decoded = decoded.replace(/\/+$/, '');
            const segs = decoded.split('/').filter(Boolean);
            const last = (segs[segs.length - 1] || '').replace(/[\x00-\x1F\x7F]/g, '').trim();
            if (last && last.length <= 48 && !last.endsWith('.git')) {
                return last;
            }
        }
    } catch (_) { /* Explicit safe fallback: non-blocking */ }
    return '';
}

function openReadOnlySqlite(dbPath, walSize) {
    // When WAL is empty/absent, open with `?immutable=1` so SQLite NEVER creates/touches a 0-byte `.db-wal` file on Windows!
    if (!walSize || walSize <= 0) {
        try {
            const immutableUri = pathToFileURL(dbPath).href + '?immutable=1';
            return new NodeDatabaseSync(immutableUri, { readOnly: true });
        } catch (_) {
            /* Explicit safe fallback: fall back to standard readOnly path */
        }
    }
    return new NodeDatabaseSync(dbPath, { readOnly: true });
}

// ⚡ PK-Chunked Incremental SQLite Ledger: scans at most `PK_CHUNK_SIZE` primary-key rows per tick (~3-6ms, zero main-thread freeze!)
let dbExactCache = {};
const DB_ACTIVE_MIN_POLL_MS = 3500;
const PK_CHUNK_ACTIVE = 2500;
const PK_CHUNK_INACTIVE = 450;
const INACTIVE_HYDRATE_BUDGET_MS = 14;

function readIncrementalDbTelemetry(cid, dbPath, dbSig, walSize, isActiveSession) {
    if (!NodeDatabaseSync || !dbPath) return null;
    const now = Date.now();
    const prev = dbExactCache[cid];

    if (prev && prev.isComplete && prev.dbSig === dbSig) {
        return prev;
    }
    if (prev && prev.isComplete && isActiveSession && prev.lastPollTs && (now - prev.lastPollTs) < DB_ACTIVE_MIN_POLL_MS) {
        return prev;
    }
    if (!fs.existsSync(dbPath)) return prev || null;

    let db = null;
    try {
        db = openReadOnlySqlite(dbPath, walSize);

        // If `dbSig` changed since an unfinished scan, continue safely from `prev.lastIdx` (append-only `steps` PK)
        const startIdx = prev && typeof prev.lastIdx === 'number' ? prev.lastIdx : -1;
        const maxRow = db.prepare('SELECT MAX(idx) as maxIdx FROM steps;').get();
        const maxIdx = (maxRow && typeof maxRow.maxIdx === 'number') ? maxRow.maxIdx : -1;

        let workspace = prev && prev.workspace ? prev.workspace : '';
        if (!workspace) {
            try {
                const metaRow = db.prepare('SELECT data FROM trajectory_metadata_blob LIMIT 1;').get();
                if (metaRow && metaRow.data) {
                    workspace = extractWorkspaceFromBlob(metaRow.data);
                }
            } catch (_) { /* Optional table */ }
        }

        // Fast O(1) tail timestamp probe so even multi-chunk DBs get their true last-step timestamp on chunk #1!
        let latestStepTimeMs = prev ? (prev.latestStepTimeMs || 0) : 0;
        if (maxIdx >= 0 && (!latestStepTimeMs || maxIdx > startIdx)) {
            try {
                const tailRow = db.prepare('SELECT metadata FROM steps WHERE idx <= ? AND step_type IN (14, 15) ORDER BY idx DESC LIMIT 1;').get(maxIdx);
                if (tailRow && tailRow.metadata) {
                    const tailParsed = parseModelStepMetadata(tailRow.metadata);
                    if (tailParsed && tailParsed.stepTimeMs > latestStepTimeMs) {
                        latestStepTimeMs = tailParsed.stepTimeMs;
                    }
                }
            } catch (_) { /* Optional metadata */ }
        }

        if (maxIdx < 0) {
            const emptyEntry = {
                dbSig,
                isComplete: true,
                lastPollTs: now,
                lastIdx: -1,
                maxIdx: -1,
                latestStepTimeMs,
                userTurns: 0,
                modelSteps: 0,
                sumFresh: 0,
                sumCached: 0,
                sumIn: 0,
                sumOut: 0,
                sumThought: 0,
                lastPrompt: 0,
                workspace
            };
            dbExactCache[cid] = emptyEntry;
            return emptyEntry;
        }

        const chunkSize = isActiveSession ? PK_CHUNK_ACTIVE : PK_CHUNK_INACTIVE;
        const endIdx = Math.min(maxIdx, startIdx + chunkSize);

        // Single PK-range scan covers BOTH userTurns (14) and modelSteps (15) with ZERO unindexed full-table scan!
        const rows = endIdx > startIdx
            ? db.prepare('SELECT idx, step_type, metadata FROM steps WHERE idx > ? AND idx <= ? AND step_type IN (14, 15) ORDER BY idx ASC;').all(startIdx, endIdx)
            : [];

        let userTurns = prev ? (prev.userTurns || 0) : 0;
        let modelSteps = prev ? (prev.modelSteps || 0) : 0;
        let sumFresh = prev ? (prev.sumFresh || 0) : 0;
        let sumCached = prev ? (prev.sumCached || 0) : 0;
        let sumOut = prev ? (prev.sumOut || 0) : 0;
        let sumThought = prev ? (prev.sumThought || 0) : 0;
        let lastPrompt = prev ? (prev.lastPrompt || 0) : 0;
        let sumGenSec = prev ? (prev.sumGenSec || 0) : 0;
        let sumGenOut = prev ? (prev.sumGenOut || 0) : 0;
        let lastStepTps = prev ? (prev.lastStepTps || 0) : 0;
        const recentStepTps = prev && Array.isArray(prev.recentStepTps) ? prev.recentStepTps.slice(-20) : [];
        const dailyTotals = (prev && prev.hasDailyTotals && prev.dailyTotals && typeof prev.dailyTotals === 'object')
            ? Object.assign({}, prev.dailyTotals)
            : {};
        const hasDailyTotals = prev ? Boolean(prev.hasDailyTotals) : (startIdx === -1);

        const toDayKey = (ms) => {
            const d = new Date(ms);
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        };

        for (const r of rows) {
            if (r.step_type === 14) {
                userTurns++;
                if (r.metadata) {
                    const u14 = parseModelStepMetadata(r.metadata);
                    if (u14 && u14.stepTimeMs > latestStepTimeMs) latestStepTimeMs = u14.stepTimeMs;
                }
            } else if (r.step_type === 15) {
                modelSteps++;
                if (r.metadata) {
                    const u = parseModelStepMetadata(r.metadata);
                    if (u) {
                        sumFresh += u.freshTokens;
                        sumCached += u.cachedTokens;
                        sumOut += u.outputTokens;
                        sumThought += u.thoughtTokens;
                        if (u.promptTokens > 0) lastPrompt = u.promptTokens;
                        if (u.stepTimeMs > latestStepTimeMs) latestStepTimeMs = u.stepTimeMs;
                        const stepTok = u.freshTokens + u.cachedTokens + u.outputTokens;
                        if (u.stepTimeMs > 0 && stepTok > 0) {
                            const dk = toDayKey(u.stepTimeMs);
                            dailyTotals[dk] = (dailyTotals[dk] || 0) + stepTok;
                        }
                        if (u.measuredTps > 0) {
                            sumGenSec += u.genSec;
                            sumGenOut += u.outputTokens;
                            lastStepTps = u.measuredTps;
                            recentStepTps.push(u.measuredTps);
                            if (recentStepTps.length > 20) recentStepTps.shift();
                        }
                    }
                }
            }
        }

        // Prune dailyTotals older than 14 days so globalState stays compact
        const cutoffKey = toDayKey(now - 14 * 86400000);
        for (const dk of Object.keys(dailyTotals)) {
            if (dk < cutoffKey) delete dailyTotals[dk];
        }

        const avgStepTps = sumGenSec >= 1.0 ? Math.min(380, Number((sumGenOut / sumGenSec).toFixed(1))) : 0;
        const isComplete = endIdx >= maxIdx;
        const entry = {
            dbSig,
            isComplete,
            lastPollTs: now,
            lastIdx: endIdx,
            maxIdx,
            latestStepTimeMs,
            userTurns,
            modelSteps,
            sumFresh,
            sumCached,
            sumIn: sumFresh + sumCached,
            sumOut,
            sumThought,
            lastPrompt,
            sumGenSec,
            sumGenOut,
            lastStepTps,
            avgStepTps,
            recentStepTps,
            dailyTotals,
            hasDailyTotals,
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
        const savedDbCache = globalState.get('agPrivateCockpit.dbExactCacheV3', {});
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
    activeLastStepTps: 0,
    activeAvgStepTps: 0,
    hasPendingHydration: false,

    globalConvsCount: 0,
    globalTotalFormatted: '0',
    globalTotalExact: '0',
    globalTotalNum: 0,

    conversationsList: [],
    workspaceSummary: [],
    dailyBurn: []
};

function formatLocalDayKey(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function computeWorkspaceSummary(renderedList) {
    const map = new Map();
    for (const r of (renderedList || [])) {
        const key = r.workspace ? String(r.workspace) : '';
        const cur = map.get(key) || {
            workspace: key,
            isUnassigned: !key,
            sessions: 0,
            turns: 0,
            inNum: 0,
            cachedNum: 0,
            outNum: 0,
            totalNum: 0,
            latestMtime: 0,
            hasActive: false
        };
        cur.sessions += 1;
        cur.turns += Number(r.msgs) || 0;
        cur.inNum += Number(r.inNum) || 0;
        cur.cachedNum += Number(r.cachedNum) || 0;
        cur.outNum += Number(r.outNum) || 0;
        cur.totalNum += Number(r.totalNum) || 0;
        if ((r.mtime || 0) > cur.latestMtime) cur.latestMtime = r.mtime || 0;
        if (r.isActive) cur.hasActive = true;
        map.set(key, cur);
    }
    const list = Array.from(map.values()).sort((a, b) => (b.totalNum - a.totalNum) || (b.latestMtime - a.latestMtime));
    const maxTot = list.reduce((acc, item) => Math.max(acc, item.totalNum || 0), 1);
    return list.map(item => ({
        workspace: item.workspace,
        isUnassigned: item.isUnassigned,
        sessions: item.sessions,
        turns: item.turns,
        cacheHitPct: formatHitRatio(item.cachedNum, item.inNum),
        outNum: item.outNum,
        outFormatted: fmt(item.outNum),
        outExact: fmtExact(item.outNum),
        totalNum: item.totalNum,
        totalFormatted: fmt(item.totalNum),
        totalExact: fmtExact(item.totalNum),
        hasActive: item.hasActive,
        sharePct: Math.max(4, Math.min(100, Math.round((item.totalNum / maxTot) * 100)))
    }));
}

function computeDailyBurn(renderedList, dbCacheMap, nowMs = Date.now()) {
    const daySums = {};
    for (const r of (renderedList || [])) {
        const cached = dbCacheMap && dbCacheMap[r.cid];
        const dt = (cached && cached.hasDailyTotals && cached.dailyTotals && typeof cached.dailyTotals === 'object') ? cached.dailyTotals : null;
        const keys = dt ? Object.keys(dt) : [];
        if (keys.length > 0) {
            for (const dk of keys) {
                daySums[dk] = (daySums[dk] || 0) + (Number(dt[dk]) || 0);
            }
        } else if (r.mtime > 0 && r.totalNum > 0) {
            const dk = formatLocalDayKey(r.mtime);
            daySums[dk] = (daySums[dk] || 0) + r.totalNum;
        }
    }

    const days = [];
    const todayDate = new Date(nowMs);
    todayDate.setHours(12, 0, 0, 0);
    for (let offset = 6; offset >= 0; offset--) {
        const d = new Date(todayDate.getTime() - offset * 86400000);
        const dateKey = formatLocalDayKey(d.getTime());
        const label = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const totalNum = Math.max(0, Math.round(daySums[dateKey] || 0));
        days.push({
            dateKey,
            label,
            isToday: offset === 0,
            totalNum,
            totalFormatted: fmt(totalNum)
        });
    }
    const maxDay = days.reduce((acc, d) => Math.max(acc, d.totalNum), 0);
    return days.map(d => Object.assign(d, {
        pctHeight: d.totalNum > 0 && maxDay > 0 ? Math.max(10, Math.round((d.totalNum / maxDay) * 100)) : 0
    }));
}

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
 * ⚡ PK-Chunked Incremental Exact SQLite + Physical Fallback Token Audit Engine (< 6ms steady-state, zero WAL mtime pollution)
 */
function computeLiveTokenAnalytics() {
    scanInvocationCount++;
    try {
        const userHome = process.env.USERPROFILE || process.env.HOME || '';
        const dataRoots = typeof getAntigravityDataRoots === 'function'
            ? getAntigravityDataRoots(userHome)
            : [path.join(userHome, '.gemini', 'antigravity'), path.join(userHome, '.gemini', 'antigravity-ide')].filter(r => fs.existsSync(r));

        const convMap = {};
        const rootsSig = dataRoots.join('|');
        const reusedConvSnap = typeof getRecentConvDirSnapshot === 'function' ? getRecentConvDirSnapshot(rootsSig, 1200) : null;

        for (const root of dataRoots) {
            const convDir = path.join(root, 'conversations');
            const brainDir = path.join(root, 'brain');

            if (reusedConvSnap && reusedConvSnap.has(root)) {
                const entries = reusedConvSnap.get(root) || [];
                const walByCid = new Map();
                for (const e of entries) {
                    if (e.kind === 'wal') walByCid.set(e.cid, e);
                }
                for (const e of entries) {
                    if (e.kind === 'db') {
                        if (!SAFE_CID_RE.test(e.cid)) continue;
                        let mtime = e.mtimeMs;
                        const w = walByCid.get(e.cid);
                        const walSize = w ? w.size : 0;
                        const walMtime = (w && walSize > 0) ? w.mtimeMs : 0;
                        if (walMtime > mtime) mtime = walMtime;

                        if (!convMap[e.cid]) convMap[e.cid] = { cid: e.cid, dbPath: '', dbSig: '', dbSize: 0, walSize: 0, brainSize: 0, msgCount: 0, maxStep: 0, mtime: 0 };
                        const isBetterDb = !convMap[e.cid].dbPath || mtime > convMap[e.cid].mtime || e.size > convMap[e.cid].dbSize;
                        if (isBetterDb) {
                            convMap[e.cid].dbPath = e.p;
                            convMap[e.cid].dbSig = `${e.mtimeMs}:${e.size}:${walSize > 0 ? walMtime : 0}:${walSize}`;
                            convMap[e.cid].dbSize = e.size;
                            convMap[e.cid].walSize = walSize;
                        }
                        if (mtime > convMap[e.cid].mtime) convMap[e.cid].mtime = mtime;
                    } else if (e.kind === 'pb') {
                        if (!SAFE_CID_RE.test(e.cid)) continue;
                        if (!convMap[e.cid]) convMap[e.cid] = { cid: e.cid, dbPath: '', dbSig: '', dbSize: 0, walSize: 0, brainSize: 0, msgCount: 0, maxStep: 0, mtime: 0 };
                        if (e.size > convMap[e.cid].dbSize) convMap[e.cid].dbSize = e.size;
                        if (e.mtimeMs > convMap[e.cid].mtime) convMap[e.cid].mtime = e.mtimeMs;
                    }
                }
            } else if (fs.existsSync(convDir)) {
                try {
                    const files = fs.readdirSync(convDir);
                    for (const f of files) {
                        if (f.endsWith('.db')) {
                            const cid = f.slice(0, -3);
                            if (!SAFE_CID_RE.test(cid)) continue;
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
                                    // CRITICAL: Ignore 0-byte checkpointed WAL mtime (prevents read-only SQLite opens from polluting dates!)
                                    if (walSize > 0) {
                                        walMtime = stWal.mtimeMs;
                                        if (walMtime > mtime) mtime = walMtime;
                                    }
                                } catch (_) { /* Optional WAL */ }

                                if (!convMap[cid]) convMap[cid] = { cid, dbPath: '', dbSig: '', dbSize: 0, walSize: 0, brainSize: 0, msgCount: 0, maxStep: 0, mtime: 0 };
                                // Prefer primary root (`antigravity`) or newer/larger DB when migrated copies exist in both roots
                                const isBetterDb = !convMap[cid].dbPath || mtime > convMap[cid].mtime || stDb.size > convMap[cid].dbSize;
                                if (isBetterDb) {
                                    convMap[cid].dbPath = dbPath;
                                    convMap[cid].dbSig = `${stDb.mtimeMs}:${stDb.size}:${walSize > 0 ? walMtime : 0}:${walSize}`;
                                    convMap[cid].dbSize = stDb.size;
                                    convMap[cid].walSize = walSize;
                                }
                                if (mtime > convMap[cid].mtime) convMap[cid].mtime = mtime;
                            } catch (_) { /* Explicit safe fallback */ }
                        } else if (f.endsWith('.pb')) {
                            const cid = f.slice(0, -3);
                            if (!SAFE_CID_RE.test(cid)) continue;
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
                    const brainConvs = fs.readdirSync(brainDir).filter(f => UUID_RE.test(f));
                    for (const cid of brainConvs) {
                        const cdir = path.join(brainDir, cid);
                        if (!convMap[cid]) convMap[cid] = { cid, dbPath: '', dbSig: '', dbSize: 0, walSize: 0, brainSize: 0, msgCount: 0, maxStep: 0, mtime: 0 };
                        const info = inspectBrainConversationFast(cdir);
                        // Deduplicate migrated brain dirs with Math.max instead of `+=` double-counting!
                        if (info.brainSize > convMap[cid].brainSize) convMap[cid].brainSize = info.brainSize;
                        if (info.msgCount > convMap[cid].msgCount) convMap[cid].msgCount = info.msgCount;
                        if (info.maxStep > convMap[cid].maxStep) convMap[cid].maxStep = info.maxStep;
                        if (info.mtime > convMap[cid].mtime) convMap[cid].mtime = info.mtime;
                    }
                } catch (_) { /* Explicit safe fallback */ }
            }
        }

        // Apply cached protobuf step timestamps (if already known) so filesystem touches never reorder historical conversations
        for (const c of Object.values(convMap)) {
            const cachedDb = dbExactCache[c.cid];
            if (cachedDb && cachedDb.latestStepTimeMs > 0 && c.walSize === 0) {
                c.mtime = cachedDb.latestStepTimeMs;
            }
        }

        const convList = Object.values(convMap).sort((a, b) => b.mtime - a.mtime);
        const liveCidSet = new Set(convList.map(c => c.cid));

        // Prune deleted conversations from ALL in-memory caches so deletion sync is immediate and memory never leaks
        for (const oldCid of Object.keys(sessionHighWaterMarks)) {
            if (!liveCidSet.has(oldCid)) delete sessionHighWaterMarks[oldCid];
        }
        for (const oldCid of Object.keys(maxPhysicalBytes)) {
            if (!liveCidSet.has(oldCid)) delete maxPhysicalBytes[oldCid];
        }
        for (const oldCid of Object.keys(dbExactCache)) {
            if (!liveCidSet.has(oldCid)) delete dbExactCache[oldCid];
        }
        for (const oldCid of Object.keys(sessionStepTracker)) {
            if (!liveCidSet.has(oldCid)) delete sessionStepTracker[oldCid];
        }
        for (const cachedDir of brainScanCache.keys()) {
            const cid = path.basename(cachedDir);
            if (!liveCidSet.has(cid)) brainScanCache.delete(cachedDir);
        }

        if (convList.length === 0) {
            globalHighWaterMark = 0;
            Object.assign(tokenAnalyticsState, {
                globalConvsCount: 0,
                globalTotalFormatted: '0',
                globalTotalExact: '0',
                globalTotalNum: 0,
                conversationsList: [],
                workspaceSummary: [],
                dailyBurn: computeDailyBurn([], {}, Date.now())
            });
            return tokenAnalyticsState;
        }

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

        // 1. Read active session SQLite incrementally (up to 2 chunks on first open so active session settles fast in < 12ms)
        let activeDbTelem = active.dbPath ? readIncrementalDbTelemetry(active.cid, active.dbPath, active.dbSig, active.walSize, true) : null;
        if (activeDbTelem && !activeDbTelem.isComplete) {
            activeDbTelem = readIncrementalDbTelemetry(active.cid, active.dbPath, active.dbSig, active.walSize, true);
        }

        // Feed real SQLite measured velocity from the active conversation into speedEngine
        if (activeDbTelem && typeof syncMeasuredStepVelocity === 'function') {
            syncMeasuredStepVelocity(activeDbTelem.lastStepTps, activeDbTelem.avgStepTps, activeDbTelem.recentStepTps);
        }

        // 2. Budgeted PK-chunked background hydration for historical DBs (< 14ms wall-clock budget per tick!)
        const hydrateStart = Date.now();
        let hydratedChunks = 0;
        let hasPendingHydration = Boolean(activeDbTelem && !activeDbTelem.isComplete);

        let currentScanGlobalSum = 0;
        const liveStreamingTokens = typeof getStreamingInFlightTokens === 'function' ? getStreamingInFlightTokens() : 0;

        const rawRows = convList.map(c => {
            const isTargetActive = c.cid === active.cid;
            let dbTelem = isTargetActive ? activeDbTelem : dbExactCache[c.cid];

            if (!isTargetActive && c.dbPath && NodeDatabaseSync) {
                const needsHydrate = !dbTelem || !dbTelem.isComplete || !dbTelem.hasDailyTotals || dbTelem.dbSig !== c.dbSig;
                if (needsHydrate && scanInvocationCount >= 2 && hydratedChunks < 3 && (Date.now() - hydrateStart) < INACTIVE_HYDRATE_BUDGET_MS) {
                    dbTelem = readIncrementalDbTelemetry(c.cid, c.dbPath, c.dbSig, c.walSize, false);
                    hydratedChunks++;
                }
                if (!dbTelem || !dbTelem.isComplete || !dbTelem.hasDailyTotals || dbTelem.dbSig !== c.dbSig) {
                    hasPendingHydration = true;
                }
            }

            if (dbTelem && dbTelem.latestStepTimeMs > 0 && c.walSize === 0) {
                c.mtime = dbTelem.latestStepTimeMs;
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

            // Use exact SQLite truth once complete (including valid 0-step empty sessions so they don't get fake 33K estimates!)
            if (dbTelem && dbTelem.isComplete) {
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
                if (dbTelem && dbTelem.workspace) workspace = dbTelem.workspace;
            }

            if (!sessionHighWaterMarks[c.cid] || (isExact && !sessionHighWaterMarks[c.cid].exact)) {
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
            const dayKeys = (dbTelem && dbTelem.hasDailyTotals && dbTelem.dailyTotals && Object.keys(dbTelem.dailyTotals).length > 0)
                ? Object.keys(dbTelem.dailyTotals).sort()
                : [formatLocalDayKey(c.mtime)];

            return {
                cid: c.cid,
                cidShort: c.cid.slice(0, 8) + '...',
                workspace: sHwm.workspace || '',
                isExact: Boolean(sHwm.exact),
                isActive: isTargetActive,
                mtime: c.mtime,
                timeStr,
                activeDays: dayKeys,
                msgs: sHwm.reqs || 0,
                modelSteps: sHwm.steps || 0,
                cacheHitPct: formatHitRatio(sHwm.cached, sHwm.in),
                inNum: sHwm.in || 0,
                cachedNum: sHwm.cached || 0,
                inFormatted: fmt(sHwm.in),
                inExact: fmtExact(sHwm.in),
                cachedFormatted: fmt(sHwm.cached),
                freshFormatted: fmt(Math.max(0, (sHwm.in || 0) - (sHwm.cached || 0))),
                thoughtFormatted: fmt(sHwm.thought || 0),
                contextFormatted: sHwm.lastPrompt > 0 ? fmt(sHwm.lastPrompt) : '--',
                avgTps: (dbTelem && dbTelem.avgStepTps) ? dbTelem.avgStepTps : 0,
                outFormatted: fmt(sHwm.out),
                outExact: fmtExact(sHwm.out),
                outNum: sHwm.out || 0,
                totalFormatted: fmt(sHwm.tot),
                totalExact: fmtExact(sHwm.tot),
                totalNum: sHwm.tot
            };
        });

        // Re-sort after authentic protobuf step timestamps are applied so ledger order is 100% chronological
        rawRows.sort((a, b) => (b.isActive - a.isActive) || (b.mtime - a.mtime));

        const maxSessionTot = rawRows.reduce((acc, r) => Math.max(acc, r.totalNum || 0), 1);
        const renderedList = rawRows.map(r => Object.assign(r, {
            sharePct: Math.max(3, Math.min(100, Math.round((r.totalNum / maxSessionTot) * 100)))
        }));
        const workspaceSummary = computeWorkspaceSummary(renderedList);
        const dailyBurn = computeDailyBurn(renderedList, dbExactCache, now);

        // Keep global total strictly consistent with the live set of retained conversations on disk
        globalHighWaterMark = Math.max(0, currentScanGlobalSum);

        const activeHwm = sessionHighWaterMarks[active.cid] || {
            exact: false, in: 0, cached: 0, fresh: 0, out: 0, thought: 0, tot: 0, lastPrompt: 0, reqs: 0, steps: 0, workspace: ''
        };

        const activeInTokens = activeHwm.in;
        const activeCachedTokens = activeHwm.cached;
        const activeFreshTokens = Math.max(0, activeInTokens - activeCachedTokens);
        const activeOutTokens = activeHwm.out;
        const activeThoughtTokens = activeHwm.thought || 0;
        const activeTotTokens = activeHwm.tot;
        const activeContextTokens = activeHwm.lastPrompt || 0;
        const totalPhysicalBytes = maxPhysicalBytes[active.cid] || (active.dbSize + active.walSize + active.brainSize);

        const completedCount = Object.values(dbExactCache).filter(v => v && v.isComplete).length;
        const persistSig = `${active.cid}:${activeTotTokens}:${globalHighWaterMark}:${convList.length}:${completedCount}`;
        if (persistentTokenStorage && persistSig !== lastPersistedSig && (now - lastPersistTimestamp) >= 8000) {
            lastPersistedSig = persistSig;
            lastPersistTimestamp = now;
            persistentTokenStorage.update('agPrivateCockpit.dbExactCacheV3', dbExactCache);
            persistentTokenStorage.update('agPrivateCockpit.sessionHighWaterMarksV2', sessionHighWaterMarks);
            persistentTokenStorage.update('agPrivateCockpit.maxPhysicalBytes', maxPhysicalBytes);
            persistentTokenStorage.update('agPrivateCockpit.globalHighWaterMarkV2', globalHighWaterMark);
        }

        Object.assign(tokenAnalyticsState, {
            isExactSqlite: Boolean(activeHwm.exact),
            activeConvId: active.cid,
            activeConvShort: active.cid.slice(0, 8) + '...',
            activeWorkspace: activeHwm.workspace || '',
            activeRequests: activeHwm.reqs || 0,
            activeUserTurns: (activeDbTelem && activeDbTelem.userTurns) ? activeDbTelem.userTurns : (activeHwm.reqs || 0),
            activeModelSteps: activeHwm.steps || 0,
            activeSteps: activeHwm.steps || 0,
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
            activeLastStepTps: (activeDbTelem && activeDbTelem.lastStepTps) ? activeDbTelem.lastStepTps : 0,
            activeAvgStepTps: (activeDbTelem && activeDbTelem.avgStepTps) ? activeDbTelem.avgStepTps : 0,
            hasPendingHydration,
            streamingInFlight: liveStreamingTokens,
            activeDbPromptTokens: activeContextTokens,

            globalConvsCount: convList.length,
            globalTotalFormatted: fmt(globalHighWaterMark),
            globalTotalExact: fmtExact(globalHighWaterMark),
            globalTotalNum: globalHighWaterMark,

            conversationsList: renderedList,
            workspaceSummary,
            dailyBurn
        });

        return tokenAnalyticsState;
    } catch (_) {
        /* Explicit safe fallback: non-blocking */
        return tokenAnalyticsState;
    }
}

function csvCell(val) {
    const s = String(val === null || val === undefined ? '' : val);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Build sanitized local audit payloads (CSV + JSON) with zero local filesystem paths.
 */
function buildAuditExportData(tokens, quota, speed) {
    const tok = tokens || tokenAnalyticsState;
    const qta = quota || {};
    const spd = speed || {};
    const exportedAt = new Date().toISOString();

    const sessions = (tok.conversationsList || []).map(r => ({
        sessionId: r.cid,
        workspace: r.workspace || 'Unassigned',
        active: Boolean(r.isActive),
        exactSqlite: Boolean(r.isExact),
        lastActivity: r.timeStr,
        activeDays: Array.isArray(r.activeDays) ? r.activeDays : [],
        turns: r.msgs || 0,
        modelSteps: r.modelSteps || 0,
        inputTokens: r.inNum || 0,
        cachedTokens: r.cachedNum || 0,
        cacheHitRate: r.cacheHitPct || '0%',
        outputTokens: r.outNum || 0,
        totalTokens: r.totalNum || 0,
        avgStepTps: r.avgTps || 0
    }));

    const csvHeader = [
        'SessionId', 'Workspace', 'Active', 'ExactSQLite', 'LastActivity',
        'Turns', 'ModelSteps', 'InputTokens', 'CachedTokens', 'CacheHitRate',
        'OutputTokens', 'TotalTokens', 'AvgStepTPS'
    ].join(',');

    const csvRows = sessions.map(s => [
        s.sessionId, s.workspace, s.active, s.exactSqlite, s.lastActivity,
        s.turns, s.modelSteps, s.inputTokens, s.cachedTokens, s.cacheHitRate,
        s.outputTokens, s.totalTokens, s.avgStepTps
    ].map(csvCell).join(','));

    const csv = [csvHeader, ...csvRows].join('\n') + '\n';

    const jsonObj = {
        schema: 'antigravity-private-cockpit-audit-v1',
        exportedAt,
        quota: {
            dataSource: qta.dataSource || 'unknown',
            lastSyncTime: qta.lastSyncTime || '--:--:--',
            gemini: qta.gemini ? {
                unavailable: Boolean(qta.gemini.unavailable),
                weeklyPercent: qta.gemini.weeklyPercent,
                fiveHourPercent: qta.gemini.fiveHourPercent,
                fiveHourDisabled: Boolean(qta.gemini.fiveHourDisabled),
                weeklyResetIso: qta.gemini.weeklyResetIso || '',
                depletionEta: qta.gemini.depletionEta || null
            } : null,
            claude: qta.claude ? {
                unavailable: Boolean(qta.claude.unavailable),
                weeklyPercent: qta.claude.weeklyPercent,
                fiveHourPercent: qta.claude.fiveHourPercent,
                fiveHourDisabled: Boolean(qta.claude.fiveHourDisabled),
                weeklyResetIso: qta.claude.weeklyResetIso || '',
                depletionEta: qta.claude.depletionEta || null
            } : null
        },
        velocity: {
            currentTps: spd.currentTps || 0,
            lastStepTps: spd.lastStepTps || tok.activeLastStepTps || 0,
            avgStepTps: spd.avgStepTps || tok.activeAvgStepTps || 0,
            peakTps: spd.peakTps || 0,
            latencyMs: spd.latencyMs || 0
        },
        summary: {
            activeConvId: tok.activeConvId || '',
            activeWorkspace: tok.activeWorkspace || '',
            activeTotalTokens: tok.activeTotalNum || 0,
            activeCachedPercent: tok.activeCachedPercent || '0%',
            globalSessions: tok.globalConvsCount || 0,
            globalTotalTokens: tok.globalTotalNum || 0
        },
        dailyBurn: Array.isArray(tok.dailyBurn) ? tok.dailyBurn : [],
        workspaces: Array.isArray(tok.workspaceSummary) ? tok.workspaceSummary : [],
        sessions
    };

    return {
        csv,
        json: JSON.stringify(jsonObj, null, 2) + '\n'
    };
}

module.exports = {
    decodeVarint,
    parseModelStepMetadata,
    extractWorkspaceFromBlob,
    openReadOnlySqlite,
    readIncrementalDbTelemetry,
    computeWorkspaceSummary,
    computeDailyBurn,
    buildAuditExportData,
    initTokenScannerStorage,
    tokenAnalyticsState,
    getTokenAnalyticsState,
    computeLiveTokenAnalytics
};
