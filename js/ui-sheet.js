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
  animateEl,
  setCtry,
  showToast
} from './state.js';
import { svgI, WAI } from './icons.js';
import { sunset } from './geo.js';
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
  vpParkObj
} from './data.js';
import { MT, srcLinks, fmtD, WIc, normWxCode } from './weather.js';
import {
  showPop,
  closePop,
  syncVpBtn,
  highlightScheduleTargets,
  clearScheduleHighlight,
  hasActiveScheduleHighlight,
  restoreViewBounds
} from './map.js';
import {
  isVaultUnlocked,
  getStayVault,
  findScheduleItems,
  openTicketViewer,
  renderWalletHtml,
  bindWalletEvents,
  getWalletFilterItems,
  applyWalletFilter,
  resetWalletFilter,
  snapshotOrigin,
  cancelMorph,
  morphOpenEl,
  morphCloseEl,
  isMorphClosing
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
let _sheetFoldAnim = null;
let _sheetFoldPillTimer = null;
let _sheetFoldDoneTimer = null;
let _sheetInstantRaf1 = 0;
let _sheetInstantRaf2 = 0;
let _sheetInstantTimer = null;
let _tabsIndRaf1 = 0;
let _tabsIndRaf2 = 0;
let _openTabsRaf = 0;
let _fltIndRaf1 = 0;
let _fltIndRaf2 = 0;
let _openFltRaf = 0;
let _schRows = [];
let _schActiveEl = null;
let _schPinnedEl = null;
let _schJustUnpinnedEl = null;
let _schRaf = 0;
let _mobileSchReturn = null;
let _schEventsBound = false;
let _sheetOriginEl = null;

function resetSheetFilters() {
  _plFilter = 'all';
  resetWalletFilter();
}

function clearActivePlaceCard() {
  const sbd = $('#sbody');
  if (sbd) sbd.querySelectorAll('.pl.pl-act').forEach(el => el.classList.remove('pl-act'));
}

function setActivePlaceCard(el) {
  clearActivePlaceCard();
  if (el && el.classList) el.classList.add('pl-act');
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

function clearSheetFoldStyles(sheet) {
  if (!sheet) return;
  sheet.style.transformOrigin = '';
  sheet.style.transform = '';
  sheet.style.opacity = '';
  sheet.style.borderRadius = '';
  sheet.style.pointerEvents = '';
  sheet.style.willChange = '';
}

function cancelSheetFoldAnim() {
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
    cancelMorph(sheet);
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
  _schJustUnpinnedEl = null;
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
  cancelChecklistAnims();
  const topEl = $('#top');
  const topRect = topEl ? topEl.getBoundingClientRect() : null;
  const sheetRect = sheet.getBoundingClientRect();
  const targetTop = topRect && topRect.height > 0 ? topRect.bottom + 8 : (S.topH || 90) + 8;
  const dy = Math.round(targetTop - sheetRect.top);
  document.body.classList.remove('sheet-open');
  sheet.style.transformOrigin = '50% 0%';
  sheet.style.pointerEvents = 'none';
  sheet.style.willChange = 'transform, opacity';
  let anim;
  try {
    anim = sheet.animate(
      [
        {
          transform: 'translate3d(0, 0, 0) scale(1, 1)',
          opacity: 1,
          borderRadius: '28px 28px 0 0'
        },
        {
          transform: `translate3d(0, ${dy}px, 0) scale(0.92, 0.08)`,
          opacity: 0,
          borderRadius: '24px'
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
  const wasFolding = Boolean(_sheetFoldAnim);
  clearScheduleRowClasses();
  hideMobileSchedulePill();
  _mobileSchReturn = null;
  if (wasFolding) closeSheet({ keepSchedule: false, instant: true });
}

export function hasMobileScheduleReturn() {
  return Boolean(_mobileSchReturn);
}

export function clearMobileScheduleReturn({ restoreBounds = false } = {}) {
  const wasFolding = Boolean(_sheetFoldAnim);
  const dayKey = (_mobileSchReturn && _mobileSchReturn.dayKey) || '';
  _mobileSchReturn = null;
  _sheetOriginEl = null;
  hideMobileSchedulePill();
  clearScheduleRowClasses();
  clearScheduleHighlight({ silent: true });
  if (wasFolding) closeSheet({ keepSchedule: false, instant: true });
  if (restoreBounds && S.DAY && dayKey === S.DAY) restoreViewBounds(dayKey);
}

export function dismissScheduleFocus() {
  const wasFolding = Boolean(_sheetFoldAnim);
  const hasMob = Boolean(_mobileSchReturn);
  const wasFromPlaces = Boolean(_mobileSchReturn && _mobileSchReturn.fromPlaces);
  const hasHl = typeof hasActiveScheduleHighlight === 'function' && hasActiveScheduleHighlight();
  if (!hasMob && !hasHl && !wasFolding) return false;
  const dayKey = (_mobileSchReturn && _mobileSchReturn.dayKey) || S.DAY || '';
  _mobileSchReturn = null;
  _sheetOriginEl = null;
  clearTimeout(_sheetPopTimer);
  _sheetPopTimer = null;
  hideMobileSchedulePill();
  clearScheduleRowClasses();
  clearScheduleHighlight({ silent: true });
  if (wasFolding) closeSheet({ keepSchedule: false, instant: true });
  if (wasFromPlaces) closePop();
  else if (S.DAY && dayKey === S.DAY) restoreViewBounds(dayKey);
  return true;
}

function stopScheduleSync({ silent = true } = {}) {
  if (_schRaf) {
    cancelAnimationFrame(_schRaf);
    _schRaf = 0;
  }
  clearScheduleRowClasses();
  _schRows = [];
  clearScheduleHighlight({ silent });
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
  if (_schActiveEl === srEl && !pan && !pin) return;
  const payload = extractScheduleRowPayload(srEl);
  if (!payload) return;
  if (pin && !payload.places.length && (!S.DAY || payload.dayKey !== S.DAY)) return;
  if (_schActiveEl && _schActiveEl !== srEl) _schActiveEl.classList.remove('sr-act');
  _schActiveEl = srEl;
  srEl.classList.add('sr-act');
  if (pin) {
    if (_schPinnedEl && _schPinnedEl !== srEl) _schPinnedEl.classList.remove('sr-pin');
    _schPinnedEl = srEl;
    srEl.classList.add('sr-pin');
  }
  highlightScheduleTargets(payload.dayKey, {
    places: payload.places,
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
}

function pickScrollScheduleRow(sbd) {
  if (!sbd || !_schRows.length) return null;
  if (sbd.scrollTop <= 6) return _schRows[0];
  if (sbd.scrollTop + sbd.clientHeight >= sbd.scrollHeight - 6) return _schRows[_schRows.length - 1];
  const rect = sbd.getBoundingClientRect();
  const focusY = rect.top + rect.height * 0.34;
  let best = null;
  let bestDist = Infinity;
  for (const el of _schRows) {
    const r = el.getBoundingClientRect();
    if (r.bottom < rect.top || r.top > rect.bottom) continue;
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
  _PIDX = null;
  _PIDX_BY_BASE.clear();
  _sheetStripActive = false;
  resetSheetFilters();
  _plFilterCtx = '';
  clearPlacesFilterBar();
  ++_sheetSeq;
  closeSheet({ instant: true });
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

function setChk(id, on, defaultDone = false) {
  const tripId = (S.TRIP && S.TRIP.id) || 'eurotour';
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
      renderGuide({ animateInd: false });
    }
  }
  return restoredAny;
}

function cancelTabsIndRafs() {
  if (_openTabsRaf) {
    cancelAnimationFrame(_openTabsRaf);
    _openTabsRaf = 0;
  }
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
  if (_openFltRaf) {
    cancelAnimationFrame(_openFltRaf);
    _openFltRaf = 0;
  }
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

function syncTabsInd(animate = true) {
  const tb = $('#tabs');
  if (!tb) return;
  const ind = ensureTabsInd(tb);
  if (!ind) return;
  cancelTabsIndRafs();
  const active = tb.querySelector('button.on');
  const w = active ? active.offsetWidth : 0;
  if (tb.hidden || tb.style.display === 'none' || !active || w === 0) {
    ind.style.opacity = '0';
    delete ind.dataset.ready;
    return;
  }
  const x = active.offsetLeft;
  const shouldAnim = animate && !RM() && ind.dataset.ready === '1';
  ind.dataset.ready = '1';
  if (!shouldAnim) {
    ind.style.transition = 'none';
    ind.style.opacity = '1';
    ind.style.width = `${w}px`;
    ind.style.transform = `translate3d(${x}px, 0, 0)`;
    _tabsIndRaf1 = requestAnimationFrame(() => {
      _tabsIndRaf1 = 0;
      _tabsIndRaf2 = requestAnimationFrame(() => {
        _tabsIndRaf2 = 0;
        if (ind.isConnected) ind.style.transition = '';
      });
    });
  } else {
    ind.style.transition = '';
    ind.style.opacity = '1';
    ind.style.width = `${w}px`;
    ind.style.transform = `translate3d(${x}px, 0, 0)`;
  }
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
  const active = flt.querySelector('.pl-fchip.on');
  const w = active ? active.offsetWidth : 0;
  if (flt.hidden || !active || w === 0) {
    ind.style.opacity = '0';
    delete ind.dataset.ready;
    return;
  }
  const x = active.offsetLeft;
  const shouldAnim = animate && !RM() && ind.dataset.ready === '1';
  ind.dataset.ready = '1';
  if (!shouldAnim) {
    ind.style.transition = 'none';
    ind.style.opacity = '1';
    ind.style.transform = `translate3d(${x}px, 0, 0) scaleX(${w})`;
    _fltIndRaf1 = requestAnimationFrame(() => {
      _fltIndRaf1 = 0;
      _fltIndRaf2 = requestAnimationFrame(() => {
        _fltIndRaf2 = 0;
        if (ind.isConnected) ind.style.transition = '';
      });
    });
  } else {
    ind.style.transition = '';
    ind.style.opacity = '1';
    ind.style.transform = `translate3d(${x}px, 0, 0) scaleX(${w})`;
  }
}

function setSheetTabs(mode) {
  const tb = $('#tabs');
  if (!tb) return;
  if (mode === 'guide') {
    tb.style.display = '';
    tb.innerHTML =
      '<span class="tabs-ind" aria-hidden="true"></span><button data-g="chk">Чеклист</button><button data-g="ref">Справочник</button><button data-g="bk">Брони</button>';
  } else {
    tb.innerHTML =
      '<span class="tabs-ind" aria-hidden="true"></span><button data-t="pl">Места</button><button data-t="days">Расписание</button><button data-t="home">Жильё</button>';
  }
  syncTabsInd(false);
}

function animateSheetBody() {
  const sbd = $('#sbody');
  if (!sbd) return;
  [...sbd.children]
    .filter(c => !c.hidden && !c.classList.contains('pl-flt'))
    .slice(0, 16)
    .forEach((c, i) => animateEl(c, i * 18));
}

const WA_CTX_RE = /\b(?:whatsapp|wa)\s*[:(]?\s*$/i;

export const lnk = s =>
  String(s || '')
    .replace(/\+\d[\d ]{7,}\d/g, (p, off, str) => {
      const digits = p.replace(/[^\d]/g, '');
      const prev = str.slice(Math.max(0, off - 14), off);
      if (WA_CTX_RE.test(prev)) {
        return `<a class="wa" href="https://wa.me/${digits}" target="_blank" rel="noopener" aria-label="WhatsApp ${p}">${WAI}${p}</a>`;
      }
      return `<a class="vw-inline-tel" href="tel:+${digits}" aria-label="Позвонить ${p}">${p}</a>`;
    })
    .replace(/[\w.-]+@[\w.-]+\.[a-z]{2,}/gi, m => `<a href="mailto:${m}">${m}</a>`)
    .replace(
      /\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+(?:com\.tr|gov\.tr|org\.tr|net\.tr|fr|de|ch|at|it|hu|li|tr|ist|istanbul|az|ru|com|eu|org|net|info|swiss|wien|tirol|coffee)(?:\/[\w./-]+)?)\b/gi,
      (m, u, off, str) => {
        const prev = str[off - 1];
        if (prev === '@' || prev === '"' || prev === "'" || prev === '/') return m;
        const href = /^https?:\/\//i.test(u) ? u : `https://${u}`;
        const label = u.replace(/^https?:\/\//i, '');
        return `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
      }
    );

const nD = k => String(k).replace(/^0/, '');

function bkBlock(ds) {
  const ns = ds.map(nD);
  const r = (D.BK || []).filter(x => ns.includes(nD(x[0])));
  return r.length
    ? `<div class="sd"><div class="sdh"><div class="sdd">${svgI('lnk', '')}</div><div class="sdt"><h4>Брони и слоты</h4><small>⏳ забронировать заранее</small></div></div><div class="sd-bd"><div class="ref-tbl">${r.map(x => `<div class="ref-row"><b>${x[0]}</b><span>${lnk(x[1])}</span></div>`).join('')}</div></div></div>`
    : '';
}

function pidx() {
  if (_PIDX) return _PIDX;
  _PIDX = [];
  D.B.forEach((b, bi) =>
    b.all.forEach((s, j) => {
      const v = new Set([s[0], nm(s[0])]);
      v.forEach(x => {
        if (x && x.length >= 5) _PIDX.push([x, bi, j]);
      });
    })
  );
  _PIDX.sort((a, c) => c[0].length - a[0].length);
  return _PIDX;
}

function pidxForBase(bi) {
  let list = _PIDX_BY_BASE.get(bi);
  if (!list) {
    list = pidx()
      .slice()
      .sort((a, c) => c[0].length - a[0].length || (c[1] === bi) - (a[1] === bi));
    _PIDX_BY_BASE.set(bi, list);
  }
  return list;
}

const WORD_CHAR_RE = /[\p{L}\p{N}]/u;
const VIEW_OF_PREFIX_RE = /(?:^|[^а-яёa-z])вид(?:ом|а|ы|е|ов)?\s+на\s+$/i;

function hasWord(hay, needle, skipViewPrefix = false) {
  if (!hay || !needle) return false;
  const startsWord = WORD_CHAR_RE.test(needle[0]);
  const endsWord = WORD_CHAR_RE.test(needle[needle.length - 1]);
  let from = 0;
  while (from < hay.length) {
    const k = hay.indexOf(needle, from);
    if (k < 0) return false;
    const e = k + needle.length;
    if (
      (!startsWord || k === 0 || !WORD_CHAR_RE.test(hay[k - 1])) &&
      (!endsWord || e === hay.length || !WORD_CHAR_RE.test(hay[e]))
    ) {
      if (!skipViewPrefix || !VIEW_OF_PREFIX_RE.test(hay.slice(Math.max(0, k - 24), k))) {
        return true;
      }
    }
    from = k + 1;
  }
  return false;
}

function chipifyWithHits(tx, bi, seenChips = null, skipSpans = null) {
  const used = [];
  const hits = [];
  const list = pidxForBase(bi);
  for (const [v, b, j] of list) {
    const hitKey = `${b}:${j}`;
    if (seenChips && seenChips.has(hitKey)) continue;
    const startsWord = WORD_CHAR_RE.test(v[0]);
    const endsWord = WORD_CHAR_RE.test(v[v.length - 1]);
    let from = 0;
    while (from < tx.length) {
      const k = tx.indexOf(v, from);
      if (k < 0) break;
      const e = k + v.length;
      if ((startsWord && k > 0 && WORD_CHAR_RE.test(tx[k - 1])) || (endsWord && e < tx.length && WORD_CHAR_RE.test(tx[e]))) {
        from = k + 1;
        continue;
      }
      if (used.some(u => k < u[1] && e > u[0])) {
        from = k + 1;
        continue;
      }
      if (hits.some(h => h.b === b && h.j === j)) break;
      used.push([k, e]);
      hits.push({ k, e, b, j });
      if (seenChips) seenChips.add(hitKey);
      break;
    }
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
  /(?:^|[^а-яёa-z])(?:прил[её]т\w*|вылет\w*|регистраци\w*\s*(?:\(|и\s+досмотр)|паспортн\w*\s+контрол\w*|cdg|bud|ist)(?=$|[^а-яёa-z])/i;

function mentionsHotelName(plainLow, bObj) {
  const hn = bObj && bObj.h && bObj.h.n ? String(bObj.h.n).split(/[(:·]/)[0].trim().toLowerCase() : '';
  return hn.length >= 5 && plainLow.includes(hn);
}

function addBasePlaceTargets(placeSet, baseIdx) {
  if (baseIdx != null && baseIdx >= 0 && D.B[baseIdx]) {
    placeSet.add(`@${baseIdx}`);
  }
}

function sRow(r, bi, isNow, dayKey, rowIdx = -1, rowTotal = 0) {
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
  const dayStops = dayKey ? stopsOf(dayKey) : [];
  const curObj = D.B[bi] || null;
  const prevObj = bi > 0 ? D.B[bi - 1] || null : null;
  const curBase = curObj && shortN(curObj.n);
  const prevBase = prevObj && shortN(prevObj.n);
  const baseCityLows = new Set([curBase, prevBase].filter(Boolean).map(s => s.toLowerCase()));
  if (dayKey) {
    const wantAirport = AIRPORT_ROW_RE.test(headLow);
    for (const st of dayStops) {
      if (st.base != null) continue;
      const baseN = st.n || '';
      const dispN = nm(baseN);
      const coreN = dispN.split(/\s*[(:·]/)[0].trim();
      if (
        (baseN.length >= 4 && hasWord(restLow, baseN.toLowerCase())) ||
        (dispN.length >= 4 && hasWord(restLow, dispN.toLowerCase())) ||
        (coreN.length >= 4 && !baseCityLows.has(coreN.toLowerCase()) && hasWord(restLow, coreN.toLowerCase())) ||
        (wantAirport && st.s && st.s[3] === 'pln')
      ) {
        placeSet.add(baseN);
        if (dispN && dispN !== baseN) placeSet.add(dispN);
      }
    }
    for (const x of D.XFER[dayKey] || []) {
      const xn = String(x.n || '').trim();
      const xCore = xn.split(/\s*[(:·]/)[0].trim();
      if (
        (xn.length >= 4 && hasWord(plainLow, xn.toLowerCase())) ||
        (xCore.length >= 5 && !baseCityLows.has(xCore.toLowerCase()) && hasWord(restLow, xCore.toLowerCase()))
      ) {
        placeSet.add(xn);
      }
    }
    for (const v of D.VIEWPOINTS[dayKey] || []) {
      const vn = String(v.n || '').trim();
      const vCore = vn.split(/\s*[(:·]/)[0].trim();
      if (
        (vn.length >= 4 && hasWord(restLow, vn.toLowerCase(), true)) ||
        (vCore.length >= 4 && !baseCityLows.has(vCore.toLowerCase()) && hasWord(restLow, vCore.toLowerCase(), true))
      ) {
        placeSet.add(vn);
      }
    }
  }
  const isMvd = Boolean(dayKey && D.MVD && D.MVD.has(dayKey) && bi > 0);
  if (isMvd) {
    if (
      prevObj &&
      ((prevBase && restLow.includes(prevBase.toLowerCase())) ||
        mentionsHotelName(plainLow, prevObj) ||
        HOTEL_CHECKOUT_RE.test(plainLow) ||
        (rowIdx === 0 && HOTEL_LEAVE_RE.test(plainLow) && !HOTEL_CHECKIN_RE.test(plainLow)))
    ) {
      addBasePlaceTargets(placeSet, bi - 1);
    }
    if (
      curObj &&
      ((curBase && restLow.includes(curBase.toLowerCase())) ||
        mentionsHotelName(plainLow, curObj) ||
        HOTEL_CHECKIN_RE.test(plainLow) ||
        ((rowIdx < 0 || rowIdx >= 2) && HOTEL_BASE_RE.test(plainLow) && !HOTEL_CHECKOUT_RE.test(plainLow)))
    ) {
      addBasePlaceTargets(placeSet, bi);
    }
  } else {
    if (
      curObj &&
      ((curBase && restLow.includes(curBase.toLowerCase())) ||
        mentionsHotelName(plainLow, curObj) ||
        HOTEL_BASE_RE.test(plainLow) ||
        (rowIdx === 0 && !placeSet.size && HOTEL_LEAVE_RE.test(plainLow)))
    ) {
      addBasePlaceTargets(placeSet, bi);
    }
    if (prevObj && ((prevBase && restLow.includes(prevBase.toLowerCase())) || mentionsHotelName(plainLow, prevObj))) {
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
  const metaHtml = durTag
    ? `<div class="sr-meta"><span class="sr-leg">${svgI(modeIco, '')}${escH(durTag)}</span>${nowPill}</div>`
    : '';
  const headIco = r[2] && !durTag ? `<i class="cr">${svgI(modeIco, '')}</i>` : '';
  const subHtml = noteCh.html ? `<div class="sr-sub">${noteCh.html}</div>` : '';
  let vtChipsHtml = '';
  if (isVaultUnlocked() && dayKey) {
    const tripId = (S.TRIP && S.TRIP.id) || 'eurotour';
    const matchedItems = findScheduleItems(tripId, dayKey, plain);
    if (matchedItems.length) {
      vtChipsHtml = `<div class="vt-chips-row">${matchedItems
        .map(
          it =>
            `<button type="button" class="vt-chip" data-vault-open="${escAttr(it.id)}">${svgI('tkt', '')}${escH(it.chip || it.title)}</button>`
        )
        .join('')}</div>`;
    }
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

function sDay(bi, d, { hideHead = false } = {}) {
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
  const am = [...(d.am || []), ...(br ? [br] : []), ...ice];

  let hdHtml = '';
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
    hdHtml = `<div class="sdh sdh-day-bar"><div class="sd-wxbar">${wxIco}<div class="sd-wxbar-t">${wxTemp ? `<b>${escH(wxTemp)}</b>` : ''}${wxDesc ? `<small>${escH(wxDesc)}</small>` : ''}</div></div>${barRight}</div>`;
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
  if (Array.isArray(d.cn)) {
    for (const cn of d.cn) {
      if (!Array.isArray(cn) || cn.length < 4) continue;
      const slot = Math.trunc(Number(cn[0]));
      if (!Number.isFinite(slot)) continue;
      if (!cnBySlot.has(slot)) cnBySlot.set(slot, []);
      cnBySlot.get(slot).push(cn);
    }
  }
  const stlParts = [];
  const preCn = cnBySlot.get(-1);
  if (preCn) preCn.forEach(cn => stlParts.push(sConn(cn)));
  d.r.forEach((r, ri) => {
    stlParts.push(sRow(r, bi, ri === nowRow(d.d), d.d, ri, d.r.length));
    const postCn = cnBySlot.get(ri);
    if (postCn) postCn.forEach(cn => stlParts.push(sConn(cn)));
  });
  const amHtml = am.length
    ? `<div class="tmr am">${svgI('srise', '')}<div><b>Утром</b>${am.map(t => `<span>${lnk(t)}</span>`).join('')}</div></div>`
    : '';
  const infoInner = hideHead ? amHtml : amHtml + wxNoteHtml;
  const infoHtml = infoInner ? `<div class="sd-info">${infoInner}</div>` : '';
  return `<div class="sd${d.d === TODAY ? ' today' : ''}" data-d="${d.d}">${hdHtml}<div class="sd-bd">${infoHtml}<div class="stl">${stlParts.join('')}</div>${d.n ? `<div class="sn"><b>Важно</b><span>${lnk(d.n)}</span></div>` : ''}${D.MVD.has(d.d) ? chkIn(b, bi) : ''}${d.tm ? `<div class="tmr">${svgI('moon', '')}<div><b>На завтра</b>${d.tm.map(t => `<span>${lnk(t)}</span>`).join('')}</div></div>` : ''}</div></div>`;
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
      .replace(/\s*·\s*(?:(?:пасс|CMN)\s+)?(?:€|CHF|₺)\s*[\d.,–-]+(?:\s*(?:онлайн|зима|опц\.?))?\s*$/i, '')
      .replace(/\s*·\s*[\d.,–-]+\s*(?:TL|TRY|Ft)\s*$/i, '')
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
const LEAD_BOOKED_RE =
  /^(?:[✅✓]\s*)?(?:забронирован[оа]?|заброн\.?|оплачен[оа]?|куплен[оа]?)\s*(?:\([^)]*\)|[:·–-]\s*|\d\d:\d\d(?:[–-]\d\d:\d\d)?\s*(?:·\s*)?)*/i;
const normUrl = u => String(u || '').trim().replace(/\/+$/, '').toLowerCase();
const fmtChipLabel = s =>
  String(s || '')
    .trim()
    .replace(/^[✓✅]\s*бесплатно\s*\(([^)]+)\)$/i, '✓ Вкл. ($1)')
    .replace(/\s*\/\s*2\b/g, ' на двоих')
    .replace(/^в\s+пассе\s+/i, 'Пасс ');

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

function mountWalletFilterBar(sbd, publicBkHtml, { animate = true } = {}) {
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
  _openFltRaf = requestAnimationFrame(() => {
    _openFltRaf = 0;
    const flt = $('#sheet > .pl-flt.vw-flt');
    if (!flt || !flt.isConnected) return;
    syncFilterInd(flt, false);
    const activeChip = flt.querySelector('.pl-fchip.on');
    if (activeChip && flt.scrollWidth > flt.clientWidth + 1 && typeof activeChip.scrollIntoView === 'function') {
      activeChip.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'auto' });
    }
  });
}

function applyPlacesFilter(sbd, cat, { animateInd = true } = {}) {
  if (!sbd) return;
  const cards = [...sbd.querySelectorAll('.pl[data-fcat]')];
  let next = cat || 'all';
  if (next !== 'all' && !cards.some(el => el.dataset.fcat === next)) {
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
    syncFilterInd(flt, animateInd);
  }

  for (const el of cards) {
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
}

function mountPlacesFilterBar(sbd, { animate = true } = {}) {
  if (!sbd || S.SGUIDE || S.stab !== 'pl') {
    clearPlacesFilterBar();
    _plFilter = 'all';
    return;
  }
  const cards = sbd.querySelectorAll('.pl[data-fcat]');
  const counts = { loc: 0, food: 0, cof: 0, vp: 0 };
  for (const el of cards) {
    const c = el.dataset.fcat;
    if (Object.prototype.hasOwnProperty.call(counts, c)) counts[c]++;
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
  const total = cards.length;
  const sig = `${total}|${nonEmpty.map(([id]) => `${id}:${counts[id]}`).join(',')}`;
  const existing = $('#sheet > .pl-flt');
  if (existing && !animate && existing.dataset.sig === sig) {
    applyPlacesFilter(sbd, _plFilter, { animateInd: false });
    return;
  }
  clearPlacesFilterBar();
  const items = [
    ['all', 'Все', '', total, ''],
    ...nonEmpty.map(([id, label, ico, ariaTitle]) => [id, label, ico, counts[id], ariaTitle || ''])
  ];
  const chipsHtml = items
    .map(([id, label, ico, cnt, ariaTitle], idx) => {
      const active = _plFilter === id;
      const icoHtml = ico ? svgI(ico, '') : '';
      const extra = ariaTitle ? ` aria-label="${escAttr(ariaTitle)}" title="${escAttr(ariaTitle)}"` : '';
      return `<button type="button" class="pl-fchip${active ? ' on' : ''}" data-pflt="${id}" style="--fd:${idx * 38}ms" aria-pressed="${active ? 'true' : 'false'}"${extra}>${icoHtml}<span>${label}</span><i class="pl-fcnt">${cnt}</i></button>`;
    })
    .join('');
  sbd.insertAdjacentHTML(
    'beforebegin',
    `<div class="pl-flt${animate ? ' is-in' : ''}" data-sig="${escAttr(sig)}" role="toolbar" aria-label="Фильтр мест">${chipsHtml}<span class="pl-flt-ind" aria-hidden="true"></span></div>`
  );
  applyPlacesFilter(sbd, _plFilter, { animateInd: false });
  _openFltRaf = requestAnimationFrame(() => {
    _openFltRaf = 0;
    syncFilterInd($('#sheet > .pl-flt'), false);
  });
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
  let chipTxt = '';
  if (tk) {
    const p = String(tk.p || '').trim();
    const isF = (!!tk.f && isFreeVal(p)) || isFreeVal(p);
    if (!isF) {
      const lbl = fmtChipLabel(shortBadge(p, 22));
      if (lbl && !isFreeVal(lbl)) {
        chipTxt = lbl;
        const isOk = BOOKED_CHIP_RE.test(lbl);
        const isPass = !isOk && /^пасс\b/i.test(lbl);
        chip = `<span class="pl-tkt${isOk ? ' is-ok' : isPass ? ' pl-tkt-pass' : ''}">${escH(lbl)}</span>`;
      }
    }
  } else if (isFood && D.PRICE[s[0]]) {
    const prStr = String(D.PRICE[s[0]]);
    const fm = prStr.match(/^((?:~|≈)?(?:(?:€|CHF|₺)\s*[\d.,–-]+|[\d.,–-]+\s*(?:₺|TL|TRY)))/i);
    if (fm) {
      const forTwo = /(?:на\s+двоих|\/\s*2\b)/i.test(prStr);
      chipTxt = fm[1].trim() + (forTwo ? ' на двоих' : '');
      chip = `<span class="pl-tkt">${escH(chipTxt)}</span>`;
    }
  }
  const hasBookedChip = BOOKED_CHIP_RE.test(chipTxt);
  let desc = String(shortOf(s) || '').trim();
  if (hasBookedChip && LEAD_BOOKED_RE.test(desc)) {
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
  if (rawK && hasBookedChip) {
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
    descHtml || chip ? `<div class="pl-body"><div class="pl-row-b">${descHtml}${chip}</div></div>` : '';
  return `<div class="pl${isFood ? ' is-food' : ''}" data-fcat="${placeFilterCat(s[3])}" data-j="${j}"${bi != null ? ` data-b="${bi}"` : ''}><div class="pl-top"><div class="pic">${svgI(s[3], '')}</div><div class="pl-hd-t"><h4>${escH(nm(s[0]))}</h4>${subHtml}</div>${dockHtml}</div>${bodyHtml}</div>`;
}

function withKinds(rows, i, opts = {}) {
  let pk = null;
  return rows
    .map(r => {
      const k = kindOf(r.s[0], i);
      const lab = k !== pk ? `<div class="kd kd-${k}">${kLabel(k, i)}</div>` : '';
      pk = k;
      return lab + plRow(r.s, r.j, r.bi, opts);
    })
    .join('');
}

function baseList(i) {
  const b = D.B[i];
  const seen = new Set();
  const rows = [];
  b.all.forEach((s, j) => {
    if (seen.has(s[0]) || !ownB(s, i)) return;
    seen.add(s[0]);
    rows.push({ s, j, bi: i, c: chron(s) });
  });
  rows.sort((a, c) => a.c[0] - c.c[0] || a.c[1] - c.c[1]);
  let h = '';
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
    h += `<div class="grp">${t}</div>` + withKinds(g, i, { hideDate: Boolean(k) });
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
  return h;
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
  if (!sh || !sbd || !sh.classList.contains('on') || !S.SGUIDE || S.GTAB !== 'chk') return;
  if (_ckPending.size > 0) {
    updateChecklistSyncPill();
    return;
  }
  const card = sbd.querySelector('.ck-card');
  const prevScroll = sbd.scrollTop;
  if (card) card.innerHTML = renderChecklistInnerHtml();
  else sbd.innerHTML = renderChecklistHtml();
  sbd.scrollTop = prevScroll;
}

function renderChecklistInnerHtml() {
  const st = chkState();
  const list = D.CHECKLIST || [];
  const todo = [];
  const done = [];
  for (const row of list) {
    if (isChkDone(row, st)) done.push(row);
    else todo.push(row);
  }
  const pct = list.length ? Math.round((done.length / list.length) * 100) : 0;
  const rowHtml = (x, isDone) =>
    `<label class="ckr${isDone ? ' ck-dn' : ''}" data-ck="${escAttr(x[0])}"><input type="checkbox"${isDone ? ' checked' : ''}><span class="ckb">${svgI('ok', '')}</span><span class="ckt"><span class="ckp">${escH(x[1])}</span><span class="ck-tx">${lnk(x[2])}</span></span></label>`;
  const todoHtml = todo.length ? `<div class="hm-tbl ck-grp">${todo.map(x => rowHtml(x, false)).join('')}</div>` : '';
  const doneHtml = done.length
    ? `<div class="hm-tbl ck-done-box"><button type="button" class="ck-acc-btn" data-ck-done-tog="1" aria-expanded="${_ckDoneOpen ? 'true' : 'false'}">${svgI('ok', '')}<span class="ck-acc-lbl">Выполнено · ${done.length}</span>${CHEV_DOWN_SVG}</button><div class="ck-acc-body${_ckDoneOpen ? ' on' : ''}"><div class="ck-acc-clip">${done.map(x => rowHtml(x, true)).join('')}</div></div></div>`
    : '';
  const syncPill = renderSyncPillHtml();
  return `<div class="sdh ck-hero"><div class="ck-htop"><div class="sdd">${svgI('chk', '')}</div><div class="sdt"><h4>Список дел перед поездкой</h4><small class="ck-sub">Осталось ${todo.length} · выполнено ${done.length} из ${list.length}</small></div><span class="ckbar-r">${syncPill}</span></div><div class="ck-pbar"><i style="width:${pct}%"></i></div></div><div class="sd-bd">${todoHtml}${doneHtml}</div>`;
}

function renderChecklistHtml() {
  return `<div class="sd ck-card">${renderChecklistInnerHtml()}</div>`;
}

export function renderGuide(opts = {}) {
  cancelChecklistAnims();
  const hadWalletFlt = Boolean($('#sheet > .pl-flt.vw-flt'));
  clearPlacesFilterBar();
  const sheet = $('#sheet');
  if (sheet) sheet.dataset.stab = 'guide';
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.g === S.GTAB));
  const wantAnim = opts.animateInd !== undefined ? Boolean(opts.animateInd) : Boolean(sheet && sheet.classList.contains('on'));
  syncTabsInd(wantAnim);
  let h = '';
  let walletPublicBk = null;
  if (S.GTAB === 'chk') {
    h = renderChecklistHtml();
  } else if (S.GTAB === 'ref') {
    h = D.GUIDE_SECS.map(
      g =>
        `<div class="sd"><div class="sdh"><div class="sdd">${svgI(g.ic, '')}</div><div class="sdt"><h4>${g.t}</h4></div></div><div class="sd-bd"><div class="ref-tbl">${g.rows.map(r => `<div class="ref-row"><b>${r[0]}</b><span>${lnk(r[1])}</span></div>`).join('')}</div></div></div>`
    ).join('');
  } else {
    const isEuro = !S.TRIP || S.TRIP.id === 'eurotour';
    const bkSub = isEuro ? '⏳ включая рестораны и виньетки' : '⏳ рестораны и билеты';
    const publicBkHtml = `<div class="sd"><div class="sdh"><div class="sdd">${svgI('lnk', '')}</div><div class="sdt"><h4>Все брони и слоты</h4><small>${bkSub}</small></div></div><div class="sd-bd"><div class="ref-tbl">${D.BK.map(x => `<div class="ref-row"><b>${x[0]}</b><span>${lnk(x[1])}</span></div>`).join('')}</div></div></div>`;
    if (isVaultUnlocked()) {
      walletPublicBk = publicBkHtml;
      _lastWalletPublicBk = publicBkHtml;
      h = renderWalletHtml({ pendingBkHtml: publicBkHtml, externalFilters: true });
    } else {
      _lastWalletPublicBk = '';
      h = publicBkHtml;
    }
  }
  const sbd = $('#sbody');
  if (sbd) {
    sbd.innerHTML = h;
    if (walletPublicBk !== null) {
      bindWalletEvents(sbd, { pendingBkHtml: walletPublicBk, externalFilters: true });
      mountWalletFilterBar(sbd, walletPublicBk, { animate: !hadWalletFlt });
    }
    sbd.scrollTop = 0;
    animateSheetBody();
  }
}

export async function openGuide(t = 'chk', opts = {}) {
  const sheet = $('#sheet');
  if (!sheet) return;
  const originSnap = (opts && opts.originSnap) || snapshotOrigin(opts && opts.originEl);
  if (isMorphClosing(sheet)) {
    cancelMorph(sheet);
    sheet.classList.remove('on');
  }
  const wasOpen = sheet.classList.contains('on');
  if (opts && Object.prototype.hasOwnProperty.call(opts, 'closeOriginEl')) {
    _sheetOriginEl = opts.closeOriginEl || null;
  } else if (!wasOpen || (opts && opts.originEl)) {
    _sheetOriginEl = (opts && opts.originEl) || null;
  }
  cancelSheetFoldAnim();
  cancelChecklistAnims();
  clearPlacesFilterBar();
  resetSheetFilters();
  _plFilterCtx = '';
  restoreSheetStrip();
  hideMobileSchedulePill();
  _mobileSchReturn = null;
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

  const wantMorph = !wasOpen && Boolean(originSnap) && !RM();
  if (wantMorph) sheet.style.transition = 'none';
  sheet.classList.add('on');
  document.body.classList.add('sheet-open');
  sheet.setAttribute('aria-hidden', 'false');
  syncTabsInd(false);
  _openTabsRaf = requestAnimationFrame(() => {
    _openTabsRaf = 0;
    syncTabsInd(false);
  });

  if (!D.guideLoaded) {
    const sbd = $('#sbody');
    if (sbd) sbd.innerHTML = '<div class="grp">Загрузка справочника…</div>';
    if (wantMorph) morphOpenEl(sheet, originSnap, { duration: 320 });
    try {
      await ensureGuide(S.TRIP);
    } catch (e) {
      if (seq === _sheetSeq && tripSeq === getTripSeq() && sbd) {
        sbd.innerHTML = '<div class="grp">Не удалось загрузить справочник — проверьте сеть</div>';
      }
      return;
    }
    if (seq !== _sheetSeq || tripSeq !== getTripSeq()) return;
    renderGuide({ animateInd: false });
    if (S.GTAB === 'chk') pullChecklistSync();
    return;
  }
  renderGuide({ animateInd: false });
  if (wantMorph) morphOpenEl(sheet, originSnap, { duration: 320 });
  if (S.GTAB === 'chk') pullChecklistSync();
}

export function renderTab(opts = {}) {
  const b = D.B[S.sb];
  if (!b) return;
  const plCtx = `${(S.TRIP && S.TRIP.id) || ''}|${S.sb}|${S.SDAY || ''}|${S.SLEG || 0}`;
  const ctxChanged = plCtx !== _plFilterCtx;
  if (ctxChanged) {
    _plFilterCtx = plCtx;
    if (!opts || !opts.keepFilter) _plFilter = 'all';
  }
  const sheet = $('#sheet');
  if (sheet) sheet.dataset.stab = S.SGUIDE ? 'guide' : S.stab;
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === S.stab));
  const wantAnim = opts.animateInd !== undefined ? Boolean(opts.animateInd) : Boolean(sheet && sheet.classList.contains('on'));
  syncTabsInd(wantAnim);
  let h = '';
  if (S.SDAY) {
    const dd = b.days.find(x => x.d === S.SDAY);
    if (S.stab === 'pl') {
      const seen = new Set();
      const st = stopsOf(S.SDAY).filter(s => s.s && !seen.has(s.n) && seen.add(s.n));
      h =
        (st.length
          ? withKinds(
              st.map(s => ({ s: s.s, j: s.si, bi: s.bi })),
              D.DAYPLAN[S.SDAY].b,
              { hideDate: true }
            )
          : '<div class="grp">В этот день мест нет</div>') + vpSection([S.SDAY]);
    } else if (S.stab === 'days' && dd) {
      h = sDay(S.sb, dd, { hideHead: true });
    }
  }
  if (S.SDAY && S.stab !== 'home') {
    // already rendered above
  } else if (S.stab === 'pl') {
    if (S.SLEG === 1) {
      h =
        (b.en.length
          ? b.en
              .map((s, j) => [s, j])
              .sort((x, y) => byC(x[0], y[0]))
              .map(([s, j]) => plRow(s, j, null, { hideDate: true }))
              .join('')
          : '<div class="grp">Остановок по пути нет</div>') + vpSection([b.days[0].d]);
    } else {
      h += baseList(S.sb) + vpSection(b.days.map(d => d.d));
    }
  } else if (S.stab === 'days') {
    h = b.days.map(d => sDay(S.sb, d)).join('');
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
  if (S.stab === 'days') h += bkBlock(S.SDAY ? [S.SDAY] : b.days.map(d => d.d));
  if (S.stab === 'days' && !S.SDAY) h += srcLinks(S.sb);

  const sbd = $('#sbody');
  if (sbd) {
    const hadFlt = Boolean($('#sheet > .pl-flt'));
    sbd.innerHTML = h;
    if (!S.SGUIDE && S.stab === 'pl') {
      mountPlacesFilterBar(sbd, { animate: !hadFlt || ctxChanged });
    } else {
      clearPlacesFilterBar();
    }
    const restoreScroll = opts && Number.isFinite(opts.scrollTop) ? opts.scrollTop : null;
    if (restoreScroll != null) {
      sbd.scrollTop = restoreScroll;
      requestAnimationFrame(() => {
        if (sbd && sbd.isConnected) sbd.scrollTop = restoreScroll;
      });
    } else {
      sbd.scrollTop = 0;
      const t = $('#sbody .today');
      if (t) sbd.scrollTop = Math.max(0, t.offsetTop);
    }
    animateSheetBody();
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
  const originSnap = (opts && opts.originSnap) || snapshotOrigin(opts && opts.originEl);
  if (isMorphClosing(sheet)) {
    cancelMorph(sheet);
    sheet.classList.remove('on');
  }
  const wasOpen = sheet.classList.contains('on');
  if (opts && Object.prototype.hasOwnProperty.call(opts, 'closeOriginEl')) {
    _sheetOriginEl = opts.closeOriginEl || null;
  } else if (!wasOpen || (opts && opts.originEl)) {
    _sheetOriginEl = (opts && opts.originEl) || null;
  }
  const keepFilter = Boolean(opts && opts.keepFilter);
  cancelSheetFoldAnim();
  cancelChecklistAnims();
  clearPlacesFilterBar();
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
  stopScheduleSync({ silent: true });
  const seq = ++_sheetSeq;
  const tripSeq = getTripSeq();
  S.SGUIDE = false;
  setSheetTabs('base');
  S.sb = i;
  S.stab = tab;
  S.SDAY = dk || null;
  const cc = ctB(i);
  setCtry(cc);
  sheet.dataset.ctry = cc;
  if (!dk) applyBaseStripHighlight(i);
  else restoreSheetStrip();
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
        ? `<div class="num">${S.SDAY.split('.')[0]}</div><div><div class="nm">${dd.t}</div><div class="sub">${ddSub}</div></div>`
        : `<div class="num">${isSingleBase() ? svgI('bed', '') : i + 1}</div><div><div class="nm">${b.n}</div><div class="sub">${b.dt} · ${b.ni} ${nw(b.ni)} · ${b.w}</div></div>`) +
    `<button class="x" id="shx" aria-label="Закрыть">${svgI('x', '')}</button>`;
  $('#shx').onclick = () => closeSheet();

  const wantMorph = !wasOpen && Boolean(originSnap) && !RM();
  if (wantMorph) sheet.style.transition = 'none';
  sheet.classList.add('on');
  document.body.classList.add('sheet-open');
  sheet.setAttribute('aria-hidden', 'false');
  syncTabsInd(false);
  _openTabsRaf = requestAnimationFrame(() => {
    _openTabsRaf = 0;
    syncTabsInd(false);
  });

  if (!D.placesExtraLoaded || !D.guideLoaded || !D.viewpointsLoaded) {
    const sbd = $('#sbody');
    if (sbd) sbd.innerHTML = '<div class="grp">Загрузка…</div>';
    if (wantMorph) morphOpenEl(sheet, originSnap, { duration: 320 });
    const results = await Promise.allSettled([
      ensurePlacesExtra(S.TRIP),
      ensureGuide(S.TRIP),
      ensureViewpoints(S.TRIP)
    ]);
    if (seq !== _sheetSeq || tripSeq !== getTripSeq()) return;
    if (results.every(r => r.status === 'rejected')) {
      showToast('Часть данных не загрузилась — проверьте сеть', 3500);
    }
    renderTab({ ...opts, animateInd: false });
    return;
  }
  renderTab({ ...opts, animateInd: false });
  if (wantMorph) morphOpenEl(sheet, originSnap, { duration: 320 });
}

export function closeSheet(opts = {}) {
  const keepSchedule = Boolean(opts && opts.keepSchedule);
  const keepFilter = Boolean(opts && (opts.keepFilter || opts._fromFold));
  const instant = Boolean(opts && opts.instant);
  const fromFold = Boolean(opts && opts._fromFold);
  const fromDrag = Boolean(opts && opts.fromDrag);
  const sheet = $('#sheet');

  if (sheet && isMorphClosing(sheet) && !instant && !fromFold && !fromDrag) {
    return;
  }

  const foldAnim = fromFold ? _sheetFoldAnim : null;
  if (fromFold) {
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
  cancelChecklistAnims();
  cancelTabsIndRafs();
  clearActivePlaceCard();
  if (!keepFilter) {
    resetSheetFilters();
    _plFilterCtx = '';
  }
  restoreSheetStrip();
  if (!keepSchedule) {
    hideMobileSchedulePill();
    _mobileSchReturn = null;
    stopScheduleSync({ silent: true });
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
  const wasVisible = Boolean(sheet && sheet.classList.contains('on'));
  const origin = _sheetOriginEl;
  if (!fromFold) _sheetOriginEl = null;

  document.body.classList.remove('sheet-open');
  S.SGUIDE = false;
  if (!sheet) {
    clearPlacesFilterBar();
    return;
  }
  if (instant) {
    clearPlacesFilterBar();
    delete sheet.dataset.stab;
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

  if (!wasVisible || RM() || fromDrag) {
    clearPlacesFilterBar();
    delete sheet.dataset.stab;
    sheet.style.transition = '';
    clearSheetFoldStyles(sheet);
    sheet.classList.remove('on');
    sheet.setAttribute('aria-hidden', 'true');
    return;
  }

  morphCloseEl(
    sheet,
    origin,
    () => {
      clearPlacesFilterBar();
      delete sheet.dataset.stab;
      sheet.classList.remove('on');
      sheet.setAttribute('aria-hidden', 'true');
    },
    { duration: 230, fallbackDuration: 200 }
  );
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

  if (guideBtn) guideBtn.onclick = () => openGuide('chk', { originEl: guideBtn });

  if (!_schEventsBound) {
    _schEventsBound = true;
    window.addEventListener('eurotour:schedule-cleared', handleExternalScheduleCleared);
    window.addEventListener('eurotour:pop-closed', clearActivePlaceCard);
    window.addEventListener(
      'resize',
      () => {
        const sh = $('#sheet');
        if (!sh || !sh.classList.contains('on')) return;
        syncTabsInd(false);
        syncFilterInd($('#sheet > .pl-flt'), false);
      },
      { passive: true }
    );
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        const sh = $('#sheet');
        if (!sh || !sh.classList.contains('on')) return;
        syncTabsInd(false);
        syncFilterInd($('#sheet > .pl-flt'), false);
      });
    }
    const backGo = $('#schBackGo');
    const backX = $('#schBackX');
    if (backGo) {
      backGo.onclick = () => {
        const ctx = _mobileSchReturn;
        const pill = $('#schBack');
        const originSnap = snapshotOrigin(pill);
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
          plFilter: ctx.plFilter,
          originEl: pill,
          originSnap,
          closeOriginEl: ctx.sheetOriginEl || null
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
      if (S.SGUIDE && x.dataset.g) {
        if (x.dataset.g === S.GTAB) return;
        resetSheetFilters();
        S.GTAB = x.dataset.g;
        renderGuide();
        if (S.GTAB === 'chk') pullChecklistSync();
      } else if (x.dataset.t) {
        if (x.dataset.t === S.stab) return;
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
        lock = e.target && e.target.closest && e.target.closest('.pl-flt') ? 'flt' : null;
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
          resetSheetFilters();
          S.GTAB = GTABS[k];
          renderGuide();
          if (S.GTAB === 'chk') pullChecklistSync();
        } else {
          if (S.SLEG === 1) return;
          const T = S.SDAY ? TABS.slice(0, 2) : TABS;
          const k = T.indexOf(S.stab) + (dx < 0 ? 1 : -1);
          if (k < 0 || k >= T.length) return;
          resetSheetFilters();
          clearActivePlaceCard();
          S.stab = T[k];
          renderTab();
        }
        sbd.animate(
          [
            { transform: `translateX(${dx < 0 ? 40 : -40}px)`, opacity: 0.3 },
            { transform: 'none', opacity: 1 }
          ],
          { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }
        );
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
        const fltEl = e.target && e.target.closest ? e.target.closest('.pl-flt') : null;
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
          cancelMorph(sheet);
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
            cancelMorph(sheet);
            sheet.style.transition = 'none';
          } else {
            return;
          }
        }
        dyv = Math.max(0, t.clientY - sy);
        sheet.style.transform = `translateY(${dyv}px)`;
        if (drag === 3 && e.cancelable) e.preventDefault();
      },
      { passive: false }
    );
    sheet.addEventListener(
      'touchend',
      () => {
        if (drag !== 1 && drag !== 3) {
          drag = 0;
          return;
        }
        drag = 0;
        sheet.style.transition = '';
        if (dyv > 90) closeSheet({ fromDrag: true });
        else sheet.style.transform = '';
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
      const fltBtn = e.target.closest('.pl-fchip[data-pflt]');
      if (fltBtn) {
        e.stopPropagation();
        applyPlacesFilter(sbd, fltBtn.dataset.pflt, { animateInd: true });
        if (sbd.scrollTop > 0) sbd.scrollTop = 0;
        return;
      }
      const wfltBtn = e.target.closest('.pl-fchip[data-wflt]');
      if (wfltBtn) {
        e.stopPropagation();
        const flt = wfltBtn.closest('.pl-flt');
        const nextId = wfltBtn.dataset.wflt;
        const applied = applyWalletFilter(sbd, nextId, _lastWalletPublicBk);
        const activeId = typeof applied === 'string' && applied ? applied : nextId;
        if (flt) {
          flt.querySelectorAll('.pl-fchip[data-wflt]').forEach(btn => {
            const isOn = btn.dataset.wflt === activeId;
            btn.classList.toggle('on', isOn);
            btn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
          });
          syncFilterInd(flt, true);
        }
        if (typeof wfltBtn.scrollIntoView === 'function') {
          wfltBtn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: RM() ? 'auto' : 'smooth' });
        }
        if (sbd.scrollTop > 0) sbd.scrollTop = 0;
      }
    });

    sbd.onclick = e => {
      const vo = e.target.closest('[data-vault-open]');
      if (vo && !e.target.closest('.vw-root')) {
        e.stopPropagation();
        openTicketViewer(vo.dataset.vaultOpen, vo);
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
        triggerSyncNow();
        return;
      }
      const doneTog = e.target.closest('[data-ck-done-tog]');
      if (doneTog) {
        e.stopPropagation();
        _ckDoneOpen = !_ckDoneOpen;
        doneTog.setAttribute('aria-expanded', _ckDoneOpen ? 'true' : 'false');
        const box = doneTog.closest('.ck-done-box');
        const accBody = box && box.querySelector('.ck-acc-body');
        if (accBody) accBody.classList.toggle('on', _ckDoneOpen);
        return;
      }
      const ck = e.target.closest('[data-ck]');
      if (ck) {
        if (e.target.closest('a')) return;
        e.preventDefault();
        const id = ck.dataset.ck;
        if (_ckPending.has(id)) return;
        const row = (D.CHECKLIST || []).find(x => x[0] === id);
        const defaultDone = Boolean(row && row[3]);
        const on = !ck.classList.contains('ck-dn');
        setChk(id, on, defaultDone);
        const card = ck.closest('.ck-card');
        if (RM()) {
          const prevScroll = sbd.scrollTop;
          if (card) card.innerHTML = renderChecklistInnerHtml();
          else sbd.innerHTML = renderChecklistHtml();
          sbd.scrollTop = prevScroll;
          return;
        }
        _ckPending.add(id);
        ck.style.pointerEvents = 'none';
        ck.classList.toggle('ck-dn', on);
        ck.classList.add('ck-pop');
        const inp = ck.querySelector('input');
        if (inp) inp.checked = on;
        const stNow = chkState();
        const list = D.CHECKLIST || [];
        let doneCnt = 0;
        for (const r of list) if (isChkDone(r, stNow)) doneCnt++;
        const todoCnt = list.length - doneCnt;
        const pct = list.length ? Math.round((doneCnt / list.length) * 100) : 0;
        if (card) {
          const subEl = card.querySelector('.ck-sub');
          if (subEl) subEl.textContent = `Осталось ${todoCnt} · выполнено ${doneCnt} из ${list.length}`;
          const barFill = card.querySelector('.ck-pbar > i');
          if (barFill) barFill.style.width = `${pct}%`;
          const accLbl = card.querySelector('.ck-acc-lbl');
          if (accLbl) accLbl.textContent = `Выполнено · ${doneCnt}`;
        }
        schedCkTimer(() => {
          if (!ck.isConnected) return;
          const h = ck.offsetHeight;
          ck.style.height = `${h}px`;
          ck.style.overflow = 'hidden';
          ck.classList.add('ck-out');
        }, 280);
        schedCkTimer(() => {
          if (!ck.isConnected) return;
          ck.classList.add('ck-collapse');
          ck.style.height = '0px';
        }, 460);
        schedCkTimer(() => {
          _ckPending.delete(id);
          if (_ckPending.size > 0) return;
          const sh = $('#sheet');
          if (!sh || !sh.classList.contains('on') || !S.SGUIDE || S.GTAB !== 'chk') return;
          const curCard = sbd.querySelector('.ck-card');
          const prevScroll = sbd.scrollTop;
          if (curCard) curCard.innerHTML = renderChecklistInnerHtml();
          else sbd.innerHTML = renderChecklistHtml();
          sbd.scrollTop = prevScroll;
        }, 680);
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
        if (_sheetFoldAnim) return;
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
          sheetOriginEl: _sheetOriginEl,
          cc
        };
        _mobileSchReturn = ctx;
        collapseSheetToSchedulePill(ctx);
        _sheetPopTimer = setTimeout(() => {
          _sheetPopTimer = null;
          showPop({ vp: 1, v: it.v, d: it.d, ll: it.v.ll, n: it.v.n, keepZoom: true });
        }, RM() ? 0 : 120);
        return;
      }
      const r = e.target.closest('.pl,.pc');
      if (r) {
        const j = +r.dataset.j;
        const pb = r.dataset.b != null ? +r.dataset.b : S.sb;
        clearTimeout(_sheetPopTimer);
        _sheetPopTimer = null;
        if (WIDE()) {
          if (r.classList.contains('pl')) setActivePlaceCard(r);
          showPop(pb, j, { keepZoom: true });
          return;
        }
        if (r.classList.contains('pl')) {
          if (_sheetFoldAnim) return;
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
            sheetOriginEl: _sheetOriginEl,
            cc
          };
          _mobileSchReturn = ctx;
          collapseSheetToSchedulePill(ctx);
          _sheetPopTimer = setTimeout(() => {
            _sheetPopTimer = null;
            showPop(pb, j, { keepZoom: true });
          }, RM() ? 0 : 120);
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
      const srHit = e.target.closest('.sr.sr-i, .sr-cpill, .chk[data-sp]');
      const srEl = srHit && srHit.classList.contains('sr-cpill') ? srHit.closest('.sr-conn.sr-i') : srHit;
      if (srEl && !S.SGUIDE && S.stab === 'days') {
        if (WIDE()) {
          if (_schPinnedEl === srEl) {
            const payload = extractScheduleRowPayload(srEl);
            clearScheduleRowClasses();
            _schJustUnpinnedEl = srEl;
            clearScheduleHighlight({ silent: true });
            if (payload && S.DAY && payload.dayKey === S.DAY) restoreViewBounds(payload.dayKey);
          } else {
            _schJustUnpinnedEl = null;
            activateScheduleRow(srEl, { pan: true, wave: true, pin: true });
          }
        } else {
          const payload = extractScheduleRowPayload(srEl);
          const hasDayRoute = Boolean(S.DAY && payload && payload.dayKey === S.DAY);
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
            sheetOriginEl: _sheetOriginEl,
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
        const srHit = e.target && e.target.closest ? e.target.closest('.sr.sr-i, .sr-cpill, .chk[data-sp]') : null;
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
        resetSheetFilters();
        S.GTAB = GTABS[k];
        renderGuide();
        if (S.GTAB === 'chk') pullChecklistSync();
      } else {
        if (S.SLEG === 1) return;
        const T = S.SDAY ? TABS.slice(0, 2) : TABS;
        const k = T.indexOf(S.stab) + d;
        if (k < 0 || k >= T.length) return;
        resetSheetFilters();
        clearActivePlaceCard();
        S.stab = T[k];
        renderTab();
      }
      sbd.animate(
        [
          { transform: `translateX(${d > 0 ? 40 : -40}px)`, opacity: 0.3 },
          { transform: 'none', opacity: 1 }
        ],
        { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }
      );
    });
  }
}
