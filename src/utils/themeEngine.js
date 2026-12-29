const fs = require('fs');
const path = require('path');

let vscode = null;
try {
    vscode = require('vscode');
} catch (_) {
    /* Explicit safe fallback: standalone Node unit tests without vscode host */
    vscode = null;
}

let cachedResolution = null;
let cachedSig = '';

function invalidateThemeCache() {
    cachedResolution = null;
    cachedSig = '';
}

/**
 * String-aware JSONC stripper: removes // line comments, /* block comments * /,
 * and trailing commas without corrupting URLs like "vscode://schemas/color-theme".
 */
function stripJsonc(text) {
    const src = String(text || '');
    let out = '';
    let i = 0;
    let inStr = false;
    let escape = false;
    while (i < src.length) {
        const ch = src[i];
        const next = src[i + 1];
        if (inStr) {
            out += ch;
            if (escape) {
                escape = false;
            } else if (ch === '\\') {
                escape = true;
            } else if (ch === '"') {
                inStr = false;
            }
            i++;
            continue;
        }
        if (ch === '"') {
            inStr = true;
            out += ch;
            i++;
            continue;
        }
        if (ch === '/' && next === '/') {
            i += 2;
            while (i < src.length && src[i] !== '\n') i++;
            continue;
        }
        if (ch === '/' && next === '*') {
            i += 2;
            while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
            i += 2;
            continue;
        }
        out += ch;
        i++;
    }
    return out.replace(/,\s*([}\]])/g, '$1');
}

function parseJsoncFile(filePath) {
    try {
        if (!filePath || !fs.existsSync(filePath)) return null;
        const raw = fs.readFileSync(filePath, 'utf8');
        return JSON.parse(stripJsonc(raw));
    } catch (_) {
        /* Explicit safe fallback: ignore malformed third-party theme files */
        return null;
    }
}

function loadThemeColorsRecursive(themeFilePath, depth = 0, visited = new Set()) {
    if (!themeFilePath || depth > 6) return {};
    const abs = path.resolve(themeFilePath);
    if (visited.has(abs)) return {};
    visited.add(abs);
    const parsed = parseJsoncFile(abs);
    if (!parsed || typeof parsed !== 'object') return {};
    let merged = {};
    if (typeof parsed.include === 'string' && parsed.include.trim()) {
        const parentPath = path.resolve(path.dirname(abs), parsed.include);
        merged = loadThemeColorsRecursive(parentPath, depth + 1, visited);
    }
    if (parsed.colors && typeof parsed.colors === 'object') {
        Object.assign(merged, parsed.colors);
    }
    return merged;
}

function resolveNlsLabel(extPath, rawLabel) {
    const str = String(rawLabel || '');
    if (!str.includes('%')) return str;
    try {
        const nlsPath = path.join(extPath, 'package.nls.json');
        const nls = parseJsoncFile(nlsPath);
        if (!nls) return str;
        return str.replace(/%([^%]+)%/g, (_, key) => (typeof nls[key] === 'string' ? nls[key] : key));
    } catch (_) {
        /* Explicit safe fallback: return raw label */
        return str;
    }
}

function parseHexColor(hex, fallbackBase = { r: 30, g: 30, b: 30 }) {
    if (typeof hex !== 'string') return null;
    const clean = hex.trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{3,8}$/.test(clean)) return null;
    let r, g, b, a = 1;
    if (clean.length === 3 || clean.length === 4) {
        r = parseInt(clean[0] + clean[0], 16);
        g = parseInt(clean[1] + clean[1], 16);
        b = parseInt(clean[2] + clean[2], 16);
        if (clean.length === 4) a = parseInt(clean[3] + clean[3], 16) / 255;
    } else if (clean.length === 6 || clean.length === 8) {
        r = parseInt(clean.slice(0, 2), 16);
        g = parseInt(clean.slice(2, 4), 16);
        b = parseInt(clean.slice(4, 6), 16);
        if (clean.length === 8) a = parseInt(clean.slice(6, 8), 16) / 255;
    } else {
        return null;
    }
    if (a < 1) {
        r = Math.round(r * a + fallbackBase.r * (1 - a));
        g = Math.round(g * a + fallbackBase.g * (1 - a));
        b = Math.round(b * a + fallbackBase.b * (1 - a));
    }
    return { r, g, b };
}

