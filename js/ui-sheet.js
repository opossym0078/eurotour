// Eurotour · Bottom/side sheet (places, schedule, accommodation, guide, checklist & viewpoints)

import {
  S,
  $,
  WIDE,
  RM,
  TODAY,
  TD0,
  NOWM,
  iso,
  lsGet,
  lsSet,
  escH,
  escAttr,
  setCtry,
  showToast
} from './state.js';
import { svgI, WAI } from './icons.js';
import { sunset, hv } from './geo.js';
import {
  D,
  isSingleBase,
  getTripSeq,
  ensurePlacesExtra,
  ensureGuide,
  ensureViewpoints,
  ctB,
  nm,
  shortN,
  nw,
  monFull,
  coD,
  dayObj,
  stopsOf,
  WALK_DAY_KM,
  chron,
  byC,
  ownB,
  kindOf,
  kLabel,
  gm,
  shortOf,
  siteHost,
  shortBadge,
  parkShortPrice,
  getParkData,
  vpMapUrl,
  vpParkObj,
  baseStayKind
} from './data.js';
import { MT, srcLinks, fmtD, WIc, normWxCode } from './weather.js';
import { cancelDeclutter } from './declutter.js';
import {
  showPop,
  hidePop,
  closePop,
  syncVpBtn,
  highlightScheduleTargets,
  clearScheduleHighlight,
  hasActiveScheduleHighlight,
  restoreViewBounds,
  openBookingPopover,
  closeBookingPopover
} from './map.js';
import {
  isVaultUnlocked,
  getStayVault,
  resolveDayVaultItems,
  openTicketViewer,
  renderWalletHtml,
  bindWalletEvents,
  getWalletFilterItems,
  applyWalletFilter,
  resetWalletFilter
} from './vault.js';
import {
  normalizeEntry,
  isSyncAvailable,
  getSyncStatus,
  pullChecklistSync,
  scheduleChecklistPush,
  triggerSyncNow
} from './sync.js';

const GTABS = ['chk', 'ref', 'bk'];
const TABS = ['pl', 'days', 'home'];
const PL_FILTER_CATS = [
  ['loc', 'Локации', 'lmk'],
  ['food', 'Еда', 'fod'],
  ['cof', 'Кофе', 'cof'],
  ['vp', 'Фото', 'cam', 'Фототочки']
];
const EXTRA_ICO = {
  clk: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  chv: '<path d="m6 9 6 6 6-6"/>'
};
const CHEV_DOWN_SVG =
  '<svg class="ck-chv" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

