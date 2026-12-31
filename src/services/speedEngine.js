const fs = require('fs');
const path = require('path');
const { formatClockHms } = require('../utils/i18n');

const SPEED_HISTORY_LEN = 20;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const liveSpeedState = {
    currentTps: 0,
    peakTps: 0,
    lastStepTps: 0,
    avgStepTps: 0,
    latencyMs: 12,
    isStreaming: false,
    hasPhysicalDelta: false,
    consecutiveIdleCount: 99,
    history: new Array(SPEED_HISTORY_LEN).fill(0),
    recentStepTps: [],
    lastMeasuredTime: formatClockHms()
};

let persistentSpeedStorage = null;
let prevTotalBytes = 0;
let prevScanTime = 0;
let prevLatestMtime = 0;
let prevCalculatedTps = 0;
let consecutiveIdleCount = 99;
let streamingStreakTicks = 0;
let streamingTokenAccumulator = 0;
let lastStreamingTick = 0;

function initSpeedEngineStorage(globalState) {
    if (globalState) {
        persistentSpeedStorage = globalState;
        const savedPeak = globalState.get('agPrivateCockpit.peakTps', 0);
        if (typeof savedPeak === 'number' && savedPeak > 0 && savedPeak <= 400) {
            liveSpeedState.peakTps = savedPeak;
        }
    }
}

function getLiveSpeedState() {
    return liveSpeedState;
}

function pushSpeedSample(tps) {
    const val = Math.max(0, Number(tps) || 0);
    if (!Array.isArray(liveSpeedState.history)) {
        liveSpeedState.history = new Array(SPEED_HISTORY_LEN).fill(0);
    }
    liveSpeedState.history.push(val);
    if (liveSpeedState.history.length > SPEED_HISTORY_LEN) {
        liveSpeedState.history.splice(0, liveSpeedState.history.length - SPEED_HISTORY_LEN);
    }
}

function getAntigravityDataRoots(userHome) {
    if (!userHome) return [];
    const candidates = [
        path.join(userHome, '.gemini', 'antigravity'),
        path.join(userHome, '.gemini', 'antigravity-ide')
    ];
    return candidates.filter(root => {
        try {
            return fs.existsSync(root);
        } catch (_) {
            /* Explicit safe fallback: non-blocking */
            return false;
        }
    });
}

let cachedBrainBytesTotal = 0;
let cachedBrainLatestMtime = 0;
let lastConvScanSnapshot = { ts: 0, rootsSig: '', entriesByRoot: null };

function getRecentConvDirSnapshot(rootsSig, maxAgeMs = 1200) {
    if (lastConvScanSnapshot.entriesByRoot &&
        lastConvScanSnapshot.rootsSig === rootsSig &&
        (Date.now() - lastConvScanSnapshot.ts) <= maxAgeMs) {
        return lastConvScanSnapshot.entriesByRoot;
    }
    return null;
}

function syncMeasuredStepVelocity(lastStepTps, avgStepTps, recentStepTps) {
    if (typeof lastStepTps === 'number' && lastStepTps > 0 && lastStepTps <= 400) {
        liveSpeedState.lastStepTps = Number(lastStepTps.toFixed(1));
        if (liveSpeedState.lastStepTps > liveSpeedState.peakTps) {
            liveSpeedState.peakTps = liveSpeedState.lastStepTps;
            if (persistentSpeedStorage) {
                try {
                    persistentSpeedStorage.update('agPrivateCockpit.peakTps', liveSpeedState.peakTps);
                } catch (_) { /* Explicit safe fallback: non-blocking */ }
            }
        }
    }
    if (typeof avgStepTps === 'number' && avgStepTps > 0 && avgStepTps <= 400) {
        liveSpeedState.avgStepTps = Number(avgStepTps.toFixed(1));
    }
    if (Array.isArray(recentStepTps) && recentStepTps.length > 0) {
        liveSpeedState.recentStepTps = recentStepTps.slice(-SPEED_HISTORY_LEN);
    }
}