function rgbToHex({ r, g, b }) {
    const c = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0').toUpperCase();
    return `#${c(r)}${c(g)}${c(b)}`;
}

function relativeLuminance({ r, g, b }) {
    const lin = v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(rgbA, rgbB) {
    const l1 = relativeLuminance(rgbA);
    const l2 = relativeLuminance(rgbB);
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
}

function rgbToHsl({ r, g, b }) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    const l = (max + min) / 2;
    let h = 0, s = 0;
    if (d !== 0) {
        s = d / (1 - Math.abs(2 * l - 1));
        if (max === rn) h = ((gn - bn) / d) % 6;
        else if (max === gn) h = (bn - rn) / d + 2;
        else h = (rn - gn) / d + 4;
        h = Math.round(h * 60);
        if (h < 0) h += 360;
    }
    return { h, s, l, chroma: Math.max(r, g, b) - Math.min(r, g, b) };
}

function hueDistanceDeg(h1, h2) {
    const d = Math.abs(h1 - h2) % 360;
    return d > 180 ? 360 - d : d;
}

function mixRgb(a, b, t) {
    return {
        r: a.r + (b.r - a.r) * t,
        g: a.g + (b.g - a.g) * t,
        b: a.b + (b.b - a.b) * t
    };
}

/**
 * Classifies any surface background hex into one of four visual regimes:
 * - 'light-neutral': light gray / white / warm cream (e.g. Light Modern, Solarized Light, Tokyo Night Light)
 * - 'dark-neutral':  obsidian / charcoal / muted dark (e.g. Dark Modern, Tokyo Night, Monokai)
 * - 'colored-dark':  vivid/saturated dark-mid bar (e.g. Visual Studio Light/Dark #007ACC, Quiet Light #705697, Red #700000, No-Folder #68217A, Debug #CC6633, Solarized Dark #00212B)
 * - 'colored-light': saturated pastel light bar
 */
function classifySurface(bgHex) {
    const rgb = parseHexColor(bgHex) || { r: 24, g: 24, b: 24 };
    const lum = relativeLuminance(rgb);
    const hsl = rgbToHsl(rgb);
    const isLight = lum > 0.40;
    const isSaturated = hsl.chroma >= 44 && hsl.s >= 0.24;
    let regime;
    if (isLight) {
        regime = isSaturated ? 'colored-light' : 'light-neutral';
    } else {
        regime = isSaturated ? 'colored-dark' : 'dark-neutral';
    }
    return { hex: rgbToHex(rgb), rgb, lum, hsl, isLight, isSaturated, regime };
}

/**
 * Guarantees WCAG contrast against bgRgb by nudging toward white (on dark/colored-dark)
 * or near-black ink (on light) while respecting hue separation on saturated bars.
 */
function ensureContrastHex(candidateHex, bgSurface, minRatio = 4.5, avoidHueClash = false) {
    const cand = parseHexColor(candidateHex);
    if (!cand) return bgSurface.isLight ? '#1A1715' : '#FFFFFF';
    const bgRgb = bgSurface.rgb;
    const targetEnd = bgSurface.isLight ? { r: 17, g: 16, b: 15 } : { r: 255, g: 255, b: 255 };

    // On saturated colored bars, prevent same-hue icon/text collision (e.g. blue icon on #007ACC blue)
    let working = cand;
    if (avoidHueClash && bgSurface.isSaturated) {
        const cHsl = rgbToHsl(cand);
        if (cHsl.chroma >= 30 && hueDistanceDeg(cHsl.h, bgSurface.hsl.h) < 42) {
            working = mixRgb(cand, targetEnd, 0.85);
        }
    }

    if (contrastRatio(working, bgRgb) >= minRatio) {
        return rgbToHex(working);
    }
    for (let step = 1; step <= 16; step++) {
        const mixed = mixRgb(working, targetEnd, step / 16);
        if (contrastRatio(mixed, bgRgb) >= minRatio) {
            return rgbToHex(mixed);
        }
    }
    return rgbToHex(targetEnd);
}

