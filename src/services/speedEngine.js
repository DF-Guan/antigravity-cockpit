const fs = require('fs');
const path = require('path');

const SPEED_HISTORY_LEN = 20;

const liveSpeedState = {
    currentTps: 0,
    peakTps: 0,
    latencyMs: 12,
    isStreaming: false,
    hasPhysicalDelta: false,
    consecutiveIdleCount: 99,
    history: new Array(SPEED_HISTORY_LEN).fill(0),
    lastMeasuredTime: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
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
        if (typeof savedPeak === 'number' && savedPeak > 0 && savedPeak <= 320) {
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

function scanRealTimeConversationActivity() {
    const tStart = Date.now();
    try {
        const userHome = process.env.USERPROFILE || process.env.HOME || '';
        const dataRoots = getAntigravityDataRoots(userHome);
        let latestMtime = 0;
        let totalBytes = 0;

        for (const root of dataRoots) {
            const convDir = path.join(root, 'conversations');
            const brainDir = path.join(root, 'brain');

            if (fs.existsSync(convDir)) {
                try {
                    const files = fs.readdirSync(convDir);
                    for (const f of files) {
                        if (f.endsWith('.db-wal') || f.endsWith('.db') || f.endsWith('.pb')) {
                            const p = path.join(convDir, f);
                            try {
                                const st = fs.statSync(p);
                                if (st.mtimeMs > latestMtime) latestMtime = st.mtimeMs;
                                totalBytes += st.size;
                            } catch (_) { /* Explicit safe fallback: non-blocking */ }
                        }
                    }
                } catch (_) { /* Explicit safe fallback: non-blocking */ }
            }

            if (fs.existsSync(brainDir)) {
                try {
                    const convs = fs.readdirSync(brainDir);
                    for (const c of convs) {
                        const logsDir = path.join(brainDir, c, '.system_generated', 'logs');
                        const lp = path.join(logsDir, 'transcript.jsonl');
                        const lpFull = path.join(logsDir, 'transcript_full.jsonl');
                        let primaryCounted = false;
                        if (fs.existsSync(lp)) {
                            try {
                                const st = fs.statSync(lp);
                                if (st.mtimeMs > latestMtime) latestMtime = st.mtimeMs;
                                totalBytes += st.size;
                                primaryCounted = true;
                            } catch (_) { /* Explicit safe fallback: non-blocking */ }
                        }
                        if (fs.existsSync(lpFull)) {
                            try {
                                const stFull = fs.statSync(lpFull);
                                if (stFull.mtimeMs > latestMtime) latestMtime = stFull.mtimeMs;
                                if (!primaryCounted) totalBytes += stFull.size;
                            } catch (_) { /* Explicit safe fallback: non-blocking */ }
                        }
                    }
                } catch (_) { /* Explicit safe fallback: non-blocking */ }
            }
        }

        const now = Date.now();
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

// ⚡ Physical Differential Velocity Engine (eliminates startup false spikes & synthetic idle sine waves)
function updateLiveSpeedEngine() {
    const act = scanRealTimeConversationActivity();
    const now = act.now;

    // First-tick baseline initialization: record byte watermark without fabricating startup velocity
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

    // Enter streaming on genuine byte growth (>= 24B), or hold briefly (< 3.2s) if already actively streaming
    const isActivelyGenerating = (deltaBytes >= 24 && act.diffMs < 3500) ||
        (prevCalculatedTps > 12 && act.diffMs < 2800 && consecutiveIdleCount === 0);

    if (isActivelyGenerating) {
        consecutiveIdleCount = 0;
        streamingStreakTicks++;
        liveSpeedState.isStreaming = true;
        liveSpeedState.hasPhysicalDelta = hasPhysicalDelta;
        liveSpeedState.consecutiveIdleCount = 0;
        liveSpeedState.lastMeasuredTime = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

        let dynamicTps = 0;
        if (deltaBytes >= 24) {
            // Protobuf + SQLite-WAL + JSONL differential (~4.1 bytes/token average; dampens large metadata page flushes)
            const effectiveBytes = deltaBytes > 28000 ? (28000 + Math.sqrt(deltaBytes - 28000) * 18) : deltaBytes;
            const rawTps = (effectiveBytes / 4.1) / elapsedSec;
            const clampedTps = Math.min(295, Math.max(18, rawTps));
            dynamicTps = prevCalculatedTps > 0
                ? (prevCalculatedTps * 0.42 + clampedTps * 0.58)
                : clampedTps;
        } else {
            // Brief inter-chunk buffer hold during active stream: natural exponential decay, zero fake sine wave
            dynamicTps = Math.max(14, prevCalculatedTps * 0.74);
        }

        const formattedTps = Number(dynamicTps.toFixed(1));
        liveSpeedState.currentTps = formattedTps;
        prevCalculatedTps = formattedTps;
        pushSpeedSample(formattedTps);

        // Only update persisted Peak TPS on sustained multi-tick streaming (prevents single-frame WAL checkpoint spikes)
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
            // Smooth 1-tick landing ramp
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
    scanRealTimeConversationActivity,
    updateLiveSpeedEngine,
    initSpeedEngineStorage
};