function fltIconSvg(k) {
  if (!k) return '';
  if (EXTRA_ICO[k]) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${EXTRA_ICO[k]}</svg>`;
  }
  return svgI(k, '');
}

let _PIDX = null;
const _PIDX_BY_BASE = new Map();
let _sheetSeq = 0;
let _sheetPopTimer = null;
let _sheetStripActive = false;
let _plFilter = 'all';
let _plFilterCtx = '';
let _lastWalletPublicBk = '';
let _ckDoneOpen = false;
const _ckAnimTimers = new Set();
const _ckPending = new Set();
const _bkCountdown = new Map();
const _ckCountdown = new Map();
let _ckNeedsRerender = false;
let _sheetFoldAnim = null;
let _sheetFoldPillTimer = null;
let _sheetFoldDoneTimer = null;
let _sheetInstantRaf1 = 0;
let _sheetInstantRaf2 = 0;
let _sheetInstantTimer = null;
let _sheetSlideTimer = null;
let _sheetSlideEl = null;
let _sheetSlideOnEnd = null;
let _sheetSlideOnDone = null;
let _sheetOpenAnim = null;
let _sheetOpenRaf = 0;
let _sheetOpenRaf2 = 0;
let _pendingOpenInd = null;
let _plFoldDelayTimer = null;
let _pendingSheetFlush = null;
let _activePlaceCardEl = null;
let _shStaggerEls = [];
let _shStaggerRaf = 0;
let _shStaggerTimer = null;
let _shStaggerEndAt = 0;
const SH_STAGGER_MAX = 48;
let _dockMeasureCtx = null;
let _dayDockActive = false;
let _dayDockMetricsDirty = false;
let _dayDockTotalDays = 0;
let _dayDockEntries = [];
let _dayDockPassedCnt = 0;
let _dayDockH = 0;
let _dayDockRaf = 0;
let _dayDockHideTimer = null;
const DAY_DOCK_ROW_H = 46;
const DAY_DOCK_GAP = 8;
const DAY_DOCK_H = DAY_DOCK_ROW_H + DAY_DOCK_GAP;
let _pendingOpenCtry = null;
let _sheetLandTimer = null;
let _shStaggerScroll0 = 0;
const _sDayPartsCache = new Map();
let _tabsIndRaf1 = 0;
let _tabsIndRaf2 = 0;
let _fltIndRaf1 = 0;
let _fltIndRaf2 = 0;
let _schRows = [];
let _schActiveEl = null;
let _schPinnedEl = null;
let _schPinFromPop = false;
let _schJustUnpinnedEl = null;
let _schUserCleared = false;
let _schRaf = 0;
let _mobileSchReturn = null;
let _schEventsBound = false;

function resetSheetFilters() {
  _plFilter = 'all';
  resetWalletFilter();
}

function clearActivePlaceCard() {
  if (_activePlaceCardEl) {
    _activePlaceCardEl.classList.remove('pl-act');
    _activePlaceCardEl = null;
  }
}

function setActivePlaceCard(el) {
  clearActivePlaceCard();
  if (el && el.classList) {
    el.classList.add('pl-act');
    _activePlaceCardEl = el;
  }
}

function clearSheetStagger() {
  if (_shStaggerRaf) {
    cancelAnimationFrame(_shStaggerRaf);
    _shStaggerRaf = 0;
  }
  if (_shStaggerTimer) {
    clearTimeout(_shStaggerTimer);
    _shStaggerTimer = null;
  }
  _shStaggerEndAt = 0;
  if (_shStaggerEls.length) {
    for (let i = 0; i < _shStaggerEls.length; i++) {
      const el = _shStaggerEls[i];
      if (!el) continue;
      el.classList.remove('sh-stagger', 'sh-stagger-op');
      if (el.style.animationDelay) el.style.animationDelay = '';
      if (el.style.opacity === '0') el.style.opacity = '';
    }
    _shStaggerEls = [];
  }
}

function collectSheetStaggerCandidates(sbd) {
  if (!sbd) return null;
  if (S.SGUIDE) {
    if (S.GTAB === 'chk') {
      return _ckDoneOpen
        ? sbd.querySelectorAll('.sdh, .ck-grp > .ckr, .ck-acc-btn, .ck-acc-clip > .ckr')
        : sbd.querySelectorAll('.sdh, .ck-grp > .ckr, .ck-done-box');
    }
    if (S.GTAB === 'ref') {
      return sbd.querySelectorAll('.sd:not(.sd-passed) > .sdh, .sd:not(.sd-passed) .ref-row');
    }
    return sbd.querySelectorAll(
      '.vw-hero:not(.vw-card .vw-hero), .vw-sec-hd, .vw-card, .vw-empty, .sd > .sdh, .sd > .sd-bd > .ref-tbl > .ref-row, .sd > .sd-bd > .bk-tbl > .bk-ckr'
    );
  }
  if (S.stab === 'pl') {
    return sbd.querySelectorAll(
      ':scope > .grp:not([hidden]), :scope > .kd:not([hidden]), :scope > .pl:not([hidden]), :scope > .vw-empty:not([hidden])'
    );
  }
  if (S.stab === 'days') {
    return sbd.querySelectorAll(
      '.sd:not(.sd-passed) > .sdh, .sd:not(.sd-passed) .sd-info > *, .sd:not(.sd-passed) .stl > .sr, .sd:not(.sd-passed) .stl > .sr-conn, .sd:not(.sd-passed) > .sd-bd > .sn, .sd:not(.sd-passed) > .sd-bd > .chk, .sd:not(.sd-passed) > .sd-bd > .tmr, .sd:not(.sd-passed) > .sd-bd > .ref-tbl > .ref-row, .sd:not(.sd-passed) > .sd-bd > .bk-tbl > .bk-ckr, :scope > .src'
    );
  }
  return sbd.querySelectorAll('.sdh, .hm-io, .hm-tbl > .hrw, .sd-bd > .sn');
}

function staggerSheetContent(sbd, { mode = 'tab', scrollTop = null, exactRects = false } = {}) {
  const prevEls = _shStaggerEls;
  const prevSet = mode === 'filter' && prevEls.length ? new Set(prevEls) : null;
  clearSheetStagger();
  if (RM() || !sbd || !sbd.isConnected) return;

  const cands = collectSheetStaggerCandidates(sbd);
  if (!cands || !cands.length) return;

  const isOpen = mode === 'open';
  const isFilter = mode === 'filter';
  const isMobOpen = isOpen && !WIDE();
  const initScroll = scrollTop != null ? scrollTop : isOpen ? 0 : sbd.scrollTop;
  _shStaggerScroll0 = initScroll;

  const targets = [];
  const maxTargets = SH_STAGGER_MAX;
  const useRects = exactRects || !isOpen || initScroll > 0;
  if (useRects) {
    // Single batch read — capture EVERY visible item in #sbody's viewport (0 offscreen waste, 0 static bottom rows)
    const sbdRect = sbd.getBoundingClientRect();
    const viewH = sbdRect.height || sbd.clientHeight || window.innerHeight || 720;
    if (sbdRect.height > 0 || sbdRect.width > 0) {
      const topEdge = sbdRect.top + (_dayDockActive ? _dayDockH : 0);
      const bottomEdge = sbdRect.top + viewH + 36;
      for (let i = 0; i < cands.length; i++) {
        const el = cands[i];
        if (!el || el.hidden) continue;
        const r = el.getBoundingClientRect();
        if (r.height <= 0 && r.width <= 0) continue;
        if (r.bottom <= topEdge) continue;
        if (r.top >= bottomEdge) {
          if (targets.length > 0) break;
          continue;
        }
        targets.push(el);
        if (targets.length >= maxTargets) break;
      }
    }
  }
  if (!targets.length) {
    // Zero-reflow Frame-0 open path: viewport-height-aware cap covers 100% of visible items on any screen (720p..4K & phones)
    // while #sheet.sheet-prep holds animations paused until WAAPI starts in lockstep on Frame 2.
    const vh = window.innerHeight || 900;
    const minRowPx =
      !S.SGUIDE && S.stab === 'pl' ? 62 : !S.SGUIDE && S.stab === 'days' ? 48 : 50;
    const dynCap = Math.min(maxTargets, Math.max(14, Math.ceil(vh / minRowPx) + 4));
    for (let i = 0; i < cands.length && targets.length < dynCap; i++) {
      const el = cands[i];
      if (!el || el.hidden) continue;
      targets.push(el);
    }
  }
  if (!targets.length) return;

  const baseDelay = isMobOpen ? 45 : isOpen ? 70 : isFilter ? 0 : 20;
  const rawStep = isMobOpen ? 22 : isOpen ? 26 : isFilter ? 30 : 24;
  const maxDelay = isMobOpen ? 280 : isOpen ? 500 : isFilter ? 480 : 440;
  const minStep = isMobOpen ? 12 : 16;
  const step =
    targets.length > 1
      ? Math.min(rawStep, Math.max(minStep, Math.floor((maxDelay - baseDelay) / (targets.length - 1))))
      : rawStep;

  const needRafRestart = Boolean(prevSet && targets.some(el => prevSet.has(el)));

  const start = () => {
    let lastDelay = baseDelay;
    const applied = [];
    // Batch write — GPU compositor opacity + translate on rows; transform-free opacity-only on sticky .sdh
    for (let i = 0; i < targets.length; i++) {
      const el = targets[i];
      if (!el || !el.isConnected) continue;
      if (el.style.opacity === '0') el.style.opacity = '';
      const d = Math.min(maxDelay, baseDelay + i * step);
      lastDelay = d;
      el.style.animationDelay = `${d}ms`;
      el.classList.add(el.classList.contains('sdh') ? 'sh-stagger-op' : 'sh-stagger');
      applied.push(el);
    }
    _shStaggerEls = applied;
    if (applied.length) {
      const animDur = isMobOpen ? 260 : 340;
      _shStaggerEndAt = performance.now() + lastDelay + animDur + 40;
      _shStaggerTimer = setTimeout(clearSheetStagger, lastDelay + animDur + 80);
    }
  };

  if (needRafRestart) {
    _shStaggerEls = targets;
    for (let i = 0; i < targets.length; i++) {
      if (targets[i] && targets[i].isConnected) targets[i].style.opacity = '0';
    }
    _shStaggerRaf = requestAnimationFrame(() => {
      _shStaggerRaf = 0;
      start();
    });
  } else {
    start();
  }
}

function getMultiDayDock() {
  const sheet = $('#sheet');
  return sheet ? sheet.querySelector(':scope > .sd-ext-dock.is-multi-dock') : null;
}

function clearDayDock(sbd = $('#sbody')) {
  if (_dayDockRaf) {
    cancelAnimationFrame(_dayDockRaf);
    _dayDockRaf = 0;
  }
  if (_dayDockHideTimer) {
    clearTimeout(_dayDockHideTimer);
    _dayDockHideTimer = null;
  }
  _dayDockActive = false;
  _dayDockMetricsDirty = false;
  _dayDockTotalDays = 0;
  _dayDockEntries = [];
  _dayDockPassedCnt = 0;
  _dayDockH = 0;
  document.querySelectorAll('#sheet > .sd-ext-dock').forEach(el => el.remove());
  if (sbd && sbd.isConnected) {
    sbd.classList.remove('has-day-dock', 'has-day-pinned', 'is-today');
    sbd.style.removeProperty('--sd-dock-h');
    sbd.style.removeProperty('--sd-ref-tail');
  }
}

function mountDayPinDock(sbd, pinnedHtml, { isToday = false } = {}) {
  clearDayDock(sbd);
  if (!sbd || !sbd.isConnected || !pinnedHtml) return;
  sbd.insertAdjacentHTML('beforebegin', `<div class="sd-ext-dock is-day-pin">${pinnedHtml}</div>`);
  sbd.classList.add('has-day-pinned');
  if (isToday) sbd.classList.add('is-today');
}

const DOCK_STOP_END = new Set([
  'и',
  'в',
  'во',
  'на',
  'с',
  'со',
  'к',
  'по',
  'о',
  'об',
  'у',
  'за',
  'до',
  'из',
  '+',
  ','
]);
const DOCK_GEN_LEAD = /^(?:Озеро|Остров|Гора|Перевал|Замок|Улица|Площадь)\s+/i;
const DOCK_KEEP_2WORD =
  /^(?:Тре|Сан|Сент|Лас|Нью|Сдача|Финал|Старый|Новый|Большой|Малый|Верхний|Нижний)\s+/i;

function buildDockTitleCandidates(rawTitle) {
  const t = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  const out = [];
  const add = s => {
    const cleaned = String(s || '')
      .trim()
      .replace(/[\s,+·–—-]+$/, '');
    const parts = cleaned.split(/\s+/).filter(Boolean);
    while (parts.length > 1 && DOCK_STOP_END.has(parts[parts.length - 1].toLowerCase().replace(/[.,]+$/, ''))) {
      parts.pop();
    }
    const res = parts.join(' ').trim();
    if (res && !out.includes(res)) out.push(res);
  };

  add(t);
  const noPar = t.replace(/\s*\([^)]*\)/g, '').trim();
  add(noPar);
  const noCode = noPar.replace(/\s+[A-Z0-9]{2,}-[A-Z0-9]+$/i, '').trim();
  add(noCode);

  for (const base of [noPar, noCode]) {
    const mAnd = /^(.+)\s+и\s+\S.*$/i.exec(base);
    if (mAnd) add(mAnd[1]);
  }
  const snap1 = [...out];
  for (const base of snap1) {
    if (DOCK_GEN_LEAD.test(base)) add(base.replace(DOCK_GEN_LEAD, '').trim());
  }
  const snap2 = [...out];
  for (const base of snap2) {
    const seg = base.split(/\s*[,+·–—]\s*/)[0].trim();
    if (seg && seg !== base) add(seg);
  }
  const snap3 = [...out];
  for (const base of snap3) {
    if (DOCK_GEN_LEAD.test(base)) add(base.replace(DOCK_GEN_LEAD, '').trim());
  }

  const shortest = out[out.length - 1] || t;
  const words = shortest.split(/\s+/).filter(Boolean);
  if (words.length >= 3) {
    add(words.slice(0, 2).join(' '));
  }
  const curShortest = out[out.length - 1] || shortest;
  const curWords = curShortest.split(/\s+/).filter(Boolean);
  if (curWords.length >= 2 && !DOCK_KEEP_2WORD.test(curShortest) && curWords[0].length >= 3) {
    add(curWords[0]);
  }
  return out;
}

function measureDockTextWidth(text, fontPx) {
  if (!text) return 0;
  if (!_dockMeasureCtx) {
    try {
      const c = document.createElement('canvas');
      _dockMeasureCtx = c.getContext('2d');
    } catch (e) {}
  }
  if (!_dockMeasureCtx) return text.length * fontPx * 0.62;
  const fam =
    (typeof getComputedStyle === 'function' &&
      getComputedStyle(document.documentElement).getPropertyValue('--font-heading').trim()) ||
    'Onest, system-ui, sans-serif';
  _dockMeasureCtx.font = `700 ${fontPx}px ${fam}`;
  return _dockMeasureCtx.measureText(text).width;
}

function fitDockTabTitles(entries, nextCnt, availW) {
  const gap = nextCnt >= 4 ? 5 : 6;
  const fontPx = nextCnt >= 3 ? 12 : 13;
  const padX = nextCnt === 3 ? 13 : 17;
  const tabGap = nextCnt === 3 ? 6 : 8;
  const chromeW = 30 + padX + 2 + tabGap;
  const totalGaps = gap * Math.max(0, nextCnt - 1);
  const equalTabW = (availW - totalGaps) / nextCnt;
  const equalTextW = Math.floor(equalTabW - chromeW - 3);

  const equalLabels = [];
  let allFitEqual = equalTextW >= 24;
  if (allFitEqual) {
    for (let i = 0; i < nextCnt; i++) {
      const vars = (entries[i] && entries[i].titleVariants) || [];
      let picked = '';
      for (let j = 0; j < vars.length; j++) {
        if (measureDockTextWidth(vars[j], fontPx) <= equalTextW) {
          picked = vars[j];
          break;
        }
      }
      if (!picked) {
        allFitEqual = false;
        break;
      }
      equalLabels.push(picked);
    }
  }
  if (allFitEqual) {
    return { isCompact: false, flexWeights: null, labels: equalLabels };
  }

  // Pass 2: Check if proportional flex (borrowing surplus from shorter neighbor tabs) fits all 1-2 word labels cleanly
  const usableW = availW - totalGaps;
  const minLabels = [];
  const needs = [];
  let minSum = 0;
  for (let i = 0; i < nextCnt; i++) {
    const vars = (entries[i] && entries[i].titleVariants) || [];
    const sh = vars.length ? vars[vars.length - 1] : '';
    if (!sh) return { isCompact: true, flexWeights: null, labels: new Array(nextCnt).fill('') };
    const need = Math.ceil(measureDockTextWidth(sh, fontPx) + chromeW + 4);
    minLabels.push(sh);
    needs.push(need);
    minSum += need;
  }
  if (minSum <= usableW) {
    let rem = usableW - minSum;
    const labels = [...minLabels];
    // Try upgrading tabs to fuller candidates if surplus width comfortably allows it
    for (let i = 0; i < nextCnt; i++) {
      const vars = (entries[i] && entries[i].titleVariants) || [];
      for (let j = 0; j < vars.length - 1; j++) {
        const candNeed = Math.ceil(measureDockTextWidth(vars[j], fontPx) + chromeW + 4);
        const extra = candNeed - needs[i];
        if (extra <= rem) {
          labels[i] = vars[j];
          needs[i] = candNeed;
          rem -= extra;
          break;
        }
      }
    }
    const bonus = Math.floor(rem / nextCnt);
    const weights = needs.map(n => Math.max(54, n + bonus));
    return { isCompact: false, flexWeights: weights, labels };
  }

  return { isCompact: true, flexWeights: null, labels: new Array(nextCnt).fill('') };
}

function refreshDayDockMetrics(sbd, { syncNow = false } = {}) {
  if (!_dayDockActive || !sbd || !sbd.isConnected) return;
  const sdEls = sbd.querySelectorAll(':scope > .sd[data-d], :scope > .sd[data-dock-sec]');
  const entries = [];
  // Batch read all day/section card offsets in one pass
  for (let i = 0; i < sdEls.length; i++) {
    const el = sdEls[i];
    const dayKey = el.dataset.d || '';
    const key = dayKey || el.dataset.dockSec || '';
    const hdEl = el.querySelector(':scope > .sdh');
    const top = el.offsetTop;
    const height = el.offsetHeight;
    const ttlEl = hdEl ? hdEl.querySelector('.sdt h4') : null;
    const title = ttlEl ? ttlEl.textContent.trim() : '';
    let badgeHtml = '';
    let fullTitle = title;
    let aria = `Перейти к разделу: ${title}`;
    if (dayKey) {
      const dayNum = dayKey.split('.')[0];
      const wdEl = hdEl ? hdEl.querySelector('.sdd small') : null;
      const wd = wdEl ? wdEl.textContent.trim() : '';
      badgeHtml = `<b>${escH(dayNum)}</b><small>${escH(wd)}</small>`;
      fullTitle = `${dayNum} ${wd}${title ? ' · ' + title : ''}`;
      aria = `Перейти ко дню ${dayNum} ${wd}${title ? ': ' + title : ''}`;
    } else {
      const sddEl = hdEl ? hdEl.querySelector('.sdd') : null;
      badgeHtml = sddEl ? sddEl.innerHTML : '';
    }
    entries.push({
      key,
      el,
      hdEl,
      badgeHtml,
      title,
      titleVariants: buildDockTitleCandidates(title),
      fullTitle,
      aria,
      isToday: el.classList.contains('today'),
      top,
      bottom: top + height,
      threshold: 0,
      jumpY: 0
    });
  }
  for (let i = 0; i < entries.length; i++) {
    const rawT = Math.max(1, Math.round(entries[i].bottom - DAY_DOCK_H));
    entries[i].threshold = i > 0 ? Math.max(entries[i - 1].threshold + 1, rawT) : rawT;
    entries[i].jumpY = i === 0 ? 0 : Math.max(0, Math.round(entries[i].top - DAY_DOCK_H));
  }
  if (S.SGUIDE && S.GTAB === 'ref' && entries.length >= 2) {
    const last = entries[entries.length - 1];
    const lastH = Math.max(0, last.bottom - last.top);
    const needTail = Math.max(0, Math.round(sbd.clientHeight - DAY_DOCK_H - lastH - 16));
    sbd.style.setProperty('--sd-ref-tail', needTail ? `${needTail}px` : '0px');
  } else {
    sbd.style.removeProperty('--sd-ref-tail');
  }
  _dayDockEntries = entries;
  _dayDockMetricsDirty = false;
  if (syncNow) updateDayDock(sbd, { instant: true, forceRender: true });
}

function renderDayDock(sbd, nextCnt, { instant = false, forceRender = false } = {}) {
  const dock = getMultiDayDock();
  if (!dock) return;
  const dockIn = dock.querySelector(':scope > .sd-ext-dock-in');
  if (!dockIn) return;

  if (!forceRender && nextCnt === _dayDockPassedCnt) return;

  if (_dayDockHideTimer) {
    clearTimeout(_dayDockHideTimer);
    _dayDockHideTimer = null;
  }

  _dayDockPassedCnt = nextCnt;

  for (let i = 0; i < _dayDockEntries.length; i++) {
    const el = _dayDockEntries[i].el;
    if (el) el.classList.toggle('sd-passed', i < nextCnt);
  }

  if (nextCnt <= 0) {
    _dayDockH = 0;
    sbd.style.setProperty('--sd-dock-h', '0px');
    if (instant || RM() || dock.hidden) {
      dockIn.classList.remove('is-leaving');
      dockIn.textContent = '';
      dock.hidden = true;
    } else {
      dockIn.classList.add('is-leaving');
      _dayDockHideTimer = setTimeout(() => {
        _dayDockHideTimer = null;
        if (_dayDockPassedCnt === 0 && dock.isConnected) {
          dockIn.classList.remove('is-leaving');
          dockIn.textContent = '';
          dock.hidden = true;
        }
      }, 200);
    }
    return;
  }

  dockIn.classList.remove('is-leaving');
  const animateNew = !instant && !RM();
  const availW = dock.clientWidth || sbd.clientWidth || 328;
  const fit = fitDockTabTitles(_dayDockEntries, nextCnt, availW);
  const { isCompact, flexWeights, labels } = fit;
  const isFlexFit = Boolean(flexWeights && !isCompact);

  const row = dockIn.querySelector(':scope > .sd-day-tabs');
  const existingTabs = row ? [...row.querySelectorAll(':scope > .sd-dtab')] : [];
  const keysMatchPrefix =
    Boolean(row) &&
    existingTabs.length > 0 &&
    existingTabs.every(
      (btn, idx) => idx >= nextCnt || (_dayDockEntries[idx] && btn.dataset.jumpDay === _dayDockEntries[idx].key)
    );

  const buildTabHtml = (it, idx, isNew, isFirstOpen) => {
    const animCls = isNew ? (isFirstOpen ? ' is-new-dock' : ' is-new') : '';
    const styleAttr = isFlexFit ? ` style="--tab-w:${flexWeights[idx]}"` : '';
    const lbl = labels[idx] || '';
    return `<button type="button" class="sd-dtab${it.isToday ? ' is-today' : ''}${animCls}"${styleAttr} data-jump-day="${escAttr(it.key)}" title="${escAttr(it.fullTitle)}" aria-label="${escAttr(it.aria)}"><span class="sd-dt-badge">${it.badgeHtml}</span><span class="sd-dt-ttl">${escH(lbl)}</span></button>`;
  };

  if (!row || !keysMatchPrefix || (forceRender && !existingTabs.length)) {
    let tabsHtml = '';
    for (let i = 0; i < nextCnt; i++) {
      tabsHtml += buildTabHtml(_dayDockEntries[i], i, animateNew && !forceRender, true);
    }
    dockIn.innerHTML = `<div class="sd-day-tabs${isCompact ? ' is-compact' : ''}${isFlexFit ? ' is-flex-fit' : ''}" data-cnt="${nextCnt}">${tabsHtml}</div>`;
  } else {
    row.dataset.cnt = String(nextCnt);
    row.classList.toggle('is-compact', isCompact);
    row.classList.toggle('is-flex-fit', isFlexFit);
    for (let i = existingTabs.length - 1; i >= nextCnt; i--) {
      existingTabs[i].remove();
    }
    const keepCnt = Math.min(existingTabs.length, nextCnt);
    for (let i = 0; i < keepCnt; i++) {
      const btn = existingTabs[i];
      if (isFlexFit) btn.style.setProperty('--tab-w', String(flexWeights[i]));
      else btn.style.removeProperty('--tab-w');
      const ttlSpan = btn.querySelector('.sd-dt-ttl');
      const nextLbl = labels[i] || '';
      if (ttlSpan && ttlSpan.textContent !== nextLbl) ttlSpan.textContent = nextLbl;
    }
    if (nextCnt > existingTabs.length) {
      let addHtml = '';
      for (let i = existingTabs.length; i < nextCnt; i++) {
        addHtml += buildTabHtml(_dayDockEntries[i], i, animateNew, false);
      }
      if (addHtml) row.insertAdjacentHTML('beforeend', addHtml);
    }
  }

  dock.hidden = false;
  _dayDockH = DAY_DOCK_H;
  sbd.style.setProperty('--sd-dock-h', `${DAY_DOCK_H}px`);
}

function updateDayDock(sbd, { instant = false, forceRender = false } = {}) {
  if (!_dayDockActive || !sbd || !sbd.isConnected) return;
  if (_dayDockMetricsDirty || !_dayDockEntries.length) {
    refreshDayDockMetrics(sbd, { syncNow: false });
  }
  if (!_dayDockEntries.length) return;
  const maxPassable = S.SGUIDE ? Math.max(0, _dayDockEntries.length - 1) : _dayDockEntries.length;
  const st = sbd.scrollTop;
  let nextCnt = 0;
  for (let i = 0; i < maxPassable; i++) {
    if (st >= _dayDockEntries[i].threshold) nextCnt = i + 1;
    else break;
  }
  renderDayDock(sbd, nextCnt, { instant, forceRender });
}

function scheduleDayDockUpdate(sbd) {
  if (!_dayDockActive || _dayDockRaf) return;
  _dayDockRaf = requestAnimationFrame(() => {
    _dayDockRaf = 0;
    if (!_dayDockActive || !sbd || !sbd.isConnected) return;
    updateDayDock(sbd, { instant: false });
  });
}

function initDayDock(sbd, totalDays, { deferMetrics = false, ariaLabel = 'Предыдущие дни' } = {}) {
  clearDayDock(sbd);
  if (!sbd || !sbd.isConnected || totalDays < 2) return;
  sbd.insertAdjacentHTML(
    'beforebegin',
    `<div class="sd-ext-dock is-multi-dock" aria-label="${escAttr(ariaLabel)}" hidden><div class="sd-ext-dock-in"></div></div>`
  );
  _dayDockActive = true;
  _dayDockTotalDays = totalDays;
  sbd.classList.add('has-day-dock');
  sbd.style.setProperty('--sd-dock-h', '0px');
  if (deferMetrics) {
    _dayDockMetricsDirty = true;
  } else {
    refreshDayDockMetrics(sbd, { syncNow: false });
  }
}

function jumpToDockedDay(sbd, dayKey) {
  if (!sbd || !dayKey) return;
  if (_pendingSheetFlush) flushPendingSheetContent({ sync: true });
  if (_dayDockMetricsDirty || !_dayDockEntries.length) {
    refreshDayDockMetrics(sbd, { syncNow: false });
  }
  const entry = _dayDockEntries.find(x => x.key === dayKey);
  if (!entry) return;
  const targetY = Math.max(0, entry.jumpY);
  if (typeof sbd.scrollTo === 'function') {
    sbd.scrollTo({ top: targetY, behavior: RM() ? 'auto' : 'smooth' });
  } else {
    sbd.scrollTop = targetY;
  }
  if (RM()) updateDayDock(sbd, { instant: true });
}

function cancelSheetLandTimer() {
  if (_sheetLandTimer) {
    clearTimeout(_sheetLandTimer);
    _sheetLandTimer = null;
  }
}

function cancelSheetOpenRaf() {
  if (_sheetOpenRaf) {
    cancelAnimationFrame(_sheetOpenRaf);
    _sheetOpenRaf = 0;
  }
  if (_sheetOpenRaf2) {
    cancelAnimationFrame(_sheetOpenRaf2);
    _sheetOpenRaf2 = 0;
  }
  _pendingOpenInd = null;
  const sh = $('#sheet');
  if (sh) sh.classList.remove('sheet-prep');
}

function cancelPlFoldDelay() {
  if (_plFoldDelayTimer) {
    clearTimeout(_plFoldDelayTimer);
    _plFoldDelayTimer = null;
  }
}

function cancelPendingSheetFlush() {
  if (_pendingSheetFlush) {
    if (_pendingSheetFlush.rafId) cancelAnimationFrame(_pendingSheetFlush.rafId);
    if (_pendingSheetFlush.timerId) clearTimeout(_pendingSheetFlush.timerId);
    _pendingSheetFlush = null;
  }
}

function flushPendingSheetContent({ sync = false } = {}) {
  const job = _pendingSheetFlush;
  if (!job) return;
  if (job.seq !== _sheetSeq || job.tripSeq !== getTripSeq()) {
    cancelPendingSheetFlush();
    return;
  }
  if (sync) {
    cancelPendingSheetFlush();
    job.flushAll();
    return;
  }
  if (job.rafId || job.timerId) return;
  const step = () => {
    if (_pendingSheetFlush !== job) return;
    job.rafId = 0;
    job.timerId = 0;
    if (job.seq !== _sheetSeq || job.tripSeq !== getTripSeq()) {
      _pendingSheetFlush = null;
      return;
    }
    const more = job.runStep();
    if (more && _pendingSheetFlush === job) {
      // Pace offscreen chunks (~28ms apart) so immediate user scrolling stays silky
      job.timerId = setTimeout(() => {
        if (_pendingSheetFlush !== job) return;
        job.timerId = 0;
        job.rafId = requestAnimationFrame(step);
      }, 28);
    } else if (_pendingSheetFlush === job) {
      _pendingSheetFlush = null;
    }
  };
  job.rafId = requestAnimationFrame(step);
}

function onSheetOpenLanded(seq, tripSeq, sheet) {
  if (seq !== _sheetSeq || tripSeq !== getTripSeq() || !sheet || !sheet.classList.contains('on')) return;
  cancelSheetLandTimer();
  const finishPostLand = () => {
    _sheetLandTimer = null;
    if (seq !== _sheetSeq || tripSeq !== getTripSeq() || !sheet.classList.contains('on')) return;
    const tInd = $('#tabs > .tabs-ind');
    if (tInd && tInd.style.transition) tInd.style.transition = '';
    const fInd = $('#sheet > .pl-flt > .pl-flt-ind');
    if (fInd && fInd.style.transition) fInd.style.transition = '';
    if (_pendingOpenCtry) {
      const cc = _pendingOpenCtry;
      _pendingOpenCtry = null;
      if (WIDE()) setCtry(cc);
    }
    if (_dayDockActive && _dayDockMetricsDirty) {
      refreshDayDockMetrics($('#sbody'), { syncNow: false });
    }
    const flt = $('#sheet > .pl-flt');
    if (flt && flt.isConnected && !flt.classList.contains('ind-ready')) {
      syncFilterInd(flt, false);
    }
    if (S.SGUIDE && S.GTAB === 'chk') {
      pullChecklistSync();
    }
    if (WIDE() && !S.SGUIDE && S.stab === 'days') {
      const sbdEl = $('#sbody');
      if (_schPinnedEl && sbdEl && sbdEl.contains(_schPinnedEl)) {
        _schRows = [...sbdEl.querySelectorAll('.sd[data-d] .sr.sr-i, .sd[data-d] .sr-conn.sr-i')];
      } else if (_schUserCleared) {
        _schRows = sbdEl ? [...sbdEl.querySelectorAll('.sd[data-d] .sr.sr-i, .sd[data-d] .sr-conn.sr-i')] : [];
      } else {
        initScheduleSyncForBody(sbdEl);
      }
    }
    const job = _pendingSheetFlush;
    if (job && job.seq === seq && job.tripSeq === tripSeq) {
      job.landed = true;
      flushPendingSheetContent({ sync: RM() });
    }
  };
  if (RM()) {
    finishPostLand();
    return;
  }
  // Delay until both slide landing & visible stagger finish cleanly before offscreen streaming
  const staggerWait = _shStaggerEndAt ? Math.max(0, Math.ceil(_shStaggerEndAt - performance.now())) : 0;
  _sheetLandTimer = setTimeout(finishPostLand, Math.max(90, staggerWait));
}

function cancelSheetInstantRafs() {
  if (_sheetInstantRaf1) {
    cancelAnimationFrame(_sheetInstantRaf1);
    _sheetInstantRaf1 = 0;
  }
  if (_sheetInstantRaf2) {
    cancelAnimationFrame(_sheetInstantRaf2);
    _sheetInstantRaf2 = 0;
  }
  if (_sheetInstantTimer) {
    clearTimeout(_sheetInstantTimer);
    _sheetInstantTimer = null;
  }
}

function clearSheetSlideAnim() {
  if (_sheetSlideTimer) {
    clearTimeout(_sheetSlideTimer);
    _sheetSlideTimer = null;
  }
  if (_sheetOpenAnim) {
    const a = _sheetOpenAnim;
    _sheetOpenAnim = null;
    try {
      a.onfinish = null;
      a.oncancel = null;
      a.cancel();
    } catch (e) {}
  }
  if (_sheetSlideEl && _sheetSlideOnEnd) {
    _sheetSlideEl.removeEventListener('transitionend', _sheetSlideOnEnd);
  }
  const el = _sheetSlideEl || $('#sheet');
  if (el) el.classList.remove('sheet-anim', 'sheet-waapi');
  _sheetSlideEl = null;
  _sheetSlideOnEnd = null;
  _sheetSlideOnDone = null;
}

function startSheetOpenWaapi(sheet, seq, tripSeq) {
  clearSheetSlideAnim();
  if (!sheet || RM() || typeof sheet.animate !== 'function') {
    onSheetOpenLanded(seq, tripSeq, sheet);
    return;
  }
  sheet.classList.add('sheet-anim', 'sheet-waapi');
  const fromTr = WIDE() ? 'translate3d(calc(-100% - 24px), 0, 0)' : 'translate3d(0, 100%, 0)';
  const dur = WIDE() ? 420 : 360;
  let anim = null;
  try {
    anim = sheet.animate(
      [{ transform: fromTr }, { transform: 'translate3d(0, 0, 0)' }],
      { duration: dur, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' }
    );
  } catch (e) {}
  if (!anim) {
    sheet.classList.remove('sheet-anim', 'sheet-waapi');
    onSheetOpenLanded(seq, tripSeq, sheet);
    return;
  }
  _sheetSlideEl = sheet;
  _sheetOpenAnim = anim;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearSheetSlideAnim();
    onSheetOpenLanded(seq, tripSeq, sheet);
  };
  anim.onfinish = finish;
  _sheetSlideTimer = setTimeout(finish, dur + 220);
}

function startSheetSlideAnim(sheet, fallbackMs = 480, onDone = null) {
  clearSheetSlideAnim();
  if (!sheet || RM()) {
    if (typeof onDone === 'function') onDone();
    return;
  }
  sheet.classList.add('sheet-anim');
  const finish = () => {
    const cb = _sheetSlideOnDone;
    clearSheetSlideAnim();
    if (typeof cb === 'function') cb();
  };
  const onEnd = ev => {
    if (ev.target !== sheet || ev.propertyName !== 'transform') return;
    finish();
  };
  _sheetSlideEl = sheet;
  _sheetSlideOnEnd = onEnd;
  _sheetSlideOnDone = onDone;
  sheet.addEventListener('transitionend', onEnd);
  _sheetSlideTimer = setTimeout(finish, fallbackMs);
}

function clearSheetFoldStyles(sheet) {
  if (!sheet) return;
  const st = sheet.style;
  if (st.transformOrigin) st.transformOrigin = '';
  if (st.transform) st.transform = '';
  if (st.opacity) st.opacity = '';
  if (st.visibility) st.visibility = '';
  if (st.boxShadow) st.boxShadow = '';
  if (st.backgroundColor) st.backgroundColor = '';
  if (st.borderRadius) st.borderRadius = '';
  if (st.pointerEvents) st.pointerEvents = '';
  if (st.willChange) st.willChange = '';
}

function cancelSheetFoldAnim() {
  clearSheetSlideAnim();
  if (_sheetFoldPillTimer) {
    clearTimeout(_sheetFoldPillTimer);
    _sheetFoldPillTimer = null;
  }
  if (_sheetFoldDoneTimer) {
    clearTimeout(_sheetFoldDoneTimer);
    _sheetFoldDoneTimer = null;
  }
  cancelSheetInstantRafs();
  const anim = _sheetFoldAnim;
  _sheetFoldAnim = null;
  if (anim) {
    try {
      anim.onfinish = null;
      anim.oncancel = null;
      anim.cancel();
    } catch (e) {}
  }
  const sheet = $('#sheet');
  if (sheet) {
    sheet.style.transition = '';
    clearSheetFoldStyles(sheet);
  }
}

function schedCkTimer(fn, ms) {
  const id = setTimeout(() => {
    _ckAnimTimers.delete(id);
    fn();
  }, ms);
  _ckAnimTimers.add(id);
  return id;
}

function cancelChecklistAnims() {
  for (const id of _ckAnimTimers) clearTimeout(id);
  _ckAnimTimers.clear();
  _ckPending.clear();
  _ckNeedsRerender = false;
}

function flushPendingBkCountdowns() {
  if (_bkCountdown.size) {
    const entries = [..._bkCountdown.values()];
    _bkCountdown.clear();
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      clearTimeout(entry.timerId);
      setChk(entry.id, true, entry.defaultDone, entry.tripId);
    }
  }
  if (_ckCountdown.size) {
    const entries = [..._ckCountdown.values()];
    _ckCountdown.clear();
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      clearTimeout(entry.timerId);
      setChk(entry.id, entry.targetOn, entry.defaultDone, entry.tripId);
    }
  }
}

function syncWalletPendingMeta(sbd) {
  const freshPublic = buildPublicBkHtml();
  _lastWalletPublicBk = freshPublic;
  const vw = sbd && sbd.querySelector('.vw-root');
  if (vw) vw._pendingBkHtml = freshPublic;
  const flt = $('#sheet > .pl-flt.vw-flt');
  if (flt) {
    const pendCnt = bkPendingAll().length;
    const pendBtn = flt.querySelector('.pl-fchip[data-wflt="pending"]');
    if (pendBtn) {
      const cntEl = pendBtn.querySelector('.pl-fcnt');
      if (cntEl) cntEl.textContent = String(pendCnt);
    }
  }
  return freshPublic;
}

function finishEmptyBkCard(sbd, bkCard, inWallet) {
  if (!bkCard || !bkCard.isConnected) return;
  if (inWallet && sbd && sbd.isConnected) {
    const freshPublic = syncWalletPendingMeta(sbd);
    const applied = applyWalletFilter(sbd, 'pending', freshPublic);
    mountWalletFilterBar(sbd, freshPublic, { animate: false, syncIndNow: true });
    if (applied !== 'pending') {
      const vw = sbd.querySelector('.vw-root');
      if (vw) bindWalletEvents(sbd, { pendingBkHtml: freshPublic, externalFilters: true });
    }
    return;
  }
  if (S.SGUIDE && S.GTAB === 'bk') {
    bkCard.outerHTML = '<div class="vw-empty">Все брони и слоты отмечены в чеклисте</div>';
    return;
  }
  if (RM()) {
    bkCard.remove();
    return;
  }
  const ch = bkCard.offsetHeight;
  bkCard.style.height = `${ch}px`;
  bkCard.classList.add('bk-card-out');
  schedCkTimer(() => {
    if (!bkCard.isConnected) return;
    bkCard.classList.add('bk-card-collapse');
    bkCard.style.height = '0px';
  }, 160, '__bk_card__');
  schedCkTimer(() => {
    if (bkCard.isConnected) bkCard.remove();
  }, 380, '__bk_card__');
}

function commitBkRow(id) {
  const entry = _bkCountdown.get(id);
  if (!entry) return;
  _bkCountdown.delete(id);
  setChk(entry.id, true, entry.defaultDone, entry.tripId);
  const sbd = $('#sbody');
  const { rowEl, bkCard, inWallet } = entry;
  if (inWallet && sbd && sbd.isConnected) syncWalletPendingMeta(sbd);
  if (!rowEl || !rowEl.isConnected) return;
  if (RM()) {
    rowEl.remove();
    if (bkCard && bkCard.isConnected && !bkCard.querySelector('[data-bk-ck]')) {
      finishEmptyBkCard(sbd, bkCard, inWallet);
    }
    return;
  }
  _ckPending.add(id);
  rowEl.style.pointerEvents = 'none';
  rowEl.classList.remove('ck-wait');
  const h = rowEl.offsetHeight;
  rowEl.style.height = `${h}px`;
  rowEl.style.overflow = 'hidden';
  rowEl.classList.add('ck-out');
  schedCkTimer(() => {
    if (!rowEl.isConnected) return;
    rowEl.classList.add('ck-collapse');
    rowEl.style.height = '0px';
  }, 180, id);
  schedCkTimer(() => {
    _ckPending.delete(id);
    if (rowEl.isConnected) rowEl.remove();
    if (bkCard && bkCard.isConnected && !bkCard.querySelector('[data-bk-ck]')) {
      finishEmptyBkCard(sbd, bkCard, inWallet);
    }
  }, 400, id);
}

function updateChecklistHeaderCounts(card) {
  if (!card || !card.isConnected) return;
  const stNow = chkState();
  const list = D.CHECKLIST || [];
  let doneCnt = 0;
  for (let i = 0; i < list.length; i++) {
    if (isChkDone(list[i], stNow)) doneCnt++;
  }
  const todoCnt = list.length - doneCnt;
  const pct = list.length ? Math.round((doneCnt / list.length) * 100) : 0;
  const subEl = card.querySelector('.ck-sub');
  if (subEl) subEl.textContent = `Осталось ${todoCnt} · выполнено ${doneCnt} из ${list.length}`;
  const barFill = card.querySelector('.ck-pbar > i');
  if (barFill) barFill.style.width = `${pct}%`;
  const accLbl = card.querySelector('.ck-acc-lbl');
  if (accLbl) accLbl.textContent = `Выполнено · ${doneCnt}`;
}

function rerenderChecklistCard(sbd) {
  _ckNeedsRerender = false;
  const sh = $('#sheet');
  if (!sh || !sh.classList.contains('on') || !S.SGUIDE || S.GTAB !== 'chk' || !sbd) return;
  cancelPendingSheetFlush();
  const curCard = sbd.querySelector('.ck-card');
  const prevScroll = sbd.scrollTop;
  if (curCard) curCard.innerHTML = renderChecklistInnerHtml();
  else sbd.innerHTML = renderChecklistHtml();
  sbd.scrollTop = prevScroll;
}

function commitChkRow(id) {
  const entry = _ckCountdown.get(id);
  if (!entry) return;
  _ckCountdown.delete(id);
  setChk(entry.id, entry.targetOn, entry.defaultDone, entry.tripId);
  const curTripId = (S.TRIP && S.TRIP.id) || 'eurotour';
  if (entry.tripId !== curTripId) return;
  const sbd = $('#sbody');
  const { rowEl } = entry;
  const card = (rowEl && rowEl.isConnected && rowEl.closest('.ck-card')) || (sbd && sbd.querySelector('.ck-card'));
  updateChecklistHeaderCounts(card);
  if (!rowEl || !rowEl.isConnected) return;
  if (RM()) {
    if (_ckCountdown.size === 0 && _ckPending.size === 0) {
      rerenderChecklistCard(sbd);
    } else {
      _ckNeedsRerender = true;
      rowEl.remove();
    }
    return;
  }
  _ckPending.add(id);
  rowEl.style.pointerEvents = 'none';
  rowEl.classList.remove('ck-wait');
  const h = rowEl.offsetHeight;
  rowEl.style.height = `${h}px`;
  rowEl.style.overflow = 'hidden';
  rowEl.classList.add('ck-out');
  schedCkTimer(() => {
    if (!rowEl.isConnected) return;
    rowEl.classList.add('ck-collapse');
    rowEl.style.height = '0px';
  }, 180, id);
  schedCkTimer(() => {
    _ckPending.delete(id);
    if (_ckPending.size > 0 || _ckCountdown.size > 0) {
      _ckNeedsRerender = true;
      if (rowEl.isConnected) rowEl.remove();
      return;
    }
    rerenderChecklistCard(sbd);
  }, 400, id);
}

function clearScheduleRowClasses() {
  if (_schPinnedEl) {
    _schPinnedEl.classList.remove('sr-pin', 'sr-act');
    _schPinnedEl = null;
  }
  if (_schActiveEl) {
    _schActiveEl.classList.remove('sr-act');
    _schActiveEl = null;
  }
  _schPinFromPop = false;
  _schJustUnpinnedEl = null;
}

function handlePopClosed() {
  clearActivePlaceCard();
  if (_schPinFromPop) {
    _schPinFromPop = false;
    if (_schPinnedEl) {
      _schPinnedEl.classList.remove('sr-pin');
      _schPinnedEl = null;
    }
  }
}

function hideMobileSchedulePill() {
  const pill = $('#schBack');
  if (pill) {
    pill.hidden = true;
    pill.classList.remove('on');
  }
  document.body.classList.remove('sch-back-on');
}

function showMobileSchedulePill(ctx) {
  const pill = $('#schBack');
  if (!pill || !ctx || WIDE()) return;
  const lblEl = pill.querySelector('.schb-lbl');
  const txtEl = $('#schBackTxt');
  const sepEl = pill.querySelector('.schb-sep');
  const snippet = [ctx.time, ctx.title].filter(Boolean).join(' · ');
  if (lblEl) lblEl.textContent = ctx.kindLabel || 'Расписание';
  if (txtEl) txtEl.textContent = snippet;
  if (sepEl) sepEl.hidden = !snippet;
  if (ctx.cc) pill.dataset.ctry = ctx.cc;
  else delete pill.dataset.ctry;
  pill.classList.remove('on');
  pill.hidden = false;
  pill.classList.add('on');
  document.body.classList.add('sch-back-on');
}

function collapseSheetToSchedulePill(ctx) {
  const sheet = $('#sheet');
  if (RM() || !sheet || typeof sheet.animate !== 'function' || WIDE()) {
    closeSheet({ keepSchedule: true, keepFilter: true, instant: RM(), _fromFold: true });
    showMobileSchedulePill(ctx);
    return;
  }
  if (_sheetFoldAnim) return;
  cancelSheetFoldAnim();
  flushPendingBkCountdowns();
  cancelChecklistAnims();
  const topEl = $('#top');
  const topRect = topEl ? topEl.getBoundingClientRect() : null;
  const sheetRect = sheet.getBoundingClientRect();
  const targetTop = topRect && topRect.height > 0 ? topRect.bottom + 8 : (S.topH || 90) + 8;
  const dy = Math.round(targetTop - sheetRect.top);
  S.actions.flushSheetCardSync && S.actions.flushSheetCardSync();
  document.body.classList.remove('sheet-open', 'sheet-settled');
  sheet.classList.add('sheet-anim');
  sheet.style.transformOrigin = '50% 0%';
  sheet.style.pointerEvents = 'none';
  sheet.style.willChange = 'transform, opacity';
  let anim;
  try {
    anim = sheet.animate(
      [
        {
          transform: 'translate3d(0, 0, 0) scale(1, 1)',
          opacity: 1
        },
        {
          transform: `translate3d(0, ${dy}px, 0) scale(0.92, 0.08)`,
          opacity: 0
        }
      ],
      {
        duration: 260,
        easing: 'cubic-bezier(.32, .72, 0, 1)',
        fill: 'forwards'
      }
    );
  } catch (e) {
    clearSheetFoldStyles(sheet);
    closeSheet({ keepSchedule: true, keepFilter: true, _fromFold: true });
    showMobileSchedulePill(ctx);
    return;
  }
  _sheetFoldAnim = anim;
  let pillShown = false;
  const revealPill = () => {
    if (pillShown) return;
    pillShown = true;
    if (_mobileSchReturn === ctx) showMobileSchedulePill(ctx);
  };
  _sheetFoldPillTimer = setTimeout(() => {
    _sheetFoldPillTimer = null;
    if (_sheetFoldAnim !== anim) return;
    revealPill();
  }, 110);
  let finished = false;
  const finishFold = () => {
    if (finished || _sheetFoldAnim !== anim) return;
    finished = true;
    revealPill();
    closeSheet({ keepSchedule: true, keepFilter: true, instant: true, _fromFold: true });
  };
  anim.onfinish = finishFold;
  _sheetFoldDoneTimer = setTimeout(finishFold, 320);
}

function handleExternalScheduleCleared() {
  cancelPlFoldDelay();
  const wasFolding = Boolean(_sheetFoldAnim);
  clearScheduleRowClasses();
  _schUserCleared = true;
  hideMobileSchedulePill();
  _mobileSchReturn = null;
  if (wasFolding) closeSheet({ keepSchedule: false, instant: true });
}

export function hasMobileScheduleReturn() {
  return Boolean(_mobileSchReturn);
}

export function clearMobileScheduleReturn({ restoreBounds = false } = {}) {
  cancelPlFoldDelay();
  const wasFolding = Boolean(_sheetFoldAnim);
  const dayKey = (_mobileSchReturn && _mobileSchReturn.dayKey) || '';
  _mobileSchReturn = null;
  hideMobileSchedulePill();
  clearScheduleRowClasses();
  clearScheduleHighlight({ silent: true, restoreBaseView: restoreBounds });
  if (wasFolding) closeSheet({ keepSchedule: false, instant: true });
  if (restoreBounds && S.DAY && dayKey === S.DAY) restoreViewBounds(dayKey);
}

export function dismissScheduleFocus() {
  cancelPlFoldDelay();
  const wasFolding = Boolean(_sheetFoldAnim);
  const hasMob = Boolean(_mobileSchReturn);
  const wasFromPlaces = Boolean(_mobileSchReturn && _mobileSchReturn.fromPlaces);
  const hasHl = typeof hasActiveScheduleHighlight === 'function' && hasActiveScheduleHighlight();
  if (!hasMob && !hasHl && !wasFolding) return false;
  const dayKey = (_mobileSchReturn && _mobileSchReturn.dayKey) || S.DAY || '';
  _mobileSchReturn = null;
  clearTimeout(_sheetPopTimer);
  _sheetPopTimer = null;
  hideMobileSchedulePill();
  clearScheduleRowClasses();
  clearScheduleHighlight({ silent: true, restoreBaseView: !wasFromPlaces });
  if (wasFolding) closeSheet({ keepSchedule: false, instant: true });
  if (wasFromPlaces) closePop();
  else if (S.DAY && dayKey === S.DAY) restoreViewBounds(dayKey);
  return true;
}

function stopScheduleSync({ silent = true, restoreBaseView = true } = {}) {
  if (_schRaf) {
    cancelAnimationFrame(_schRaf);
    _schRaf = 0;
  }
  clearScheduleRowClasses();
  _schRows = [];
  clearScheduleHighlight({ silent, restoreBaseView });
}

function extractScheduleRowPayload(srEl) {
  if (!srEl) return null;
  const sd = srEl.closest('.sd[data-d]');
  const dayKey = (sd && sd.dataset.d) || S.SDAY || '';
  if (!dayKey) return null;
  const rawPlaces = srEl.dataset.sp || '';
  const places = rawPlaces ? rawPlaces.split('|').filter(Boolean) : [];
  const legText = srEl.dataset.sl || '';
  const rawTi = srEl.dataset.ti || '';
  let legTi = null;
  if (rawTi) {
    const parts = rawTi.split(',').map(Number);
    if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      legTi = [Math.trunc(parts[0]), Math.trunc(parts[1])];
    }
  }
  const legMode = srEl.dataset.sm || '';
  const rawKm = srEl.dataset.skm;
  const legKm = rawKm != null && rawKm !== '' && Number.isFinite(Number(rawKm)) ? Number(rawKm) : null;
  const rowIdx = srEl.dataset.ri != null ? Number(srEl.dataset.ri) : -1;
  const rowTotal = srEl.dataset.rt != null ? Number(srEl.dataset.rt) : 0;
  const tmEl = srEl.querySelector('.sr-tm');
  const time = (srEl.dataset.st || '').trim() || (tmEl ? tmEl.textContent.trim() : '');
  const hdEl = srEl.querySelector('.sr-h') || srEl.querySelector('.sr-cpill') || srEl.querySelector('b');
  const title =
    (srEl.dataset.sh || '').trim() || (hdEl ? hdEl.textContent.replace(/\s+/g, ' ').trim() : '');
  return { dayKey, places, legText, legTi, legMode, legKm, rowIdx, rowTotal, time, title };
}

function activateScheduleRow(srEl, opts = {}) {
  if (!WIDE() || !srEl) return;
  const cfg = typeof opts === 'boolean' ? { pan: opts, wave: true, pin: opts } : opts;
  const pan = Boolean(cfg.pan);
  const wave = cfg.wave !== false;
  const pin = Boolean(cfg.pin);
  const extraPlaces = Array.isArray(cfg.extraPlaces) ? cfg.extraPlaces : null;
  if (_schActiveEl === srEl && !pan && !pin && !(extraPlaces && extraPlaces.length)) return;
  const payload = extractScheduleRowPayload(srEl);
  if (!payload) return;
  const places =
    extraPlaces && extraPlaces.length ? [...new Set([...payload.places, ...extraPlaces])] : payload.places;
  const hasDayData = Boolean(payload.dayKey && D.DAYPLAN && D.DAYPLAN[payload.dayKey]);
  if (pin && !places.length && (!hasDayData || (!payload.legText && !payload.legTi))) return;
  if (_schActiveEl && _schActiveEl !== srEl) _schActiveEl.classList.remove('sr-act');
  _schActiveEl = srEl;
  srEl.classList.add('sr-act');
  if (pin) {
    if (_schPinnedEl && _schPinnedEl !== srEl) _schPinnedEl.classList.remove('sr-pin');
    _schPinnedEl = srEl;
    _schPinFromPop = Boolean(cfg.fromPop);
    srEl.classList.add('sr-pin');
  }
  const ok = highlightScheduleTargets(payload.dayKey, {
    places,
    legText: payload.legText,
    legTi: payload.legTi,
    legMode: payload.legMode,
    legKm: payload.legKm,
    rowIdx: payload.rowIdx,
    rowTotal: payload.rowTotal,
    pan,
    wave,
    mobile: false
  });
  if (ok === false) clearScheduleRowClasses();
}

function pickScrollScheduleRow(sbd) {
  if (!sbd || !_schRows.length) return null;
  if (sbd.scrollTop <= 6) return _schRows[0];
  if (sbd.scrollTop + sbd.clientHeight >= sbd.scrollHeight - 6) return _schRows[_schRows.length - 1];
  const rect = sbd.getBoundingClientRect();
  const topInset = _dayDockActive ? _dayDockH : 0;
  const focusY = rect.top + topInset + (rect.height - topInset) * 0.34;
  let best = null;
  let bestDist = Infinity;
  for (const el of _schRows) {
    const r = el.getBoundingClientRect();
    if (r.bottom < rect.top + topInset || r.top > rect.bottom) continue;
    const cy = (r.top + r.bottom) * 0.5;
    const dist = Math.abs(cy - focusY);
    if (dist < bestDist) {
      bestDist = dist;
      best = el;
    }
  }
  return best || _schRows[0];
}

function initScheduleSyncForBody(sbd) {
  stopScheduleSync({ silent: true });
  if (!WIDE() || !sbd || S.SGUIDE || S.stab !== 'days') return;
  _schRows = [...sbd.querySelectorAll('.sd[data-d] .sr.sr-i, .sd[data-d] .sr-conn.sr-i')];
  if (!_schRows.length) return;
  const nowEl = _schRows.find(el => el.classList.contains('nw'));
  const target = nowEl || pickScrollScheduleRow(sbd);
  if (target) activateScheduleRow(target, { pan: false, wave: true, pin: false });
}

export function syncScheduleMode() {
  const sheet = $('#sheet');
  const sbd = $('#sbody');
  if (_sheetFoldAnim) {
    closeSheet({ keepSchedule: !WIDE(), instant: true });
  }
  if (!WIDE()) {
    const sheetOpen = Boolean(sheet && sheet.classList.contains('on'));
    if (sheetOpen) {
      stopScheduleSync({ silent: true });
      hideMobileSchedulePill();
      _mobileSchReturn = null;
    } else {
      if (_schRaf) {
        cancelAnimationFrame(_schRaf);
        _schRaf = 0;
      }
      clearScheduleRowClasses();
      _schRows = [];
    }
    if (sbd) sbd.querySelectorAll('.sr-act, .sr-pin').forEach(el => el.classList.remove('sr-act', 'sr-pin'));
    if (
      !sheetOpen &&
      _mobileSchReturn &&
      (_mobileSchReturn.fromPlaces ||
        (typeof hasActiveScheduleHighlight === 'function' && hasActiveScheduleHighlight()))
    ) {
      showMobileSchedulePill(_mobileSchReturn);
    } else if (!_mobileSchReturn) {
      hideMobileSchedulePill();
    }
  } else {
    hideMobileSchedulePill();
    _mobileSchReturn = null;
    if (sheet && sheet.classList.contains('on') && !S.SGUIDE && S.stab === 'days' && sbd) {
      initScheduleSyncForBody(sbd);
    }
  }
}

export function resetSheetCache() {
  flushPendingBkCountdowns();
  _PIDX = null;
  _PIDX_BY_BASE.clear();
  _sDayPartsCache.clear();
  cancelSheetOpenRaf();
  cancelPlFoldDelay();
  cancelSheetLandTimer();
  _pendingOpenCtry = null;
  cancelPendingSheetFlush();
  clearSheetStagger();
  clearDayDock($('#sbody'));
  _sheetStripActive = false;
  resetSheetFilters();
  _plFilterCtx = '';
  clearPlacesFilterBar();
  ++_sheetSeq;
  closeSheet({ instant: true });
  const warmTripSeq = getTripSeq();
  setTimeout(() => {
    if (warmTripSeq === getTripSeq() && D.B && D.B.length) pidxForBase(0);
  }, 600);
}

export function wSwipe(el, fn) {
  if (!el) return;
  let acc = 0;
  let lock = 0;
  let tm;
  el.addEventListener(
    'wheel',
    e => {
      if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      const flt = e.target && e.target.closest ? e.target.closest('.pl-flt') : null;
      if (flt && flt.scrollWidth > flt.clientWidth + 1) return;
      e.preventDefault();
      if (Date.now() < lock) return;
      acc += e.deltaX;
      clearTimeout(tm);
      tm = setTimeout(() => {
        acc = 0;
      }, 200);
      if (Math.abs(acc) > 70) {
        const d = acc > 0 ? 1 : -1;
        acc = 0;
        lock = Date.now() + 700;
        fn(d);
      }
    },
    { passive: false }
  );
}

export function nowRow(k) {
  if (k !== TD0) return -1;
  const d = dayObj(k);
  if (!d) return -1;
  const m = NOWM();
  let x = -1;
  d.r.forEach((q, i) => {
    const t = /^(\d\d):(\d\d)$/.exec(q[0]);
    if (t && +t[1] * 60 + +t[2] <= m) x = i;
  });
  return x;
}

const clnR = t => String(t).replace(/<[^>]+>/g, '').split('\n')[0].split(' · ')[0];

export function nowLine(k) {
  const d = dayObj(k);
  if (!d) return '';
  const r = d.r;
  const i = nowRow(k);
  let nx = null;
  for (let j = i + 1; j < r.length; j++) {
    if (/^\d\d:\d\d$/.test(r[j][0])) {
      nx = r[j];
      break;
    }
  }
  if (i < 0) return nx ? `<b>Далее</b>${nx[0]} · ${clnR(nx[1])}` : '';
  return `<b>Сейчас</b>${clnR(r[i][1])}${nx ? ` <span>· далее ${nx[0]} ${clnR(nx[1])}</span>` : ''}`;
}

const CHK_CACHE = 'eurotour-user-state';
const chkCacheUrl = key => `https://state.local/chk/${encodeURIComponent(key)}`;
const _chkMem = new Map();

function parseChkJson(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      const norm = normalizeEntry(v);
      if (norm) out[k] = norm;
    }
    return out;
  } catch (e) {
    return null;
  }
}

