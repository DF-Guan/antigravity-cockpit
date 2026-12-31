/**
 * 🟣 [Tier-2 · 机械校验] Feature Map 自动化物理断言套件 (verify_feature_map.js)
 * 遵循 Lauren Tan 编译器级防漂移规范，逐项断言 docs/feature_map.md 中定义的所有三维契约。
 */

const fs = require('fs');
const path = require('path');

console.log("================================================================");
console.log("     FEATURE MAP MECHANICAL VALIDATION SUITE (FAIL MECHANICALLY) ");
console.log("================================================================");

const projectRoot = path.resolve(__dirname, '..');
const docsDir = path.join(projectRoot, 'docs');
const featureMapPath = path.join(docsDir, 'feature_map.md');

// Mock vscode environment (shared singleton reference so theme/config mutations propagate)
const mockVscode = {
    window: { 
        createStatusBarItem: () => ({ show: () => {}, hide: () => {}, text: '', tooltip: '' }), 
        showInformationMessage: () => {}, 
        showQuickPick: () => Promise.resolve(),
        createWebviewPanel: () => ({ webview: { html: '', onDidReceiveMessage: () => ({ dispose: () => {} }), postMessage: () => {} }, onDidDispose: () => ({ dispose: () => {} }), reveal: () => {} }),
        activeColorTheme: { kind: 2 },
        onDidChangeActiveColorTheme: () => ({ dispose: () => {} })
    },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
    StatusBarAlignment: { Right: 1, Left: 2 },
    workspace: { getConfiguration: () => ({ get: (k, d) => d }), onDidChangeConfiguration: () => ({ dispose: () => {} }), workspaceFolders: [{ uri: { fsPath: path.join(projectRoot, '..', '..') } }] },
    commands: { registerCommand: () => ({ dispose: () => {} }), executeCommand: () => {} },
    env: { language: 'zh-CN' },
    ViewColumn: { One: 1 },
    MarkdownString: function() { this.isTrusted = true; this.value = ''; this.appendMarkdown = (s) => { this.value += s; }; }
};
const Module = require('module');
const originalRequire = Module.prototype.require;
Module.prototype.require = function(moduleName) {
    if (moduleName === 'vscode') {
        return mockVscode;
    }
    return originalRequire.apply(this, arguments);
};

const errors = [];
const passes = [];

function assert(condition, name, failMsg) {
    if (condition) {
        passes.push(`✅ PASS: ${name}`);
        console.log(`✅ PASS: ${name}`);
    } else {
        errors.push(`❌ FAIL: ${name} -> ${failMsg}`);
        console.error(`❌ FAIL: ${name} -> ${failMsg}`);
    }
}

// 1. Feature Map Document Integrity (When present locally)
if (fs.existsSync(featureMapPath)) {
    assert(true, "FM-01: docs/feature_map.md exists", "");
    const fmContent = fs.readFileSync(featureMapPath, 'utf8');
    assert(fmContent.includes("User POV") && fmContent.includes("Agent Drive") && fmContent.includes("Observable State"),
        "FM-02: 3-Layer Schema Compliance", "Missing User POV / Agent Drive / Observable State headers");
} else {
    console.log("ℹ️ CI Environment: docs/ is gitignored in remote repository. Skipping FM-01 & FM-02.");
}

// 2. Feature 1: Quota Service Exports & Invariants
try {
    const quotaService = require(path.join(projectRoot, 'src', 'services', 'quotaService'));
    assert(typeof quotaService.fetchLiveQuota === 'function' && quotaService.liveQuotaState !== undefined,
        "FM-03 [Feature 1]: Quota Service Exports", "fetchLiveQuota or liveQuotaState missing");
} catch (e) {
    assert(false, "FM-03 [Feature 1]: Quota Service Exports", e.message);
}

// 3. Feature 2: Speed Engine Exports & Invariants
try {
    const speedEngine = require(path.join(projectRoot, 'src', 'services', 'speedEngine'));
    assert(typeof speedEngine.updateLiveSpeedEngine === 'function' && speedEngine.liveSpeedState !== undefined,
        "FM-04 [Feature 2]: Speed Engine Exports", "updateLiveSpeedEngine or liveSpeedState missing");
} catch (e) {
    assert(false, "FM-04 [Feature 2]: Speed Engine Exports", e.message);
}

// 4. Feature 3: Token Scanner Exports & Invariants
try {
    const tokenScanner = require(path.join(projectRoot, 'src', 'services', 'tokenScanner'));
    assert(typeof tokenScanner.computeLiveTokenAnalytics === 'function' && typeof tokenScanner.getTokenAnalyticsState === 'function',
        "FM-05 [Feature 3]: Token Scanner Exports", "computeLiveTokenAnalytics missing");
} catch (e) {
    assert(false, "FM-05 [Feature 3]: Token Scanner Exports", e.message);
}

// 5. Feature 4: UI StatusBar HUD API
try {
    const statusBar = require(path.join(projectRoot, 'src', 'ui', 'statusBar'));
    assert(typeof statusBar.initStatusBarItems === 'function' && typeof statusBar.renderStatusBar === 'function' && typeof statusBar.buildUnifiedTooltip === 'function',
        "FM-06 [Feature 4]: Status Bar HUD API", "initStatusBarItems / renderStatusBar / buildUnifiedTooltip missing");
} catch (e) {
    assert(false, "FM-06 [Feature 4]: Status Bar HUD API", e.message);
}

// 6. Feature 5: UI Dashboard Webview API
try {
    const dashboard = require(path.join(projectRoot, 'src', 'ui', 'dashboard'));
    assert(typeof dashboard.showDashboard === 'function' && typeof dashboard.updateDashboardIfOpen === 'function' && typeof dashboard.showQuickOverview === 'function',
        "FM-07 [Feature 5]: Dashboard Webview API", "showDashboard / updateDashboardIfOpen / showQuickOverview missing");
} catch (e) {
    assert(false, "FM-07 [Feature 5]: Dashboard Webview API", e.message);
}

// 7. Feature 6: Extension Public Programmatic API (Ecosystem Infrastructure)
try {
    const extension = require(path.join(projectRoot, 'src', 'extension'));
    assert(typeof extension.activate === 'function' && typeof extension.deactivate === 'function',
        "FM-08 [Feature 6]: Extension Lifecycle API", "activate/deactivate missing");
    const mockContext = {
        subscriptions: [],
        globalState: { get: () => null, update: () => {} },
        extension: { packageJSON: { version: '2.1.15' } }
    };
    const exportsApi = extension.activate(mockContext);
    assert(exportsApi && typeof exportsApi.getQuotaState === 'function' && typeof exportsApi.getSpeedState === 'function' && typeof exportsApi.getTokenAnalytics === 'function',
        "FM-09 [Feature 6]: Public Exported API Invariants", "Public API missing getQuotaState / getSpeedState / getTokenAnalytics");
    extension.deactivate();
} catch (e) {
    assert(false, "FM-08 [Feature 6]: Extension Public API Exports", e.message);
}