function scanRealTimeConversationActivity() {
    const tStart = Date.now();
    try {
        const userHome = process.env.USERPROFILE || process.env.HOME || '';
        const dataRoots = getAntigravityDataRoots(userHome);
        let latestMtime = 0;

        // Deduplicate per-conversation byte sizes across migrated roots (`antigravity` vs `antigravity-ide`)
        const dbBytesByCid = new Map();
        const logBytesByCid = new Map();
        const entriesByRoot = new Map();
        // Fast-path during deep idle: skip redundant full brain/ NTFS sweeps 3 out of 4 ticks (conversations/ still checked every tick for instant wake-up)
        const skipBrainSweep = consecutiveIdleCount >= 6 && (consecutiveIdleCount % 4 !== 0) && cachedBrainBytesTotal > 0;

        for (const root of dataRoots) {
            const convDir = path.join(root, 'conversations');
            const brainDir = path.join(root, 'brain');
            const rootEntries = [];

            if (fs.existsSync(convDir)) {
                try {
                    const files = fs.readdirSync(convDir);
                    for (const f of files) {
                        if (f.endsWith('.db-wal')) {
                            const cid = f.slice(0, -7);
                            const p = path.join(convDir, f);
                            try {
                                const st = fs.statSync(p);
                                rootEntries.push({ f, cid, kind: 'wal', p, size: st.size, mtimeMs: st.mtimeMs });
                                // Ignore 0-byte checkpointed WAL files (prevents false mtime spikes from read-only opens)
                                if (st.size > 0) {
                                    if (st.mtimeMs > latestMtime) latestMtime = st.mtimeMs;
                                    const cur = dbBytesByCid.get(cid) || { db: 0, wal: 0 };
                                    if (st.size > cur.wal) cur.wal = st.size;
                                    dbBytesByCid.set(cid, cur);
                                }
                            } catch (_) { /* Explicit safe fallback: non-blocking */ }
                        } else if (f.endsWith('.db') || f.endsWith('.pb')) {
                            const cid = f.slice(0, -3);
                            const p = path.join(convDir, f);
                            try {
                                const st = fs.statSync(p);
                                rootEntries.push({ f, cid, kind: f.endsWith('.db') ? 'db' : 'pb', p, size: st.size, mtimeMs: st.mtimeMs });
                                if (st.mtimeMs > latestMtime) latestMtime = st.mtimeMs;
                                const cur = dbBytesByCid.get(cid) || { db: 0, wal: 0 };
                                if (st.size > cur.db) cur.db = st.size;
                                dbBytesByCid.set(cid, cur);
                            } catch (_) { /* Explicit safe fallback: non-blocking */ }
                        }
                    }
                } catch (_) { /* Explicit safe fallback: non-blocking */ }
            }
            entriesByRoot.set(root, rootEntries);

            if (!skipBrainSweep && fs.existsSync(brainDir)) {
                try {
                    const convs = fs.readdirSync(brainDir);
                    for (const c of convs) {
                        if (!UUID_RE.test(c)) continue;
                        const logsDir = path.join(brainDir, c, '.system_generated', 'logs');
                        const lp = path.join(logsDir, 'transcript.jsonl');
                        const lpFull = path.join(logsDir, 'transcript_full.jsonl');
                        let bestLogSize = 0;
                        if (fs.existsSync(lp)) {
                            try {
                                const st = fs.statSync(lp);
                                if (st.mtimeMs > latestMtime) latestMtime = st.mtimeMs;
                                bestLogSize = st.size;
                            } catch (_) { /* Explicit safe fallback: non-blocking */ }
                        }
                        if (fs.existsSync(lpFull)) {
                            try {
                                const stFull = fs.statSync(lpFull);
                                if (stFull.mtimeMs > latestMtime) latestMtime = stFull.mtimeMs;
                                if (bestLogSize === 0) bestLogSize = stFull.size;
                            } catch (_) { /* Explicit safe fallback: non-blocking */ }
                        }
                        if (bestLogSize > (logBytesByCid.get(c) || 0)) {
                            logBytesByCid.set(c, bestLogSize);
                        }
                    }
                } catch (_) { /* Explicit safe fallback: non-blocking */ }
            }
        }

        let totalBytes = 0;
        for (const v of dbBytesByCid.values()) totalBytes += v.db + v.wal;
        if (skipBrainSweep) {
            totalBytes += cachedBrainBytesTotal;
            if (cachedBrainLatestMtime > latestMtime) latestMtime = cachedBrainLatestMtime;
        } else {
            let brainSum = 0;
            for (const sz of logBytesByCid.values()) brainSum += sz;
            cachedBrainBytesTotal = brainSum;
            cachedBrainLatestMtime = latestMtime;
            totalBytes += brainSum;
        }

        const now = Date.now();
        lastConvScanSnapshot = { ts: now, rootsSig: dataRoots.join('|'), entriesByRoot };
        const diffMs = latestMtime > 0 ? (now - latestMtime) : 999999;
        const probeLatency = now - tStart;
        if (probeLatency >= 0) {
            liveSpeedState.latencyMs = Math.min(80, Math.max(4, probeLatency + 6));
        }
        const isStreaming = diffMs < 3500;
        return { latestMtime, totalBytes, diffMs, isStreaming, now };
    } catch (_) {
        /* Explicit safe fallback: non-blocking */
        return { latestMtime: 0, totalBytes: 0, diffMs: 999999, isStreaming: false, now: Date.now() };
    }
}

