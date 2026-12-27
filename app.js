/*
 * Chinese Poker (十三支) Application Controller.
 * Zero external dependencies. Supports Solo / Pass & Play / Online P2P
 * (Mental Poker SRA dealing + SHA-256 Commit-Reveal simultaneous locking),
 * instant foul prevention, tap/swap/drag 3-5-5 arrangement, "◎ Eval",
 * Undo/Forward with human-consent rule, 10 puzzles, record save/load, 18 locales.
 * MIT License (c) 2026 TaiOne.
 */
(function () {
  'use strict';

  const PC = window.PokerCards;
  const MP = window.MentalPoker;
  const C = window.ChinesePokerCore;
  const AI = window.ChinesePokerAI;
  const P2P = window.ChinesePokerP2P || null;

  const STORE_KEY = 'chinese-poker:state:v1';
  const SCHEMA_VERSION = 1;

  function safeReadStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== SCHEMA_VERSION) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function safeWriteStore(obj) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(Object.assign({ schemaVersion: SCHEMA_VERSION }, obj)));
    } catch { /* ignore quota or private mode */ }
  }

  const persisted = safeReadStore() || {};

  const state = {
    langPref: persisted.langPref || 'auto',
    lang: 'en',
    felt: persisted.felt || 'pine',
    shellTheme: persisted.shellTheme || 'warm',
    shellCustomColor: persisted.shellCustomColor || '#e6dfd3',
    sideWidth: Number(persisted.sideWidth) || 336,
    fourColor: Boolean(persisted.fourColor),
    mode: 'solo',                  // 'solo' | 'local' | 'p2p' | 'puzzle'
    rules: C.normalizeRules(persisted.rules || C.RULE_PRESETS.taiwan),
    seats: [
      { kind: 'human', level: 4, nameKey: 'you' },
      { kind: 'ai', level: 4, nameKey: 'west' },
      { kind: 'ai', level: 4, nameKey: 'north' },
      { kind: 'ai', level: 4, nameKey: 'east' }
    ],
    globalLevel: Number(persisted.globalLevel) || 4,
    assistPolicy: 'all',           // 'off' | 'all' | 'seat0'
    evalOpen: false,
    mobileTab: 'table',            // 'table' | 'record' | 'eval'
    sideTab: 'record',             // 'record' | 'eval'
    sortMode: 'rank',              // 'rank' | 'suit'
    soloScores: Array.isArray(persisted.soloScores) && persisted.soloScores.length === 4 ? persisted.soloScores.slice() : [0, 0, 0, 0],
    multiScores: Array.isArray(persisted.multiScores) && persisted.multiScores.length === 4 ? persisted.multiScores.slice() : [0, 0, 0, 0],
    roundHistory: [],              // list of round summaries
    // Active round
    roundNum: 1,
    roundId: 'r1',
    phase: 'arranging',            // 'arranging' | 'ended'
    initialHands: [[], [], [], []],
    drafts: [
      { front: [], middle: [], back: [], special: null },
      { front: [], middle: [], back: [], special: null },
      { front: [], middle: [], back: [], special: null },
      { front: [], middle: [], back: [], special: null }
    ],
    activeSeat: 0,                 // active arranging human seat (local pass & play)
    targetLane: 'front',           // 'front' | 'middle' | 'back'
    swapPick: null,                // { loc: 'tray'|'front'|'middle'|'back', card: id }
    committedSettings: [null, null, null, null],
    commitHashes: [null, null, null, null],
    commitSalts: [null, null, null, null],
    cryptoProof: null,
    cryptoVerified: false,
    settlement: null,
    showdownStep: 'all',           // 'all' | 0 | 1 | 2
    showdownHidden: false,
    puzzleId: null,
    undoStack: [],
    redoStack: [],
    lastEval: null,
    lastEvalKey: '',
    evalBaseCache: null,
    evalBaseKey: '',
    curtainPendingSeat: null,
    // P2P runtime
    p2p: null,
    roomCode: '',
    isHost: false,
    mySeat: 0,
    isSpectator: false,
    transportMode: 'webrtc',
    peerSeatMap: {},
    peerTokens: {},
    reconnectTimers: {},
    controllerEpoch: 0,
    seq: 0,
    lastSyncSeq: -1,
    seenReqIds: []
  };

  function tr(key, vars) {
    const dict = window.messages[state.lang] || window.messages.en;
    let text = dict[key] !== undefined ? dict[key] : (window.messages.en[key] !== undefined ? window.messages.en[key] : '');
    if (vars) {
      for (const [k, v] of Object.entries(vars)) text = text.replaceAll('{' + k + '}', String(v));
    }
    return text;
  }

  function $(id) { return document.getElementById(id); }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('appToast');
    if (!el) return;
    el.textContent = msg;
    try {
      if (!el.matches(':popover-open')) el.showPopover();
    } catch { /* fallback */ }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      try { if (el.matches(':popover-open')) el.hidePopover(); } catch { /* ignore */ }
    }, 1850);
  }

  function persist() {
    safeWriteStore({
      langPref: state.langPref,
      felt: state.felt,
      shellTheme: state.shellTheme,
      shellCustomColor: state.shellCustomColor,
      sideWidth: state.sideWidth,
      fourColor: state.fourColor,
      rules: state.rules,
      globalLevel: state.globalLevel,
      soloScores: state.soloScores,
      multiScores: state.multiScores
    });
  }

  function activeScores() {
    return (state.mode === 'solo' || state.mode === 'puzzle') ? state.soloScores : state.multiScores;
  }

  function isHumanTurnSeat(seatIdx) {
    return state.seats[seatIdx] && state.seats[seatIdx].kind === 'human';
  }

  function canUseEvalForSeat(seatIdx) {
    if (state.isSpectator) return false;
    if (state.mode === 'solo' || state.mode === 'puzzle') return true;
    if (state.assistPolicy === 'off') return false;
    if (state.assistPolicy === 'seat0') return seatIdx === 0;
    return true;
  }

  function cloneDrafts(d) {
    return d.map(x => ({
      front: x.front.slice(),
      middle: x.middle.slice(),
      back: x.back.slice(),
      special: x.special || null
    }));
  }

  function cloneSnapshot() {
    return {
      phase: state.phase,
      activeSeat: state.activeSeat,
      targetLane: state.targetLane,
      drafts: cloneDrafts(state.drafts),
      committedSettings: state.committedSettings.map(s => s ? {
        front: s.front.slice(), middle: s.middle.slice(), back: s.back.slice(), special: s.special || null
      } : null),
      commitHashes: state.commitHashes.slice(),
      commitSalts: state.commitSalts.slice(),
      cryptoProof: state.cryptoProof,
      cryptoVerified: state.cryptoVerified,
      settlement: state.settlement,
      showdownStep: state.showdownStep,
      showdownHidden: state.showdownHidden,
      roundNum: state.roundNum,
      roundHistory: state.roundHistory.slice(),
      scoresCopy: activeScores().slice()
    };
  }

  function restoreSnapshot(snap) {
    state.phase = snap.phase;
    state.activeSeat = snap.activeSeat;
    state.targetLane = snap.targetLane || 'front';
    state.drafts = cloneDrafts(snap.drafts);
    state.committedSettings = snap.committedSettings.map(s => s ? {
      front: s.front.slice(), middle: s.middle.slice(), back: s.back.slice(), special: s.special || null
    } : null);
    if (Array.isArray(snap.commitHashes)) state.commitHashes = snap.commitHashes.slice();
    if (Array.isArray(snap.commitSalts)) state.commitSalts = snap.commitSalts.slice();
    if ('cryptoProof' in snap) state.cryptoProof = snap.cryptoProof;
    if ('cryptoVerified' in snap) state.cryptoVerified = Boolean(snap.cryptoVerified);
    state.settlement = snap.settlement;
    if ('showdownStep' in snap) state.showdownStep = snap.showdownStep;
    if ('showdownHidden' in snap) state.showdownHidden = Boolean(snap.showdownHidden);
    if (typeof snap.roundNum === 'number') state.roundNum = snap.roundNum;
    if (Array.isArray(snap.roundHistory)) state.roundHistory = snap.roundHistory.slice();
    state.swapPick = null;
    if (snap.scoresCopy) {
      const arr = activeScores();
      for (let i = 0; i < 4; i++) arr[i] = snap.scoresCopy[i];
      persist();
    }
    state.lastEvalKey = '';
    renderAll();
  }

  function pushUndo() {
    state.undoStack.push(cloneSnapshot());
    if (state.undoStack.length > 60) state.undoStack.shift();
    state.redoStack = [];
  }

  // --- Language & Appearance ---
  function resolveLanguage() {
    const params = new URLSearchParams(location.search);
    const urlLang = params.get('lang');
    if (urlLang && window.messages[urlLang]) return urlLang;
    if (state.langPref && state.langPref !== 'auto' && window.messages[state.langPref]) return state.langPref;
    return window.detectLanguage(navigator.languages || [], navigator.language || 'en');
  }

  function applyLanguage(lang) {
    state.lang = window.messages[lang] ? lang : 'en';
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
    document.title = tr('appTitle');
    // Populate text bindings
    document.querySelectorAll('[data-text]').forEach(el => {
      const key = el.getAttribute('data-text');
      if (key === 'helpSections') return;
      const val = tr(key);
      if (el.tagName === 'P' && val.includes('**')) {
        el.innerHTML = val.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      } else {
        el.textContent = val;
      }
    });
    const shareBtn = $('shareBtn'); if (shareBtn) { shareBtn.title = tr('share'); shareBtn.setAttribute('aria-label', tr('share')); }
    const helpBtn = $('help'); if (helpBtn) { helpBtn.title = tr('help'); helpBtn.setAttribute('aria-label', tr('help')); }
    const resCloseBtn = $('resultCloseBtn'); if (resCloseBtn) { resCloseBtn.title = tr('close'); resCloseBtn.setAttribute('aria-label', tr('close')); }
    const sortBtn = $('sortBtn'); if (sortBtn) sortBtn.textContent = state.sortMode === 'rank' ? tr('sortRank') : tr('sortSuit');
    const swatchKeys = { warm: 'shellWarm', parchment: 'shellParchment', moss: 'shellMoss', stone: 'shellStone', pineDark: 'shellPineDark', walnut: 'shellWalnut' };
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const label = tr(swatchKeys[btn.dataset.swatch] || 'shellWarm');
      if (label) { btn.setAttribute('aria-label', label); btn.title = label; }
    });
    const shellGrp = $('helpShellSwatches'); if (shellGrp) shellGrp.setAttribute('aria-label', tr('shellTheme'));
    const customLabel = $('helpShellColor')?.closest('.shell-swatch-custom'); if (customLabel) customLabel.title = tr('shellCustom');
    const customInp = $('helpShellColor'); if (customInp) customInp.setAttribute('aria-label', tr('shellCustom'));
    renderRuleTag();
    renderAll();
  }

  const SHELL_PRESETS = {
    warm: { tone: 'light', bg: '#f4f1e8' },
    parchment: { tone: 'light', bg: '#ded8ca' },
    moss: { tone: 'light', bg: '#d1ddd5' },
    stone: { tone: 'light', bg: '#d7dcd9' },
    pineDark: { tone: 'dark', bg: '#17211d' },
    walnut: { tone: 'dark', bg: '#1e1b18' }
  };
  const SHELL_CUSTOM_VARS = ['--bg', '--surface', '--surface-2', '--line', '--ink', '--muted', '--accent', '--accent-ink', '--danger'];
  function parseHexColor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('');
  }
  function mixRgb(a, b, r) { return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r, a[2] + (b[2] - a[2]) * r]; }
  function relLum(rgb) {
    const f = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  function contrastRatio(a, b) {
    const l1 = relLum(a), l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function applyShellTheme() {
    const root = document.documentElement;
    const theme = state.shellTheme || 'warm';
    const customHex = parseHexColor(state.shellCustomColor) ? state.shellCustomColor : '#e6dfd3';
    for (const v of SHELL_CUSTOM_VARS) root.style.removeProperty(v);
    let metaBg = '#f4f1e8';
    if (theme === 'custom') {
      const bg = parseHexColor(customHex);
      const isDark = relLum(bg) < 0.25;
      const white = [255, 255, 255], black = [0, 0, 0];
      const surface = isDark ? mixRgb(bg, white, 0.065) : mixRgb(bg, white, relLum(bg) > 0.78 ? 0.55 : 0.28);
      const surface2 = isDark ? mixRgb(bg, white, 0.13) : mixRgb(bg, black, 0.075);
      const line = isDark ? mixRgb(bg, white, 0.26) : mixRgb(bg, black, 0.18);
      let ink = isDark ? [237, 244, 240] : [22, 24, 21];
      if (contrastRatio(ink, bg) < 7 || contrastRatio(ink, surface) < 7) {
        ink = contrastRatio(white, bg) >= contrastRatio(black, bg) ? white : black;
      }
      const tone = relLum(ink) > 0.5 ? 'dark' : 'light';
      let muted = mixRgb(ink, surface, 0.28);
      if (contrastRatio(muted, surface) < 4.8) muted = mixRgb(ink, surface, 0.16);
      root.dataset.shell = 'custom';
      root.dataset.themeTone = tone;
      root.style.setProperty('--bg', rgbToHex(bg));
      root.style.setProperty('--surface', rgbToHex(surface));
      root.style.setProperty('--surface-2', rgbToHex(surface2));
      root.style.setProperty('--line', rgbToHex(line));
      root.style.setProperty('--ink', rgbToHex(ink));
      root.style.setProperty('--muted', rgbToHex(muted));
      root.style.setProperty('--accent', tone === 'dark' ? '#83d4ad' : '#254a3c');
      root.style.setProperty('--accent-ink', tone === 'dark' ? '#102019' : '#f7f9f8');
      root.style.setProperty('--danger', tone === 'dark' ? '#ff8a80' : '#a8261c');
      metaBg = rgbToHex(bg);
    } else {
      const preset = SHELL_PRESETS[theme] || SHELL_PRESETS.warm;
      root.dataset.shell = SHELL_PRESETS[theme] ? theme : 'warm';
      root.dataset.themeTone = preset.tone;
      metaBg = preset.bg;
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', metaBg);
    const activeKey = theme === 'custom' ? 'custom' : (SHELL_PRESETS[theme] ? theme : 'warm');
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const on = btn.dataset.swatch === activeKey;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', String(on));
    });
    const cw = $('helpShellColor')?.closest('.shell-swatch-custom'); if (cw) cw.classList.toggle('active', activeKey === 'custom');
    const ci = $('helpShellColor'); if (ci) ci.value = customHex;
  }
  function panelSuitColor(suit) {
    if (state.fourColor) return ['var(--suit-club)', 'var(--suit-diamond)', 'var(--suit-red)', 'var(--suit-black)'][suit];
    return suit === 1 || suit === 2 ? 'var(--suit-red)' : 'var(--suit-black)';
  }
  function clampSideWidth(w) {
    const maxW = Math.min(640, Math.max(300, Math.floor((window.innerWidth || 1280) * 0.5)));
    return Math.max(300, Math.min(maxW, Math.round(Number(w) || 336)));
  }
  function applySideWidth(w) {
    const clamped = clampSideWidth(w);
    state.sideWidth = clamped;
    document.documentElement.style.setProperty('--side-w', clamped + 'px');
    const res = $('sideResizer');
    if (res) {
      const maxW = Math.min(640, Math.max(300, Math.floor((window.innerWidth || 1280) * 0.5)));
      res.setAttribute('aria-valuemax', String(maxW));
      res.setAttribute('aria-valuenow', String(clamped));
    }
  }
  function applyAppearance() {
    document.documentElement.setAttribute('data-felt', state.felt);
    const s2 = $('helpFeltSelect');
    if (s2) s2.value = state.felt;
    const c2 = $('helpFourColor');
    if (c2) c2.checked = state.fourColor;
    applyShellTheme();
    applySideWidth(state.sideWidth);
  }

  function initSelects() {
    const langSel = $('language');
    if (langSel) {
      langSel.replaceChildren();
      const autoOpt = document.createElement('option');
      autoOpt.value = 'auto';
      autoOpt.textContent = window.LANG_NAMES.auto;
      langSel.appendChild(autoOpt);
      for (const code of Object.keys(window.messages)) {
        const opt = document.createElement('option');
        opt.value = code;
        opt.textContent = window.LANG_NAMES[code] || code;
        langSel.appendChild(opt);
      }
      langSel.value = state.langPref;
      langSel.onchange = () => {
        state.langPref = langSel.value;
        persist();
        applyLanguage(resolveLanguage());
      };
    }

    const lvSel = $('levelSelect');
    if (lvSel) {
      lvSel.replaceChildren();
      for (let i = 1; i <= 6; i++) {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = 'Lv.' + i;
        lvSel.appendChild(opt);
      }
      lvSel.value = String(state.globalLevel);
      lvSel.onchange = () => {
        state.globalLevel = Number(lvSel.value) || 4;
        for (const s of state.seats) if (s.kind === 'ai') s.level = state.globalLevel;
        persist();
        renderSeats();
        if (state.evalOpen) refreshEval();
      };
    }
  }

  function renderRuleTag() {
    const tag = $('ruleTag');
    if (!tag) return;
    const presetMap = { taiwan: 'presetTaiwan', standard: 'presetStandard', hk: 'presetHK', casual: 'presetCasual' };
    const pName = tr(presetMap[state.rules.preset] || 'presetTaiwan');
    const extras = [];
    if (state.rules.shootRule === 'double') extras.push('×2');
    else if (state.rules.shootRule === 'bonus3') extras.push('+3');
    if (state.rules.a2345Rule !== 'min') extras.push('A2345↑');
    tag.textContent = pName + (extras.length ? ' · ' + extras.join(' ') : '');
  }

  // --- Draft & Arrangement Helpers ---
  function currentViewSeat() {
    if (state.isSpectator) return 0;
    if (state.mode === 'p2p') return state.mySeat;
    if (state.mode === 'local') return state.activeSeat;
    return 0;
  }

  function getUnplaced(seatIdx) {
    const draft = state.drafts[seatIdx];
    const placed = new Set(draft.front.concat(draft.middle, draft.back));
    const list = state.initialHands[seatIdx].filter(c => !placed.has(c));
    return state.sortMode === 'suit' ? C.sortBySuit(list) : C.sortByRank(list);
  }

  function pickNextTargetLane(draft) {
    if (draft.front.length < 3) return 'front';
    if (draft.middle.length < 5) return 'middle';
    if (draft.back.length < 5) return 'back';
    return state.targetLane;
  }

  function laneCapacity(lane) { return lane === 'front' ? 3 : 5; }

  function placeCardIntoLane(card, lane) {
    const seat = currentViewSeat();
    if (state.phase !== 'arranging' || state.isSpectator || state.committedSettings[seat]) return;
    const draft = state.drafts[seat];
    if (draft[lane].length >= laneCapacity(lane)) return;
    pushUndo();
    draft.special = null;
    for (const l of ['front', 'middle', 'back']) {
      draft[l] = draft[l].filter(c => c !== card);
    }
    draft[lane].push(card);
    // Keep staying on the user's chosen lane until it is full, then advance
    state.targetLane = draft[lane].length < laneCapacity(lane) ? lane : pickNextTargetLane(draft);
    state.swapPick = null;
    state.lastEvalKey = '';
    renderAll();
  }

  function removeCardToTray(card, lane) {
    const seat = currentViewSeat();
    if (state.phase !== 'arranging' || state.isSpectator || state.committedSettings[seat]) return;
    const draft = state.drafts[seat];
    pushUndo();
    draft.special = null;
    draft[lane] = draft[lane].filter(c => c !== card);
    state.targetLane = lane;
    state.swapPick = null;
    state.lastEvalKey = '';
    renderAll();
  }

  function swapCards(a, b) {
    const seat = currentViewSeat();
    if (state.phase !== 'arranging' || state.isSpectator || state.committedSettings[seat]) return;
    const draft = state.drafts[seat];
    if (a.card === b.card) { state.swapPick = null; renderAll(); return; }
    pushUndo();
    draft.special = null;

    if (a.loc !== 'tray' && b.loc !== 'tray') {
      const iA = draft[a.loc].indexOf(a.card);
      const iB = draft[b.loc].indexOf(b.card);
      if (iA >= 0 && iB >= 0) {
        draft[a.loc][iA] = b.card;
        draft[b.loc][iB] = a.card;
      }
    } else if (a.loc === 'tray' && b.loc !== 'tray') {
      const iB = draft[b.loc].indexOf(b.card);
      if (iB >= 0) draft[b.loc][iB] = a.card;
    } else if (a.loc !== 'tray' && b.loc === 'tray') {
      const iA = draft[a.loc].indexOf(a.card);
      if (iA >= 0) draft[a.loc][iA] = b.card;
    }
    state.swapPick = null;
    state.lastEvalKey = '';
    renderAll();
  }

  function applySettingToDraft(seatIdx, setting) {
    const draft = state.drafts[seatIdx];
    pushUndo();
    if (setting.special) {
      draft.front = []; draft.middle = []; draft.back = []; draft.special = setting.special;
    } else {
      draft.front = setting.front.slice();
      draft.middle = setting.middle.slice();
      draft.back = setting.back.slice();
      draft.special = null;
    }
    state.swapPick = null;
    state.lastEvalKey = '';
    renderAll();
  }

  // --- Round Lifecycle & Mental Poker SRA + Commit-Reveal ---
  function clearReconnectTimers() {
    for (const k of Object.keys(state.reconnectTimers)) {
      clearTimeout(state.reconnectTimers[k]);
      delete state.reconnectTimers[k];
    }
  }

  function cleanup(opts) {
    const o = opts || {};
    clearReconnectTimers();
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    undoConsentCallback = null;
    state.controllerEpoch++;
    state.lastSyncSeq = -1;
    if (o.closeP2P !== false && state.p2p) {
      try { state.p2p.close(); } catch { /* ignore */ }
      state.p2p = null;
    }
  }

  function resetRemoteSeatsToAi() {
    for (const s of state.seats) {
      if (s.kind === 'remote') s.kind = 'ai';
    }
  }

  function nextSyncSeq() {
    state.seq += 1;
    return state.seq;
  }

  function acceptSyncSeq(msg) {
    if (!msg || typeof msg.seq !== 'number') return true;
    if (msg.seq <= state.lastSyncSeq) return false;
    state.lastSyncSeq = msg.seq;
    return true;
  }

  function startNewRound(opts) {
    if (state.mode === 'p2p' && !state.isHost) {
      showToast(tr('modeP2P'));
      return;
    }
    const o = opts || {};
    state.phase = 'arranging';
    state.settlement = null;
    state.showdownStep = 'all';
    state.showdownHidden = false;
    state.commitHashes = [null, null, null, null];
    state.commitSalts = [null, null, null, null];
    state.committedSettings = [null, null, null, null];
    state.cryptoProof = null;
    state.cryptoVerified = false;
    state.swapPick = null;
    state.targetLane = 'front';
    state.undoStack = [];
    state.redoStack = [];
    state.seenReqIds = [];
    state.lastEval = null;
    state.lastEvalKey = '';
    state.evalBaseCache = null;
    state.evalBaseKey = '';
    state.roundId = 'r' + state.roundNum + '-' + Date.now().toString(36).slice(-4);
    if (!o.keepPuzzle) state.puzzleId = null;

    if (o.hands) {
      state.initialHands = o.hands.map(h => h.slice());
    } else if (state.mode === 'puzzle' && state.puzzleId) {
      state.initialHands = C.dealPuzzleHands(state.puzzleId, C.createRng(Date.now()));
    } else if (state.mode === 'p2p' && state.isHost) {
      // Zero-trust Mental Poker commutative SRA shuffle for 4 seats
      const mpRound = MP.runFullProtocol(['s0', 's1', 's2', 's3'], { deckSize: 52, handSize: 13 });
      const dealt = mpRound.dealHands();
      state.initialHands = [
        C.sortByRank(dealt.s0),
        C.sortByRank(dealt.s1),
        C.sortByRank(dealt.s2),
        C.sortByRank(dealt.s3)
      ];
      state.cryptoProof = mpRound.buildProofBundle();
      state.cryptoVerified = MP.verifyProofBundle(state.cryptoProof).ok;
    } else {
      state.initialHands = C.dealFourHands();
    }

    state.drafts = [0, 1, 2, 3].map(() => ({ front: [], middle: [], back: [], special: null }));
    state.activeSeat = state.mode === 'local' ? firstHumanSeat() : (state.mode === 'p2p' ? state.mySeat : 0);

    // Pre-commit AI seats immediately using isolated single-hand view (zero peeking!)
    if (state.mode !== 'p2p' || state.isHost) {
      for (let s = 0; s < 4; s++) {
        if (state.seats[s].kind === 'ai') {
          const aiSet = AI.chooseSetting(state.initialHands[s], state.seats[s].level, state.rules);
          commitSeatInternal(s, aiSet);
        }
      }
    }

    if (state.mode === 'p2p' && state.isHost && state.p2p) {
      sendP2PDeals();
    }

    if (state.mode === 'local' && countHumans() >= 2) {
      showPassCurtain(state.activeSeat);
    } else {
      hidePassCurtain();
    }

    renderAll();
    if (state.evalOpen) refreshEval();
  }

  function firstHumanSeat() {
    const idx = state.seats.findIndex(s => s.kind === 'human');
    return idx >= 0 ? idx : 0;
  }

  function countHumans() {
    return state.seats.filter(s => s.kind === 'human').length;
  }

  function commitSeatInternal(seatIdx, setting) {
    const clean = setting.special
      ? { front: [], middle: [], back: [], special: setting.special }
      : { front: setting.front.slice(), middle: setting.middle.slice(), back: setting.back.slice(), special: null };
    const { commitment, salt } = C.createCommitment(state.roundId, seatIdx, clean);
    state.commitHashes[seatIdx] = commitment;
    state.commitSalts[seatIdx] = salt;
    state.committedSettings[seatIdx] = clean;
  }

  function submitCurrentDraft() {
    const seat = currentViewSeat();
    if (state.phase !== 'arranging' || state.isSpectator || state.committedSettings[seat]) return;
    const draft = state.drafts[seat];
    const sp = C.detectSpecialHand(state.initialHands[seat], state.rules);

    let setting;
    if (draft.special && sp && draft.special === sp.id) {
      setting = { front: [], middle: [], back: [], special: sp.id };
    } else {
      const chk = C.checkFoul(draft, state.rules);
      if (chk.reason === 'incomplete' || chk.reason === 'invalid_cards') {
        showToast(tr('foulNeedMore', { n: 13 - (draft.front.length + draft.middle.length + draft.back.length) }));
        return;
      }
      if (chk.foul && state.rules.foulPolicy === 'block') {
        showToast(chk.reason === 'front_gt_middle' ? tr('foulFrontMid') : tr('foulMidBack'));
        return;
      }
      setting = { front: draft.front.slice(), middle: draft.middle.slice(), back: draft.back.slice(), special: null };
    }

    if (state.mode !== 'p2p') pushUndo();
    commitSeatInternal(seat, setting);

    if (state.mode === 'p2p' && state.p2p) {
      // Phase 1: Send SHA-256 commitment ONLY (never reveals layout before all players lock!)
      state.undoStack = [];
      state.redoStack = [];
      if (state.isHost) {
        state.p2p.broadcast({
          type: 'cp_commit',
          roundId: state.roundId,
          seat,
          commitment: state.commitHashes[seat],
          seq: nextSyncSeq()
        });
        checkP2PAllCommitted();
      } else {
        state.p2p.sendTo(state.p2p.hostPeerId, {
          type: 'cp_commit',
          roundId: state.roundId,
          seat,
          commitment: state.commitHashes[seat]
        });
      }
      renderAll();
      return;
    }

    // Local Pass & Play: advance to next unlocked human seat behind fullscreen anti-peek curtain
    if (state.mode === 'local') {
      const nextHuman = state.seats.findIndex((st, idx) => st.kind === 'human' && !state.committedSettings[idx]);
      if (nextHuman >= 0) {
        state.activeSeat = nextHuman;
        showPassCurtain(nextHuman);
        renderAll();
        return;
      }
    }

    if (state.committedSettings.every(Boolean)) {
      finalizeRound();
    } else {
      renderAll();
    }
  }

  function finalizeRound() {
    if (state.phase === 'ended' || state.settlement) return;
    if (!state.committedSettings.every(Boolean)) return;
    state.phase = 'ended';
    state.showdownHidden = false;
    const settlement = C.settleRound(state.committedSettings, state.rules);
    state.settlement = settlement;
    state.showdownStep = 'all';

    // Update cumulative scoreboard (separate solo/multi storage)
    const scores = activeScores();
    for (let i = 0; i < 4; i++) scores[i] += settlement.totals[i];
    persist();

    // Push round history summary
    state.roundHistory.unshift({
      roundNum: state.roundNum,
      totals: settlement.totals.slice(),
      shoots: settlement.shoots.slice(),
      homeruns: settlement.homeruns.slice(),
      cryptoVerified: state.cryptoVerified,
      rulesPreset: state.rules.preset
    });
    if (state.roundHistory.length > 50) state.roundHistory.pop();
    state.roundNum++;

    if (state.mode === 'p2p' && state.isHost && state.p2p) {
      state.p2p.broadcast({
        type: 'cp_showdown',
        roundId: state.roundId,
        seq: nextSyncSeq(),
        settings: state.committedSettings,
        settlement,
        cryptoVerified: state.cryptoVerified,
        proof: state.cryptoProof
      });
    }

    renderAll();
  }

  // --- Undo / Forward (Constitution: instant in arranging or vs AI; consent after lock/end between humans) ---
  function handleUndo() {
    if (state.isSpectator || !state.undoStack.length) return;
    const seat = currentViewSeat();
    // Self-arrangement stage (not yet locked): always instant & private across ALL modes
    if (state.phase === 'arranging' && !state.committedSettings[seat]) {
      applyUndo();
      return;
    }
    if (state.mode === 'p2p') {
      showToast(tr('undoDenied'));
      return;
    }
    if (state.mode === 'local' && countHumans() >= 2) {
      openUndoConsent(seatName(state.activeSeat), () => applyUndo());
      return;
    }
    applyUndo();
  }

  function applyUndo() {
    const prev = state.undoStack.pop();
    if (!prev) return;
    state.redoStack.push(cloneSnapshot());
    restoreSnapshot(prev);
  }

  function handleRedo() {
    if (state.isSpectator || !state.redoStack.length) return;
    if (state.mode === 'p2p' && state.committedSettings[state.mySeat]) return;
    const next = state.redoStack.pop();
    state.undoStack.push(cloneSnapshot());
    restoreSnapshot(next);
  }

  let undoConsentCallback = null;
  function openUndoConsent(requesterName, onAccept) {
    undoConsentCallback = onAccept;
    $('undoReqDesc').textContent = tr('undoReqDesc', { name: requesterName });
    const dlg = $('undoReqDialog');
    if (dlg && !dlg.open) dlg.showModal();
  }

  // --- Pass & Play Anti-Peek Curtain ---
  function showPassCurtain(seatIdx) {
    state.curtainPendingSeat = seatIdx;
    $('curtainTitle').textContent = tr('curtainTitle');
    $('curtainDesc').textContent = tr('curtainDesc', { name: seatName(seatIdx) });
    $('passCurtain').hidden = false;
    // Clear hand DOM immediately to guarantee zero visual leak
    $('trayHand').replaceChildren();
    ['Front', 'Middle', 'Back'].forEach(l => $('laneSlots' + l).replaceChildren());
  }

  function hidePassCurtain() {
    state.curtainPendingSeat = null;
    $('passCurtain').hidden = true;
  }

  // --- Online P2P Protocol (Mental Poker + Commit-Reveal + Spectator Privacy) ---
  function initP2P(opts) {
    if (!P2P) {
      showToast(tr('offlineP2pWarn'));
      return;
    }
    cleanup();
    state.mode = 'p2p';
    state.isHost = Boolean(opts.isHost);
    state.isSpectator = opts.role === 'spectator';
    state.roomCode = P2P.normalizeRoomCode(opts.roomCode) || P2P.genRoomCode();
    state.transportMode = opts.transport || state.transportMode || 'webrtc';
    state.peerSeatMap = {};
    state.peerTokens = {};
    state.mySeat = state.isHost ? 0 : 1;

    const transport = new P2P.PeerTransport({
      mode: state.transportMode,
      roomCode: state.roomCode,
      isHost: state.isHost,
      role: state.isSpectator ? 'spectator' : 'player',
      onStatus: (status, info) => {
        if (status === 'ready' && state.isHost) {
          updateP2PInfo();
          startNewRound();
        } else if (status === 'rejected') {
          showToast(String(info));
        } else if (status === 'error') {
          showToast('P2P: ' + String(info));
        }
        renderAll();
      },
      onPeerJoin: (peerId, role, joinMsg) => {
        if (!state.isHost) return;
        if (role === 'spectator') {
          transport.sendTo(peerId, {
            type: 'cp_state_sync',
            seq: nextSyncSeq(),
            phase: state.phase,
            rulesCode: C.encodeRules(state.rules),
            commitHashes: state.commitHashes.slice(),
            roundId: state.roundId,
            hands: {},
            reveals: {}
          });
          updateP2PInfo();
          return;
        }
        // Reconnect by token or assign an available AI seat to joining human player
        let seat = state.peerSeatMap[peerId];
        let isReconnect = false;
        const tok = joinMsg && joinMsg.reconnectToken;
        if (seat === undefined && tok) {
          const prevSeat = [1, 2, 3].find(s => state.peerTokens[s] && state.peerTokens[s] === tok);
          if (prevSeat !== undefined) {
            for (const [oldPid, s] of Object.entries(state.peerSeatMap)) {
              if (s === prevSeat) delete state.peerSeatMap[oldPid];
            }
            seat = prevSeat;
            state.peerSeatMap[peerId] = seat;
            state.seats[seat].kind = 'remote';
            state.controllerEpoch++;
            isReconnect = true;
          }
        }
        if (seat === undefined) {
          seat = [1, 2, 3].find(s => !Object.values(state.peerSeatMap).includes(s));
          if (seat === undefined) {
            transport.sendTo(peerId, { type: '_rejected', reason: 'room_full' });
            return;
          }
          state.peerSeatMap[peerId] = seat;
          if (tok) state.peerTokens[seat] = tok;
          state.seats[seat].kind = 'remote';
          state.controllerEpoch++;
          if (state.phase === 'arranging') {
            state.commitHashes[seat] = null;
            state.commitSalts[seat] = null;
            state.committedSettings[seat] = null;
          }
        }
        // Clear any pending reconnect timer
        if (state.reconnectTimers[seat]) {
          clearTimeout(state.reconnectTimers[seat]);
          delete state.reconnectTimers[seat];
        }
        if (!isReconnect && state.phase === 'arranging') {
          state.drafts[seat] = { front: [], middle: [], back: [], special: null };
        }
        // Deal this player their private encrypted hand ONLY
        transport.sendTo(peerId, {
          type: 'cp_deal_private',
          seq: nextSyncSeq(),
          roundId: state.roundId,
          seat,
          rulesCode: C.encodeRules(state.rules),
          hand: state.initialHands[seat].slice(),
          assistPolicy: state.assistPolicy,
          commitHashes: state.commitHashes.slice()
        });
        updateP2PInfo();
        renderAll();
      },
      onPeerLeave: (peerId, reason) => {
        if (!state.isHost) return;
        const seat = state.peerSeatMap[peerId];
        if (seat === undefined) return;
        if (reason === 'voluntary') {
          delete state.peerSeatMap[peerId];
          delete state.peerTokens[seat];
          if (state.reconnectTimers[seat]) { clearTimeout(state.reconnectTimers[seat]); delete state.reconnectTimers[seat]; }
          state.controllerEpoch++;
          state.seats[seat].kind = 'ai';
          if (state.phase === 'arranging' && !state.committedSettings[seat]) {
            commitSeatInternal(seat, AI.chooseSetting(state.initialHands[seat], state.seats[seat].level, state.rules));
            checkP2PAllCommitted();
          }
          showToast(tr('peerLeftHandover'));
        } else {
          showToast(tr('peerDisconnected'));
          if (state.reconnectTimers[seat]) clearTimeout(state.reconnectTimers[seat]);
          const epochAtLeave = state.controllerEpoch;
          const roundAtLeave = state.roundId;
          state.reconnectTimers[seat] = setTimeout(() => {
            delete state.reconnectTimers[seat];
            if (state.mode !== 'p2p' || !state.isHost) return;
            if (state.controllerEpoch !== epochAtLeave || state.roundId !== roundAtLeave) return;
            if (state.seats[seat].kind !== 'remote') return;
            if (state.phase === 'arranging' && !state.committedSettings[seat]) {
              state.controllerEpoch++;
              state.seats[seat].kind = 'ai';
              delete state.peerSeatMap[peerId];
              commitSeatInternal(seat, AI.chooseSetting(state.initialHands[seat], state.seats[seat].level, state.rules));
              showToast(tr('peerTimeoutSettled'));
              checkP2PAllCommitted();
            }
          }, P2P.RECONNECT_WINDOW_MS);
        }
        renderAll();
      },
      onMessage: (msg, fromPeer) => handleP2PMessage(msg, fromPeer)
    });

    state.p2p = transport;
    transport.start();
    updateP2PInfo();
    renderAll();
  }

  function sendP2PDeals() {
    if (!state.p2p || !state.isHost) return;
    for (const [peerId, seat] of Object.entries(state.peerSeatMap)) {
      state.p2p.sendTo(peerId, {
        type: 'cp_deal_private',
        seq: nextSyncSeq(),
        roundId: state.roundId,
        seat,
        rulesCode: C.encodeRules(state.rules),
        hand: state.initialHands[seat].slice(),
        assistPolicy: state.assistPolicy,
        commitHashes: state.commitHashes.slice()
      });
    }
  }

  function handleP2PMessage(msg, fromPeer) {
    if (!msg || !msg.type) return;
    if (msg.type === 'cp_deal_private' && !state.isHost && !state.isSpectator) {
      if (!msg.roundId || !Array.isArray(msg.hand) || msg.hand.length !== 13) return;
      if (!Number.isInteger(msg.seat) || msg.seat < 0 || msg.seat > 3) return;
      if (!acceptSyncSeq(msg)) return;
      state.roundId = msg.roundId;
      state.mySeat = msg.seat;
      state.activeSeat = msg.seat;
      state.rules = C.decodeRules(msg.rulesCode);
      state.assistPolicy = msg.assistPolicy || 'off';
      state.initialHands = [[], [], [], []];
      state.initialHands[msg.seat] = C.sortByRank(msg.hand);
      state.drafts = [0, 1, 2, 3].map(() => ({ front: [], middle: [], back: [], special: null }));
      state.committedSettings = [null, null, null, null];
      state.commitSalts = [null, null, null, null];
      state.commitHashes = Array.isArray(msg.commitHashes) ? msg.commitHashes.slice() : [null, null, null, null];
      state.undoStack = [];
      state.redoStack = [];
      state.swapPick = null;
      state.cryptoProof = null;
      state.cryptoVerified = false;
      state.showdownHidden = false;
      state.lastEval = null;
      state.lastEvalKey = '';
      state.evalBaseCache = null;
      state.evalBaseKey = '';
      state.phase = 'arranging';
      state.settlement = null;
      renderAll();
      return;
    }
    if (msg.type === 'cp_state_sync' && state.isSpectator) {
      if (!acceptSyncSeq(msg)) return;
      state.roundId = msg.roundId;
      state.rules = C.decodeRules(msg.rulesCode);
      state.commitHashes = Array.isArray(msg.commitHashes) ? msg.commitHashes.slice() : [null, null, null, null];
      state.phase = msg.phase;
      renderAll();
      return;
    }
    if (msg.type === 'cp_commit') {
      const seat = msg.seat;
      if (!Number.isInteger(seat) || seat < 0 || seat > 3) return;
      if (state.phase !== 'arranging' || msg.roundId !== state.roundId) return;
      if (typeof msg.commitment !== 'string' || !/^[0-9a-f]{64}$/i.test(msg.commitment)) return;
      if (state.isHost) {
        if (state.peerSeatMap[fromPeer] !== seat) return;
        if (state.commitHashes[seat]) return;
        state.commitHashes[seat] = msg.commitment;
        state.p2p.broadcast({ type: 'cp_commit', roundId: state.roundId, seat, commitment: msg.commitment, seq: nextSyncSeq() });
        checkP2PAllCommitted();
      } else {
        if (!acceptSyncSeq(msg)) return;
        if (!state.commitHashes[seat]) state.commitHashes[seat] = msg.commitment;
      }
      renderSeats();
      return;
    }
    if (msg.type === 'cp_reveal_req' && !state.isHost && !state.isSpectator) {
      if (state.phase !== 'arranging' || msg.roundId !== state.roundId) return;
      if (!acceptSyncSeq(msg)) return;
      const mySet = state.committedSettings[state.mySeat];
      if (mySet) {
        state.p2p.sendTo(state.p2p.hostPeerId, {
          type: 'cp_reveal_private',
          roundId: state.roundId,
          seat: state.mySeat,
          salt: state.commitSalts[state.mySeat],
          setting: mySet
        });
      }
      return;
    }
    if (msg.type === 'cp_reveal_private' && state.isHost) {
      const seat = msg.seat;
      if (!Number.isInteger(seat) || seat < 0 || seat > 3) return;
      if (state.phase !== 'arranging' || msg.roundId !== state.roundId) return;
      if (state.peerSeatMap[fromPeer] !== seat) return;
      if (state.committedSettings[seat]) return;
      if (!C.verifyCommitment(state.roundId, seat, msg.setting, msg.salt, state.commitHashes[seat])) {
        showToast('Commit mismatch detected!');
        return;
      }
      if (!C.validateSettingForHand(msg.setting, state.initialHands[seat], state.rules)) {
        showToast('Invalid revealed hand!');
        return;
      }
      state.committedSettings[seat] = msg.setting;
      state.commitSalts[seat] = msg.salt;
      if (state.committedSettings.every(Boolean)) finalizeRound();
      return;
    }
    if (msg.type === 'cp_showdown' && !state.isHost) {
      if (msg.roundId !== state.roundId || state.phase === 'ended') return;
      if (!acceptSyncSeq(msg)) return;
      state.committedSettings = msg.settings;
      state.settlement = msg.settlement;
      state.phase = 'ended';
      state.cryptoProof = msg.proof || null;
      state.cryptoVerified = msg.proof ? MP.verifyProofBundle(msg.proof).ok : Boolean(msg.cryptoVerified);
      renderAll();
      return;
    }
    if (msg.type === 'cp_undo_req') {
      if (state.isSpectator || state.phase !== 'arranging') return;
      if (msg.roundId && msg.roundId !== state.roundId) return;
      if (state.committedSettings[state.mySeat]) {
        state.p2p.sendTo(fromPeer, { type: 'cp_undo_ack', accepted: false, targetSeat: msg.seat });
        return;
      }
      openUndoConsent(seatName(msg.seat), () => {
        state.p2p.sendTo(fromPeer, { type: 'cp_undo_ack', accepted: true, roundId: state.roundId, targetSeat: msg.seat });
      });
      return;
    }
    if (msg.type === 'cp_undo_ack') {
      if (msg.accepted && msg.targetSeat === state.mySeat && !state.committedSettings[state.mySeat]) applyUndo();
      else showToast(tr('undoDenied'));
    }
  }

  function checkP2PAllCommitted() {
    if (!state.isHost || !state.p2p || state.phase !== 'arranging') return;
    const allLocked = [0, 1, 2, 3].every(i => Boolean(state.commitHashes[i]));
    if (!allLocked) return;
    if (state.committedSettings.every(Boolean)) {
      finalizeRound();
    } else {
      state.p2p.broadcast({ type: 'cp_reveal_req', roundId: state.roundId, seq: nextSyncSeq() });
    }
  }

  function updateP2PInfo() {
    const info = $('p2pRoomInfo');
    const leaveRow = $('p2pLeaveRow');
    if (!info) return;
    if (state.mode !== 'p2p' || !state.roomCode) {
      info.hidden = true;
      if (leaveRow) leaveRow.hidden = true;
      return;
    }
    const count = 1 + Object.keys(state.peerSeatMap).length;
    info.hidden = false;
    info.textContent = tr('roomCreated', { room: state.roomCode, c: state.isHost ? count : '?' });
    if (leaveRow) leaveRow.hidden = false;
  }

  // --- Rendering ---
  function seatName(i) {
    const s = state.seats[i];
    if (!s) return 'P' + (i + 1);
    return tr(s.nameKey || 'you');
  }

  function catLabel(ev) {
    if (!ev) return '—';
    return tr('cat' + ev.cat);
  }

  function specialLabel(id) {
    const def = C.SPECIAL_MAP[id];
    return def ? tr(def.key) : id;
  }

  function renderTopBadges() {
    const badge = $('modeBadge');
    if (badge) {
      if (state.isSpectator) badge.textContent = tr('modeSpectate');
      else if (state.mode === 'puzzle') badge.textContent = tr('modePuzzle');
      else if (state.mode === 'p2p') badge.textContent = tr('modeP2P') + ' · ' + state.roomCode;
      else if (state.mode === 'local') badge.textContent = tr('modeLocal');
      else badge.textContent = tr('modeSolo');
    }
    const cryptoBadge = $('cryptoBadge');
    const hostAiBadge = $('hostAiBadge');
    if (state.mode === 'p2p') {
      cryptoBadge.hidden = false;
      cryptoBadge.textContent = state.cryptoVerified ? tr('cryptoVerifiedBadge') : tr('cryptoPendingBadge');
      const hasAi = state.seats.some(s => s.kind === 'ai');
      hostAiBadge.hidden = !hasAi;
      hostAiBadge.textContent = tr('hostAiNotice');
    } else {
      cryptoBadge.hidden = true;
      hostAiBadge.hidden = true;
    }
  }

  function renderSeats() {
    const scores = activeScores();
    for (let i = 1; i <= 3; i++) {
      const el = $('seat' + i);
      if (!el) continue;
      $('seat' + i + 'Name').textContent = seatName(i);
      const role = state.seats[i].kind === 'ai' ? tr('seatAI') + ' L' + state.seats[i].level :
                   state.seats[i].kind === 'remote' ? tr('seatRemote') : tr('seatHuman');
      $('seat' + i + 'Role').textContent = role;
      const locked = Boolean(state.commitHashes[i] || state.committedSettings[i]);
      el.classList.toggle('locked', locked);
      $('seat' + i + 'Status').textContent = locked ? tr('statusLocked') : tr('statusThinking');
      $('seat' + i + 'Score').textContent = (scores[i] > 0 ? '+' : '') + scores[i];
    }
    const me = currentViewSeat();
    $('seat0Name').textContent = seatName(me);
    $('seat0Role').textContent = state.isSpectator ? tr('modeSpectate') : tr('seatHuman');
    $('seat0Count').textContent = String(getUnplaced(me).length);
    $('seat0Score').textContent = (scores[me] > 0 ? '+' : '') + scores[me];
    const lvSel = $('levelSelect');
    if (lvSel) lvSel.hidden = !state.seats.some(s => s.kind === 'ai');
  }

  function makeCardEl(cardId, extraClass, onClick, dragMeta) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = extraClass;
    btn.setAttribute('aria-label', PC.cardLabel(cardId));
    btn.innerHTML = PC.renderCardSVG(cardId, {
      fourColor: state.fourColor,
      selected: state.swapPick && state.swapPick.card === cardId
    });
    btn.onclick = onClick;
    if (dragMeta) {
      btn.draggable = true;
      btn.ondragstart = ev => {
        ev.dataTransfer.setData('text/plain', JSON.stringify(dragMeta));
        ev.dataTransfer.effectAllowed = 'move';
      };
    }
    return btn;
  }

  function attachDropZone(el, target) {
    el.ondragover = ev => { ev.preventDefault(); el.classList.add('drag-over'); };
    el.ondragleave = () => el.classList.remove('drag-over');
    el.ondrop = ev => {
      ev.preventDefault();
      el.classList.remove('drag-over');
      let data;
      try { data = JSON.parse(ev.dataTransfer.getData('text/plain')); } catch { return; }
      if (!data || !Number.isInteger(data.card)) return;
      if (target.kind === 'lane-empty') {
        placeCardIntoLane(data.card, target.lane);
      } else if (target.kind === 'slot-card') {
        swapCards(data, { loc: target.lane, card: target.card });
      } else if (target.kind === 'tray' && data.loc !== 'tray') {
        removeCardToTray(data.card, data.loc);
      }
    };
  }

  function renderBoard() {
    const seat = currentViewSeat();
    const draft = state.drafts[seat];
    const hiddenByCurtain = state.curtainPendingSeat !== null;

    // Puzzle & Special banners
    const pzBanner = $('puzzleBanner');
    if (state.puzzleId) {
      const pz = C.resolvePuzzle(state.puzzleId);
      pzBanner.hidden = false;
      $('puzzleTitle').textContent = pz ? tr(pz.titleKey) : '';
    } else {
      pzBanner.hidden = true;
    }

    const spBanner = $('specialBanner');
    const detectedSp = !hiddenByCurtain && !state.isSpectator ? C.detectSpecialHand(state.initialHands[seat], state.rules) : null;
    if (detectedSp && state.phase === 'arranging') {
      spBanner.hidden = false;
      $('specialText').textContent = tr('specialBannerMsg', { name: specialLabel(detectedSp.id), pts: detectedSp.points });
    } else {
      spBanner.hidden = true;
    }

    const laneInfos = [
      { key: 'front', cap: 3, capId: 'Front' },
      { key: 'middle', cap: 5, capId: 'Middle' },
      { key: 'back', cap: 5, capId: 'Back' }
    ];

    let frontEval = null, midEval = null, backEval = null;
    if (!hiddenByCurtain) {
      if (draft.front.length === 3) frontEval = C.evaluateHand(draft.front, state.rules);
      if (draft.middle.length === 5) midEval = C.evaluateHand(draft.middle, state.rules);
      if (draft.back.length === 5) backEval = C.evaluateHand(draft.back, state.rules);
    }

    const fullComplete = draft.front.length === 3 && draft.middle.length === 5 && draft.back.length === 5;
    const foulCheck = (fullComplete && !draft.special) ? C.checkFoul(draft, state.rules) : null;

    for (const info of laneInfos) {
      const row = $('laneRow' + info.capId);
      row.classList.toggle('active-target', state.phase === 'arranging' && state.targetLane === info.key && !draft.special);
      const isFoulEdge = foulCheck && foulCheck.foul && (
        (foulCheck.reason === 'front_gt_middle' && (info.key === 'front' || info.key === 'middle')) ||
        (foulCheck.reason === 'middle_gt_back' && (info.key === 'middle' || info.key === 'back'))
      );
      row.classList.toggle('foul-edge', Boolean(isFoulEdge));

      const cards = draft[info.key];
      $('laneCount' + info.capId).textContent = cards.length + '/' + info.cap;
      const ev = info.key === 'front' ? frontEval : info.key === 'middle' ? midEval : backEval;
      const tagEl = $('laneTag' + info.capId);
      if (ev) {
        const pts = C.laneWinPoints(info.key, ev, state.rules);
        tagEl.textContent = catLabel(ev) + (pts > 1 ? ' +' + pts : '');
      } else if (draft.special) {
        tagEl.textContent = specialLabel(draft.special);
      } else {
        tagEl.textContent = '—';
      }

      const slotsBox = $('laneSlots' + info.capId);
      slotsBox.replaceChildren();
      if (!hiddenByCurtain) {
        for (let i = 0; i < info.cap; i++) {
          if (i < cards.length) {
            const cid = cards[i];
            const btn = makeCardEl(cid, 'slot-card-btn', () => {
              if (!state.swapPick) {
                state.swapPick = { loc: info.key, card: cid };
                renderBoard();
                renderTray();
              } else if (state.swapPick.card === cid) {
                removeCardToTray(cid, info.key);
              } else {
                swapCards(state.swapPick, { loc: info.key, card: cid });
              }
            }, { loc: info.key, card: cid });
            attachDropZone(btn, { kind: 'slot-card', lane: info.key, card: cid });
            slotsBox.appendChild(btn);
          } else {
            const empty = document.createElement('button');
            empty.type = 'button';
            empty.className = 'slot-empty';
            empty.setAttribute('aria-label', tr('lane' + info.capId) + ' slot');
            empty.onclick = () => {
              if (state.swapPick) {
                placeCardIntoLane(state.swapPick.card, info.key);
              } else {
                state.targetLane = info.key;
                renderBoard();
              }
            };
            attachDropZone(empty, { kind: 'lane-empty', lane: info.key });
            slotsBox.appendChild(empty);
          }
        }
      }
    }

    // Foul prevention status bar
    const bar = $('foulStatusBar');
    bar.className = 'foul-bar';
    const unplacedLen = getUnplaced(seat).length;
    if (state.phase === 'ended' && state.showdownHidden) {
      bar.classList.add('neutral');
      bar.textContent = tr('reviewingBar');
    } else if (draft.special && detectedSp) {
      bar.classList.add('ok');
      bar.textContent = tr('foulSpecial', { name: specialLabel(draft.special), pts: detectedSp.points });
    } else if (!fullComplete) {
      bar.classList.add('neutral');
      bar.textContent = tr('foulNeedMore', { n: unplacedLen });
    } else if (foulCheck && foulCheck.foul) {
      bar.classList.add('foul');
      bar.textContent = foulCheck.reason === 'front_gt_middle' ? tr('foulFrontMid') : tr('foulMidBack');
    } else {
      bar.classList.add('ok');
      bar.textContent = tr('foulOk');
    }

    // Action buttons gating (never leave an apparently enabled button that silently does nothing!)
    const submitBtn = $('submitBtn');
    const alreadyLocked = Boolean(state.committedSettings[seat]);
    const arrangingActive = state.phase === 'arranging' && !state.isSpectator && !alreadyLocked;
    if (state.phase === 'ended' && state.showdownHidden) {
      submitBtn.textContent = tr('viewShowdown');
      submitBtn.disabled = false;
    } else {
      submitBtn.textContent = tr('confirmLock');
      const foulBlocked = foulCheck && foulCheck.foul && state.rules.foulPolicy === 'block';
      const ready = Boolean(draft.special || (fullComplete && !foulBlocked));
      submitBtn.disabled = !arrangingActive || !ready;
    }
    const hasPlaced = draft.front.length > 0 || draft.middle.length > 0 || draft.back.length > 0 || Boolean(draft.special);
    $('suggestBtn').disabled = !arrangingActive;
    $('clearBtn').disabled = !arrangingActive || !hasPlaced;
    $('sortBtn').disabled = !arrangingActive;
    $('arrangeHint').textContent = tr('arrangeHintText');
  }

  function renderTray() {
    const tray = $('trayHand');
    tray.replaceChildren();
    attachDropZone(tray, { kind: 'tray' });
    if (state.curtainPendingSeat !== null || state.isSpectator) return;
    const cards = getUnplaced(currentViewSeat());
    for (const cid of cards) {
      const btn = makeCardEl(cid, 'tray-card-btn', () => {
        if (state.swapPick && state.swapPick.loc !== 'tray') {
          swapCards(state.swapPick, { loc: 'tray', card: cid });
          return;
        }
        const draft = state.drafts[currentViewSeat()];
        // Respect user's selected targetLane first; only auto-advance if full
        const lane = draft[state.targetLane].length < laneCapacity(state.targetLane)
          ? state.targetLane
          : pickNextTargetLane(draft);
        if (draft[lane].length < laneCapacity(lane)) {
          placeCardIntoLane(cid, lane);
        } else {
          state.swapPick = { loc: 'tray', card: cid };
          renderBoard();
          renderTray();
        }
      }, { loc: 'tray', card: cid });
      tray.appendChild(btn);
    }
  }

  function renderScoreboardAndLog() {
    const grid = $('scoreboardGrid');
    grid.replaceChildren();
    const scores = activeScores();
    for (let i = 0; i < 4; i++) {
      const cell = document.createElement('div');
      cell.className = 'sb-cell';
      const nm = document.createElement('span');
      nm.className = 'sb-name';
      nm.textContent = seatName(i);
      const val = document.createElement('span');
      val.className = 'sb-val ' + (scores[i] > 0 ? 'pos' : scores[i] < 0 ? 'neg' : '');
      val.dir = 'ltr';
      val.textContent = (scores[i] > 0 ? '+' : '') + scores[i];
      cell.append(nm, val);
      grid.appendChild(cell);
    }
    $('scoreScopeNote').textContent = (state.mode === 'solo' || state.mode === 'puzzle') ? tr('scoreSoloScope') : tr('scoreMultiScope');

    const log = $('roundLog');
    log.replaceChildren();
    if (!state.roundHistory.length) {
      const li = document.createElement('li');
      li.className = 'rl-detail';
      li.textContent = tr('emptyLog');
      log.appendChild(li);
      return;
    }
    for (const r of state.roundHistory) {
      const li = document.createElement('li');
      const top = document.createElement('div');
      top.className = 'rl-top';
      top.textContent = '#' + r.roundNum + '  ' + r.totals.map((v, i) => seatName(i).replace(/\s*[（(].*?[）)]\s*/g, '') + ':' + (v > 0 ? '+' : '') + v).join(' ');
      li.appendChild(top);
      const detParts = [];
      for (const sh of r.shoots) detParts.push(tr('shootBadge', { a: seatName(sh.from), b: seatName(sh.to) }));
      for (const hr of r.homeruns) detParts.push(tr('homerunBadge', { a: seatName(hr) }));
      if (r.cryptoVerified) detParts.push('✓SRA');
      if (detParts.length) {
        const det = document.createElement('div');
        det.className = 'rl-detail';
        det.textContent = detParts.join(' · ');
        li.appendChild(det);
      }
      log.appendChild(li);
    }
  }

  function appendColoredCards(container, cards) {
    for (let i = 0; i < cards.length; i++) {
      const cid = cards[i];
      const sp = document.createElement('span');
      sp.className = 'card-tok';
      sp.style.color = panelSuitColor(PC.suitOf(cid));
      sp.textContent = PC.cardLabel(cid);
      container.appendChild(sp);
    }
  }

  function renderShowdown() {
    const overlay = $('roundResult');
    if (state.phase !== 'ended' || !state.settlement || state.showdownHidden) {
      overlay.hidden = true;
      return;
    }
    overlay.hidden = false;
    const s = state.settlement;
    $('resultHeadline').textContent = tr('showdownTitle');
    const step = state.showdownStep;
    $('resultStepLabel').textContent = step === 'all' ? tr('stepLabelAll') : tr(['laneFront', 'laneMiddle', 'laneBack'][step]);
    $('resultSub').textContent = tr('preset' + (state.rules.preset === 'hk' ? 'HK' : state.rules.preset === 'standard' ? 'Standard' : state.rules.preset === 'casual' ? 'Casual' : 'Taiwan'));

    const rc = $('resultCrypto');
    if (state.cryptoVerified) {
      rc.hidden = false;
      rc.textContent = tr('cryptoVerifiedBadge');
    } else {
      rc.hidden = true;
    }

    const evBox = $('resultEvents');
    evBox.replaceChildren();
    for (const sh of s.shoots) {
      const b = document.createElement('span');
      b.className = 'event-badge';
      b.textContent = tr('shootBadge', { a: seatName(sh.from), b: seatName(sh.to) });
      evBox.appendChild(b);
    }
    for (const hr of s.homeruns) {
      const b = document.createElement('span');
      b.className = 'event-badge homerun';
      b.textContent = tr('homerunBadge', { a: seatName(hr) });
      evBox.appendChild(b);
    }

    document.querySelectorAll('.step-btn').forEach(btn => {
      btn.classList.toggle('active', String(btn.getAttribute('data-step')) === String(step));
    });

    const scoresBox = $('resultScores');
    scoresBox.replaceChildren();
    for (let i = 0; i < 4; i++) {
      const row = document.createElement('div');
      row.className = 'rs-row';
      const v = s.totals[i];
      const lbl = document.createElement('span');
      lbl.textContent = seatName(i);
      const val = document.createElement('span');
      val.dir = 'ltr';
      val.className = v > 0 ? 'pos' : v < 0 ? 'neg' : '';
      val.textContent = (v > 0 ? '+' : '') + v;
      row.append(lbl, val);
      scoresBox.appendChild(row);
    }

    const handsBox = $('showdownHands');
    handsBox.replaceChildren();
    const shortKeys = ['laneShortF', 'laneShortM', 'laneShortB'];
    const laneKeys = ['front', 'middle', 'back'];
    const laneLabelKeys = ['laneFront', 'laneMiddle', 'laneBack'];

    if (step === 'all') {
      for (let i = 0; i < 4; i++) {
        const st = state.committedSettings[i];
        const evObj = s.evals[i];
        const card = document.createElement('div');
        card.className = 'sd-player';
        const head = document.createElement('div');
        head.className = 'sd-player-head';
        const left = document.createElement('span');
        left.textContent = seatName(i) + (st.special ? ' · ★ ' + specialLabel(st.special) : (evObj.foul ? ' · ' + tr('foulBadge', { a: '' }).trim() : ''));
        const right = document.createElement('span');
        right.dir = 'ltr';
        right.textContent = (s.totals[i] > 0 ? '+' : '') + s.totals[i];
        head.append(left, right);
        card.appendChild(head);

        if (!st.special) {
          const lanes = [st.front, st.middle, st.back];
          const laneEvals = [evObj.frontEval, evObj.middleEval, evObj.backEval];
          for (let l = 0; l < 3; l++) {
            const lr = document.createElement('div');
            lr.className = 'sd-lane';
            const lLbl = document.createElement('span');
            lLbl.className = 'sd-lane-lbl';
            lLbl.textContent = tr(shortKeys[l]);
            const cardsTxt = document.createElement('span');
            cardsTxt.className = 'sd-cards-txt';
            appendColoredCards(cardsTxt, lanes[l]);
            const catTxt = document.createElement('span');
            catTxt.className = 'sd-lane-cat';
            const ptsBonus = laneEvals[l] ? C.laneWinPoints(laneKeys[l], laneEvals[l], state.rules) : 1;
            catTxt.textContent = laneEvals[l] ? (catLabel(laneEvals[l]) + (ptsBonus > 1 ? ' +' + ptsBonus : '')) : '—';
            const ptsTxt = document.createElement('span');
            const lp = s.laneTotals[i][l];
            ptsTxt.className = 'sd-lane-pts ' + (lp > 0 ? 'pos' : lp < 0 ? 'neg' : '');
            ptsTxt.dir = 'ltr';
            ptsTxt.textContent = (lp > 0 ? '+' : '') + lp;
            lr.append(lLbl, cardsTxt, catTxt, ptsTxt);
            card.appendChild(lr);
          }
        }
        handsBox.appendChild(card);
      }
      return;
    }

    // Focused single-lane ranking comparison (Plan A: Front / Middle / Back)
    const laneIdx = Number(step);
    const laneKey = laneKeys[laneIdx];
    const laneTitle = tr(laneLabelKeys[laneIdx]);
    const me = currentViewSeat();

    const titleEl = document.createElement('div');
    titleEl.className = 'sd-rank-title';
    titleEl.textContent = tr('laneRankTitle', { lane: laneTitle });
    handsBox.appendChild(titleEl);

    const entries = [0, 1, 2, 3].map(i => {
      const st = state.committedSettings[i];
      const evObj = s.evals[i];
      const ev = (!st.special && !evObj.foul) ? [evObj.frontEval, evObj.middleEval, evObj.backEval][laneIdx] : null;
      const cards = !st.special ? [st.front, st.middle, st.back][laneIdx] : [];
      const tier = st.special ? 1 : (evObj.foul ? 0 : 2); // 2=normal ranked, 1=special, 0=foul
      return { seat: i, st, evObj, ev, cards, tier, lanePts: s.laneTotals[i][laneIdx] };
    });

    entries.sort((a, b) => {
      if (a.tier !== b.tier) return b.tier - a.tier;
      if (a.tier === 2 && b.tier === 2) {
        const cmp = C.compareEvaluated(b.ev, a.ev, state.rules, false);
        if (cmp !== 0) return cmp;
      }
      return b.lanePts - a.lanePts || a.seat - b.seat;
    });

    let rankNum = 0;
    let prevEv = null;
    for (const item of entries) {
      const row = document.createElement('div');
      row.className = 'sd-rank-row' + (item.seat === me ? ' is-me' : '');

      const badge = document.createElement('span');
      badge.className = 'sd-rank-num';
      if (item.tier === 2) {
        if (!prevEv || C.compareEvaluated(item.ev, prevEv, state.rules, false) !== 0) rankNum++;
        prevEv = item.ev;
        badge.textContent = '#' + rankNum;
        if (rankNum === 1) badge.classList.add('top1');
      } else if (item.tier === 1) {
        badge.textContent = '★';
      } else {
        badge.textContent = '⚠';
      }

      const seatEl = document.createElement('span');
      seatEl.className = 'sd-rank-seat';
      seatEl.textContent = seatName(item.seat);

      const cardsEl = document.createElement('span');
      cardsEl.className = 'sd-cards-txt';
      if (item.tier === 1) {
        cardsEl.textContent = specialLabel(item.st.special);
      } else {
        appendColoredCards(cardsEl, item.cards);
      }

      const catEl = document.createElement('span');
      catEl.className = 'sd-lane-cat';
      if (item.tier === 1) {
        catEl.textContent = tr('laneSpecialSkip');
      } else if (item.tier === 0) {
        catEl.textContent = tr('laneFoulSkip');
      } else {
        const bonus = C.laneWinPoints(laneKey, item.ev, state.rules);
        catEl.textContent = catLabel(item.ev) + (bonus > 1 ? ' +' + bonus : '');
      }

      const ptsEl = document.createElement('span');
      ptsEl.className = 'sd-lane-pts ' + (item.lanePts > 0 ? 'pos' : item.lanePts < 0 ? 'neg' : '');
      ptsEl.dir = 'ltr';
      ptsEl.textContent = item.tier === 1 ? '★' : ((item.lanePts > 0 ? '+' : '') + item.lanePts);

      row.append(badge, seatEl, cardsEl, catEl, ptsEl);
      handsBox.appendChild(row);
    }

    // Pairwise breakdown for current player (South) on this specific lane
    const pairBox = document.createElement('div');
    pairBox.className = 'sd-pair-box';
    const pairHead = document.createElement('div');
    pairHead.className = 'sd-pair-head';
    pairHead.textContent = tr('lanePairBreakdown', { me: seatName(me), lane: laneTitle });
    const pairGrid = document.createElement('div');
    pairGrid.className = 'sd-pair-grid';

    for (let j = 0; j < 4; j++) {
      if (j === me) continue;
      const pr = s.pairResults[me][j];
      const chip = document.createElement('div');
      chip.className = 'sd-pair-chip';
      const oppLbl = document.createElement('span');
      oppLbl.textContent = seatName(j);
      const resVal = document.createElement('span');
      resVal.dir = 'ltr';
      if (pr && pr.type && pr.type.startsWith('special')) {
        resVal.textContent = '★';
      } else {
        const d = (pr && pr.laneDeltas) ? pr.laneDeltas[laneIdx] : 0;
        resVal.className = d > 0 ? 'pos' : d < 0 ? 'neg' : '';
        resVal.textContent = d === 0 ? tr('scoreTie') : ((d > 0 ? '+' : '') + d);
      }
      chip.append(oppLbl, resVal);
      pairGrid.appendChild(chip);
    }
    pairBox.append(pairHead, pairGrid);
    handsBox.appendChild(pairBox);
  }

  // --- Evaluation Panel ("◎ 評估") — layered cache: compute base once per hand+rules, only simulate current when 13 cards placed ---
  function refreshEval() {
    const seat = currentViewSeat();
    if (!canUseEvalForSeat(seat) || state.curtainPendingSeat !== null || !state.initialHands[seat].length) {
      state.lastEval = null;
      renderEvalBody();
      return;
    }
    const baseKey = seat + '|' + state.roundId + '|' + C.encodeRules(state.rules) + '|' + state.initialHands[seat].join(',');
    if (baseKey !== state.evalBaseKey || !state.evalBaseCache) {
      state.evalBaseKey = baseKey;
      state.evalBaseCache = AI.evaluateHandBase(state.initialHands[seat], state.rules, { worlds: 24 });
      state.lastEvalKey = '';
    }
    const draft = state.drafts[seat];
    const curArg = draft.special ? draft : (draft.front.length === 3 && draft.middle.length === 5 && draft.back.length === 5 ? draft : null);
    const curKey = baseKey + '|' + (curArg ? (curArg.special || (curArg.front.join(',') + '/' + curArg.middle.join(',') + '/' + curArg.back.join(','))) : 'incomplete');
    if (curKey !== state.lastEvalKey) {
      state.lastEvalKey = curKey;
      state.lastEval = AI.evaluateCurrentAgainstBase(state.evalBaseCache, curArg, state.rules);
    }
    renderEvalBody();
  }

  function formatSettingLine(item) {
    if (item.special) return '★ ' + specialLabel(item.special);
    return item.front.map(PC.cardLabel).join(' ') + ' │ ' +
           item.middle.map(PC.cardLabel).join(' ') + ' │ ' +
           item.back.map(PC.cardLabel).join(' ');
  }

  function renderEvalBody() {
    const pill = $('evalStatusTag');
    const body = $('evalBody');
    const mBar = $('mobileEvalBar');
    $('evalToggleBtn').setAttribute('aria-pressed', state.evalOpen ? 'true' : 'false');
    pill.textContent = state.evalOpen ? tr('evalOn') : tr('evalOff');
    pill.classList.toggle('on', state.evalOpen);
    pill.setAttribute('aria-pressed', state.evalOpen ? 'true' : 'false');

    if (!state.evalOpen) {
      body.replaceChildren();
      const p = document.createElement('p');
      p.className = 'eval-empty';
      p.textContent = tr('evalPrompt');
      body.appendChild(p);
      mBar.hidden = true;
      return;
    }

    const res = state.lastEval;
    body.replaceChildren();
    if (!res) {
      mBar.hidden = true;
      return;
    }

    const sum = document.createElement('div');
    sum.className = 'eval-summary';
    const left = document.createElement('div');
    left.innerHTML = '<strong>' + tr('evalBest') + '</strong><br><small>' + tr('evalWorlds', { n: res.worlds }) + '</small>';
    const right = document.createElement('div');
    right.className = 'eval-rate';
    right.dir = 'ltr';
    right.textContent = (res.best.ev >= 0 ? '+' : '') + res.best.ev.toFixed(2);
    sum.append(left, right);
    body.appendChild(sum);

    if (res.current && res.current.valid) {
      const gap = res.deltaEV;
      const cmp = document.createElement('div');
      cmp.className = 'eval-summary';
      const cl = document.createElement('span');
      cl.textContent = tr('evalGap');
      const cr = document.createElement('span');
      cr.dir = 'ltr';
      cr.className = 'eval-delta ' + (gap >= -0.2 ? 'good' : 'bad');
      cr.textContent = (gap >= 0 ? '+' : '') + gap.toFixed(2);
      cmp.append(cl, cr);
      body.appendChild(cmp);
      mBar.hidden = false;
      mBar.textContent = '◎ ' + tr('evalBest') + ' ' + (res.best.ev >= 0 ? '+' : '') + res.best.ev.toFixed(1) + ' · Δ' + gap.toFixed(1);
    } else if (res.current && res.current.foul) {
      const w = document.createElement('div');
      w.className = 'eval-warn';
      w.textContent = tr('evalFoulWarn');
      body.appendChild(w);
      mBar.hidden = false;
      mBar.textContent = '◎ ' + tr('evalFoulWarn');
    } else {
      const n = document.createElement('p');
      n.className = 'eval-empty';
      n.textContent = tr('evalNeedComplete');
      body.appendChild(n);
      mBar.hidden = false;
      mBar.textContent = '◎ ' + tr('evalBest') + ': ' + (res.best.ev >= 0 ? '+' : '') + res.best.ev.toFixed(1) + ' EV';
    }

    for (let i = 0; i < res.top3.length; i++) {
      const item = res.top3[i];
      const box = document.createElement('div');
      box.className = 'eval-item';
      const head = document.createElement('div');
      head.className = 'eval-item-head';
      const title = document.createElement('span');
      title.textContent = '#' + (i + 1) + '  EV ' + (item.ev >= 0 ? '+' : '') + item.ev.toFixed(2);
      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'mini-btn';
      applyBtn.textContent = tr('evalApply');
      applyBtn.disabled = state.phase !== 'arranging' || state.isSpectator;
      applyBtn.onclick = () => applySettingToDraft(currentViewSeat(), item);
      head.append(title, applyBtn);
      const lines = document.createElement('div');
      lines.className = 'eval-lanes-txt';
      lines.textContent = formatSettingLine(item);
      const probs = document.createElement('div');
      probs.className = 'eval-probs';
      probs.textContent = tr('evalWinRates', {
        f: Math.round(item.frontWin * 100),
        m: Math.round(item.midWin * 100),
        b: Math.round(item.backWin * 100),
        s: Math.round(item.shootRate * 100)
      });
      box.append(head, lines, probs);
      body.appendChild(box);
    }
  }

  function renderToolbar() {
    const noUndo = state.undoStack.length === 0;
    const noRedo = state.redoStack.length === 0;
    $('undoBtn').disabled = noUndo;
    $('redoBtn').disabled = noRedo;
    const mu = $('mUndoBtn'), mr = $('mRedoBtn'), me = $('mEvalBtn');
    if (mu) mu.disabled = noUndo;
    if (mr) mr.disabled = noRedo;
    if (me) me.setAttribute('aria-pressed', state.evalOpen ? 'true' : 'false');
  }

  function switchSideTab(target) {
    state.sideTab = target;
    $('paneSide').setAttribute('data-side-tab', target);
    document.querySelectorAll('.side-tab-btn').forEach(b => {
      const act = b.getAttribute('data-side-target') === target;
      b.classList.toggle('active', act);
      b.setAttribute('aria-selected', act ? 'true' : 'false');
    });
  }

  function switchMobileTab(target) {
    state.mobileTab = target;
    document.querySelector('.workspace').setAttribute('data-tab', target);
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-tab-target') === target));
  }

  function renderAll() {
    renderTopBadges();
    renderSeats();
    renderBoard();
    renderTray();
    renderScoreboardAndLog();
    renderShowdown();
    renderToolbar();
    if (state.evalOpen) refreshEval();
    else renderEvalBody();
  }

  // --- Dialogs: Mode/Rules, IO Record, Puzzles, Share+QR ---
  function renderSeatConfigUI() {
    const box = $('seatConfigBox');
    box.replaceChildren();
    for (let i = 0; i < 4; i++) {
      const row = document.createElement('div');
      row.className = 'seat-cfg-row';
      const lbl = document.createElement('span');
      lbl.textContent = seatName(i);
      const selKind = document.createElement('select');
      selKind.className = 'ctrl-select';
      for (const [v, t] of [['human', tr('seatHuman')], ['ai', tr('seatAI')]]) {
        const o = document.createElement('option'); o.value = v; o.textContent = t; selKind.appendChild(o);
      }
      selKind.value = state.seats[i].kind === 'ai' ? 'ai' : 'human';
      const selLv = document.createElement('select');
      selLv.className = 'ctrl-select';
      for (let lv = 1; lv <= 6; lv++) {
        const o = document.createElement('option'); o.value = String(lv); o.textContent = 'L' + lv; selLv.appendChild(o);
      }
      selLv.value = String(state.seats[i].level);
      selLv.disabled = selKind.value !== 'ai';
      selKind.onchange = () => {
        state.seats[i].kind = selKind.value;
        selLv.disabled = selKind.value !== 'ai';
      };
      selLv.onchange = () => { state.seats[i].level = Number(selLv.value); };
      row.append(lbl, selKind, selLv);
      box.appendChild(row);
    }
  }

  function syncRulesToForm(r) {
    $('rWheelRule').value = r.a2345Rule;
    $('rTieBreak').value = r.tieBreak;
    $('rShootRule').value = r.shootRule;
    $('rHomerunRule').value = r.homerunRule;
    $('rFoulPolicy').value = r.foulPolicy;
    $('rFrontTrips').value = String(r.frontTripsPts);
    $('rMidFH').value = String(r.midFullHousePts);
    $('rMidQuads').value = String(r.midQuadsPts);
    $('rMidSF').value = String(r.midSFPts);
    $('rBackQuads').value = String(r.backQuadsPts);
    $('rBackSF').value = String(r.backSFPts);
    $('rSpDragon').checked = r.spDragon;
    $('rSpThreeSF').checked = r.spThreeSF;
    $('rSpSixPairs').checked = r.spSixPairs;
    $('rSpThreeStraights').checked = r.spThreeStraights;
    $('rSpThreeFlushes').checked = r.spThreeFlushes;
    $('rSpExtra').checked = r.spExtra;
    document.querySelectorAll('#presetSegRow .seg-btn').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-preset') === r.preset);
    });
  }

  function readRulesFromForm() {
    const activePresetBtn = document.querySelector('#presetSegRow .seg-btn.active');
    return C.normalizeRules({
      preset: activePresetBtn ? activePresetBtn.getAttribute('data-preset') : 'taiwan',
      a2345Rule: $('rWheelRule').value,
      tieBreak: $('rTieBreak').value,
      shootRule: $('rShootRule').value,
      homerunRule: $('rHomerunRule').value,
      foulPolicy: $('rFoulPolicy').value,
      frontTripsPts: Number($('rFrontTrips').value),
      midFullHousePts: Number($('rMidFH').value),
      midQuadsPts: Number($('rMidQuads').value),
      midSFPts: Number($('rMidSF').value),
      backQuadsPts: Number($('rBackQuads').value),
      backSFPts: Number($('rBackSF').value),
      spDragon: $('rSpDragon').checked,
      spThreeSF: $('rSpThreeSF').checked,
      spSixPairs: $('rSpSixPairs').checked,
      spThreeStraights: $('rSpThreeStraights').checked,
      spThreeFlushes: $('rSpThreeFlushes').checked,
      spExtra: $('rSpExtra').checked
    });
  }

  function openModeDialog() {
    renderSeatConfigUI();
    syncRulesToForm(state.rules);
    $('assistPolicySelect').value = state.assistPolicy;
    document.querySelectorAll('#modeSegRow .seg-btn').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-mode') === (state.mode === 'puzzle' ? 'solo' : state.mode));
    });
    $('p2pLobbyBox').hidden = state.mode !== 'p2p';
    updateP2PInfo();
    $('modeDialog').showModal();
  }

  function openPuzzleDialog() {
    const list = $('puzzleList');
    list.replaceChildren();
    for (const pz of C.PUZZLES) {
      const item = document.createElement('div');
      item.className = 'puzzle-item';
      const h = document.createElement('h3');
      h.textContent = tr(pz.titleKey);
      const p = document.createElement('p');
      p.textContent = tr(pz.descKey);
      const acts = document.createElement('div');
      acts.className = 'puzzle-item-actions';
      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'act-btn primary';
      loadBtn.textContent = tr('loadPuzzleBtn');
      loadBtn.onclick = () => {
        loadPuzzle(pz.id);
        $('puzzleDialog').close();
      };
      const qrBtn = document.createElement('button');
      qrBtn.type = 'button';
      qrBtn.className = 'act-btn';
      qrBtn.textContent = tr('sharePuzzleBtn');
      qrBtn.onclick = () => {
        $('puzzleDialog').close();
        openShareDialog(pz.id);
      };
      acts.append(loadBtn, qrBtn);
      item.append(h, p, acts);
      list.appendChild(item);
    }
    $('puzzleDialog').showModal();
  }

  function loadPuzzle(id) {
    const pz = C.resolvePuzzle(id);
    if (!pz) return;
    state.mode = 'puzzle';
    state.puzzleId = pz.id;
    state.seats = [
      { kind: 'human', level: state.globalLevel, nameKey: 'you' },
      { kind: 'ai', level: state.globalLevel, nameKey: 'west' },
      { kind: 'ai', level: state.globalLevel, nameKey: 'north' },
      { kind: 'ai', level: state.globalLevel, nameKey: 'east' }
    ];
    state.rules = C.normalizeRules(C.RULE_PRESETS[pz.rules] || C.RULE_PRESETS.taiwan);
    startNewRound({ keepPuzzle: true });
    renderRuleTag();
    showToast(tr(pz.titleKey));
  }

  function buildShareUrl(puzzleId) {
    const base = location.origin + location.pathname;
    const params = new URLSearchParams();
    if (state.mode === 'p2p' && state.roomCode) params.set('room', state.roomCode);
    const hash = new URLSearchParams();
    hash.set('r', C.encodeRules(state.rules));
    if (puzzleId) {
      hash.set('p', puzzleId);
    } else if (state.mode !== 'p2p') {
      const seat = currentViewSeat();
      const hand = state.initialHands[seat];
      if (Array.isArray(hand) && hand.length === 13) {
        hash.set('h', C.encodeHand(hand));
      }
    }
    const q = params.toString();
    return (location.protocol === 'file:' ? 'https://peterkuo.github.io/chinese-poker/' : base) +
           (q ? '?' + q : '') + '#' + hash.toString();
  }

  function openShareDialog(puzzleId) {
    const targetPuzzle = puzzleId || state.puzzleId;
    const targetUrl = buildShareUrl(targetPuzzle);
    const hasChallengeHand = !targetPuzzle && state.mode !== 'p2p' && state.initialHands[currentViewSeat()]?.length === 13;
    const desc = state.mode === 'p2p' && state.roomCode
      ? tr('shareRoomDesc', { room: state.roomCode })
      : targetPuzzle
        ? tr('sharePuzzleDesc', { title: tr(C.resolvePuzzle(targetPuzzle).titleKey) })
        : hasChallengeHand
          ? tr('shareHandDesc')
          : tr('shareDefaultDesc');
    $('shareDesc').textContent = desc;
    $('shareUrlInput').value = targetUrl;
    const qrBox = $('shareQrBox');
    qrBox.replaceChildren();
    try {
      const qr = window.QrEncode(targetUrl, 'M');
      qrBox.innerHTML = qr.toSvg({ pixelSize: 184, margin: 2 });
    } catch {
      qrBox.textContent = targetUrl;
    }
    const nativeBtn = $('shareNativeBtn');
    nativeBtn.hidden = !navigator.share;
    $('shareDialog').showModal();
  }

  function openIoDialog() {
    $('ioTextarea').value = C.exportRecord(state);
    $('ioStatus').textContent = '';
    $('ioDialog').showModal();
  }

  async function copyText(str) {
    try {
      await navigator.clipboard.writeText(str);
      showToast(tr('copiedToast'));
    } catch {
      const ta = document.createElement('textarea');
      ta.value = str;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(tr('copiedToast'));
    }
  }

  function parseInitialParams() {
    const q = new URLSearchParams(location.search);
    const h = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (h.get('r')) state.rules = C.decodeRules(h.get('r'));
    const pz = h.get('p');
    const sharedHand = h.get('h') ? C.decodeHand(h.get('h')) : null;
    const room = q.get('room');
    if (pz && C.resolvePuzzle(pz)) {
      loadPuzzle(pz);
    } else if (room && P2P) {
      initP2P({ isHost: false, roomCode: room, role: 'player', transport: 'webrtc' });
    } else if (sharedHand) {
      const hands = C.dealChallengeHands(sharedHand);
      startNewRound({ hands });
      showToast(tr('challengeLoadedToast'));
    } else {
      startNewRound();
    }
  }

  // --- Wire Events ---
  function bindEvents() {
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.onclick = () => { const d = $(btn.getAttribute('data-close')); if (d && d.open) d.close(); };
    });

    // Lane header click sets active target lane (or places picked card if swapPick active; double-click clears lane)
    ['Front', 'Middle', 'Back'].forEach(capId => {
      const key = capId.toLowerCase();
      $('laneHead' + capId).onclick = () => {
        const seat = currentViewSeat();
        if (state.swapPick && state.phase === 'arranging' && !state.isSpectator && !state.committedSettings[seat] &&
            state.drafts[seat][key].length < laneCapacity(key)) {
          placeCardIntoLane(state.swapPick.card, key);
          return;
        }
        state.targetLane = key;
        renderBoard();
      };
      $('laneHead' + capId).ondblclick = () => {
        const seat = currentViewSeat();
        if (state.phase === 'arranging' && !state.isSpectator && !state.committedSettings[seat] && state.drafts[seat][key].length) {
          pushUndo();
          state.drafts[seat][key] = [];
          state.drafts[seat].special = null;
          state.targetLane = key;
          state.lastEvalKey = '';
          renderAll();
        }
      };
    });

    $('submitBtn').onclick = () => {
      if (state.phase === 'ended' && state.showdownHidden) {
        state.showdownHidden = false;
        renderAll();
        return;
      }
      submitCurrentDraft();
    };
    $('suggestBtn').onclick = () => {
      const seat = currentViewSeat();
      if (state.phase !== 'arranging' || state.isSpectator || state.committedSettings[seat]) return;
      if (!canUseEvalForSeat(seat)) { showToast(tr('assistOff')); return; }
      const btn = $('suggestBtn');
      btn.disabled = true;
      btn.textContent = tr('suggesting');
      const roundSnap = state.roundId;
      setTimeout(() => {
        btn.textContent = tr('autoArrange');
        if (state.roundId !== roundSnap || state.phase !== 'arranging' || state.committedSettings[seat]) {
          renderBoard();
          return;
        }
        const best = AI.chooseSetting(state.initialHands[seat], 6, state.rules);
        applySettingToDraft(seat, best);
      }, 0);
    };
    $('sortBtn').onclick = () => {
      const seat = currentViewSeat();
      if (state.phase !== 'arranging' || state.isSpectator || state.committedSettings[seat]) return;
      state.sortMode = state.sortMode === 'rank' ? 'suit' : 'rank';
      $('sortBtn').textContent = state.sortMode === 'rank' ? tr('sortRank') : tr('sortSuit');
      const sorter = state.sortMode === 'suit' ? C.sortBySuit : C.sortByRank;
      const draft = state.drafts[seat];
      draft.front = sorter(draft.front);
      draft.middle = sorter(draft.middle);
      draft.back = sorter(draft.back);
      renderBoard();
      renderTray();
    };
    $('clearBtn').onclick = () => {
      const seat = currentViewSeat();
      if (state.phase !== 'arranging' || state.isSpectator || state.committedSettings[seat]) return;
      const d = state.drafts[seat];
      if (!d.front.length && !d.middle.length && !d.back.length && !d.special) return;
      pushUndo();
      state.drafts[seat] = { front: [], middle: [], back: [], special: null };
      state.targetLane = 'front';
      state.swapPick = null;
      state.lastEvalKey = '';
      renderAll();
      showToast(tr('clearedUndoHint'));
    };
    $('declareSpecialBtn').onclick = () => {
      const seat = currentViewSeat();
      const sp = C.detectSpecialHand(state.initialHands[seat], state.rules);
      if (!sp) return;
      applySettingToDraft(seat, { front: [], middle: [], back: [], special: sp.id });
    };
    $('puzzleTipBtn').onclick = () => {
      const pz = C.resolvePuzzle(state.puzzleId);
      if (pz) showToast(pz.tip);
    };

    $('undoBtn').onclick = handleUndo;
    $('redoBtn').onclick = handleRedo;
    $('undoAcceptBtn').onclick = () => {
      $('undoReqDialog').close();
      if (undoConsentCallback) { const fn = undoConsentCallback; undoConsentCallback = null; fn(); }
    };
    $('undoDeclineBtn').onclick = () => {
      $('undoReqDialog').close();
      undoConsentCallback = null;
      if (state.mode === 'p2p' && state.p2p) state.p2p.broadcast({ type: 'cp_undo_ack', accepted: false });
      showToast(tr('undoDenied'));
    };

    const toggleEval = fromMobileQuickbar => {
      state.evalOpen = !state.evalOpen;
      if (state.evalOpen) {
        switchSideTab('eval');
        if (fromMobileQuickbar) switchMobileTab('eval');
        refreshEval();
      } else {
        renderEvalBody();
      }
      renderToolbar();
    };
    $('evalToggleBtn').onclick = () => toggleEval(false);
    if ($('evalStatusTag')) $('evalStatusTag').onclick = () => toggleEval(false);
    $('newRoundBtn').onclick = () => startNewRound({ keepPuzzle: state.mode === 'puzzle' });
    $('resultNextBtn').onclick = () => startNewRound({ keepPuzzle: state.mode === 'puzzle' });
    $('resultReplayBtn').onclick = () => { state.showdownHidden = true; renderAll(); };
    if ($('resultCloseBtn')) $('resultCloseBtn').onclick = () => { state.showdownHidden = true; renderAll(); };
    $('resultShareBtn').onclick = () => openShareDialog(state.puzzleId);
    $('modeBtn').onclick = openModeDialog;
    $('shareBtn').onclick = () => openShareDialog(state.puzzleId);
    $('help').onclick = () => $('helpDialog').showModal();
    $('ioBtn').onclick = openIoDialog;
    $('puzzleBtn').onclick = openPuzzleDialog;

    // Mobile Quickbar bindings
    if ($('mUndoBtn')) $('mUndoBtn').onclick = handleUndo;
    if ($('mRedoBtn')) $('mRedoBtn').onclick = handleRedo;
    if ($('mEvalBtn')) $('mEvalBtn').onclick = () => toggleEval(true);
    if ($('mNewBtn')) $('mNewBtn').onclick = () => startNewRound({ keepPuzzle: state.mode === 'puzzle' });
    if ($('mModeBtn')) $('mModeBtn').onclick = openModeDialog;

    document.querySelectorAll('.step-btn').forEach(btn => {
      btn.onclick = () => {
        const val = btn.getAttribute('data-step');
        state.showdownStep = val === 'all' ? 'all' : Number(val);
        renderShowdown();
      };
    });

    $('resetScoreBtn').onclick = () => {
      if (state.mode === 'solo' || state.mode === 'puzzle') state.soloScores = [0, 0, 0, 0];
      else state.multiScores = [0, 0, 0, 0];
      persist();
      renderScoreboardAndLog();
      renderSeats();
    };

    // Side Tabs (Desktop) & Mobile 3 Tabs (preserves all 3-5-5 drafts & selection!)
    document.querySelectorAll('.side-tab-btn').forEach(btn => {
      btn.onclick = () => switchSideTab(btn.getAttribute('data-side-target'));
    });
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.onclick = () => switchMobileTab(btn.getAttribute('data-tab-target'));
    });

    // Mode dialog switches
    document.querySelectorAll('#modeSegRow .seg-btn').forEach(btn => {
      btn.onclick = () => {
        const m = btn.getAttribute('data-mode');
        document.querySelectorAll('#modeSegRow .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        $('p2pLobbyBox').hidden = m !== 'p2p';
      };
    });
    document.querySelectorAll('#presetSegRow .seg-btn').forEach(btn => {
      btn.onclick = () => {
        const p = btn.getAttribute('data-preset');
        syncRulesToForm(C.RULE_PRESETS[p] || C.RULE_PRESETS.taiwan);
      };
    });
    $('applyModeBtn').onclick = () => {
      const mBtn = document.querySelector('#modeSegRow .seg-btn.active');
      const nextMode = mBtn ? mBtn.getAttribute('data-mode') : 'solo';
      state.rules = readRulesFromForm();
      state.assistPolicy = $('assistPolicySelect').value;
      persist();
      renderRuleTag();
      $('modeDialog').close();
      if (nextMode !== 'p2p') {
        cleanup();
        resetRemoteSeatsToAi();
        state.roomCode = '';
        state.mode = nextMode;
        state.isSpectator = false;
        startNewRound();
      } else if (!state.p2p) {
        const code = ($('joinRoomInput').value || '').trim();
        initP2P({
          isHost: !code,
          roomCode: code || undefined,
          role: 'player',
          transport: $('p2pTransportSelect').value
        });
      }
    };

    $('createRoomBtn').onclick = () => {
      state.rules = readRulesFromForm();
      state.assistPolicy = $('assistPolicySelect').value;
      initP2P({ isHost: true, role: 'player', transport: $('p2pTransportSelect').value });
    };
    $('joinRoomBtn').onclick = () => {
      const code = ($('joinRoomInput').value || '').trim();
      if (!code) { showToast(tr('enterRoomCode')); $('joinRoomInput').focus(); return; }
      initP2P({ isHost: false, roomCode: code, role: 'player', transport: $('p2pTransportSelect').value });
    };
    $('spectateBtn').onclick = () => {
      const code = ($('joinRoomInput').value || '').trim();
      if (!code) { showToast(tr('enterRoomCode')); $('joinRoomInput').focus(); return; }
      initP2P({ isHost: false, roomCode: code, role: 'spectator', transport: $('p2pTransportSelect').value });
    };
    $('leaveToAiBtn').onclick = () => {
      if (state.p2p) { state.p2p.leaveVoluntarily(); }
      cleanup();
      resetRemoteSeatsToAi();
      state.mode = 'solo'; state.roomCode = ''; state.isSpectator = false;
      updateP2PInfo();
      startNewRound();
    };
    $('disconnectBtn').onclick = () => {
      cleanup();
      resetRemoteSeatsToAi();
      state.mode = 'solo'; state.roomCode = ''; state.isSpectator = false;
      updateP2PInfo();
      renderAll();
    };

    // Appearance controls (single source of truth in Help dialog)
    const setFelt = v => { state.felt = v; persist(); applyAppearance(); };
    const setFour = v => { state.fourColor = Boolean(v); persist(); applyAppearance(); renderBoard(); renderTray(); renderShowdown(); };
    if ($('helpFeltSelect')) $('helpFeltSelect').onchange = e => setFelt(e.target.value);
    if ($('helpFourColor')) $('helpFourColor').onchange = e => setFour(e.target.checked);
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      btn.onclick = () => { state.shellTheme = btn.dataset.swatch; persist(); applyShellTheme(); };
    });
    if ($('helpShellColor')) {
      $('helpShellColor').oninput = e => {
        state.shellTheme = 'custom';
        state.shellCustomColor = e.target.value;
        persist();
        applyShellTheme();
      };
    }

    // Desktop resizable sidebar divider
    const resizer = $('sideResizer');
    if (resizer) {
      let dragging = false;
      const moveAt = clientX => {
        const isRtl = document.documentElement.dir === 'rtl';
        const raw = isRtl ? clientX - 8 : window.innerWidth - clientX - 8;
        applySideWidth(raw);
      };
      resizer.onpointerdown = e => {
        if (window.innerWidth < 960) return;
        dragging = true;
        document.body.classList.add('resizing-side');
        try { resizer.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        e.preventDefault();
      };
      resizer.onpointermove = e => { if (dragging) moveAt(e.clientX); };
      const stopDrag = () => {
        if (!dragging) return;
        dragging = false;
        document.body.classList.remove('resizing-side');
        persist();
      };
      resizer.onpointerup = stopDrag;
      resizer.onpointercancel = stopDrag;
      resizer.ondblclick = () => { applySideWidth(336); persist(); };
      resizer.onkeydown = e => {
        if (e.key === 'ArrowLeft') { applySideWidth(state.sideWidth + (document.documentElement.dir === 'rtl' ? -16 : 16)); persist(); e.preventDefault(); }
        else if (e.key === 'ArrowRight') { applySideWidth(state.sideWidth + (document.documentElement.dir === 'rtl' ? 16 : -16)); persist(); e.preventDefault(); }
      };
      window.addEventListener('resize', () => applySideWidth(state.sideWidth));
    }

    // Record IO dialog
    $('ioCopyBtn').onclick = () => copyText($('ioTextarea').value);
    $('ioDownloadBtn').onclick = () => {
      const blob = new Blob([$('ioTextarea').value], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.setAttribute('href', url);
      a.download = 'chinese-poker-record.txt';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    $('ioImportBtn').onclick = () => {
      try {
        const rec = C.importRecord($('ioTextarea').value);
        state.rules = rec.rules;
        state.roundId = rec.roundId;
        state.puzzleId = rec.puzzleId;
        state.cryptoVerified = rec.cryptoVerified;
        state.initialHands = rec.initialHands;
        state.drafts = [0, 1, 2, 3].map(() => ({ front: [], middle: [], back: [], special: null }));
        state.commitHashes = [null, null, null, null];
        state.commitSalts = [null, null, null, null];
        state.undoStack = [];
        state.redoStack = [];
        state.swapPick = null;
        state.showdownHidden = false;
        state.showdownStep = 'all';
        state.lastEvalKey = '';
        state.evalBaseCache = null;
        state.evalBaseKey = '';
        if (rec.committedSettings.every(Boolean)) {
          state.committedSettings = rec.committedSettings;
          state.settlement = C.settleRound(rec.committedSettings, rec.rules);
          state.phase = 'ended';
        } else {
          state.committedSettings = [null, null, null, null];
          state.settlement = null;
          state.phase = 'arranging';
        }
        renderRuleTag();
        renderAll();
        $('ioStatus').textContent = tr('loadedToast');
        showToast(tr('loadedToast'));
      } catch (err) {
        $('ioStatus').textContent = tr('loadFailToast') + ': ' + err.message;
      }
    };

    // Share dialog actions
    $('shareCopyLinkBtn').onclick = () => copyText($('shareUrlInput').value);
    $('shareCopyRecordBtn').onclick = () => copyText(C.exportRecord(state));
    $('shareNativeBtn').onclick = () => {
      if (navigator.share) navigator.share({ title: tr('appTitle'), url: $('shareUrlInput').value }).catch(() => {});
    };

    $('curtainRevealBtn').onclick = () => {
      hidePassCurtain();
      renderAll();
    };

    // Escape closes dialogs; '?' opens help
    document.addEventListener('keydown', ev => {
      if (ev.key === '?' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
        const dlg = $('helpDialog');
        if (dlg && !dlg.open) dlg.showModal();
      }
    });

    // Global error escape hatch
    const showFatal = err => {
      $('fatalMsg').textContent = String(err && err.message ? err.message : err);
      $('fatalOverlay').hidden = false;
    };
    window.addEventListener('error', e => showFatal(e.error || e.message));
    window.addEventListener('unhandledrejection', e => showFatal(e.reason));
    window.addEventListener('pagehide', () => cleanup());
    $('fatalResetBtn').onclick = () => {
      try { localStorage.removeItem(STORE_KEY); } catch { /* ignore */ }
      location.replace(location.href);
    };
    $('fatalReloadBtn').onclick = () => location.replace(location.href);
  }

  // Expose update guard for site.js & test handle for Gate 6 E2E
  window.chinesePokerCanReload = () => state.phase === 'ended';
  window.ChinesePokerApp = {
    getState: () => ({
      phase: state.phase,
      mode: state.mode,
      room: state.roomCode,
      handCount: getUnplaced(currentViewSeat()).length,
      placed: {
        front: state.drafts[currentViewSeat()].front.slice(),
        middle: state.drafts[currentViewSeat()].middle.slice(),
        back: state.drafts[currentViewSeat()].back.slice(),
        special: state.drafts[currentViewSeat()].special
      },
      evalOpen: state.evalOpen,
      cryptoVerified: state.cryptoVerified,
      scores: activeScores().slice()
    }),
    loadPuzzle,
    autoArrangeNow: () => {
      const seat = currentViewSeat();
      const best = AI.chooseSetting(state.initialHands[seat], 5, state.rules);
      applySettingToDraft(seat, best);
    },
    startLocalP2P: opts => initP2P(Object.assign({ transport: 'local' }, opts)),
    startNewRound
  };

  function boot() {
    const vEl = $('version');
    if (vEl && typeof RELEASE === 'string') vEl.textContent = RELEASE + ' by TaiOne';
    initSelects();
    applyAppearance();
    bindEvents();
    applyLanguage(resolveLanguage());
    parseInitialParams();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