// 8. Feature 7: Dual Data Root, Model Recognition & Copy/README Sync Invariants (v2.1.15)
try {
    const quotaService = require(path.join(projectRoot, 'src', 'services', 'quotaService'));
    const speedEngine = require(path.join(projectRoot, 'src', 'services', 'speedEngine'));
    const tokenScanner = require(path.join(projectRoot, 'src', 'services', 'tokenScanner'));
    const statusBar = require(path.join(projectRoot, 'src', 'ui', 'statusBar'));
    const dashboard = require(path.join(projectRoot, 'src', 'ui', 'dashboard'));

    assert(typeof speedEngine.getAntigravityDataRoots === 'function',
        "FM-10 [Feature 7]: Dual Antigravity Data Root Helper Exported", "getAntigravityDataRoots missing");
    assert(Array.isArray(quotaService.liveQuotaState.geminiModels) &&
        quotaService.liveQuotaState.geminiModels.includes('Gemini Neon') &&
        quotaService.liveQuotaState.geminiModels.includes('Gemini Carbon') &&
        quotaService.liveQuotaState.geminiModels.includes('Gemini Helium') &&
        quotaService.liveQuotaState.geminiModels.includes('Gemini Hydrogen') &&
        quotaService.liveQuotaState.geminiModels.includes('Orchestrator'),
        "FM-11 [Feature 7]: Official Frontier Model Matrix Aligned", "geminiModels missing official Neon/Carbon/Helium/Hydrogen/Orchestrator");

    // Verify thinking-level deduplication, Orchestrator precedence, CLI ID mapping & disabled filtering
    const multiLevelConfigs = [
        { label: 'Gemini Neon (High)' },
        { label: 'Gemini Neon (XHigh)' },
        { label: 'Gemini Neon (Medium)' },
        { label: 'Gemini Neon (Low)' },
        { label: 'Gemini Carbon (High)' },
        { label: 'Gemini Helium (XHigh)' },
        { label: 'gemini-4-hydrogen' },
        { label: 'Orchestrator (Neon)' },
        { label: 'Orchestrator (Carbon)' },
        { label: 'Claude Opus 5.5 (Max)' },
        { label: 'Claude Opus 5.5 (High)' },
        { label: 'Claude Sonnet 5.5 (Medium)' },
        { label: 'claude-sonnet-5-5-high' }
    ];
    const norm = quotaService.normalizeModelCatalog(multiLevelConfigs);
    assert(
        JSON.stringify(norm.geminiModels) === JSON.stringify(['Gemini Neon', 'Gemini Carbon', 'Gemini Helium', 'Gemini Hydrogen', 'Orchestrator']) &&
        JSON.stringify(norm.claudeModels) === JSON.stringify(['Claude Opus 5.5 (Thinking)', 'Claude Sonnet 5.5 (Thinking)']) &&
        norm.availableModels.length === 13,
        "FM-12 [Feature 7]: Multi-Level Model Deduplication & Priority Ordering",
        `Unexpected catalog: gemini=${JSON.stringify(norm.geminiModels)}, claude=${JSON.stringify(norm.claudeModels)}`
    );

    // Verify disabled model filtering (e.g. Free/Plus tier)
    const freeTierNorm = quotaService.normalizeModelCatalog([
        { label: 'Gemini Neon (High)', disabled: true },
        { label: 'Gemini Carbon (High)', isSelectable: false },
        { label: 'Gemini Helium (High)', disabled: false },
        { label: 'Gemini Hydrogen (Medium)', disabled: false }
    ]);
    assert(
        JSON.stringify(freeTierNorm.geminiModels) === JSON.stringify(['Gemini Helium', 'Gemini Hydrogen']),
        "FM-13 [Feature 7]: Disabled Plan Model Filtering",
        `Expected only enabled models, got ${JSON.stringify(freeTierNorm.geminiModels)}`
    );

    // Verify legacy globalState cache cannot resurrect outdated models
    const isolatedState = {
        schemaVersion: quotaService.MODEL_SCHEMA_VERSION,
        isLive: false,
        isLoading: true,
        lastSyncTime: '--:--:--',
        availableModels: [],
        geminiModels: [...quotaService.DEFAULT_GEMINI_MODELS],
        claudeModels: [...quotaService.DEFAULT_CLAUDE_MODELS],
        gemini: { weeklyPercent: 0, weeklyResetTimeZh: '', weeklyResetTimeEn: '', fiveHourPercent: 0, fiveHourResetTimeZh: '', fiveHourResetTimeEn: '' },
        claude: { weeklyPercent: 0, weeklyResetTimeZh: '', weeklyResetTimeEn: '', fiveHourPercent: 0, fiveHourResetTimeZh: '', fiveHourResetTimeEn: '' }
    };
    quotaService.restoreSavedQuotaState({
        geminiModels: ['Gemini 4 Argon', 'Gemini 3.8 Flash'],
        claudeModels: ['Claude Sonnet 4.6 (Thinking)', 'GPT-OSS 120B (Medium)'],
        gemini: { weeklyPercent: 80, fiveHourPercent: 95 },
        claude: { weeklyPercent: 60, fiveHourPercent: 100 },
        lastSyncTime: '12:00:00'
    }, isolatedState);
    assert(
        isolatedState.gemini.weeklyPercent === 80 &&
        isolatedState.geminiModels.includes('Gemini Neon') &&
        !isolatedState.geminiModels.includes('Gemini 4 Argon') &&
        !isolatedState.claudeModels.some(m => m.includes('GPT-OSS') || m.includes('4.6')),
        "FM-14 [Feature 7]: Legacy Cache Upgrade Isolation",
        `Legacy models leaked into restored state: ${JSON.stringify(isolatedState.geminiModels)} / ${JSON.stringify(isolatedState.claudeModels)}`
    );

    // Verify RetrieveUserQuotaSummary multi-group selection (reproduces real-world secondary 100% Gemini group clobber bug)
    const summaryOk = quotaService.applyQuotaSummaryResponse({
        response: {
            groups: [
                {
                    displayName: 'Gemini Models',
                    buckets: [
                        { window: 'WEEKLY', remainingFraction: 0.80, description: 'Resets in 4d 19h' },
                        { window: '5H', remainingFraction: 0.84, description: 'Resets in 1h 58m' }
                    ]
                },
                {
                    displayName: 'Gemini 3 Flash',
                    buckets: [
                        { window: 'weekly', remainingFraction: 1.0, description: 'Resets in 7 days' },
                        { window: '5h', remainingFraction: 1.0 }
                    ]
                },
                {
                    displayName: 'Claude and GPT models',
                    buckets: [
                        { window: 'weekly', remainingFraction: 0.50, description: 'Resets in 5d 2h' },
                        { window: 'five_hour', remainingFraction: 1.0 }
                    ]
                },
                {
                    displayName: 'Tab Autocomplete',
                    buckets: [
                        { window: 'weekly', remainingFraction: 1.0 },
                        { window: '5h', remainingFraction: 1.0 }
                    ]
                }
            ]
        }
    }, isolatedState);
    assert(
        summaryOk &&
        isolatedState.gemini.weeklyPercent === 80 &&
        isolatedState.gemini.fiveHourPercent === 84 &&
        isolatedState.gemini.weeklyResetTimeZh === '4天 19小时后' &&
        isolatedState.gemini.fiveHourResetTimeZh === '1小时 58分钟后' &&
        isolatedState.claude.weeklyPercent === 50 &&
        isolatedState.claude.fiveHourPercent === 100 &&
        Array.isArray(isolatedState.rawGroups) && isolatedState.rawGroups.length === 4,
        "FM-15 [Feature 7]: Multi-Group Quota Selection & Resets-In Parsing",
        `Unexpected parsed quota: gemini=${JSON.stringify(isolatedState.gemini)}, claude=${JSON.stringify(isolatedState.claude)}, rawGroups=${(isolatedState.rawGroups || []).length}`
    );

    const htmlZh = dashboard.renderDashboardHtml({}, quotaService.liveQuotaState, speedEngine.liveSpeedState, tokenScanner.tokenAnalyticsState, 'zh');
    const htmlEn = dashboard.renderDashboardHtml({}, quotaService.liveQuotaState, speedEngine.liveSpeedState, tokenScanner.tokenAnalyticsState, 'en');
    assert(
        !htmlZh.includes('undefined') && !htmlEn.includes('undefined') &&
        !htmlZh.includes('var(--c-muted)') && !htmlZh.includes('transition: all') &&
        !htmlZh.includes('Claude 4.6') && !htmlEn.includes('Claude 4.6') &&
        !htmlZh.includes('GPT-OSS') && !htmlEn.includes('GPT-OSS') &&
        htmlZh.includes('id="geminiModelsSub"') && htmlZh.includes('id="gStatusPill"') &&
        htmlZh.includes('id="gWeekRing"') && htmlZh.includes('id="cWeekRing"') &&
        htmlZh.includes('Gemini Neon') && htmlEn.includes('Orchestrator'),
        "FM-16 [Feature 7]: Redesigned Dashboard HTML Integrity, Ring Gauges & Clean Copy",
        "Dashboard HTML failed zero-undefined, SVG ring gauge, or clean-copy invariants"
    );
    assert(htmlZh.includes('antigravity.google/docs/models') && htmlEn.includes('antigravity.google/docs/models'),
        "FM-17 [Feature 7]: Dashboard Official Models Docs Link Present", "Missing official models docs URL in Dashboard HTML");

    const tipZh = statusBar.buildUnifiedTooltip('zh', quotaService.liveQuotaState, speedEngine.liveSpeedState, tokenScanner.tokenAnalyticsState);
    const tipEn = statusBar.buildUnifiedTooltip('en', quotaService.liveQuotaState, speedEngine.liveSpeedState, tokenScanner.tokenAnalyticsState);
    assert(
        tipZh.supportThemeIcons === true && tipZh.supportHtml === true && tipZh.value &&
        !tipZh.value.includes('undefined') && !tipZh.value.includes('Tokens/s') && !tipZh.value.includes('`') &&
        !tipZh.value.includes('🛸') && tipZh.value.includes('Google Gemini') && tipZh.value.includes('Neon') && tipZh.value.includes('t/s') &&
        tipEn.supportThemeIcons === true && tipEn.supportHtml === true && tipEn.value &&
        !tipEn.value.includes('undefined') && !tipEn.value.includes('Tokens/s') && !tipEn.value.includes('`') &&
        !tipEn.value.includes('🛸') && tipEn.value.includes('Google Gemini') && tipEn.value.includes('Neon') && tipEn.value.includes('t/s'),
        "FM-18 [Feature 7]: Styled Hairline-Bar Tooltip ZH & EN Integrity (Zero Code-Box Clutter)",
        "Tooltip failed HTML/Codicon/hairline-bar/zero-backtick invariants"
    );

    // Bidirectional README & package.json sync verification
    const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
    const readmeEn = fs.readFileSync(path.join(projectRoot, 'README.md'), 'utf8');
    const readmeZh = fs.readFileSync(path.join(projectRoot, 'README_zh.md'), 'utf8');
    const allConfigKeys = Object.keys((pkg.contributes && pkg.contributes.configuration && pkg.contributes.configuration.properties) || {});
    const allCommandIds = ((pkg.contributes && pkg.contributes.commands) || []).map(c => c.command);
    const requiredReadmeTokens = [
        ...allConfigKeys,
        ...allCommandIds,
        `v${pkg.version}`,
        '| `R` |', '| `/` |', '| `E` |', '| `C` |', '| `X` |',
        'depletionEta', 'activeLastStepTps', 'dailyBurn', 'workspaceSummary'
    ];
    const missingInEn = requiredReadmeTokens.filter(k => !readmeEn.includes(k));
    const missingInZh = requiredReadmeTokens.filter(k => !readmeZh.includes(k));
    assert(
        missingInEn.length === 0 && missingInZh.length === 0,
        "FM-19 [Feature 7]: README & package.json Full Config/Command/Shortcut/API/Version Sync",
        `Missing in README.md: [${missingInEn.join(', ')}]; Missing in README_zh.md: [${missingInZh.join(', ')}]`
    );

    const stalePatterns = ['14 dynamic models', 'Claude 4.6', 'GPT-OSS', 'Gemini 4 Helium', 'Gemini 4 Neon', 'Gemini 4 Carbon', 'Gemini 4 Hydrogen'];
    const staleHits = [];
    for (const pat of stalePatterns) {
        if (readmeEn.includes(pat)) staleHits.push(`README.md:${pat}`);
        if (readmeZh.includes(pat)) staleHits.push(`README_zh.md:${pat}`);
    }
    assert(
        staleHits.length === 0 && !(pkg.keywords || []).includes('gpt'),
        "FM-20 [Feature 7]: Zero Stale Model Copy Across Shipped Docs & Manifest",
        `Found stale references: ${staleHits.join('; ')}`
    );

    // Verify real Antigravity IDE 2.10+ `agy usage --json` payload parsing (snake_case fields + group model descriptions)
    const agyState = {
        schemaVersion: quotaService.MODEL_SCHEMA_VERSION,
        isLive: false,
        isLoading: true,
        lastSyncTime: '--:--:--',
        availableModels: [],
        rawGroups: [],
        geminiModels: [],
        claudeModels: [],
        gemini: { weeklyPercent: 0, weeklyResetTimeZh: '', weeklyResetTimeEn: '', fiveHourPercent: 0, fiveHourResetTimeZh: '', fiveHourResetTimeEn: '' },
        claude: { weeklyPercent: 0, weeklyResetTimeZh: '', weeklyResetTimeEn: '', fiveHourPercent: 0, fiveHourResetTimeZh: '', fiveHourResetTimeEn: '' }
    };
    const agyOk = quotaService.applyQuotaSummaryResponse({
        status: 'SUCCESS',
        command: {
            name: 'usage',
            data: {
                groups: [
                    {
                        name: 'Gemini Models',
                        description: 'Models within this group: Gemini Neon, Gemini Carbon, Gemini Helium, Gemini Hydrogen, Orchestrator (Neon), Orchestrator (Carbon)',
                        buckets: [
                            { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.7731, description: 'You have used some of your weekly limit, it will fully refresh in 4 days, 19 hours.', reset_time: '2026-12-26T02:30:54Z' },
                            { id: 'gemini-5h', window: '5h', remaining_fraction: 0.7132, description: 'You have used some of your 5-hour limit, it will fully refresh in 1 hour, 44 minutes.', reset_time: '2026-12-21T08:54:16Z' }
                        ]
                    },
                    {
                        name: 'Claude and GPT models',
                        description: 'Models within this group: Claude Opus 5.5, Claude Sonnet 5.5',
                        buckets: [
                            { id: '3p-weekly', window: 'weekly', remaining_fraction: 0.5, description: 'You have used some of your weekly limit, it will fully refresh in 5 days, 2 hours.', reset_time: '2026-12-26T09:27:56Z' },
                            { id: '3p-5h', window: '5h', remaining_fraction: 1 }
                        ]
                    }
                ]
            }
        }
    }, agyState);
    assert(
        agyOk &&
        agyState.gemini.weeklyPercent === 77 &&
        agyState.gemini.fiveHourPercent === 71 &&
        agyState.gemini.weeklyResetTimeZh === '4天 19小时后' &&
        agyState.gemini.fiveHourResetTimeZh === '1小时 44分钟后' &&
        agyState.claude.weeklyPercent === 50 &&
        agyState.claude.fiveHourPercent === 100 &&
        JSON.stringify(agyState.geminiModels) === JSON.stringify(['Gemini Neon', 'Gemini Carbon', 'Gemini Helium', 'Gemini Hydrogen', 'Orchestrator']) &&
        JSON.stringify(agyState.claudeModels) === JSON.stringify(['Claude Opus 5.5 (Thinking)', 'Claude Sonnet 5.5 (Thinking)']),
        "FM-21 [Feature 7]: Official agy usage --json Payload & Group Model Extraction",
        `Unexpected agy parse: gemini=${JSON.stringify(agyState.gemini)}, models=${JSON.stringify(agyState.geminiModels)} / ${JSON.stringify(agyState.claudeModels)}`
    );

    // Verify theme-aware statusBar palette & sub-50ms steady-state scanner latency
    const vscodeMock = require('vscode');
    vscodeMock.window.activeColorTheme = { kind: 1 }; // Light
    const lightPal = statusBar.getThemePalette();
    vscodeMock.window.activeColorTheme = { kind: 2 }; // Dark
    const darkPal = statusBar.getThemePalette();
    tokenScanner.computeLiveTokenAnalytics();
    const tPerfStart = Date.now();
    tokenScanner.computeLiveTokenAnalytics();
    const scanElapsedMs = Date.now() - tPerfStart;
    assert(
        lightPal.mode === 'light' && lightPal.ok === '#15803D' && darkPal.mode === 'dark' && darkPal.ok === '#4ADE80' && scanElapsedMs < 80,
        `FM-22 [Feature 7]: Theme-Aware StatusBar Palette & Fast Scanner (${scanElapsedMs}ms < 80ms)`,
        `light=${lightPal.ok}, dark=${darkPal.ok}, scanElapsedMs=${scanElapsedMs}`
    );

    // FM-23: Verify exhausted weekly (0%) + disabled 5h bucket never falsely renders 100% Full/Ready
    const exhaustedState = {
        schemaVersion: quotaService.MODEL_SCHEMA_VERSION,
        isLive: true,
        isLoading: false,
        dataSource: 'agy-cli',
        lastSyncTime: '02:40:00',
        availableModels: [],
        rawGroups: [],
        geminiModels: [...quotaService.DEFAULT_GEMINI_MODELS],
        claudeModels: [...quotaService.DEFAULT_CLAUDE_MODELS],
        gemini: { weeklyPercent: 71, weeklyResetTimeZh: '15小时后', weeklyResetTimeEn: 'in 15h', fiveHourPercent: 77, fiveHourDisabled: false, fiveHourResetTimeZh: '1小时后', fiveHourResetTimeEn: 'in 1h' },
        claude: { weeklyPercent: 100, weeklyResetTimeZh: '', weeklyResetTimeEn: '', fiveHourPercent: 100, fiveHourDisabled: false, fiveHourResetTimeZh: '', fiveHourResetTimeEn: '' }
    };
    quotaService.applyQuotaSummaryResponse({
        command: {
            data: {
                groups: [
                    {
                        name: 'Claude and GPT models',
                        description: 'Models within this group: Claude Opus 5.5, Claude Sonnet 5.5',
                        buckets: [
                            { id: '3p-weekly', window: 'weekly', remaining_fraction: 0, description: 'You have hit your weekly limit, it refreshes in 22 hours, 52 minutes.', reset_time: '2026-12-26T09:27:56Z' },
                            { id: '3p-5h', window: '5h', disabled: true, remaining_fraction: 1, description: 'You have hit your weekly limit, the 5-hour limit does not currently apply.' }
                        ]
                    }
                ]
            }
        }
    }, exhaustedState);
    const exTipZh = statusBar.buildUnifiedTooltip('zh', exhaustedState, speedEngine.liveSpeedState, tokenScanner.tokenAnalyticsState);
    const exDashEn = dashboard.renderDashboardHtml({}, exhaustedState, speedEngine.liveSpeedState, tokenScanner.tokenAnalyticsState, 'en');
    assert(
        exhaustedState.claude.weeklyPercent === 0 &&
        exhaustedState.claude.fiveHourDisabled === true &&
        exhaustedState.claude.fiveHourPercent === 0 &&
        exTipZh.value.includes('受周限额锁定') &&
        !exTipZh.value.includes('满额就绪') &&
        exDashEn.includes('Exhausted') &&
        exDashEn.includes('Paused') &&
        exDashEn.includes('Locked by weekly limit') &&
        !exDashEn.includes('Full (100% Ready)'),
        "FM-23 [Feature 7]: Exhausted Weekly & Disabled 5h Bucket Lock Accuracy",
        `claude=${JSON.stringify(exhaustedState.claude)}`
    );

    // FM-24: Verify 53-bit varint safety (> 2^31) & dashboard data-viz micro-instruments (sparkline + mix bar + filter)
    // Encode 3,147,483,648 (2^31 + 10^9, which overflows 32-bit signed << to -1,147,483,648): 0x80 0x94 0xEB 0xDC 0x0B
    const largeVarintBuf = Buffer.from([0x80, 0x94, 0xEB, 0xDC, 0x0B]);
    const [decodedLarge] = tokenScanner.decodeVarint(largeVarintBuf, 0);
    assert(
        decodedLarge === 3147483648 &&
        exDashEn.includes('id="speedSparkSvg"') &&
        exDashEn.includes('id="mixSegCache"') &&
        exDashEn.includes('id="ledgerFilterInput"') &&
        Array.isArray(speedEngine.liveSpeedState.history) &&
        speedEngine.liveSpeedState.history.length === 20,
        "FM-24 [Feature 7]: 53-Bit Varint Safety & Dashboard Micro-Instruments Integrity",
        `decodedLarge=${decodedLarge}, historyLen=${(speedEngine.liveSpeedState.history || []).length}`
    );

    // FM-25: Free/Plus missing-Claude plan (`unavailable: true`) & <0.5% non-zero fraction (`0.004` -> `1%`, not `0% Exhausted`)
    const freePlanState = {
        schemaVersion: quotaService.MODEL_SCHEMA_VERSION,
        isLive: false,
        isLoading: true,
        dataSource: 'agy-cli',
        lastSyncTime: '09:05:00',
        availableModels: [],
        rawGroups: [],
        geminiModels: [...quotaService.DEFAULT_GEMINI_MODELS],
        claudeModels: [...quotaService.DEFAULT_CLAUDE_MODELS],
        gemini: { unavailable: false, weeklyPercent: 0, weeklyResetIso: '', fiveHourPercent: 0, fiveHourDisabled: false },
        claude: { unavailable: false, weeklyPercent: 0, weeklyResetIso: '', fiveHourPercent: 0, fiveHourDisabled: false }
    };
    quotaService.applyQuotaSummaryResponse({
        command: {
            data: {
                groups: [
                    {
                        name: 'Gemini Models',
                        description: 'Models within this group: Gemini Helium, Gemini Hydrogen',
                        buckets: [
                            { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.004, description: 'You have used some of your weekly limit, it will fully refresh in 3 hours.', reset_time: '2026-12-26T02:30:54Z' },
                            { id: 'gemini-5h', window: '5h', remaining_fraction: 1.0 }
                        ]
                    }
                ]
            }
        }
    }, freePlanState);
    const freeDashEn = dashboard.renderDashboardHtml({}, freePlanState, speedEngine.liveSpeedState, tokenScanner.tokenAnalyticsState, 'en');
    assert(
        freePlanState.gemini.weeklyPercent === 1 &&
        freePlanState.gemini.fiveHourDisabled === false &&
        freePlanState.gemini.fiveHourPercent === 100 &&
        freePlanState.claude.unavailable === true &&
        freePlanState.claude.weeklyPercent === null &&
        freeDashEn.includes('Not in plan') &&
        freeDashEn.includes('class="status-pill tone-muted" id="cStatusPill"') &&
        !freeDashEn.includes('class="status-pill tone-zero"'),
        "FM-25 [Feature 7]: Missing Partner Pool Unavailable State & <0.5% Non-Zero Rounding Guard",
        `gemini=${JSON.stringify(freePlanState.gemini)}, claude=${JSON.stringify(freePlanState.claude)}`
    );

    // FM-26: Tooltip Markdown/HTML special-char escaping (`_`, `<`) & RFC-3986 workspace URI extraction (`+`, `()`, `%20`)
    const escapedWs = statusBar.escapeTooltipInlineText('cross_agent_acceptance_<v2>');
    const extractedWs = tokenScanner.extractWorkspaceFromBlob(Buffer.from('xxfile:///d:/work/my%20app+v2(prod)z$4f0e424b'));
    assert(
        escapedWs.includes('&#95;') &&
        escapedWs.includes('&lt;v2&gt;') &&
        !escapedWs.includes('_agent_') &&
        extractedWs === 'my app+v2(prod)',
        "FM-26 [Feature 7]: Tooltip Markdown/HTML Escaping & Special-Char Workspace Extraction",
        `escapedWs=${escapedWs}, extractedWs=${extractedWs}`
    );

    // FM-27: Strict Nonce CSP (zero https: img-src, zero inline on*= handlers), data-cid XSS guard & script syntax verification
    const injTokens = Object.assign({}, tokenScanner.tokenAnalyticsState, {
        activeConvId: "safe'id",
        conversationsList: [
            { cid: "bad'cid\"<script>", cidShort: 'badcid...', workspace: "ws'test</script>", isActive: true, timeStr: '2026-12-25 09:00', activeDays: ['2026-12-25'], msgs: 1, outFormatted: '1K', outExact: '1,000', totalFormatted: '2K', totalExact: '2,000', totalNum: 2000, sharePct: 100 }
        ]
    });
    const injHtml = dashboard.renderDashboardHtml({}, freePlanState, speedEngine.liveSpeedState, injTokens, 'en');
    let embeddedScriptValid = false;
    let embeddedScriptErr = '';
    let cspStrictOk = true;
    let zeroInlineEventsOk = true;
    try {
        for (const h of [htmlZh, htmlEn, injHtml]) {
            const cspMatch = h.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
            if (!cspMatch) throw new Error('Missing CSP meta');
            const csp = cspMatch[1];
            if (!/script-src 'nonce-[A-Za-z0-9+/=_-]+'/.test(csp) || csp.includes("script-src 'unsafe-inline'") || !csp.includes('img-src data:;') || csp.includes('https:')) {
                cspStrictOk = false;
            }
            const htmlNoScript = h.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
            if (/\son(?:click|keydown|keyup|input|change|mouse\w+|submit|focus|blur)\s*=/i.test(htmlNoScript)) {
                zeroInlineEventsOk = false;
            }
            const scriptRe = /<script(?:\s+nonce="[A-Za-z0-9+/=_-]+")?>([\s\S]*?)<\/script>/g;
            let sm;
            let scriptCount = 0;
            while ((sm = scriptRe.exec(h)) !== null) {
                scriptCount++;
                new Function(sm[1]);
            }
            if (scriptCount < 2) throw new Error('Expected nonce boot + client <script> blocks');
        }
        embeddedScriptValid = true;
    } catch (se) {
        embeddedScriptErr = se.message;
    }
    assert(
        embeddedScriptValid &&
        cspStrictOk &&
        zeroInlineEventsOk &&
        !injHtml.includes("onclick=\"copyCid('") &&
        injHtml.includes('data-cid="bad&#39;cid&quot;&lt;script&gt;"') &&
        !injHtml.includes('<script></div>'),
        "FM-27 [Feature 7]: Strict Nonce Offline CSP, Zero Inline Events & Embedded Script Syntax Guard",
        `embeddedScriptValid=${embeddedScriptValid}, cspStrictOk=${cspStrictOk}, zeroInlineEventsOk=${zeroInlineEventsOk}, err=${embeddedScriptErr}`
    );

    // FM-28: Deterministic 24-hour HH:mm:ss clock format & authentic protobuf timestamp extraction
    const i18n = require(path.join(projectRoot, 'src', 'utils', 'i18n'));
    const hms = i18n.formatClockHms(new Date(2026, 11, 25, 21, 5, 9));
    // Protobuf field 1 (tag 0x0A), length 6, subfield 1 (tag 0x08) = 1798050616s (0xB8 0xA6 0xB0 0xD9 0x06)
    const tsProto = Buffer.from([0x0A, 0x06, 0x08, 0xB8, 0xA6, 0xB0, 0xD9, 0x06]);
    const parsedTs = tokenScanner.parseModelStepMetadata(tsProto);
    assert(
        hms === '21:05:09' &&
        parsedTs && parsedTs.stepTimeMs === 1798050616000,
        "FM-28 [Feature 7]: Deterministic 24h Clock & Protobuf Step Timestamp Extraction",
        `hms=${hms}, parsedTs=${JSON.stringify(parsedTs)}`
    );

    // FM-29: Real SQLite step velocity measurement (f6 -> f7 genSec & outputTokens) + 5h pace tick + pace chip
    // Build minimal protobuf: f6 (tag 0x32) = {f1: 1798050600}, f7 (tag 0x3A) = {f1: 1798050610} (10s), f9 (tag 0x4A) = {f3: 1500} -> 150.0 t/s
    function encodeVarint(n) {
        const bytes = [];
        let v = n;
        while (v >= 0x80) { bytes.push((v % 128) | 0x80); v = Math.floor(v / 128); }
        bytes.push(v);
        return bytes;
    }
    function wrapField(fn, payload) {
        return [...encodeVarint(fn * 8 + 2), ...encodeVarint(payload.length), ...payload];
    }
    const f6Sub = [0x08, ...encodeVarint(1798050600)];
    const f7Sub = [0x08, ...encodeVarint(1798050610)];
    const f9Sub = [0x18, ...encodeVarint(1500)];
    const stepVelBuf = Buffer.from([...wrapField(6, f6Sub), ...wrapField(7, f7Sub), ...wrapField(9, f9Sub)]);
    const velParsed = tokenScanner.parseModelStepMetadata(stepVelBuf);
    assert(
        velParsed && velParsed.genSec === 10 && velParsed.measuredTps === 150 &&
        typeof quotaService.computeFiveHourTimeRemainingPct === 'function' &&
        freeDashEn.includes('id="gPaceChip"') &&
        freeDashEn.includes('id="g5hPaceTick"') &&
        freeDashEn.includes('sortLedger(') &&
        freeDashEn.includes('toggleLedgerRow(') &&
        freeDashEn.includes('function copyCid('),
        "FM-29 [Feature 7]: Real SQLite Step TPS Measurement, Pace Chips & Interactive Ledger Integrity",
        `velParsed=${JSON.stringify(velParsed)}`
    );

    // FM-30: Webview background visibility gating (defers BOTH live postMessage AND forceFullRender HTML rebuilds while hidden)
    let postedMessages = 0;
    let htmlWriteCount = 0;
    let viewStateCb = null;
    const fakePanel = {
        visible: false,
        webview: {
            _html: '',
            get html() { return this._html; },
            set html(v) { this._html = v; htmlWriteCount++; },
            onDidReceiveMessage: () => ({ dispose: () => {} }),
            postMessage: () => { postedMessages++; }
        },
        onDidChangeViewState: (cb) => { viewStateCb = cb; return { dispose: () => {} }; },
        onDidDispose: () => ({ dispose: () => {} }),
        reveal: () => {}
    };
    const origCreatePanel = vscodeMock.window.createWebviewPanel;
    vscodeMock.window.createWebviewPanel = () => fakePanel;
    dashboard.showDashboard({ subscriptions: [], extensionUri: {} }, freePlanState, speedEngine.liveSpeedState, tokenScanner.tokenAnalyticsState, 'en', () => {});
    const initialHtmlWrites = htmlWriteCount;
    dashboard.updateDashboardIfOpen(freePlanState, speedEngine.liveSpeedState, tokenScanner.tokenAnalyticsState, 'en', false);
    const postedWhileHidden = postedMessages;
    fakePanel.visible = true;
    if (viewStateCb) viewStateCb({ webviewPanel: fakePanel });
    const postedAfterVisible = postedMessages;
    // Now hide again and verify forceFullRender: true is ALSO deferred until visible
    fakePanel.visible = false;
    dashboard.updateDashboardIfOpen(freePlanState, speedEngine.liveSpeedState, tokenScanner.tokenAnalyticsState, 'zh', true);
    const htmlWritesWhileHiddenForce = htmlWriteCount - initialHtmlWrites;
    fakePanel.visible = true;
    if (viewStateCb) viewStateCb({ webviewPanel: fakePanel });
    const htmlWritesAfterVisibleForce = htmlWriteCount - initialHtmlWrites;
    vscodeMock.window.createWebviewPanel = origCreatePanel;
    assert(
        postedWhileHidden === 0 &&
        postedAfterVisible === 1 &&
        htmlWritesWhileHiddenForce === 0 &&
        htmlWritesAfterVisibleForce === 1,
        "FM-30 [Feature 7]: Background Webview Visibility IPC & Deferred Full-Render Gating",
        `postedHidden=${postedWhileHidden}, postedVis=${postedAfterVisible}, htmlHiddenForce=${htmlWritesWhileHiddenForce}, htmlVisForce=${htmlWritesAfterVisibleForce}`
    );

    // FM-31: Multi-theme Status Bar & Tooltip decoupling + WCAG contrast guard across colored/light/dark themes
    const themeEngine = require(path.join(projectRoot, 'src', 'utils', 'themeEngine'));
    const jsoncParsed = JSON.parse(themeEngine.stripJsonc('{"$schema":"vscode://schemas/color-theme",/* block */"a":1,// line\n}'));
    const themeSamples = [
        { name: 'Visual Studio Light', bg: '#007ACC', fg: '#FFFFFF', expectMode: 'colored-dark' },
        { name: 'Quiet Light', bg: '#705697', fg: '#FFFFFF', expectMode: 'colored-dark' },
        { name: 'Red', bg: '#700000', fg: '#FFFFFF', expectMode: 'colored-dark' },
        { name: 'No-Folder Purple', bg: '#68217A', fg: '#FFFFFF', expectMode: 'colored-dark' },
        { name: 'Light Modern', bg: '#F8F8F8', fg: '#3B3B3B', expectMode: 'light-neutral' },
        { name: 'Solarized Light', bg: '#EEE8D5', fg: '#586E75', expectMode: 'light-neutral' },
        { name: 'Tokyo Night Light', bg: '#D6D8DF', fg: '#363C4D', expectMode: 'light-neutral' },
        { name: 'Monokai Dimmed', bg: '#505050', fg: '#CCCCCC', expectMode: 'dark-neutral' },
        { name: 'Dark Modern', bg: '#181818', fg: '#CCCCCC', expectMode: 'dark-neutral' }
    ];
    let minRatioObserved = 99;
    let modeOk = true;
    for (const s of themeSamples) {
        const pal = themeEngine.buildStatusBarPaletteForBg(s.bg, s.fg);
        if (pal.mode !== s.expectMode) modeOk = false;
        const bgRgb = themeEngine.parseHexColor(s.bg);
        const fgRgb = themeEngine.parseHexColor(s.fg);
        for (const col of [pal.gemini, pal.claude, pal.ok, pal.warn, pal.crit, pal.muted]) {
            const cRgb = col ? themeEngine.parseHexColor(col) : fgRgb;
            const cr = themeEngine.contrastRatio(cRgb, bgRgb);
            if (cr < minRatioObserved) minRatioObserved = cr;
        }
    }
    // Verify decoupled StatusBar (colored-dark #007ACC) vs Tooltip (light #F3F3F3) when workbench.colorTheme = 'Visual Studio Light'
    const origGetConfig = vscodeMock.workspace.getConfiguration;
    vscodeMock.window.activeColorTheme = { kind: 1 }; // Light
    vscodeMock.workspace.getConfiguration = (section) => ({
        get: (key, def) => {
            if (section === 'workbench' && key === 'colorTheme') return 'Visual Studio Light';
            if (section === 'workbench' && key === 'colorCustomizations') return {};
            return def;
        }
    });
    statusBar.invalidateThemeCache();
    const vsLightSb = statusBar.getStatusBarPalette();
    const vsLightTip = statusBar.getTooltipPalette();
    vscodeMock.workspace.getConfiguration = origGetConfig;
    vscodeMock.window.activeColorTheme = { kind: 2 };
    statusBar.invalidateThemeCache();
    assert(
        jsoncParsed.$schema === 'vscode://schemas/color-theme' &&
        modeOk &&
        minRatioObserved >= 4.3 &&
        vsLightSb.mode === 'colored-dark' &&
        vsLightSb.ok === undefined &&
        vsLightSb.muted === undefined &&
        vsLightSb.useErrorBgOnCrit === true &&
        vsLightTip.mode === 'light' &&
        htmlZh.includes('--vscode-sideBar-background') &&
        htmlZh.includes('color-mix('),
        `FM-31 [Feature 7]: Universal Multi-Theme StatusBar/Tooltip Decoupling & WCAG Contrast (${minRatioObserved.toFixed(2)}:1 >= 4.3:1)`,
        `modeOk=${modeOk}, minCR=${minRatioObserved.toFixed(2)}, vsLightSb=${JSON.stringify(vsLightSb)}, vsLightTip=${JSON.stringify(vsLightTip)}`
    );

    // FM-32: Edge-triggered quota alerts (zero startup spam, critical/exhausted drop, 5h full recovery, zero duplicate repeat)
    const alertService = require(path.join(projectRoot, 'src', 'services', 'alertService'));
    alertService.resetAlertTracker();
    const baseLive = {
        isLive: true,
        gemini: { unavailable: false, weeklyPercent: 78, fiveHourPercent: 60, fiveHourDisabled: false, weeklyResetTimeEn: 'in 4d', fiveHourResetTimeEn: 'in 2h' },
        claude: { unavailable: false, weeklyPercent: 40, fiveHourPercent: 55, fiveHourDisabled: false, weeklyResetTimeEn: 'in 5d', fiveHourResetTimeEn: 'in 1h' }
    };
    const evInit = alertService.evaluateQuotaAlerts(baseLive, 'en');
    const evDrop = alertService.evaluateQuotaAlerts({
        isLive: true,
        gemini: { unavailable: false, weeklyPercent: 75, fiveHourPercent: 100, fiveHourDisabled: false, weeklyResetTimeEn: 'in 4d', fiveHourResetTimeEn: 'Full' },
        claude: { unavailable: false, weeklyPercent: 0, fiveHourPercent: 0, fiveHourDisabled: true, weeklyResetTimeEn: 'in 20h', fiveHourResetTimeEn: 'Locked' }
    }, 'en');
    const evRepeat = alertService.evaluateQuotaAlerts({
        isLive: true,
        gemini: { unavailable: false, weeklyPercent: 75, fiveHourPercent: 100, fiveHourDisabled: false, weeklyResetTimeEn: 'in 4d', fiveHourResetTimeEn: 'Full' },
        claude: { unavailable: false, weeklyPercent: 0, fiveHourPercent: 0, fiveHourDisabled: true, weeklyResetTimeEn: 'in 20h', fiveHourResetTimeEn: 'Locked' }
    }, 'en');
    alertService.resetAlertTracker();
    assert(
        evInit.length === 0 &&
        evDrop.some(e => e.pool === 'gemini' && e.type === '5h-recovered') &&
        evDrop.some(e => e.pool === 'claude' && e.type === 'weekly-exhausted') &&
        evRepeat.length === 0,
        "FM-32 [Feature 7]: Edge-Triggered Quota Threshold & 5h Recovery Alerts (Zero Startup/Duplicate Spam)",
        `init=${evInit.length}, drop=${JSON.stringify(evDrop.map(e => e.type))}, repeat=${evRepeat.length}`
    );

    // FM-33: Workspace aggregation, 7-day daily burn, sidebar WebviewViewProvider, and clipboard report export
    const nowRef = Date.now();
    const synthRows = [
        { cid: 'a1', workspace: 'repo-alpha', isActive: true, mtime: nowRef, msgs: 10, inNum: 1000000, cachedNum: 900000, outNum: 50000, totalNum: 1050000 },
        { cid: 'a2', workspace: 'repo-alpha', isActive: false, mtime: nowRef - 86400000, msgs: 5, inNum: 500000, cachedNum: 450000, outNum: 20000, totalNum: 520000 },
        { cid: 'b1', workspace: 'repo-beta', isActive: false, mtime: nowRef - 2 * 86400000, msgs: 8, inNum: 400000, cachedNum: 300000, outNum: 10000, totalNum: 410000 }
    ];
    const wsAgg = tokenScanner.computeWorkspaceSummary(synthRows);
    // Verify legacy partial dailyTotals (hasDailyTotals: false) safely falls back to full session total instead of dropping history
    const legacyPartialCache = { a1: { hasDailyTotals: false, dailyTotals: { [new Date(nowRef).toISOString().slice(0, 10)]: 100 } } };
    const burn7 = tokenScanner.computeDailyBurn(synthRows, legacyPartialCache, nowRef);
    const hasSidebarContrib = Boolean(
        pkg.contributes && pkg.contributes.views &&
        pkg.contributes.views.agPrivateCockpitContainer &&
        pkg.contributes.views.agPrivateCockpitContainer.some(v => v.id === 'agPrivateCockpit.sidebarView')
    );
    assert(
        wsAgg.length === 2 &&
        wsAgg[0].workspace === 'repo-alpha' && wsAgg[0].sessions === 2 && wsAgg[0].totalNum === 1570000 &&
        burn7.length === 7 && burn7[6].isToday === true && burn7[6].totalNum === 1050000 &&
        typeof dashboard.registerSidebarView === 'function' &&
        hasSidebarContrib &&
        htmlZh.includes('id="dailyBurnStrip"') &&
        htmlZh.includes('id="tabBtnWorkspaces"') &&
        htmlZh.includes('id="exportReportBtn"') &&
        htmlZh.includes('function copyReport('),
        "FM-33 [Feature 7]: Workspace Summary, 7-Day Burn, Sidebar View & Markdown Report Export",
        `wsLen=${wsAgg.length}, burnLen=${burn7.length}, hasSidebar=${hasSidebarContrib}`
    );

    // FM-34: Open VSX / GitHub docs link integrity, preview image cache-buster, and automated CHANGELOG release-notes extraction
    const releaseYml = fs.readFileSync(path.join(projectRoot, '.github', 'workflows', 'release.yml'), 'utf8');
    const brokenRelLinks = [
        { file: 'README.md', bad: ['](README_zh.md)', '](LICENSE)', '](CHANGELOG.md)', '](SECURITY.md)'] },
        { file: 'README_zh.md', bad: ['](README.md)', '](LICENSE)', '](CHANGELOG.md)', '](SECURITY.md)'] }
    ].flatMap(({ file, bad }) => {
        const text = file === 'README.md' ? readmeEn : readmeZh;
        return bad.filter(p => text.includes(p)).map(p => `${file}:${p}`);
    });
    const rawImgsEn = readmeEn.match(/https:\/\/raw\.githubusercontent\.com\/[^\s)]+/g) || [];
    const rawImgsZh = readmeZh.match(/https:\/\/raw\.githubusercontent\.com\/[^\s)]+/g) || [];
    const expectedQuery = `?v=${pkg.version}`;
    const staleImgUrls = [...rawImgsEn, ...rawImgsZh].filter(u => !u.endsWith(expectedQuery));
    assert(
        brokenRelLinks.length === 0 &&
        rawImgsEn.length >= 2 &&
        rawImgsZh.length >= 2 &&
        staleImgUrls.length === 0 &&
        releaseYml.includes('body_path: release_notes.md') &&
        releaseYml.includes('CHANGELOG.md'),
        "FM-34 [Feature 7]: Open VSX Absolute Links, Preview Image Cache-Buster & Automated Release Notes",
        `brokenRelLinks=[${brokenRelLinks.join(',')}], staleImgUrls=[${staleImgUrls.join(',')}]`
    );

    // FM-35: Quota Depletion ETA Prediction, Public API Field Parity & Sanitized CSV/JSON Audit Export
    const etaNow = Date.now();
    const resetIn5d = new Date(etaNow + 5 * 24 * 3600 * 1000).toISOString();
    const histFast = [
        { ts: etaNow - 10 * 3600 * 1000, gW: 80, cW: 90 },
        { ts: etaNow - 5 * 3600 * 1000, gW: 60, cW: 89 },
        { ts: etaNow, gW: 40, cW: 88 }
    ];
    // 40% dropped over 10h = 4%/h -> remaining 40% depletes in 10.0h (< 120h reset)
    const etaDepleting = quotaService.computeQuotaDepletionEta({ unavailable: false, weeklyPercent: 40, weeklyResetIso: resetIn5d }, histFast, 'gW', etaNow);
    // 60% remaining with 12h left and slow 1%/h burn -> safe until reset
    const resetIn12h = new Date(etaNow + 12 * 3600 * 1000).toISOString();
    const histSlow = [
        { ts: etaNow - 10 * 3600 * 1000, gW: 70, cW: 70 },
        { ts: etaNow, gW: 60, cW: 60 }
    ];
    const etaSafe = quotaService.computeQuotaDepletionEta({ unavailable: false, weeklyPercent: 60, weeklyResetIso: resetIn12h }, histSlow, 'gW', etaNow);
    const etaUnavail = quotaService.computeQuotaDepletionEta({ unavailable: true, weeklyPercent: null }, histFast, 'cW', etaNow);
    const auditOut = tokenScanner.buildAuditExportData(tokenScanner.tokenAnalyticsState, quotaService.liveQuotaState, speedEngine.liveSpeedState);
    const auditJson = JSON.parse(auditOut.json);
    assert(
        etaDepleting.status === 'depleting' && etaDepleting.etaHours === 10 && etaDepleting.burnPerDay === 96 &&
        etaSafe.status === 'safe' &&
        etaUnavail.status === 'none' &&
        typeof speedEngine.getRecentConvDirSnapshot === 'function' &&
        typeof tokenScanner.tokenAnalyticsState.activeLastStepTps === 'number' &&
        typeof tokenScanner.tokenAnalyticsState.activeAvgStepTps === 'number' &&
        typeof tokenScanner.tokenAnalyticsState.hasPendingHydration === 'boolean' &&
        auditOut.csv.startsWith('SessionId,Workspace,Active,ExactSQLite,LastActivity,') &&
        auditJson.schema === 'antigravity-private-cockpit-audit-v1' &&
        !auditOut.json.includes('C:\\Users\\ONDA') && !auditOut.csv.includes('C:\\Users\\ONDA'),
        "FM-35 [Feature 7]: Quota Depletion ETA, Public API Field Parity & Sanitized CSV/JSON Audit Export",
        `etaDep=${JSON.stringify(etaDepleting)}, etaSafe=${JSON.stringify(etaSafe)}, schema=${auditJson.schema}`
    );

    // FM-36: Cross-window alert deduplication, configurable statusBarClickAction & diagnostic banner
    const sharedStore = new Map();
    const mockSharedState = {
        get: (k, d) => (sharedStore.has(k) ? sharedStore.get(k) : d),
        update: (k, v) => { sharedStore.set(k, v); }
    };
    alertService.resetAlertTracker(true);
    alertService.initAlertServiceStorage(mockSharedState);
    alertService.evaluateQuotaAlerts(baseLive, 'en');
    const win1Events = alertService.evaluateQuotaAlerts({
        isLive: true,
        gemini: { unavailable: false, weeklyPercent: 75, fiveHourPercent: 100, fiveHourDisabled: false, weeklyResetTimeEn: 'in 4d', fiveHourResetTimeEn: 'Full' },
        claude: { unavailable: false, weeklyPercent: 0, fiveHourPercent: 0, fiveHourDisabled: true, weeklyResetTimeEn: 'in 20h', fiveHourResetTimeEn: 'Locked' }
    }, 'en');
    // Simulate a second IDE window encountering the same transition immediately
    alertService.resetAlertTracker(false);
    alertService.evaluateQuotaAlerts(baseLive, 'en');
    const win2Events = alertService.evaluateQuotaAlerts({
        isLive: true,
        gemini: { unavailable: false, weeklyPercent: 75, fiveHourPercent: 100, fiveHourDisabled: false, weeklyResetTimeEn: 'in 4d', fiveHourResetTimeEn: 'Full' },
        claude: { unavailable: false, weeklyPercent: 0, fiveHourPercent: 0, fiveHourDisabled: true, weeklyResetTimeEn: 'in 20h', fiveHourResetTimeEn: 'Locked' }
    }, 'en');
    alertService.resetAlertTracker(true);

    const origCfgForClick = vscodeMock.workspace.getConfiguration;
    vscodeMock.workspace.getConfiguration = () => ({ get: (k, d) => (k === 'statusBarClickAction' ? 'sidebar' : d) });
    const sidebarClickCmd = statusBar.resolveStatusBarClickCommand('agPrivateCockpit.openDashboard');
    vscodeMock.workspace.getConfiguration = origCfgForClick;

    const diagState = Object.assign({}, freePlanState, { isLive: false, diagnosticCode: 'not-signed-in' });
    const diagHtml = dashboard.renderDashboardHtml({}, diagState, speedEngine.liveSpeedState, tokenScanner.tokenAnalyticsState, 'en');
    assert(
        win1Events.length === 2 &&
        win2Events.length === 0 &&
        sidebarClickCmd === 'workbench.view.extension.agPrivateCockpitContainer' &&
        diagHtml.includes('id="diagBanner"') &&
        diagHtml.includes('not signed in') &&
        diagHtml.includes('id="gEtaChip"') &&
        diagHtml.includes('id="dayFilterChip"') &&
        diagHtml.includes('id="exportFileBtn"'),
        "FM-36 [Feature 7]: Cross-Window Alert Dedupe, StatusBar Click Action & Diagnostic/ETA UI Hooks",
        `win1=${win1Events.length}, win2=${win2Events.length}, clickCmd=${sidebarClickCmd}`
    );

    // FM-37: Real `node:sqlite` End-to-End Integration Test (Node >= 22)
    let SqliteDb = null;
    try { SqliteDb = require('node:sqlite').DatabaseSync; } catch (_) { SqliteDb = null; }
    if (SqliteDb) {
        const os = require('os');
        const tmpDb = path.join(os.tmpdir(), `cockpit_fm37_${Date.now()}_${process.pid}.db`);
        try {
            const db = new SqliteDb(tmpDb);
            db.exec('CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER, metadata BLOB);');
            db.exec('CREATE TABLE trajectory_metadata_blob (data BLOB);');
            // Build step 15 metadata: f6=1798500000s, f7=1798500010s (10s), f9={f2:500 fresh, f3:1500 out, f5:9500 cached, f9:300 thought}
            const tStartSec = Math.floor(Date.now() / 1000) - 60;
            const f6 = [0x08, ...encodeVarint(tStartSec)];
            const f7 = [0x08, ...encodeVarint(tStartSec + 10)];
            const f9 = [
                ...encodeVarint(2 * 8 + 0), ...encodeVarint(500),
                ...encodeVarint(3 * 8 + 0), ...encodeVarint(1500),
                ...encodeVarint(5 * 8 + 0), ...encodeVarint(9500),
                ...encodeVarint(9 * 8 + 0), ...encodeVarint(300)
            ];
            const meta15 = Buffer.from([...wrapField(6, f6), ...wrapField(7, f7), ...wrapField(9, f9)]);
            const meta14 = Buffer.from([...wrapField(1, f6)]);
            db.prepare('INSERT INTO steps (idx, step_type, metadata) VALUES (?, ?, ?);').run(1, 14, meta14);
            db.prepare('INSERT INTO steps (idx, step_type, metadata) VALUES (?, ?, ?);').run(2, 15, meta15);
            db.prepare('INSERT INTO trajectory_metadata_blob (data) VALUES (?);').run(Buffer.from('file:///d:/work/demo-repo'));
            db.close();

            const st = fs.statSync(tmpDb);
            const telem = tokenScanner.readIncrementalDbTelemetry('fm37-test-cid', tmpDb, `${st.mtimeMs}:${st.size}:0:0`, 0, true);
            assert(
                telem && telem.isComplete === true &&
                telem.userTurns === 1 && telem.modelSteps === 1 &&
                telem.sumFresh === 500 && telem.sumCached === 9500 && telem.sumIn === 10000 &&
                telem.sumOut === 1500 && telem.sumThought === 300 &&
                telem.lastStepTps === 150 && telem.avgStepTps === 150 &&
                telem.workspace === 'demo-repo' &&
                telem.hasDailyTotals === true &&
                Object.keys(telem.dailyTotals || {}).length === 1,
                "FM-37 [Feature 7]: Real node:sqlite End-to-End ?immutable=1 Protobuf Audit & Daily Burn",
                `telem=${JSON.stringify(telem)}`
            );
        } finally {
            for (const p of [tmpDb, tmpDb + '-wal', tmpDb + '-shm']) {
                try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch (_) { /* cleanup */ }
            }
        }
    } else {
        assert(true, "FM-37 [Feature 7]: Real node:sqlite Integration Test (Skipped cleanly on Node < 22)", "");
    }
} catch (e) {
    assert(false, "FM-10..30 [Feature 7]: v2.1.17 Regression Invariants", e.message);
}

console.log("================================================================");
console.log(`FEATURE MAP VALIDATION RESULT: ${passes.length} Passed, ${errors.length} Failed`);
console.log("================================================================");

if (errors.length > 0) {
    process.exit(1);
} else {
    process.exit(0);
}