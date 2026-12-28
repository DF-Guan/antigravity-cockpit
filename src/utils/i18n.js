let vscode = null;
try {
    vscode = require('vscode');
} catch (_) { /* Explicit safe fallback: standalone Node/CLI execution */ }

function getEffectiveLang() {
    if (!vscode || !vscode.workspace) return 'en';
    const cfg = vscode.workspace.getConfiguration('agPrivateCockpit');
    const pref = cfg.get('defaultLanguage', 'auto');
    if (pref === 'zh') return 'zh';
    if (pref === 'en') return 'en';
    const locale = (vscode.env && vscode.env.language) || 'en';
    return locale.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

function formatClockHms(d = new Date()) {
    const dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt.getTime())) return '--:--:--';
    const hh = String(dt.getHours()).padStart(2, '0');
    const mi = String(dt.getMinutes()).padStart(2, '0');
    const ss = String(dt.getSeconds()).padStart(2, '0');
    return `${hh}:${mi}:${ss}`;
}

function computeCountdownFromIso(isoResetTime) {
    if (!isoResetTime) return null;
    try {
        const targetMs = new Date(isoResetTime).getTime();
        if (isNaN(targetMs)) return null;
        const diffMs = targetMs - Date.now();
        if (diffMs <= 0) return { zh: '即将满额', en: 'Refreshing now' };
        const totalMins = Math.round(diffMs / 60000);
        const days = Math.floor(totalMins / 1440);
        const hours = Math.floor((totalMins % 1440) / 60);
        const mins = totalMins % 60;
        const zhParts = [];
        const enParts = [];
        if (days > 0) { zhParts.push(`${days}天`); enParts.push(`${days}d`); }
        if (hours > 0) { zhParts.push(`${hours}小时`); enParts.push(`${hours}h`); }
        if (mins > 0 && days === 0) { zhParts.push(`${mins}分钟`); enParts.push(`${mins}m`); }
        if (zhParts.length === 0) return { zh: '不足1分钟后', en: 'in <1 min' };
        return { zh: zhParts.join(' ') + '后', en: 'in ' + enParts.join(' ') };
    } catch (_) {
        /* Explicit safe fallback: non-blocking */
        return null;
    }
}

function formatLocalResetClock(isoResetTime) {
    if (!isoResetTime) return '';
    try {
        const d = new Date(isoResetTime);
        if (isNaN(d.getTime()) || d.getTime() <= Date.now()) return '';
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const hh = String(d.getHours()).padStart(2, '0');
        const mi = String(d.getMinutes()).padStart(2, '0');
        return `${mm}-${dd} ${hh}:${mi}`;
    } catch (_) {
        /* Explicit safe fallback: non-blocking */
        return '';
    }
}

function formatTime(desc, isoResetTime) {
    if (desc) {
        const match = desc.match(/(?:refresh(?:es)?|resets?)\s+in\s+([^.]+)/i);
        if (match) {
            const raw = match[1].trim();
            const zh = raw
                .replace(/less than a minute/i, '不足1分钟')
                .replace(/\bdays?\b/gi, '天')
                .replace(/\bhours?\b/gi, '小时')
                .replace(/\bminutes?\b|\bmins?\b/gi, '分钟')
                .replace(/(\d+)\s*d\b/gi, '$1天')
                .replace(/(\d+)\s*h\b/gi, '$1小时')
                .replace(/(\d+)\s*m\b/gi, '$1分钟')
                .replace(/,\s*/g, ' ')
                .replace(/(\d+)\s+(天|小时|分钟)/g, '$1$2')
                .replace(/\s+/g, ' ')
                .trim() + '后';
            return { zh, en: 'in ' + raw };
        }
    }
    const isoResult = computeCountdownFromIso(isoResetTime);
    if (isoResult) return isoResult;
    return { zh: '', en: '' };
}

module.exports = {
    getEffectiveLang,
    formatClockHms,
    formatTime,
    computeCountdownFromIso,
    formatLocalResetClock
};