function loadNativePref(key, fb) {
  try {
    const app = window.EurotourApp;
    if (!app || typeof app.loadPref !== 'function') return null;
    const v = app.loadPref(key);
    if (v && typeof v === 'string') return v;
    if (fb) {
      const fv = app.loadPref(fb);
      if (fv && typeof fv === 'string') return fv;
    }
  } catch (e) {}
  return null;
}

function saveNativePref(key, json) {
  try {
    const app = window.EurotourApp;
    if (app && typeof app.savePref === 'function') app.savePref(key, json);
  } catch (e) {}
}

function saveCachePref(key, json) {
  try {
    if (typeof caches === 'undefined' || !caches || typeof caches.open !== 'function') return;
    caches
      .open(CHK_CACHE)
      .then(c =>
        c.put(
          chkCacheUrl(key),
          new Response(json, { headers: { 'content-type': 'application/json; charset=utf-8' } })
        )
      )
      .catch(() => {});
  } catch (e) {}
}

async function loadCachePref(key, fb) {
  try {
    if (typeof caches === 'undefined' || !caches || typeof caches.open !== 'function') return null;
    const c = await caches.open(CHK_CACHE);
    for (const k of fb ? [key, fb] : [key]) {
      if (!k) continue;
      const res = await c.match(chkCacheUrl(k));
      if (res) {
        const txt = await res.text();
        if (txt) return txt;
      }
    }
  } catch (e) {}
  return null;
}

function resolveTripChkKeys(tripId) {
  const list = Array.isArray(S.TRIPS) ? S.TRIPS : [];
  const t = tripId ? list.find(x => x && x.id === tripId) : S.TRIP;
  if (t && t.chkKey) return [t.chkKey, t.chkFallback || null];
  if (tripId === 'istanbul') return ['eurotour_chk_istanbul', null];
  return ['eurotour_chk_v3', 'alps_chk_v3'];
}

export function getChecklistTripIds() {
  const ids = [];
  const seen = new Set();
  (S.TRIPS || []).forEach(t => {
    if (t && t.id && !seen.has(t.id)) {
      seen.add(t.id);
      ids.push(t.id);
    }
  });
  if (!ids.length) return ['eurotour', 'istanbul'];
  return ids;
}

export function readChecklistTripState(tripId) {
  const [key, fb] = resolveTripChkKeys(tripId);
  const raw = lsGet(key, fb);
  if (raw != null) {
    const parsed = parseChkJson(raw);
    if (parsed) {
      _chkMem.set(key, { ...parsed });
      return parsed;
    }
  }
  if (_chkMem.has(key)) return { ..._chkMem.get(key) };
  const nat = loadNativePref(key, fb);
  const parsed = parseChkJson(nat);
  if (parsed) {
    _chkMem.set(key, { ...parsed });
    lsSet(key, JSON.stringify(parsed));
    return parsed;
  }
  return {};
}

export function writeChecklistTripState(tripId, stateMap) {
  const [key] = resolveTripChkKeys(tripId);
  const clean = {};
  if (stateMap && typeof stateMap === 'object' && !Array.isArray(stateMap)) {
    for (const [k, v] of Object.entries(stateMap)) {
      const norm = normalizeEntry(v);
      if (norm) clean[k] = norm;
    }
  }
  _chkMem.set(key, { ...clean });
  const json = JSON.stringify(clean);
  lsSet(key, json);
  saveNativePref(key, json);
  saveCachePref(key, json);
}

export function readAllChecklistStates() {
  const out = {};
  for (const tid of getChecklistTripIds()) {
    out[tid] = readChecklistTripState(tid);
  }
  return out;
}

export function applySyncedChecklistStates(tripsMap) {
  if (!tripsMap || typeof tripsMap !== 'object') return;
  for (const [tid, map] of Object.entries(tripsMap)) {
    writeChecklistTripState(tid, map);
  }
  refreshChecklistView();
}

function chkState() {
  return readChecklistTripState(S.TRIP && S.TRIP.id);
}

function isChkDone(row, st) {
  if (st && Object.prototype.hasOwnProperty.call(st, row[0])) {
    const entry = st[row[0]];
    return Boolean(entry && typeof entry === 'object' ? entry.v : entry);
  }
  return Boolean(row[3]);
}

function setChk(id, on, defaultDone = false, tripIdOverride = null) {
  const tripId = tripIdOverride || (S.TRIP && S.TRIP.id) || 'eurotour';
  const [key] = resolveTripChkKeys(tripId);
  const s = readChecklistTripState(tripId);
  const prev = s[id];
  const prevTs = prev && typeof prev === 'object' && Number.isFinite(prev.ts) ? prev.ts : 0;
  const ts = Math.max(Date.now(), prevTs + 1);
  if (!isSyncAvailable() && Boolean(on) === Boolean(defaultDone) && !prev) {
    delete s[id];
  } else {
    s[id] = { v: on ? 1 : 0, ts };
  }
  writeChecklistTripState(tripId, s);
  scheduleChecklistPush(key);
}

export async function restoreChecklistBackups(trips = S.TRIPS) {
  const pairs = [];
  const seen = new Set();
  const addPair = (k, fb) => {
    if (!k || seen.has(k)) return;
    seen.add(k);
    pairs.push([k, fb || null]);
  };
  (trips || []).forEach(t => {
    if (t && t.chkKey) addPair(t.chkKey, t.chkFallback);
  });
  addPair('eurotour_chk_v3', 'alps_chk_v3');

  let restoredAny = false;
  for (const [key, fb] of pairs) {
    const existing = lsGet(key, fb);
    const existingParsed = parseChkJson(existing);
    if (existingParsed) {
      const json = JSON.stringify(existingParsed);
      _chkMem.set(key, { ...existingParsed });
      if (lsGet(key, null) == null) lsSet(key, json);
      if (!loadNativePref(key, null)) saveNativePref(key, json);
      const cached = await loadCachePref(key, null);
      if (!cached) saveCachePref(key, json);
      continue;
    }
    let backupRaw = loadNativePref(key, fb);
    let parsed = parseChkJson(backupRaw);
    if (!parsed) {
      backupRaw = await loadCachePref(key, fb);
      parsed = parseChkJson(backupRaw);
    }
    if (lsGet(key, fb) != null || _chkMem.has(key)) continue;
    if (parsed) {
      const json = JSON.stringify(parsed);
      _chkMem.set(key, { ...parsed });
      lsSet(key, json);
      saveNativePref(key, json);
      saveCachePref(key, json);
      restoredAny = true;
    }
  }

  if (restoredAny) {
    const sh = $('#sheet');
    if (sh && sh.classList.contains('on') && S.SGUIDE && S.GTAB === 'chk') {
      renderGuide({ animateInd: false, skipStagger: true });
    }
  }
  return restoredAny;
}

function cancelTabsIndRafs() {
  if (_tabsIndRaf1) {
    cancelAnimationFrame(_tabsIndRaf1);
    _tabsIndRaf1 = 0;
  }
  if (_tabsIndRaf2) {
    cancelAnimationFrame(_tabsIndRaf2);
    _tabsIndRaf2 = 0;
  }
}

function cancelFilterIndRafs() {
  if (_fltIndRaf1) {
    cancelAnimationFrame(_fltIndRaf1);
    _fltIndRaf1 = 0;
  }
  if (_fltIndRaf2) {
    cancelAnimationFrame(_fltIndRaf2);
    _fltIndRaf2 = 0;
  }
}

function ensureTabsInd(tb = $('#tabs')) {
  if (!tb) return null;
  let ind = tb.querySelector(':scope > .tabs-ind');
  if (!ind) {
    ind = document.createElement('span');
    ind.className = 'tabs-ind';
    ind.setAttribute('aria-hidden', 'true');
    tb.prepend(ind);
  }
  return ind;
}

function applyTabsIndSlot(ind, tb, animate, { deferClear = false } = {}) {
  if (!ind) return;
  if (!tb || tb.hidden || tb.style.display === 'none') {
    ind.style.opacity = '0';
    delete ind.dataset.ready;
    return;
  }
  // Pure CSS flex-slot geometry — zero offsetWidth/offsetLeft reads so #sbody NEVER synchronously lays out
  let n = 0;
  let idx = -1;
  const kids = tb.children;
  for (let i = 0; i < kids.length; i++) {
    const el = kids[i];
    if (el.tagName !== 'BUTTON' || el.hidden || el.style.display === 'none') continue;
    if (el.classList.contains('on')) idx = n;
    n++;
  }
  if (!n || idx < 0) {
    ind.style.opacity = '0';
    delete ind.dataset.ready;
    return;
  }
  const wCss = n > 1 ? `calc((100% - 6px - ${(n - 1) * 2}px) / ${n})` : 'calc(100% - 6px)';
  const trCss = idx > 0 ? `translate3d(calc(${idx * 100}% + ${idx * 2}px), 0, 0)` : 'translate3d(0px, 0, 0)';
  const shouldAnim = animate && !RM() && ind.dataset.ready === '1';
  ind.dataset.ready = '1';
  if (!shouldAnim) {
    ind.style.transition = 'none';
    ind.style.opacity = '1';
    ind.style.width = wCss;
    ind.style.transform = trCss;
    if (!deferClear) {
      _tabsIndRaf1 = requestAnimationFrame(() => {
        _tabsIndRaf1 = 0;
        _tabsIndRaf2 = requestAnimationFrame(() => {
          _tabsIndRaf2 = 0;
          if (ind.isConnected) ind.style.transition = '';
        });
      });
    }
  } else {
    ind.style.transition = '';
    ind.style.opacity = '1';
    ind.style.width = wCss;
    ind.style.transform = trCss;
  }
}

function applyFilterIndGeom(ind, w, x, animate, { deferClear = false } = {}) {
  if (!ind) return;
  if (!w) {
    ind.style.opacity = '0';
    delete ind.dataset.ready;
    return;
  }
  const shouldAnim = animate && !RM() && ind.dataset.ready === '1';
  ind.dataset.ready = '1';
  if (!shouldAnim) {
    ind.style.transition = 'none';
    ind.style.opacity = '1';
    ind.style.transform = `translate3d(${x}px, 0, 0) scaleX(${w})`;
    if (!deferClear) {
      _fltIndRaf1 = requestAnimationFrame(() => {
        _fltIndRaf1 = 0;
        _fltIndRaf2 = requestAnimationFrame(() => {
          _fltIndRaf2 = 0;
          if (ind.isConnected) ind.style.transition = '';
        });
      });
    }
  } else {
    ind.style.transition = '';
    ind.style.opacity = '1';
    ind.style.transform = `translate3d(${x}px, 0, 0) scaleX(${w})`;
  }
}

function syncTabsInd(animate = true) {
  const tb = $('#tabs');
  if (!tb) return;
  const ind = ensureTabsInd(tb);
  if (!ind) return;
  cancelTabsIndRafs();
  applyTabsIndSlot(ind, tb, animate);
}

function syncFilterInd(flt = $('#sheet > .pl-flt'), animate = true) {
  if (!flt || !flt.isConnected) return;
  let ind = flt.querySelector(':scope > .pl-flt-ind');
  if (!ind) {
    ind = document.createElement('span');
    ind.className = 'pl-flt-ind';
    ind.setAttribute('aria-hidden', 'true');
    flt.appendChild(ind);
  }
  cancelFilterIndRafs();
  const active = flt.hidden ? null : flt.querySelector('.pl-fchip.on');
  const w = active ? active.offsetWidth : 0;
  const x = w ? active.offsetLeft : 0;
  if (w) flt.classList.add('ind-ready');
  applyFilterIndGeom(ind, w, x, animate);
}

function syncSheetIndicators({ tabsAnim = false, filterAnim = false, scrollWalletActive = false, deferClear = false, deferFilter = false } = {}) {
  const tb = $('#tabs');
  const tabsInd = tb ? ensureTabsInd(tb) : null;
  if (tabsInd) {
    cancelTabsIndRafs();
    applyTabsIndSlot(tabsInd, tb, tabsAnim, { deferClear });
  }
  if (deferFilter) return;

  const flt = $('#sheet > .pl-flt');
  let fltInd = flt && flt.isConnected ? flt.querySelector(':scope > .pl-flt-ind') : null;
  if (flt && flt.isConnected && !fltInd) {
    fltInd = document.createElement('span');
    fltInd.className = 'pl-flt-ind';
    fltInd.setAttribute('aria-hidden', 'true');
    flt.appendChild(fltInd);
  }

  const fltActive = flt && flt.isConnected && !flt.hidden ? flt.querySelector('.pl-fchip.on') : null;
  const fw = fltActive ? fltActive.offsetWidth : 0;
  const fx = fw ? fltActive.offsetLeft : 0;
  const needWalletScroll = Boolean(
    scrollWalletActive && fltActive && flt && flt.scrollWidth > flt.clientWidth + 1
  );

  if (fltInd) {
    cancelFilterIndRafs();
    if (fw) flt.classList.add('ind-ready');
    applyFilterIndGeom(fltInd, fw, fx, filterAnim, { deferClear });
  }
  if (needWalletScroll && typeof fltActive.scrollIntoView === 'function') {
    fltActive.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'auto' });
  }
}

function setSheetTabs(mode) {
  const tb = $('#tabs');
  if (!tb) return;
  if (mode === 'guide') {
    tb.style.display = '';
    if (tb.dataset.mode !== 'guide') {
      tb.dataset.mode = 'guide';
      tb.innerHTML =
        '<span class="tabs-ind" aria-hidden="true"></span><button data-g="chk">Чеклист</button><button data-g="ref">Справочник</button><button data-g="bk">Брони</button>';
    }
  } else if (tb.dataset.mode !== 'base') {
    tb.dataset.mode = 'base';
    tb.innerHTML =
      '<span class="tabs-ind" aria-hidden="true"></span><button data-t="pl">Места</button><button data-t="days">Расписание</button><button data-t="home">Жильё</button>';
  }
}