/**
 * Builds a contrast-guaranteed palette for the VS Code Status Bar given its real resolved background hex.
 * Notice: on saturated colored bars (Visual Studio Light #007ACC, Quiet Light #705697, Red #700000,
 * No-Folder #68217A, Debug #CC6633), normal healthy numbers return `undefined` so they inherit VS Code's
 * native crisp statusBar.foreground (#FFFFFF) without chromatic clash!
 */
function buildStatusBarPaletteForBg(bgHex, fgHex) {
    const surf = classifySurface(bgHex);
    const fgRgb = parseHexColor(fgHex);
    const nativeFgHex = (fgRgb && contrastRatio(fgRgb, surf.rgb) >= 4.2)
        ? rgbToHex(fgRgb)
        : (surf.isLight ? '#1F1F1F' : '#FFFFFF');

    if (surf.regime === 'colored-dark') {
        // Saturated dark/mid bar (e.g. #007ACC blue, #705697 purple, #700000 red, #CC6633 orange)
        // Best native UX: inherit crisp native foreground (#FFFFFF) for healthy numbers & idle speed,
        // use luminous hue-safe brand marks and unmistakable high-contrast warning/critical signals.
        return {
            mode: 'colored-dark',
            bgHex: surf.hex,
            gemini: ensureContrastHex('#E0F2FE', surf, 4.5, true),
            claude: ensureContrastHex('#FFE4D6', surf, 4.4, true),
            ok: undefined, // Inherit native statusBar.foreground (#FFFFFF) — zero green-on-blue clash!
            warn: ensureContrastHex('#FEF08A', surf, 4.3, true),
            crit: ensureContrastHex('#FFE4E6', surf, 4.5, true),
            useErrorBgOnCrit: true,
            muted: undefined, // Inherit native statusBar.foreground — zero dark-gray-on-blue illegibility!
            speedActive: ensureContrastHex('#FFFFFF', surf, 4.5, false),
            nativeFg: nativeFgHex
        };
    }

    if (surf.regime === 'light-neutral' || surf.regime === 'colored-light') {
        return {
            mode: surf.regime,
            bgHex: surf.hex,
            gemini: ensureContrastHex('#1D4ED8', surf, 4.5, true),
            claude: ensureContrastHex('#B84724', surf, 4.5, true),
            ok: ensureContrastHex('#15803D', surf, 4.5, true),
            warn: ensureContrastHex('#A16207', surf, 4.5, true),
            crit: ensureContrastHex('#DC2626', surf, 4.5, true),
            useErrorBgOnCrit: false,
            muted: ensureContrastHex('#57534E', surf, 4.5, false),
            speedActive: ensureContrastHex('#1D4ED8', surf, 4.5, true),
            nativeFg: nativeFgHex
        };
    }

    // dark-neutral (Dark Modern #181818, Tokyo Night #16161E, Monokai #414339, Monokai Dimmed #505050, HC Black #000000)
    return {
        mode: 'dark-neutral',
        bgHex: surf.hex,
        gemini: ensureContrastHex('#60A5FA', surf, 4.5, false),
        claude: ensureContrastHex('#E88B68', surf, 4.5, false),
        ok: ensureContrastHex('#4ADE80', surf, 4.5, false),
        warn: ensureContrastHex('#FBBF24', surf, 4.5, false),
        crit: ensureContrastHex('#F87171', surf, 4.5, false),
        useErrorBgOnCrit: false,
        muted: ensureContrastHex('#9CA3AF', surf, 4.3, false),
        speedActive: ensureContrastHex('#60A5FA', surf, 4.5, false),
        nativeFg: nativeFgHex
    };
}

/**
 * Builds a contrast-guaranteed palette for the Hover Tooltip popover, strictly based on the
 * editor/hover widget background (which is Light on Visual Studio Light even when the status bar is #007ACC!).
 */
