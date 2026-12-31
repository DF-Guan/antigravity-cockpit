'use strict';

/**
 * Pure standalone client runtime executed inside the Cockpit Webview (Panel & Sidebar).
 * Runs under strict CSP `script-src 'nonce-...'` with zero inline event attributes.
 * Note: This module is exported both as a string loader (`getDashboardClientSource()`)
 * and validated directly via `node -c src/ui/dashboardClient.js`.
 */
function cockpitClientMain() {
  const vscode = acquireVsCodeApi();
  const BOOT = window.__COCKPIT_BOOT__ || {};
  const isZh = Boolean(BOOT.isZh);
  const WEEK_CIRC = Number(BOOT.weekCirc) || 103.673;
  const warnThr = Number(BOOT.warnPct) || 50;
  const critThr = Number(BOOT.critPct) || 20;

  const COPY_SVG = '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>';
  const CHECK_SVG = '<polyline points="20 6 9 17 4 12"/>';
  const CHEV_SVG = '<polyline points="9 18 15 12 9 6"/>';
  const BOLT_SVG = '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>';
  const LOCK_SVG = '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>';

  let isExact = false;
  let lastLedgerSig = '';
  let lastLedgerStructSig = '';
  let lastWsSig = '';
  let lastBurnSig = '';
  let ledgerMode = 'sessions';
  let ledgerSortKey = 'mtime';
  let ledgerSortDir = -1;
  let selectedDay = '';
  let filterQuery = '';
  let totalLedgerCount = Number(BOOT.totalLedgerCount) || 0;
  let latestWsSummary = Array.isArray(BOOT.wsSummary) ? BOOT.wsSummary : [];
  let latestDailyBurn = Array.isArray(BOOT.dailyBurn) ? BOOT.dailyBurn : [];
  let sparkRawValues = Array.isArray(BOOT.sparkValues) ? BOOT.sparkValues : [];
  let sparkCoordsCache = [];
  let sparkDefaultPeak = String(BOOT.sparkPeakLabel || '');
  const expandedCids = new Set();

  // Restore persisted Webview view state (`vscode.getState()` + legacy localStorage fallback)
  try {
    const saved = typeof vscode.getState === 'function' ? vscode.getState() : null;
    if (saved && typeof saved === 'object') {
      if (typeof saved.isExact === 'boolean') isExact = saved.isExact;
      if (saved.ledgerMode === 'workspaces' || saved.ledgerMode === 'sessions') ledgerMode = saved.ledgerMode;
      if (['mtime', 'turns', 'out', 'tot'].includes(saved.ledgerSortKey)) ledgerSortKey = saved.ledgerSortKey;
      if (saved.ledgerSortDir === 1 || saved.ledgerSortDir === -1) ledgerSortDir = saved.ledgerSortDir;
      if (typeof saved.selectedDay === 'string') selectedDay = saved.selectedDay;
      if (typeof saved.filterQuery === 'string') filterQuery = saved.filterQuery;
    } else {
      isExact = localStorage.getItem('ag_cockpit_exact_mode') === 'true';
    }
  } catch (_) { /* Explicit safe fallback: non-blocking */ }

  function persistViewState() {
    try {
      if (typeof vscode.setState === 'function') {
        vscode.setState({
          isExact,
          ledgerMode,
          ledgerSortKey,
          ledgerSortDir,
          selectedDay,
          filterQuery
        });
      }
      localStorage.setItem('ag_cockpit_exact_mode', String(isExact));
    } catch (_) { /* Explicit safe fallback: non-blocking */ }
  }

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function compactChip(name, brandPrefix, idx) {
    let s = String(name || '').replace(/\s*\(Thinking\)\s*/i, '').trim();
    if (idx > 0 && brandPrefix) {
      s = s.replace(new RegExp('^' + brandPrefix + '\\s+', 'i'), '');
    }
    return s;
  }

  function copyCid(cid, btnEl) {
    if (!cid) return;
    vscode.postMessage({ command: 'copyText', text: cid });
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(cid);
      }
    } catch (_) { /* Host clipboard handles fallback */ }
    if (btnEl) {
      btnEl.classList.add('is-copied');
      const ico = btnEl.querySelector('.copy-ico');
      const lbl = btnEl.querySelector('.mono-id');
      const origTxt = lbl ? (btnEl.getAttribute('data-orig') || lbl.innerText) : '';
      if (lbl && !btnEl.getAttribute('data-orig')) btnEl.setAttribute('data-orig', origTxt);
      if (ico) ico.innerHTML = CHECK_SVG;
      if (lbl) lbl.innerText = isZh ? '已复制' : 'Copied';
      clearTimeout(btnEl._copyTimer);
      btnEl._copyTimer = setTimeout(() => {
        btnEl.classList.remove('is-copied');
        if (ico) ico.innerHTML = COPY_SVG;
        if (lbl && btnEl.getAttribute('data-orig')) lbl.innerText = btnEl.getAttribute('data-orig');
      }, 1350);
    }
  }

  function toggleLedgerRow(rowEl, evt) {
    if (evt && evt.target && evt.target.closest && evt.target.closest('button')) return;
    const entry = rowEl && rowEl.closest ? rowEl.closest('.ledger-entry') : null;
    if (!entry) return;
    const cid = entry.getAttribute('data-cid') || '';
    const nowExp = entry.classList.toggle('is-expanded');
    if (rowEl && rowEl.setAttribute) rowEl.setAttribute('aria-expanded', nowExp ? 'true' : 'false');
    if (cid) {
      if (nowExp) expandedCids.add(cid);
      else expandedCids.delete(cid);
    }
  }

  function onLedgerRowKey(rowEl, evt) {
    if (!evt) return;
    if (evt.key === 'Enter' || evt.key === ' ') {
      if (evt.target && evt.target.closest && evt.target.closest('button')) return;
      evt.preventDefault();
      toggleLedgerRow(rowEl, evt);
    }
  }

  function applyLedgerSortDom() {
    const bodyEl = document.getElementById('sessionLedgerBody');
    if (!bodyEl) return;
    const entries = Array.from(bodyEl.querySelectorAll('.ledger-entry'));
    if (entries.length <= 1) return;
    const noMatch = document.getElementById('ledgerNoMatch');
    const attr = 'data-' + ledgerSortKey;
    entries.sort((a, b) => {
      const va = Number(a.getAttribute(attr)) || 0;
      const vb = Number(b.getAttribute(attr)) || 0;
      return (va - vb) * ledgerSortDir;
    });
    entries.forEach(el => bodyEl.appendChild(el));
    if (noMatch) bodyEl.appendChild(noMatch);
  }

  function syncSortButtonsUi() {
    document.querySelectorAll('.ledger-head .sort-btn').forEach(b => {
      const isMe = b.getAttribute('data-sort') === ledgerSortKey;
      b.classList.toggle('is-sorted', isMe);
      const arrow = b.querySelector('.sort-arrow');
      if (arrow) arrow.innerText = isMe ? (ledgerSortDir < 0 ? '↓' : '↑') : '';
    });
  }

  function sortLedger(key, btnEl) {
    if (ledgerSortKey === key) {
      ledgerSortDir = -ledgerSortDir;
    } else {
      ledgerSortKey = key;
      ledgerSortDir = -1;
    }
    syncSortButtonsUi();
    applyLedgerSortDom();
    persistViewState();
  }

  function syncBurnSelectionUi() {
    document.querySelectorAll('#dailyBurnBars .burn-col').forEach(col => {
      const dk = col.getAttribute('data-day') || '';
      const active = Boolean(selectedDay && dk === selectedDay);
      col.classList.toggle('is-selected', active);
      col.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const chip = document.getElementById('dayFilterChip');
    const chipTxt = document.getElementById('dayFilterChipTxt');
    if (chip) {
      if (selectedDay) {
        if (chipTxt) chipTxt.innerText = selectedDay.slice(5);
        chip.style.display = '';
      } else {
        chip.style.display = 'none';
      }
    }
    resetBurnReadout();
  }

  function applyLedgerFilter() {
    const inp = document.getElementById('ledgerFilterInput');
    const wrap = document.getElementById('ledgerFilterWrap');
    const q = inp ? String(inp.value || '').trim().toLowerCase() : '';
    filterQuery = inp ? String(inp.value || '') : '';
    if (wrap) wrap.classList.toggle('has-value', Boolean(q));
    const entries = document.querySelectorAll('#sessionLedgerBody .ledger-entry');
    let shown = 0;
    entries.forEach(entry => {
      const key = String(entry.getAttribute('data-search') || '');
      const days = String(entry.getAttribute('data-days') || '');
      const hideByText = Boolean(q && !key.includes(q));
      const hideByDay = Boolean(selectedDay && !days.includes(selectedDay));
      const hide = hideByText || hideByDay;
      entry.classList.toggle('is-hidden', hide);
      if (!hide) shown++;
    });
    const noMatch = document.getElementById('ledgerNoMatch');
    const hasFilter = Boolean(q || selectedDay);
    if (noMatch) {
      noMatch.style.display = (hasFilter && entries.length > 0 && shown === 0) ? '' : 'none';
    }
    const countMeta = document.getElementById('ledgerCountMeta');
    if (countMeta) {
      if (ledgerMode === 'workspaces') {
        const wsCnt = Array.isArray(latestWsSummary) ? latestWsSummary.length : 0;
        countMeta.innerText = isZh ? (wsCnt + ' 个项目 · 点击筛选会话') : (wsCnt + ' workspaces · Click to filter');
      } else if (hasFilter) {
        countMeta.innerText = isZh
          ? ('匹配 ' + shown + ' / ' + totalLedgerCount + ' 个会话')
          : ('Showing ' + shown + ' / ' + totalLedgerCount + ' sessions');
      } else {
        countMeta.innerText = isZh
          ? (totalLedgerCount + ' 个会话 · 点击展开明细')
          : (totalLedgerCount + ' sessions · Click row to inspect');
      }
    }
    document.querySelectorAll('.row-ws, .ws-pill').forEach(el => {
      const wsVal = String(el.getAttribute('data-ws') || '').toLowerCase();
      el.classList.toggle('is-filtered', Boolean(q && wsVal && wsVal === q));
    });
    syncBurnSelectionUi();
    persistViewState();
  }

  function clearLedgerFilter() {
    selectedDay = '';
    const inp = document.getElementById('ledgerFilterInput');
    if (inp) {
      inp.value = '';
      applyLedgerFilter();
      inp.focus();
    } else {
      applyLedgerFilter();
    }
  }

  function toggleDayFilter(dateKey) {
    if (!dateKey) return;
    selectedDay = (selectedDay === dateKey) ? '' : dateKey;
    if (selectedDay && ledgerMode !== 'sessions') {
      switchLedgerTab('sessions');
    } else {
      applyLedgerFilter();
    }
  }

  function filterByWorkspace(ws) {
    const inp = document.getElementById('ledgerFilterInput');
    if (!inp || !ws) return;
    if (ledgerMode !== 'sessions') switchLedgerTab('sessions');
    const cur = String(inp.value || '').trim().toLowerCase();
    const target = String(ws).trim();
    inp.value = (cur === target.toLowerCase()) ? '' : target;
    applyLedgerFilter();
  }

  function switchLedgerTab(mode) {
    ledgerMode = mode === 'workspaces' ? 'workspaces' : 'sessions';
    const isWs = ledgerMode === 'workspaces';
    const sBtn = document.getElementById('tabBtnSessions');
    const wBtn = document.getElementById('tabBtnWorkspaces');
    const sHead = document.getElementById('sessionsLedgerHead');
    const wHead = document.getElementById('workspacesLedgerHead');
    const sBody = document.getElementById('sessionLedgerBody');
    const wBody = document.getElementById('workspaceLedgerBody');
    const fWrap = document.getElementById('ledgerFilterWrap');
    if (sBtn) { sBtn.classList.toggle('is-active', !isWs); sBtn.setAttribute('aria-selected', !isWs ? 'true' : 'false'); }
    if (wBtn) { wBtn.classList.toggle('is-active', isWs); wBtn.setAttribute('aria-selected', isWs ? 'true' : 'false'); }
    if (sHead) sHead.style.display = isWs ? 'none' : '';
    if (wHead) wHead.style.display = isWs ? '' : 'none';
    if (sBody) sBody.style.display = isWs ? 'none' : '';
    if (wBody) wBody.style.display = isWs ? '' : 'none';
    if (fWrap) fWrap.style.display = isWs ? 'none' : '';
    applyLedgerFilter();
  }

  function jumpWorkspaceToSessions(ws) {
    if (!ws) return;
    switchLedgerTab('sessions');
    const inp = document.getElementById('ledgerFilterInput');
    if (inp) {
      inp.value = ws;
      applyLedgerFilter();
    }
  }

  function hoverBurnDay(tip) {
    const el = document.getElementById('burnReadout');
    if (el && tip) el.innerText = tip;
  }

  function resetBurnReadout() {
    const el = document.getElementById('burnReadout');
    if (!el) return;
    if (selectedDay && Array.isArray(latestDailyBurn)) {
      const hit = latestDailyBurn.find(d => d.dateKey === selectedDay);
      if (hit) {
        el.innerText = hit.label + ' · ' + hit.totalFormatted + (isZh ? ' · 已筛选' : ' · Filtered');
        return;
      }
    }
    el.innerText = el.getAttribute('data-default') || '';
  }

  function copyReport(btnEl) {
    const txt = (id) => { const e = document.getElementById(id); return e ? String(e.innerText || '').trim() : '--'; };
    const visTxt = (id) => { const e = document.getElementById(id); return (e && e.style.display !== 'none' && e.innerText) ? String(e.innerText).trim() : ''; };
    const gEta = visTxt('gEtaChip');
    const cEta = visTxt('cEtaChip');
    const bt = String.fromCharCode(96);
    const lines = [
      isZh ? '# Antigravity 本地配额与物理遥测摘要' : '# Antigravity Local Quota & Telemetry Report',
      '',
      '- **Google Gemini**: 7d ' + bt + txt('gWeekVal') + bt + ' (' + txt('gWeekReset') + (gEta ? ' · ' + gEta : '') + ') · 5h ' + bt + txt('g5hVal') + bt + ' (' + txt('g5hReset') + ')',
      '- **Anthropic Claude**: 7d ' + bt + txt('cWeekVal') + bt + ' (' + txt('cWeekReset') + (cEta ? ' · ' + cEta : '') + ') · 5h ' + bt + txt('c5hVal') + bt + ' (' + txt('c5hReset') + ')',
      '- **' + (isZh ? '当前会话' : 'Active Session') + '**: ' + bt + txt('liveActiveTotal') + bt + ' (' + txt('mixRatioLabel') + ', ' + (isZh ? '输出 ' : 'Out ') + txt('liveOutputVal') + ', ' + txt('liveReqVal') + ')',
      '- **' + (isZh ? '本机全局累计' : 'Machine Global') + '**: ' + bt + txt('liveGlobalTotal') + bt + ' (' + txt('liveGlobalSub') + ')',
      '- **' + (isZh ? '流速' : 'Velocity') + '**: ' + txt('heroSpeedSub')
    ];
    if (Array.isArray(latestWsSummary) && latestWsSummary.length > 0) {
      lines.push('', isZh ? '## 项目消耗 Top' : '## Top Workspaces');
      latestWsSummary.slice(0, 5).forEach(w => {
        const name = w.isUnassigned ? (isZh ? '未关联工作区' : 'Unassigned') : w.workspace;
        lines.push('- ' + bt + name + bt + ': **' + w.totalFormatted + '** (' + w.sessions + (isZh ? ' 会话' : ' sessions') + ', ' + w.cacheHitPct + ' KV-Cache)');
      });
    }
    if (Array.isArray(latestDailyBurn) && latestDailyBurn.length === 7) {
      lines.push('', (isZh ? '## 7 天每日吞吐: ' : '## 7-Day Daily Burn: ') + latestDailyBurn.map(d => d.label + ' ' + bt + d.totalFormatted + bt).join(' · '));
    }
    const md = lines.join('\n');
    vscode.postMessage({ command: 'copyText', text: md });
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(md);
    } catch (_) { /* Host clipboard handles fallback */ }
    const b = btnEl || document.getElementById('exportReportBtn');
    if (b) {
      b.classList.add('is-copied');
      const lbl = document.getElementById('exportBtnLbl');
      const orig = lbl ? (b.getAttribute('data-orig') || lbl.innerText) : '';
      if (lbl && !b.getAttribute('data-orig')) b.setAttribute('data-orig', orig);
      if (lbl) lbl.innerText = isZh ? '已复制' : 'Copied';
      clearTimeout(b._expTimer);
      b._expTimer = setTimeout(() => {
        b.classList.remove('is-copied');
        if (lbl && b.getAttribute('data-orig')) lbl.innerText = b.getAttribute('data-orig');
      }, 1500);
    }
  }

  function exportAuditFile() {
    vscode.postMessage({ command: 'exportAudit' });
  }

  function focusMixSeg(seg) {
    const panel = document.getElementById('telemetryPanel');
    if (!panel) return;
    if (seg) panel.setAttribute('data-focus', seg);
    else panel.removeAttribute('data-focus');
  }

  function scrubSpark(evt) {
    const svg = document.getElementById('speedSparkSvg');
    if (!svg || svg.classList.contains('is-idle') || !sparkCoordsCache.length) return;
    const rect = svg.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (evt.clientX - rect.left) / rect.width));
    const idx = Math.round(ratio * (sparkCoordsCache.length - 1));
    const pt = sparkCoordsCache[idx];
    const val = sparkRawValues[idx] || 0;
    if (!pt) return;
    const ch = document.getElementById('sparkCrosshair');
    const hd = document.getElementById('sparkHoverDot');
    const pk = document.getElementById('speedSparkPeak');
    if (ch) { ch.setAttribute('x1', pt.x); ch.setAttribute('x2', pt.x); ch.setAttribute('opacity', '1'); }
    if (hd) { hd.setAttribute('cx', pt.x); hd.setAttribute('cy', pt.y); hd.setAttribute('opacity', '1'); }
    if (pk) pk.textContent = '#' + (idx + 1) + ' · ' + Math.round(val) + ' t/s';
  }

  function unscrubSpark() {
    const ch = document.getElementById('sparkCrosshair');
    const hd = document.getElementById('sparkHoverDot');
    const pk = document.getElementById('speedSparkPeak');
    if (ch) ch.setAttribute('opacity', '0');
    if (hd) hd.setAttribute('opacity', '0');
    if (pk) pk.textContent = sparkDefaultPeak;
  }

  function updatePrecisionView() {
    document.querySelectorAll('.token-val').forEach(el => {
      const compact = el.getAttribute('data-compact');
      const exact = el.getAttribute('data-exact');
      el.innerText = isExact ? exact : compact;
    });
    const btn = document.getElementById('precText');
    if (btn) {
      btn.innerText = isExact ? (isZh ? '简写' : 'Compact') : (isZh ? '全精度' : 'Exact');
    }
  }

  function togglePrecision() {
    isExact = !isExact;
    updatePrecisionView();
    persistViewState();
  }

  function refresh() {
    const icon = document.getElementById('refreshSvg');
    if (icon) {
      icon.classList.remove('is-spinning');
      void icon.offsetWidth;
      icon.classList.add('is-spinning');
    }
    vscode.postMessage({ command: 'refresh' });
  }
  function openSettings()          { vscode.postMessage({ command: 'openSettings' }); }
  function toggleLang()            { vscode.postMessage({ command: 'toggleLang' }); }
  function openOfficialModelsDoc() { vscode.postMessage({ command: 'openOfficialModelsDoc' }); }

  function computeOffset(pct, circ) {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    return (circ * (1 - clamped / 100)).toFixed(2);
  }

  function calcSparkPoints(history) {
    const W = 112, H = 36;
    const arr = Array.isArray(history) && history.length >= 2 ? history : new Array(20).fill(0);
    const rawPeak = Math.max(0, ...arr);
    const maxVal = Math.max(60, rawPeak);
    const stepX = W / (arr.length - 1);
    const coords = arr.map((v, i) => ({
      x: Number((i * stepX).toFixed(1)),
      y: Number((H - 3.5 - (Math.max(0, v) / maxVal) * (H - 17)).toFixed(1))
    }));
    let line = 'M ' + coords[0].x + ',' + coords[0].y;
    for (let i = 1; i < coords.length - 1; i++) {
      const mx = Number(((coords[i].x + coords[i + 1].x) / 2).toFixed(1));
      const my = Number(((coords[i].y + coords[i + 1].y) / 2).toFixed(1));
      line += ' Q ' + coords[i].x + ',' + coords[i].y + ' ' + mx + ',' + my;
    }
    const last = coords[coords.length - 1] || { x: W, y: H - 3.5 };
    if (coords.length >= 2) line += ' L ' + last.x + ',' + last.y;
    return {
      line,
      area: line + ' L ' + W + ',' + H + ' L 0,' + H + ' Z',
      lastX: last.x,
      lastY: last.y,
      peakLabel: rawPeak > 0 ? (Math.round(rawPeak) + ' t/s') : '',
      coords,
      rawValues: arr
    };
  }

  // Centralized Event Delegation (Strict CSP: zero inline on*= attributes!)
  document.addEventListener('click', evt => {
    const t = evt.target && evt.target.closest ? evt.target.closest('[data-action]') : null;
    if (!t) return;
    const act = t.getAttribute('data-action');
    if (act === 'copyReport') {
      copyReport(t);
    } else if (act === 'exportAudit') {
      exportAuditFile();
    } else if (act === 'toggleLang') {
      toggleLang();
    } else if (act === 'openSettings') {
      openSettings();
    } else if (act === 'refresh') {
      refresh();
    } else if (act === 'openModelsDoc') {
      evt.preventDefault();
      openOfficialModelsDoc();
    } else if (act === 'togglePrecision') {
      togglePrecision();
    } else if (act === 'copyCid') {
      evt.stopPropagation();
      copyCid(t.getAttribute('data-cid'), t);
    } else if (act === 'filterWs') {
      evt.stopPropagation();
      filterByWorkspace(t.getAttribute('data-ws'));
    } else if (act === 'toggleRow') {
      toggleLedgerRow(t, evt);
    } else if (act === 'switchTab') {
      switchLedgerTab(t.getAttribute('data-tab'));
    } else if (act === 'clearFilter') {
      clearLedgerFilter();
    } else if (act === 'clearDay') {
      selectedDay = '';
      applyLedgerFilter();
    } else if (act === 'sortLedger') {
      sortLedger(t.getAttribute('data-sort'), t);
    } else if (act === 'jumpWs') {
      jumpWorkspaceToSessions(t.getAttribute('data-ws'));
    } else if (act === 'selectDay') {
      toggleDayFilter(t.getAttribute('data-day'));
    }
  });

  document.addEventListener('keydown', e => {
    const rowEl = e.target && e.target.closest ? e.target.closest('[data-action="toggleRow"]') : null;
    if (rowEl && (e.key === 'Enter' || e.key === ' ')) {
      onLedgerRowKey(rowEl, e);
      return;
    }
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    const isTyping = tag === 'input' || tag === 'textarea';
    if (e.key === 'Escape') {
      if (isTyping) {
        e.target.value = '';
        applyLedgerFilter();
        e.target.blur();
        return;
      }
      if (selectedDay || filterQuery) {
        clearLedgerFilter();
        return;
      }
    }
    if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '/') {
      e.preventDefault();
      if (ledgerMode !== 'sessions') switchLedgerTab('sessions');
      const inp = document.getElementById('ledgerFilterInput');
      if (inp) inp.focus();
    } else if (e.key === 'r' || e.key === 'R') {
      refresh();
    } else if (e.key === 'e' || e.key === 'E') {
      togglePrecision();
    } else if (e.key === 'c' || e.key === 'C') {
      copyReport();
    } else if (e.key === 'x' || e.key === 'X') {
      exportAuditFile();
    }
  });

  const filterInputEl = document.getElementById('ledgerFilterInput');
  if (filterInputEl) {
    if (filterQuery) filterInputEl.value = filterQuery;
    filterInputEl.addEventListener('input', applyLedgerFilter);
  }

  const mixStripEl = document.getElementById('mixStrip');
  if (mixStripEl) {
    mixStripEl.addEventListener('mouseover', evt => {
      const segEl = evt.target && evt.target.closest ? evt.target.closest('[data-seg]') : null;
      if (segEl) focusMixSeg(segEl.getAttribute('data-seg'));
    });
    mixStripEl.addEventListener('mouseleave', () => focusMixSeg(''));
  }

  const burnStripEl = document.getElementById('dailyBurnStrip');
  if (burnStripEl) {
    burnStripEl.addEventListener('mouseover', evt => {
      const col = evt.target && evt.target.closest ? evt.target.closest('.burn-col') : null;
      if (col) hoverBurnDay(col.getAttribute('data-tip'));
    });
    burnStripEl.addEventListener('mouseleave', resetBurnReadout);
  }

  const sparkSvgEl = document.getElementById('speedSparkSvg');
  if (sparkSvgEl) {
    sparkSvgEl.addEventListener('mousemove', scrubSpark);
    sparkSvgEl.addEventListener('mouseleave', unscrubSpark);
  }

  // Hydrate initial persisted UI state
  (function initClient() {
    const initPts = calcSparkPoints(sparkRawValues);
    sparkCoordsCache = initPts.coords;
    sparkRawValues = initPts.rawValues;
    sparkDefaultPeak = initPts.peakLabel;
    updatePrecisionView();
    syncSortButtonsUi();
    applyLedgerSortDom();
    if (ledgerMode === 'workspaces') {
      switchLedgerTab('workspaces');
    } else {
      applyLedgerFilter();
    }
  })();

  function renderDiagnosticBanner(qta) {
    const el = document.getElementById('diagBanner');
    const txt = document.getElementById('diagBannerTxt');
    if (!el || !txt) return;
    const code = qta && qta.diagnosticCode ? qta.diagnosticCode : 'ok';
    if (!code || code === 'ok' || (qta && qta.isLive)) {
      el.style.display = 'none';
      return;
    }
    if (code === 'not-signed-in') {
      txt.innerText = isZh
        ? '检测到本地 agy CLI 尚未登录账号，当前展示缓存数据。请在 Antigravity IDE 登录 Google 账号后点击刷新。'
        : 'Local agy CLI is not signed in. Showing cached values — sign in to Antigravity IDE and click Refresh.';
    } else if (code === 'agy-not-found') {
      txt.innerText = isZh
        ? '未检测到本地 agy CLI 或 Language Server 回环端口，请确认 Antigravity IDE 已启动。'
        : 'Local agy CLI / Language Server loopback not detected. Ensure Antigravity IDE is running.';
    } else {
      txt.innerText = isZh
        ? '本地配额同步暂不可用，当前保留上次同步缓存；可点击右侧重试。'
        : 'Local quota sync temporarily unavailable; showing cached data. Click Retry to resync.';
    }
    el.style.display = '';
  }

  window.addEventListener('message', event => {
    const msg = event.data;
    if (!msg || msg.type !== 'telemetryLiveSync') return;
    const tok = msg.tokens;
    const spd = msg.speed;
    const qta = msg.quota;

    const setTok = (id, compact, exact) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.setAttribute('data-compact', compact);
      el.setAttribute('data-exact', exact);
      el.innerText = isExact ? exact : compact;
      el.title = exact + ' Tokens';
    };

    if (tok) {
      setTok('liveActiveTotal', tok.activeTotalFormatted, tok.activeTotalExact);
      setTok('liveGlobalTotal', tok.globalTotalFormatted, tok.globalTotalExact);
      setTok('liveInputVal', tok.activeInputFormatted, tok.activeInputExact);
      setTok('liveCacheVal', tok.activeCachedFormatted, tok.activeCachedExact);
      setTok('liveOutputVal', tok.activeOutputFormatted, tok.activeOutputExact);

      const auditMeta = document.getElementById('tokenAuditMeta');
      if (auditMeta) auditMeta.innerText = tok.isExactSqlite ? (isZh ? 'SQLite 精确账本' : 'SQLite exact audit') : (isZh ? '物理字节审计' : 'Physical byte audit');

      const inSubHint = document.getElementById('liveInSubHint');
      if (inSubHint) {
        inSubHint.innerText = (tok.isExactSqlite && tok.activeFreshNum > 0)
          ? (isZh ? ('新增输入 ' + tok.activeFreshFormatted) : (tok.activeFreshFormatted + ' fresh uncached'))
          : tok.activeInputExact;
      }

      const cacheHint = document.getElementById('liveCacheHint');
      if (cacheHint && tok.activeCachedPercent) {
        cacheHint.innerText = isZh ? ('命中率 ' + tok.activeCachedPercent) : (tok.activeCachedPercent + ' hit');
      }

      const outSubHint = document.getElementById('liveOutSubHint');
      if (outSubHint) {
        outSubHint.innerText = tok.activeThoughtNum > 0
          ? (isZh ? ('含思考 ' + tok.activeThoughtFormatted) : ('incl. ' + tok.activeThoughtFormatted + ' thinking'))
          : (tok.activeOutputExact + ' Tokens');
      }

      const reqEl = document.getElementById('liveReqVal');
      if (reqEl) reqEl.innerText = tok.activeRequests + ' ' + (isZh ? '轮' : 'turns');

      const reqHintEl = document.getElementById('liveReqHint');
      if (reqHintEl) {
        reqHintEl.innerText = tok.activeModelSteps > tok.activeRequests
          ? (isZh ? (tok.activeModelSteps + ' 次模型调用') : (tok.activeModelSteps + ' model calls'))
          : (isZh ? '提问与工具调度' : 'Prompts & steps');
      }

      const wsPill = document.getElementById('activeWsPill');
      if (wsPill) {
        if (tok.activeWorkspace) {
          wsPill.innerText = tok.activeWorkspace;
          wsPill.setAttribute('data-ws', tok.activeWorkspace);
          wsPill.style.display = '';
        } else {
          wsPill.setAttribute('data-ws', '');
          wsPill.style.display = 'none';
        }
      }

      const cacheMeter = document.getElementById('cacheHitMeter');
      if (cacheMeter) {
        const cRatio = tok.activeInputNum > 0 ? Math.max(0, Math.min(100, Math.round((tok.activeCachedNum / tok.activeInputNum) * 100))) : 0;
        cacheMeter.style.setProperty('--fill', cRatio + '%');
      }
      const thoughtMeter = document.getElementById('thoughtMeter');
      if (thoughtMeter) {
        const tRatio = tok.activeOutputNum > 0 ? Math.max(0, Math.min(100, Math.round((tok.activeThoughtNum / tok.activeOutputNum) * 100))) : 0;
        thoughtMeter.style.setProperty('--fill', tRatio + '%');
      }

      const ctxPill = document.getElementById('activeCtxPill');
      const ctxTxt = document.getElementById('activeCtxTxt');
      const ctxBar = document.getElementById('activeCtxBar');
      if (ctxPill) {
        if (tok.activeContextNum > 0) {
          const cPct = Math.min(100, Math.round((tok.activeContextNum / 512000) * 100));
          ctxPill.className = 'ctx-pill' + (cPct >= 90 ? ' ctx-crit' : (cPct >= 75 ? ' ctx-warn' : ''));
          ctxPill.title = (isZh ? '上下文: ' : 'Context: ') + (tok.activeContextExact || '') + ' / 512K (' + cPct + '%)';
          if (ctxTxt) ctxTxt.innerText = (isZh ? '上下文 ' : 'Context ') + tok.activeContextFormatted;
          if (ctxBar) ctxBar.style.width = cPct + '%';
          ctxPill.style.display = '';
        } else {
          ctxPill.style.display = 'none';
        }
      }

      const actBtn = document.getElementById('activeSessionBtn');
      const pillEl = document.getElementById('activeSessionPill');
      if (actBtn && tok.activeConvId) {
        actBtn.setAttribute('data-cid', tok.activeConvId);
        actBtn.setAttribute('data-orig', tok.activeConvShort || '');
        if (pillEl && !actBtn.classList.contains('is-copied')) {
          pillEl.innerText = tok.activeConvShort;
        }
      }

      const totN = Math.max(1, Number(tok.activeTotalNum) || 0);
      const cacheN = Math.max(0, Number(tok.activeCachedNum) || 0);
      const outN = Math.max(0, Number(tok.activeOutputNum) || 0);
      const freshN = Math.max(0, (Number(tok.activeInputNum) || 0) - cacheN);
      const oPct = outN > 0 ? Math.max(2.6, (outN / totN) * 100) : 0;
      const fPct = freshN > 0 ? Math.max(3.4, (freshN / totN) * 100) : 0;
      const cPct = Math.max(0, 100 - oPct - fPct);
      const segC = document.getElementById('mixSegCache');
      const segF = document.getElementById('mixSegFresh');
      const segO = document.getElementById('mixSegOut');
      const pctC = document.getElementById('mixPctCache');
      const pctF = document.getElementById('mixPctFresh');
      const pctO = document.getElementById('mixPctOut');
      const mixLbl = document.getElementById('mixRatioLabel');
      if (segC) segC.style.width = cPct.toFixed(1) + '%';
      if (segF) segF.style.width = fPct.toFixed(1) + '%';
      if (segO) segO.style.width = oPct.toFixed(1) + '%';
      if (pctC) pctC.innerText = ((cacheN / totN) * 100).toFixed(1) + '%';
      if (pctF) pctF.innerText = ((freshN / totN) * 100).toFixed(1) + '%';
      if (pctO) pctO.innerText = ((outN / totN) * 100).toFixed(1) + '%';
      if (mixLbl && tok.activeCachedPercent) mixLbl.innerText = tok.activeCachedPercent + ' KV-Cache';

      const globSub = document.getElementById('liveGlobalSub');
      if (globSub) globSub.innerText = isZh ? ('共 ' + tok.globalConvsCount + ' 个本地会话') : ('Across ' + tok.globalConvsCount + ' sessions');
      totalLedgerCount = tok.globalConvsCount || 0;

      if (Array.isArray(tok.conversationsList)) {
        const structSig = tok.conversationsList.map(r => r.cid + ':' + r.isActive + ':' + (r.workspace || '') + ':' + (Array.isArray(r.activeDays) ? r.activeDays.join(',') : '')).join('|');
        const ledgerSig = tok.conversationsList.map(r => r.cid + ':' + r.isActive + ':' + r.msgs + ':' + r.totalNum + ':' + (r.workspace || '') + ':' + (r.avgTps || 0) + ':' + (Array.isArray(r.activeDays) ? r.activeDays.join(',') : '')).join('|');
        if (ledgerSig !== lastLedgerSig) {
          lastLedgerSig = ledgerSig;
          const bodyEl = document.getElementById('sessionLedgerBody');
          if (bodyEl) {
            const existingEntries = bodyEl.querySelectorAll('.ledger-entry');
            const canPatchInPlace = lastLedgerStructSig === structSig && existingEntries.length === tok.conversationsList.length && existingEntries.length > 0;
            if (canPatchInPlace) {
              // Zero-jank in-place patching during active streaming (no innerHTML teardown, no scroll/focus/hover loss)
              const byCid = new Map();
              existingEntries.forEach(el => {
                const c = el.getAttribute('data-cid');
                if (c) byCid.set(c, el);
              });
              let patchedAll = true;
              for (const r of tok.conversationsList) {
                const entryEl = byCid.get(r.cid);
                if (!entryEl) { patchedAll = false; break; }
                entryEl.setAttribute('data-mtime', String(r.mtime || 0));
                entryEl.setAttribute('data-turns', String(r.msgs || 0));
                entryEl.setAttribute('data-out', String(r.outNum || 0));
                entryEl.setAttribute('data-tot', String(r.totalNum || 0));
                const timeEl = entryEl.querySelector('.ledger-time');
                if (timeEl) timeEl.innerText = r.timeStr || '';
                const turnsEl = entryEl.querySelector('.num-turns');
                if (turnsEl) turnsEl.innerText = String(r.msgs || 0);
                const outEl = entryEl.querySelector('.num-out');
                if (outEl) {
                  outEl.setAttribute('data-compact', r.outFormatted);
                  outEl.setAttribute('data-exact', r.outExact);
                  outEl.innerText = isExact ? r.outExact : r.outFormatted;
                }
                const totEl = entryEl.querySelector('.num-tot');
                if (totEl) {
                  totEl.setAttribute('data-compact', r.totalFormatted);
                  totEl.setAttribute('data-exact', r.totalExact);
                  totEl.innerText = isExact ? r.totalExact : r.totalFormatted;
                }
                const volEl = entryEl.querySelector('.row-vol-fill');
                if (volEl) volEl.style.width = Math.max(3, Math.min(100, Number(r.sharePct) || 4)) + '%';
                const detEl = entryEl.querySelector('.ledger-detail');
                if (detEl) {
                  detEl.innerHTML =
                    '<div class="det-chip"><span class="det-k">' + (isZh ? '输入' : 'Input') + '</span><span class="det-v">' + esc(r.inFormatted || '--') + '</span></div>'
                    + '<div class="det-chip"><span class="det-k">' + (isZh ? '缓存命中' : 'Cache hit') + '</span><span class="det-v">' + esc(r.cachedFormatted || '--') + ' <em>' + esc(r.cacheHitPct || '0%') + '</em></span></div>'
                    + '<div class="det-chip"><span class="det-k">' + (isZh ? '新增输入' : 'Fresh in') + '</span><span class="det-v">' + esc(r.freshFormatted || '--') + '</span></div>'
                    + '<div class="det-chip"><span class="det-k">' + (isZh ? '思考输出' : 'Thinking') + '</span><span class="det-v">' + esc(r.thoughtFormatted || '--') + '</span></div>'
                    + '<div class="det-chip"><span class="det-k">' + (isZh ? '模型调用' : 'Calls') + '</span><span class="det-v">' + (r.modelSteps || r.msgs || 0) + '</span></div>'
                    + '<div class="det-chip"><span class="det-k">' + (isZh ? '上下文' : 'Context') + '</span><span class="det-v">' + esc(r.contextFormatted || '--') + '</span></div>'
                    + (r.avgTps > 0 ? ('<div class="det-chip"><span class="det-k">' + (isZh ? '平均流速' : 'Avg TPS') + '</span><span class="det-v">' + r.avgTps + ' t/s</span></div>') : '');
                }
              }
              if (patchedAll) {
                if (ledgerSortKey !== 'mtime') applyLedgerSortDom();
              } else {
                lastLedgerStructSig = '';
              }
            }
            if (!canPatchInPlace || lastLedgerStructSig !== structSig) {
              lastLedgerStructSig = structSig;
              const colT = isZh ? '轮次' : 'Turns';
              const colO = isZh ? '输出' : 'Output';
              const colTot = isZh ? '总吞吐' : 'Total';
              const cpTip = isZh ? '点击复制完整会话 UUID' : 'Click to copy full session UUID';
              const noMatchMarkup = '<div class="ledger-nomatch" id="ledgerNoMatch" style="display:none;"><span>' + (isZh ? '没有匹配的会话记录' : 'No matching sessions') + '</span><button type="button" class="clear-filter-btn" data-action="clearFilter">' + (isZh ? '清空筛选' : 'Clear filter') + '</button></div>';
              const rowsHtml = tok.conversationsList.map(r => {
                const dotCls = r.isActive ? 'row-dot is-active' : 'row-dot';
                const tag = r.isActive ? ('<span class="row-tag">' + (isZh ? '当前' : 'Active') + '</span>') : '';
                const wsTip = isZh ? '点击按此工作区一键筛选会话' : 'Click to filter sessions by this workspace';
                const ws = r.workspace ? ('<button type="button" class="row-ws" data-action="filterWs" data-ws="' + esc(r.workspace) + '" title="' + wsTip + ' (' + esc(r.workspace) + ')">' + esc(r.workspace) + '</button>') : '';
                const outShow = isExact ? r.outExact : r.outFormatted;
                const totShow = isExact ? r.totalExact : r.totalFormatted;
                const share = Math.max(3, Math.min(100, Number(r.sharePct) || 4));
                const sKey = esc((r.cid + ' ' + (r.workspace || '')).toLowerCase());
                const dayStr = esc(Array.isArray(r.activeDays) ? r.activeDays.join(',') : '');
                const isExp = expandedCids.has(r.cid);
                const expCls = isExp ? ' is-expanded' : '';
                const detHtml = '<div class="ledger-drawer"><div class="ledger-drawer-inner"><div class="ledger-detail">'
                  + '<div class="det-chip"><span class="det-k">' + (isZh ? '输入' : 'Input') + '</span><span class="det-v">' + esc(r.inFormatted || '--') + '</span></div>'
                  + '<div class="det-chip"><span class="det-k">' + (isZh ? '缓存命中' : 'Cache hit') + '</span><span class="det-v">' + esc(r.cachedFormatted || '--') + ' <em>' + esc(r.cacheHitPct || '0%') + '</em></span></div>'
                  + '<div class="det-chip"><span class="det-k">' + (isZh ? '新增输入' : 'Fresh in') + '</span><span class="det-v">' + esc(r.freshFormatted || '--') + '</span></div>'
                  + '<div class="det-chip"><span class="det-k">' + (isZh ? '思考输出' : 'Thinking') + '</span><span class="det-v">' + esc(r.thoughtFormatted || '--') + '</span></div>'
                  + '<div class="det-chip"><span class="det-k">' + (isZh ? '模型调用' : 'Calls') + '</span><span class="det-v">' + (r.modelSteps || r.msgs || 0) + '</span></div>'
                  + '<div class="det-chip"><span class="det-k">' + (isZh ? '上下文' : 'Context') + '</span><span class="det-v">' + esc(r.contextFormatted || '--') + '</span></div>'
                  + (r.avgTps > 0 ? ('<div class="det-chip"><span class="det-k">' + (isZh ? '平均流速' : 'Avg TPS') + '</span><span class="det-v">' + r.avgTps + ' t/s</span></div>') : '')
                  + '</div></div></div>';
                return '<div class="ledger-entry' + (r.isActive ? ' is-current' : '') + expCls + '" data-cid="' + esc(r.cid) + '" data-search="' + sKey + '" data-days="' + dayStr + '" data-mtime="' + (r.mtime || 0) + '" data-turns="' + (r.msgs || 0) + '" data-out="' + (r.outNum || 0) + '" data-tot="' + (r.totalNum || 0) + '">'
                  + '<div class="ledger-row" role="button" tabindex="0" aria-expanded="' + (isExp ? 'true' : 'false') + '" data-action="toggleRow">'
                  + '<div class="ledger-id"><svg class="row-chev" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + CHEV_SVG + '</svg><span class="' + dotCls + '"></span>'
                  + '<button type="button" class="mono-copy-btn" data-action="copyCid" data-cid="' + esc(r.cid) + '" title="' + cpTip + ' (' + esc(r.cid) + ')">'
                  + '<span class="mono-id">' + esc(r.cidShort) + '</span>'
                  + '<svg class="copy-ico" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + COPY_SVG + '</svg></button>'
                  + tag + ws + '<span class="ledger-time">' + esc(r.timeStr) + '</span></div>'
                  + '<div class="ledger-nums"><span class="num-col num-turns" data-label="' + colT + '">' + r.msgs + '</span>'
                  + '<span class="num-col num-out token-val" data-label="' + colO + '" data-compact="' + esc(r.outFormatted) + '" data-exact="' + esc(r.outExact) + '">' + esc(outShow) + '</span>'
                  + '<span class="num-col num-tot-wrap" data-label="' + colTot + '"><span class="num-tot token-val" data-compact="' + esc(r.totalFormatted) + '" data-exact="' + esc(r.totalExact) + '">' + esc(totShow) + '</span>'
                  + '<span class="row-vol-track"><span class="row-vol-fill' + (r.isActive ? ' is-active' : '') + '" style="width:' + share + '%;"></span></span></span></div></div>'
                  + detHtml + '</div>';
              }).join('');
              bodyEl.innerHTML = (rowsHtml || ('<div class="ledger-empty">' + (isZh ? '暂未检测到本地会话记录' : 'No local sessions detected yet') + '</div>')) + noMatchMarkup;
              applyLedgerSortDom();
            }
          }
        }
        applyLedgerFilter();
      }

      if (Array.isArray(tok.workspaceSummary)) {
        latestWsSummary = tok.workspaceSummary.slice(0, 8);
        const wsSig = tok.workspaceSummary.map(w => w.workspace + ':' + w.sessions + ':' + w.totalNum + ':' + w.hasActive).join('|');
        if (wsSig !== lastWsSig) {
          lastWsSig = wsSig;
          const wsBody = document.getElementById('workspaceLedgerBody');
          if (wsBody) {
            const colT = isZh ? '轮次' : 'Turns';
            const colO = isZh ? '输出' : 'Output';
            const colTot = isZh ? '总吞吐' : 'Total';
            const wsHtml = tok.workspaceSummary.map(w => {
              const lbl = w.isUnassigned ? (isZh ? '未关联工作区' : 'Unassigned') : w.workspace;
              const actAttr = w.isUnassigned ? '' : ' data-action="jumpWs"';
              const dotCls = w.hasActive ? 'row-dot is-active' : 'row-dot';
              const share = Math.max(4, Math.min(100, Number(w.sharePct) || 4));
              const sessTxt = isZh ? (w.sessions + ' 会话') : (w.sessions + ' sess');
              const outShow = isExact ? w.outExact : w.outFormatted;
              const totShow = isExact ? w.totalExact : w.totalFormatted;
              return '<div class="ws-row' + (w.isUnassigned ? '' : ' is-clickable') + '" data-ws="' + esc(w.workspace) + '"' + actAttr + '>'
                + '<div class="ws-row-main"><span class="' + dotCls + '"></span><span class="ws-row-name">' + esc(lbl) + '</span><span class="ws-row-meta">' + esc(sessTxt) + ' · ' + esc(w.cacheHitPct) + ' KV</span></div>'
                + '<div class="ledger-nums"><span class="num-col" data-label="' + colT + '">' + w.turns + '</span>'
                + '<span class="num-col token-val" data-label="' + colO + '" data-compact="' + esc(w.outFormatted) + '" data-exact="' + esc(w.outExact) + '">' + esc(outShow) + '</span>'
                + '<span class="num-col num-tot-wrap" data-label="' + colTot + '"><span class="num-tot token-val" data-compact="' + esc(w.totalFormatted) + '" data-exact="' + esc(w.totalExact) + '">' + esc(totShow) + '</span>'
                + '<span class="row-vol-track"><span class="row-vol-fill' + (w.hasActive ? ' is-active' : '') + '" style="width:' + share + '%;"></span></span></span></div></div>';
            }).join('');
            wsBody.innerHTML = wsHtml || ('<div class="ledger-empty">' + (isZh ? '暂未检测到本地会话记录' : 'No local sessions detected yet') + '</div>');
          }
        }
        if (ledgerMode === 'workspaces') applyLedgerFilter();
      }

      if (Array.isArray(tok.dailyBurn) && tok.dailyBurn.length === 7) {
        latestDailyBurn = tok.dailyBurn;
        const bSig = tok.dailyBurn.map(d => d.dateKey + ':' + d.totalNum).join('|');
        if (bSig !== lastBurnSig) {
          lastBurnSig = bSig;
          const strip = document.getElementById('dailyBurnStrip');
          const barsEl = document.getElementById('dailyBurnBars');
          const rdEl = document.getElementById('burnReadout');
          const td = tok.dailyBurn.find(d => d.isToday) || { totalFormatted: '0' };
          const defTxt = (isZh ? '今日 ' : 'Today ') + td.totalFormatted;
          if (strip) strip.style.display = '';
          if (rdEl) { rdEl.setAttribute('data-default', defTxt); rdEl.innerText = defTxt; }
          if (barsEl) {
            barsEl.innerHTML = tok.dailyBurn.map(d => {
              const h = d.pctHeight > 0 ? d.pctHeight : 0;
              const cls = d.isToday ? 'burn-bar is-today' : (h > 0 ? 'burn-bar' : 'burn-bar is-zero');
              const tip = d.label + ' · ' + d.totalFormatted;
              const sel = selectedDay === d.dateKey;
              return '<button type="button" class="burn-col' + (sel ? ' is-selected' : '') + '" data-action="selectDay" data-day="' + esc(d.dateKey) + '" data-tip="' + esc(tip) + '" aria-pressed="' + (sel ? 'true' : 'false') + '" title="' + esc(tip) + '">'
                + '<div class="burn-track"><span class="' + cls + '" style="height:' + (h > 0 ? h : 8) + '%;"></span></div>'
                + '<span class="burn-day' + (d.isToday ? ' is-today' : '') + '">' + esc(d.label.slice(3)) + '</span></button>';
            }).join('');
          }
        }
        syncBurnSelectionUi();
      }
    }

    if (spd) {
      const isStreaming = Boolean(spd.isStreaming);
      const hasMeas = !isStreaming && Array.isArray(spd.recentStepTps) && spd.recentStepTps.length >= 2;
      const spdValEl = document.getElementById('heroSpeedVal');
      const spdBadgeEl = document.getElementById('heroSpeedBadge');
      const spdBadgeTxt = document.getElementById('heroSpeedBadgeTxt');
      const spdSubEl = document.getElementById('heroSpeedSub');
      const sparkSvg = document.getElementById('speedSparkSvg');
      const sparkLine = document.getElementById('speedSparkLine');
      const sparkArea = document.getElementById('speedSparkArea');
      const sparkDot = document.getElementById('speedSparkDot');
      const sparkHalo = document.getElementById('speedSparkHalo');
      const sparkPeak = document.getElementById('speedSparkPeak');
      if (spdValEl) {
        spdValEl.innerHTML = (isStreaming ? spd.currentTps : '0') + ' <span class="metric-unit">t/s</span>';
        spdValEl.style.color = isStreaming ? 'var(--c-gemini)' : 'var(--ink-primary)';
      }
      if (spdBadgeEl) {
        spdBadgeEl.className = isStreaming ? 'speed-badge is-streaming' : 'speed-badge';
      }
      if (spdBadgeTxt) {
        spdBadgeTxt.innerText = isStreaming ? (isZh ? '生成中' : 'Streaming') : (isZh ? '待机' : 'Idle');
      }
      if (spdSubEl) {
        if (!isStreaming && spd.lastStepTps > 0) {
          spdSubEl.innerText = isZh
            ? ('上步 ' + spd.lastStepTps + ' · 均速 ' + (spd.avgStepTps || spd.lastStepTps) + ' · 峰值 ' + spd.peakTps + ' t/s')
            : ('Last ' + spd.lastStepTps + ' · Avg ' + (spd.avgStepTps || spd.lastStepTps) + ' · Peak ' + spd.peakTps + ' t/s');
        } else {
          spdSubEl.innerText = (isZh ? '峰值 ' : 'Peak ') + spd.peakTps + ' t/s · ' + (isZh ? '延迟 ' : '') + spd.latencyMs + (isZh ? 'ms' : 'ms IPC');
        }
      }
      if (sparkSvg && sparkLine && sparkArea) {
        const pts = calcSparkPoints(isStreaming ? spd.history : (hasMeas ? spd.recentStepTps : spd.history));
        sparkCoordsCache = pts.coords;
        sparkRawValues = pts.rawValues;
        sparkDefaultPeak = pts.peakLabel;
        sparkSvg.className = isStreaming ? 'spark-svg' : (hasMeas ? 'spark-svg is-measured-idle' : 'spark-svg is-idle');
        sparkLine.setAttribute('d', pts.line);
        sparkArea.setAttribute('d', pts.area);
        if (sparkPeak) sparkPeak.textContent = pts.peakLabel;
        if (sparkDot) {
          sparkDot.setAttribute('cx', pts.lastX);
          sparkDot.setAttribute('cy', pts.lastY);
        }
        if (sparkHalo) {
          sparkHalo.setAttribute('cx', pts.lastX);
          sparkHalo.setAttribute('cy', pts.lastY);
        }
      }
    }

    if (qta && qta.gemini && qta.claude) {
      renderDiagnosticBanner(qta);
      const liveBadge = document.getElementById('liveBadge');
      if (liveBadge) {
        liveBadge.className = qta.isLive ? 'live-indicator' : 'live-indicator is-cached';
        liveBadge.innerHTML = '<span class="live-dot"></span>' + (qta.isLive ? (isZh ? '实时同频' : 'Live Sync') : (isZh ? '缓存模式' : 'Cached'));
      }
      const dsPill = document.getElementById('dataSourcePill');
      if (dsPill) {
        dsPill.innerText = qta.dataSource === 'agy-cli'
          ? (isZh ? 'agy CLI 直连' : 'agy CLI')
          : (qta.isLive ? (isZh ? '127.0.0.1 回环' : 'Loopback IPC') : (isZh ? '本地缓存' : 'Local Cache'));
      }

      const pickStroke = (pct, brand) => pct < critThr ? 'var(--c-crit)' : (pct < warnThr ? 'var(--c-warn)' : brand);
      const pickFillCls = (pct, brandKey) => pct < critThr ? 'fill-crit' : (pct < warnThr ? 'fill-warn' : 'fill-' + brandKey);
      const pickPoolTone = (wPct, fPct, fLocked, unavail) => {
        if (unavail) return { tone: 'muted', label: isZh ? '未包含' : 'Not in plan' };
        if (wPct <= 0 || (!fLocked && fPct <= 0)) return { tone: 'zero', label: isZh ? '已耗尽' : 'Exhausted' };
        const eff = fLocked ? wPct : Math.min(wPct, fPct);
        if (eff < critThr) return { tone: 'crit', label: isZh ? '偏低' : 'Low' };
        if (eff < warnThr) return { tone: 'warn', label: isZh ? '注意' : 'Watch' };
        return { tone: 'ok', label: isZh ? '充裕' : 'Optimal' };
      };
      const syncPool = (prefix, pool, models, maxShow, brandVar, brandKey, cardCls) => {
        const unavail = Boolean(pool.unavailable);
        const wPct = pool.weeklyPercent !== null ? pool.weeklyPercent : 0;
        const fPct = pool.fiveHourPercent !== null ? pool.fiveHourPercent : 0;
        const fLocked = Boolean(pool.fiveHourDisabled || unavail);
        const st = pickPoolTone(wPct, fPct, fLocked, unavail);

        const card = document.getElementById(prefix + 'QuotaCard');
        if (card) card.className = 'quota-card ' + cardCls + (st.tone === 'zero' ? ' is-exhausted' : '');

        const pill = document.getElementById(prefix + 'StatusPill');
        if (pill) {
          pill.className = 'status-pill tone-' + st.tone;
          pill.innerHTML = '<span class="status-dot"></span>' + st.label;
        }

        const wCol = (unavail || wPct <= 0) ? 'transparent' : pickStroke(wPct, brandVar);
        const wFillCls = unavail ? '' : pickFillCls(wPct, brandKey);
        const fFillCls = fLocked ? '' : pickFillCls(fPct, brandKey);

        const wVal = document.getElementById(prefix + 'WeekVal');
        const wBar = document.getElementById(prefix + 'WeekBar');
        const wRing = document.getElementById(prefix + 'WeekRing');
        const paceTick = document.getElementById(prefix + 'PaceTick');
        const paceChip = document.getElementById(prefix + 'PaceChip');
        const etaChip = document.getElementById(prefix + 'EtaChip');
        const fPaceTick = document.getElementById(prefix + '5hPaceTick');
        const fItem = document.getElementById(prefix + '5hItem');
        const fIco = document.getElementById(prefix + '5hIco');
        const fVal = document.getElementById(prefix + '5hVal');
        const fBar = document.getElementById(prefix + '5hBar');
        const fTrack = document.getElementById(prefix + '5hTrack');
        const wRst = document.getElementById(prefix + 'WeekReset');
        const fRst = document.getElementById(prefix + '5hReset');

        if (wVal) {
          wVal.innerText = unavail ? '--' : (pool.weeklyPercent !== null ? pool.weeklyPercent + '%' : '--');
          wVal.className = 'window-pct is-primary' + (!unavail && wPct <= 0 ? ' is-zero' : (unavail ? ' is-paused' : ''));
        }
        if (wBar) {
          wBar.className = 'bar-fill ' + wFillCls;
          wBar.style.setProperty('--fill', (unavail ? 0 : wPct) + '%');
        }
        if (wRing) { wRing.setAttribute('stroke', wCol); wRing.setAttribute('stroke-dashoffset', computeOffset(unavail ? 0 : wPct, WEEK_CIRC)); }
        const dialLbl = document.getElementById(prefix + 'WeekDialLbl');
        if (dialLbl) {
          dialLbl.innerText = unavail ? '—' : (wPct <= 0 ? '0' : '7D');
          dialLbl.className = 'ring-center' + (!unavail && wPct <= 0 ? ' is-zero' : '');
        }
        const p = typeof pool.weeklyTimeRemPct === 'number' ? pool.weeklyTimeRemPct : null;
        if (paceTick) {
          if (!unavail && p !== null && p > 1 && p < 99) {
            paceTick.style.left = p + '%';
            paceTick.style.display = '';
          } else {
            paceTick.style.display = 'none';
          }
        }
        if (paceChip) {
          if (!unavail && wPct > 0 && p !== null && p > 1 && p < 99) {
            const delta = wPct - p;
            if (delta >= 8) {
              paceChip.className = 'pace-chip pace-ahead';
              paceChip.innerText = isZh ? ('+' + delta + '% 领先') : ('+' + delta + '% ahead');
            } else if (delta <= -8) {
              paceChip.className = 'pace-chip pace-fast';
              paceChip.innerText = isZh ? (delta + '% 偏快') : (delta + '% burn');
            } else {
              paceChip.className = 'pace-chip pace-even';
              paceChip.innerText = isZh ? '节奏均衡' : 'On pace';
            }
            paceChip.style.display = '';
          } else {
            paceChip.style.display = 'none';
          }
        }
        if (etaChip) {
          const eta = pool.depletionEta;
          if (!unavail && eta && (eta.status === 'depleting' || eta.status === 'safe')) {
            const txt = isZh ? eta.textZh : eta.textEn;
            const cls = eta.status === 'safe'
              ? 'eta-chip eta-safe'
              : ((eta.etaHours !== null && eta.etaHours < 24) ? 'eta-chip eta-urgent' : 'eta-chip eta-depleting');
            etaChip.className = cls;
            etaChip.innerText = txt;
            if (typeof eta.burnPerDay === 'number' && eta.burnPerDay > 0) {
              etaChip.title = isZh ? ('当前估算消耗速率约 ' + eta.burnPerDay + '%/天') : ('Estimated burn rate ~' + eta.burnPerDay + '%/day');
            }
            etaChip.style.display = txt ? '' : 'none';
          } else {
            etaChip.style.display = 'none';
          }
        }
        if (fPaceTick) {
          const fp = typeof pool.fiveHourTimeRemPct === 'number' ? pool.fiveHourTimeRemPct : null;
          if (!fLocked && fp !== null && fp > 1 && fp < 99) {
            fPaceTick.style.left = fp + '%';
            fPaceTick.style.display = '';
          } else {
            fPaceTick.style.display = 'none';
          }
        }

        if (fItem) fItem.className = 'window-item sprint-bay' + (fLocked ? ' is-locked' : '');
        if (fIco) fIco.innerHTML = fLocked ? LOCK_SVG : BOLT_SVG;
        if (fVal) {
          fVal.innerText = unavail ? '--' : (fLocked ? (isZh ? '暂停' : 'Paused') : (pool.fiveHourPercent !== null ? pool.fiveHourPercent + '%' : '--'));
          fVal.className = 'window-pct is-secondary' + (fLocked ? ' is-paused' : '');
        }
        if (fTrack) fTrack.className = 'bar-track is-secondary-bar' + (fLocked ? ' is-locked-bar' : '');
        if (fBar) {
          fBar.className = 'bar-fill ' + fFillCls;
          fBar.style.setProperty('--fill', (fLocked ? 0 : fPct) + '%');
        }

        if (wRst) {
          const wBase = isZh ? pool.weeklyResetTimeZh : pool.weeklyResetTimeEn;
          wRst.innerText = pool.weeklyResetClock ? (wBase + ' · ' + pool.weeklyResetClock) : wBase;
        }
        if (fRst) {
          if (unavail) {
            fRst.innerText = isZh ? '需升级付费订阅' : 'Requires eligible plan';
            fRst.className = 'window-reset is-locked-txt';
          } else if (fLocked) {
            fRst.innerText = isZh ? '受周限额锁定' : 'Locked by weekly limit';
            fRst.className = 'window-reset is-locked-txt';
          } else {
            const fBase = isZh ? pool.fiveHourResetTimeZh : pool.fiveHourResetTimeEn;
            fRst.innerText = (fPct < 100 && pool.fiveHourResetClock) ? (fBase + ' · ' + pool.fiveHourResetClock) : fBase;
            fRst.className = fPct >= 100 ? 'window-reset is-full' : 'window-reset';
          }
        }

        const subEl = document.getElementById(prefix === 'g' ? 'geminiModelsSub' : 'claudeModelsSub');
        if (subEl && Array.isArray(models) && models.length > 0) {
          const bPrefix = prefix === 'g' ? 'Gemini' : 'Claude';
          const hasThink = prefix === 'c' && models.some(m => /thinking/i.test(m));
          subEl.title = models.join(' · ');
          subEl.innerHTML = models.slice(0, maxShow).map((m, idx) => '<span class="model-chip" title="' + esc(m) + '">' + esc(compactChip(m, bPrefix, idx)) + '</span>').join('')
            + (hasThink ? '<span class="model-chip is-meta">Thinking</span>' : '');
        }
      };

      syncPool('g', qta.gemini, qta.geminiModels, 5, 'var(--c-gemini)', 'gemini', 'card-gemini');
      syncPool('c', qta.claude, qta.claudeModels, 3, 'var(--c-claude)', 'claude', 'card-claude');

      const syncFooter = document.getElementById('liveSyncFooter');
      if (syncFooter) {
        syncFooter.innerText = (isZh ? '最后同步: ' : 'Last sync: ') + (qta.lastSyncTime || '--:--:--');
      }
    }
  });
}

function getDashboardClientScript() {
  return '(' + cockpitClientMain.toString() + ')();';
}

module.exports = {
  cockpitClientMain,
  getDashboardClientScript
};