const WA_CTX_RE = /\b(?:whatsapp|wa)\s*[:(]?\s*$/i;

export const lnk = s => {
  const str = String(s || '');
  if (!str) return '';
  let out = str;
  if (out.includes('+')) {
    out = out.replace(/\+\d[\d ]{7,}\d/g, (p, off, full) => {
      const digits = p.replace(/[^\d]/g, '');
      const prev = full.slice(Math.max(0, off - 14), off);
      if (WA_CTX_RE.test(prev)) {
        return `<a class="wa" href="https://wa.me/${digits}" target="_blank" rel="noopener" aria-label="WhatsApp ${p}">${WAI}${p}</a>`;
      }
      return `<a class="vw-inline-tel" href="tel:+${digits}" aria-label="Позвонить ${p}">${p}</a>`;
    });
  }
  if (out.includes('@')) {
    out = out.replace(/[\w.-]+@[\w.-]+\.[a-z]{2,}/gi, m => `<a href="mailto:${m}">${m}</a>`);
  }
  if (out.includes('.')) {
    out = out.replace(
      /\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+(?:com\.tr|gov\.tr|org\.tr|net\.tr|fr|de|ch|at|it|hu|li|tr|ist|istanbul|az|ru|com|eu|org|net|info|swiss|wien|tirol|coffee)(?:\/[\w./-]+)?)\b/gi,
      (m, u, off, full) => {
        const prev = full[off - 1];
        if (prev === '@' || prev === '"' || prev === "'" || prev === '/') return m;
        const href = /^https?:\/\//i.test(u) ? u : `https://${u}`;
        const label = u.replace(/^https?:\/\//i, '');
        return `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
      }
    );
  }
  return out;
};

const nD = k => String(k).replace(/^0/, '');

function findChkRowById(id) {
  if (!id) return null;
  const list = D.CHECKLIST || [];
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i][0] === id) return list[i];
  }
  return null;
}

function isBkRowDone(x, st = chkState()) {
  const cid = x && x[2];
  if (!cid) return false;
  const row = findChkRowById(cid);
  return isChkDone(row || [cid], st);
}

function bkRowsForDays(ds, st = chkState()) {
  const ns = ds.map(nD);
  return (D.BK || []).filter(x => ns.includes(nD(x[0])) && !isBkRowDone(x, st));
}

function bkPendingAll(st = chkState()) {
  return (D.BK || []).filter(x => !isBkRowDone(x, st));
}

function bkRowHtml(x, { showDate = true } = {}) {
  const cid = String(x[2] || '');
  const cleanTxt = String(x[1] || '').replace(/^\s*⏳\s*/, '');
  if (!cid) {
    return showDate
      ? `<div class="ref-row"><b>${escH(x[0])}</b><span>${lnk(x[1])}</span></div>`
      : `<div class="ref-row"><span>${lnk(cleanTxt)}</span></div>`;
  }
  const dtHtml = showDate ? `<b class="bk-dt">${escH(x[0])}</b>` : '';
  return `<div class="ckr bk-ckr${showDate ? ' has-dt' : ''}" data-bk-ck="${escAttr(cid)}"><button type="button" class="ckb-btn" data-bk-toggle aria-label="Отметить бронь выполненной" aria-pressed="false"><span class="ckb">${svgI('ok', '')}</span></button>${dtHtml}<span class="ckt"><span class="ck-tx">${lnk(cleanTxt)}</span></span></div>`;
}

function bkCardHtml(rowsHtml, { title = 'Брони и слоты', daysAttr = '' } = {}) {
  const da = daysAttr ? ` data-bk-days="${escAttr(daysAttr)}"` : '';
  return `<div class="sd bk-card"${da}><div class="sdh"><div class="sdd">${svgI('lnk', '')}</div><div class="sdt"><h4>${title}</h4><small>⏳ осталось забронировать</small></div></div><div class="sd-bd"><div class="hm-tbl bk-tbl">${rowsHtml}</div></div></div>`;
}

function buildPublicBkHtml(st = chkState()) {
  const pending = bkPendingAll(st);
  if (!pending.length) return '';
  return bkCardHtml(
    pending.map(x => bkRowHtml(x, { showDate: true })).join(''),
    { title: 'Все брони и слоты' }
  );
}

function bkBlock(ds) {
  const r = bkRowsForDays(ds);
  const showDate = ds.length > 1;
  return r.length
    ? bkCardHtml(
        r.map(x => bkRowHtml(x, { showDate })).join(''),
        { title: 'Брони и слоты', daysAttr: ds.join(',') }
      )
    : '';
}

function createBkRowStreamer(ds, batchSize = 2) {
  const rows = bkRowsForDays(ds);
  const showDate = ds.length > 1;
  const daysAttr = ds.join(',');
  let idx = 0;
  let tblEl = null;
  return {
    hasAny: rows.length > 0,
    step(sbd, allAtOnce = false) {
      if (!rows.length || idx >= rows.length || !sbd.isConnected) return false;
      const st = chkState();
      const end = allAtOnce ? rows.length : Math.min(rows.length, idx + batchSize);
      let chunk = '';
      for (let i = idx; i < end; i++) {
        if (!isBkRowDone(rows[i], st)) chunk += bkRowHtml(rows[i], { showDate });
      }
      idx = end;
      if (!chunk) return idx < rows.length;
      if (!tblEl) {
        sbd.insertAdjacentHTML('beforeend', bkCardHtml(chunk, { title: 'Брони и слоты', daysAttr }));
        const lastSd = sbd.lastElementChild;
        tblEl = lastSd ? lastSd.querySelector('.bk-tbl') : null;
      } else if (tblEl.isConnected) {
        tblEl.insertAdjacentHTML('beforeend', chunk);
      }
      return idx < rows.length;
    }
  };
}

function pidx() {
  if (_PIDX) return _PIDX;
  _PIDX = [];
  D.B.forEach((b, bi) =>
    b.all.forEach((s, j) => {
      const v = new Set([s[0], nm(s[0])]);
      v.forEach(x => {
        if (x && x.length >= 5) {
          _PIDX.push([
            x,
            bi,
            j,
            WORD_CHAR_RE.test(x[0]),
            WORD_CHAR_RE.test(x[x.length - 1]),
            `${bi}:${j}`
          ]);
        }
      });
    })
  );
  _PIDX.sort((a, c) => c[0].length - a[0].length);
  return _PIDX;
}

function pidxForBase(bi) {
  let idxObj = _PIDX_BY_BASE.get(bi);
  if (!idxObj) {
    // pidx() is already sorted by length descending; preserve tie-break (same base first) in O(N) without full sort
    const baseList = pidx();
    const list = [];
    let i = 0;
    while (i < baseList.length) {
      const len = baseList[i][0].length;
      let j = i + 1;
      while (j < baseList.length && baseList[j][0].length === len) j++;
      if (j - i === 1) {
        list.push(baseList[i]);
      } else {
        for (let k = i; k < j; k++) if (baseList[k][1] === bi) list.push(baseList[k]);
        for (let k = i; k < j; k++) if (baseList[k][1] !== bi) list.push(baseList[k]);
      }
      i = j;
    }
    const byPair = new Map();
    for (let rank = 0; rank < list.length; rank++) {
      const entry = list[rank];
      const v = entry[0];
      const key = (v.charCodeAt(0) << 16) | v.charCodeAt(1);
      let bucket = byPair.get(key);
      if (!bucket) {
        bucket = [];
        byPair.set(key, bucket);
      }
      bucket.push({ entry, rank });
    }
    idxObj = { list, byPair };
    _PIDX_BY_BASE.set(bi, idxObj);
  }
  return idxObj;
}

const WORD_CHAR_RE = /[\p{L}\p{N}]/u;
const VIEW_OF_PREFIX_RE = /(?:^|[^а-яёa-z])вид(?:ом|а|ы|е|ов)?\s+на\s+$/i;

function hasWord(hay, needle, skipViewPrefix = false) {
  if (!hay || !needle) return false;
  let k = hay.indexOf(needle);
  if (k < 0) return false;
  const startsWord = WORD_CHAR_RE.test(needle[0]);
  const endsWord = WORD_CHAR_RE.test(needle[needle.length - 1]);
  while (k >= 0) {
    const e = k + needle.length;
    if (
      (!startsWord || k === 0 || !WORD_CHAR_RE.test(hay[k - 1])) &&
      (!endsWord || e === hay.length || !WORD_CHAR_RE.test(hay[e]))
    ) {
      if (!skipViewPrefix || !VIEW_OF_PREFIX_RE.test(hay.slice(Math.max(0, k - 24), k))) {
        return true;
      }
    }
    k = hay.indexOf(needle, k + 1);
  }
  return false;
}

function chipifyWithHits(tx, bi, seenChips = null, skipSpans = null) {
  if (!tx || tx.length < 5) {
    return { html: lnk(tx), matched: [], rest: tx || '' };
  }
  const { byPair } = pidxForBase(bi);
  const cands = [];
  const maxStart = tx.length - 5;
  for (let i = 0; i <= maxStart; i++) {
    const bucket = byPair.get((tx.charCodeAt(i) << 16) | tx.charCodeAt(i + 1));
    if (!bucket) continue;
    for (let bi2 = 0; bi2 < bucket.length; bi2++) {
      const item = bucket[bi2];
      const entry = item.entry;
      const v = entry[0];
      const e = i + v.length;
      if (e > tx.length) continue;
      if (seenChips && seenChips.has(entry[5])) continue;
      if (!tx.startsWith(v, i)) continue;
      if (
        (entry[3] && i > 0 && WORD_CHAR_RE.test(tx[i - 1])) ||
        (entry[4] && e < tx.length && WORD_CHAR_RE.test(tx[e]))
      ) {
        continue;
      }
      cands.push({ rank: item.rank, k: i, e, b: entry[1], j: entry[2], hitKey: entry[5] });
    }
  }
  if (!cands.length) {
    return { html: lnk(tx), matched: [], rest: tx };
  }
  if (cands.length > 1) {
    cands.sort((a, c) => a.rank - c.rank || a.k - c.k);
  }
  const used = [];
  const hits = [];
  const seenLocal = new Set();
  for (let idx = 0; idx < cands.length; idx++) {
    const c = cands[idx];
    if (seenLocal.has(c.hitKey)) continue;
    if (seenChips && seenChips.has(c.hitKey)) continue;
    if (used.some(u => c.k < u[1] && c.e > u[0])) continue;
    used.push([c.k, c.e]);
    hits.push(c);
    seenLocal.add(c.hitKey);
    if (seenChips) seenChips.add(c.hitKey);
  }
  hits.sort((a, c) => a.k - c.k);
  let o = '';
  let rest = '';
  let p = 0;
  const matched = [];
  for (const h of hits) {
    const s = D.B[h.b].all[h.j];
    const disp = nm(s[0]);
    const inSkipped = skipSpans && skipSpans.some(sp => h.k < sp[1] && h.e > sp[0]);
    if (!inSkipped) {
      matched.push(s[0]);
      if (disp && disp !== s[0]) matched.push(disp);
    }
    const seg = tx.slice(p, h.k);
    rest += seg + ' ';
    o +=
      lnk(seg) +
      `<button class="pc" data-b="${h.b}" data-j="${h.j}">${svgI(s[3], '')}${disp}</button>`;
    p = h.e;
  }
  const tail = tx.slice(p);
  rest += tail;
  return { html: o + lnk(tail), matched, rest };
}

// Word-bounded transit regex (prevents false matches like Reiserer/Acherer -> RER)
const RAIL_RE = /\b(?:TGV|SBB|BOB|WAB|Railjet|RJX|WESTbahn|RER|S-Bahn|S3|S6|U1|U2|U4|M1|M2|M3|M4|M5|M6|M8|M11|M12|M13|M14|T1|T3|T5|F1|F2|Marmaray|Tünel|Express)\b|ÖBB|поезд|метро|трамвай|фуникулёр/i;
const METRO_RE = /метро|\b(?:U\d+|M\d+|CDGVAL)\b/i;
const RAIL_ONLY_RE = /\b(?:TGV|SBB|BOB|WAB|Railjet|RJX|WESTbahn|RER|S-Bahn|S[1-9]|T[135]|F[12]|Marmaray|Tünel|Express)\b|ÖBB|поезд|трамвай|фуникулёр/i;
const BUS_RE = /\b(?:100E|Bus|Havaist)\b|автобус/i;
const BOAT_RE = /паром|Şehir Hatları|\b(?:BUDO|IDO|ferry)\b/i;
const NON_SPEED_KM_RE = /(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*км(?![/\w])/gi;
const BACKUP_CLAUSE_RE =
  /(?:запас\w*|альт(?:ернатива|\.)|или\s+(?:прямо|ячейк\w*)|ехать\s+прямо|при\s+плохой)[^·.;)]*/gi;

function parseNonSpeedKm(str) {
  if (!str) return null;
  let last = null;
  for (const m of String(str).matchAll(NON_SPEED_KM_RE)) {
    const v = parseFloat(m[1].replace(',', '.'));
    if (Number.isFinite(v) && v > 0) last = v;
  }
  return last;
}

function backupClauseSpans(str) {
  if (!str) return null;
  const spans = [];
  for (const m of String(str).matchAll(BACKUP_CLAUSE_RE)) {
    spans.push([m.index, m.index + m[0].length]);
  }
  return spans.length ? spans : null;
}

const DUR_TAIL_RE =
  /\s*·\s*((?:[≈~]?[\d.,–]+\s*(?:ч|мин)[^·]*·\s*)?[≈~]?[\d.,–]+\s*км|[≈~]?[\d.,–]+\s*(?:ч|мин)[^·]*)$/;
const HOTEL_CHECKIN_RE = /(?:^|[^а-яёa-z])(?:заселен\w*|размещени\w*|check-?in)/i;
const HOTEL_CHECKOUT_RE = /(?:^|[^а-яёa-z])(?:выселен\w*|check-?out)/i;
const HOTEL_LEAVE_RE =
  /(?:^|[^а-яёa-z])(?:выселен\w*|выезд\w*|выход\s+(?:в|к|на|из|до)(?=$|[^а-яёa-z])|завтрак\s*(?:·|в)\s*отел\w*|check-?out)/i;
const HOTEL_BASE_RE =
  /(?:^|[^а-яёa-z])(?:заселен\w*|выселен\w*|размещени\w*|в\s+отел[ьяюе]|к\s+отелю|у\s+отеля|от\s+отеля|из\s+отеля|в\s+отеле|→\s*отел[ьяюе]|отель(?:\s+или|\s*$|\s*[·.,])|квартир[ауые]|апартамент\w*|на\s+баз[уе]|в\s+баз[уе]|из\s+базы|к\s+базе|домой|дома\s+перед|check-?in|check-?out)/i;
const AIRPORT_ROW_RE =
  /(?:^|[^а-яёa-z])(?:прил[её]т[а-яё]*|вылет[а-яё]*|регистраци[а-яё]*\s*(?:\(|и\s+досмотр)|паспортн[а-яё]*\s+контрол[а-яё]*|cdg|bud|ist)(?=$|[^а-яёa-z])/i;

function buildDayMatchCtx(bi, dayKey) {
  const curObj = D.B[bi] || null;
  const prevObj = bi > 0 ? D.B[bi - 1] || null : null;
  const curBase = curObj && shortN(curObj.n);
  const prevBase = prevObj && shortN(prevObj.n);
  const curBaseLow = curBase ? curBase.toLowerCase() : '';
  const prevBaseLow = prevBase ? prevBase.toLowerCase() : '';
  const baseCityLows = new Set([curBaseLow, prevBaseLow].filter(Boolean));
  const curHotelRaw =
    curObj && curObj.h && curObj.h.n ? String(curObj.h.n).split(/[(:·]/)[0].trim().toLowerCase() : '';
  const prevHotelRaw =
    prevObj && prevObj.h && prevObj.h.n ? String(prevObj.h.n).split(/[(:·]/)[0].trim().toLowerCase() : '';
  const stops = [];
  const xfers = [];
  const vps = [];
  if (dayKey) {
    for (const st of stopsOf(dayKey)) {
      if (st.base != null) continue;
      const baseN = st.n || '';
      const dispN = nm(baseN);
      const coreN = dispN.split(/\s*[(:·]/)[0].trim();
      const coreLow = coreN.toLowerCase();
      stops.push({
        baseN,
        dispN,
        baseLow: baseN.length >= 4 ? baseN.toLowerCase() : '',
        dispLow: dispN.length >= 4 ? dispN.toLowerCase() : '',
        coreLow: coreN.length >= 4 && !baseCityLows.has(coreLow) ? coreLow : '',
        isPln: Boolean(st.s && st.s[3] === 'pln')
      });
    }
    for (const x of D.XFER[dayKey] || []) {
      const xn = String(x.n || '').trim();
      const xCore = xn.split(/\s*[(:·]/)[0].trim();
      const xCoreLow = xCore.toLowerCase();
      xfers.push({
        xn,
        xnLow: xn.length >= 4 ? xn.toLowerCase() : '',
        xCoreLow: xCore.length >= 5 && !baseCityLows.has(xCoreLow) ? xCoreLow : ''
      });
    }
    for (const v of D.VIEWPOINTS[dayKey] || []) {
      const vn = String(v.n || '').trim();
      const vCore = vn.split(/\s*[(:·]/)[0].trim();
      const vCoreLow = vCore.toLowerCase();
      vps.push({
        vn,
        vnLow: vn.length >= 4 ? vn.toLowerCase() : '',
        vCoreLow: vCore.length >= 4 && !baseCityLows.has(vCoreLow) ? vCoreLow : ''
      });
    }
  }
  return {
    curObj,
    prevObj,
    curBaseLow,
    prevBaseLow,
    curHotelLow: curHotelRaw.length >= 5 ? curHotelRaw : '',
    prevHotelLow: prevHotelRaw.length >= 5 ? prevHotelRaw : '',
    isMvd: Boolean(dayKey && D.MVD && D.MVD.has(dayKey) && bi > 0),
    stops,
    xfers,
    vps
  };
}

function addBasePlaceTargets(placeSet, baseIdx) {
  if (baseIdx != null && baseIdx >= 0 && D.B[baseIdx]) {
    placeSet.add(`@${baseIdx}`);
  }
}

function hasBaseWord(hay, needle) {
  if (!hay || !needle) return false;
  let k = hay.indexOf(needle);
  while (k >= 0) {
    if (k === 0 || !WORD_CHAR_RE.test(hay[k - 1])) return true;
    k = hay.indexOf(needle, k + 1);
  }
  return false;
}

function walkDurTagForTi(dayKey, ti) {
  if (!dayKey || !Array.isArray(ti) || ti.length !== 2) return '';
  const tl = D.TIMELINE && D.TIMELINE[dayKey];
  if (!Array.isArray(tl) || !tl.length) return '';
  const a = Math.min(ti[0], ti[1]);
  const b = Math.max(ti[0], ti[1]);
  if (a < 0 || b >= tl.length) return '';
  const dayWalks = D.WALK.filter(w => w.d === dayKey);
  if (!dayWalks.length) return '';
  let totalKm = 0;
  let singleFullW = null;
  for (let si = a; si <= b; si++) {
    const st = tl[si];
    if (!Array.isArray(st) || st[0] !== 'w') return '';
    const w = dayWalks[st[1]];
    if (!w || !Array.isArray(w.c) || w.c.length < 2) return '';
    if (st.length >= 4) {
      const lo = Math.max(0, Math.min(w.c.length - 1, Math.min(st[2], st[3])));
      const hi = Math.max(0, Math.min(w.c.length - 1, Math.max(st[2], st[3])));
      for (let k = lo + 1; k <= hi; k++) totalKm += hv(w.c[k - 1], w.c[k]);
      if (a === b && lo === 0 && hi === w.c.length - 1) singleFullW = w;
    } else {
      for (let k = 1; k < w.c.length; k++) totalKm += hv(w.c[k - 1], w.c[k]);
      if (a === b) singleFullW = w;
    }
  }
  if (totalKm < 0.25) return '';
  let minStr = '';
  if (singleFullW && singleFullW.t) {
    const mH = /(~?\d+(?:[.,]\d+)?\s*ч(?:\s*\d+\s*мин)?)/i.exec(singleFullW.t);
    const mM = /(~?\d+\s*мин)/i.exec(singleFullW.t);
    if (mH) minStr = mH[1].trim();
    else if (mM) minStr = mM[1].trim();
  }
  if (!minStr) {
    const mins = Math.max(4, Math.round((totalKm / 4.4) * 60));
    if (mins >= 60) {
      const h = Math.floor(mins / 60);
      const rm = mins % 60;
      minStr = rm ? `${h} ч ${rm} мин` : `${h} ч`;
    } else {
      minStr = `${mins} мин`;
    }
  }
  const distStr =
    totalKm >= 0.95
      ? `${totalKm.toFixed(1).replace('.', ',')} км`
      : `${Math.round((totalKm * 1000) / 10) * 10} м`;
  return `${minStr} · ${distStr}`;
}

const STANDALONE_WALK_RE = /(?:^|[\s·(])(?:прогулк|экскурс|троп|снегоступ|рассвет)/i;
const INLINE_SHORT_RE = /^(\d+\s*(?:ч\s*\d+\s*мин|мин)\s*·\s*\d+(?:[.,]\d+)?\s*(?:км|м))/i;

function sRow(r, bi, isNow, dayKey, rowIdx = -1, rowTotal = 0, dayCtx = null, rowOpts = null) {
  const raw = String(r[1] || '');
  const lines = raw
    .split('\n')
    .map(x => x.trim())
    .filter(Boolean);
  let headRaw = lines[0] || '';
  let noteRaw = lines.slice(1).join(' · ');
  let durTag = '';
  const isBoat = r[2] && BOAT_RE.test(raw);
  const isRail = r[2] && !isBoat && RAIL_RE.test(raw);
  const isBus = r[2] && !isBoat && !isRail && BUS_RE.test(raw);
  if (r[2]) {
    const mh = headRaw.match(DUR_TAIL_RE);
    if (mh) {
      durTag = mh[1].trim();
      headRaw = headRaw.slice(0, mh.index).trim();
    } else if (noteRaw) {
      const mn = noteRaw.match(DUR_TAIL_RE);
      if (mn) {
        durTag = mn[1].trim();
        noteRaw = noteRaw.slice(0, mn.index).trim();
      }
    }
  }
  const modeIco = isBoat ? 'boat' : isBus ? 'bus' : isRail ? 'trn' : 'car';
  const isMetro = isRail && METRO_RE.test(raw) && !RAIL_ONLY_RE.test(raw);
  const schMode = r[2] ? (isBoat ? 'boat' : isBus ? 'bus' : isRail ? (isMetro ? 'metro' : 'rail') : 'car') : '';
  const seenChips = new Set();
  const headSkipSpans = headRaw ? backupClauseSpans(headRaw) : null;
  const headCh = chipifyWithHits(headRaw, bi, seenChips, headSkipSpans);
  const noteSkipSpans = noteRaw ? backupClauseSpans(noteRaw) : null;
  const noteCh = noteRaw ? chipifyWithHits(noteRaw, bi, seenChips, noteSkipSpans) : { html: '', matched: [], rest: '' };
  const placeSet = new Set([...headCh.matched, ...noteCh.matched]);
  const plainLines = lines.map(l => l.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const plain = plainLines.join(' ');
  const headPlainClean = (plainLines[0] || '').replace(BACKUP_CLAUSE_RE, ' ');
  const notePlainClean = plainLines.slice(1).join(' ').replace(BACKUP_CLAUSE_RE, ' ');
  const plainLow = `${headPlainClean} ${notePlainClean}`.replace(/\s+/g, ' ').trim().toLowerCase();
  const headRestClean = (headCh.rest || '').replace(BACKUP_CLAUSE_RE, ' ');
  const noteRestClean = (noteCh.rest || '').replace(BACKUP_CLAUSE_RE, ' ');
  const restLow = `${headRestClean} ${noteRestClean}`.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const headLow = (plainLines[0] || '').toLowerCase();
  const schKm = parseNonSpeedKm(durTag) ?? (r[2] ? parseNonSpeedKm(plain) : null);
  const ctx = dayCtx || buildDayMatchCtx(bi, dayKey);
  if (dayKey) {
    const wantAirport = AIRPORT_ROW_RE.test(headLow);
    for (let i = 0; i < ctx.stops.length; i++) {
      const st = ctx.stops[i];
      if (
        (st.baseLow && hasWord(restLow, st.baseLow)) ||
        (st.dispLow && hasWord(restLow, st.dispLow)) ||
        (st.coreLow && hasWord(restLow, st.coreLow)) ||
        (wantAirport && st.isPln)
      ) {
        placeSet.add(st.baseN);
        if (st.dispN && st.dispN !== st.baseN) placeSet.add(st.dispN);
      }
    }
    for (let i = 0; i < ctx.xfers.length; i++) {
      const x = ctx.xfers[i];
      if ((x.xnLow && hasWord(plainLow, x.xnLow)) || (x.xCoreLow && hasWord(restLow, x.xCoreLow))) {
        placeSet.add(x.xn);
      }
    }
    for (let i = 0; i < ctx.vps.length; i++) {
      const v = ctx.vps[i];
      if ((v.vnLow && hasWord(restLow, v.vnLow, true)) || (v.vCoreLow && hasWord(restLow, v.vCoreLow, true))) {
        placeSet.add(v.vn);
      }
    }
  }
  const hasCurHotel = Boolean(ctx.curHotelLow && plainLow.includes(ctx.curHotelLow));
  const hasPrevHotel = Boolean(ctx.prevHotelLow && plainLow.includes(ctx.prevHotelLow));
  if (ctx.isMvd) {
    if (
      ctx.prevObj &&
      ((ctx.prevBaseLow && hasBaseWord(restLow, ctx.prevBaseLow)) ||
        hasPrevHotel ||
        HOTEL_CHECKOUT_RE.test(plainLow) ||
        (rowIdx === 0 && HOTEL_LEAVE_RE.test(plainLow) && !HOTEL_CHECKIN_RE.test(plainLow)))
    ) {
      addBasePlaceTargets(placeSet, bi - 1);
    }
    if (
      ctx.curObj &&
      ((ctx.curBaseLow && hasBaseWord(restLow, ctx.curBaseLow)) ||
        hasCurHotel ||
        HOTEL_CHECKIN_RE.test(plainLow) ||
        ((rowIdx < 0 || rowIdx >= 2) && HOTEL_BASE_RE.test(plainLow) && !HOTEL_CHECKOUT_RE.test(plainLow)))
    ) {
      addBasePlaceTargets(placeSet, bi);
    }
  } else {
    if (
      ctx.curObj &&
      ((ctx.curBaseLow && hasBaseWord(restLow, ctx.curBaseLow)) ||
        hasCurHotel ||
        HOTEL_BASE_RE.test(plainLow) ||
        (rowIdx === 0 && !placeSet.size && HOTEL_LEAVE_RE.test(plainLow)))
    ) {
      addBasePlaceTargets(placeSet, bi);
    }
    if (ctx.prevObj && ((ctx.prevBaseLow && hasBaseWord(restLow, ctx.prevBaseLow)) || hasPrevHotel)) {
      addBasePlaceTargets(placeSet, bi - 1);
    }
  }
  const explicitTi =
    Array.isArray(r[3]) &&
    r[3].length === 2 &&
    Number.isFinite(Number(r[3][0])) &&
    Number.isFinite(Number(r[3][1]))
      ? [Math.trunc(Number(r[3][0])), Math.trunc(Number(r[3][1]))]
      : null;
  const legText = r[2] ? plainLines.join('\n') : '';
  const headPlain = headRaw.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const placesAttr = placeSet.size ? ` data-sp="${escAttr([...placeSet].join('|'))}"` : '';
  const legAttr = legText ? ` data-sl="${escAttr(legText)}"` : '';
  const smAttr = schMode ? ` data-sm="${schMode}"` : '';
  const skmAttr = schKm != null ? ` data-skm="${schKm}"` : '';
  const tiAttr = explicitTi ? ` data-ti="${explicitTi[0]},${explicitTi[1]}"` : '';
  const riAttr = rowIdx >= 0 ? ` data-ri="${rowIdx}"` : '';
  const rtAttr = rowTotal > 0 ? ` data-rt="${rowTotal}"` : '';
  const stAttr = r[0] ? ` data-st="${escAttr(r[0])}"` : '';
  const shAttr = headPlain ? ` data-sh="${escAttr(headPlain)}"` : '';
  const isInter = placeSet.size > 0 || Boolean(legText) || Boolean(explicitTi);
  const nowPill = isNow ? '<i class="nwb">сейчас</i>' : '';
  const hasPostConn = Boolean(rowOpts && rowOpts.hasPostConn);
  const inlineCns = rowOpts && Array.isArray(rowOpts.inlineCns) ? rowOpts.inlineCns : null;
  const walkTag =
    !durTag && !r[2] && explicitTi && !hasPostConn && STANDALONE_WALK_RE.test(headPlain)
      ? walkDurTagForTi(dayKey, explicitTi)
      : '';
  const effDurTag = durTag || walkTag;
  const effModeIco = durTag ? modeIco : walkTag ? 'wlk' : modeIco;
  const inlineHtml = inlineCns && inlineCns.length ? inlineCns.map(sInlineConn).join('') : '';
  const metaHtml =
    effDurTag || inlineHtml
      ? `<div class="sr-meta">${effDurTag ? `<span class="sr-leg">${svgI(effModeIco, '')}${escH(effDurTag)}</span>` : ''}${inlineHtml}${nowPill}</div>`
      : '';
  const headIco = r[2] && !durTag ? `<i class="cr">${svgI(modeIco, '')}</i>` : '';
  const subHtml = noteCh.html ? `<div class="sr-sub">${noteCh.html}</div>` : '';
  let vtChipsHtml = '';
  const matchedItems = rowOpts && Array.isArray(rowOpts.vaultItems) ? rowOpts.vaultItems : null;
  if (matchedItems && matchedItems.length) {
    vtChipsHtml = `<div class="vt-chips-row">${matchedItems
      .map(
        it =>
          `<button type="button" class="vt-chip" data-vault-open="${escAttr(it.id)}">${svgI('tkt', '')}${escH(it.chip || it.title)}</button>`
      )
      .join('')}</div>`;
  }
  return `<div class="sr sr-t${r[2] ? ' dr' : ''}${isNow ? ' nw' : ''}${isInter ? ' sr-i' : ''}"${placesAttr}${legAttr}${smAttr}${skmAttr}${tiAttr}${riAttr}${rtAttr}${stAttr}${shAttr}><b class="sr-tm">${r[0]}</b><span class="sr-rail" aria-hidden="true"><i></i></span><div class="sr-body"><div class="sr-h">${headIco}${headCh.html}${!metaHtml ? nowPill : ''}</div>${subHtml}${metaHtml}${vtChipsHtml}</div></div>`;
}

const CONN_ICO = {
  walk: 'wlk',
  metro: 'metro',
  rail: 'trn',
  bus: 'bus',
  lift: 'cbl',
  boat: 'boat',
  car: 'car',
  snow: 'snow'
};

function sInlineConn(cn) {
  if (!Array.isArray(cn) || cn.length < 4) return '';
  const ti =
    Array.isArray(cn[1]) &&
    cn[1].length === 2 &&
    Number.isFinite(Number(cn[1][0])) &&
    Number.isFinite(Number(cn[1][1]))
      ? [Math.trunc(Number(cn[1][0])), Math.trunc(Number(cn[1][1]))]
      : null;
  if (!ti) return '';
  const mode = String(cn[2] || 'walk').trim() || 'walk';
  const ico = CONN_ICO[mode] || 'wlk';
  const fullLabel = String(cn[3] || '').trim();
  if (!fullLabel) return '';
  const mShort = INLINE_SHORT_RE.exec(fullLabel);
  const shortLabel = mShort ? mShort[1].trim() : fullLabel;
  const places = Array.isArray(cn[4]) ? cn[4].map(x => String(x || '').trim()).filter(Boolean) : [];
  const spAttr = places.length ? ` data-sp="${escAttr(places.join('|'))}"` : '';
  const smAttr = ` data-sm="${escAttr(mode)}"`;
  const tiAttr = ` data-ti="${ti[0]},${ti[1]}"`;
  const shAttr = ` data-sh="${escAttr(fullLabel)}"`;
  const titleAttr = shortLabel !== fullLabel ? ` title="${escAttr(fullLabel)}"` : '';
  return `<button type="button" class="sr-leg sr-leg-sub sr-i"${spAttr}${smAttr}${tiAttr}${shAttr}${titleAttr}>${svgI(ico, '')}<span>${escH(shortLabel)}</span></button>`;
}

function sConn(cn) {
  if (!Array.isArray(cn) || cn.length < 4) return '';
  const ti =
    Array.isArray(cn[1]) &&
    cn[1].length === 2 &&
    Number.isFinite(Number(cn[1][0])) &&
    Number.isFinite(Number(cn[1][1]))
      ? [Math.trunc(Number(cn[1][0])), Math.trunc(Number(cn[1][1]))]
      : null;
  if (!ti) return '';
  const mode = String(cn[2] || 'walk').trim() || 'walk';
  const ico = CONN_ICO[mode] || 'wlk';
  const label = String(cn[3] || '').trim();
  if (!label) return '';
  const places = Array.isArray(cn[4]) ? cn[4].map(x => String(x || '').trim()).filter(Boolean) : [];
  const spAttr = places.length ? ` data-sp="${escAttr(places.join('|'))}"` : '';
  const smAttr = ` data-sm="${escAttr(mode)}"`;
  const tiAttr = ` data-ti="${ti[0]},${ti[1]}"`;
  const shAttr = ` data-sh="${escAttr(label)}"`;
  return `<div class="sr-conn sr-i"${spAttr}${smAttr}${tiAttr}${shAttr}><span class="sr-rail" aria-hidden="true"><i></i></span><button type="button" class="sr-cpill">${svgI(ico, '')}<span>${escH(label)}</span></button></div>`;
}

function chkIn(b, bi) {
  const o = b.h;
  if (!o) return '';
  const io = String(o.io || '').split(' / ')[0].trim();
  const hasPark = o.p && !/^не нужна(?=$|[\s.,;:()–—-])/i.test(String(o.p).trim());
  const pTxt = hasPark ? (/парковк/i.test(o.p) ? o.p : 'парковка: ' + o.p) : '';
  const sp = bi != null && bi >= 0 ? `@${bi}` : '';
  const subParts = [io ? 'заезд ' + io : '', pTxt].filter(Boolean).join(' · ');
  const mapDock = o.m
    ? `<span class="pl-dock"><a class="pl-dk is-pri" href="${escAttr(o.m)}" target="_blank" rel="noopener" title="Открыть на карте" aria-label="Открыть ${escAttr(o.n)} на карте">${svgI('pin', '')}</a></span>`
    : '';
  return `<div class="chk"${sp ? ` data-sp="${escAttr(sp)}" data-st="Заезд" data-sh="${escAttr(o.n || '')}"` : ''}>${svgI('bed', '')}<div><b>${escH(o.n)}</b>${subParts ? `<small>${escH(subParts)}</small>` : ''}</div>${mapDock}</div>`;
}

function dayLogisticsMeta(k) {
  const p = (D.DAYPLAN && D.DAYPLAN[k]) || {};
  const r = (D.DAYR && D.DAYR[k]) || { km: 0 };
  const trnTxt = D.TRN_DAY && D.TRN_DAY[k] ? String(D.TRN_DAY[k]).trim() : '';
  const wkm = WALK_DAY_KM(k);
  const wkmS = wkm >= 0.3 ? wkm.toFixed(1).replace('.', ',') : '';
  const hasBoat = (D.LIFT || []).some(l => l.d === k && l.kind === 'boat');
  const isBoat = p.mode === 'boat';
  const isBus = p.mode === 'bus';
  const isTrn = p.mode === 'trn' || isBus || isBoat;
  const isWalkOnly = !r.km || p.walk === 1;
  if (isBoat) {
    return { ico: 'boat', text: trnTxt || (r.km ? `${r.km} км` : 'паром') };
  }
  if (isWalkOnly) {
    return {
      ico: hasBoat && !wkmS ? 'boat' : 'wlk',
      text: wkmS ? `${wkmS} км` : hasBoat ? 'паром' : 'пешком'
    };
  }
  if (isTrn) {
    const ico = isBus ? 'bus' : /^паром/i.test(trnTxt) ? 'boat' : 'trn';
    return { ico, text: trnTxt || `${r.km} км` };
  }
  if (r.km > 0) {
    return { ico: 'car', text: `${r.km} км` };
  }
  return trnTxt ? { ico: 'trn', text: trnTxt } : null;
}

function renderCalloutBody(items, listCls) {
  const clean = (Array.isArray(items) ? items : items != null ? [items] : [])
    .map(x => String(x || '').trim())
    .filter(Boolean);
  if (!clean.length) return '';
  if (clean.length === 1) return `<span>${lnk(clean[0])}</span>`;
  return `<ul class="${listCls}">${clean.map(t => `<li>${lnk(t)}</li>`).join('')}</ul>`;
}

function buildDayShellMeta(bi, d, { hideHead = false } = {}) {
  const wxStamp = S.WX ? String(S.WX.t || 1) : '0';
  const nowIdx = nowRow(d.d);
  const cacheKey = `${(S.TRIP && S.TRIP.id) || ''}|${bi}|${d.d}|${hideHead ? 1 : 0}|${isVaultUnlocked() ? 1 : 0}|${wxStamp}|${TODAY || ''}|${nowIdx}|${D.viewpointsLoaded ? 1 : 0}|${D.guideLoaded ? 1 : 0}`;
  const cached = _sDayPartsCache.get(cacheKey);
  if (cached !== undefined) return { cacheKey, cached };

  const mv = d.mv;
  const ttl = d.t;
  const b = D.B[bi];
  const isEuro = !S.TRIP || S.TRIP.id === 'eurotour';
  const tzOff = S.TRIP && Number.isFinite(S.TRIP.tzOffset) ? S.TRIP.tzOffset : 1;
  const ss = sunset(d.d, b.ll, tzOff);
  const isLastSingle = isSingleBase() && D.DKEYS.length && d.d === D.DKEYS[D.DKEYS.length - 1];
  const isEuroLast = isEuro && d.d === '8.02';
  const log = dayLogisticsMeta(d.d);

  const f = S.WX && S.WX.b && fmtD(S.WX.b[bi], iso(d.d));
  const m = f && isEuro && MT[bi] && S.WX.m && fmtD(S.WX.m[bi], iso(d.d));
  const wxIco = f ? WIc(f.w) : WIc(normWxCode(b.wn));
  const wxTemp = f ? `${f.mx}° / ${f.mn}°` : b.w ? String(b.w).trim() : '';

  const ice =
    f && f.mn <= 1
      ? [
          isSingleBase()
            ? `<strong>Скользко утром.</strong> Ночью до ${f.mn}°: на брусчатке, ступенях и набережной возможна наледь — обувь с цепкой подошвой.`
            : `<strong>Гололёд.</strong> Ночью до ${f.mn}°: утром в тени и на перевалах возможен чёрный лёд — ехать плавно.`
        ]
      : [];
  const br = D.BORDER[d.d];
  const am = [
    ...(Array.isArray(d.am) ? d.am : d.am ? [d.am] : []),
    ...(br ? (Array.isArray(br) ? br : [br]) : []),
    ...ice
  ]
    .map(x => String(x || '').trim())
    .filter(Boolean);

  let hdHtml = '';
  let pinnedHtml = '';
  let wxNoteHtml = '';

  if (hideHead) {
    const descParts = [];
    if (f) {
      if (f.c) descParts.push(f.c);
      if (f.p != null) descParts.push(`осадки ${f.p}`);
      if (m) descParts.push(`горы ${m.mx}°/${m.mn}°`);
      else if (f.mn <= 1) descParts.push(isSingleBase() ? 'скользко' : 'гололёд');
    } else if (b.wn) {
      descParts.push(`${b.wn} · норма`);
    } else if (wxTemp) {
      descParts.push('норма');
    }
    const wxDesc = descParts.join(' · ');
    const logPillHtml = log
      ? `<span class="sd-logpill">${svgI(log.ico, '')}<span>${escH(log.text)}</span></span>`
      : '';
    const todayHtml = d.d === TODAY ? '<span class="tdy">сегодня</span>' : '';
    const barRight =
      todayHtml || logPillHtml ? `<div class="sd-bar-r">${todayHtml}${logPillHtml}</div>` : '';
    pinnedHtml = `<div class="sdh sdh-day-bar${d.d === TODAY ? ' is-today' : ''}"><div class="sd-wxbar">${wxIco}<div class="sd-wxbar-t">${wxTemp ? `<b>${escH(wxTemp)}</b>` : ''}${wxDesc ? `<small>${escH(wxDesc)}</small>` : ''}</div></div>${barRight}</div>`;
  } else {
    const subParts = [];
    if (isEuroLast) subParts.push('вылет (BUD)');
    else if (isLastSingle) {
      subParts.push(
        S.TRIP && S.TRIP.overview && S.TRIP.overview.outSub
          ? 'вылет · ' + S.TRIP.overview.outSub
          : 'вылет'
      );
    } else if (mv) {
      subParts.push('переезд');
    }
    subParts.push('закат ' + ss);
    if (log && log.text) subParts.push(log.text);
    const sub = subParts.join(' · ');
    const wxPillHtml = wxTemp ? `<span class="sd-wxpill">${wxIco}<span>${escH(wxTemp)}</span></span>` : '';
    const todayHtml = d.d === TODAY ? '<span class="tdy">сегодня</span>' : '';
    const rightHtml =
      todayHtml && wxPillHtml
        ? `<div class="sdh-r">${todayHtml}${wxPillHtml}</div>`
        : todayHtml || wxPillHtml;
    hdHtml = `<div class="sdh"><div class="sdd"><b>${d.d.split('.')[0]}</b><small>${d.wd}</small></div><div class="sdt"><h4>${escH(ttl)}</h4><small>${escH(sub)}</small></div>${rightHtml}</div>`;

    if (f) {
      const extraParts = [];
      if (f.c) extraParts.push(f.c);
      if (f.p != null) extraParts.push(`осадки ${f.p}`);
      const mLine = m ? `<br><small>${escH(MT[bi].n)} (${MT[bi].el} м): ${m.mx}° / ${m.mn}°, ${escH(m.c)}</small>` : '';
      if (extraParts.length || mLine) {
        wxNoteHtml = `<div class="sd-wxnote">${wxIco}<span>${escH(extraParts.join(' · '))}${mLine}</span></div>`;
      }
    } else if (b.wn) {
      wxNoteHtml = `<div class="sd-wxnote">${wxIco}<span>${escH(b.wn)} <small>· норма</small></span></div>`;
    }
  }

  const cnBySlot = new Map();
  const inlineCnBySlot = new Map();
  if (Array.isArray(d.cn)) {
    for (const cn of d.cn) {
      if (!Array.isArray(cn) || cn.length < 4) continue;
      const slot = Math.trunc(Number(cn[0]));
      if (!Number.isFinite(slot)) continue;
      const targetMap = cn[5] === 1 ? inlineCnBySlot : cnBySlot;
      if (!targetMap.has(slot)) targetMap.set(slot, []);
      targetMap.get(slot).push(cn);
    }
  }
  const amHtml = am.length
    ? `<div class="tmr am">${svgI('srise', '')}<div class="tmr-in"><b>Утром</b>${renderCalloutBody(am, 'tmr-list')}</div></div>`
    : '';
  const infoInner = hideHead ? amHtml : amHtml + wxNoteHtml;
  const infoHtml = infoInner ? `<div class="sd-info">${infoInner}</div>` : '';
  const openHtml = hideHead
    ? `<div class="sd sd-no-hd${d.d === TODAY ? ' today' : ''}" data-d="${d.d}"><div class="sd-bd">${infoHtml}<div class="stl">`
    : `<div class="sd${d.d === TODAY ? ' today' : ''}" data-d="${d.d}">${hdHtml}<div class="sd-bd">${infoHtml}<div class="stl">`;
  const nItems = (
    Array.isArray(d.n)
      ? d.n.flatMap(x => String(x || '').split('\n'))
      : d.n
        ? String(d.n).split('\n')
        : []
  )
    .map(x => x.trim())
    .filter(Boolean);
  const nHtml = nItems.length
    ? `<div class="sn${nItems.length > 1 ? ' sn-multi' : ''}"><b>Важно</b>${renderCalloutBody(nItems, 'sn-list')}</div>`
    : '';
  const tmItems = (Array.isArray(d.tm) ? d.tm : d.tm ? [d.tm] : [])
    .map(x => String(x || '').trim())
    .filter(Boolean);
  const tmHtml = tmItems.length
    ? `<div class="tmr">${svgI('moon', '')}<div class="tmr-in"><b>На завтра</b>${renderCalloutBody(tmItems, 'tmr-list')}</div></div>`
    : '';
  const tailHtml = `${nHtml}${D.MVD.has(d.d) ? chkIn(b, bi) : ''}${tmHtml}`;
  const tripId = (S.TRIP && S.TRIP.id) || 'eurotour';
  const dayVaultMap = isVaultUnlocked() && d.d ? resolveDayVaultItems(tripId, d.d, d.r || []) : null;
  return {
    cacheKey,
    cached: null,
    bi,
    d,
    nowIdx,
    cnBySlot,
    inlineCnBySlot,
    dayVaultMap,
    openHtml,
    tailHtml,
    pinnedHtml
  };
}

function getDayParts(bi, d, opts = {}) {
  const meta = buildDayShellMeta(bi, d, opts);
  if (meta.cached) return meta.cached;
  const dayCtx = buildDayMatchCtx(bi, d.d);
  const stlParts = [];
  const preCn = meta.cnBySlot.get(-1);
  if (preCn) preCn.forEach(cn => stlParts.push(sConn(cn)));
  d.r.forEach((r, ri) => {
    stlParts.push(
      sRow(r, bi, ri === meta.nowIdx, d.d, ri, d.r.length, dayCtx, {
        hasPostConn: meta.cnBySlot.has(ri),
        inlineCns: meta.inlineCnBySlot.get(ri) || null,
        vaultItems: meta.dayVaultMap ? meta.dayVaultMap[ri] : null
      })
    );
    const postCn = meta.cnBySlot.get(ri);
    if (postCn) postCn.forEach(cn => stlParts.push(sConn(cn)));
  });
  const fullHtml = `${meta.openHtml}${stlParts.join('')}</div>${meta.tailHtml}</div></div>`;
  const parts = {
    d: d.d,
    openHtml: meta.openHtml,
    stlParts,
    tailHtml: meta.tailHtml,
    pinnedHtml: meta.pinnedHtml || '',
    fullHtml
  };
  _sDayPartsCache.set(meta.cacheKey, parts);
  return parts;
}

function createDayRowStreamer(bi, d, opts = {}, batchSize = 3) {
  let state = null;
  const init = () => {
    if (state) return state;
    const meta = buildDayShellMeta(bi, d, opts);
    if (meta.cached) {
      state = {
        done: false,
        opened: false,
        tailDone: false,
        d: d.d,
        cached: meta.cached,
        partIdx: 0
      };
      return state;
    }
    state = {
      done: false,
      opened: false,
      tailDone: false,
      d: d.d,
      meta,
      dayCtx: buildDayMatchCtx(bi, d.d),
      rowIdx: 0,
      builtParts: []
    };
    return state;
  };

  return {
    renderInitial(count = batchSize) {
      const st = init();
      if (st.cached) {
        const cp = st.cached;
        const end = Math.min(cp.stlParts.length, Math.max(count, count + 2));
        const sliceHtml = cp.stlParts.slice(0, end).join('');
        st.partIdx = end;
        st.opened = true;
        const finishedRows = st.partIdx >= cp.stlParts.length;
        const tailNow = finishedRows ? cp.tailHtml : '';
        if (finishedRows) {
          st.tailDone = true;
          st.done = true;
        }
        return {
          html: `${cp.openHtml}${sliceHtml}</div>${tailNow}</div></div>`,
          pinnedHtml: cp.pinnedHtml || '',
          more: !st.done
        };
      }
      const { meta, dayCtx } = st;
      const rows = d.r || [];
      const chunkParts = [];
      const preCn = meta.cnBySlot.get(-1);
      if (preCn) {
        for (let k = 0; k < preCn.length; k++) {
          const ch = sConn(preCn[k]);
          chunkParts.push(ch);
          st.builtParts.push(ch);
        }
      }
      const end = Math.min(rows.length, count);
      for (let ri = 0; ri < end; ri++) {
        const rh = sRow(rows[ri], bi, ri === meta.nowIdx, d.d, ri, rows.length, dayCtx, {
          hasPostConn: meta.cnBySlot.has(ri),
          inlineCns: meta.inlineCnBySlot.get(ri) || null,
          vaultItems: meta.dayVaultMap ? meta.dayVaultMap[ri] : null
        });
        chunkParts.push(rh);
        st.builtParts.push(rh);
        const postCn = meta.cnBySlot.get(ri);
        if (postCn) {
          for (let k = 0; k < postCn.length; k++) {
            const ch = sConn(postCn[k]);
            chunkParts.push(ch);
            st.builtParts.push(ch);
          }
        }
      }
      st.rowIdx = end;
      st.opened = true;
      const finishedRows = st.rowIdx >= rows.length;
      const tailNow = finishedRows ? meta.tailHtml : '';
      if (finishedRows) {
        st.tailDone = true;
        st.done = true;
        const fullHtml = `${meta.openHtml}${st.builtParts.join('')}</div>${meta.tailHtml}</div></div>`;
        _sDayPartsCache.set(meta.cacheKey, {
          d: d.d,
          openHtml: meta.openHtml,
          stlParts: st.builtParts,
          tailHtml: meta.tailHtml,
          pinnedHtml: meta.pinnedHtml || '',
          fullHtml
        });
      }
      return {
        html: `${meta.openHtml}${chunkParts.join('')}</div>${tailNow}</div></div>`,
        pinnedHtml: meta.pinnedHtml || '',
        more: !st.done
      };
    },
    step(sbd, allAtOnce = false) {
      const st = init();
      if (st.done || !sbd.isConnected) return false;
      if (st.cached) {
        const cp = st.cached;
        if (allAtOnce) {
          if (!st.opened) {
            sbd.insertAdjacentHTML('beforeend', cp.fullHtml);
          } else {
            const rem = cp.stlParts.slice(st.partIdx).join('');
            if (rem) {
              const stl = sbd.querySelector(`.sd[data-d="${cp.d}"] .stl`);
              if (stl) stl.insertAdjacentHTML('beforeend', rem);
            }
            if (!st.tailDone && cp.tailHtml) {
              const bd = sbd.querySelector(`.sd[data-d="${cp.d}"] .sd-bd`);
              if (bd) bd.insertAdjacentHTML('beforeend', cp.tailHtml);
            }
          }
          st.done = true;
          return false;
        }
        const end = Math.min(cp.stlParts.length, st.partIdx + batchSize);
        const sliceHtml = cp.stlParts.slice(st.partIdx, end).join('');
        st.partIdx = end;
        const finishedRows = st.partIdx >= cp.stlParts.length;
        if (!st.opened) {
          st.opened = true;
          const tailNow = finishedRows ? cp.tailHtml : '';
          if (finishedRows) st.tailDone = true;
          sbd.insertAdjacentHTML('beforeend', `${cp.openHtml}${sliceHtml}</div>${tailNow}</div></div>`);
        } else {
          if (sliceHtml) {
            const stl = sbd.querySelector(`.sd[data-d="${cp.d}"] .stl`);
            if (stl) stl.insertAdjacentHTML('beforeend', sliceHtml);
          }
          if (finishedRows && !st.tailDone) {
            st.tailDone = true;
            if (cp.tailHtml) {
              const bd = sbd.querySelector(`.sd[data-d="${cp.d}"] .sd-bd`);
              if (bd) bd.insertAdjacentHTML('beforeend', cp.tailHtml);
            }
          }
        }
        if (finishedRows) st.done = true;
        return !st.done;
      }

      const { meta, dayCtx } = st;
      const rows = d.r || [];
      let chunkParts = [];
      if (!st.opened) {
        const preCn = meta.cnBySlot.get(-1);
        if (preCn) {
          for (let k = 0; k < preCn.length; k++) {
            const ch = sConn(preCn[k]);
            chunkParts.push(ch);
            st.builtParts.push(ch);
          }
        }
      }
      const end = allAtOnce ? rows.length : Math.min(rows.length, st.rowIdx + batchSize);
      for (let ri = st.rowIdx; ri < end; ri++) {
        const rh = sRow(rows[ri], bi, ri === meta.nowIdx, d.d, ri, rows.length, dayCtx, {
          hasPostConn: meta.cnBySlot.has(ri),
          inlineCns: meta.inlineCnBySlot.get(ri) || null,
          vaultItems: meta.dayVaultMap ? meta.dayVaultMap[ri] : null
        });
        chunkParts.push(rh);
        st.builtParts.push(rh);
        const postCn = meta.cnBySlot.get(ri);
        if (postCn) {
          for (let k = 0; k < postCn.length; k++) {
            const ch = sConn(postCn[k]);
            chunkParts.push(ch);
            st.builtParts.push(ch);
          }
        }
      }
      st.rowIdx = end;
      const finishedRows = st.rowIdx >= rows.length;
      const chunkHtml = chunkParts.join('');
      if (!st.opened) {
        st.opened = true;
        const tailNow = finishedRows ? meta.tailHtml : '';
        if (finishedRows) st.tailDone = true;
        sbd.insertAdjacentHTML('beforeend', `${meta.openHtml}${chunkHtml}</div>${tailNow}</div></div>`);
      } else {
        if (chunkHtml) {
          const stl = sbd.querySelector(`.sd[data-d="${d.d}"] .stl`);
          if (stl) stl.insertAdjacentHTML('beforeend', chunkHtml);
        }
        if (finishedRows && !st.tailDone) {
          st.tailDone = true;
          if (meta.tailHtml) {
            const bd = sbd.querySelector(`.sd[data-d="${d.d}"] .sd-bd`);
            if (bd) bd.insertAdjacentHTML('beforeend', meta.tailHtml);
          }
        }
      }
      if (finishedRows) {
        st.done = true;
        const fullHtml = `${meta.openHtml}${st.builtParts.join('')}</div>${meta.tailHtml}</div></div>`;
        _sDayPartsCache.set(meta.cacheKey, {
          d: d.d,
          openHtml: meta.openHtml,
          stlParts: st.builtParts,
          tailHtml: meta.tailHtml,
          pinnedHtml: meta.pinnedHtml || '',
          fullHtml
        });
      }
      return !st.done;
    }
  };
}

function sDay(bi, d, opts = {}) {
  return getDayParts(bi, d, opts).fullHtml;
}

const isFreeVal = p => {
  const s = String(p || '').trim();
  return !s || /^бесплатно$/i.test(s) || /^0\s*(?:€|eur|chf|huf|ft|₺|try|tl)?$/i.test(s);
};

function fmtCoords(ll) {
  if (Array.isArray(ll) && ll.length >= 2) {
    const lat = Number(ll[0]);
    const lng = Number(ll[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return `${lat},${lng}`;
  }
  return '';
}

function parseMapsDest(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  const pinM = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (pinM) return `${pinM[1]},${pinM[2]}`;
  const atM = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (atM) return `${atM[1]},${atM[2]}`;
  try {
    const u = new URL(s);
    const q = u.searchParams.get('destination') || u.searchParams.get('query') || u.searchParams.get('q');
    if (q) return q.trim();
  } catch (e) {}
  return '';
}

export function parkDirUrl(dest) {
  if (!dest) return '';
  let target = '';
  if (Array.isArray(dest)) {
    target = fmtCoords(dest);
  } else if (typeof dest === 'string') {
    const trimmed = dest.trim();
    target = /^https?:\/\//i.test(trimmed) ? parseMapsDest(trimmed) : trimmed;
  } else if (typeof dest === 'object') {
    target =
      fmtCoords(dest.pk) ||
      fmtCoords(dest.pkll) ||
      parseMapsDest(dest.pku) ||
      parseMapsDest(dest.u) ||
      String(dest.pkq || dest.q || (dest.pkp && dest.pkp.n) || dest.pkn || '').trim() ||
      fmtCoords(dest.ll) ||
      String(dest.n || '').trim();
  }
  target = String(target || '').replace(/\([^)]*\d+\.\d+[^)]*\)/g, '').trim();
  if (!target) return '';
  const isCoord = /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(target);
  return `https://www.google.com/maps/dir/?api=1&destination=${isCoord ? target : encodeURIComponent(target)}&travelmode=driving`;
}

function compactMetaK(raw, { hideDate = false, hasChip = false } = {}) {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = s.replace(/\s*·\s*бесплатно\b/gi, '');
  if (hasChip) {
    s = s
      .replace(/\s*\((?:~|≈)?(?:€|CHF|₺)\s*[\d.,–-]+[^)]*\)\s*$/i, '')
      .replace(/\s*·\s*(?:(?:пасс|CMN)\s+)?(?:~|≈)?(?:€|CHF|₺)\s*[\d.,–-]+(?:\s*(?:онлайн|зима|опц\.?|на двоих|за двоих))?\s*$/i, '')
      .replace(/\s*·\s*(?:~|≈)?[\d.,–-]+\s*(?:TL|TRY|Ft|HUF)(?:\s*(?:на двоих|за двоих))?\s*$/i, '')
      .replace(/\b(лифт)\s+(?:€|CHF)\s*[\d.,–-]+(?:\s*RT)?/gi, '$1');
  }
  if (hideDate) {
    s = s
      .replace(/\s*\((?:вечер\s+)?(?:пн|вт|ср|чт|пт|сб|вс)\)/gi, '')
      .replace(/^(?:Пн|Вт|Ср|Чт|Пт|Сб|Вс)\s*·\s*/, '')
      .replace(/\s*·\s*(?:Пн|Вт|Ср|Чт|Пт|Сб|Вс)(?=\s*·|\s*$)/g, '')
      .replace(/^(?:Пн|Вт|Ср|Чт|Пт|Сб|Вс)\s+(?=\d|(?:до|с)\s|общий)/, '')
      .replace(/(·\s*)(?:Пн|Вт|Ср|Чт|Пт|Сб|Вс)\s+(?=(?:до|с)\s|\d)/g, '$1')
      .replace(/(\bSixt\s+)(?:Пн|Вт|Ср|Чт|Пт|Сб|Вс)\s+/g, '$1');
  }
  return s.replace(/\s{2,}/g, ' ').replace(/^[·–—-]\s*|\s*[·–—-]$/g, '').trim();
}

const BOOKED_CHIP_RE = /заброн|бронь|куплен|оплач|вкл\.|✓|✅/i;
const STRIP_FOR_TWO_RE =
  /\s*(?:(?:на|за)\s+двоих|\/\s*2(?=$|[\s,;·)]|\.(?!\d))(?!\s*(?:ч(?:ас|\.)?|мин|дн|сут|км|м\b|чел)))/gi;
const CHIP_PRICE_SEG_RE =
  /^((?:~|≈)?(?:(?:€|CHF|₺)\s*\d[\d\s.,–-]*|\d[\d\s.,–-]*\s*(?:€|CHF|₺|Ft|HUF|TL|TRY))(?:\s*\/\s*чел\.?)?)(?:\s*\([^)]+\))?$/i;
const CHIP_LEAD_PRICE_RE =
  /^((?:~|≈)?(?:(?:€|CHF|₺)\s*\d[\d\s.,–-]*|\d[\d\s.,–-]*\s*(?:€|CHF|₺|Ft|HUF|TL|TRY))(?:\s*\/\s*чел\.?)?)(?:\s*\([^)]+\))?(?:\s*[·+;,]\s*.*)?$/i;