function buildTooltipPaletteForBg(hoverBgHex, isLightEditor) {
    const fallbackBg = isLightEditor ? '#F3F3F3' : '#1E1E1E';
    const surf = classifySurface(hoverBgHex || fallbackBg);
    if (surf.isLight) {
        return {
            mode: 'light',
            bgHex: surf.hex,
            gemini: ensureContrastHex('#2563EB', surf, 4.5, false),
            claude: ensureContrastHex('#C25532', surf, 4.5, false),
            ok: ensureContrastHex('#15803D', surf, 4.5, false),
            warn: ensureContrastHex('#B45309', surf, 4.5, false),
            crit: ensureContrastHex('#DC2626', surf, 4.5, false),
            muted: ensureContrastHex('#59534A', surf, 4.5, false),
            track: ensureContrastHex('#9E9689', surf, 2.0, false),
            speedActive: ensureContrastHex('#2563EB', surf, 4.5, false)
        };
    }
    return {
        mode: 'dark',
        bgHex: surf.hex,
        gemini: ensureContrastHex('#60A5FA', surf, 4.5, false),
        claude: ensureContrastHex('#E07A57', surf, 4.5, false),
        ok: ensureContrastHex('#4ADE80', surf, 4.5, false),
        warn: ensureContrastHex('#FBBF24', surf, 4.5, false),
        crit: ensureContrastHex('#F87171', surf, 4.5, false),
        muted: ensureContrastHex('#9CA3AF', surf, 4.3, false),
        track: '#4B5260',
        speedActive: ensureContrastHex('#60A5FA', surf, 4.5, false)
    };
}

function getThemeKindInfo() {
    const ctk = (vscode && vscode.ColorThemeKind) || { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 };
    const kind = (vscode && vscode.window && vscode.window.activeColorTheme)
        ? vscode.window.activeColorTheme.kind
        : ctk.Dark;
    const isHCLight = kind === ctk.HighContrastLight;
    const isHCDark = kind === ctk.HighContrast;
    const isLight = kind === ctk.Light || isHCLight;
    return { kind, isLight, isHCDark, isHCLight };
}

function findActiveThemeColorsFromExtensions(themeName) {
    if (!themeName || !vscode || !vscode.extensions || !Array.isArray(vscode.extensions.all)) return {};
    const targetLower = String(themeName).trim().toLowerCase();
    for (const ext of vscode.extensions.all) {
        const themes = ext && ext.packageJSON && ext.packageJSON.contributes && ext.packageJSON.contributes.themes;
        if (!Array.isArray(themes) || !ext.extensionPath) continue;
        for (const th of themes) {
            const idStr = String(th.id || '').trim().toLowerCase();
            const rawLbl = String(th.label || '').trim().toLowerCase();
            const resolvedLbl = resolveNlsLabel(ext.extensionPath, th.label).trim().toLowerCase();
            if (targetLower === idStr || targetLower === rawLbl || targetLower === resolvedLbl) {
                if (typeof th.path === 'string') {
                    return loadThemeColorsRecursive(path.resolve(ext.extensionPath, th.path));
                }
            }
        }
    }
    return {};
}