function getStreamingInFlightTokens() {
    return streamingTokenAccumulator;
}

function updateLiveSpeedEngine() {
    const act = scanRealTimeConversationActivity();
    const now = act.now;

    if (prevScanTime === 0) {
        prevTotalBytes = act.totalBytes;
        prevLatestMtime = act.latestMtime;
        prevScanTime = now;
        liveSpeedState.isStreaming = false;
        liveSpeedState.currentTps = 0;
        liveSpeedState.hasPhysicalDelta = false;
        liveSpeedState.consecutiveIdleCount = consecutiveIdleCount;
        pushSpeedSample(0);
        return liveSpeedState;
    }

    const elapsedSec = Math.max(0.4, (now - prevScanTime) / 1000);
    const deltaBytes = act.totalBytes > prevTotalBytes ? (act.totalBytes - prevTotalBytes) : 0;
    const mtimeAdvanced = act.latestMtime > prevLatestMtime;
    const hasPhysicalDelta = deltaBytes > 0 || mtimeAdvanced;

    const isActivelyGenerating = (deltaBytes >= 24 && act.diffMs < 3500) ||
        (prevCalculatedTps > 12 && act.diffMs < 2800 && consecutiveIdleCount === 0);

    if (isActivelyGenerating) {
        consecutiveIdleCount = 0;
        streamingStreakTicks++;
        liveSpeedState.isStreaming = true;
        liveSpeedState.hasPhysicalDelta = hasPhysicalDelta;
        liveSpeedState.consecutiveIdleCount = 0;
        liveSpeedState.lastMeasuredTime = formatClockHms(new Date(now));

        let dynamicTps = 0;
        if (deltaBytes >= 24) {
            const effectiveBytes = deltaBytes > 28000 ? (28000 + Math.sqrt(deltaBytes - 28000) * 18) : deltaBytes;
            const rawTps = (effectiveBytes / 4.1) / elapsedSec;
            const clampedTps = Math.min(295, Math.max(18, rawTps));
            dynamicTps = prevCalculatedTps > 0
                ? (prevCalculatedTps * 0.42 + clampedTps * 0.58)
                : clampedTps;
        } else {
            dynamicTps = Math.max(14, prevCalculatedTps * 0.74);
        }

        const formattedTps = Number(dynamicTps.toFixed(1));
        liveSpeedState.currentTps = formattedTps;
        prevCalculatedTps = formattedTps;
        pushSpeedSample(formattedTps);

        if (streamingStreakTicks >= 2 && formattedTps > liveSpeedState.peakTps) {
            liveSpeedState.peakTps = formattedTps;
            if (persistentSpeedStorage) {
                try {
                    persistentSpeedStorage.update('agPrivateCockpit.peakTps', liveSpeedState.peakTps);
                } catch (_) { /* Explicit safe fallback: non-blocking */ }
            }
        }

        if (lastStreamingTick > 0 && now > lastStreamingTick) {
            const stepSec = (now - lastStreamingTick) / 1000;
            if (stepSec > 0 && stepSec < 3.5) {
                streamingTokenAccumulator += Math.round(formattedTps * stepSec);
            }
        }
        lastStreamingTick = now;
    } else {
        consecutiveIdleCount++;
        streamingStreakTicks = 0;
        liveSpeedState.hasPhysicalDelta = hasPhysicalDelta;
        liveSpeedState.consecutiveIdleCount = consecutiveIdleCount;

        if (consecutiveIdleCount === 1 && prevCalculatedTps >= 20) {
            const landingTps = Number((prevCalculatedTps * 0.32).toFixed(1));
            liveSpeedState.currentTps = landingTps;
            liveSpeedState.isStreaming = false;
            prevCalculatedTps = landingTps;
            pushSpeedSample(landingTps);
        } else {
            liveSpeedState.isStreaming = false;
            liveSpeedState.currentTps = 0;
            prevCalculatedTps = 0;
            streamingTokenAccumulator = 0;
            lastStreamingTick = 0;
            pushSpeedSample(0);
        }
    }

    prevTotalBytes = act.totalBytes;
    prevLatestMtime = act.latestMtime;
    prevScanTime = now;
    return liveSpeedState;
}

module.exports = {
    SPEED_HISTORY_LEN,
    liveSpeedState,
    getLiveSpeedState,
    getStreamingInFlightTokens,
    getAntigravityDataRoots,
    getRecentConvDirSnapshot,
    scanRealTimeConversationActivity,
    syncMeasuredStepVelocity,
    updateLiveSpeedEngine,
    initSpeedEngineStorage
};