const LEAD_BOOKED_RE =
  /^(?:(?:[✅✓]\s*)?(?:забронирован[оа]?|заброн\.?|оплачен[оа]?|куплен[оаы]?)|⏳\s*запрос(?:\s+брони)?)\s*(?:\([^)]*\)\s*|[:·–-]\s*)*/i;
const normUrl = u => String(u || '').trim().replace(/\/+$/, '').toLowerCase();
function fmtChipLabel(s) {
  let out = String(s || '')
    .trim()
    .replace(/^[✓✅]\s*бесплатно\s*\(([^)]+)\)$/i, '✓ Вкл. ($1)')
    .replace(STRIP_FOR_TWO_RE, '')
    .replace(/\s*\(\s*\)/g, '')
    .replace(/^в\s+пассе\s+/i, 'Пасс ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const mTime = out.match(
    /^(?:[✅✓]\s*)?(?:забронирован[оа]?|заброн\.?|куплен[оаы]?|оплачен[оа]?)\s+(\d{1,2}:\d{2}(?:[–-]\d{1,2}:\d{2})?)$/i
  );
  if (mTime) return `✓ ${mTime[1]}`;
  const mTour = out.match(
    /^(?:[✅✓]\s*)?тур\s+(?:забронирован[оа]?|заброн\.?)\s+(\d{1,2}:\d{2}(?:[–-]\d{1,2}:\d{2})?)$/i
  );
  if (mTour) return `✓ Тур ${mTour[1]}`;
  const mPend = out.match(/^⏳\s*запрос\s+(\d{1,2}:\d{2}(?:[–-]\d{1,2}:\d{2})?)$/i);
  if (mPend) return `⏳ ${mPend[1]}`;
  return out;
}
function extractChipPrice(...sources) {
  const clean = s =>
    String(s || '')
      .replace(/^[✅✓⏳]\s*/, '')
      .replace(/^(?:забронирован[оа]?|заброн\.?|оплачен[оа]?|куплен[оаы]?|запрос(?:\s+брони)?)\s*/i, '')
      .replace(STRIP_FOR_TWO_RE, '')
      .replace(/\s*\(\s*\)/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  for (const raw of sources) {
    const str = clean(raw);
    if (!str) continue;
    const ml = str.match(CHIP_LEAD_PRICE_RE);
    if (ml) return ml[1].trim();
    for (const seg of str.split(/\s*·\s*/)) {
      const ms = seg.trim().match(CHIP_PRICE_SEG_RE);
      if (ms) return ms[1].trim();
    }
  }
  return '';
}

function placeFilterCat(ic) {
  if (ic === 'fod') return 'food';
  if (ic === 'cof') return 'cof';
  if (ic === 'cam') return 'vp';
  return 'loc';
}

function clearPlacesFilterBar() {
  cancelFilterIndRafs();
  _lastWalletPublicBk = '';
  document.querySelectorAll('#sheet > .pl-flt').forEach(el => el.remove());
}

function mountWalletFilterBar(sbd, publicBkHtml, { animate = true, syncIndNow = true } = {}) {
  if (!sbd || !S.SGUIDE || S.GTAB !== 'bk' || !isVaultUnlocked()) {
    clearPlacesFilterBar();
    return;
  }
  const items = typeof getWalletFilterItems === 'function' ? getWalletFilterItems(publicBkHtml) : [];
  if (!Array.isArray(items) || items.length < 2) {
    clearPlacesFilterBar();
    return;
  }
  const sig = items.map(it => `${it.id}:${it.count ?? ''}`).join(',');
  clearPlacesFilterBar();
  const chipsHtml = items
    .map((it, idx) => {
      const active = Boolean(it.active);
      const icoHtml = it.icon ? fltIconSvg(it.icon) : '';
      const cntHtml = it.count != null && it.count !== '' ? `<i class="pl-fcnt">${escH(String(it.count))}</i>` : '';
      return `<button type="button" class="pl-fchip${active ? ' on' : ''}" data-wflt="${escAttr(it.id)}" style="--fd:${idx * 34}ms" aria-pressed="${active ? 'true' : 'false'}">${icoHtml}<span>${escH(it.label)}</span>${cntHtml}</button>`;
    })
    .join('');
  sbd.insertAdjacentHTML(
    'beforebegin',
    `<div class="pl-flt vw-flt${animate ? ' is-in' : ''}" data-sig="${escAttr(sig)}" role="toolbar" aria-label="Фильтр броней">${chipsHtml}<span class="pl-flt-ind" aria-hidden="true"></span></div>`
  );
  if (syncIndNow) {
    const flt = $('#sheet > .pl-flt.vw-flt');
    if (flt && flt.isConnected) {
      syncFilterInd(flt, false);
      const activeChip = flt.querySelector('.pl-fchip.on');
      if (activeChip && flt.scrollWidth > flt.clientWidth + 1 && typeof activeChip.scrollIntoView === 'function') {
        activeChip.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'auto' });
      }
    }
  }
}

function applyPlacesFilter(sbd, cat, { animateInd = true, animateList = false, cards = null, skipInd = false } = {}) {
  if (!sbd) return;
  const list = cards || [...sbd.querySelectorAll('.pl[data-fcat]')];
  let next = cat || 'all';
  if (next !== 'all' && !list.some(el => el.dataset.fcat === next)) {
    next = 'all';
  }
  _plFilter = next;

  const flt = $('#sheet > .pl-flt');
  if (flt) {
    flt.querySelectorAll('.pl-fchip[data-pflt]').forEach(btn => {
      const isOn = btn.dataset.pflt === next;
      btn.classList.toggle('on', isOn);
      btn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
    });
    if (!skipInd) syncFilterInd(flt, animateInd);
  }

  for (const el of list) {
    el.hidden = next !== 'all' && el.dataset.fcat !== next;
  }

  let curGrp = null;
  let grpHasVis = false;
  let grpHasAny = false;
  let curKd = null;
  let kdHasVis = false;
  let kdHasAny = false;

  const flushKd = () => {
    if (curKd) curKd.hidden = kdHasAny && !kdHasVis;
    curKd = null;
    kdHasVis = false;
    kdHasAny = false;
  };

  const flushGrp = () => {
    flushKd();
    if (curGrp) curGrp.hidden = grpHasAny && !grpHasVis;
    curGrp = null;
    grpHasVis = false;
    grpHasAny = false;
  };

  for (const child of sbd.children) {
    child.classList.remove('pl-first');
    if (child.classList.contains('grp')) {
      flushGrp();
      curGrp = child;
    } else if (child.classList.contains('kd')) {
      flushKd();
      curKd = child;
    } else if (child.classList.contains('pl')) {
      const vis = !child.hidden;
      if (curKd) {
        kdHasAny = true;
        if (vis) kdHasVis = true;
      }
      if (curGrp) {
        grpHasAny = true;
        if (vis) grpHasVis = true;
      }
    }
  }
  flushGrp();

  for (const child of sbd.children) {
    if (child.hidden) continue;
    child.classList.add('pl-first');
    break;
  }
  if (animateList) {
    if (sbd.scrollTop > 0) sbd.scrollTop = 0;
    staggerSheetContent(sbd, { mode: 'filter' });
  }
}

function mountPlacesFilterBar(
  sbd,
  { animate = true, syncIndNow = true, counts: preCounts = null, total: preTotal = null, skipApply = false } = {}
) {
  if (!sbd || S.SGUIDE || S.stab !== 'pl') {
    clearPlacesFilterBar();
    _plFilter = 'all';
    return;
  }
  let cards = null;
  let counts = preCounts;
  let total = preTotal;
  if (!counts || total == null) {
    cards = [...sbd.querySelectorAll('.pl[data-fcat]')];
    counts = { loc: 0, food: 0, cof: 0, vp: 0 };
    for (const el of cards) {
      const c = el.dataset.fcat;
      if (Object.prototype.hasOwnProperty.call(counts, c)) counts[c]++;
    }
    total = cards.length;
  }
  const nonEmpty = PL_FILTER_CATS.filter(([id]) => counts[id] > 0);
  if (nonEmpty.length < 2) {
    clearPlacesFilterBar();
    _plFilter = 'all';
    return;
  }
  if (_plFilter !== 'all' && !counts[_plFilter]) {
    _plFilter = 'all';
  }
  const sig = `${total}|${nonEmpty.map(([id]) => `${id}:${counts[id]}`).join(',')}`;
  const existing = $('#sheet > .pl-flt');
  if (existing && !animate && existing.dataset.sig === sig && existing.querySelector('.pl-fchip')) {
    if (!skipApply) {
      if (_plFilter === 'all') {
        for (const child of sbd.children) {
          if (!child.hidden) {
            child.classList.add('pl-first');
            break;
          }
        }
        if (syncIndNow) syncFilterInd(existing, false);
      } else {
        applyPlacesFilter(sbd, _plFilter, { animateInd: false, cards, skipInd: !syncIndNow });
      }
    } else if (syncIndNow) {
      syncFilterInd(existing, false);
    }
    return;
  }
  const items = [
    ['all', 'Все', '', total, ''],
    ...nonEmpty.map(([id, label, ico, ariaTitle]) => [id, label, ico, counts[id], ariaTitle || ''])
  ];
  const chipsInner =
    items
      .map(([id, label, ico, cnt, ariaTitle], idx) => {
        const active = _plFilter === id;
        const icoHtml = ico ? svgI(ico, '') : '';
        const extra = ariaTitle ? ` aria-label="${escAttr(ariaTitle)}" title="${escAttr(ariaTitle)}"` : '';
        return `<button type="button" class="pl-fchip${active ? ' on' : ''}" data-pflt="${id}" style="--fd:${idx * 38}ms" aria-pressed="${active ? 'true' : 'false'}"${extra}>${icoHtml}<span>${label}</span><i class="pl-fcnt">${cnt}</i></button>`;
      })
      .join('') + '<span class="pl-flt-ind" aria-hidden="true"></span>';

  if (existing && !animate && !existing.dataset.sig) {
    cancelFilterIndRafs();
    existing.dataset.sig = sig;
    existing.innerHTML = chipsInner;
  } else {
    clearPlacesFilterBar();
    sbd.insertAdjacentHTML(
      'beforebegin',
      `<div class="pl-flt${animate ? ' is-in' : ''}" data-sig="${escAttr(sig)}" role="toolbar" aria-label="Фильтр мест">${chipsInner}</div>`
    );
  }
  if (!skipApply) {
    if (_plFilter === 'all') {
      for (const child of sbd.children) {
        if (!child.hidden) {
          child.classList.add('pl-first');
          break;
        }
      }
    } else {
      applyPlacesFilter(sbd, _plFilter, { animateInd: false, cards, skipInd: true });
    }
  }
  if (syncIndNow) {
    syncFilterInd($('#sheet > .pl-flt'), false);
  }
}

export function plRow(s, j, bi, opts = {}) {
  const hideDate = Boolean(opts && opts.hideDate);
  const isFood = s[3] === 'fod' || s[3] === 'cof';
  const tk = D.TICKET && D.TICKET[s[0]];
  const pki = getParkData(s[0], D.PARK[s[0]]);
  const siteUrl = String((D.SITE && D.SITE[s[0]]) || '').trim();
  const rawMenu = String((D.MENU && D.MENU[s[0]]) || '').trim();
  const menuUrl = rawMenu && (!siteUrl || normUrl(rawMenu) !== normUrl(siteUrl)) ? rawMenu : '';
  let chip = '';
  let isBkOk = false;
  let isBkPend = false;
  let bkLbl = '';
  if (tk) {
    const p = String(tk.p || '').trim();
    const isF = (!!tk.f && isFreeVal(p)) || isFreeVal(p);
    if (!isF) {
      const lbl = fmtChipLabel(shortBadge(p, 22));
      if (lbl && !isFreeVal(lbl)) {
        isBkOk = BOOKED_CHIP_RE.test(lbl);
        isBkPend = !isBkOk && /^⏳/.test(lbl);
        if (isBkOk || isBkPend) {
          bkLbl = lbl;
          const pr = extractChipPrice(p, tk.d, D.PRICE && D.PRICE[s[0]]);
          if (pr && !isFreeVal(pr)) {
            chip = `<span class="pl-tkt">${escH(shortBadge(pr, 22))}</span>`;
          }
        } else {
          const isPass = /^пасс\b/i.test(lbl);
          chip = `<span class="pl-tkt${isPass ? ' pl-tkt-pass' : ''}">${escH(lbl)}</span>`;
        }
      }
    }
  } else if (isFood && D.PRICE[s[0]]) {
    const prStr = String(D.PRICE[s[0]]);
    const fm = prStr.match(/^((?:~|≈)?(?:(?:€|CHF|₺)\s*[\d.,–-]+|[\d.,–-]+\s*(?:₺|TL|TRY|Ft|HUF)))/i);
    if (fm) {
      chip = `<span class="pl-tkt">${escH(fm[1].trim())}</span>`;
    }
  }
  const hasBookingBtn = isBkOk || isBkPend;
  let desc = String(shortOf(s) || '').trim();
  if (hasBookingBtn && LEAD_BOOKED_RE.test(desc)) {
    desc = desc.replace(LEAD_BOOKED_RE, '').trim();
    if (!desc && s[6]) {
      const fb = String(s[6]).replace(LEAD_BOOKED_RE, '').trim();
      if (fb) desc = fb;
    }
  }
  let isPkFree = false;
  let pkTxt = '';
  let pkDir = '';
  let pkTitle = '';
  if (pki) {
    isPkFree = pki.paid === 0 || pki.paid === false;
    const isPkPaid = pki.paid === 1 || pki.paid === true;
    const rawPkTxt = isPkFree ? 'Бесплатно' : isPkPaid && pki.p ? parkShortPrice(pki.p, 16) : '';
    if (rawPkTxt && (isPkFree || !isFreeVal(rawPkTxt))) {
      pkTxt = rawPkTxt;
    }
    pkDir = parkDirUrl(D.PARK[s[0]] || pki);
    pkTitle = 'Маршрут к парковке' + (pki.n ? ' · ' + pki.n : '') + (pkTxt ? ' (' + pkTxt + ')' : '');
  } else if (D.PARK && D.PARK[s[0]]) {
    pkDir = parkDirUrl(D.PARK[s[0]]);
    pkTitle = 'Маршрут к парковке';
  }
  const menuHost = menuUrl ? siteHost(menuUrl) : '';
  const siteHostStr = siteUrl ? siteHost(siteUrl) : '';
  const menuTitle = 'Меню' + (menuHost ? ' · ' + menuHost : '');
  const siteTitle = 'Сайт' + (siteHostStr ? ' · ' + siteHostStr : '');
  const gmTitle = 'Открыть в Google Maps';
  const dockBtns = [];
  if (hasBookingBtn) {
    const bkTitle =
      (isBkPend ? 'Запрос брони' : 'Билет и бронь') +
      (bkLbl ? ' · ' + bkLbl.replace(/^[✓✅⏳]\s*/, '') : '');
    dockBtns.push(
      `<button type="button" class="pl-dk is-tkt${isBkOk ? ' is-ok' : ' is-pend'}" data-bk-place="${escAttr(s[0])}" aria-haspopup="dialog" aria-expanded="false" title="${escAttr(bkTitle)}" aria-label="${escAttr(bkTitle + ' · ' + nm(s[0]))}">${svgI('tkt', '')}</button>`
    );
  }
  if (pkDir) {
    dockBtns.push(
      `<a class="pl-dk${isPkFree ? ' is-free' : ''}" href="${escAttr(pkDir)}" target="_blank" rel="noopener" title="${escAttr(pkTitle)}" aria-label="${escAttr(pkTitle)}">${svgI('pkg', '')}</a>`
    );
  }
  if (menuUrl) {
    dockBtns.push(
      `<a class="pl-dk" href="${escAttr(menuUrl)}" target="_blank" rel="noopener" title="${escAttr(menuTitle)}" aria-label="${escAttr(menuTitle)}">${svgI('fod', '')}</a>`
    );
  }
  if (siteUrl) {
    dockBtns.push(
      `<a class="pl-dk" href="${escAttr(siteUrl)}" target="_blank" rel="noopener" title="${escAttr(siteTitle)}" aria-label="${escAttr(siteTitle)}">${svgI('web', '')}</a>`
    );
  }
  dockBtns.push(
    `<a class="pl-dk is-gm" href="${escAttr(gm(s))}" target="_blank" rel="noopener" title="${gmTitle}" aria-label="${escAttr(gmTitle + ' · ' + nm(s[0]))}">${svgI('pin', '')}</a>`
  );
  const dockHtml = `<span class="pl-dock">${dockBtns.join('')}</span>`;
  const dateHtml = !hideDate && s[4] ? `<span class="d">${escH(s[4])}</span>` : '';
  let rawK = String(s[5] || '').trim();
  if (rawK && hasBookingBtn) {
    rawK = rawK.replace(LEAD_BOOKED_RE, '').trim();
  } else if (rawK && /заброн/i.test(desc)) {
    rawK = rawK.replace(/\s*\bзаброн(?:ировано|\.)?\b/gi, '').trim();
  }
  const kTxt = rawK ? compactMetaK(rawK, { hideDate, hasChip: Boolean(chip) }) : '';
  const kHtml = kTxt ? `<span class="k" title="${escAttr(rawK)}">${escH(kTxt)}</span>` : '';
  const pkSubHtml = pkTxt ? `<span class="pl-pks${isPkFree ? ' is-free' : ''}">P ${escH(pkTxt)}</span>` : '';
  const subParts = [dateHtml, kHtml, pkSubHtml].filter(Boolean);
  const subHtml = subParts.length
    ? `<div class="pl-sub">${subParts.join('<span class="pl-sep" aria-hidden="true">·</span>')}</div>`
    : '';
  const descHtml = desc ? `<p class="pl-desc">${desc}</p>` : '';
  const bodyHtml =
    descHtml || chip
      ? `<div class="pl-body"><div class="pl-row-b">${descHtml}${chip}</div></div>`
      : '';
  return `<div class="pl${isFood ? ' is-food' : ''}" data-fcat="${placeFilterCat(s[3])}" data-j="${j}"${bi != null ? ` data-b="${bi}"` : ''}><div class="pl-top"><div class="pic">${svgI(s[3], '')}</div><div class="pl-hd-t"><h4>${escH(nm(s[0]))}</h4>${subHtml}</div>${dockHtml}</div>${bodyHtml}</div>`;
}

function pushWithKindsEntries(entries, rows, baseIdx, opts = {}) {
  let pk = null;
  for (let idx = 0; idx < rows.length; idx++) {
    const r = rows[idx];
    const k = kindOf(r.s[0], baseIdx);
    if (k !== pk) {
      entries.push({ kind: 'hdr', html: `<div class="kd kd-${k}">${kLabel(k, baseIdx)}</div>` });
      pk = k;
    }
    entries.push({
      kind: 'pl',
      fcat: placeFilterCat(r.s[3]),
      render: () => plRow(r.s, r.j, r.bi, opts)
    });
  }
}

function pushBaseListEntries(entries, i) {
  const b = D.B[i];
  const seen = new Set();
  const rows = [];
  b.all.forEach((s, j) => {
    if (seen.has(s[0]) || !ownB(s, i)) return;
    seen.add(s[0]);
    rows.push({ s, j, bi: i, c: chron(s) });
  });
  rows.sort((a, c) => a.c[0] - c.c[0] || a.c[1] - c.c[1]);
  let d = null;
  let g = [];
  const fl = () => {
    if (!g.length) return;
    const k = D.DKEYS[d];
    let t = 'Без даты';
    if (k) {
      const x = D.B[D.DAYPLAN[k].b].days.find(y => y.d === k);
      t = k + (x ? ' ' + x.wd + ' · ' + x.t : '');
    }
    entries.push({ kind: 'hdr', html: `<div class="grp">${t}</div>` });
    pushWithKindsEntries(entries, g, i, { hideDate: Boolean(k) });
    g = [];
  };
  rows.forEach(r => {
    if (r.c[0] !== d) {
      fl();
      d = r.c[0];
    }
    g.push(r);
  });
  fl();
}

function pushVpEntries(entries, dayKeys) {
  const all = [];
  (dayKeys || []).forEach(d => (D.VIEWPOINTS[d] || []).forEach(v => all.push({ v, d })));
  if (!all.length) return;
  const showDay = (dayKeys || []).length > 1;
  const q = all.filter(x => x.v.t === 'quick');
  const o = all.filter(x => x.v.t === 'opt');
  entries.push({ kind: 'hdr', html: '<div class="grp vp-grp">Фототочки по дороге</div>' });
  if (q.length) {
    entries.push({
      kind: 'hdr',
      html: `<div class="kd vp-kd">${svgI('cam')}Короткие фототочки по пути · 5–15 мин</div>`
    });
    for (let i = 0; i < q.length; i++) {
      const x = q[i];
      entries.push({ kind: 'vp', fcat: 'vp', render: () => vpRow(x.v, x.d, showDay) });
    }
  }
  if (o.length) {
    entries.push({
      kind: 'hdr',
      html: `<div class="kd kd-base vp-kd">${svgI('eye')}Дольше / в запас — по возможности</div>`
    });
    for (let i = 0; i < o.length; i++) {
      const x = o[i];
      entries.push({ kind: 'vp', fcat: 'vp', render: () => vpRow(x.v, x.d, showDay) });
    }
  }
}