function resolveActiveThemeContext() {
    const kindInfo = getThemeKindInfo();
    let themeName = '';
    let customColors = {};
    let hasFolder = true;
    let isDebugging = false;

    try {
        if (vscode && vscode.workspace) {
            const wb = vscode.workspace.getConfiguration('workbench');
            if (wb && typeof wb.get === 'function') {
                themeName = String(wb.get('colorTheme', '') || '');
                const cc = wb.get('colorCustomizations', {});
                if (cc && typeof cc === 'object') customColors = cc;
            }
            if (Array.isArray(vscode.workspace.workspaceFolders)) {
                hasFolder = vscode.workspace.workspaceFolders.length > 0;
            }
        }
        if (vscode && vscode.debug) {
            isDebugging = Boolean(vscode.debug.activeDebugSession);
        }
    } catch (_) {
        /* Explicit safe fallback: safe defaults when host config unavailable */
    }

    let customSig = '';
    try {
        customSig = JSON.stringify(customColors);
    } catch (_) {
        /* Explicit safe fallback */
        customSig = '';
    }
    const sig = `${kindInfo.kind}|${themeName}|${hasFolder}|${isDebugging}|${customSig}`;
    if (cachedResolution && cachedSig === sig) {
        return cachedResolution;
    }

    const baseColors = findActiveThemeColorsFromExtensions(themeName);
    const merged = Object.assign({}, baseColors);

    // Apply global workbench.colorCustomizations
    for (const [k, v] of Object.entries(customColors)) {
        if (!k.startsWith('[') && typeof v === 'string') {
            merged[k] = v;
        }
    }
    // Apply theme-scoped "[Theme Name]" overrides
    if (themeName) {
        const scopedKey = `[${themeName}]`;
        const scopedObj = customColors[scopedKey];
        if (scopedObj && typeof scopedObj === 'object') {
            for (const [k, v] of Object.entries(scopedObj)) {
                if (typeof v === 'string') merged[k] = v;
            }
        }
    }

    // Resolve authentic VS Code status bar background (including Debugging, No-Folder, and Built-in defaults)
    const isHC = kindInfo.isHCDark || kindInfo.isHCLight;
    let statusBarBg;
    let statusBarFg;
    if (isDebugging) {
        statusBarBg = merged['statusBar.debuggingBackground'] || (kindInfo.isHCLight ? '#FFFFFF' : kindInfo.isHCDark ? '#000000' : '#CC6633');
        statusBarFg = merged['statusBar.debuggingForeground'] || merged['statusBar.foreground'] || (kindInfo.isHCLight ? '#292929' : '#FFFFFF');
    } else if (!hasFolder) {
        statusBarBg = merged['statusBar.noFolderBackground'] || merged['statusBar.background'] || (kindInfo.isHCLight ? '#FFFFFF' : kindInfo.isHCDark ? '#000000' : '#68217A');
        statusBarFg = merged['statusBar.noFolderForeground'] || merged['statusBar.foreground'] || (kindInfo.isHCLight ? '#292929' : '#FFFFFF');
    } else if (merged['statusBar.background']) {
        statusBarBg = merged['statusBar.background'];
        statusBarFg = merged['statusBar.foreground'] || (classifySurface(statusBarBg).isLight ? '#292929' : '#FFFFFF');
    } else if (!themeName) {
        // Standalone test or host without colorTheme config: respect Light vs Dark kind directly
        statusBarBg = kindInfo.isLight ? '#F8F8F8' : '#181818';
        statusBarFg = kindInfo.isLight ? '#3B3B3B' : '#CCCCCC';
    } else {
        // Explicit theme selected (e.g. Visual Studio Light, Default Light+, Default Dark+) with omitted statusBar.background -> VS Code classic defaults!
        statusBarBg = isHC ? (kindInfo.isHCLight ? '#FFFFFF' : '#000000') : '#007ACC';
        statusBarFg = kindInfo.isHCLight ? '#292929' : '#FFFFFF';
    }

    const hoverBg = merged['editorHoverWidget.background']
        || merged['editorWidget.background']
        || merged['editor.background']
        || (kindInfo.isLight ? '#F3F3F3' : '#1E1E1E');

    cachedResolution = {
        themeName,
        kindInfo,
        statusBarBg,
        statusBarFg,
        hoverBg,
        statusBarPalette: buildStatusBarPaletteForBg(statusBarBg, statusBarFg),
        tooltipPalette: buildTooltipPaletteForBg(hoverBg, kindInfo.isLight)
    };
    cachedSig = sig;
    return cachedResolution;
}

module.exports = {
    stripJsonc,
    parseJsoncFile,
    loadThemeColorsRecursive,
    parseHexColor,
    relativeLuminance,
    contrastRatio,
    classifySurface,
    ensureContrastHex,
    buildStatusBarPaletteForBg,
    buildTooltipPaletteForBg,
    resolveActiveThemeContext,
    invalidateThemeCache
};