function buildPlacesEntries(b) {
  const entries = [];
  if (S.SDAY) {
    const seen = new Set();
    const st = stopsOf(S.SDAY).filter(s => s.s && !seen.has(s.n) && seen.add(s.n));
    if (st.length) {
      pushWithKindsEntries(
        entries,
        st.map(s => ({ s: s.s, j: s.si, bi: s.bi })),
        D.DAYPLAN[S.SDAY].b,
        { hideDate: true }
      );
    } else {
      entries.push({ kind: 'hdr', html: '<div class="grp">В этот день мест нет</div>' });
    }
    pushVpEntries(entries, [S.SDAY]);
  } else if (S.SLEG === 1) {
    if (b.en.length) {
      const sorted = b.en.map((s, j) => [s, j]).sort((x, y) => byC(x[0], y[0]));
      for (let i = 0; i < sorted.length; i++) {
        const [s, j] = sorted[i];
        entries.push({
          kind: 'pl',
          fcat: placeFilterCat(s[3]),
          render: () => plRow(s, j, null, { hideDate: true })
        });
      }
    } else {
      entries.push({ kind: 'hdr', html: '<div class="grp">Остановок по пути нет</div>' });
    }
    pushVpEntries(entries, [b.days[0].d]);
  } else {
    pushBaseListEntries(entries, S.sb);
    pushVpEntries(entries, b.days.map(d => d.d));
  }
  const counts = { loc: 0, food: 0, cof: 0, vp: 0 };
  let total = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.kind === 'pl' || e.kind === 'vp') {
      total++;
      if (Object.prototype.hasOwnProperty.call(counts, e.fcat)) counts[e.fcat]++;
    }
  }
  return { entries, counts, total };
}

function renderEntriesChunk(entries, startIdx, maxCards = 0) {
  let html = '';
  let i = startIdx;
  let cards = 0;
  while (i < entries.length) {
    const e = entries[i];
    if (e.kind === 'pl' || e.kind === 'vp') {
      html += e.render();
      cards++;
      i++;
      if (maxCards > 0 && cards >= maxCards) break;
    } else {
      html += e.html;
      i++;
    }
  }
  return { html, nextIdx: i };
}

export function vpRow(v, d, showDay) {
  let chip = '';
  if (v.tkt) {
    const p = String(v.tkt.p || '').trim();
    const isF = (!!v.tkt.f && isFreeVal(p)) || isFreeVal(p);
    if (!isF) {
      const lbl = fmtChipLabel(shortBadge(p, 22));
      if (lbl && !isFreeVal(lbl)) {
        const isOk = BOOKED_CHIP_RE.test(lbl);
        const isPass = !isOk && /^пасс\b/i.test(lbl);
        chip = `<span class="pl-tkt${isOk ? ' is-ok' : isPass ? ' pl-tkt-pass' : ''}">${escH(lbl)}</span>`;
      }
    }
  }
  const pkObj = vpParkObj(v);
  const pkDir = v.pku || v.pk ? parkDirUrl(v) : '';
  let isPkFree = false;
  let pkTxt = '';
  if (pkObj) {
    isPkFree = pkObj.paid === 0 || pkObj.paid === false;
    const isPkPaid = pkObj.paid === 1 || pkObj.paid === true;
    const rawPkTxt = isPkFree ? 'Бесплатно' : isPkPaid && pkObj.p ? parkShortPrice(pkObj.p, 16) : '';
    if (rawPkTxt && (isPkFree || !isFreeVal(rawPkTxt))) {
      pkTxt = rawPkTxt;
    }
  }
  const pkTitle = 'Маршрут к парковке' + (pkObj && pkObj.n ? ' · ' + pkObj.n : '') + (pkTxt ? ' (' + pkTxt + ')' : '');
  const vHost = v.site ? siteHost(v.site) : '';
  const siteTitle = (v.sitel || 'Официальный сайт') + (vHost ? ' · ' + vHost : '');
  const gmTitle = 'Открыть в Google Maps';
  const dockBtns = [];
  if (pkDir) {
    dockBtns.push(
      `<a class="pl-dk${isPkFree ? ' is-free' : ''}" href="${escAttr(pkDir)}" target="_blank" rel="noopener" title="${escAttr(pkTitle)}" aria-label="${escAttr(pkTitle)}">${svgI('pkg', '')}</a>`
    );
  }
  if (v.site) {
    dockBtns.push(
      `<a class="pl-dk" href="${escAttr(v.site)}" target="_blank" rel="noopener" title="${escAttr(siteTitle)}" aria-label="${escAttr(siteTitle)}">${svgI('web', '')}</a>`
    );
  }
  dockBtns.push(
    `<a class="pl-dk is-gm" href="${escAttr(vpMapUrl(v))}" target="_blank" rel="noopener" title="${gmTitle}" aria-label="${escAttr(gmTitle + ' · ' + v.n)}">${svgI('pin', '')}</a>`
  );
  const dockHtml = `<span class="pl-dock">${dockBtns.join('')}</span>`;
  const dateHtml = showDay && d ? `<span class="d">${escH(d)}</span>` : '';
  const legStr = String(v.leg || '').trim() || (v.t === 'quick' ? 'По пути · 5–15 мин' : 'В запас / опционально');
  const kHtml = legStr ? `<span class="k" title="${escAttr(legStr)}">${escH(legStr)}</span>` : '';
  const pkSubHtml = pkTxt ? `<span class="pl-pks${isPkFree ? ' is-free' : ''}">P ${escH(pkTxt)}</span>` : '';
  const subParts = [dateHtml, kHtml, pkSubHtml].filter(Boolean);
  const subHtml = subParts.length
    ? `<div class="pl-sub">${subParts.join('<span class="pl-sep" aria-hidden="true">·</span>')}</div>`
    : '';
  const descHtml = v.cam ? `<p class="pl-desc">${escH(v.cam)}</p>` : '';
  const detLine = v.det ? `<div class="vp-det">${escH(v.det)}</div>` : '';
  const rowBHtml = descHtml || chip ? `<div class="pl-row-b">${descHtml}${chip}</div>` : '';
  const bodyHtml = rowBHtml || detLine ? `<div class="pl-body">${rowBHtml}${detLine}</div>` : '';
  return `<div class="pl vp-row${v.t === 'opt' ? ' opt' : ''}" data-fcat="vp" data-vp="${v.id}" data-vpd="${escH(d)}"><div class="pl-top"><div class="pic">${svgI('cam', '')}</div><div class="pl-hd-t"><h4>${escH(v.n)}</h4>${subHtml}</div>${dockHtml}</div>${bodyHtml}</div>`;
}

export function vpSection(dayKeys) {
  const all = [];
  (dayKeys || []).forEach(d => (D.VIEWPOINTS[d] || []).forEach(v => all.push({ v, d })));
  if (!all.length) return '';
  const showDay = (dayKeys || []).length > 1;
  const q = all.filter(x => x.v.t === 'quick');
  const o = all.filter(x => x.v.t === 'opt');
  let out = '<div class="grp vp-grp">Фототочки по дороге</div>';
  if (q.length) {
    out +=
      `<div class="kd vp-kd">${svgI('cam')}Короткие фототочки по пути · 5–15 мин</div>` +
      q.map(x => vpRow(x.v, x.d, showDay)).join('');
  }
  if (o.length) {
    out +=
      `<div class="kd kd-base vp-kd">${svgI('eye')}Дольше / в запас — по возможности</div>` +
      o.map(x => vpRow(x.v, x.d, showDay)).join('');
  }
  return out;
}

function syncPillMeta(st) {
  if (st === 'syncing') return { label: 'Синхр…', title: 'Идёт синхронизация чеклиста…' };
  if (st === 'ok') return { label: 'Синхр. ✓', title: 'Чеклист синхронизирован — нажмите для обновления' };
  if (st === 'offline') return { label: 'Офлайн', title: 'Нет сети — изменения сохранены локально' };
  if (st === 'error') return { label: 'Ошибка', title: 'Ошибка синхронизации — нажмите для повтора' };
  return { label: 'Синхр.', title: 'Синхронизировать чеклист' };
}

function renderSyncPillHtml() {
  if (!isSyncAvailable()) return '';
  const st = getSyncStatus();
  const { label, title } = syncPillMeta(st);
  return `<button type="button" class="ck-sync ck-sync-${st}" data-ck-sync="1" title="${escAttr(title)}" aria-label="${escAttr(title)}">${escH(label)}</button>`;
}

export function updateChecklistSyncPill() {
  const sh = $('#sheet');
  if (!sh || !sh.classList.contains('on') || !S.SGUIDE || S.GTAB !== 'chk') return;
  const bar = $('#sbody .ckbar-r');
  if (!bar) return;
  const existing = bar.querySelector('[data-ck-sync]');
  if (!isSyncAvailable()) {
    if (existing) existing.remove();
    return;
  }
  const st = getSyncStatus();
  const { label, title } = syncPillMeta(st);
  if (existing) {
    existing.className = `ck-sync ck-sync-${st}`;
    existing.textContent = label;
    existing.title = title;
    existing.setAttribute('aria-label', title);
  } else {
    bar.insertAdjacentHTML('afterbegin', renderSyncPillHtml());
  }
}

export function refreshChecklistView() {
  const sh = $('#sheet');
  const sbd = $('#sbody');
  if (!sh || !sbd || !sh.classList.contains('on')) return;
  if (_ckPending.size > 0 || _ckCountdown.size > 0 || _bkCountdown.size > 0) {
    if (S.SGUIDE && S.GTAB === 'chk') updateChecklistSyncPill();
    return;
  }
  if (S.SGUIDE && S.GTAB === 'chk') {
    cancelPendingSheetFlush();
    const card = sbd.querySelector('.ck-card');
    const prevScroll = sbd.scrollTop;
    if (card) card.innerHTML = renderChecklistInnerHtml();
    else sbd.innerHTML = renderChecklistHtml();
    sbd.scrollTop = prevScroll;
    return;
  }
  if (S.SGUIDE && S.GTAB === 'bk') {
    const prevScroll = sbd.scrollTop;
    renderGuide({ animateInd: false, skipStagger: true });
    sbd.scrollTop = prevScroll;
    return;
  }
  if (!S.SGUIDE && S.stab === 'days') {
    const prevScroll = sbd.scrollTop;
    const bkCard = sbd.querySelector('.bk-card');
    const ds = S.SDAY ? [S.SDAY] : (((D.B && D.B[S.sb] && D.B[S.sb].days) || []).map(x => x.d));
    const freshHtml = bkBlock(ds);
    if (bkCard) {
      if (freshHtml) {
        bkCard.outerHTML = freshHtml;
      } else {
        bkCard.remove();
      }
    } else if (freshHtml) {
      const srcEl = sbd.querySelector(':scope > .src');
      if (srcEl) srcEl.insertAdjacentHTML('beforebegin', freshHtml);
      else sbd.insertAdjacentHTML('beforeend', freshHtml);
    }
    sbd.scrollTop = prevScroll;
  }
}

function chkRowHtml(x, isDone) {
  const lbl = isDone ? 'Вернуть пункт в список дел' : 'Отметить пункт выполненным';
  return `<div class="ckr${isDone ? ' ck-dn' : ''}" data-ck="${escAttr(x[0])}"><button type="button" class="ckb-btn" data-ck-toggle aria-label="${lbl}" aria-pressed="${isDone ? 'true' : 'false'}"><span class="ckb">${svgI('ok', '')}</span></button><span class="ckt"><span class="ckp">${escH(x[1])}</span><span class="ck-tx">${lnk(x[2])}</span></span></div>`;
}

function renderChecklistDoneRowsHtml() {
  const st = chkState();
  const list = D.CHECKLIST || [];
  let out = '';
  for (let i = 0; i < list.length; i++) {
    if (isChkDone(list[i], st)) out += chkRowHtml(list[i], true);
  }
  return out;
}

function buildChecklistInner({ limitTodo = 0 } = {}) {
  const st = chkState();
  const list = D.CHECKLIST || [];
  const todo = [];
  const done = [];
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    if (isChkDone(row, st)) done.push(row);
    else todo.push(row);
  }
  const pct = list.length ? Math.round((done.length / list.length) * 100) : 0;
  const split = limitTodo > 0 && todo.length > limitTodo;
  const headTodo = split ? todo.slice(0, limitTodo) : todo;
  const restTodo = split ? todo.slice(limitTodo) : null;
  const todoHtml = todo.length
    ? `<div class="hm-tbl ck-grp">${headTodo.map(x => chkRowHtml(x, false)).join('')}</div>`
    : '';
  const doneRowsHtml = _ckDoneOpen ? done.map(x => chkRowHtml(x, true)).join('') : '';
  const doneHtml = done.length
    ? `<div class="hm-tbl ck-done-box"><button type="button" class="ck-acc-btn" data-ck-done-tog="1" aria-expanded="${_ckDoneOpen ? 'true' : 'false'}">${svgI('ok', '')}<span class="ck-acc-lbl">Выполнено · ${done.length}</span>${CHEV_DOWN_SVG}</button><div class="ck-acc-body${_ckDoneOpen ? ' on' : ''}"><div class="ck-acc-clip">${doneRowsHtml}</div></div></div>`
    : '';
  const syncPill = renderSyncPillHtml();
  const html = `<div class="sdh ck-hero"><div class="ck-htop"><div class="sdd">${svgI('chk', '')}</div><div class="sdt"><h4>Список дел перед поездкой</h4><small class="ck-sub">Осталось ${todo.length} · выполнено ${done.length} из ${list.length}</small></div><span class="ckbar-r">${syncPill}</span></div><div class="ck-pbar"><i style="width:${pct}%"></i></div></div><div class="sd-bd">${todoHtml}${doneHtml}</div>`;
  return { html, restTodo };
}

function renderChecklistInnerHtml() {
  return buildChecklistInner().html;
}

function renderChecklistHtml() {
  return `<div class="sd ck-card">${renderChecklistInnerHtml()}</div>`;
}

export function renderGuide(opts = {}) {
  cancelPlFoldDelay();
  cancelChecklistAnims();
  cancelPendingSheetFlush();
  clearSheetStagger();
  const fromOpen = Boolean(opts && opts.fromOpen);
  const deferInd = Boolean(opts && opts.deferInd);
  const hadWalletFlt = Boolean($('#sheet > .pl-flt.vw-flt'));
  clearPlacesFilterBar();
  const sheet = $('#sheet');
  if (sheet) sheet.dataset.stab = 'guide';
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.g === S.GTAB));
  const wantAnim =
    opts.animateInd !== undefined
      ? Boolean(opts.animateInd)
      : !fromOpen && Boolean(sheet && sheet.classList.contains('on'));
  const sbd = $('#sbody');
  clearDayDock(sbd);
  if (!sbd) {
    if (!deferInd) syncTabsInd(wantAnim);
    return;
  }

  let h = '';
  let walletPublicBk = null;
  let wantRefDock = false;
  if (S.GTAB === 'chk') {
    const initChk = 10;
    if (!WIDE() && fromOpen && !RM()) {
      const built = buildChecklistInner({ limitTodo: initChk });
      h = `<div class="sd ck-card">${built.html}</div>`;
      const rest = built.restTodo;
      if (rest && rest.length) {
        let cursor = 0;
        const appendRows = count => {
          if (!sbd.isConnected || cursor >= rest.length) return false;
          const grp = sbd.querySelector('.ck-grp');
          if (!grp || !grp.isConnected) return false;
          const end = count > 0 ? Math.min(rest.length, cursor + count) : rest.length;
          let chunk = '';
          for (let i = cursor; i < end; i++) chunk += chkRowHtml(rest[i], false);
          cursor = end;
          if (chunk) grp.insertAdjacentHTML('beforeend', chunk);
          return cursor < rest.length;
        };
        _pendingSheetFlush = {
          seq: _sheetSeq,
          tripSeq: getTripSeq(),
          rafId: 0,
          timerId: 0,
          landed: false,
          runStep: () => appendRows(3),
          flushAll: () => appendRows(0)
        };
      }
    } else {
      h = renderChecklistHtml();
    }
  } else if (S.GTAB === 'ref') {
    const secs = D.GUIDE_SECS || [];
    wantRefDock = secs.length >= 2;
    const refRowHtml = r => `<div class="ref-row"><b>${r[0]}</b><span>${lnk(r[1])}</span></div>`;
    const refSecHtml = (g, idx, rowsHtml) =>
      `<div class="sd" data-dock-sec="ref-${idx}"><div class="sdh"><div class="sdd">${svgI(g.ic, '')}</div><div class="sdt"><h4>${g.t}</h4></div></div><div class="sd-bd"><div class="ref-tbl">${rowsHtml}</div></div></div>`;
    const totalRefRows = secs.reduce((acc, g) => acc + ((g && g.rows && g.rows.length) || 0), 0);
    const initRef = 11;
    if (!WIDE() && fromOpen && !RM() && totalRefRows > initRef) {
      // Mobile: fill first ~8 rows across sections so the visible viewport is 100% full on Frame 0,
      // then stream only below-the-fold rows/sections after the slide lands.
      let secIdx = 0;
      let rowIdx = 0;
      let taken = 0;
      const parts = [];
      while (secIdx < secs.length && taken < initRef) {
        const g = secs[secIdx];
        const rows = (g && g.rows) || [];
        const take = Math.min(rows.length - rowIdx, initRef - taken);
        parts.push(refSecHtml(g, secIdx, rows.slice(rowIdx, rowIdx + take).map(refRowHtml).join('')));
        taken += take;
        rowIdx += take;
        if (rowIdx >= rows.length) {
          secIdx++;
          rowIdx = 0;
        }
      }
      h = parts.join('');
      let curTbl = null;
      const appendRef = maxRows => {
        if (!sbd.isConnected || secIdx >= secs.length) return false;
        let rem = maxRows > 0 ? maxRows : Infinity;
        let finishedAnySec = false;
        while (secIdx < secs.length && rem > 0) {
          const g = secs[secIdx];
          const rows = (g && g.rows) || [];
          if (rowIdx > 0 && !curTbl) {
            curTbl = sbd.querySelector(`.sd[data-dock-sec="ref-${secIdx}"] .ref-tbl`);
          }
          if (rowIdx === 0 && !curTbl) {
            const take = Math.min(rows.length, rem);
            let rowsHtml = '';
            for (let k = 0; k < take; k++) rowsHtml += refRowHtml(rows[k]);
            sbd.insertAdjacentHTML('beforeend', refSecHtml(g, secIdx, rowsHtml));
            const lastSd = sbd.lastElementChild;
            curTbl = lastSd ? lastSd.querySelector('.ref-tbl') : null;
            rowIdx = take;
            rem -= take;
          } else {
            const take = Math.min(rows.length - rowIdx, rem);
            let chunk = '';
            for (let k = 0; k < take; k++) chunk += refRowHtml(rows[rowIdx + k]);
            if (chunk && curTbl && curTbl.isConnected) curTbl.insertAdjacentHTML('beforeend', chunk);
            rowIdx += take;
            rem -= take;
          }
          if (rowIdx >= rows.length) {
            secIdx++;
            rowIdx = 0;
            curTbl = null;
            finishedAnySec = true;
          }
        }
        if (finishedAnySec && _dayDockActive) _dayDockMetricsDirty = true;
        if (secIdx >= secs.length) {
          if (_dayDockActive) refreshDayDockMetrics(sbd);
          return false;
        }
        return true;
      };
      _pendingSheetFlush = {
        seq: _sheetSeq,
        tripSeq: getTripSeq(),
        rafId: 0,
        timerId: 0,
        landed: false,
        runStep: () => appendRef(3),
        flushAll: () => appendRef(0)
      };
    } else {
      h = secs.map((g, idx) => refSecHtml(g, idx, (g.rows || []).map(refRowHtml).join(''))).join('');
    }
  } else {
    const bkList = bkPendingAll();
    if (isVaultUnlocked()) {
      const publicBkHtml = buildPublicBkHtml();
      walletPublicBk = publicBkHtml;
      _lastWalletPublicBk = publicBkHtml;
      h = renderWalletHtml({ pendingBkHtml: publicBkHtml, externalFilters: true });
    } else {
      _lastWalletPublicBk = '';
      if (!bkList.length) {
        h = '<div class="vw-empty">Все брони и слоты отмечены в чеклисте</div>';
      } else {
        const initBk = 12;
        if (!WIDE() && fromOpen && !RM() && bkList.length > initBk) {
          const headRows = bkList
            .slice(0, initBk)
            .map(x => bkRowHtml(x, { showDate: true }))
            .join('');
          h = bkCardHtml(headRows, { title: 'Все брони и слоты' });
          let bkCursor = initBk;
          const appendBk = count => {
            if (!sbd.isConnected || bkCursor >= bkList.length) return false;
            const tbl = sbd.querySelector('.bk-tbl');
            if (!tbl || !tbl.isConnected) return false;
            const stNow = chkState();
            const end = count > 0 ? Math.min(bkList.length, bkCursor + count) : bkList.length;
            let chunk = '';
            for (let i = bkCursor; i < end; i++) {
              if (!isBkRowDone(bkList[i], stNow)) chunk += bkRowHtml(bkList[i], { showDate: true });
            }
            bkCursor = end;
            if (chunk) tbl.insertAdjacentHTML('beforeend', chunk);
            return bkCursor < bkList.length;
          };
          _pendingSheetFlush = {
            seq: _sheetSeq,
            tripSeq: getTripSeq(),
            rafId: 0,
            timerId: 0,
            landed: false,
            runStep: () => appendBk(4),
            flushAll: () => appendBk(0)
          };
        } else {
          h = buildPublicBkHtml();
        }
      }
    }
  }
  if (deferInd) {
    // Defer syncSheetIndicators to _sheetOpenRaf so #shd/#tabs/#sbody lay out ONCE with zero forced sync layout in click
    if (walletPublicBk !== null) {
      mountWalletFilterBar(sbd, walletPublicBk, { animate: false, syncIndNow: false });
    }
    sbd.innerHTML = h;
    if (walletPublicBk !== null) {
      bindWalletEvents(sbd, { pendingBkHtml: walletPublicBk, externalFilters: true });
    }
    _pendingOpenInd = {
      tabsAnim: wantAnim,
      filterAnim: false,
      scrollWalletActive: walletPublicBk !== null
    };
  } else if (fromOpen) {
    if (sbd.firstChild) sbd.textContent = '';
    if (walletPublicBk !== null) {
      mountWalletFilterBar(sbd, walletPublicBk, { animate: false, syncIndNow: false });
    }
    syncSheetIndicators({
      tabsAnim: wantAnim,
      filterAnim: false,
      scrollWalletActive: walletPublicBk !== null
    });
    sbd.innerHTML = h;
    if (walletPublicBk !== null) {
      bindWalletEvents(sbd, { pendingBkHtml: walletPublicBk, externalFilters: true });
    }
  } else {
    sbd.innerHTML = h;
    if (walletPublicBk !== null) {
      bindWalletEvents(sbd, { pendingBkHtml: walletPublicBk, externalFilters: true });
      mountWalletFilterBar(sbd, walletPublicBk, { animate: !hadWalletFlt, syncIndNow: false });
    }
    syncSheetIndicators({
      tabsAnim: wantAnim,
      filterAnim: false,
      scrollWalletActive: walletPublicBk !== null
    });
  }
  if (wantRefDock) {
    initDayDock(sbd, (D.GUIDE_SECS || []).length, {
      deferMetrics: fromOpen && !RM(),
      ariaLabel: 'Предыдущие разделы'
    });
  }
  if (!fromOpen) sbd.scrollTop = 0;
  if (!opts.skipStagger) {
    staggerSheetContent(sbd, { mode: fromOpen ? 'open' : 'tab', scrollTop: 0, exactRects: !deferInd });
  }
}

export async function openGuide(t = 'chk', opts = {}) {
  void opts;
  const sheet = $('#sheet');
  if (!sheet) return;
  if (WIDE() && S.POPLL) hidePop();
  const wasOpen = sheet.classList.contains('on');
  const sbdInit = $('#sbody');
  if (!wasOpen) {
    document.body.classList.remove('sheet-settled');
    if (sbdInit && sbdInit.firstChild && sbdInit.scrollTop) sbdInit.scrollTop = 0;
  }
  cancelDeclutter();
  cancelSheetOpenRaf();
  cancelPlFoldDelay();
  cancelSheetFoldAnim();
  cancelSheetLandTimer();
  _pendingOpenCtry = null;
  cancelPendingSheetFlush();
  flushPendingBkCountdowns();
  cancelChecklistAnims();
  clearPlacesFilterBar();
  clearDayDock(sbdInit);
  resetSheetFilters();
  _plFilterCtx = '';
  restoreSheetStrip();
  hideMobileSchedulePill();
  _mobileSchReturn = null;
  _schUserCleared = false;
  stopScheduleSync({ silent: true });
  clearTimeout(_sheetPopTimer);
  _sheetPopTimer = null;
  const seq = ++_sheetSeq;
  const tripSeq = getTripSeq();
  S.SGUIDE = true;
  S.GTAB = GTABS.includes(t) ? t : 'chk';
  const cc = document.documentElement.dataset.ctry || (S.TRIP && S.TRIP.cc) || 'fr';
  sheet.dataset.ctry = cc;
  sheet.dataset.stab = 'guide';
  setSheetTabs('guide');
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.g === S.GTAB));
  const gSub = S.TRIP
    ? `${escH(S.TRIP.titleLong || S.TRIP.titleShort)} · ${escH(S.TRIP.dates)}`
    : 'EuroTour · 7 стран · 20.01–08.02.2027';
  $('#shd').innerHTML = `<div class="num">${svgI('chk', '')}</div><div><div class="nm">Подготовка и справочник</div><div class="sub">${gSub}</div></div><button class="x" id="shx" aria-label="Закрыть">${svgI('x', '')}</button>`;
  $('#shx').onclick = () => closeSheet();

  const triggerOpen = () => {
    if (wasOpen) {
      if (_pendingOpenInd) {
        const indOpts = _pendingOpenInd;
        _pendingOpenInd = null;
        syncSheetIndicators({ ...indOpts, deferClear: true });
      }
      sheet.classList.add('on');
      document.body.classList.add('sheet-open');
      sheet.setAttribute('aria-hidden', 'false');
      return;
    }
    if (RM()) {
      if (_pendingOpenInd) {
        const indOpts = _pendingOpenInd;
        _pendingOpenInd = null;
        syncSheetIndicators({ ...indOpts, deferClear: true });
      }
      startSheetSlideAnim(sheet, 440, () => onSheetOpenLanded(seq, tripSeq, sheet));
      sheet.classList.add('on');
      document.body.classList.add('sheet-open');
      sheet.setAttribute('aria-hidden', 'false');
      return;
    }
    sheet.classList.add('sheet-prep', 'sheet-anim');
    _sheetOpenRaf = requestAnimationFrame(() => {
      _sheetOpenRaf = 0;
      if (seq !== _sheetSeq || tripSeq !== getTripSeq() || !sheet.isConnected) {
        _pendingOpenInd = null;
        sheet.classList.remove('sheet-prep', 'sheet-anim', 'sheet-waapi');
        return;
      }
      if (_pendingOpenInd) {
        const indOpts = _pendingOpenInd;
        _pendingOpenInd = null;
        syncSheetIndicators({ ...indOpts, deferClear: true, deferFilter: true });
      }
      _sheetOpenRaf2 = requestAnimationFrame(() => {
        _sheetOpenRaf2 = 0;
        if (seq !== _sheetSeq || tripSeq !== getTripSeq() || !sheet.isConnected) {
          sheet.classList.remove('sheet-prep', 'sheet-anim', 'sheet-waapi');
          return;
        }
        sheet.classList.remove('sheet-prep');
        sheet.classList.add('on');
        document.body.classList.add('sheet-open');
        sheet.setAttribute('aria-hidden', 'false');
        startSheetOpenWaapi(sheet, seq, tripSeq);
      });
    });
  };

  const deferOpenInd = !wasOpen && !RM();
  if (!D.guideLoaded) {
    const sbd = $('#sbody');
    if (sbd) sbd.innerHTML = '<div class="grp">Загрузка справочника…</div>';
    if (deferOpenInd) _pendingOpenInd = { tabsAnim: false, filterAnim: false };
    else syncSheetIndicators({ tabsAnim: false, filterAnim: false });
    triggerOpen();
    try {
      await ensureGuide(S.TRIP);
    } catch (e) {
      if (seq === _sheetSeq && tripSeq === getTripSeq() && sbd) {
        sbd.innerHTML = '<div class="grp">Не удалось загрузить справочник — проверьте сеть</div>';
      }
      return;
    }
    if (seq !== _sheetSeq || tripSeq !== getTripSeq()) return;
    const duringSlide = !sheet.classList.contains('on') || sheet.classList.contains('sheet-anim');
    renderGuide({ animateInd: false, fromOpen: duringSlide, deferInd: Boolean(_sheetOpenRaf) });
    if (S.GTAB === 'chk' && !duringSlide) pullChecklistSync();
    return;
  }
  renderGuide({ animateInd: false, fromOpen: !wasOpen, deferInd: deferOpenInd });
  triggerOpen();
  if (S.GTAB === 'chk' && wasOpen) pullChecklistSync();
}

export function renderTab(opts = {}) {
  const b = D.B[S.sb];
  if (!b) return;
  cancelPlFoldDelay();
  cancelPendingSheetFlush();
  clearSheetStagger();
  const fromOpen = Boolean(opts && opts.fromOpen);
  const deferInd = Boolean(opts && opts.deferInd);
  const restoreScroll = opts && Number.isFinite(opts.scrollTop) ? opts.scrollTop : null;
  const plCtx = `${(S.TRIP && S.TRIP.id) || ''}|${S.sb}|${S.SDAY || ''}|${S.SLEG || 0}`;
  const ctxChanged = plCtx !== _plFilterCtx;
  if (ctxChanged) {
    _plFilterCtx = plCtx;
    if (!opts || !opts.keepFilter) _plFilter = 'all';
  }
  const sheet = $('#sheet');
  if (sheet) sheet.dataset.stab = S.SGUIDE ? 'guide' : S.stab;
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === S.stab));
  const wantAnim =
    opts.animateInd !== undefined
      ? Boolean(opts.animateInd)
      : !fromOpen && Boolean(sheet && sheet.classList.contains('on'));
  const sbd = $('#sbody');
  clearDayDock(sbd);
  if (!sbd) {
    if (!deferInd) syncTabsInd(wantAnim);
    return;
  }

  let h = '';
  let plMeta = null;
  let deferredSetup = null;
  let wantMultiDayDock = false;
  let wantDayPinned = false;
  let dayPinnedHtml = '';
  const canStream = !WIDE() && fromOpen && !RM() && restoreScroll == null;

  if (S.stab === 'pl') {
    plMeta = buildPlacesEntries(b);
    const initPlCount = 10;
    if (canStream && _plFilter === 'all' && plMeta.total > initPlCount) {
      const head = renderEntriesChunk(plMeta.entries, 0, initPlCount);
      h = head.html;
      let cursor = head.nextIdx;
      deferredSetup = () => {
        if (cursor >= plMeta.entries.length) return;
        const appendBatch = maxCards => {
          if (!sbd.isConnected) {
            cursor = plMeta.entries.length;
            return false;
          }
          const res = renderEntriesChunk(plMeta.entries, cursor, maxCards);
          cursor = res.nextIdx;
          if (res.html) sbd.insertAdjacentHTML('beforeend', res.html);
          return cursor < plMeta.entries.length;
        };
        _pendingSheetFlush = {
          seq: _sheetSeq,
          tripSeq: getTripSeq(),
          rafId: 0,
          timerId: 0,
          landed: false,
          runStep: () => appendBatch(3),
          flushAll: () => appendBatch(0)
        };
      };
    } else {
      h = renderEntriesChunk(plMeta.entries, 0, 0).html;
    }
  } else if (S.stab === 'days') {
    const bi = S.sb;
    const initDayRows = 10;
    if (S.SDAY) {
      const dd = b.days.find(x => x.d === S.SDAY);
      if (dd) {
        wantDayPinned = true;
        const bkStreamer = createBkRowStreamer([S.SDAY], 2);
        if (canStream && dd.r && dd.r.length > initDayRows) {
          const dayStreamer = createDayRowStreamer(bi, dd, { hideHead: true }, 3);
          const initChunk = dayStreamer.renderInitial(initDayRows);
          dayPinnedHtml = initChunk.pinnedHtml || '';
          h = initChunk.html;
          let dayDone = !initChunk.more;
          let bkDone = !bkStreamer.hasAny;
          if (!dayDone || !bkDone) {
            deferredSetup = () => {
              const syncSchAfter = () => {
                if (WIDE() && !S.SGUIDE && S.stab === 'days' && sbd.isConnected) {
                  _schRows = [...sbd.querySelectorAll('.sd[data-d] .sr.sr-i, .sd[data-d] .sr-conn.sr-i')];
                }
              };
              _pendingSheetFlush = {
                seq: _sheetSeq,
                tripSeq: getTripSeq(),
                rafId: 0,
                timerId: 0,
                landed: false,
                runStep: () => {
                  if (!sbd.isConnected) return false;
                  if (!dayDone) {
                    const more = dayStreamer.step(sbd, false);
                    syncSchAfter();
                    if (!more) dayDone = true;
                    return !dayDone || !bkDone;
                  }
                  if (!bkDone) {
                    const moreBk = bkStreamer.step(sbd, false);
                    if (!moreBk) bkDone = true;
                    return !bkDone;
                  }
                  return false;
                },
                flushAll: () => {
                  if (!sbd.isConnected) return;
                  if (!dayDone) {
                    dayStreamer.step(sbd, true);
                    dayDone = true;
                  }
                  if (!bkDone) {
                    bkStreamer.step(sbd, true);
                    bkDone = true;
                  }
                  syncSchAfter();
                }
              };
            };
          }
        } else {
          const dayParts = getDayParts(bi, dd, { hideHead: true });
          dayPinnedHtml = dayParts.pinnedHtml || '';
          h = dayParts.fullHtml + bkBlock([S.SDAY]);
        }
      } else {
        h += bkBlock([S.SDAY]);
      }
    } else {
      const days = b.days;
      wantMultiDayDock = days.length >= 2;
      const todayIdx = days.findIndex(d => d.d === TODAY);
      const allDayKeys = days.map(d => d.d);
      const srcHtml = srcLinks(bi);
      if (canStream && days.length > 0 && todayIdx <= 0) {
        // Fill across consecutive days until >= initDayRows rows so short Day 0 never leaves bottom gap
        const headParts = [];
        const streamers = [];
        let takenRows = 0;
        let di = 0;
        while (di < days.length && takenRows < initDayRows) {
          const dItem = days[di];
          const need = initDayRows - takenRows;
          const ds = createDayRowStreamer(bi, dItem, {}, 3);
          const initRes = ds.renderInitial(need);
          headParts.push(initRes.html);
          takenRows += Math.min((dItem.r && dItem.r.length) || 0, need);
          if (initRes.more) streamers.push(ds);
          di++;
        }
        h = headParts.join('');
        for (; di < days.length; di++) {
          streamers.push(createDayRowStreamer(bi, days[di], {}, 3));
        }
        const bkStreamer = createBkRowStreamer(allDayKeys, 2);
        let dayIdx = 0;
        let bkDone = !bkStreamer.hasAny;
        let srcDone = !srcHtml;
        if (streamers.length || !bkDone || !srcDone) {
          deferredSetup = () => {
            const syncSchAfter = () => {
              if (WIDE() && !S.SGUIDE && S.stab === 'days' && sbd.isConnected) {
                _schRows = [...sbd.querySelectorAll('.sd[data-d] .sr.sr-i, .sd[data-d] .sr-conn.sr-i')];
              }
            };
            _pendingSheetFlush = {
              seq: _sheetSeq,
              tripSeq: getTripSeq(),
              rafId: 0,
              timerId: 0,
              landed: false,
              runStep: () => {
                if (!sbd.isConnected) return false;
                while (dayIdx < streamers.length) {
                  const more = streamers[dayIdx].step(sbd, false);
                  syncSchAfter();
                  if (!more) {
                    dayIdx++;
                    if (_dayDockActive) _dayDockMetricsDirty = true;
                  }
                  const hasMore = dayIdx < streamers.length || !bkDone || !srcDone;
                  if (!hasMore && _dayDockActive) refreshDayDockMetrics(sbd);
                  return hasMore;
                }
                if (!bkDone) {
                  const moreBk = bkStreamer.step(sbd, false);
                  if (!moreBk) bkDone = true;
                  if (bkDone && srcDone && _dayDockActive) refreshDayDockMetrics(sbd);
                  return !bkDone || !srcDone;
                }
                if (!srcDone) {
                  srcDone = true;
                  if (srcHtml) sbd.insertAdjacentHTML('beforeend', srcHtml);
                  syncSchAfter();
                  if (_dayDockActive) refreshDayDockMetrics(sbd);
                }
                return false;
              },
              flushAll: () => {
                if (!sbd.isConnected) return;
                while (dayIdx < streamers.length) {
                  streamers[dayIdx++].step(sbd, true);
                }
                if (!bkDone) {
                  bkStreamer.step(sbd, true);
                  bkDone = true;
                }
                if (!srcDone) {
                  srcDone = true;
                  if (srcHtml) sbd.insertAdjacentHTML('beforeend', srcHtml);
                }
                syncSchAfter();
                if (_dayDockActive) refreshDayDockMetrics(sbd);
              }
            };
          };
        }
      } else if (canStream && days.length > 0 && todayIdx > 0) {
        const syncEndIdx = Math.min(days.length - 1, todayIdx);
        h = days
          .slice(0, syncEndIdx + 1)
          .map(d => sDay(bi, d))
          .join('');
        const restDays = days.slice(syncEndIdx + 1);
        const streamers = restDays.map(d => createDayRowStreamer(bi, d, {}, 4));
        const bkStreamer = createBkRowStreamer(allDayKeys, 2);
        let dayIdx = 0;
        let bkDone = !bkStreamer.hasAny;
        let srcDone = !srcHtml;
        if (streamers.length || !bkDone || !srcDone) {
          deferredSetup = () => {
            const syncSchAfter = () => {
              if (WIDE() && !S.SGUIDE && S.stab === 'days' && sbd.isConnected) {
                _schRows = [...sbd.querySelectorAll('.sd[data-d] .sr.sr-i, .sd[data-d] .sr-conn.sr-i')];
              }
            };
            _pendingSheetFlush = {
              seq: _sheetSeq,
              tripSeq: getTripSeq(),
              rafId: 0,
              landed: false,
              runStep: () => {
                if (!sbd.isConnected) return false;
                while (dayIdx < streamers.length) {
                  const more = streamers[dayIdx].step(sbd, false);
                  syncSchAfter();
                  if (!more) {
                    dayIdx++;
                    if (_dayDockActive) _dayDockMetricsDirty = true;
                  }
                  const hasMore = dayIdx < streamers.length || !bkDone || !srcDone;
                  if (!hasMore && _dayDockActive) refreshDayDockMetrics(sbd);
                  return hasMore;
                }
                if (!bkDone) {
                  const moreBk = bkStreamer.step(sbd, false);
                  if (!moreBk) bkDone = true;
                  if (bkDone && srcDone && _dayDockActive) refreshDayDockMetrics(sbd);
                  return !bkDone || !srcDone;
                }
                if (!srcDone) {
                  srcDone = true;
                  if (srcHtml) sbd.insertAdjacentHTML('beforeend', srcHtml);
                  syncSchAfter();
                  if (_dayDockActive) refreshDayDockMetrics(sbd);
                }
                return false;
              },
              flushAll: () => {
                if (!sbd.isConnected) return;
                while (dayIdx < streamers.length) {
                  streamers[dayIdx++].step(sbd, true);
                }
                if (!bkDone) {
                  bkStreamer.step(sbd, true);
                  bkDone = true;
                }
                if (!srcDone) {
                  srcDone = true;
                  if (srcHtml) sbd.insertAdjacentHTML('beforeend', srcHtml);
                }
                syncSchAfter();
                if (_dayDockActive) refreshDayDockMetrics(sbd);
              }
            };
          };
        }
      } else {
        h = days.map(d => sDay(bi, d)).join('') + bkBlock(allDayKeys) + srcHtml;
      }
    }
  } else {
    const o = b.h || {};
    const io = String(o.io || '').split(' / ');
    const isEuro = !S.TRIP || S.TRIP.id === 'eurotour';
    const tripId = (S.TRIP && S.TRIP.id) || 'eurotour';
    const stay = isVaultUnlocked() ? getStayVault(tripId, S.sb) : null;
    const stayUrl = o.u || (stay && stay.url) || '';
    const needPark = Boolean(o.p && !/^не нужна(?=$|[\s.,;:()–—-])/i.test(String(o.p).trim()));
    const isPkFree = /бесплатн|включ/i.test(String(o.p || ''));
    const isBooked = Boolean(o.booked || stay);
    const taxRow = o.tax
      ? ['tkt', 'Налог', lnk(o.tax)]
      : isEuro
        ? ['tkt', 'Налог', 'Курортный сбор €2–6 с чел./ночь (уточните гостевую карту)']
        : null;
    const bookLbl = stayUrl
      ? /airbnb/i.test(stayUrl)
        ? 'Airbnb'
        : /booking/i.test(stayUrl)
          ? isBooked
            ? 'Booking'
            : 'Искать на Booking'
          : 'Сайт'
      : '';
    const stayAddrRow =
      stay && stay.address
        ? [
            'pin',
            'Адрес',
            `<button type="button" class="vw-copy-inline" data-vault-copy="${escAttr(stay.address)}" aria-label="Скопировать адрес"><span>${escH(stay.address)}</span><span class="vw-cp-ic">${svgI('copy', '')}</span><span class="vw-cp-ok">${svgI('ok', '')}</span></button>`
          ]
        : null;
    const stayCodeRow =
      stay && stay.code
        ? [
            'idc',
            escH(stay.codeLabel || 'Код'),
            `<button type="button" class="vw-code" data-vault-copy="${escAttr(stay.code)}" aria-label="Скопировать ${escAttr(stay.codeLabel || 'код')}"><code>${escH(stay.code)}</code><span class="vw-cp-ic">${svgI('copy', '')}</span><span class="vw-cp-ok">${svgI('ok', '')}</span></button>`
          ]
        : null;
    const stayHostSuffix =
      stay &&
      stay.host &&
      (!stay.phone || !stay.host.replace(/\s+/g, '').includes(stay.phone.replace(/\s+/g, '')))
        ? ` · ${escH(stay.host)}`
        : '';
    const stayPhoneRow =
      stay && stay.phone
        ? [
            'phone',
            'Телефон',
            `<a class="vw-inline-tel" href="tel:${escAttr(stay.phone)}">${escH(stay.phone)}</a>${stayHostSuffix}`
          ]
        : stay && stay.host && !o.ct
          ? ['usr', 'Контакты', escH(stay.host)]
          : null;
    const hasParkBtn = Boolean(o.pk || o.pku || (o.booked && needPark));
    const pkHref = hasParkBtn ? parkDirUrl(o.pk || o.pku || o.m || b.ll) : '';
    const hmDockBtns = [];
    if (stayUrl) {
      hmDockBtns.push(
        `<a class="pl-dk" href="${escAttr(stayUrl)}" target="_blank" rel="noopener" title="${escAttr(bookLbl)}" aria-label="${escAttr(bookLbl)}">${svgI('lnk', '')}</a>`
      );
    }
    if (pkHref) {
      hmDockBtns.push(
        `<a class="pl-dk${isPkFree ? ' is-free' : ''}" href="${escAttr(pkHref)}" target="_blank" rel="noopener" title="Маршрут к парковке" aria-label="Маршрут к парковке">${svgI('pkg', '')}</a>`
      );
    }
    if (o.m) {
      hmDockBtns.push(
        `<a class="pl-dk is-pri" href="${escAttr(o.m)}" target="_blank" rel="noopener" title="Открыть на карте" aria-label="Открыть на карте">${svgI('pin', '')}</a>`
      );
    }
    const hmDockHtml = hmDockBtns.length ? `<span class="pl-dock hm-dock">${hmDockBtns.join('')}</span>` : '';
    const ciDate = (b.days && b.days[0] && b.days[0].d) || '—';
    const ciTime = io[0] ? io[0].trim() : '';
    const coTime = io[1] ? io[1].trim() : '';
    const ioHtml = `<div class="hm-io"><div>${svgI('ci', '')}<div><span class="hm-iol">Заселение</span><div class="hm-iov"><b>${escH(ciDate)}</b>${ciTime ? `<span>${escH(ciTime)}</span>` : ''}</div></div></div><div>${svgI('co', '')}<div><span class="hm-iol">Выезд</span><div class="hm-iov"><b>${escH(coD(S.sb))}</b>${coTime ? `<span>${escH(coTime)}</span>` : ''}</div></div></div></div>`;
    const tblRows = [
      stayAddrRow,
      stayCodeRow,
      stayPhoneRow,
      o.bf ? ['fod', 'Завтрак', lnk(o.bf)] : null,
      needPark ? ['pkg', 'Парковка', lnk(o.p), isPkFree ? 'is-free' : ''] : null,
      o.room ? ['bed', 'О жилье', lnk(o.room)] : null,
      o.tr ? ['bus', 'Транспорт', lnk(o.tr)] : null,
      taxRow,
      o.ct ? ['web', 'Контакты', lnk(o.ct)] : null
    ]
      .filter(r => r && r[2])
      .map(r => `<div class="hrw${r[3] ? ' ' + r[3] : ''}">${svgI(r[0], '')}<span>${r[1]}</span><div>${r[2]}</div></div>`)
      .join('');
    const tblHtml = tblRows ? `<div class="hm-tbl">${tblRows}</div>` : '';
    const noteItems =
      Array.isArray(o.notes) && o.notes.length
        ? o.notes
        : o.note || o.o
          ? [['Примечание', o.note || o.o]]
          : [];
    const notesHtml = noteItems
      .filter(it => Array.isArray(it) && it[0] && it[1])
      .map(([t, txt]) => `<div class="sn nt"><b>${escH(t)}</b><span>${lnk(txt)}</span></div>`)
      .join('');
    const hNote = !o.booked && D.HNOTE[S.sb] ? D.HNOTE[S.sb] : '';
    h = `<div class="sd sd-home"><div class="sdh sdh-home"><div class="sdh-top"><div class="sdd">${svgI('bed', '')}</div><div class="sdt"><h4>${escH(o.n || b.n)}</h4>${o.w ? `<small>${escH(o.w)}</small>` : ''}</div></div><div class="sdh-meta"><span class="hm-pill${isBooked ? ' is-ok' : ''}">${isBooked ? '✓ Забронировано' : '⏳ Выбор жилья'}</span>${hmDockHtml}</div></div><div class="sd-bd">${ioHtml}${tblHtml}${notesHtml}${hNote ? `<div class="sn nt"><b>На что смотреть</b><span>${lnk(hNote)}</span></div>` : ''}</div></div>`;
  }
  const hadFlt = Boolean($('#sheet > .pl-flt'));
  if (deferInd) {
    // Defer syncSheetIndicators to _sheetOpenRaf so #shd/#tabs/.pl-flt/#sbody lay out ONCE with zero forced sync layout in click
    if (!S.SGUIDE && S.stab === 'pl') {
      mountPlacesFilterBar(sbd, {
        animate: false,
        syncIndNow: false,
        counts: plMeta ? plMeta.counts : null,
        total: plMeta ? plMeta.total : null,
        skipApply: true
      });
    } else {
      clearPlacesFilterBar();
    }
    if (h) sbd.innerHTML = h;
    else if (sbd.firstChild) sbd.textContent = '';
    if (!S.SGUIDE && S.stab === 'pl') {
      if (_plFilter === 'all') {
        for (const child of sbd.children) {
          if (!child.hidden) {
            child.classList.add('pl-first');
            break;
          }
        }
      } else {
        applyPlacesFilter(sbd, _plFilter, { animateInd: false, skipInd: true });
      }
    }
    _pendingOpenInd = { tabsAnim: wantAnim, filterAnim: false };
  } else if (fromOpen) {
    if (sbd.firstChild) sbd.textContent = '';
    if (!S.SGUIDE && S.stab === 'pl') {
      mountPlacesFilterBar(sbd, {
        animate: false,
        syncIndNow: false,
        counts: plMeta ? plMeta.counts : null,
        total: plMeta ? plMeta.total : null,
        skipApply: true
      });
    } else {
      clearPlacesFilterBar();
    }
    syncSheetIndicators({ tabsAnim: wantAnim, filterAnim: false });
    if (h) sbd.innerHTML = h;
    if (!S.SGUIDE && S.stab === 'pl') {
      if (_plFilter === 'all') {
        for (const child of sbd.children) {
          if (!child.hidden) {
            child.classList.add('pl-first');
            break;
          }
        }
      } else {
        applyPlacesFilter(sbd, _plFilter, { animateInd: false, skipInd: true });
      }
    }
  } else {
    if (h) sbd.innerHTML = h;
    else sbd.textContent = '';
    if (!S.SGUIDE && S.stab === 'pl') {
      mountPlacesFilterBar(sbd, {
        animate: !hadFlt || ctxChanged,
        syncIndNow: false,
        counts: plMeta ? plMeta.counts : null,
        total: plMeta ? plMeta.total : null
      });
    } else {
      clearPlacesFilterBar();
    }
  }
  if (deferredSetup) deferredSetup();
  const todayEl = restoreScroll == null && S.stab === 'days' && h ? sbd.querySelector('.today') : null;
  const firstSd = todayEl ? sbd.querySelector(':scope > .sd[data-d]') : null;
  const needTodayScroll = Boolean(todayEl && firstSd && todayEl !== firstSd);
  if (wantMultiDayDock) {
    initDayDock(sbd, b.days.length, {
      deferMetrics: fromOpen && !RM() && restoreScroll == null && !needTodayScroll
    });
  } else if (wantDayPinned && dayPinnedHtml) {
    mountDayPinDock(sbd, dayPinnedHtml, { isToday: S.SDAY === TODAY });
  }
  let todayTop = -1;
  if (needTodayScroll) {
    todayTop = todayEl.offsetTop;
    if (_dayDockActive && todayEl.dataset.d) {
      const todayEntry = _dayDockEntries.find(x => x.key === todayEl.dataset.d);
      if (todayEntry) todayTop = todayEntry.jumpY;
    }
  }
  if (!fromOpen) {
    syncSheetIndicators({ tabsAnim: wantAnim, filterAnim: false });
  }
  let initScrollTop = 0;
  if (restoreScroll != null) {
    initScrollTop = restoreScroll;
    sbd.scrollTop = restoreScroll;
    if (_dayDockActive) updateDayDock(sbd, { instant: true });
    requestAnimationFrame(() => {
      if (sbd && sbd.isConnected) {
        sbd.scrollTop = restoreScroll;
        if (_dayDockActive) updateDayDock(sbd, { instant: true });
      }
    });
  } else if (todayTop > 0) {
    initScrollTop = todayTop;
    sbd.scrollTop = todayTop;
    if (_dayDockActive) updateDayDock(sbd, { instant: true });
  } else if (!fromOpen) {
    sbd.scrollTop = 0;
  }
  if (!opts.skipStagger) {
    staggerSheetContent(sbd, { mode: fromOpen ? 'open' : 'tab', scrollTop: initScrollTop, exactRects: !deferInd });
  }
  if (!fromOpen || RM()) {
    initScheduleSyncForBody(sbd);
  }
}

function applyBaseStripHighlight(bi) {
  if (S.SGUIDE || isSingleBase()) return;
  _sheetStripActive = true;
  document.querySelectorAll('#strip .sg').forEach((el, j) => el.classList.toggle('on', j === bi));
  const bar = $('#euroInlineBar');
  if (bar && (!S.TRIP || S.TRIP.id === 'eurotour')) {
    bar.querySelectorAll('.sg').forEach((el, j) => el.classList.toggle('on', j === bi));
  }
}

function restoreSheetStrip() {
  if (!_sheetStripActive) return;
  _sheetStripActive = false;
  if (isSingleBase()) return;
  let cc;
  let isOn;
  if (S.DAY && D.DAYPLAN[S.DAY]) {
    const db = D.DAYPLAN[S.DAY].b;
    cc = ctB(db);
    isOn = j => j === db;
  } else if (S.LEGM) {
    const lb = Math.max(0, Math.min(S.LEGM, D.B.length) - 1);
    cc = ctB(lb);
    isOn = j => j === lb;
  } else if (S.OV_CTRY) {
    cc = S.OV_CTRY;
    isOn = j => {
      const b = D.B[j];
      return (
        !!b &&
        (ctB(j) === cc || (b.days || []).some(dy => (D.STRIP_GRAD[dy.d] || []).some(([c]) => c === cc)))
      );
    };
  } else {
    cc = S.cur > 0 ? ctB(Math.min(S.cur - 1, Math.max(0, D.B.length - 1))) : (S.TRIP && S.TRIP.cc) || ctB(0) || 'fr';
    isOn = j => S.cur === 0 || j === S.cur - 1;
  }
  setCtry(cc);
  document.querySelectorAll('#strip .sg').forEach((el, j) => el.classList.toggle('on', isOn(j)));
  const bar = $('#euroInlineBar');
  if (bar && (!S.TRIP || S.TRIP.id === 'eurotour')) {
    bar.querySelectorAll('.sg').forEach((el, j) => el.classList.toggle('on', isOn(j)));
  }
}

export async function openSheet(i, tab, dk, opts = {}) {
  const sheet = $('#sheet');
  const b = D.B[i];
  if (!b || !sheet) return;
  if (WIDE() && S.POPLL) hidePop();
  const wasOpen = sheet.classList.contains('on');
  const keepFilter = Boolean(opts && opts.keepFilter);
  const sbdInit = $('#sbody');
  if (!wasOpen) {
    document.body.classList.remove('sheet-settled');
    if (sbdInit && sbdInit.firstChild && sbdInit.scrollTop) sbdInit.scrollTop = 0;
  }
  cancelDeclutter();
  cancelSheetOpenRaf();
  cancelPlFoldDelay();
  cancelSheetFoldAnim();
  cancelSheetLandTimer();
  _pendingOpenCtry = null;
  cancelPendingSheetFlush();
  flushPendingBkCountdowns();
  cancelChecklistAnims();
  clearPlacesFilterBar();
  clearDayDock(sbdInit);
  clearTimeout(_sheetPopTimer);
  _sheetPopTimer = null;
  if (keepFilter) {
    if (typeof opts.plFilter === 'string' && opts.plFilter) _plFilter = opts.plFilter;
    _plFilterCtx = `${(S.TRIP && S.TRIP.id) || ''}|${i}|${dk || ''}|${S.SLEG || 0}`;
  } else {
    resetSheetFilters();
    _plFilterCtx = '';
  }
  hideMobileSchedulePill();
  _mobileSchReturn = null;
  _schUserCleared = false;
  stopScheduleSync({ silent: true });
  const seq = ++_sheetSeq;
  const tripSeq = getTripSeq();
  S.SGUIDE = false;
  setSheetTabs('base');
  S.sb = i;
  S.stab = tab;
  S.SDAY = dk || null;
  const cc = ctB(i);
  sheet.dataset.ctry = cc;
  if (WIDE()) {
    setCtry(cc);
    if (!dk) applyBaseStripHighlight(i);
    else restoreSheetStrip();
  }
  if (S.SLEG === 1) S.stab = 'pl';
  $('#tabs').style.display = S.SLEG === 1 ? 'none' : '';
  const homeBtn = $('#tabs [data-t=home]');
  if (homeBtn) homeBtn.style.display = dk ? 'none' : '';
  if (dk && S.stab === 'home') S.stab = 'days';
  sheet.dataset.stab = S.stab;
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === S.stab));

  const dd = S.SDAY && b.days.find(x => x.d === S.SDAY);
  const legIco = b.leg && b.leg.bus ? 'bus' : b.leg && b.leg.trn ? 'trn' : 'car';
  const legKind = b.leg && b.leg.bus ? 'автобус' : b.leg && b.leg.trn ? 'поезд' : 'перегон';
  let ddSub = '';
  if (dd) {
    const tzOff = S.TRIP && Number.isFinite(S.TRIP.tzOffset) ? S.TRIP.tzOffset : 1;
    const ss = sunset(S.SDAY, b.ll, tzOff);
    const isLastSingle = isSingleBase() && D.DKEYS.length && S.SDAY === D.DKEYS[D.DKEYS.length - 1];
    const isEuroLast = (!S.TRIP || S.TRIP.id === 'eurotour') && S.SDAY === '8.02';
    const placeCtx = isEuroLast
      ? 'вылет (BUD)'
      : isLastSingle
        ? 'вылет'
        : dd.mv
          ? 'ночь ' + shortN(b.n)
          : 'база ' + shortN(b.n);
    ddSub = `${dd.d === TODAY ? 'сегодня · ' : ''}${dd.wd}, ${S.SDAY.split('.')[0]} ${monFull(S.SDAY)} · ${placeCtx} · закат ${ss}`;
  }

  $('#shd').innerHTML =
    (S.SLEG === 1
      ? `<div class="num">${svgI(legIco, '')}</div><div><div class="nm">${shortN(D.B[i - 1].n)} → ${shortN(b.n)}</div><div class="sub">${legKind} · ${b.days[0].wd}, ${b.days[0].d} · ${b.leg.t} · ${b.leg.k}</div></div>`
      : dd
        ? `<button type="button" class="num num-stay" id="shStayBtn" data-go-home="${i}" aria-label="${escAttr(`Жильё · ${shortN(b.n)}`)}" title="${escAttr(`Открыть «Жильё» · ${shortN(b.n)}`)}">${svgI(baseStayKind(b), '')}</button><div><div class="nm">${dd.t}</div><div class="sub">${ddSub}</div></div>`
        : `<div class="num">${isSingleBase() ? svgI('bed', '') : i + 1}</div><div><div class="nm">${b.n}</div><div class="sub">${b.dt} · ${b.ni} ${nw(b.ni)} · ${b.w}</div></div>`) +
    `<button class="x" id="shx" aria-label="Закрыть">${svgI('x', '')}</button>`;
  $('#shx').onclick = () => closeSheet();
  const stayBtn = $('#shStayBtn');
  if (stayBtn) {
    stayBtn.onclick = () => {
      S.SLEG = 0;
      openSheet(S.sb, 'home', null);
    };
  }

  const triggerOpen = () => {
    if (wasOpen) {
      if (_pendingOpenInd) {
        const indOpts = _pendingOpenInd;
        _pendingOpenInd = null;
        syncSheetIndicators({ ...indOpts, deferClear: true });
      }
      sheet.classList.add('on');
      document.body.classList.add('sheet-open');
      sheet.setAttribute('aria-hidden', 'false');
      return;
    }
    if (RM()) {
      if (_pendingOpenInd) {
        const indOpts = _pendingOpenInd;
        _pendingOpenInd = null;
        syncSheetIndicators({ ...indOpts, deferClear: true });
      }
      startSheetSlideAnim(sheet, 440, () => onSheetOpenLanded(seq, tripSeq, sheet));
      sheet.classList.add('on');
      document.body.classList.add('sheet-open');
      sheet.setAttribute('aria-hidden', 'false');
      return;
    }
    sheet.classList.add('sheet-prep', 'sheet-anim');
    _sheetOpenRaf = requestAnimationFrame(() => {
      _sheetOpenRaf = 0;
      if (seq !== _sheetSeq || tripSeq !== getTripSeq() || !sheet.isConnected) {
        _pendingOpenInd = null;
        sheet.classList.remove('sheet-prep', 'sheet-anim', 'sheet-waapi');
        return;
      }
      if (_pendingOpenInd) {
        const indOpts = _pendingOpenInd;
        _pendingOpenInd = null;
        syncSheetIndicators({ ...indOpts, deferClear: true, deferFilter: true });
      }
      _sheetOpenRaf2 = requestAnimationFrame(() => {
        _sheetOpenRaf2 = 0;
        if (seq !== _sheetSeq || tripSeq !== getTripSeq() || !sheet.isConnected) {
          sheet.classList.remove('sheet-prep', 'sheet-anim', 'sheet-waapi');
          return;
        }
        sheet.classList.remove('sheet-prep');
        sheet.classList.add('on');
        document.body.classList.add('sheet-open');
        sheet.setAttribute('aria-hidden', 'false');
        startSheetOpenWaapi(sheet, seq, tripSeq);
      });
    });
  };

  const deferOpenInd = !wasOpen && !RM();
  if (!D.placesExtraLoaded || !D.guideLoaded || !D.viewpointsLoaded) {
    const sbd = $('#sbody');
    if (sbd) sbd.innerHTML = '<div class="grp">Загрузка…</div>';
    if (deferOpenInd) _pendingOpenInd = { tabsAnim: false, filterAnim: false };
    else syncSheetIndicators({ tabsAnim: false, filterAnim: false });
    triggerOpen();
    const results = await Promise.allSettled([
      ensurePlacesExtra(S.TRIP),
      ensureGuide(S.TRIP),
      ensureViewpoints(S.TRIP)
    ]);
    if (seq !== _sheetSeq || tripSeq !== getTripSeq()) return;
    if (results.every(r => r.status === 'rejected')) {
      showToast('Часть данных не загрузилась — проверьте сеть', 3500);
    }
    const duringSlide = !sheet.classList.contains('on') || sheet.classList.contains('sheet-anim');
    renderTab({ ...opts, animateInd: wasOpen, fromOpen: duringSlide, deferInd: Boolean(_sheetOpenRaf) });
    return;
  }
  renderTab({ ...opts, animateInd: wasOpen, fromOpen: !wasOpen, deferInd: deferOpenInd });
  triggerOpen();
}

export function closeSheet(opts = {}) {
  closeBookingPopover({ onlyIfFromSheet: true });
  const keepSchedule = Boolean(opts && opts.keepSchedule);
  const keepFilter = Boolean(opts && (opts.keepFilter || opts._fromFold));
  const instant = Boolean(opts && opts.instant);
  const fromFold = Boolean(opts && opts._fromFold);
  const restoreBaseView = opts && opts.restoreBaseView !== undefined ? Boolean(opts.restoreBaseView) : true;
  const skipStripRestore = Boolean(opts && opts.skipStripRestore);
  const sheet = $('#sheet');
  if (WIDE() && S.POPLL) hidePop();

  cancelSheetOpenRaf();
  cancelPlFoldDelay();
  cancelSheetLandTimer();
  _pendingOpenCtry = null;
  cancelPendingSheetFlush();
  clearSheetStagger();
  if (_dayDockRaf) {
    cancelAnimationFrame(_dayDockRaf);
    _dayDockRaf = 0;
  }
  if (_dayDockHideTimer) {
    clearTimeout(_dayDockHideTimer);
    _dayDockHideTimer = null;
  }
  const foldAnim = fromFold ? _sheetFoldAnim : null;
  if (fromFold) {
    clearSheetSlideAnim();
    if (_sheetFoldPillTimer) {
      clearTimeout(_sheetFoldPillTimer);
      _sheetFoldPillTimer = null;
    }
    if (_sheetFoldDoneTimer) {
      clearTimeout(_sheetFoldDoneTimer);
      _sheetFoldDoneTimer = null;
    }
    cancelSheetInstantRafs();
    _sheetFoldAnim = null;
  } else {
    cancelSheetFoldAnim();
  }
  flushPendingBkCountdowns();
  cancelChecklistAnims();
  cancelTabsIndRafs();
  clearActivePlaceCard();
  if (!keepFilter) {
    resetSheetFilters();
    _plFilterCtx = '';
  }
  if (skipStripRestore) _sheetStripActive = false;
  const willAnimClose = Boolean(sheet && !instant && sheet.classList.contains('on') && !RM());
  if (!willAnimClose) restoreSheetStrip();
  if (!keepSchedule) {
    hideMobileSchedulePill();
    _mobileSchReturn = null;
    stopScheduleSync({ silent: true, restoreBaseView });
  } else {
    if (_schRaf) {
      cancelAnimationFrame(_schRaf);
      _schRaf = 0;
    }
    clearScheduleRowClasses();
    _schRows = [];
  }
  if (!fromFold) {
    clearTimeout(_sheetPopTimer);
    _sheetPopTimer = null;
  }

  if (skipStripRestore) {
    S.actions.cancelSheetCardSync && S.actions.cancelSheetCardSync();
  } else {
    S.actions.flushSheetCardSync && S.actions.flushSheetCardSync();
  }
  document.body.classList.remove('sheet-open', 'sheet-settled');
  S.SGUIDE = false;
  if (!sheet) {
    clearPlacesFilterBar();
    return;
  }
  if (instant) {
    delete sheet.dataset.stab;
    clearPlacesFilterBar();
    clearDayDock($('#sbody'));
    clearSheetSlideAnim();
    sheet.style.transition = 'none';
    sheet.classList.remove('on');
    sheet.setAttribute('aria-hidden', 'true');
    if (foldAnim) {
      try {
        foldAnim.onfinish = null;
        foldAnim.oncancel = null;
        foldAnim.cancel();
      } catch (e) {}
    }
    clearSheetFoldStyles(sheet);
    const clearInstantTrans = () => {
      cancelSheetInstantRafs();
      if (sheet.isConnected && !sheet.classList.contains('on')) {
        sheet.style.transition = '';
      }
    };
    _sheetInstantRaf1 = requestAnimationFrame(() => {
      _sheetInstantRaf1 = 0;
      _sheetInstantRaf2 = requestAnimationFrame(() => {
        _sheetInstantRaf2 = 0;
        clearInstantTrans();
      });
    });
    _sheetInstantTimer = setTimeout(clearInstantTrans, 80);
    return;
  }

  const wasOn = sheet.classList.contains('on');
  if (sheet.style.transition) sheet.style.transition = '';
  clearSheetFoldStyles(sheet);
  if (wasOn) {
    startSheetSlideAnim(sheet, 400, () => {
      if (!sheet.classList.contains('on')) {
        restoreSheetStrip();
        delete sheet.dataset.stab;
        clearPlacesFilterBar();
        const sbdEl = $('#sbody');
        clearDayDock(sbdEl);
        if (sbdEl) sbdEl.textContent = '';
      }
    });
  } else {
    clearSheetSlideAnim();
    restoreSheetStrip();
    delete sheet.dataset.stab;
    clearPlacesFilterBar();
    const sbdEl = $('#sbody');
    clearDayDock(sbdEl);
    if (sbdEl) sbdEl.textContent = '';
  }
  sheet.classList.remove('on');
  sheet.setAttribute('aria-hidden', 'true');
}

export function initSheetEvents() {
  const sheet = $('#sheet');
  const sbd = $('#sbody');
  const tabs = $('#tabs');
  const guideBtn = $('#guideBtn');

  S.actions.renderTab = renderTab;
  S.actions.closeSheet = closeSheet;
  S.actions.openHome = () => {
    S.SLEG = 0;
    openSheet(0, 'home');
  };

  if (guideBtn) guideBtn.onclick = () => openGuide('chk');

  if (!_schEventsBound) {
    _schEventsBound = true;
    window.addEventListener('eurotour:schedule-cleared', handleExternalScheduleCleared);
    window.addEventListener('eurotour:pop-closed', handlePopClosed);
    window.addEventListener('pagehide', flushPendingBkCountdowns);
    window.addEventListener(
      'resize',
      () => {
        const sh = $('#sheet');
        if (!sh || !sh.classList.contains('on')) return;
        syncSheetIndicators({ tabsAnim: false, filterAnim: false });
        if (_dayDockActive) refreshDayDockMetrics($('#sbody'), { syncNow: true });
      },
      { passive: true }
    );
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        const sh = $('#sheet');
        if (!sh || !sh.classList.contains('on')) return;
        syncSheetIndicators({ tabsAnim: false, filterAnim: false });
        if (_dayDockActive) refreshDayDockMetrics($('#sbody'), { syncNow: true });
      });
    }
    setTimeout(() => {
      try {
        if (document.fonts && typeof document.fonts.load === 'function') {
          document.fonts.load('400 13px Onest', 'őş₺').catch(() => {});
        }
      } catch (e) {}
      if (D.B && D.B.length) pidxForBase(0);
      const sh = $('#sheet');
      const tb = $('#tabs');
      if (sh && !sh.classList.contains('on') && !RM()) {
        if (tb && !tb.dataset.mode) setSheetTabs('base');
        // 2-frame invisible on-viewport warmup (0.005 alpha = ~1/255, imperceptible)
        // compiles ANGLE/Skia shaders for #sheet + shadow once on idle so first open is 120fps
        sh.style.transition = 'none';
        sh.style.visibility = 'visible';
        sh.style.opacity = '0.005';
        sh.style.pointerEvents = 'none';
        sh.style.boxShadow = 'var(--lg-sh)';
        sh.style.transform = 'translate3d(0, 0, 0)';
        sh.style.willChange = 'transform';
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!sh.isConnected || sh.classList.contains('on')) return;
            sh.style.visibility = '';
            sh.style.opacity = '';
            sh.style.pointerEvents = '';
            sh.style.boxShadow = '';
            sh.style.backgroundColor = '';
            sh.style.transform = '';
            if (!sh.classList.contains('sheet-anim')) sh.style.willChange = '';
            requestAnimationFrame(() => {
              if (sh.isConnected && !sh.classList.contains('on')) sh.style.transition = '';
            });
          });
        });
      }
    }, 1200);
    const backGo = $('#schBackGo');
    const backX = $('#schBackX');
    if (backGo) {
      backGo.onclick = () => {
        const ctx = _mobileSchReturn;
        cancelSheetFoldAnim();
        hideMobileSchedulePill();
        _mobileSchReturn = null;
        clearTimeout(_sheetPopTimer);
        _sheetPopTimer = null;
        if (S.actions.hidePopInstant) S.actions.hidePopInstant();
        else closePop();
        if (!ctx) {
          clearScheduleHighlight({ silent: true });
          return;
        }
        S.SLEG = ctx.sleg || 0;
        openSheet(ctx.sb, ctx.stab, ctx.sday, {
          scrollTop: ctx.scrollTop,
          keepFilter: true,
          plFilter: ctx.plFilter
        });
      };
    }
    if (backX) {
      backX.onclick = () => {
        const wasFromPlaces = Boolean(_mobileSchReturn && _mobileSchReturn.fromPlaces);
        clearTimeout(_sheetPopTimer);
        _sheetPopTimer = null;
        clearMobileScheduleReturn({ restoreBounds: !wasFromPlaces });
        if (wasFromPlaces) closePop();
      };
    }
  }

  if (tabs) {
    tabs.onclick = e => {
      const x = e.target.closest('button');
      if (!x) return;
      if (WIDE() && S.POPLL) hidePop();
      if (S.SGUIDE && x.dataset.g) {
        if (x.dataset.g === S.GTAB) return;
        flushPendingBkCountdowns();
        resetSheetFilters();
        S.GTAB = x.dataset.g;
        renderGuide();
        if (S.GTAB === 'chk') pullChecklistSync();
      } else if (x.dataset.t) {
        if (x.dataset.t === S.stab) return;
        flushPendingBkCountdowns();
        resetSheetFilters();
        clearActivePlaceCard();
        S.stab = x.dataset.t;
        renderTab();
      }
    };
  }

  if (sbd && sheet) {
    let x0;
    let y0;
    let lock;
    sbd.addEventListener(
      'touchstart',
      e => {
        x0 = e.touches[0].clientX;
        y0 = e.touches[0].clientY;
        lock = e.target && e.target.closest && e.target.closest('.pl-flt, .sd-ext-dock') ? 'flt' : null;
      },
      { passive: true }
    );
    sbd.addEventListener(
      'touchmove',
      e => {
        if (lock) return;
        const dx = e.touches[0].clientX - x0;
        const dy = e.touches[0].clientY - y0;
        if (Math.abs(dx) > 10 || Math.abs(dy) > 10) lock = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y';
      },
      { passive: true }
    );
    sbd.addEventListener(
      'touchend',
      e => {
        if (lock !== 'x') return;
        const dx = e.changedTouches[0].clientX - x0;
        if (Math.abs(dx) < 50) return;
        if (S.SGUIDE) {
          const k = GTABS.indexOf(S.GTAB) + (dx < 0 ? 1 : -1);
          if (k < 0 || k >= GTABS.length) return;
          if (WIDE() && S.POPLL) hidePop();
          flushPendingBkCountdowns();
          resetSheetFilters();
          S.GTAB = GTABS[k];
          renderGuide();
          if (S.GTAB === 'chk') pullChecklistSync();
        } else {
          if (S.SLEG === 1) return;
          const T = S.SDAY ? TABS.slice(0, 2) : TABS;
          const k = T.indexOf(S.stab) + (dx < 0 ? 1 : -1);
          if (k < 0 || k >= T.length) return;
          if (WIDE() && S.POPLL) hidePop();
          flushPendingBkCountdowns();
          resetSheetFilters();
          clearActivePlaceCard();
          S.stab = T[k];
          renderTab();
        }
        if (!RM()) {
          sbd.animate(
            [
              { transform: `translateX(${dx < 0 ? 40 : -40}px)`, opacity: 0.3 },
              { transform: 'none', opacity: 1 }
            ],
            { duration: 320, easing: 'cubic-bezier(.22, 1, .36, 1)' }
          );
        }
      },
      { passive: true }
    );

    let sy;
    let sx;
    let dyv = 0;
    let drag = 0;
    sheet.addEventListener(
      'touchstart',
      e => {
        if (WIDE()) {
          drag = 0;
          return;
        }
        const fltEl =
          e.target && e.target.closest
            ? e.target.closest('.pl-flt, .sd-ext-dock.is-multi-dock, #shx, #shStayBtn')
            : null;
        if (fltEl) {
          drag = 0;
          return;
        }
        const t = e.touches[0];
        sy = t.clientY;
        sx = t.clientX;
        dyv = 0;
        const tabsEl = $('#tabs');
        const tabsTop = tabsEl && tabsEl.style.display !== 'none' ? tabsEl.getBoundingClientRect().top : 0;
        const shdEl = $('#shd');
        const headerBottom = tabsTop > 0 ? tabsTop : shdEl ? shdEl.getBoundingClientRect().bottom : 0;
        if (headerBottom > 0 && t.clientY <= headerBottom) {
          drag = 1;
          sheet.style.transition = 'none';
        } else {
          drag = sbd.scrollTop <= 0 ? 2 : 0;
        }
      },
      { passive: true }
    );
    sheet.addEventListener(
      'touchmove',
      e => {
        if (!drag) return;
        const t = e.touches[0];
        const dy = t.clientY - sy;
        const dx = t.clientX - sx;
        if (drag === 2) {
          if ((Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) || dy < -5 || sbd.scrollTop > 0) {
            drag = 0;
            return;
          }
          if (dy > 10) {
            drag = 3;
            sy = t.clientY;
            sheet.style.transition = 'none';
          } else {
            return;
          }
        }
        dyv = Math.max(0, t.clientY - sy);
        if (dyv > 0 && !RM()) sheet.classList.add('sheet-anim');
        sheet.style.transform = `translate3d(0, ${dyv}px, 0)`;
        if (drag === 3 && e.cancelable) e.preventDefault();
      },
      { passive: false }
    );
    const finishSheetDrag = () => {
      if (drag !== 1 && drag !== 3) {
        drag = 0;
        return;
      }
      const dist = dyv;
      drag = 0;
      dyv = 0;
      sheet.style.transition = '';
      if (dist > 90) {
        closeSheet();
      } else {
        if (dist > 0) startSheetSlideAnim(sheet, 480);
        else clearSheetSlideAnim();
        sheet.style.transform = '';
      }
    };
    sheet.addEventListener('touchend', finishSheetDrag, { passive: true });
    sheet.addEventListener(
      'touchcancel',
      () => {
        if (drag !== 1 && drag !== 3) {
          drag = 0;
          return;
        }
        drag = 0;
        dyv = 0;
        sheet.style.transition = '';
        sheet.style.transform = '';
        clearSheetSlideAnim();
      },
      { passive: true }
    );

    sheet.addEventListener(
      'wheel',
      e => {
        if (e.ctrlKey) return;
        const flt = e.target && e.target.closest ? e.target.closest('.pl-flt') : null;
        if (!flt || flt.scrollWidth <= flt.clientWidth + 1) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          flt.scrollLeft += e.deltaY;
        }
      },
      { passive: false }
    );

    sheet.addEventListener('click', e => {
      const jumpDayBtn = e.target.closest('[data-jump-day]');
      if (jumpDayBtn) {
        e.stopPropagation();
        if (WIDE() && S.POPLL) hidePop();
        jumpToDockedDay(sbd, jumpDayBtn.dataset.jumpDay);
        return;
      }
      const fltBtn = e.target.closest('.pl-fchip[data-pflt]');
      if (fltBtn) {
        e.stopPropagation();
        if (WIDE() && S.POPLL) hidePop();
        flushPendingSheetContent({ sync: true });
        const nextCat = fltBtn.dataset.pflt;
        const changed = nextCat !== _plFilter;
        if (sbd.scrollTop > 0) sbd.scrollTop = 0;
        applyPlacesFilter(sbd, nextCat, { animateInd: true, animateList: changed });
        return;
      }
      const wfltBtn = e.target.closest('.pl-fchip[data-wflt]');
      if (wfltBtn) {
        e.stopPropagation();
        if (WIDE() && S.POPLL) hidePop();
        const hadPendingBk = _bkCountdown.size > 0;
        flushPendingBkCountdowns();
        const flt = wfltBtn.closest('.pl-flt');
        const prevBtn = flt ? flt.querySelector('.pl-fchip.on[data-wflt]') : null;
        const prevId = prevBtn ? prevBtn.dataset.wflt : '';
        const nextId = wfltBtn.dataset.wflt;
        _lastWalletPublicBk = buildPublicBkHtml();
        const applied = applyWalletFilter(sbd, nextId, _lastWalletPublicBk);
        const activeId = typeof applied === 'string' && applied ? applied : nextId;
        if (hadPendingBk) {
          mountWalletFilterBar(sbd, _lastWalletPublicBk, { animate: false, syncIndNow: true });
        } else if (flt) {
          flt.querySelectorAll('.pl-fchip[data-wflt]').forEach(btn => {
            const isOn = btn.dataset.wflt === activeId;
            btn.classList.toggle('on', isOn);
            btn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
          });
          syncFilterInd(flt, true);
        }
        if (sbd.scrollTop > 0) sbd.scrollTop = 0;
        if (activeId !== prevId && !RM()) {
          staggerSheetContent(sbd, { mode: 'filter' });
        }
        if (typeof wfltBtn.scrollIntoView === 'function') {
          wfltBtn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: RM() ? 'auto' : 'smooth' });
        }
      }
    });

    sbd.onclick = e => {
      const bkBtn = e.target.closest('[data-bk-place]');
      if (bkBtn) {
        e.preventDefault();
        e.stopPropagation();
        openBookingPopover(bkBtn.dataset.bkPlace, bkBtn);
        return;
      }
      const vo = e.target.closest('[data-vault-open]');
      if (vo && !e.target.closest('.vw-root')) {
        e.stopPropagation();
        if (WIDE() && S.POPLL) hidePop();
        openTicketViewer(vo.dataset.vaultOpen);
        return;
      }
      const vc = e.target.closest('[data-vault-copy]');
      if (vc && !e.target.closest('.vw-root')) {
        e.stopPropagation();
        const val = vc.dataset.vaultCopy;
        if (val) {
          const done = () => {
            vc.classList.add('copied');
            clearTimeout(vc._cpTimer);
            vc._cpTimer = setTimeout(() => vc.classList.remove('copied'), 1500);
            showToast(`Скопировано: ${val}`, 2200);
          };
          const fb = () => {
            const a = document.createElement('textarea');
            a.value = val;
            document.body.appendChild(a);
            a.select();
            try {
              if (document.execCommand('copy')) done();
            } catch (x) {}
            a.remove();
          };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(val).then(done).catch(fb);
          } else {
            fb();
          }
        }
        return;
      }
      const syncBtn = e.target.closest('[data-ck-sync]');
      if (syncBtn) {
        e.stopPropagation();
        if (WIDE() && S.POPLL) hidePop();
        triggerSyncNow();
        return;
      }
      const doneTog = e.target.closest('[data-ck-done-tog]');
      if (doneTog) {
        e.stopPropagation();
        if (WIDE() && S.POPLL) hidePop();
        _ckDoneOpen = !_ckDoneOpen;
        doneTog.setAttribute('aria-expanded', _ckDoneOpen ? 'true' : 'false');
        const box = doneTog.closest('.ck-done-box');
        const accBody = box && box.querySelector('.ck-acc-body');
        if (_ckDoneOpen && accBody) {
          const clip = accBody.querySelector('.ck-acc-clip');
          if (clip && !clip.childElementCount) {
            clip.innerHTML = renderChecklistDoneRowsHtml();
          }
        }
        if (accBody) accBody.classList.toggle('on', _ckDoneOpen);
        return;
      }
      const ckToggle = e.target.closest('[data-ck] [data-ck-toggle]');
      if (ckToggle) {
        const ck = ckToggle.closest('[data-ck]');
        if (!ck) return;
        e.preventDefault();
        e.stopPropagation();
        if (WIDE() && S.POPLL) hidePop();
        const id = ck.dataset.ck;
        if (!id || _ckPending.has(id)) return;
        if (_ckCountdown.has(id)) {
          const entry = _ckCountdown.get(id);
          clearTimeout(entry.timerId);
          _ckCountdown.delete(id);
          ck.classList.toggle('ck-dn', entry.prevDone);
          ck.classList.remove('ck-pop', 'ck-wait');
          ckToggle.setAttribute('aria-pressed', entry.prevDone ? 'true' : 'false');
          ckToggle.setAttribute(
            'aria-label',
            entry.prevDone ? 'Вернуть пункт в список дел' : 'Отметить пункт выполненным'
          );
          if (_ckNeedsRerender && _ckCountdown.size === 0 && _ckPending.size === 0) {
            rerenderChecklistCard(sbd);
          }
          return;
        }
        const row = (D.CHECKLIST || []).find(x => x[0] === id);
        const defaultDone = Boolean(row && row[3]);
        const prevDone = ck.classList.contains('ck-dn');
        const targetOn = !prevDone;
        const tripId = (S.TRIP && S.TRIP.id) || 'eurotour';
        ck.classList.toggle('ck-dn', targetOn);
        ck.classList.add('ck-pop', 'ck-wait');
        ckToggle.setAttribute('aria-pressed', targetOn ? 'true' : 'false');
        ckToggle.setAttribute('aria-label', targetOn ? 'Отменить отметку' : 'Отменить возврат');
        const timerId = setTimeout(() => commitChkRow(id), 2000);
        _ckCountdown.set(id, { id, prevDone, targetOn, defaultDone, tripId, rowEl: ck, timerId });
        return;
      }
      const bkToggle = e.target.closest('[data-bk-ck] [data-bk-toggle]');
      if (bkToggle) {
        const bkCk = bkToggle.closest('[data-bk-ck]');
        if (!bkCk) return;
        e.preventDefault();
        e.stopPropagation();
        if (WIDE() && S.POPLL) hidePop();
        const id = bkCk.dataset.bkCk;
        if (!id || _ckPending.has(id)) return;
        if (_bkCountdown.has(id)) {
          const entry = _bkCountdown.get(id);
          clearTimeout(entry.timerId);
          _bkCountdown.delete(id);
          bkCk.classList.remove('ck-dn', 'ck-pop', 'ck-wait');
          bkToggle.setAttribute('aria-pressed', 'false');
          bkToggle.setAttribute('aria-label', 'Отметить бронь выполненной');
          return;
        }
        const row = findChkRowById(id);
        const defaultDone = Boolean(row && row[3]);
        const bkCard = bkCk.closest('.bk-card');
        const inWallet = Boolean(bkCk.closest('.vw-root'));
        const tripId = (S.TRIP && S.TRIP.id) || 'eurotour';
        bkCk.classList.add('ck-dn', 'ck-pop', 'ck-wait');
        bkToggle.setAttribute('aria-pressed', 'true');
        bkToggle.setAttribute('aria-label', 'Отменить отметку брони');
        const timerId = setTimeout(() => commitBkRow(id), 2000);
        _bkCountdown.set(id, { id, defaultDone, tripId, rowEl: bkCk, bkCard, inWallet, timerId });
        return;
      }
      const cp = e.target.closest('[data-cpy]');
      if (cp) {
        const t = cp.dataset.cpy;
        const ok = () => {
          cp.textContent = 'Скопировано';
          setTimeout(() => {
            cp.textContent = 'Скопировать';
          }, 1800);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(t).then(ok).catch(() => {});
        } else {
          const a = document.createElement('textarea');
          a.value = t;
          document.body.appendChild(a);
          a.select();
          try {
            document.execCommand('copy');
            ok();
          } catch (x) {}
          a.remove();
        }
        return;
      }
      if (e.target.closest('a')) return;
      const vpEl = e.target.closest('[data-vp]');
      if (vpEl) {
        const it = D.VP_MAP[vpEl.dataset.vp];
        if (!it) return;
        clearTimeout(_sheetPopTimer);
        _sheetPopTimer = null;
        if (!S.VP_ON) {
          S.VP_ON = true;
          lsSet('eurotour_vp_v2', '1');
          syncVpBtn();
        }
        if (WIDE()) {
          setActivePlaceCard(vpEl);
          showPop({ vp: 1, v: it.v, d: it.d, ll: it.v.ll, n: it.v.n, keepZoom: true });
          return;
        }
        if (_sheetFoldAnim || _plFoldDelayTimer) return;
        const seq = _sheetSeq;
        const tripSeq = getTripSeq();
        const cc =
          (sheet && sheet.dataset.ctry) ||
          document.documentElement.dataset.ctry ||
          (S.TRIP && S.TRIP.cc) ||
          'fr';
        const ctx = {
          sb: S.sb,
          stab: S.stab,
          sday: S.SDAY,
          sleg: S.SLEG,
          scrollTop: sbd.scrollTop,
          dayKey: S.SDAY || it.d || '',
          time: '',
          title: it.v.n || '',
          kindLabel: 'Места',
          fromPlaces: true,
          plFilter: _plFilter,
          cc
        };
        const runFold = () => {
          _plFoldDelayTimer = null;
          if (seq !== _sheetSeq || tripSeq !== getTripSeq() || !sheet.classList.contains('on')) return;
          _mobileSchReturn = ctx;
          collapseSheetToSchedulePill(ctx);
          _sheetPopTimer = setTimeout(() => {
            _sheetPopTimer = null;
            showPop({ vp: 1, v: it.v, d: it.d, ll: it.v.ll, n: it.v.n, keepZoom: true });
          }, RM() ? 0 : 120);
        };
        if (RM()) {
          runFold();
        } else {
          _plFoldDelayTimer = setTimeout(runFold, 110);
        }
        return;
      }
      const r = e.target.closest('.pl,.pc');
      if (r) {
        const j = +r.dataset.j;
        const pb = r.dataset.b != null ? +r.dataset.b : S.sb;
        clearTimeout(_sheetPopTimer);
        _sheetPopTimer = null;
        if (WIDE()) {
          if (r.classList.contains('pl')) {
            setActivePlaceCard(r);
          } else if (r.classList.contains('pc') && !S.SGUIDE && S.stab === 'days') {
            const srEl = r.closest('.sr');
            if (srEl) {
              const sObj = D.B[pb] && D.B[pb].all && D.B[pb].all[j];
              const extraPlaces = sObj ? [sObj[0], nm(sObj[0])].filter(Boolean) : [];
              const keepExplicitPin = _schPinnedEl === srEl && !_schPinFromPop;
              _schJustUnpinnedEl = null;
              activateScheduleRow(srEl, {
                pan: false,
                wave: true,
                pin: true,
                fromPop: !keepExplicitPin,
                extraPlaces
              });
            }
          }
          showPop(pb, j, { keepZoom: true });
          return;
        }
        if (r.classList.contains('pl')) {
          if (_sheetFoldAnim || _plFoldDelayTimer) return;
          const seq = _sheetSeq;
          const tripSeq = getTripSeq();
          const sObj = D.B[pb] && D.B[pb].all && D.B[pb].all[j];
          const title = sObj ? nm(sObj[0]) : (r.querySelector('h4')?.textContent?.trim() || '');
          const cc =
            (sheet && sheet.dataset.ctry) ||
            document.documentElement.dataset.ctry ||
            (S.TRIP && S.TRIP.cc) ||
            'fr';
          const ctx = {
            sb: S.sb,
            stab: S.stab,
            sday: S.SDAY,
            sleg: S.SLEG,
            scrollTop: sbd.scrollTop,
            dayKey: S.SDAY || '',
            time: '',
            title,
            kindLabel: 'Места',
            fromPlaces: true,
            plFilter: _plFilter,
            cc
          };
          const runFold = () => {
            _plFoldDelayTimer = null;
            if (seq !== _sheetSeq || tripSeq !== getTripSeq() || !sheet.classList.contains('on')) return;
            _mobileSchReturn = ctx;
            collapseSheetToSchedulePill(ctx);
            _sheetPopTimer = setTimeout(() => {
              _sheetPopTimer = null;
              showPop(pb, j, { keepZoom: true });
            }, RM() ? 0 : 120);
          };
          if (RM()) {
            runFold();
          } else {
            _plFoldDelayTimer = setTimeout(runFold, 110);
          }
          return;
        }
        hideMobileSchedulePill();
        _mobileSchReturn = null;
        closeSheet();
        _sheetPopTimer = setTimeout(() => {
          _sheetPopTimer = null;
          showPop(pb, j, { keepZoom: true });
        }, 120);
        return;
      }
      const srHit = e.target.closest('.sr-leg-sub.sr-i, .sr-cpill, .sr.sr-i, .chk[data-sp]');
      const srEl = srHit && srHit.classList.contains('sr-cpill') ? srHit.closest('.sr-conn.sr-i') : srHit;
      if (srEl && !S.SGUIDE && S.stab === 'days') {
        if (WIDE()) {
          if (S.POPLL) hidePop();
          if (_schPinnedEl === srEl) {
            const payload = extractScheduleRowPayload(srEl);
            clearScheduleRowClasses();
            _schJustUnpinnedEl = srEl;
            _schUserCleared = true;
            clearScheduleHighlight({ silent: true });
            if (payload && S.DAY && payload.dayKey === S.DAY) restoreViewBounds(payload.dayKey);
          } else {
            _schJustUnpinnedEl = null;
            _schUserCleared = false;
            activateScheduleRow(srEl, { pan: true, wave: true, pin: true });
          }
        } else {
          const payload = extractScheduleRowPayload(srEl);
          const hasDayRoute = Boolean(payload && payload.dayKey && D.DAYPLAN && D.DAYPLAN[payload.dayKey]);
          if (!payload || (!payload.places.length && (!hasDayRoute || (!payload.legText && !payload.legTi)))) return;
          const highlighted = highlightScheduleTargets(payload.dayKey, {
            places: payload.places,
            legText: payload.legText,
            legTi: payload.legTi,
            legMode: payload.legMode,
            legKm: payload.legKm,
            rowIdx: payload.rowIdx,
            rowTotal: payload.rowTotal,
            pan: true,
            wave: true,
            mobile: true
          });
          if (highlighted === false || (typeof hasActiveScheduleHighlight === 'function' && !hasActiveScheduleHighlight())) {
            return;
          }
          const cc =
            (sheet && sheet.dataset.ctry) ||
            document.documentElement.dataset.ctry ||
            (S.TRIP && S.TRIP.cc) ||
            'fr';
          const ctx = {
            sb: S.sb,
            stab: S.stab,
            sday: S.SDAY,
            sleg: S.SLEG,
            scrollTop: sbd.scrollTop,
            dayKey: payload.dayKey,
            time: payload.time,
            title: payload.title,
            kindLabel: 'Расписание',
            cc
          };
          _mobileSchReturn = ctx;
          collapseSheetToSchedulePill(ctx);
        }
      }
    };

    sbd.addEventListener(
      'scroll',
      () => {
        if (_shStaggerEls.length && sbd.scrollTop !== _shStaggerScroll0) clearSheetStagger();
        if (_pendingSheetFlush) flushPendingSheetContent({ sync: true });
        if (_dayDockActive) scheduleDayDockUpdate(sbd);
        if (!WIDE() || S.SGUIDE || S.stab !== 'days' || !_schRows.length || _schPinnedEl || _schRaf) return;
        _schJustUnpinnedEl = null;
        _schRaf = requestAnimationFrame(() => {
          _schRaf = 0;
          if (!WIDE() || S.SGUIDE || S.stab !== 'days' || !_schRows.length || _schPinnedEl) return;
          const target = pickScrollScheduleRow(sbd);
          if (target) activateScheduleRow(target, { pan: false, wave: true, pin: false });
        });
      },
      { passive: true }
    );

    sbd.addEventListener(
      'pointermove',
      e => {
        if (!WIDE() || e.pointerType !== 'mouse' || S.SGUIDE || S.stab !== 'days' || !_schRows.length || _schPinnedEl) {
          return;
        }
        const srHit = e.target && e.target.closest ? e.target.closest('.sr-leg-sub.sr-i, .sr-cpill, .sr.sr-i, .chk[data-sp]') : null;
        const srEl = srHit && srHit.classList.contains('sr-cpill') ? srHit.closest('.sr-conn.sr-i') : srHit;
        if (!srEl) return;
        if (srEl === _schJustUnpinnedEl) return;
        _schJustUnpinnedEl = null;
        if (srEl !== _schActiveEl) activateScheduleRow(srEl, { pan: false, wave: true, pin: false });
      },
      { passive: true }
    );

    sbd.addEventListener(
      'pointerleave',
      () => {
        if (!WIDE() || S.SGUIDE || S.stab !== 'days' || !_schRows.length || _schPinnedEl) return;
        if (_schJustUnpinnedEl) {
          _schJustUnpinnedEl = null;
          return;
        }
        if (!_schActiveEl) return;
        const target = pickScrollScheduleRow(sbd);
        if (target) activateScheduleRow(target, { pan: false, wave: true, pin: false });
      },
      { passive: true }
    );

    wSwipe(sbd, d => {
      if (S.SGUIDE) {
        const k = GTABS.indexOf(S.GTAB) + d;
        if (k < 0 || k >= GTABS.length) return;
        if (WIDE() && S.POPLL) hidePop();
        resetSheetFilters();
        S.GTAB = GTABS[k];
        renderGuide();
        if (S.GTAB === 'chk') pullChecklistSync();
      } else {
        if (S.SLEG === 1) return;
        const T = S.SDAY ? TABS.slice(0, 2) : TABS;
        const k = T.indexOf(S.stab) + d;
        if (k < 0 || k >= T.length) return;
        if (WIDE() && S.POPLL) hidePop();
        resetSheetFilters();
        clearActivePlaceCard();
        S.stab = T[k];
        renderTab();
      }
      if (!RM()) {
        sbd.animate(
          [
            { transform: `translateX(${d > 0 ? 40 : -40}px)`, opacity: 0.3 },
            { transform: 'none', opacity: 1 }
          ],
          { duration: 320, easing: 'cubic-bezier(.22, 1, .36, 1)' }
        );
      }
    });
  }
}
