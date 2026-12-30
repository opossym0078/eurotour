// Eurotour · Day strip, overview/base/day/leg cards & card-level navigation

import {
  S,
  $,
  WIDE,
  RM,
  TD0,
  iso,
  dtf,
  isPast,
  escH,
  escAttr,
  animateEl,
  setCtry
} from './state.js';
import { svgI } from './icons.js';
import { hv, sunset, rtPts, dayPts } from './geo.js';
import {
  D,
  isSingleBase,
  ctB,
  shortN,
  nw,
  monShort,
  legB,
  stopsOf,
  WALK_DAY_KM,
  WALK_DAY_UP,
  byC,
  getTripCore
} from './data.js';
import { fmtD, WIc, normWxCode, paintWx } from './weather.js';
import {
  layout,
  fly,
  render,
  renderDay,
  renderEndLeg,
  hidePop,
  closePop,
  closeBookingPopover,
  restoreViewBounds,
  countryOverviewBounds
} from './map.js';
import { openSheet, openGuide, closeSheet, nowLine, wSwipe } from './ui-sheet.js';
import { updOff } from './offline.js';
import { elevMarkup, mountElevCharts, cleanupElevCharts } from './elev-chart.js';
import { isVaultUnlocked } from './vault.js';

const dur = r => {
  const m = Math.max(15, Math.round((r.min || (r.km * 60) / 45) / 15) * 15);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h ? `${h} ч${mm ? ' ' + mm + ' мин' : ''}` : `${mm} мин`;
};

const durS = r => {
  const m = Math.max(15, Math.round((r.min || (r.km * 60) / 45) / 15) * 15);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h ? `${h}ч${mm ? ' ' + mm : ''}` : `${mm}м`;
};

export const CI = (c, tripId = null) => {
  const tid = tripId || (S.TRIP && S.TRIP.id) || '';
  const exact = S.CARD.findIndex(x => x.c === c && (!x.tripId || !tid || x.tripId === tid));
  return exact >= 0 ? exact : S.CARD.findIndex(x => x.c === c);
};

let _railTripHandler = null;
let _railDockRaf = 0;
let _railSwitchBusy = false;
let _dayBrowseBridge = null;
let _lastMobDockH = null;
let _lastMobFrontH = null;

// ═══ Unified Desktop (>= 760px) & Mobile (< 760px) Card-to-Tab Morph State ═══
const DM_TAB_VISIBLE_H = 30;
const DM_TAB_INACTIVE_DROP = 5;
const DM_TAB_TUCK = 8;
const DM_TAB_H = DM_TAB_VISIBLE_H + DM_TAB_TUCK;
const DM_BELOW_TABS_Y = DM_TAB_VISIBLE_H;
const MM_TAB_VISIBLE_H = 29;
const MM_TAB_INACTIVE_DROP = 5;
const MM_TAB_TUCK = 8;
const MM_TAB_H = MM_TAB_VISIBLE_H + MM_TAB_TUCK;
const DM_TAB_OVERLAP_DESK = 9;
const DM_TAB_OVERLAP_MOB = 7.5;
const DM_TAB_ROW_SCALE = 0.955;
const DM_CARD_GAP = 10;
const DM_FALLBACK_H = 236;
const DM_DESK_DRAG_PX = 230;
const DM_MOB_DRAG_PX = 250;
const DM_WHEEL_PX = 235;
const DM_WHEEL_SETTLE_MS = 115;
const DM_WHEEL_OMEGA = 30;

// Variant 2: Two-stage Apple Wallet depth-stack base card folding
const DM_RETREAT_SCALE = 0.958;
const DM_ARRIVE_SCALE = 0.966;
const DM_RETREAT_OP = 0.92;

// Refined Preset C spring parameters for book-page base switching
const SP_W_ACT = 16.5;
const SP_Z_ACT = 0.98;
const SP_W_NEB = 15.2;
const SP_Z_NEB = 0.78;
const SP_W_ROT = 17.0;
const SP_Z_ROT = 0.88;
const SP_MAX_TILT = 1.0;
const SP_MIN_OVERLAP = 5.5;

let _dmActive = false;
let _dmWide = WIDE();
let _dmUnified = false;
let _dmSplit = 0;
let _dmTripId = '';
let _dmCards = [];
let _dmFullH = [];
let _dmRailW = 0;
let _dmRailH = 0;
let _dmMeasureKey = '';
let _dmP = 0;
let _dmTargetP = 0;
let _dmAnimRaf = 0;
let _dmDayBase = null;
let _dmDayTripId = '';
let _dmFromDayBase = null;
let _dmDayOpenStartC = null;
let _dmClosingDayBase = null;
let _dmClosingTargetIdx = null;
let _dmClosingDayTripId = '';
let _dmClosingDayFrontH = 0;
let _dmDayCloseTimer = null;
let _dmBaseBlendFrom = null;
let _dmBaseBlendTo = null;
let _dmBaseBlendU = 1;
let _dmBaseBlendRaf = 0;
let _dmTabSpring = null;
let _dmDayFrontH = 0;
let _dmDayPopMix = 0;
let _dmDayPopTargetMix = 0;
let _dmDayPopH = 0;
let _dmDayPopTargetH = 0;
let _dmDayPopRaf = 0;
let _dmDayFullH = 0;
let _dmDaySubH = 16;
let _dmDayNmFs = 17;
let _dmDayFrontEls = null;
let _dmTextCtx = null;
let _dmPopBase = null;
let _dmClosingPopBase = null;
let _dmPopTripId = '';
let _dmWasPopOpen = false;
let _dmLastPopH = 0;
let _dmPopGlideTimer = null;
let _dmTopH = 0;
let _dmTopEl = null;
let _dmTopTx = '';
let _dmTopOp = '';
let _dmTopPe = '';
let _dmTopPreviewTrip = '';
let _dmTopGhostEl = null;
let _dmTopGhostKey = '';
let _dmTopGhostTx = '';
let _dmTopGhostVis = false;
let _dmDeskTopTrip = '';
let _dmTopTbTimer = null;
let _dmBarH = 0;
let _dmBarMode = '';
let _dmBarTx = '';
let _dmBarOp = '';
let _dmBarPe = '';
let _dmBarEl = null;
let _dmPopEl = null;
let _dmLowestBottomRel = 0;
let _dmFrontShowTimer = null;
let _dmFrontRemoveTimer = null;
let _dmFocusSeq = 0;
let _dmFocusTimer = null;
let _dmFocusRaf = 0;
let _dmWheelActive = false;
let _dmWheelTarget = 0;
let _dmWheelVel = 0;
let _dmWheelRaf = 0;
let _dmWheelLastFrame = 0;
let _dmWheelSettleTimer = null;
let _dmWheelDir = 0;
let _dmWheelLastEvtTs = 0;
let _dmWheelPrevAbs = 0;
let _dmWheelPeak = 0;
let _dmWheelDecayStreak = 0;
let _dmWheelCoastLocked = false;
let _dmWheelCoastFloor = Infinity;
let _dmDragActive = false;
let _dmDragRaf = 0;
let _dmDragPendingP = 0;
let _dmSuppressClickUntil = 0;
let _dmFontsHooked = false;
let _sheetCardSyncTimer = null;
let _sheetCardSyncTarget = null;

function cancelSheetCardSync() {
  if (_sheetCardSyncTimer) {
    clearTimeout(_sheetCardSyncTimer);
    _sheetCardSyncTimer = null;
  }
  _sheetCardSyncTarget = null;
}

function flushSheetCardSync() {
  if (!_sheetCardSyncTarget) return;
  const { c, tripId } = _sheetCardSyncTarget;
  cancelSheetCardSync();
  if (!S.DAY && !S.LEGM && S.cur === c && curTripId() === tripId) {
    toCard(c, false);
  }
}

function scheduleSheetCardSync(c, tripId) {
  cancelSheetCardSync();
  _sheetCardSyncTarget = { c, tripId };
  if (RM() || !WIDE()) {
    flushSheetCardSync();
    return;
  }
  _sheetCardSyncTimer = setTimeout(flushSheetCardSync, 240);
}

const dmClamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dmLerp = (a, b, t) => a + (b - a) * t;
const dmSmooth = t => {
  const x = dmClamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const dmEaseOutCubic = t => {
  const x = dmClamp(t, 0, 1);
  return 1 - (1 - x) * (1 - x) * (1 - x);
};
const dmEaseOutQuart = t => {
  const x = 1 - dmClamp(t, 0, 1);
  return 1 - x * x * x * x;
};
const dmEaseInOutCubic = t => {
  const x = dmClamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const dmRiseEase = t => {
  const x = dmClamp(t, 0, 1);
  return 0.15 * x + 0.85 * dmEaseOutCubic(x);
};

const CAT_OV_GRADS = {
  eurotour: {
    stops: [
      ['0%', 'var(--c-fr)'],
      ['25%', 'var(--c-ch)'],
      ['50%', 'var(--c-at)'],
      ['75%', 'var(--c-it)'],
      ['100%', 'var(--c-hu)']
    ],
    css: 'linear-gradient(90deg, var(--c-fr) 0%, var(--c-ch) 25%, var(--c-at) 50%, var(--c-it) 75%, var(--c-hu) 100%)'
  },
  istanbul: {
    stops: [
      ['0%', 'var(--c-tr)'],
      ['50%', 'var(--c-it)'],
      ['100%', 'var(--c-fr)']
    ],
    css: 'linear-gradient(90deg, var(--c-tr) 0%, var(--c-it) 50%, var(--c-fr) 100%)'
  }
};

function catStarSvg(tripId, scope = 'cat') {
  const cfg = CAT_OV_GRADS[tripId] || CAT_OV_GRADS.eurotour;
  const gid = `ctStarGrad-${tripId === 'istanbul' ? 'ist' : 'eu'}-${scope}`;
  const stopsHtml = cfg.stops.map(([o, c]) => `<stop offset="${o}" style="stop-color:${c}"/>`).join('');
  return `<svg class="ct-star-ic" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="${gid}" x1="0%" y1="0%" x2="100%" y2="100%">${stopsHtml}</linearGradient></defs><path fill="url(#${gid})" d="M12 2.4l2.92 5.92 6.53.95-4.72 4.6 1.11 6.5L12 17.3l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.4z"/></svg>`;
}

function makeCardState() {
  return {
    hidden: false,
    fullClean: false,
    hdClean: true,
    tabDone: false,
    tx: '',
    tOrg: '',
    dockVar: '',
    w: '',
    h: '',
    br: '',
    z: '',
    op: '',
    vis: '',
    pe: '',
    isTab: false,
    isDocking: false,
    tabWing: '',
    tabSh: '',
    isFront: false,
    isCurBase: false,
    isOffscreen: false,
    titled: '',
    bodyDisp: '',
    bodyOp: '',
    bodyPe: '',
    subDisp: '',
    subOp: '',
    subMh: '',
    subMt: '',
    subOv: '',
    ntsDisp: '',
    ntsOp: '',
    txtMode: '',
    txtOp: '',
    hdPad: '',
    hdH: '',
    hdMh: '',
    hdGap: '',
    hdBb: '',
    hdJc: '',
    badgeDisp: '',
    badgeOp: '',
    badgeSz: '',
    badgeBr: '',
    badgeFs: '',
    offOp: '',
    offPe: '',
    starOp: '',
    starIcSz: '',
    nmFs: '',
    nmTxt: ''
  };
}

function getCachedTop() {
  if (!_dmTopEl || !_dmTopEl.isConnected) _dmTopEl = $('#top');
  return _dmTopEl;
}

function getCachedBar() {
  if (!_dmBarEl || !_dmBarEl.isConnected) _dmBarEl = $('#euroInlineBar');
  return _dmBarEl;
}

function getCachedPop() {
  if (!_dmPopEl || !_dmPopEl.isConnected) _dmPopEl = $('#pop');
  return _dmPopEl;
}

function readTopInnerH() {
  if (_dmTopH > 40) return _dmTopH;
  const topEl = getCachedTop();
  if (topEl) {
    const h = Math.ceil(topEl.offsetHeight);
    if (h > 40) _dmTopH = h;
  }
  return _dmTopH || 88;
}

function readBarH() {
  if (_dmBarH > 40) return _dmBarH;
  const bar = getCachedBar();
  if (bar) {
    const h = Math.ceil(bar.offsetHeight);
    if (h > 40) _dmBarH = h;
  }
  return _dmBarH || readTopInnerH();
}

function isUnifiedRail() {
  return hasUnifiedRail();
}

function isUnifiedDesk() {
  return WIDE() && hasUnifiedRail();
}

function tripBaseOffset(tripId = curTripId()) {
  return _dmUnified && tripId === 'eurotour' ? _dmSplit : 0;
}

function unifiedPFor(tripId, c) {
  return tripBaseOffset(tripId) + Math.max(0, c || 0);
}

function decodeUnifiedP(pInt) {
  const n = _dmCards.length;
  if (!n) return { tripId: curTripId(), c: 0 };
  const idx = dmClamp(Math.round(pInt), 0, n - 1);
  const r = _dmCards[idx];
  if (r) return { tripId: r.tripId || curTripId(), c: r.c };
  if (_dmUnified) {
    return idx < _dmSplit
      ? { tripId: 'istanbul', c: idx }
      : { tripId: 'eurotour', c: idx - _dmSplit };
  }
  return { tripId: _dmTripId || curTripId(), c: idx };
}

function buildStripMarkup(trip, core, activeC = 0, { ghost = false } = {}) {
  if (!core) return '';
  const bArr = core.B || [];
  const single = !!(trip && trip.singleBase);
  const ti = ghost ? ' tabindex="-1"' : '';
  if (single && bArr.length) {
    const b0 = bArr[0];
    return (b0.days || [])
      .map(
        (d, idx) =>
          `<div class="sg on${d.d === TD0 ? ' has-now' : ''}" style="--n:1" data-i="${idx + 1}" data-d="${d.d}"><button class="dy${isPast(d.d) ? ' past' : ''}${d.d === TD0 ? ' now' : ''}"${ti} data-d="${d.d}" style="--g:${coreDayGrad(core, d.d)}" aria-label="${d.d} · ${escH(d.t)}"></button><small>${d.d.split('.')[0]}</small></div>`
      )
      .join('');
  }
  return bArr
    .map(
      (b, i) =>
        `<div class="sg${activeC === 0 || i === activeC - 1 ? ' on' : ''}${b.days.some(d => d.d === TD0) ? ' has-now' : ''}" style="--n:${b.days.length}" data-i="${i + 1}">${b.days
          .map(
            d =>
              `<button class="dy${isPast(d.d) ? ' past' : ''}${d.d === TD0 ? ' now' : ''}"${ti} data-d="${d.d}" style="--g:${coreDayGrad(core, d.d)}" aria-label="${d.d} · ${escH(d.t)}"></button>`
          )
          .join('')}<small>${b.days[0].d.split('.')[0]}</small></div>`
    )
    .join('');
}

function renderStripForCore(trip, core, activeC = 0) {
  const strip = $('#strip');
  if (!strip || !core) return;
  strip.innerHTML = buildStripMarkup(trip, core, activeC);
}

function getOrCreateTopGhost() {
  if (_dmTopGhostEl && _dmTopGhostEl.isConnected) return _dmTopGhostEl;
  let el = $('#topGhost');
  if (!el) {
    const topEl = getCachedTop();
    if (!topEl || !topEl.parentNode) return null;
    el = document.createElement('header');
    el.id = 'topGhost';
    el.className = 'top-ghost';
    el.setAttribute('aria-hidden', 'true');
    el.hidden = true;
    topEl.insertAdjacentElement('afterend', el);
  }
  _dmTopGhostEl = el;
  return el;
}

function populateTopGhost(neighborId) {
  const el = getOrCreateTopGhost();
  if (!el) return null;
  const vUnlocked = isVaultUnlocked();
  const vpOn = !!S.VP_ON;
  const hasToday = !!(S.ACTIVE_TODAY_TRIP && S.ACTIVE_TODAY_KEY);
  const key = `${neighborId}|${vUnlocked ? 1 : 0}|${vpOn ? 1 : 0}|${hasToday ? 1 : 0}`;
  if (_dmTopGhostKey === key && el.childElementCount > 0) return el;
  const trip = (S.TRIPS || []).find(t => t.id === neighborId);
  const core = getTripCore(neighborId);
  if (!trip || !core) return null;
  const tLong = trip.titleLong || trip.titleShort || '';
  const tShort = trip.titleShort || tLong;
  const tMin = trip.titleMin || tShort;
  const dates = trip.dates || '';
  el.dataset.ctry = trip.cc || (neighborId === 'istanbul' ? 'tr' : 'fr');
  el.classList.toggle('has-today', hasToday);
  const stripHtml = buildStripMarkup(trip, core, 0, { ghost: true });
  el.innerHTML =
    `<div class="trip-hd"><div class="tg-h1"><span class="ht"><i class="h-long">${escH(tLong)}</i><i class="h-short">${escH(tShort)}</i><i class="h-min">${escH(tMin)}</i></span><span>${escH(dates)}</span></div></div>` +
    `<div class="tb">` +
    `<button class="btn btn-secondary btn-icon tg-vault${vUnlocked ? ' unlocked' : ''}" type="button" tabindex="-1">${svgI(vUnlocked ? 'unlock' : 'lock')}</button>` +
    `<button class="btn btn-secondary btn-icon tg-theme" type="button" tabindex="-1"><svg class="ic th-m" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg><svg class="ic th-s" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m-7.07-2.93 1.41-1.41m11.32-11.32 1.41-1.41M2 12h2m16 0h2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41"/></svg></button>` +
    `<button class="btn btn-secondary btn-icon tg-vp${vpOn ? ' on' : ''}" type="button" tabindex="-1"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg></button>` +
    `<button class="btn btn-secondary btn-icon" type="button" tabindex="-1"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg></button>` +
    `<button class="tg-today" type="button" tabindex="-1"${hasToday ? '' : ' hidden'}>Сегодня</button>` +
    `</div>` +
    `<div class="ib-strip top-ghost-strip">${stripHtml}</div>`;
  _dmTopGhostKey = key;
  return el;
}

function hideMobileTopGhost({ resetTop = false } = {}) {
  const ghost = _dmTopGhostEl && _dmTopGhostEl.isConnected ? _dmTopGhostEl : $('#topGhost');
  if (ghost) {
    if (_dmTopGhostVis || !ghost.hidden) {
      _dmTopGhostVis = false;
      ghost.hidden = true;
    }
    if (_dmTopGhostTx !== '' || ghost.style.transform) {
      _dmTopGhostTx = '';
      ghost.style.transform = '';
    }
  }
  if (resetTop) {
    const topEl = getCachedTop();
    if (topEl && (_dmTopTx !== '' || topEl.style.transform)) {
      _dmTopTx = '';
      topEl.style.transform = '';
    }
  }
}

function applyMobileTopGlide(rawU) {
  const topEl = getCachedTop();
  if (!topEl) return;
  const curId = curTripId();
  const u = dmClamp(rawU, 0, 1);
  const settledOnCurrent =
    (curId === 'istanbul' && u <= 0.001) || (curId === 'eurotour' && u >= 0.999);
  if (settledOnCurrent) {
    hideMobileTopGhost({ resetTop: true });
    return;
  }
  const neighborId = curId === 'istanbul' ? 'eurotour' : 'istanbul';
  const ghost = populateTopGhost(neighborId);
  const topStride = Math.max(innerWidth || 0, (topEl.offsetWidth || 360) + 20);
  const istTx = `translate3d(${(-u * topStride).toFixed(1)}px,0,0)`;
  const euroTx = `translate3d(${((1 - u) * topStride).toFixed(1)}px,0,0)`;
  const topTx = curId === 'istanbul' ? istTx : euroTx;
  const ghostTx = curId === 'istanbul' ? euroTx : istTx;

  if (_dmTopTx !== topTx) {
    _dmTopTx = topTx;
    topEl.style.transform = topTx;
  }
  if (_dmTopOp !== '') {
    _dmTopOp = '';
    topEl.style.opacity = '';
  }
  if (_dmTopPe !== '') {
    _dmTopPe = '';
    topEl.style.pointerEvents = '';
  }
  if (ghost) {
    if (!_dmTopGhostVis || ghost.hidden) {
      _dmTopGhostVis = true;
      ghost.hidden = false;
    }
    if (_dmTopGhostTx !== ghostTx) {
      _dmTopGhostTx = ghostTx;
      ghost.style.transform = ghostTx;
    }
  }
}

function clearTopTbReveal() {
  if (_dmTopTbTimer) {
    clearTimeout(_dmTopTbTimer);
    _dmTopTbTimer = null;
  }
  const topEl = getCachedTop();
  if (topEl) topEl.classList.remove('tb-reveal');
}

function triggerTopTbReveal() {
  if (RM()) return;
  const topEl = getCachedTop();
  if (!topEl) return;
  if (_dmTopTbTimer) {
    clearTimeout(_dmTopTbTimer);
    _dmTopTbTimer = null;
  }
  topEl.classList.remove('tb-reveal');
  topEl.classList.add('tb-reveal');
  _dmTopTbTimer = setTimeout(() => {
    _dmTopTbTimer = null;
    if (topEl && topEl.isConnected) topEl.classList.remove('tb-reveal');
  }, 260);
}

function syncTopHeaderPreview(wantTripId) {
  const topEl = getCachedTop();
  if (!topEl) return;
  const realTripId = curTripId();
  if (!wantTripId || wantTripId === realTripId) {
    if (!_dmTopPreviewTrip) return;
    _dmTopPreviewTrip = '';
    topEl.removeAttribute('data-ctry');
    const realTrip = S.TRIP || (S.TRIPS || []).find(t => t.id === realTripId);
    if (realTrip) {
      const hLong = topEl.querySelector('h1 .h-long');
      const hShort = topEl.querySelector('h1 .h-short');
      const hMin = topEl.querySelector('h1 .h-min');
      const hDates = topEl.querySelector('h1 > span:not(.ht)');
      if (hLong) hLong.textContent = realTrip.titleLong || realTrip.titleShort || '';
      if (hShort) hShort.textContent = realTrip.titleShort || realTrip.titleLong || '';
      if (hMin) hMin.textContent = realTrip.titleMin || realTrip.titleShort || '';
      if (hDates) hDates.textContent = realTrip.dates || '';
    }
    initStrip();
    if (isSingleBase()) {
      document.querySelectorAll('#strip .sg').forEach(e => e.classList.add('on'));
    } else {
      document
        .querySelectorAll('#strip .sg')
        .forEach((e, j) => e.classList.toggle('on', S.cur === 0 || j === S.cur - 1));
    }
    markStrip();
    return;
  }
  if (_dmTopPreviewTrip === wantTripId) return;
  const trip = (S.TRIPS || []).find(t => t.id === wantTripId);
  const core = getTripCore(wantTripId);
  if (!trip || !core) return;
  _dmTopPreviewTrip = wantTripId;
  topEl.dataset.ctry = trip.cc || (wantTripId === 'istanbul' ? 'tr' : 'fr');
  const hLong = topEl.querySelector('h1 .h-long');
  const hShort = topEl.querySelector('h1 .h-short');
  const hMin = topEl.querySelector('h1 .h-min');
  const hDates = topEl.querySelector('h1 > span:not(.ht)');
  if (hLong) hLong.textContent = trip.titleLong || trip.titleShort || '';
  if (hShort) hShort.textContent = trip.titleShort || trip.titleLong || '';
  if (hMin) hMin.textContent = trip.titleMin || trip.titleShort || '';
  if (hDates) hDates.textContent = trip.dates || '';
  renderStripForCore(trip, core, 0);
}

function applyTopDockStyle(dockU, topInnerH) {
  const topEl = getCachedTop();
  if (!topEl) return;
  if (dockU <= 0.001) {
    if (_dmTopTx !== '') {
      _dmTopTx = '';
      topEl.style.transform = '';
    }
    if (_dmTopOp !== '') {
      _dmTopOp = '';
      topEl.style.opacity = '';
    }
    if (_dmTopPe !== '') {
      _dmTopPe = '';
      topEl.style.pointerEvents = '';
    }
    return;
  }
  const topY = -(topInnerH + 14) * dockU;
  const topOp = dmClamp(1 - dmSmooth(dockU * 1.15), 0, 1);
  const tx = `translate3d(0,${topY.toFixed(1)}px,0)`;
  const op = topOp <= 0.001 ? '0' : topOp >= 0.999 ? '1' : topOp.toFixed(3);
  const pe = dockU > 0.45 ? 'none' : '';
  if (_dmTopTx !== tx) {
    _dmTopTx = tx;
    topEl.style.transform = tx;
  }
  if (_dmTopOp !== op) {
    _dmTopOp = op;
    topEl.style.opacity = op;
  }
  if (_dmTopPe !== pe) {
    _dmTopPe = pe;
    topEl.style.pointerEvents = pe;
  }
}

function resetTopDockTransform({ restorePreview = true } = {}) {
  const topEl = getCachedTop();
  if (topEl) {
    if (_dmTopTx !== '' || topEl.style.transform) {
      _dmTopTx = '';
      topEl.style.transform = '';
    }
    if (_dmTopOp !== '' || topEl.style.opacity) {
      _dmTopOp = '';
      topEl.style.opacity = '';
    }
    if (_dmTopPe !== '' || topEl.style.pointerEvents) {
      _dmTopPe = '';
      topEl.style.pointerEvents = '';
    }
  }
  hideMobileTopGhost({ resetTop: false });
  if (restorePreview && _dmTopPreviewTrip) syncTopHeaderPreview('');
}

function cancelWheelScrub({ clearCoast = false } = {}) {
  _dmWheelActive = false;
  _dmWheelVel = 0;
  if (_dmWheelRaf) {
    cancelAnimationFrame(_dmWheelRaf);
    _dmWheelRaf = 0;
  }
  if (_dmWheelSettleTimer) {
    clearTimeout(_dmWheelSettleTimer);
    _dmWheelSettleTimer = null;
  }
  if (clearCoast) {
    _dmWheelDir = 0;
    _dmWheelPeak = 0;
    _dmWheelPrevAbs = 0;
    _dmWheelDecayStreak = 0;
    _dmWheelCoastLocked = false;
    _dmWheelCoastFloor = Infinity;
  }
}

function cancelDragScrub() {
  _dmDragActive = false;
  if (_dmDragRaf) {
    cancelAnimationFrame(_dmDragRaf);
    _dmDragRaf = 0;
  }
}

function activeTripCardCount(tripId = curTripId()) {
  if (_dmUnified) {
    return tripId === 'eurotour' ? _dmCards.length - _dmSplit : _dmSplit;
  }
  return _dmCards.length;
}

function cancelBaseBlend() {
  if (_dmBaseBlendRaf) {
    cancelAnimationFrame(_dmBaseBlendRaf);
    _dmBaseBlendRaf = 0;
  }
  _dmBaseBlendFrom = null;
  _dmBaseBlendTo = null;
  _dmBaseBlendU = 1;
  _dmTabSpring = null;
}

function stepSpring1D(val, vel, target, omega, zeta, dt) {
  const acc = -omega * omega * (val - target) - 2 * zeta * omega * vel;
  const nextVel = vel + acc * dt;
  const nextVal = val + nextVel * dt;
  return [nextVal, nextVel];
}

function startBaseBlend(fromBase, toBase, opts = {}) {
  const isMob = !WIDE();
  const tid = _dmDayTripId || curTripId();
  const offset = opts && opts.offset != null ? opts.offset : tripBaseOffset(tid);
  const count = opts && opts.count != null ? opts.count : activeTripCardCount(tid);
  if (fromBase === toBase || RM() || count <= 1) {
    cancelBaseBlend();
    return;
  }
  const railW = _dmRailW || 400;
  const rowScale = DM_TAB_ROW_SCALE;
  const insetX = railW * (1 - rowScale) * 0.5;
  const railStart = insetX;
  const railEnd = insetX + railW * rowScale;

  const candPrev = (opts && opts.prevSpring) || _dmTabSpring;
  const prevSpring =
    candPrev && candPrev.offset === offset && candPrev.count === count ? candPrev : null;
  if (_dmBaseBlendRaf) {
    cancelAnimationFrame(_dmBaseBlendRaf);
    _dmBaseBlendRaf = 0;
  }
  _dmBaseBlendFrom = fromBase;
  _dmBaseBlendTo = toBase;
  _dmBaseBlendU = 0;

  const tabs = new Array(count);
  const loSpan = fromBase != null && toBase != null ? Math.min(fromBase, toBase) : -1;
  const hiSpan = fromBase != null && toBase != null ? Math.max(fromBase, toBase) : -1;
  const wingFor = (idx, act) => (act == null || idx < act ? 'l' : idx === act ? 'act' : 'r');
  const slideFor = w => (w === 'l' ? -1 : w === 'r' ? 1 : 0);
  for (let i = 0; i < count; i++) {
    const endSlot = tabSlot(i, count, toBase, railW, isMob, offset, rowScale);
    const tx = insetX + endSlot.x * rowScale;
    const tw = endSlot.w * rowScale;
    const tlift = toBase != null && i === toBase ? 1 : 0;
    const isAct = toBase != null && i === toBase;
    const isPrev = fromBase != null && i === fromBase;
    const dist = toBase != null ? Math.abs(i - toBase) : 0;
    const distFromOld = fromBase != null ? Math.abs(i - fromBase) : 0;
    const isBetween = loSpan >= 0 && i > loSpan && i < hiSpan;
    const delayMs = isAct || isPrev ? 0 : Math.min(20, dist * 14);
    const startWing = prevSpring && prevSpring.tabs[i] ? prevSpring.tabs[i].curWing : wingFor(i, fromBase);
    const targetWing = wingFor(i, toBase);
    // Intermediate pages turn sequentially like flipping book pages from one wing to the opposite!
    const flipAtMs = isAct || isPrev ? 0 : isBetween ? distFromOld * 26 : 0;
    const startSlide = prevSpring && prevSpring.tabs[i] ? prevSpring.tabs[i].slide : slideFor(startWing);
    const targetSlide = slideFor(targetWing);
    if (prevSpring && prevSpring.tabs[i]) {
      const old = prevSpring.tabs[i];
      tabs[i] = {
        x: old.x,
        vx: old.vx,
        tx,
        w: old.w,
        vw: old.vw,
        tw,
        lift: old.lift,
        vlift: old.vlift,
        tlift,
        rot: isAct || isPrev ? 0 : old.rot,
        vrot: isAct || isPrev ? 0 : old.vrot,
        delayMs,
        flipAtMs,
        curWing: flipAtMs === 0 ? targetWing : startWing,
        targetWing,
        slide: startSlide,
        startSlide,
        targetSlide,
        isAct,
        isPrev
      };
    } else {
      const startSlot = tabSlot(i, count, fromBase, railW, isMob, offset, rowScale);
      tabs[i] = {
        x: insetX + startSlot.x * rowScale,
        vx: 0,
        tx,
        w: startSlot.w * rowScale,
        vw: 0,
        tw,
        lift: fromBase != null && i === fromBase ? 1 : 0,
        vlift: 0,
        tlift,
        rot: 0,
        vrot: 0,
        delayMs,
        flipAtMs,
        curWing: flipAtMs === 0 ? targetWing : startWing,
        targetWing,
        slide: startSlide,
        startSlide,
        targetSlide,
        isAct,
        isPrev
      };
    }
  }

  const startTs = performance.now();
  _dmTabSpring = {
    offset,
    count,
    fromBase,
    toBase,
    startTs,
    lastTs: startTs,
    railStart,
    railEnd,
    tabs
  };

  const tick = now => {
    const sp = _dmTabSpring;
    if (!sp) {
      _dmBaseBlendRaf = 0;
      return;
    }
    const elapsedMs = now - sp.startTs;
    const dt = Math.min(0.032, Math.max(0.001, (now - sp.lastTs) / 1000));
    sp.lastTs = now;
    const steps = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / steps;

    let allSettled = true;
    for (let i = 0; i < sp.tabs.length; i++) {
      const tb = sp.tabs[i];
      if (tb.curWing !== tb.targetWing && elapsedMs >= tb.flipAtMs) {
        tb.curWing = tb.targetWing;
      }
      const flipU = dmSmooth(dmClamp((elapsedMs - tb.flipAtMs) / 160, 0, 1));
      tb.slide = dmLerp(tb.startSlide, tb.targetSlide, flipU);
      if (elapsedMs < tb.delayMs || elapsedMs < tb.flipAtMs + 160) {
        allSettled = false;
      }
      if (elapsedMs < tb.delayMs) {
        continue;
      }
      const wPos = tb.isAct || tb.isPrev ? SP_W_ACT : SP_W_NEB;
      const zPos = tb.isAct || tb.isPrev ? SP_Z_ACT : SP_Z_NEB;
      for (let s = 0; s < steps; s++) {
        [tb.x, tb.vx] = stepSpring1D(tb.x, tb.vx, tb.tx, wPos, zPos, h);
        [tb.w, tb.vw] = stepSpring1D(tb.w, tb.vw, tb.tw, wPos, zPos, h);
        [tb.lift, tb.vlift] = stepSpring1D(tb.lift, tb.vlift, tb.tlift, SP_W_ACT, SP_Z_ACT, h);
        if (!tb.isAct && !tb.isPrev) {
          const targetRot = dmClamp(-tb.vx * 0.0018, -SP_MAX_TILT, SP_MAX_TILT);
          [tb.rot, tb.vrot] = stepSpring1D(tb.rot, tb.vrot, targetRot, SP_W_ROT, SP_Z_ROT, h);
          tb.rot = dmClamp(tb.rot, -SP_MAX_TILT, SP_MAX_TILT);
        } else {
          tb.rot = 0;
          tb.vrot = 0;
        }
      }
      tb.lift = dmClamp(tb.lift, 0, 1);
      if (
        Math.abs(tb.x - tb.tx) > 0.08 ||
        Math.abs(tb.vx) > 0.6 ||
        Math.abs(tb.w - tb.tw) > 0.08 ||
        Math.abs(tb.vw) > 0.6 ||
        Math.abs(tb.lift - tb.tlift) > 0.003 ||
        Math.abs(tb.vlift) > 0.02 ||
        Math.abs(tb.rot) > 0.02 ||
        Math.abs(tb.vrot) > 0.1
      ) {
        allSettled = false;
      }
    }

    // Continuous overlap clamping so book-page tabs NEVER tear open a dark gap mid-flight
    if (sp.tabs.length > 0) {
      if (sp.tabs[0].x > sp.railStart + 0.5) sp.tabs[0].x = sp.railStart + 0.5;
      for (let i = 1; i < sp.tabs.length; i++) {
        const prev = sp.tabs[i - 1];
        const cur = sp.tabs[i];
        const maxX = prev.x + prev.w - SP_MIN_OVERLAP;
        if (cur.x > maxX) cur.x = maxX;
      }
      const last = sp.tabs[sp.tabs.length - 1];
      if (last.x + last.w < sp.railEnd - 0.5) {
        last.w = sp.railEnd - last.x;
      }
    }

    if (allSettled || elapsedMs > 920) {
      _dmBaseBlendRaf = 0;
      _dmTabSpring = null;
      _dmBaseBlendFrom = null;
      _dmBaseBlendTo = null;
      _dmBaseBlendU = 1;
      if (!_dmAnimRaf) layoutCardMorph(_dmP);
    } else {
      if (!_dmAnimRaf) layoutCardMorph(_dmP);
      _dmBaseBlendRaf = requestAnimationFrame(tick);
    }
  };
  _dmBaseBlendRaf = requestAnimationFrame(tick);
}

function cancelAllMorphInput({ clearCoast = true } = {}) {
  if (_dmDayCloseTimer) {
    clearTimeout(_dmDayCloseTimer);
    _dmDayCloseTimer = null;
  }
  cancelBaseBlend();
  cancelPendingMorphFocus();
  cancelCardMorphAnim();
  cancelWheelScrub({ clearCoast });
  cancelDragScrub();
}

function cancelPendingMorphFocus() {
  ++_dmFocusSeq;
  if (_dmFocusTimer) {
    clearTimeout(_dmFocusTimer);
    _dmFocusTimer = null;
  }
  if (_dmFocusRaf) {
    cancelAnimationFrame(_dmFocusRaf);
    _dmFocusRaf = 0;
  }
}

function setCardCurClassOnly(targetC, tripId = curTripId()) {
  const isDay = Boolean(S.DAY || S.LEGM);
  for (let i = 0; i < _dmCards.length; i++) {
    const r = _dmCards[i];
    const want = !isDay && r.c === targetC && (!r.tripId || r.tripId === tripId);
    r.el.classList.toggle('cur', want);
  }
}

function clearAllCardsCurClass() {
  for (let i = 0; i < _dmCards.length; i++) {
    _dmCards[i].el.classList.remove('cur');
  }
}

function scheduleDeferredFocus(
  targetC,
  fSeq,
  tripId,
  { anim = true, preserveBridge = false, skipMapIfSame = false } = {}
) {
  if (_dmFocusTimer) {
    clearTimeout(_dmFocusTimer);
    _dmFocusTimer = null;
  }
  if (_dmFocusRaf) {
    cancelAnimationFrame(_dmFocusRaf);
    _dmFocusRaf = 0;
  }
  // Stage 1 (after landed frame paints): lightweight country + strip + --cardsH sync
  _dmFocusTimer = setTimeout(() => {
    _dmFocusTimer = null;
    if (fSeq !== _dmFocusSeq || S.DAY || S.LEGM || curTripId() !== tripId) return;
    const unchanged = skipMapIfSame && targetC === S.cur && !S.OV_CTRY && !S.LEG;
    if (!preserveBridge) _dayBrowseBridge = null;
    S.OV_CTRY = null;
    syncOvCtryPressed();
    S.FLY_ANIM = anim;
    S.cur = targetC;
    S.LEG = false;
    setCtry(
      targetC > 0
        ? ctB(Math.min(targetC - 1, Math.max(0, D.B.length - 1)))
        : (S.TRIP && S.TRIP.cc) || ctB(0) || 'fr'
    );
    if (S.POPLL && !unchanged) hidePop({ instant: true });
    if (isSingleBase()) {
      document.querySelectorAll('#strip .sg').forEach(e => e.classList.add('on'));
    } else {
      document.querySelectorAll('#strip .sg').forEach((e, j) => e.classList.toggle('on', targetC === 0 || j === targetC - 1));
    }
    syncInlineBar();
    setCardCurClassOnly(targetC, tripId);
    syncMobileLayoutVars();
    if (unchanged) return;

    // Stage 2 (after Stage 1 paints): marker rebuild + map glide so setCtry & render never stack
    _dmFocusRaf = requestAnimationFrame(() => {
      _dmFocusRaf = requestAnimationFrame(() => {
        _dmFocusRaf = 0;
        if (fSeq !== _dmFocusSeq || S.DAY || S.LEGM || curTripId() !== tripId) return;
        render(anim);
        const bb = boundsForCard(targetC, false);
        if (bb && bb.isValid()) fly(bb, 14, anim);
      });
    });
  }, 0);
}

function commitLandedP(
  targetP,
  fSeq,
  { anim = true, preserveBridge = false, skipMapIfSame = false } = {}
) {
  if (fSeq !== _dmFocusSeq || S.DAY || S.LEGM) return;
  const { tripId, c } = decodeUnifiedP(targetP);
  if (tripId !== curTripId()) {
    if (_railTripHandler && !_railSwitchBusy) {
      triggerRailTripSwitch(tripId, {
        targetC: c,
        keepUnifiedP: true,
        anim
      });
    }
    return;
  }
  resetTopDockTransform({ restorePreview: true });
  scheduleDeferredFocus(c, fSeq, tripId, { anim, preserveBridge, skipMapIfSame });
}

function clearClosingDayState() {
  if (!S.DAY && !S.LEGM) {
    _dmClosingDayBase = null;
    _dmClosingTargetIdx = null;
    _dmClosingDayTripId = '';
    _dmClosingDayFrontH = 0;
  }
}

function morphToCard(
  targetC,
  { anim = true, preserveBridge = false, keepClosingDay = false, onMorphDone = null } = {}
) {
  cancelSheetCardSync();
  closeBookingPopover();
  if (WIDE() && S.POPLL) hidePop();
  cancelAllMorphInput({ clearCoast: true });
  if (!keepClosingDay) clearClosingDayState();
  if (!document.body.classList.contains('pop-open')) {
    _dmPopBase = null;
    _dmClosingPopBase = null;
    _dmPopTripId = '';
  }
  const fSeq = _dmFocusSeq;
  const tripId = curTripId();
  if (!ensureCardMorphReady(false, tripId)) return;
  if (!preserveBridge) _dayBrowseBridge = null;
  S.OV_CTRY = null;
  S.cur = targetC;
  S.LEG = false;
  setCardCurClassOnly(targetC, tripId);

  const destP = unifiedPFor(tripId, targetC);
  const runInstant = !anim || RM();
  animateCardP(destP, {
    instant: runInstant,
    deferLayout: !runInstant,
    onDone: () => {
      if (onMorphDone) onMorphDone();
      if (runInstant) {
        if (fSeq === _dmFocusSeq && !S.DAY && !S.LEGM && curTripId() === tripId) {
          focus(targetC, anim, false);
        }
        return;
      }
      scheduleDeferredFocus(targetC, fSeq, tripId, { anim, preserveBridge });
    }
  });
}

export function morphToTripCard(
  tripId,
  targetC = 0,
  { anim = true, minDurMs = 560, preserveBridge = false } = {}
) {
  if (!tripId) return false;
  cancelSheetCardSync();
  closeBookingPopover();
  if (WIDE() && S.POPLL) hidePop();
  if (!isUnifiedRail()) {
    if (tripId === curTripId()) {
      morphToCard(targetC, { anim, preserveBridge });
      return true;
    }
    if (_railTripHandler && !_railSwitchBusy) {
      cancelAllMorphInput({ clearCoast: true });
      triggerRailTripSwitch(tripId, { targetC, anim });
      return true;
    }
    return false;
  }
  cancelAllMorphInput({ clearCoast: true });
  clearClosingDayState();
  const fSeq = _dmFocusSeq;
  const wasDay = Boolean(S.DAY || S.LEGM);
  const prevTrip = curTripId();
  if (wasDay) {
    S.DAY = null;
    S.lastDay = null;
    S.LEGM = null;
    markStrip();
    removeDayFront(true);
    _dmDayBase = null;
    _dmDayTripId = '';
    _dmFromDayBase = null;
    _dmDayOpenStartC = null;
    _dmClosingDayBase = null;
    _dmClosingTargetIdx = null;
    _dmClosingDayTripId = '';
    _dmClosingDayFrontH = 0;
    _dmPopBase = null;
    _dmClosingPopBase = null;
    _dmPopTripId = '';
    _dmWasPopOpen = false;
    document.body.classList.remove('cat-dock-pad', 'stack-day');
  }
  if (!ensureCardMorphReady(false, curTripId())) return false;
  if (!preserveBridge) _dayBrowseBridge = null;
  if (wasDay && !WIDE() && _dmUnified && prevTrip !== tripId) {
    _dmP = prevTrip === 'istanbul' ? _dmSplit - 1 : _dmSplit;
  }
  const destP = unifiedPFor(tripId, targetC);
  const dist = Math.abs(destP - _dmP);
  const runInstant = !anim || RM() || dist < 0.002;
  setCardCurClassOnly(targetC, tripId);
  const durMs = Math.min(960, Math.max(minDurMs, Math.round(340 + dist * 135)));
  animateCardP(destP, {
    instant: runInstant,
    durMs,
    ease: dmEaseInOutCubic,
    deferLayout: !runInstant,
    onDone: () => {
      if (fSeq !== _dmFocusSeq || S.DAY || S.LEGM) return;
      commitLandedP(destP, fSeq, { anim, preserveBridge });
    }
  });
  return true;
}

function setSt(el, prop, val, st, key) {
  if (st[key] !== val) {
    st[key] = val;
    el.style[prop] = val;
  }
}

function activeDayBaseIdx() {
  const bLen = Array.isArray(D.B) ? D.B.length : 0;
  if (bLen <= 0) return 1;
  let activeBaseC = 1;
  if (S.DAY && D.DAYPLAN && D.DAYPLAN[S.DAY]) {
    activeBaseC = D.DAYPLAN[S.DAY].b + 1;
  } else if (S.LEGM) {
    activeBaseC = Math.min(S.LEGM + 1, bLen);
  } else {
    activeBaseC = Math.max(1, Math.min(S.cur || 1, bLen));
  }
  return Math.max(1, Math.min(activeBaseC, bLen));
}

function measureTabFitW(shortName, isWide, isOv = false) {
  const text = String(shortName || '').trim();
  const font = '700 12px Onest, system-ui, sans-serif';
  let textW = text.length * 7.2;
  try {
    if (!_dmTextCtx) {
      const cv = document.createElement('canvas');
      _dmTextCtx = cv.getContext('2d');
    }
    if (_dmTextCtx) {
      _dmTextCtx.font = font;
      const m = _dmTextCtx.measureText(text);
      if (m && Number.isFinite(m.width) && m.width > 0) textW = m.width;
    }
  } catch (e) {}
  // Generous 15px desktop / 13px mobile horizontal padding + 2px buffer (borderless G1-A active tab, no digit badge!)
  // Overview tab keeps 14px star + 5px gap = +19px
  const padTotal = isWide ? 32 : 28;
  const raw = Math.ceil(textW + (isOv ? 19 : 0) + padTotal);
  return isWide ? dmClamp(raw, 68, 178) : dmClamp(raw, 62, 164);
}

function tabSlot(i, count, activeCurBaseIdx, railW, isMob = false, cardsOffset = 0, rowScale = DM_TAB_ROW_SCALE) {
  if (count <= 1) return { x: 0, w: railW };
  const sc = rowScale > 0.5 ? rowScale : DM_TAB_ROW_SCALE;
  const ovPx = isMob ? DM_TAB_OVERLAP_MOB : DM_TAB_OVERLAP_DESK;
  const ovPre = ovPx / sc;
  const effectiveW = railW + ovPre * (count - 1);
  const equalW = effectiveW / count;
  const fallbackW = isMob ? 112 : 118;
  const activeCard =
    activeCurBaseIdx != null && activeCurBaseIdx >= 0 && activeCurBaseIdx < count
      ? _dmCards[cardsOffset + activeCurBaseIdx]
      : null;
  const desiredActivePre =
    ((activeCard && activeCard.tabFitW ? activeCard.tabFitW : fallbackW) + 0.5) / sc;
  if (
    activeCurBaseIdx != null &&
    activeCurBaseIdx >= 0 &&
    activeCurBaseIdx < count &&
    equalW < desiredActivePre
  ) {
    const otherCount = count - 1;
    const minOtherPre = (isMob ? 24 : 26) / sc;
    const activeW = Math.min(effectiveW - otherCount * minOtherPre, desiredActivePre);
    const otherW = (effectiveW - activeW) / otherCount;
    if (i < activeCurBaseIdx) {
      return { x: i * (otherW - ovPre), w: otherW };
    }
    if (i === activeCurBaseIdx) {
      return { x: activeCurBaseIdx * (otherW - ovPre), w: activeW };
    }
    const rightIdx = i - activeCurBaseIdx - 1;
    return {
      x: activeCurBaseIdx * (otherW - ovPre) + (activeW - ovPre) + rightIdx * (otherW - ovPre),
      w: otherW
    };
  }
  return { x: i * (equalW - ovPre), w: equalW };
}

function blendedTabSlot(i, count, activeFallback, railW, isMob = false, cardsOffset = 0, rowScale = DM_TAB_ROW_SCALE) {
  if (!_dmTabSpring && _dmBaseBlendU < 0.999) {
    const a0 = _dmBaseBlendFrom != null && _dmBaseBlendFrom < count ? _dmBaseBlendFrom : null;
    const a1 = _dmBaseBlendTo != null && _dmBaseBlendTo < count ? _dmBaseBlendTo : null;
    if (a0 !== a1) {
      const s0 = tabSlot(i, count, a0, railW, isMob, cardsOffset, rowScale);
      const s1 = tabSlot(i, count, a1, railW, isMob, cardsOffset, rowScale);
      return { x: dmLerp(s0.x, s1.x, _dmBaseBlendU), w: dmLerp(s0.w, s1.w, _dmBaseBlendU) };
    }
  }
  return tabSlot(i, count, activeFallback, railW, isMob, cardsOffset, rowScale);
}

function cancelCardMorphAnim() {
  if (_dmAnimRaf) {
    cancelAnimationFrame(_dmAnimRaf);
    _dmAnimRaf = 0;
  }
}

function clearPopGlide() {
  if (_dmPopGlideTimer) {
    clearTimeout(_dmPopGlideTimer);
    _dmPopGlideTimer = null;
  }
  const cards = $('#cards');
  if (cards) cards.classList.remove('dm-pop-glide');
}

function startPopGlide(ms = 380) {
  if (RM() || WIDE()) return;
  const cards = $('#cards');
  if (!cards) return;
  if (_dmPopGlideTimer) clearTimeout(_dmPopGlideTimer);
  cards.classList.add('dm-pop-glide');
  _dmPopGlideTimer = setTimeout(() => {
    _dmPopGlideTimer = null;
    if (cards.isConnected) cards.classList.remove('dm-pop-glide');
  }, ms + 30);
}

function readMobilePopH() {
  const raw = parseFloat(document.documentElement.style.getPropertyValue('--popH'));
  if (raw > 40) return Math.round(raw);
  const popEl = $('#pop');
  if (popEl && popEl.classList.contains('on')) {
    const h = Math.round(popEl.getBoundingClientRect().height);
    if (h > 40) return h;
  }
  return _dmLastPopH || 200;
}

function clearCardMorphInline(el) {
  if (!el) return;
  el.classList.remove('dm-card', 'dm-tab', 'dm-docking', 'dm-wing-l', 'dm-wing-r', 'dm-sh-l', 'dm-sh-r', 'dm-front', 'dm-cur-base', 'dm-other-trip', 'dm-offscreen', 'dm-hidden');
  el.style.transform = '';
  el.style.transformOrigin = '';
  el.style.removeProperty('--dm-dock');
  el.style.width = '';
  el.style.height = '';
  el.style.borderRadius = '';
  el.style.zIndex = '';
  el.style.opacity = '';
  el.style.visibility = '';
  el.style.pointerEvents = '';
  if (el.dataset.dmTitled) {
    el.removeAttribute('title');
    delete el.dataset.dmTitled;
  }
  const isOv = el.classList.contains('ov-card');
  const hd = el.querySelector(isOv ? ':scope > .ov-hd' : ':scope > .chd');
  if (hd) {
    hd.style.padding = '';
    hd.style.height = '';
    hd.style.minHeight = '';
    hd.style.gap = '';
    hd.style.borderBottomColor = '';
    hd.style.justifyContent = '';
    const badge = isOv ? hd.querySelector('.ov-slot') : hd.querySelector('.num');
    if (badge) {
      badge.style.display = '';
      badge.style.opacity = '';
      badge.style.width = '';
      badge.style.height = '';
      badge.style.flexBasis = '';
      badge.style.borderRadius = '';
      badge.style.fontSize = '';
    }
    if (isOv) {
      const offBtn = hd.querySelector('.offb-ov');
      if (offBtn) {
        offBtn.style.opacity = '';
        offBtn.style.pointerEvents = '';
      }
      const starNum = hd.querySelector('.ov-star-num');
      if (starNum) {
        starNum.style.opacity = '';
        const starIc = starNum.querySelector('.ct-star-ic');
        if (starIc) {
          starIc.style.width = '';
          starIc.style.height = '';
        }
      }
    }
    const txt = isOv ? hd.querySelector('.ov-ttl') : hd.querySelector(':scope > div:not(.num):not(.nts)');
    if (txt) {
      txt.style.opacity = '';
      txt.style.maxWidth = '';
      txt.style.flex = '';
    }
    const nm = hd.querySelector('.nm');
    if (nm) {
      nm.style.fontSize = '';
      if (el.dataset.fullName && nm.textContent !== el.dataset.fullName) {
        nm.textContent = el.dataset.fullName;
      }
    }
    const sub = hd.querySelector('.sub');
    if (sub) {
      sub.style.display = '';
      sub.style.opacity = '';
      sub.style.maxHeight = '';
      sub.style.marginTop = '';
      sub.style.overflow = '';
    }
    const nts = hd.querySelector('.nts');
    if (nts) {
      nts.style.display = '';
      nts.style.opacity = '';
    }
  }
  const bd = el.querySelector(':scope > .cbd');
  if (bd) {
    bd.style.visibility = '';
    bd.style.opacity = '';
    bd.style.pointerEvents = '';
  }
}

function getDayFrontParts(front) {
  if (!front || !front.isConnected) {
    _dmDayFrontEls = null;
    return null;
  }
  if (_dmDayFrontEls && _dmDayFrontEls.front === front) return _dmDayFrontEls;
  const chd = front.querySelector(':scope > .chd');
  const num = chd ? chd.querySelector('.num') : null;
  const nm = chd ? chd.querySelector('.nm') : null;
  const sub = chd ? chd.querySelector('.sub') : null;
  const xBtn = chd ? chd.querySelector(':scope > .x') : null;
  const bdWrap = front.querySelector(':scope > .cbd-wrap');
  _dmDayFrontEls = { front, chd, num, nm, sub, xBtn, bdWrap };
  return _dmDayFrontEls;
}

function cacheDayFrontMetrics(front) {
  const parts = getDayFrontParts(front);
  if (!parts) return;
  const fh = Math.ceil(front.offsetHeight);
  if (fh > 80) {
    _dmDayFullH = fh;
    _dmDayFrontH = fh;
    S._frontCardH = fh;
  }
  if (parts.sub) {
    const sh = parts.sub.getBoundingClientRect().height;
    if (sh > 6) _dmDaySubH = Number(sh.toFixed(1));
  }
  if (parts.nm) {
    const fs = parseFloat(getComputedStyle(parts.nm).fontSize);
    if (fs > 12) _dmDayNmFs = Number(fs.toFixed(2));
  }
}

function clearDayPopMorphStyles(front = null) {
  const el = front || (_dmDayFrontEls && _dmDayFrontEls.front) || $('#cards > .dm-day-front');
  if (el && el.isConnected) {
    el.classList.remove('dm-pop-morph');
    el.style.height = '';
    el.style.transform = '';
    el.style.borderRadius = '';
    const chd = el.querySelector(':scope > .chd');
    if (chd) {
      chd.style.padding = '';
      chd.style.borderBottomColor = '';
      const num = chd.querySelector('.num');
      if (num) {
        num.style.width = '';
        num.style.height = '';
        num.style.borderRadius = '';
        num.style.fontSize = '';
      }
      const nm = chd.querySelector('.nm');
      if (nm) {
        nm.style.fontSize = '';
        nm.style.lineHeight = '';
      }
      const sub = chd.querySelector('.sub');
      if (sub) {
        sub.style.display = '';
        sub.style.opacity = '';
        sub.style.maxHeight = '';
        sub.style.marginTop = '';
        sub.style.overflow = '';
      }
      const xBtn = chd.querySelector(':scope > .x');
      if (xBtn) {
        xBtn.style.opacity = '';
        xBtn.style.pointerEvents = '';
      }
    }
    const bdWrap = el.querySelector(':scope > .cbd-wrap');
    if (bdWrap) {
      bdWrap.style.opacity = '';
      bdWrap.style.visibility = '';
      bdWrap.style.pointerEvents = '';
    }
  }
  _dmDayFrontEls = null;
}

function resetDayPopMorph({ clearStyles = true } = {}) {
  if (_dmDayPopRaf) {
    cancelAnimationFrame(_dmDayPopRaf);
    _dmDayPopRaf = 0;
  }
  _dmDayPopMix = 0;
  _dmDayPopTargetMix = 0;
  _dmDayPopH = 0;
  _dmDayPopTargetH = 0;
  if (clearStyles) clearDayPopMorphStyles();
}

function applyDayPopMorph(u, popH) {
  const front = $('#cards > .dm-day-front:not(.dm-closing)');
  const parts = getDayFrontParts(front);
  if (!parts) return;
  if (!front.classList.contains('on')) {
    if (_dmFrontShowTimer) {
      clearTimeout(_dmFrontShowTimer);
      _dmFrontShowTimer = null;
    }
    front.classList.add('on');
  }
  const fullH = _dmDayFullH || _dmDayFrontH || 240;
  const effPopH = popH > 40 ? popH : _dmLastPopH || 200;
  const dayH = dmLerp(fullH, 54, u);
  const dayY = dmLerp(0, -(effPopH - 12), u);
  const dayScale = dmLerp(1, 0.95, u);
  const radius = dmLerp(20, 14, u);

  front.classList.add('dm-pop-morph');
  front.style.height = `${dayH.toFixed(1)}px`;
  front.style.transform = `translate3d(0,${dayY.toFixed(1)}px,0) scale(${dayScale.toFixed(4)})`;
  front.style.borderRadius = `${radius.toFixed(1)}px`;

  const { chd, num, nm, sub, xBtn, bdWrap } = parts;
  if (chd) {
    const padT = dmLerp(10, 7, u);
    const padX = dmLerp(13, 11, u);
    const padB = dmLerp(9, 14, u);
    chd.style.padding = `${padT.toFixed(1)}px ${padX.toFixed(1)}px ${padB.toFixed(1)}px`;
    chd.style.borderBottomColor = u > 0.2 ? 'transparent' : '';
  }
  if (num) {
    const sz = dmLerp(30, 24, u);
    num.style.width = `${sz.toFixed(1)}px`;
    num.style.height = `${sz.toFixed(1)}px`;
    num.style.borderRadius = `${dmLerp(9, 7, u).toFixed(1)}px`;
    num.style.fontSize = `${dmLerp(13, 11.5, u).toFixed(2)}px`;
  }
  if (nm) {
    const baseNm = _dmDayNmFs > 12 ? _dmDayNmFs : 17;
    nm.style.fontSize = `${dmLerp(baseNm, 13.5, u).toFixed(2)}px`;
  }
  if (sub) {
    if (u > 0.55) {
      sub.style.display = 'none';
      sub.style.opacity = '0';
      sub.style.maxHeight = '0px';
      sub.style.marginTop = '0px';
      sub.style.overflow = 'hidden';
    } else {
      const subOp = dmClamp(1 - u / 0.55, 0, 1);
      const baseSubH = _dmDaySubH > 6 ? _dmDaySubH : 16;
      sub.style.display = '';
      sub.style.opacity = subOp >= 0.999 ? '1' : subOp.toFixed(3);
      sub.style.maxHeight = `${(baseSubH * subOp).toFixed(2)}px`;
      sub.style.marginTop = `${(2 * subOp).toFixed(2)}px`;
      sub.style.overflow = 'hidden';
    }
  }
  if (xBtn) {
    const xOp = dmClamp(1 - u * 2.5, 0, 1);
    xBtn.style.opacity = xOp <= 0.001 ? '0' : xOp >= 0.999 ? '1' : xOp.toFixed(3);
    xBtn.style.pointerEvents = u > 0.3 ? 'none' : '';
  }
  if (bdWrap) {
    const bdOp = dmClamp(1 - u * 2.2, 0, 1);
    bdWrap.style.opacity = bdOp <= 0.001 ? '0' : bdOp >= 0.999 ? '1' : bdOp.toFixed(3);
    bdWrap.style.visibility = bdOp <= 0.02 ? 'hidden' : '';
    bdWrap.style.pointerEvents = u > 0.1 ? 'none' : '';
  }
}

function animateDayPopMorph({ targetMix, targetPopH, durMs = 380, instant = false, onDone = null }) {
  if (_dmDayPopRaf) {
    cancelAnimationFrame(_dmDayPopRaf);
    _dmDayPopRaf = 0;
  }
  clearPopGlide();
  const front = $('#cards > .dm-day-front:not(.dm-closing)');
  if (!front || WIDE() || !(S.DAY || S.LEGM)) {
    resetDayPopMorph({ clearStyles: true });
    if (onDone) onDone();
    return;
  }
  if (_dmDayPopMix <= 0.001 && targetMix > 0) {
    cacheDayFrontMetrics(front);
  }
  const startMix = _dmDayPopMix;
  const endMix = dmClamp(targetMix, 0, 1);
  const effTargetH = targetPopH > 40 ? targetPopH : _dmDayPopH || _dmLastPopH || 200;
  const startPopH = _dmDayPopH > 40 ? _dmDayPopH : effTargetH;
  const endPopH = effTargetH;
  _dmDayPopTargetMix = endMix;
  _dmDayPopTargetH = endPopH;

  const finish = () => {
    _dmDayPopRaf = 0;
    _dmDayPopMix = endMix;
    _dmDayPopH = endPopH;
    if (endMix <= 0.001) {
      _dmDayPopMix = 0;
      clearDayPopMorphStyles(front);
    } else {
      applyDayPopMorph(endMix, endPopH);
    }
    layoutCardMorph(_dmP);
    if (onDone) onDone();
  };

  const mixDist = Math.abs(endMix - startMix);
  const hDist = Math.abs(endPopH - startPopH);
  if (instant || RM() || (mixDist < 0.001 && hDist < 0.5)) {
    finish();
    return;
  }

  if (startMix > 0.001 || endMix > 0) {
    applyDayPopMorph(startMix, startPopH);
    layoutCardMorph(_dmP);
  }

  const t0 = performance.now();
  const tick = now => {
    if (WIDE() || !(S.DAY || S.LEGM) || !front.isConnected || front.dataset.closing) {
      resetDayPopMorph({ clearStyles: false });
      return;
    }
    const raw = dmClamp((now - t0) / durMs, 0, 1);
    const eased = dmEaseOutCubic(raw);
    _dmDayPopMix = dmLerp(startMix, endMix, eased);
    _dmDayPopH = dmLerp(startPopH, endPopH, eased);
    applyDayPopMorph(_dmDayPopMix, _dmDayPopH);
    layoutCardMorph(_dmP);
    if (raw < 1) {
      _dmDayPopRaf = requestAnimationFrame(tick);
    } else {
      finish();
    }
  };
  _dmDayPopRaf = requestAnimationFrame(tick);
}

function removeDayFront(immediate = false) {
  resetDayPopMorph({ clearStyles: true });
  if (_dmFrontShowTimer) {
    clearTimeout(_dmFrontShowTimer);
    _dmFrontShowTimer = null;
  }
  if (_dmFrontRemoveTimer) {
    clearTimeout(_dmFrontRemoveTimer);
    _dmFrontRemoveTimer = null;
  }
  const cards = $('#cards');
  if (!cards) return;
  const fronts = [...cards.querySelectorAll(':scope > .dm-day-front')];
  if (!fronts.length) {
    _dmDayFrontH = 0;
    _dmDayFullH = 0;
    return;
  }
  if (immediate || RM()) {
    fronts.forEach(el => {
      cleanupElevCharts(el);
      el.remove();
    });
    _dmDayFrontH = 0;
    _dmDayFullH = 0;
    return;
  }
  fronts.forEach(el => {
    cleanupElevCharts(el);
    el.classList.remove('on');
    el.classList.add('dm-closing');
    el.dataset.closing = '1';
    el.style.pointerEvents = 'none';
  });
  _dmDayFrontH = 0;
  _dmDayFullH = 0;
  _dmFrontRemoveTimer = setTimeout(() => {
    _dmFrontRemoveTimer = null;
    fronts.forEach(el => {
      if (el.isConnected) el.remove();
    });
  }, 240);
}

function mountDayFront(html, { instant = false, delayMs = 140 } = {}) {
  const cards = $('#cards');
  if (!cards) return null;
  removeDayFront(true);
  const tmp = document.createElement('div');
  tmp.innerHTML = html.trim();
  const front = tmp.firstElementChild;
  if (!front) return null;
  front.classList.add('dm-day-front');
  if (instant || RM()) front.classList.add('on');
  cards.appendChild(front);
  mountElevCharts(front);
  if (!WIDE()) {
    const fh = Math.ceil(front.offsetHeight);
    _dmDayFrontH = fh > 80 ? fh : 240;
    _dmDayFullH = _dmDayFrontH;
    S._frontCardH = _dmDayFrontH;
    cacheDayFrontMetrics(front);
  }
  if (!instant && !RM()) {
    _dmFrontShowTimer = setTimeout(() => {
      _dmFrontShowTimer = null;
      if (front.isConnected && !front.dataset.closing && (S.DAY || S.LEGM)) {
        front.classList.add('on');
      }
    }, delayMs);
  }
  return front;
}

function makeMorphEntry(el, c, tripId) {
  const isOv = el.classList.contains('ov-card');
  const hd = el.querySelector(isOv ? ':scope > .ov-hd' : ':scope > .chd');
  const badge = hd ? (isOv ? hd.querySelector('.ov-slot') : hd.querySelector('.num')) : null;
  const offBtn = isOv && hd ? hd.querySelector('.offb-ov') : null;
  const starNum = isOv && hd ? hd.querySelector('.ov-star-num') : null;
  const starIc = starNum ? starNum.querySelector('.ct-star-ic') : null;
  const txt = hd ? (isOv ? hd.querySelector('.ov-ttl') : hd.querySelector(':scope > div:not(.num):not(.nts)')) : null;
  const nm = hd ? hd.querySelector('.nm') : null;
  const sub = hd ? hd.querySelector('.sub') : null;
  const nts = hd ? hd.querySelector('.nts') : null;
  const bd = el.querySelector(':scope > .cbd');
  const fullName = el.dataset.fullName || (nm ? nm.textContent : '');
  if (!el.dataset.fullName && fullName) el.dataset.fullName = fullName;
  const shortName = isOv ? 'Обзор' : shortN(fullName);
  return {
    el,
    tripId,
    c,
    isOv,
    hd,
    badge,
    offBtn,
    starNum,
    starIc,
    txt,
    nm,
    sub,
    nts,
    bd,
    fullName,
    shortName,
    fullHdH: 0,
    subH: 16,
    tabFitW: 0,
    _st: makeCardState()
  };
}

function collectMorphCards(tripId = curTripId()) {
  const cards = $('#cards');
  if (!cards) return false;
  const all = [...cards.querySelectorAll(':scope > .card2:not(.dm-day-front)')];
  if (!all.length) {
    _dmCards = [];
    _dmUnified = false;
    _dmSplit = 0;
    return false;
  }
  const wantUnified = isUnifiedRail();
  if (wantUnified) {
    const istList = [];
    const euroList = [];
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      const tid = el.dataset.tripId || tripId;
      el.classList.remove('dm-other-trip', 'dm-hidden');
      el.classList.add('dm-card');
      const c = el.dataset.c != null ? +el.dataset.c : i;
      const entry = makeMorphEntry(el, c, tid);
      if (tid === 'istanbul') istList.push(entry);
      else euroList.push(entry);
    }
    istList.sort((a, b) => a.c - b.c);
    euroList.sort((a, b) => a.c - b.c);
    if (istList.length && euroList.length) {
      _dmCards = [...istList, ...euroList];
      _dmUnified = true;
      _dmSplit = istList.length;
      _dmTripId = tripId;
      _dmWide = WIDE();
      _dmActive = true;
      return true;
    }
  }

  const activeList = [];
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const tid = el.dataset.tripId || tripId;
    if (tid !== tripId) {
      clearCardMorphInline(el);
      el.classList.add('dm-card', 'dm-other-trip');
      continue;
    }
    el.classList.remove('dm-other-trip', 'dm-hidden');
    el.classList.add('dm-card');
    const c = el.dataset.c != null ? +el.dataset.c : activeList.length;
    activeList.push(makeMorphEntry(el, c, tid));
  }
  activeList.sort((a, b) => a.c - b.c);
  _dmCards = activeList;
  _dmUnified = false;
  _dmSplit = 0;
  _dmTripId = tripId;
  _dmWide = WIDE();
  _dmActive = true;
  return activeList.length > 0;
}

function readCardRailMetrics() {
  const cards = $('#cards');
  const isWide = WIDE();
  if (isWide) {
    const topEl = $('#top');
    const rawW =
      (cards && cards.clientWidth) ||
      (topEl && topEl.offsetWidth) ||
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sw')) ||
      400;
    const rawH = (cards && cards.clientHeight) || Math.max(420, innerHeight - 120);
    return { railW: Math.round(rawW), railH: Math.round(rawH) };
  }
  const rawW = (cards && cards.clientWidth) || Math.min(460, Math.max(280, innerWidth - 32));
  return { railW: Math.round(rawW), railH: Math.round(innerHeight || 800) };
}

function measureMorphCards(force = false) {
  if (!_dmCards.length) return false;
  const isWide = WIDE();
  const { railW, railH } = readCardRailMetrics();
  const key = `${isWide ? (_dmUnified ? 'UD' : 'D') : _dmUnified ? 'UM' : 'M'}|${_dmUnified ? 'all' : _dmTripId}|${railW}`;
  if (!force && _dmMeasureKey === key && _dmFullH.length === _dmCards.length && _dmFullH.every(h => h > 80)) {
    _dmRailW = railW;
    _dmRailH = railH;
    return false;
  }

  const cards = $('#cards');
  if (cards) cards.style.setProperty('--dm-w', railW + 'px');

  // Batch writes before reading offsetHeight to prevent interleaved reflows
  for (let i = 0; i < _dmCards.length; i++) {
    const r = _dmCards[i];
    r.el.classList.remove('dm-tab', 'dm-docking', 'dm-wing-l', 'dm-wing-r', 'dm-sh-l', 'dm-sh-r', 'dm-front', 'dm-cur-base', 'dm-offscreen', 'dm-hidden');
    r.el.style.transformOrigin = '';
    r.el.style.removeProperty('--dm-dock');
    r.el.style.width = railW + 'px';
    r.el.style.height = 'auto';
    r.el.style.visibility = '';
    if (r.hd) {
      r.hd.style.padding = '';
      r.hd.style.height = '';
      r.hd.style.minHeight = '';
      r.hd.style.gap = '';
      r.hd.style.borderBottomColor = '';
      r.hd.style.justifyContent = '';
    }
    if (r.badge) {
      r.badge.style.display = '';
      r.badge.style.opacity = '';
      r.badge.style.width = '';
      r.badge.style.height = '';
      r.badge.style.flexBasis = '';
      r.badge.style.borderRadius = '';
      r.badge.style.fontSize = '';
    }
    if (r.txt) {
      r.txt.style.opacity = '';
      r.txt.style.maxWidth = '';
      r.txt.style.flex = '';
    }
    if (r.nm) {
      r.nm.style.fontSize = '';
      if (r.nm.textContent !== r.fullName) r.nm.textContent = r.fullName;
    }
    if (r.sub) {
      r.sub.style.display = '';
      r.sub.style.opacity = '';
      r.sub.style.maxHeight = '';
      r.sub.style.marginTop = '';
      r.sub.style.overflow = '';
    }
    if (r.nts) {
      r.nts.style.display = '';
      r.nts.style.opacity = '';
    }
    if (r.bd) {
      r.bd.style.visibility = '';
      r.bd.style.opacity = '';
      r.bd.style.pointerEvents = '';
    }
    r._st = makeCardState();
  }

  const bar = isWide ? getCachedBar() : null;
  const barWasOn = !!(bar && bar.classList.contains('dm-bar-on'));
  if (bar && !barWasOn) {
    bar.style.visibility = 'hidden';
    bar.classList.add('dm-bar-on');
  }

  // Batch reads
  const heights = new Array(_dmCards.length);
  const defHdH = isWide ? DM_TAB_H : MM_TAB_H;
  let allValid = true;
  for (let i = 0; i < _dmCards.length; i++) {
    const r = _dmCards[i];
    const h = Math.ceil(r.el.offsetHeight);
    const hh = r.hd ? r.hd.getBoundingClientRect().height : 0;
    const sh = r.sub ? r.sub.getBoundingClientRect().height : 0;
    r.fullHdH = hh > 28 ? Number(hh.toFixed(1)) : defHdH;
    r.subH = sh > 8 ? Number(sh.toFixed(1)) : 16;
    r.tabFitW = measureTabFitW(r.shortName, isWide, r.isOv);
    if (h > 80) {
      heights[i] = h;
    } else {
      heights[i] = DM_FALLBACK_H;
      allValid = false;
    }
  }
  const topEl = getCachedTop();
  const measuredTopH = topEl && topEl.offsetHeight > 40 ? Math.ceil(topEl.offsetHeight) : 0;
  const measuredBarH = bar && bar.offsetHeight > 40 ? Math.ceil(bar.offsetHeight) : 0;
  if (bar && !barWasOn) {
    bar.classList.remove('dm-bar-on');
    bar.style.visibility = '';
  }

  _dmFullH = heights;
  _dmRailW = railW;
  _dmRailH = railH;
  _dmWide = isWide;
  _dmTopH = measuredTopH;
  _dmBarH = measuredBarH;
  _dmMeasureKey = allValid ? key : '';
  return true;
}

function ensureCardMorphReady(forceMeasure = false, tripId = curTripId()) {
  const isWide = WIDE();
  const wantUnified = isUnifiedRail();
  const needCollect =
    !_dmActive ||
    _dmWide !== isWide ||
    _dmUnified !== wantUnified ||
    (!wantUnified && _dmTripId !== tripId) ||
    !_dmCards.length ||
    !_dmCards[0].el ||
    !_dmCards[0].el.isConnected;
  if (needCollect) {
    if (!collectMorphCards(tripId)) return false;
    _dmMeasureKey = '';
  } else if (_dmUnified) {
    _dmTripId = tripId;
  }
  measureMorphCards(forceMeasure || needCollect);
  return _dmCards.length > 0;
}

function syncInlineBarPosition({
  isWide,
  isDay,
  isPopOpen,
  deskShow = false,
  deskY = 0,
  deskOp = 1,
  mobBarAmt = 0
}) {
  const bar = getCachedBar();
  if (!bar) return 0;

  if (isWide) {
    const showDesk = deskShow && !isDay && deskOp > 0.005;
    if (!showDesk) {
      if (_dmBarMode !== 'off') {
        _dmBarMode = 'off';
        bar.classList.remove('dm-bar-on', 'mob-bar-on');
        bar.style.transform = '';
        bar.style.opacity = '';
        bar.style.pointerEvents = '';
        _dmBarTx = '';
        _dmBarOp = '';
        _dmBarPe = '';
      }
      return 0;
    }
    if (_dmBarMode !== 'desk') {
      _dmBarMode = 'desk';
      bar.classList.remove('mob-bar-on');
      bar.classList.add('dm-bar-on');
    }
    if (!_dmBarH) {
      const bh = Math.ceil(bar.offsetHeight);
      if (bh > 40) _dmBarH = bh;
    }
    const tx = `translate3d(0,${deskY.toFixed(1)}px,0)`;
    const op = deskOp >= 0.999 ? '1' : deskOp <= 0.001 ? '0' : deskOp.toFixed(3);
    const pe = deskOp > 0.35 ? 'auto' : 'none';
    if (_dmBarTx !== tx) {
      _dmBarTx = tx;
      bar.style.transform = tx;
    }
    if (_dmBarOp !== op) {
      _dmBarOp = op;
      bar.style.opacity = op;
    }
    if (_dmBarPe !== pe) {
      _dmBarPe = pe;
      bar.style.pointerEvents = pe;
    }
    return deskY + readBarH();
  }

  if (_dmBarMode !== 'off') {
    _dmBarMode = 'off';
    bar.classList.remove('dm-bar-on', 'mob-bar-on');
    bar.style.transform = '';
    bar.style.opacity = '';
    bar.style.pointerEvents = '';
    _dmBarTx = '';
    _dmBarOp = '';
    _dmBarPe = '';
  }
  return 0;
}

function restoreCardHeaderFull(r, st) {
  if (st.titled) {
    st.titled = '';
    if (r.el.dataset.dmTitled) {
      r.el.removeAttribute('title');
      delete r.el.dataset.dmTitled;
    }
  }
  if (r.sub) {
    setSt(r.sub, 'display', '', st, 'subDisp');
    setSt(r.sub, 'opacity', '1', st, 'subOp');
    setSt(r.sub, 'maxHeight', '', st, 'subMh');
    setSt(r.sub, 'marginTop', '', st, 'subMt');
    setSt(r.sub, 'overflow', '', st, 'subOv');
  }
  if (r.nts) {
    setSt(r.nts, 'display', '', st, 'ntsDisp');
    setSt(r.nts, 'opacity', '1', st, 'ntsOp');
  }
  if (r.txt) {
    if (st.txtMode !== 'show') {
      st.txtMode = 'show';
      r.txt.style.maxWidth = '';
      r.txt.style.flex = '1 1 0px';
    }
    setSt(r.txt, 'opacity', '1', st, 'txtOp');
  }
  if (r.hd) {
    setSt(r.hd, 'padding', '', st, 'hdPad');
    setSt(r.hd, 'height', '', st, 'hdH');
    setSt(r.hd, 'minHeight', '', st, 'hdMh');
    setSt(r.hd, 'gap', '', st, 'hdGap');
    setSt(r.hd, 'justifyContent', '', st, 'hdJc');
  }
  if (r.badge) {
    setSt(r.badge, 'display', '', st, 'badgeDisp');
    setSt(r.badge, 'opacity', '', st, 'badgeOp');
    if (st.badgeSz !== '') {
      st.badgeSz = '';
      r.badge.style.width = '';
      r.badge.style.height = '';
      r.badge.style.flexBasis = '';
    }
    setSt(r.badge, 'borderRadius', '', st, 'badgeBr');
    if (!r.isOv) setSt(r.badge, 'fontSize', '', st, 'badgeFs');
  }
  if (r.isOv) {
    if (r.offBtn) {
      setSt(r.offBtn, 'opacity', '1', st, 'offOp');
      setSt(r.offBtn, 'pointerEvents', '', st, 'offPe');
    }
    if (r.starNum) setSt(r.starNum, 'opacity', '0', st, 'starOp');
    if (r.starIc && st.starIcSz !== '') {
      st.starIcSz = '';
      r.starIc.style.width = '';
      r.starIc.style.height = '';
    }
  }
  if (r.nm) {
    setSt(r.nm, 'fontSize', '', st, 'nmFs');
    if (st.nmTxt !== r.fullName) {
      st.nmTxt = r.fullName;
      if (r.nm.textContent !== r.fullName) r.nm.textContent = r.fullName;
    }
  }
  st.hdClean = true;
}

function computeWalletOutgoing({
  li,
  t,
  fullH,
  midH,
  frontY,
  mobFrontH,
  tabTopY,
  tabH,
  tabR,
  railW,
  isMob,
  sliceOff,
  tabRowScale,
  uPrev
}) {
  if (t <= 0.002) {
    return {
      x: 0,
      y: isMob ? 0 : frontY,
      w: railW,
      h: fullH,
      op: 1,
      z: 30,
      foldAmt: 0,
      bodyFold: 0,
      depthScale: 1,
      radius: 20,
      isTab: false,
      isDocking: false,
      dockAmt: 0,
      isFront: true,
      targetTabW: null
    };
  }
  const ovPx = isMob ? DM_TAB_OVERLAP_MOB : DM_TAB_OVERLAP_DESK;
  const stripInset = railW * (1 - tabRowScale) * 0.5;
  const uRetreat = dmSmooth(t / 0.48);
  const uH1 = dmSmooth(t / 0.42);
  const uX = dmSmooth((t - 0.40) / 0.34);
  const uY = dmSmooth((t - 0.44) / 0.46);
  const uDock = dmSmooth((t - 0.44) / 0.56);
  const uScaleBack = dmSmooth((t - 0.44) / 0.48);

  const h = dmLerp(dmLerp(fullH, midH, uH1), tabH, uDock);
  const effFrontY = isMob ? -(mobFrontH - h) : frontY;
  const y = dmLerp(effFrontY, tabTopY, uY);

  const gSlot = tabSlot(li, li + 1, null, railW, isMob, sliceOff, tabRowScale);
  const gX = stripInset + gSlot.x * tabRowScale;
  const gW = gSlot.w * tabRowScale;
  const gRight = gX + gW;
  const rightEdge = dmLerp(railW, gRight, uX);

  let x = dmLerp(0, gX, uX);
  let clearOfPrev = true;
  if (li > 0) {
    const p0 = tabSlot(li - 1, li, null, railW, isMob, sliceOff, tabRowScale);
    const p1 = tabSlot(li - 1, li + 1, null, railW, isMob, sliceOff, tabRowScale);
    const prevX = stripInset + dmLerp(p0.x, p1.x, uPrev) * tabRowScale;
    const prevW = dmLerp(p0.w, p1.w, uPrev) * tabRowScale;
    const prevRight = prevX + prevW;
    const xTarget = Math.max(gX, prevRight - ovPx);
    x = dmLerp(0, xTarget, uX);
    clearOfPrev = uX >= 0.45 && x >= prevRight - ovPx - Math.min(26, prevW * 0.18);
  }
  const w = Math.max(24, rightEdge - x);
  const depthScale = dmLerp(dmLerp(1, DM_RETREAT_SCALE, uRetreat), 1, uScaleBack);
  const op = dmLerp(dmLerp(1, DM_RETREAT_OP, uRetreat), 1, uDock);
  const z = li === 0 ? 2 : clearOfPrev ? 2 + li : 1;

  return {
    x,
    y,
    w,
    h,
    op,
    z,
    foldAmt: uDock,
    bodyFold: dmClamp(t / 0.44, 0, 1),
    depthScale,
    radius: dmLerp(20, tabR, uDock),
    isTab: uDock > 0.38 && clearOfPrev,
    isDocking: uDock > 0.005 && uDock < 0.999,
    dockAmt: uDock,
    isFront: t <= 0.12,
    targetTabW: gW
  };
}

function layoutCardMorph(progress) {
  if (!_dmCards.length) return;
  const isWide = WIDE();
  const isMob = !isWide;
  const n = _dmCards.length;
  const isDay = Boolean(S.DAY || S.LEGM);
  const popEl = isMob ? getCachedPop() : null;
  const isPopOpen = Boolean(
    isMob &&
      document.body.classList.contains('pop-open') &&
      popEl &&
      popEl.classList.contains('on')
  );
  const activeDayBase = isDay ? (_dmDayBase != null ? _dmDayBase : activeDayBaseIdx()) : null;
  const closingBase = !isDay ? _dmClosingDayBase : null;
  const dayMode = isWide && (isDay || closingBase != null);
  const unified = isWide && _dmUnified && !dayMode && _dmSplit > 0 && _dmSplit < n;
  const mobDayMode = isMob && (isDay || closingBase != null);
  const popTrip = _dmPopTripId || curTripId();
  const popTripCount = _dmUnified ? (popTrip === 'eurotour' ? n - _dmSplit : _dmSplit) : n;
  const activePopBase =
    isMob && !isDay
      ? isPopOpen
        ? _dmPopBase != null
          ? _dmPopBase
          : Math.min(Math.max(0, popTripCount - 1), Math.max(0, S.cur || 0))
        : _dmClosingPopBase
      : null;
  const mobPopMode = isMob && !mobDayMode && activePopBase != null;
  const mobUnified = isMob && _dmUnified && !mobDayMode && !mobPopMode && _dmSplit > 0 && _dmSplit < n;

  const railW = _dmRailW || 400;
  const railH = _dmRailH || 600;
  const split = _dmSplit;
  const lastIst = split - 1;

  let dayTrip = '';
  let dayOffset = 0;
  let dayCount = n;
  let closingIstFade = 0;
  let mobOffset = 0;
  let mobCount = n;
  let mobInZoneB = false;
  let mobZoneBU = 0;

  let localP = 0;
  let k = 0;
  let t = 0;
  let inIst = false;
  let inDock = false;
  let inEuro = false;
  let dockRaw = 0;
  let dockEase = 0;
  let deskBarShow = false;
  let deskBarY = 0;
  let deskBarOp = 1;
  let trailY = 0;

  if (dayMode) {
    dayTrip = (isDay ? _dmDayTripId : _dmClosingDayTripId) || curTripId();
    dayOffset = _dmUnified && dayTrip === 'eurotour' ? split : 0;
    dayCount = _dmUnified ? (dayTrip === 'eurotour' ? n - split : split) : n;
    _dmP = dmClamp(progress, dayOffset, dayOffset + dayCount);
    localP = _dmP - dayOffset;
    k = Math.min(dayCount - 1, Math.floor(localP));
    t = dmClamp(localP - k, 0, 1);
    const hK = _dmFullH[dayOffset + k] || DM_FALLBACK_H;
    trailY =
      k === 0
        ? dmLerp(hK + DM_CARD_GAP, DM_BELOW_TABS_Y, t)
        : dmLerp(DM_BELOW_TABS_Y + hK + DM_CARD_GAP, DM_BELOW_TABS_Y, t);
    closingIstFade =
      !isDay && closingBase != null && _dmUnified && dayTrip === 'istanbul'
        ? dmSmooth((dayCount - localP) / 0.9)
        : 0;
    if (_dmTopGhostVis) hideMobileTopGhost({ resetTop: false });
    applyTopDockStyle(0, readTopInnerH());
  } else if (unified) {
    _dmP = dmClamp(progress, 0, n - 1);
    inIst = _dmP <= lastIst;
    inDock = _dmP > lastIst && _dmP < split;
    inEuro = _dmP >= split;
    if (_dmTopGhostVis) hideMobileTopGhost({ resetTop: false });
    if (inIst) {
      localP = _dmP;
      k = Math.min(lastIst, Math.floor(_dmP));
      t = dmClamp(_dmP - k, 0, 1);
      const hK = _dmFullH[k] || DM_FALLBACK_H;
      const uRise = dmRiseEase(t);
      trailY =
        k === 0
          ? dmLerp(hK + DM_CARD_GAP, DM_BELOW_TABS_Y, uRise)
          : DM_BELOW_TABS_Y + hK + DM_CARD_GAP;
      if (_dmDeskTopTrip !== 'istanbul') {
        _dmDeskTopTrip = 'istanbul';
        clearTopTbReveal();
      }
      syncTopHeaderPreview('istanbul');
      applyTopDockStyle(0, readTopInnerH());
    } else if (inDock) {
      dockRaw = dmClamp(_dmP - lastIst, 0, 1);
      dockEase = dmSmooth(dockRaw);
      const topInnerH = readTopInnerH();
      const barH = readBarH();
      const barStartY = DM_BELOW_TABS_Y + (_dmFullH[lastIst] || DM_FALLBACK_H) + DM_CARD_GAP;
      const barEndY = -(topInnerH + 6);
      const euroStartY = barStartY + barH + DM_CARD_GAP;
      deskBarShow = true;
      deskBarY = dmLerp(barStartY, barEndY, dockEase);
      deskBarOp = 1;
      trailY = dmLerp(euroStartY, 0, dockEase);
      const dockPushU = deskBarY < 0 ? dmClamp(-deskBarY / (topInnerH + 6), 0, 1) : 0;
      if (_dmDeskTopTrip !== 'istanbul') {
        _dmDeskTopTrip = 'istanbul';
        clearTopTbReveal();
      }
      syncTopHeaderPreview('istanbul');
      applyTopDockStyle(dockPushU, topInnerH);
    } else {
      localP = _dmP - split;
      const euroN = n - split;
      k = Math.min(euroN - 1, Math.floor(localP));
      t = dmClamp(localP - k, 0, 1);
      const hK = _dmFullH[split + k] || DM_FALLBACK_H;
      const uRise = dmRiseEase(t);
      trailY =
        k === 0
          ? dmLerp(hK + DM_CARD_GAP, DM_BELOW_TABS_Y, uRise)
          : dmLerp(DM_BELOW_TABS_Y + hK + DM_CARD_GAP, DM_BELOW_TABS_Y, uRise);
      const enteredFromIst = _dmDeskTopTrip === 'istanbul';
      _dmDeskTopTrip = 'eurotour';
      syncTopHeaderPreview('eurotour');
      applyTopDockStyle(0, readTopInnerH());
      if (enteredFromIst) triggerTopTbReveal();
    }
  } else if (isWide) {
    const maxP = isDay || closingBase != null ? n : n - 1;
    _dmP = dmClamp(progress, 0, maxP);
    localP = _dmP;
    k = Math.min(n - 1, Math.floor(_dmP));
    t = dmClamp(_dmP - k, 0, 1);
    const hK = _dmFullH[k] || DM_FALLBACK_H;
    const uRise = dmRiseEase(t);
    trailY =
      k === 0
        ? dmLerp(hK + DM_CARD_GAP, DM_BELOW_TABS_Y, uRise)
        : dmLerp(DM_BELOW_TABS_Y + hK + DM_CARD_GAP, DM_BELOW_TABS_Y, uRise);
    if (_dmTopGhostVis) hideMobileTopGhost({ resetTop: false });
    applyTopDockStyle(0, readTopInnerH());
  } else if (mobDayMode) {
    dayTrip = (isDay ? _dmDayTripId : _dmClosingDayTripId) || curTripId();
    mobOffset = _dmUnified && dayTrip === 'eurotour' ? split : 0;
    mobCount = _dmUnified ? (dayTrip === 'eurotour' ? n - split : split) : n;
    dayOffset = mobOffset;
    dayCount = mobCount;
    _dmP = dmClamp(progress, mobOffset, mobOffset + mobCount);
    localP = _dmP - mobOffset;
    k = Math.min(mobCount - 1, Math.floor(localP));
    t = dmClamp(localP - k, 0, 1);
    hideMobileTopGhost({ resetTop: true });
  } else if (mobPopMode) {
    mobOffset = _dmUnified && popTrip === 'eurotour' ? split : 0;
    mobCount = _dmUnified ? (popTrip === 'eurotour' ? n - split : split) : n;
    _dmP = dmClamp(progress, mobOffset, mobOffset + mobCount);
    localP = _dmP - mobOffset;
    k = Math.min(mobCount - 1, Math.floor(localP));
    t = dmClamp(localP - k, 0, 1);
    hideMobileTopGhost({ resetTop: true });
  } else if (mobUnified) {
    _dmP = dmClamp(progress, 0, n - 1);
    const rawU = dmClamp(_dmP - lastIst, 0, 1);
    applyMobileTopGlide(rawU);
    if (_dmP <= lastIst) {
      // Zone A: Istanbul (0..split-1)
      mobOffset = 0;
      mobCount = split;
      localP = _dmP;
      k = Math.min(lastIst, Math.floor(localP));
      t = dmClamp(localP - k, 0, 1);
    } else if (_dmP < split) {
      // Zone B: smooth 1:1 horizontal trip transition (u ∈ (0, 1))
      mobInZoneB = true;
      mobZoneBU = rawU;
      mobOffset = 0;
      mobCount = n;
      localP = _dmP;
      k = lastIst;
      t = rawU;
    } else {
      // Zone C: EuroTour (split..n-1)
      mobOffset = split;
      mobCount = n - split;
      localP = _dmP - split;
      k = Math.min(mobCount - 1, Math.floor(localP));
      t = dmClamp(localP - k, 0, 1);
    }
  } else {
    mobOffset = 0;
    mobCount = n;
    _dmP = dmClamp(progress, 0, n - 1);
    localP = _dmP;
    k = Math.min(n - 1, Math.floor(localP));
    t = dmClamp(localP - k, 0, 1);
    hideMobileTopGhost({ resetTop: true });
  }

  const activeTabIdx = isDay
    ? activeDayBase
    : closingBase != null
      ? closingBase
      : activePopBase;
  const s0Active = activeTabIdx != null && activeTabIdx < k ? activeTabIdx : null;
  const s1Active = activeTabIdx != null && activeTabIdx <= k ? activeTabIdx : null;

  const mobBarAmt = 0;
  const mobBarShift = 0;
  const dayPopU = isMob && isDay ? _dmDayPopMix : 0;

  let tabVisibleH = isWide ? DM_TAB_VISIBLE_H : MM_TAB_VISIBLE_H;
  let tabInactiveDrop = isWide ? DM_TAB_INACTIVE_DROP : MM_TAB_INACTIVE_DROP;
  let tabTuck = isWide ? DM_TAB_TUCK : MM_TAB_TUCK;
  let tabH = tabVisibleH + tabTuck;
  let tabRowScale = DM_TAB_ROW_SCALE;
  let mobTabY = 0;
  let mobFrontH = DM_FALLBACK_H;
  let mobMaxBadge = 20;

  if (isMob) {
    if (mobInZoneB) {
      const istLastH = _dmFullH[lastIst] || DM_FALLBACK_H;
      mobFrontH = istLastH;
      mobTabY = -(istLastH - MM_TAB_TUCK);
    } else {
      const hK = _dmFullH[mobOffset + k] || DM_FALLBACK_H;
      mobFrontH = hK;
      const popH = isPopOpen || activePopBase != null ? readMobilePopH() : 0;
      if (isDay && dayPopU > 0.0005) {
        const curFullH = _dmDayFullH || _dmDayFrontH || 240;
        const curPopH = _dmDayPopH > 40 ? _dmDayPopH : popH || _dmLastPopH || 200;
        const dayH = dmLerp(curFullH, 54, dayPopU);
        const dayY = dmLerp(0, -(curPopH - 12), dayPopU);
        const dayScale = dmLerp(1, 0.95, dayPopU);
        tabVisibleH = dmLerp(MM_TAB_VISIBLE_H, 24, dayPopU);
        tabInactiveDrop = dmLerp(MM_TAB_INACTIVE_DROP, 3, dayPopU);
        tabTuck = MM_TAB_TUCK;
        tabH = tabVisibleH + tabTuck;
        tabRowScale = dmLerp(DM_TAB_ROW_SCALE, 0.905, dayPopU);
        mobTabY = -(Math.max(0, -dayY + dayH * dayScale - MM_TAB_TUCK));
        mobMaxBadge = dmLerp(20, 16, dayPopU);
      } else if (!isDay && activePopBase != null && localP >= activePopBase) {
        const popMix = dmClamp(localP - activePopBase, 0, 1);
        tabVisibleH = dmLerp(MM_TAB_VISIBLE_H, 26, popMix);
        tabInactiveDrop = dmLerp(MM_TAB_INACTIVE_DROP, 4, popMix);
        tabTuck = MM_TAB_TUCK;
        tabH = tabVisibleH + tabTuck;
        tabRowScale = dmLerp(DM_TAB_ROW_SCALE, 0.945, popMix);
        const baseFrontH = _dmFullH[mobOffset + activePopBase] || DM_FALLBACK_H;
        const baseTabY = -(baseFrontH - MM_TAB_TUCK);
        const popTabY = -(popH - MM_TAB_TUCK);
        mobTabY = dmLerp(baseTabY, popTabY, dmSmooth(popMix));
        mobMaxBadge = dmLerp(20, 18, popMix);
      } else {
        let frontH;
        if (isDay) {
          const dayFrontH = _dmDayFullH || _dmDayFrontH || 240;
          if (_dmDayOpenStartC != null && localP < _dmDayOpenStartC + 1) {
            const startH = _dmFullH[mobOffset + _dmDayOpenStartC] || DM_FALLBACK_H;
            const mix = dmSmooth(dmClamp(localP - _dmDayOpenStartC, 0, 1));
            frontH = dmLerp(startH, dayFrontH, mix);
          } else {
            frontH = dayFrontH;
          }
        } else if (closingBase != null && _dmClosingTargetIdx != null) {
          const startH = _dmClosingDayFrontH || 240;
          const endH = _dmFullH[mobOffset + _dmClosingTargetIdx] || DM_FALLBACK_H;
          const span = Math.max(1, mobCount - _dmClosingTargetIdx);
          const mix = dmSmooth(dmClamp((mobCount - localP) / span, 0, 1));
          frontH = dmLerp(startH, endH, mix);
        } else {
          const nextH = k + 1 < mobCount ? _dmFullH[mobOffset + k + 1] || DM_FALLBACK_H : hK;
          frontH = dmLerp(hK, nextH, t);
        }
        mobFrontH = frontH;
        mobTabY = -(frontH - MM_TAB_TUCK);
      }
    }
  }

  const mobHideIncoming =
    isMob &&
    (isDay ||
      closingBase != null ||
      (activePopBase != null && k >= activePopBase));
  const isWalletDesk = (unified && (inIst || inEuro)) || (isWide && !unified && !dayMode);
  const isWalletMob = isMob && !mobDayMode && !mobPopMode && !mobInZoneB;
  const uWalletPrev = dmSmooth((t - 0.40) / 0.34);
  let lowestBottom = 0;

  for (let i = 0; i < n; i++) {
    const r = _dmCards[i];
    const st = r._st || (r._st = makeCardState());
    const fullH = _dmFullH[i] || DM_FALLBACK_H;

    // Insert inline EuroTour bar right between Istanbul's last card and EuroTour Обзор
    if (unified && inIst && i === split) {
      deskBarShow = true;
      deskBarY = trailY;
      deskBarOp = 1;
      trailY += readBarH() + DM_CARD_GAP;
    } else if (dayMode && closingIstFade > 0.005 && i === split) {
      deskBarShow = true;
      deskBarY = trailY;
      deskBarOp = closingIstFade;
      trailY += readBarH() + DM_CARD_GAP;
    }

    let hideCard = false;
    if (dayMode) {
      const inDayTrip = i >= dayOffset && i < dayOffset + dayCount;
      if (inDayTrip) {
        hideCard = false;
      } else {
        hideCard = !(closingIstFade > 0.005 && i >= split);
      }
    } else if (unified) {
      if (inEuro && i < split) hideCard = true;
    } else if (isWide) {
      hideCard = false;
    } else if (mobInZoneB) {
      hideCard = i > split;
    } else {
      const inMobSlice = i >= mobOffset && i < mobOffset + mobCount;
      if (!inMobSlice) {
        hideCard = true;
      } else {
        const li = i - mobOffset;
        hideCard = Boolean(
          (activePopBase != null && li > activePopBase) ||
            li > k + 1 ||
            (li === k + 1 && (mobHideIncoming || t <= 0.002))
        );
      }
    }

    if (hideCard) {
      if (!st.hidden) {
        st.hidden = true;
        r.el.classList.add('dm-hidden');
        if (st.isTab) {
          st.isTab = false;
          r.el.classList.remove('dm-tab');
        }
        if (st.isDocking) {
          st.isDocking = false;
          r.el.classList.remove('dm-docking');
        }
        if (st.dockVar !== '') {
          st.dockVar = '';
          r.el.style.removeProperty('--dm-dock');
        }
        setSt(r.el, 'transformOrigin', '', st, 'tOrg');
        if (st.tabWing !== '') {
          st.tabWing = '';
          r.el.classList.remove('dm-wing-l', 'dm-wing-r');
        }
        if (st.tabSh !== '') {
          st.tabSh = '';
          r.el.classList.remove('dm-sh-l', 'dm-sh-r');
        }
        if (st.isFront) {
          st.isFront = false;
          r.el.classList.remove('dm-front');
        }
        if (st.isCurBase) {
          st.isCurBase = false;
          r.el.classList.remove('dm-cur-base');
        }
        if (st.isOffscreen) {
          st.isOffscreen = false;
          r.el.classList.remove('dm-offscreen');
        }
        setSt(r.el, 'opacity', '0', st, 'op');
        setSt(r.el, 'visibility', 'hidden', st, 'vis');
        setSt(r.el, 'pointerEvents', 'none', st, 'pe');
      }
      continue;
    }

    if (st.hidden) {
      st.hidden = false;
      r.el.classList.remove('dm-hidden');
    }

    let x = 0;
    let y = 0;
    let w = railW;
    let h = fullH;
    let op = 1;
    let z = 10;
    let foldAmt = 0;
    let bodyFold = 0;
    let isTab = false;
    let isDocking = false;
    let dockAmt = 0;
    let isFront = false;
    let radius = 20;
    let cardScale = 1;
    let depthScale = 1;
    let targetTabW = null;
    let localIdx = i;
    let tabSliceOff = 0;
    let tabSliceCnt = n;
    const midH = Math.max(54, r.fullHdH || 54);

    if (dayMode) {
      if (i >= dayOffset && i < dayOffset + dayCount) {
        const li = i - dayOffset;
        localIdx = li;
        tabSliceOff = dayOffset;
        tabSliceCnt = dayCount;
        if (li < k) {
          const u = dmSmooth(t / 0.90);
          const s0 = blendedTabSlot(li, k, s0Active, railW, false, dayOffset, tabRowScale);
          const s1 = blendedTabSlot(li, k + 1, s1Active, railW, false, dayOffset, tabRowScale);
          x = dmLerp(s0.x, s1.x, u);
          w = dmLerp(s0.w, s1.w, u);
          y = 0;
          h = tabH;
          foldAmt = 1;
          bodyFold = 1;
          isTab = true;
          cardScale = tabRowScale;
          z = 2 + li;
          radius = 12;
        } else if (li === k) {
          if (k === 0) {
            const s = dmSmooth(t);
            x = 0;
            y = 0;
            w = railW;
            h = dmLerp(fullH, tabH, s);
            foldAmt = s;
            bodyFold = s;
            isTab = t > 0.35;
            isFront = !isDay && (closingBase == null || _dmClosingTargetIdx === 0) && t <= 0.25;
            cardScale = dmLerp(1, tabRowScale, s);
            z = t > 0.03 ? 2 : 30;
            radius = dmLerp(20, 12, s);
          } else {
            const s = dmSmooth(t);
            const fh = s;
            const fx = dmSmooth(t / 0.92);
            const fy = dmSmooth((t - 0.06) / 0.94);
            const sEnd = blendedTabSlot(k, k + 1, s1Active, railW, false, dayOffset, tabRowScale);
            x = dmLerp(0, sEnd.x, fx);
            w = dmLerp(railW, sEnd.w, fx);
            y = dmLerp(DM_BELOW_TABS_Y, 0, fy);
            h = dmLerp(fullH, tabH, fh);
            foldAmt = fh;
            bodyFold = fh;
            isTab = t > 0.32;
            isFront = !isDay && (closingBase == null || _dmClosingTargetIdx === k) && t <= 0.25;
            cardScale = dmLerp(1, tabRowScale, fh);
            z = t <= 0.03 ? 30 : 2 + k;
            radius = dmLerp(20, 12, fh);
          }
        } else {
          const pos = li - k;
          depthScale =
            !isDay && closingBase != null
              ? dmLerp(1, DM_ARRIVE_SCALE, dmSmooth(dmClamp(li - localP, 0, 1)))
              : 1;
          y = trailY;
          trailY += fullH * depthScale + DM_CARD_GAP;
          x = 0;
          w = railW;
          h = fullH;
          foldAmt = 0;
          bodyFold = 0;
          isFront = !isDay && closingBase == null && pos === 1 && t > 0.25;
          z = pos === 1 && t > 0.03 ? 30 : Math.max(1, 29 - pos);
        }
      } else {
        // Closing Istanbul Day: fade EuroTour trailing cards back in smoothly below #euroInlineBar
        const pos = i - split;
        depthScale = DM_ARRIVE_SCALE;
        y = trailY;
        trailY += fullH * depthScale + DM_CARD_GAP;
        x = 0;
        w = railW;
        h = fullH;
        op = closingIstFade;
        foldAmt = 0;
        bodyFold = 0;
        isFront = false;
        z = Math.max(1, 18 - pos);
      }
      if (y + h > lowestBottom) lowestBottom = y + h;
    } else if (unified) {
      if (inIst) {
        if (i < split) {
          tabSliceOff = 0;
          tabSliceCnt = split;
          if (i < k) {
            const s0 = tabSlot(i, k, null, railW, false, 0, tabRowScale);
            const s1 = tabSlot(i, k + 1, null, railW, false, 0, tabRowScale);
            x = dmLerp(s0.x, s1.x, uWalletPrev);
            w = dmLerp(s0.w, s1.w, uWalletPrev);
            y = 0;
            h = tabH;
            foldAmt = 1;
            bodyFold = 1;
            isTab = true;
            cardScale = tabRowScale;
            z = 2 + i;
            radius = 12;
          } else if (i === k) {
            const out = computeWalletOutgoing({
              li: i,
              t,
              fullH,
              midH,
              frontY: k === 0 ? 0 : DM_BELOW_TABS_Y,
              mobFrontH: 0,
              tabTopY: 0,
              tabH,
              tabR: 12,
              railW,
              isMob: false,
              sliceOff: 0,
              tabRowScale,
              uPrev: uWalletPrev
            });
            x = out.x;
            y = out.y;
            w = out.w;
            h = out.h;
            op = out.op;
            z = out.z;
            foldAmt = out.foldAmt;
            bodyFold = out.bodyFold;
            depthScale = out.depthScale;
            radius = out.radius;
            isTab = out.isTab;
            isDocking = out.isDocking;
            dockAmt = out.dockAmt;
            isFront = out.isFront;
            targetTabW = out.targetTabW;
            cardScale = 1;
          } else {
            const pos = i - k;
            const rel = i - localP;
            depthScale = dmLerp(1, DM_ARRIVE_SCALE, dmSmooth(dmClamp(rel, 0, 1)));
            y = trailY;
            trailY += fullH * depthScale + DM_CARD_GAP;
            x = 0;
            w = railW;
            h = fullH;
            foldAmt = 0;
            bodyFold = 0;
            isFront = pos === 1 && t > 0.12;
            z = pos === 1 && t > 0.002 ? 30 : Math.max(1, 29 - pos);
          }
        } else {
          // EuroTour cards trailing directly below #euroInlineBar while Istanbul is active
          const pos = i - split;
          depthScale = DM_ARRIVE_SCALE;
          y = trailY;
          trailY += fullH * depthScale + DM_CARD_GAP;
          x = 0;
          w = railW;
          h = fullH;
          foldAmt = 0;
          bodyFold = 0;
          isFront = false;
          z = Math.max(1, 18 - pos);
        }
      } else if (inDock) {
        if (i < lastIst) {
          // Istanbul [★ Обзор] tab glides up behind #top and dissolves
          tabSliceOff = 0;
          tabSliceCnt = split;
          const s = tabSlot(i, lastIst, null, railW, false, 0, tabRowScale);
          x = s.x;
          w = s.w;
          y = dmLerp(0, -28, dmSmooth(dockRaw / 0.65));
          h = tabH;
          op = dmClamp(1 - dmSmooth(dockRaw / 0.5), 0, 1);
          foldAmt = 1;
          bodyFold = 1;
          isTab = true;
          cardScale = tabRowScale;
          z = 2 + i;
          radius = 12;
        } else if (i === lastIst) {
          // Istanbul 1 · Галата glides softly up & recedes behind rising #euroInlineBar + EuroTour
          x = 0;
          y = dmLerp(DM_BELOW_TABS_Y, -18, dmSmooth(dockRaw / 0.72));
          w = railW;
          h = fullH;
          op = dmClamp(1 - dmSmooth(dockRaw / 0.58), 0, 1);
          foldAmt = 0;
          bodyFold = 0;
          isTab = false;
          isFront = dockRaw < 0.25;
          cardScale = 1;
          depthScale = dmLerp(1, 0.955, dmSmooth(dockRaw / 0.65));
          z = 8;
          radius = 20;
        } else {
          // EuroTour Обзор (idx = split) rises straight to y = 0 with bases trailing right below!
          const pos = i - split;
          depthScale =
            pos === 0 ? dmLerp(DM_ARRIVE_SCALE, 1, dmSmooth(dockRaw)) : DM_ARRIVE_SCALE;
          y = trailY;
          trailY += fullH * depthScale + DM_CARD_GAP;
          x = 0;
          w = railW;
          h = fullH;
          op = 1;
          foldAmt = 0;
          bodyFold = 0;
          isTab = false;
          isFront = pos === 0 && dockRaw >= 0.25;
          z = pos === 0 ? 32 : Math.max(10, 30 - pos);
          radius = 20;
        }
      } else {
        // Pure EuroTour Variant 2 Apple Wallet depth-stack card-to-tab morph (localP = _dmP - split)
        const li = i - split;
        localIdx = li;
        tabSliceOff = split;
        tabSliceCnt = n - split;
        if (li < k) {
          const s0 = tabSlot(li, k, null, railW, false, split, tabRowScale);
          const s1 = tabSlot(li, k + 1, null, railW, false, split, tabRowScale);
          x = dmLerp(s0.x, s1.x, uWalletPrev);
          w = dmLerp(s0.w, s1.w, uWalletPrev);
          y = 0;
          h = tabH;
          foldAmt = 1;
          bodyFold = 1;
          isTab = true;
          cardScale = tabRowScale;
          z = 2 + li;
          radius = 12;
        } else if (li === k) {
          const out = computeWalletOutgoing({
            li,
            t,
            fullH,
            midH,
            frontY: k === 0 ? 0 : DM_BELOW_TABS_Y,
            mobFrontH: 0,
            tabTopY: 0,
            tabH,
            tabR: 12,
            railW,
            isMob: false,
            sliceOff: split,
            tabRowScale,
            uPrev: uWalletPrev
          });
          x = out.x;
          y = out.y;
          w = out.w;
          h = out.h;
          op = out.op;
          z = out.z;
          foldAmt = out.foldAmt;
          bodyFold = out.bodyFold;
          depthScale = out.depthScale;
          radius = out.radius;
          isTab = out.isTab;
          isDocking = out.isDocking;
          dockAmt = out.dockAmt;
          isFront = out.isFront;
          targetTabW = out.targetTabW;
          cardScale = 1;
        } else {
          const pos = li - k;
          const rel = li - localP;
          depthScale = dmLerp(1, DM_ARRIVE_SCALE, dmSmooth(dmClamp(rel, 0, 1)));
          y = trailY;
          trailY += fullH * depthScale + DM_CARD_GAP;
          x = 0;
          w = railW;
          h = fullH;
          foldAmt = 0;
          bodyFold = 0;
          isFront = pos === 1 && t > 0.12;
          z = pos === 1 && t > 0.002 ? 30 : Math.max(1, 29 - pos);
        }
      }
      if (op > 0.05 && y + h > lowestBottom) lowestBottom = y + h;
    } else if (isWide) {
      tabSliceOff = 0;
      tabSliceCnt = n;
      if (i < k) {
        const s0 = tabSlot(i, k, null, railW, false, 0, tabRowScale);
        const s1 = tabSlot(i, k + 1, null, railW, false, 0, tabRowScale);
        x = dmLerp(s0.x, s1.x, uWalletPrev);
        w = dmLerp(s0.w, s1.w, uWalletPrev);
        y = 0;
        h = tabH;
        foldAmt = 1;
        bodyFold = 1;
        isTab = true;
        cardScale = tabRowScale;
        z = 2 + i;
        radius = 12;
      } else if (i === k) {
        const out = computeWalletOutgoing({
          li: i,
          t,
          fullH,
          midH,
          frontY: k === 0 ? 0 : DM_BELOW_TABS_Y,
          mobFrontH: 0,
          tabTopY: 0,
          tabH,
          tabR: 12,
          railW,
          isMob: false,
          sliceOff: 0,
          tabRowScale,
          uPrev: uWalletPrev
        });
        x = out.x;
        y = out.y;
        w = out.w;
        h = out.h;
        op = out.op;
        z = out.z;
        foldAmt = out.foldAmt;
        bodyFold = out.bodyFold;
        depthScale = out.depthScale;
        radius = out.radius;
        isTab = out.isTab;
        isDocking = out.isDocking;
        dockAmt = out.dockAmt;
        isFront = out.isFront;
        targetTabW = out.targetTabW;
        cardScale = 1;
      } else {
        const pos = i - k;
        const rel = i - localP;
        depthScale = dmLerp(1, DM_ARRIVE_SCALE, dmSmooth(dmClamp(rel, 0, 1)));
        y = trailY;
        trailY += fullH * depthScale + DM_CARD_GAP;
        x = 0;
        w = railW;
        h = fullH;
        foldAmt = 0;
        bodyFold = 0;
        isFront = pos === 1 && t > 0.12;
        z = pos === 1 && t > 0.002 ? 30 : Math.max(1, 29 - pos);
      }
      if (y + h > lowestBottom) lowestBottom = y + h;
    } else if (mobInZoneB) {
      // Mobile (< 760px) Zone B: smooth 1:1 horizontal glide between Istanbul (0..1) and EuroTour (2)
      const u = mobZoneBU;
      const stride = railW + 24;
      if (i < lastIst) {
        // Folded Istanbul Обзор tab glides left in exact 1:1 lockstep directly above 1 · Галата
        tabSliceOff = 0;
        tabSliceCnt = split;
        const s = tabSlot(i, lastIst, null, railW, true, 0, tabRowScale);
        cardScale = tabRowScale;
        x = s.x - (u * stride) / cardScale;
        w = s.w;
        y = mobTabY;
        h = tabH;
        op = dmLerp(1, 0.35, dmSmooth((u - 0.15) / 0.85));
        foldAmt = 1;
        bodyFold = 1;
        isTab = true;
        isFront = false;
        z = 2 + i;
        radius = 12;
      } else if (i === lastIst) {
        // Istanbul 1 · Галата front card glides smoothly left
        x = -u * stride;
        y = 0;
        w = railW;
        h = fullH;
        op = dmLerp(1, 0.35, dmSmooth((u - 0.15) / 0.85));
        foldAmt = 0;
        bodyFold = 0;
        isTab = false;
        isFront = u <= 0.5;
        cardScale = 1;
        z = 30;
        radius = 20;
      } else {
        // EuroTour Обзор (i === split) glides smoothly in from the right
        x = dmLerp(stride, 0, u);
        y = 0;
        w = railW;
        h = fullH;
        op = dmLerp(0.35, 1, dmSmooth(u / 0.65));
        foldAmt = 0;
        bodyFold = 0;
        isTab = false;
        isFront = u > 0.5;
        cardScale = 1;
        z = 32;
        radius = 20;
      }
    } else {
      // Mobile (< 760px) bottom-anchored 1:1 card-to-tab morph
      const li = i - mobOffset;
      localIdx = li;
      tabSliceOff = mobOffset;
      tabSliceCnt = mobCount;
      const mobTabR = isDay ? dmLerp(12, 10, dayPopU) : isPopOpen ? 10 : 12;
      const mobTabSideGlide = Boolean(
        (isDay && _dmDayOpenStartC != null && k > _dmDayOpenStartC) ||
          (!isDay && closingBase != null && _dmClosingTargetIdx != null && k > _dmClosingTargetIdx)
      );
      if (isWalletMob) {
        if (li < k) {
          const s0 = tabSlot(li, k, null, railW, true, mobOffset, tabRowScale);
          const s1 = tabSlot(li, k + 1, null, railW, true, mobOffset, tabRowScale);
          x = dmLerp(s0.x, s1.x, uWalletPrev);
          w = dmLerp(s0.w, s1.w, uWalletPrev);
          y = mobTabY;
          h = tabH;
          foldAmt = 1;
          bodyFold = 1;
          isTab = true;
          cardScale = tabRowScale;
          z = 2 + li;
          radius = mobTabR;
        } else if (li === k) {
          const out = computeWalletOutgoing({
            li,
            t,
            fullH,
            midH,
            frontY: 0,
            mobFrontH,
            tabTopY: mobTabY,
            tabH,
            tabR: mobTabR,
            railW,
            isMob: true,
            sliceOff: mobOffset,
            tabRowScale,
            uPrev: uWalletPrev
          });
          x = out.x;
          y = out.y;
          w = out.w;
          h = out.h;
          op = out.op;
          z = out.z;
          foldAmt = out.foldAmt;
          bodyFold = out.bodyFold;
          depthScale = out.depthScale;
          radius = out.radius;
          isTab = out.isTab;
          isDocking = out.isDocking;
          dockAmt = out.dockAmt;
          isFront = out.isFront;
          targetTabW = out.targetTabW;
          cardScale = 1;
        } else {
          // Incoming front card k + 1: 1:1 horizontal finger tracking + Apple Wallet depth arrival
          const rel = li - localP;
          x = dmLerp(railW + 24, 0, t);
          y = -mobBarShift;
          w = railW;
          h = fullH;
          op = dmLerp(0.35, 1, dmSmooth(t / 0.65));
          foldAmt = 0;
          bodyFold = 0;
          isTab = false;
          isFront = t > 0.12;
          z = 32;
          radius = 20;
          cardScale = 1;
          depthScale = dmLerp(1, DM_ARRIVE_SCALE, dmSmooth(dmClamp(rel, 0, 1)));
        }
      } else if (li < k) {
        const u = dmSmooth(t / 0.90);
        const s0 = blendedTabSlot(li, k, s0Active, railW, true, mobOffset, tabRowScale);
        const s1 = blendedTabSlot(li, k + 1, s1Active, railW, true, mobOffset, tabRowScale);
        x = dmLerp(s0.x, s1.x, u);
        w = dmLerp(s0.w, s1.w, u);
        y = mobTabY;
        h = tabH;
        foldAmt = 1;
        bodyFold = 1;
        isTab = true;
        cardScale = tabRowScale;
        z = 2 + li;
        radius = mobTabR;
      } else if (li === k) {
        if (mobTabSideGlide) {
          // Subsequent right-side tabs glide cleanly in/off right at tab height without flashing full cards
          const ge = dmSmooth(t);
          const sEnd = blendedTabSlot(k, k + 1, s1Active, railW, true, mobOffset, tabRowScale);
          x = dmLerp(railW + 14, sEnd.x, ge);
          w = sEnd.w;
          y = mobTabY;
          h = tabH;
          op = dmSmooth(t / 0.55);
          foldAmt = 1;
          bodyFold = 1;
          isTab = true;
          isFront = false;
          cardScale = tabRowScale;
          z = 2 + k;
          radius = mobTabR;
        } else if (k === 0) {
          const s = dmSmooth(t);
          x = 0;
          y = dmLerp(-mobBarShift, mobTabY, s);
          w = railW;
          h = dmLerp(fullH, tabH, s);
          foldAmt = s;
          bodyFold = s;
          isTab = t > 0.35;
          isFront = !isDay && !isPopOpen && t <= 0.25;
          cardScale = dmLerp(1, tabRowScale, s);
          z = t > 0.03 ? 2 : 30;
          radius = dmLerp(20, mobTabR, s);
        } else {
          const s = dmSmooth(t);
          const fh = s;
          const fx = dmSmooth(t / 0.92);
          const fy = dmSmooth((t - 0.06) / 0.94);
          const sEnd = blendedTabSlot(k, k + 1, s1Active, railW, true, mobOffset, tabRowScale);
          x = dmLerp(0, sEnd.x, fx);
          w = dmLerp(railW, sEnd.w, fx);
          y = dmLerp(-mobBarShift, mobTabY, fy);
          h = dmLerp(fullH, tabH, fh);
          foldAmt = fh;
          bodyFold = fh;
          isTab = t > 0.32;
          isFront = !isDay && !isPopOpen && t <= 0.25;
          cardScale = dmLerp(1, tabRowScale, fh);
          z = t <= 0.03 ? 30 : 2 + k;
          radius = dmLerp(20, mobTabR, fh);
        }
      } else {
        // Incoming front card k + 1: linear 1:1 finger tracking + smooth opacity ramp
        x = dmLerp(railW + 24, 0, t);
        y = -mobBarShift;
        w = railW;
        h = fullH;
        op = dmLerp(0.35, 1, dmSmooth(t / 0.65));
        foldAmt = 0;
        bodyFold = 0;
        isTab = false;
        isFront = !isDay && !isPopOpen && t > 0.25;
        z = 32;
        radius = 20;
        cardScale = 1;
      }
    }

    const isCurBase = Boolean(
      isTab &&
        ((isDay && activeDayBase != null && localIdx === activeDayBase) ||
          (!isDay &&
            closingBase != null &&
            localIdx === closingBase &&
            (_dmClosingTargetIdx == null || _dmClosingTargetIdx <= closingBase)) ||
          (isMob && !isDay && isPopOpen && activePopBase != null && localIdx === activePopBase))
    );
    let drawX;
    let drawW;
    let tabLift = activeTabIdx == null ? 1 : isCurBase ? 1 : 0;
    let tabRot = 0;
    const foldedCnt = Math.min(tabSliceCnt, Math.max(1, k + (t > 0.02 ? 1 : 0)));
    const springEntry =
      isTab &&
      foldAmt >= 0.999 &&
      _dmTabSpring &&
      _dmTabSpring.offset === tabSliceOff &&
      _dmTabSpring.count === foldedCnt &&
      _dmTabSpring.tabs[localIdx]
        ? _dmTabSpring.tabs[localIdx]
        : null;
    if (springEntry) {
      drawX = springEntry.x;
      drawW = springEntry.w;
      tabLift = springEntry.lift;
      tabRot = springEntry.rot;
    } else {
      const insetX = railW * (1 - cardScale) * 0.5;
      drawX = insetX + x * cardScale;
      drawW = w * cardScale;
    }

    const hasActiveTab = activeTabIdx != null && activeTabIdx >= 0 && activeTabIdx < foldedCnt;
    const tabWing = !isTab
      ? ''
      : springEntry
        ? springEntry.curWing === 'act'
          ? ''
          : springEntry.curWing
        : isCurBase
          ? ''
          : !hasActiveTab || localIdx < activeTabIdx
            ? 'l'
            : 'r';
    const tabSh = !isTab || isCurBase
      ? ''
      : tabWing === 'l'
        ? localIdx > 0
          ? 'l'
          : ''
        : tabWing === 'r'
          ? localIdx < foldedCnt - 1
            ? 'r'
            : ''
          : '';

    if (foldAmt > 0.002) {
      const dropAmt = (1 - tabLift) * tabInactiveDrop * foldAmt;
      if (isWide) {
        if (!(unified && inDock && i < lastIst)) {
          y += dropAmt;
          h -= dropAmt;
        }
      } else {
        h -= dropAmt;
      }
    }
    if (isTab) {
      if (!hasActiveTab) {
        z = 2 + localIdx;
      } else if (isCurBase) {
        z = 28;
      } else if (springEntry && springEntry.isPrev && performance.now() - _dmTabSpring.startTs < 85) {
        z = 26;
      } else if (tabWing === 'l') {
        z = 24 - Math.max(1, activeTabIdx - localIdx);
      } else if (tabWing === 'r') {
        z = 24 - Math.max(1, localIdx - activeTabIdx);
      } else {
        z = 2 + localIdx;
      }
    }
    const isOffscreen = isWide && !isTab && (y > railH + 80 || op <= 0.01);

    // Crisp sub-pixel 0.1px rendering eliminates 1px stair-stepping during slow 1:1 motion
    const txX = drawX.toFixed(1);
    const txY = y.toFixed(1);
    const qW = drawW.toFixed(1);
    const qH = h.toFixed(1);
    const topR = radius.toFixed(1);
    const botR = (foldAmt > 0.002 ? dmLerp(radius, 0, dmSmooth(foldAmt)) : radius).toFixed(1);
    const hasScale = Math.abs(depthScale - 1) > 0.0005;
    const hasRot = Math.abs(tabRot) > 0.015;
    const txStr = hasScale
      ? hasRot
        ? `translate3d(${txX}px,${txY}px,0) scale(${depthScale.toFixed(4)}) rotate(${tabRot.toFixed(2)}deg)`
        : `translate3d(${txX}px,${txY}px,0) scale(${depthScale.toFixed(4)})`
      : hasRot
        ? `translate3d(${txX}px,${txY}px,0) rotate(${tabRot.toFixed(2)}deg)`
        : `translate3d(${txX}px,${txY}px,0)`;

    setSt(r.el, 'transform', txStr, st, 'tx');
    setSt(r.el, 'transformOrigin', hasScale ? '50% 0%' : '', st, 'tOrg');
    setSt(r.el, 'width', qW + 'px', st, 'w');
    setSt(r.el, 'height', qH + 'px', st, 'h');
    setSt(
      r.el,
      'borderRadius',
      foldAmt > 0.002 ? `${topR}px ${topR}px ${botR}px ${botR}px` : `${topR}px`,
      st,
      'br'
    );
    setSt(r.el, 'zIndex', String(z), st, 'z');
    setSt(r.el, 'opacity', op >= 0.999 ? '1' : op <= 0.001 ? '0' : op.toFixed(3), st, 'op');
    setSt(r.el, 'visibility', '', st, 'vis');
    setSt(r.el, 'pointerEvents', op < 0.05 ? 'none' : 'auto', st, 'pe');

    if (st.isTab !== isTab) {
      st.isTab = isTab;
      r.el.classList.toggle('dm-tab', isTab);
    }
    if (st.isDocking !== isDocking) {
      st.isDocking = isDocking;
      r.el.classList.toggle('dm-docking', isDocking);
    }
    const wantDockVar = isDocking ? dockAmt.toFixed(3) : '';
    if (st.dockVar !== wantDockVar) {
      st.dockVar = wantDockVar;
      if (wantDockVar) r.el.style.setProperty('--dm-dock', wantDockVar);
      else r.el.style.removeProperty('--dm-dock');
    }
    if (st.tabWing !== tabWing) {
      st.tabWing = tabWing;
      r.el.classList.toggle('dm-wing-l', tabWing === 'l');
      r.el.classList.toggle('dm-wing-r', tabWing === 'r');
    }
    if (st.tabSh !== tabSh) {
      st.tabSh = tabSh;
      r.el.classList.toggle('dm-sh-l', tabSh === 'l');
      r.el.classList.toggle('dm-sh-r', tabSh === 'r');
    }
    if (st.isFront !== isFront) {
      st.isFront = isFront;
      r.el.classList.toggle('dm-front', isFront);
    }
    if (st.isCurBase !== isCurBase) {
      st.isCurBase = isCurBase;
      r.el.classList.toggle('dm-cur-base', isCurBase);
    }
    if (st.isOffscreen !== isOffscreen) {
      st.isOffscreen = isOffscreen;
      r.el.classList.toggle('dm-offscreen', isOffscreen);
    }

    // Fast path for unfolded full cards & Stage 1 depth retreat (body fades while header stays crisp!)
    if (foldAmt < 0.002) {
      st.tabDone = false;
      if (bodyFold < 0.002) {
        if (st.fullClean) continue;
        if (r.bd) {
          setSt(r.bd, 'visibility', '', st, 'bodyDisp');
          setSt(r.bd, 'opacity', '1', st, 'bodyOp');
          setSt(r.bd, 'pointerEvents', '', st, 'bodyPe');
        }
        if (!st.hdClean) restoreCardHeaderFull(r, st);
        if (r.hd) setSt(r.hd, 'borderBottomColor', '', st, 'hdBb');
        st.fullClean = true;
        continue;
      }
      st.fullClean = false;
      if (!st.hdClean) restoreCardHeaderFull(r, st);
      const bodyOp = dmSmooth(dmClamp(1 - bodyFold, 0, 1));
      const hideBody = bodyOp <= 0.02;
      if (r.bd) {
        if (hideBody) {
          setSt(r.bd, 'visibility', 'hidden', st, 'bodyDisp');
          setSt(r.bd, 'opacity', '0', st, 'bodyOp');
          setSt(r.bd, 'pointerEvents', 'none', st, 'bodyPe');
        } else {
          setSt(r.bd, 'visibility', '', st, 'bodyDisp');
          setSt(r.bd, 'opacity', bodyOp >= 0.999 ? '1' : bodyOp.toFixed(3), st, 'bodyOp');
          setSt(r.bd, 'pointerEvents', bodyOp < 0.15 ? 'none' : '', st, 'bodyPe');
        }
      }
      if (r.hd) {
        setSt(r.hd, 'borderBottomColor', bodyFold > 0.12 ? 'transparent' : '', st, 'hdBb');
      }
      continue;
    }

    st.fullClean = false;
    st.hdClean = false;
    const isFullyFolded = foldAmt >= 0.999;
    const subOp = isFullyFolded ? 0 : dmSmooth(dmClamp(1 - foldAmt * 2.6, 0, 1));

    // One-time static properties for folded state (skipped on all subsequent frames while i < k!)
    if (!(isFullyFolded && st.tabDone)) {
      const wantTitle = isTab ? (r.isOv ? 'Обзор маршрута' : `${r.c}. ${r.shortName}`) : '';
      if (st.titled !== wantTitle) {
        st.titled = wantTitle;
        if (wantTitle) {
          r.el.title = wantTitle;
          r.el.dataset.dmTitled = '1';
        } else if (r.el.dataset.dmTitled) {
          r.el.removeAttribute('title');
          delete r.el.dataset.dmTitled;
        }
      }

      const bodyOp = bodyFold >= 0.999 ? 0 : dmSmooth(dmClamp(1 - bodyFold * 1.45, 0, 1));
      const hideBody = bodyOp <= 0.02;
      const bodyOpStr = hideBody ? '0' : bodyOp >= 0.999 ? '1' : bodyOp.toFixed(3);
      if (r.bd) {
        if (hideBody) {
          setSt(r.bd, 'visibility', 'hidden', st, 'bodyDisp');
          setSt(r.bd, 'opacity', '0', st, 'bodyOp');
          setSt(r.bd, 'pointerEvents', 'none', st, 'bodyPe');
        } else {
          setSt(r.bd, 'visibility', '', st, 'bodyDisp');
          setSt(r.bd, 'opacity', bodyOpStr, st, 'bodyOp');
          setSt(r.bd, 'pointerEvents', bodyOp < 0.15 ? 'none' : '', st, 'bodyPe');
        }
      }
      if (r.sub) {
        const subMh = (r.subH || 16) * subOp;
        if (subMh <= 0.1) {
          setSt(r.sub, 'display', 'none', st, 'subDisp');
          setSt(r.sub, 'opacity', '0', st, 'subOp');
          setSt(r.sub, 'maxHeight', '0px', st, 'subMh');
          setSt(r.sub, 'marginTop', '0px', st, 'subMt');
          setSt(r.sub, 'overflow', 'hidden', st, 'subOv');
        } else {
          const subOpStr = subOp >= 0.999 ? '1' : subOp.toFixed(3);
          setSt(r.sub, 'display', '', st, 'subDisp');
          setSt(r.sub, 'opacity', subOpStr, st, 'subOp');
          setSt(r.sub, 'maxHeight', `${subMh.toFixed(2)}px`, st, 'subMh');
          setSt(r.sub, 'marginTop', `${(2 * subOp).toFixed(2)}px`, st, 'subMt');
          setSt(r.sub, 'overflow', 'hidden', st, 'subOv');
        }
      }
      if (r.isOv) {
        if (r.offBtn) {
          const offOp = dmSmooth(dmClamp(1 - foldAmt * 1.65, 0, 1));
          const offOpStr = offOp <= 0.02 ? '0' : offOp >= 0.999 ? '1' : offOp.toFixed(3);
          setSt(r.offBtn, 'opacity', offOpStr, st, 'offOp');
          setSt(r.offBtn, 'pointerEvents', foldAmt > 0.25 ? 'none' : '', st, 'offPe');
        }
        if (r.starNum) {
          const starOp = dmClamp((foldAmt - 0.14) / 0.52, 0, 1);
          const sOpStr = starOp <= 0.001 ? '0' : starOp >= 0.999 ? '1' : starOp.toFixed(3);
          setSt(r.starNum, 'opacity', sOpStr, st, 'starOp');
        }
      }
      if (r.hd) {
        setSt(r.hd, 'borderBottomColor', foldAmt > 0.2 || bodyFold > 0.12 ? 'transparent' : '', st, 'hdBb');
      }
      if (r.nm) {
        const wantNm = foldAmt > 0.25 ? r.shortName : r.fullName;
        if (st.nmTxt !== wantNm) {
          st.nmTxt = wantNm;
          if (r.nm.textContent !== wantNm) r.nm.textContent = wantNm;
        }
      }
      st.tabDone = isFullyFolded;
    }

    const drawnStripW = railW * tabRowScale;
    const loNameW = drawnStripW * 0.272;
    const hiNameW = drawnStripW * 0.322;
    const titleKeep =
      foldAmt < 0.2
        ? 1
        : isCurBase
          ? drawW >= 54
            ? 1
            : dmClamp((drawW - 42) / 12, 0, 1)
          : dmClamp((drawW - loNameW) / Math.max(12, hiNameW - loNameW), 0, 1);
    const isIconOnly = titleKeep <= 0.02;
    const targetIconOnly = targetTabW != null && !isCurBase && targetTabW <= loNameW;
    const hideNumBadge = !r.isOv && !isIconOnly && !targetIconOnly;
    const ovPx = isMob ? DM_TAB_OVERLAP_MOB : DM_TAB_OVERLAP_DESK;
    const isWalletSlice = (isWalletDesk && !(unified && inIst && i >= split)) || isWalletMob;
    let ovLeft = 0;
    let ovRight = 0;
    if (springEntry) {
      // Smoothly glide optical center during page-turn flip (slide: -1 left-wing -> 0 active -> +1 right-wing)
      ovLeft = Math.max(0, springEntry.slide) * ovPx;
      ovRight = Math.max(0, -springEntry.slide) * ovPx;
    } else if (!isCurBase) {
      if (tabWing === 'r') {
        ovLeft = ovPx;
      } else if (isWalletSlice && localIdx === k - 1) {
        ovRight = dmLerp(0, ovPx, uWalletPrev);
      } else if (localIdx < foldedCnt - 1) {
        ovRight = ovPx;
      }
    }

    if (r.nts) {
      const ntsOp = isFullyFolded ? 0 : Math.min(subOp, titleKeep);
      if (ntsOp <= 0.02) {
        setSt(r.nts, 'display', 'none', st, 'ntsDisp');
      } else {
        setSt(r.nts, 'display', '', st, 'ntsDisp');
        setSt(r.nts, 'opacity', ntsOp >= 0.999 ? '1' : ntsOp.toFixed(3), st, 'ntsOp');
      }
    }
    if (r.txt) {
      if (isIconOnly) {
        if (st.txtMode !== 'hide') {
          st.txtMode = 'hide';
          r.txt.style.opacity = '0';
          r.txt.style.maxWidth = '0px';
          r.txt.style.flex = '0 0 0px';
          st.txtOp = '0';
        }
      } else {
        const wantFlex = isTab || foldAmt >= 0.42 ? '0 1 auto' : '1 1 0px';
        if (st.txtMode !== wantFlex) {
          st.txtMode = wantFlex;
          r.txt.style.maxWidth = '';
          r.txt.style.flex = wantFlex;
        }
        const tkStr = titleKeep >= 0.999 ? '1' : titleKeep.toFixed(3);
        setSt(r.txt, 'opacity', tkStr, st, 'txtOp');
      }
    }

    const padTop = dmLerp(10, 0, foldAmt);
    const padBot = dmLerp(9, tabTuck, foldAmt);
    const hdBaseH = r.fullHdH || h;
    const hdH = Math.min(h, dmLerp(hdBaseH, h, foldAmt));
    const hdHStr = `${hdH.toFixed(1)}px`;
    const numOut = hideNumBadge ? dmSmooth(dmClamp(foldAmt / 0.38, 0, 1)) : 0;

    if (r.hd) {
      if (isIconOnly) {
        setSt(r.hd, 'justifyContent', 'center', st, 'hdJc');
        setSt(
          r.hd,
          'padding',
          `${padTop.toFixed(1)}px ${ovRight.toFixed(1)}px ${padBot.toFixed(1)}px ${ovLeft.toFixed(1)}px`,
          st,
          'hdPad'
        );
        setSt(r.hd, 'gap', '0px', st, 'hdGap');
      } else {
        const sidePad = isCurBase ? (isWide ? 15 : 13) : isWide ? 11 : 9;
        const padL = dmLerp(13, sidePad + ovLeft, foldAmt);
        const padR = dmLerp(13, sidePad + ovRight, foldAmt);
        const gapVal = hideNumBadge ? dmLerp(10, 0, numOut) : dmLerp(10, 5, foldAmt);
        setSt(r.hd, 'justifyContent', isTab || foldAmt >= 0.42 ? 'center' : '', st, 'hdJc');
        setSt(
          r.hd,
          'padding',
          `${padTop.toFixed(1)}px ${padR.toFixed(1)}px ${padBot.toFixed(1)}px ${padL.toFixed(1)}px`,
          st,
          'hdPad'
        );
        setSt(r.hd, 'gap', `${gapVal.toFixed(1)}px`, st, 'hdGap');
      }
      setSt(r.hd, 'height', hdHStr, st, 'hdH');
      setSt(r.hd, 'minHeight', hdHStr, st, 'hdMh');
    }
    if (r.badge) {
      if (r.isOv) {
        const starSlotSz = dmLerp(30, 14, foldAmt);
        const bSzStr = `${starSlotSz.toFixed(1)}px`;
        setSt(r.badge, 'display', '', st, 'badgeDisp');
        setSt(r.badge, 'opacity', '1', st, 'badgeOp');
        if (st.badgeSz !== bSzStr) {
          st.badgeSz = bSzStr;
          r.badge.style.width = bSzStr;
          r.badge.style.height = bSzStr;
          r.badge.style.flexBasis = bSzStr;
        }
        setSt(r.badge, 'borderRadius', isTab ? '0px' : '', st, 'badgeBr');
      } else if (hideNumBadge) {
        if (isFullyFolded || numOut >= 0.98) {
          setSt(r.badge, 'display', 'none', st, 'badgeDisp');
          setSt(r.badge, 'opacity', '0', st, 'badgeOp');
          if (st.badgeSz !== '0px') {
            st.badgeSz = '0px';
            r.badge.style.width = '0px';
            r.badge.style.height = '0px';
            r.badge.style.flexBasis = '0px';
          }
        } else {
          const shrinkSz = dmLerp(30, 0, numOut);
          const shrinkOp = dmClamp(1 - numOut * 1.15, 0, 1);
          const bSzStr = `${shrinkSz.toFixed(1)}px`;
          setSt(r.badge, 'display', '', st, 'badgeDisp');
          setSt(r.badge, 'opacity', shrinkOp <= 0.01 ? '0' : shrinkOp.toFixed(3), st, 'badgeOp');
          if (st.badgeSz !== bSzStr) {
            st.badgeSz = bSzStr;
            r.badge.style.width = bSzStr;
            r.badge.style.height = bSzStr;
            r.badge.style.flexBasis = bSzStr;
          }
        }
        setSt(r.badge, 'borderRadius', '', st, 'badgeBr');
        setSt(r.badge, 'fontSize', '', st, 'badgeFs');
      } else {
        // Bare centered numeral on inactive compact base tab (no box border, unified 12px/700 font)
        setSt(r.badge, 'display', '', st, 'badgeDisp');
        setSt(r.badge, 'opacity', '1', st, 'badgeOp');
        if (isTab && foldAmt >= 0.999) {
          if (st.badgeSz !== 'auto') {
            st.badgeSz = 'auto';
            r.badge.style.width = 'auto';
            r.badge.style.height = 'auto';
            r.badge.style.flexBasis = 'auto';
          }
          setSt(r.badge, 'borderRadius', '', st, 'badgeBr');
          setSt(r.badge, 'fontSize', '', st, 'badgeFs');
        } else {
          const bSz = dmLerp(30, 18, foldAmt);
          const bSzStr = `${bSz.toFixed(1)}px`;
          if (st.badgeSz !== bSzStr) {
            st.badgeSz = bSzStr;
            r.badge.style.width = bSzStr;
            r.badge.style.height = bSzStr;
            r.badge.style.flexBasis = bSzStr;
          }
          setSt(r.badge, 'borderRadius', '', st, 'badgeBr');
          setSt(r.badge, 'fontSize', `${dmLerp(13, 12, foldAmt).toFixed(1)}px`, st, 'badgeFs');
        }
      }
    }
    if (r.isOv && r.starIc) {
      const icSz = `${dmLerp(16, 14, foldAmt).toFixed(1)}px`;
      if (st.starIcSz !== icSz) {
        st.starIcSz = icSz;
        r.starIc.style.width = icSz;
        r.starIc.style.height = icSz;
      }
    }
    if (r.nm && !isIconOnly) {
      if (isTab && isFullyFolded) {
        setSt(r.nm, 'fontSize', '', st, 'nmFs');
      } else {
        const baseNmSz = railW <= 360 ? 16 : 18;
        const nmFontU = dmSmooth(dmClamp(foldAmt / 0.45, 0, 1));
        const nmFs = dmLerp(baseNmSz, 12, nmFontU);
        setSt(r.nm, 'fontSize', foldAmt > 0.02 ? `${nmFs.toFixed(2)}px` : '', st, 'nmFs');
      }
    }
  }

  const barBot = syncInlineBarPosition({
    isWide,
    isDay,
    isPopOpen,
    deskShow: deskBarShow,
    deskY: deskBarY,
    deskOp: deskBarOp,
    mobBarAmt
  });
  if (isWide) {
    if (barBot > lowestBottom) lowestBottom = barBot;
    _dmLowestBottomRel = Math.min(railH, lowestBottom);
  }
}

function animateCardP(
  targetP,
  {
    instant = false,
    baseMs = 340,
    perCardMs = 135,
    maxMs = 940,
    durMs = null,
    ease = dmEaseInOutCubic,
    deferLayout = false,
    onStep = null,
    onDone = null
  } = {}
) {
  if (!ensureCardMorphReady()) return;
  const isDay = Boolean(S.DAY || S.LEGM);
  const closingBase = !isDay ? _dmClosingDayBase : null;
  const isMobPop = !WIDE() && !isDay && (_dmPopBase != null || _dmClosingPopBase != null);
  let minP = 0;
  let maxP = _dmCards.length - 1;
  if (isDay || closingBase != null) {
    const dayTrip = (isDay ? _dmDayTripId : _dmClosingDayTripId) || curTripId();
    const dayOff = _dmUnified && dayTrip === 'eurotour' ? _dmSplit : 0;
    const dayCnt = _dmUnified ? (dayTrip === 'eurotour' ? _dmCards.length - _dmSplit : _dmSplit) : _dmCards.length;
    minP = dayOff;
    maxP = dayOff + dayCnt;
  } else if (isMobPop) {
    const popTrip = _dmPopTripId || curTripId();
    const popOff = _dmUnified && popTrip === 'eurotour' ? _dmSplit : 0;
    const popCnt = _dmUnified ? (popTrip === 'eurotour' ? _dmCards.length - _dmSplit : _dmSplit) : _dmCards.length;
    minP = popOff;
    maxP = popOff + popCnt;
  }
  const clampedTarget = dmClamp(targetP, minP, maxP);
  _dmTargetP = clampedTarget;
  cancelCardMorphAnim();
  clearPopGlide();

  const startP = _dmP;
  const dist = Math.abs(clampedTarget - startP);
  if (instant || RM() || dist < 0.002) {
    if (onStep) onStep(1);
    layoutCardMorph(clampedTarget);
    if (_dmClosingDayBase != null && !S.DAY && !S.LEGM && clampedTarget <= minP + _dmClosingDayBase) {
      _dmClosingDayBase = null;
      _dmClosingTargetIdx = null;
      _dmClosingDayTripId = '';
      _dmClosingDayFrontH = 0;
    }
    if (_dmClosingPopBase != null && !_dmWasPopOpen && clampedTarget <= minP + _dmClosingPopBase) {
      _dmClosingPopBase = null;
      _dmPopTripId = '';
    }
    if (!deferLayout) syncMobileLayoutVars();
    if (onDone) onDone();
    return;
  }

  const dur = durMs != null ? durMs : Math.min(maxMs, baseMs + dist * perCardMs);
  const t0 = performance.now();
  const step = now => {
    const u = dmClamp((now - t0) / dur, 0, 1);
    const eased = ease(u);
    if (onStep) onStep(eased);
    layoutCardMorph(dmLerp(startP, clampedTarget, eased));
    if (u < 1) {
      _dmAnimRaf = requestAnimationFrame(step);
    } else {
      _dmAnimRaf = 0;
      if (_dmClosingDayBase != null && !S.DAY && !S.LEGM && clampedTarget <= minP + _dmClosingDayBase) {
        _dmClosingDayBase = null;
        _dmClosingTargetIdx = null;
        _dmClosingDayTripId = '';
        _dmClosingDayFrontH = 0;
      }
      if (_dmClosingPopBase != null && !_dmWasPopOpen && clampedTarget <= minP + _dmClosingPopBase) {
        _dmClosingPopBase = null;
        _dmPopTripId = '';
      }
      layoutCardMorph(clampedTarget);
      if (!deferLayout) syncMobileLayoutVars();
      if (onDone) onDone();
    }
  };
  _dmAnimRaf = requestAnimationFrame(step);
}

function refreshCardMorphMetrics(force = false) {
  if (!ensureCardMorphReady(force)) return;
  if (!WIDE() && (S.DAY || S.LEGM) && !document.body.classList.contains('pop-open') && _dmDayPopMix <= 0.001) {
    const front = $('#cards > .dm-day-front');
    if (front) {
      const fh = Math.ceil(front.offsetHeight);
      if (fh > 80) {
        _dmDayFrontH = fh;
        _dmDayFullH = fh;
        S._frontCardH = fh;
      }
    }
  }
  if (!WIDE() && (S.DAY || S.LEGM) && _dmDayPopMix > 0.001) {
    applyDayPopMorph(_dmDayPopMix, _dmDayPopH || readMobilePopH());
  }
  layoutCardMorph(_dmP);
  syncMobileLayoutVars();
}

function syncMobileLayoutVars(opts = {}) {
  if (WIDE()) {
    S._mobTabDockH = 0;
    _lastMobDockH = 0;
    return;
  }
  const isDay = Boolean(S.DAY || S.LEGM);
  const popEl = $('#pop');
  const isPopOpen = Boolean(
    document.body.classList.contains('pop-open') && popEl && popEl.classList.contains('on')
  );
  const tripId = curTripId();
  const offset = tripBaseOffset(tripId);
  const count = activeTripCardCount(tripId);
  const targetC = Math.max(0, Math.min(S.cur || 0, Math.max(0, count - 1)));
  const unifiedIdx = offset + targetC;

  let dockH = 0;
  if (!isPopOpen) {
    if (isDay) {
      dockH = MM_TAB_VISIBLE_H;
    } else {
      const localTargetP = _dmTargetP - offset;
      const hasTabs = targetC > 0 || (localTargetP > 0.01 && localTargetP < count);
      dockH = hasTabs ? MM_TAB_VISIBLE_H : 0;
    }
  }

  let frontH = S._frontCardH || 0;
  if (isDay) {
    if (_dmDayFullH > 80) frontH = _dmDayFullH;
    else if (_dmDayFrontH > 80) frontH = _dmDayFrontH;
  } else if (_dmFullH[unifiedIdx] > 80) {
    frontH = _dmFullH[unifiedIdx];
  }

  const changed = dockH !== _lastMobDockH || (frontH > 0 && frontH !== _lastMobFrontH);
  S._mobTabDockH = dockH;
  _lastMobDockH = dockH;
  if (frontH > 0) {
    S._frontCardH = frontH;
    _lastMobFrontH = frontH;
  }
  if (changed && (!opts || !opts.fromLayout)) {
    layout({ fromStack: true, fromPopClose: Boolean(opts && opts.fromPopClose) });
  }
}

export function syncViewportCardsMode(crossed = false) {
  const cards = $('#cards');
  if (!cards) return;
  if (crossed) {
    cancelAllMorphInput({ clearCoast: true });
    clearPopGlide();
    resetDayPopMorph({ clearStyles: true });
    resetTopDockTransform({ restorePreview: true });
    if (!cards.querySelector('.card2.ov-card') && S.ch) {
      cleanupElevCharts(cards);
      cards.innerHTML = S.ch;
      syncActiveOffId();
      syncInlineBar();
      paintWx();
      updOff();
    }
    _dmActive = false;
    _dmUnified = false;
    _dmSplit = 0;
    _dmMeasureKey = '';
    _dmTopH = 0;
    _dmBarH = 0;
    _dmBarMode = '';
    _dmPopBase = null;
    _dmClosingPopBase = null;
    _dmPopTripId = '';
    _dmWasPopOpen = false;
    ensureCardMorphReady(true);
    const tid = curTripId();
    if (S.DAY) {
      const baseC = activeDayBaseIdx();
      _dmDayBase = baseC;
      _dmDayTripId = tid;
      _dmFromDayBase = null;
      _dmDayOpenStartC = null;
      _dmClosingDayBase = null;
      _dmClosingTargetIdx = null;
      _dmClosingDayTripId = '';
      _dmClosingDayFrontH = 0;
      mountDayFront(dayCard(S.DAY), { instant: true });
      animateCardP(tripBaseOffset(tid) + activeTripCardCount(tid), { instant: true });
    } else if (S.LEGM) {
      const baseC = activeDayBaseIdx();
      _dmDayBase = baseC;
      _dmDayTripId = tid;
      _dmFromDayBase = null;
      _dmDayOpenStartC = null;
      _dmClosingDayBase = null;
      _dmClosingTargetIdx = null;
      _dmClosingDayTripId = '';
      _dmClosingDayFrontH = 0;
      mountDayFront(legCard(S.LEGM), { instant: true });
      animateCardP(tripBaseOffset(tid) + activeTripCardCount(tid), { instant: true });
    } else {
      removeDayFront(true);
      _dmDayBase = null;
      _dmDayTripId = '';
      _dmFromDayBase = null;
      _dmDayOpenStartC = null;
      _dmClosingDayBase = null;
      _dmClosingTargetIdx = null;
      _dmClosingDayTripId = '';
      _dmClosingDayFrontH = 0;
      const popEl = $('#pop');
      const isPopOpen = Boolean(
        !WIDE() &&
          document.body.classList.contains('pop-open') &&
          popEl &&
          popEl.classList.contains('on')
      );
      if (isPopOpen) {
        const baseC = Math.max(0, Math.min(S.cur || 0, Math.max(0, activeTripCardCount(tid) - 1)));
        _dmPopBase = baseC;
        _dmPopTripId = tid;
        _dmWasPopOpen = true;
        _dmLastPopH = readMobilePopH();
        animateCardP(tripBaseOffset(tid) + baseC + 1, { instant: true });
      } else {
        animateCardP(unifiedPFor(tid, S.cur || 0), { instant: true });
      }
    }
    syncCardStack({ instant: true });
    return;
  }
  refreshCardMorphMetrics(false);
}

export function syncCardStack(opts = {}) {
  const cards = $('#cards');
  if (!cards) return;
  const dock = $('#catDock');
  if (dock && !dock.hidden) dock.hidden = true;

  const isWide = WIDE();
  const wantUnified = isUnifiedRail();
  const tripId = curTripId();
  const isDayOrLeg = Boolean(S.DAY || S.LEGM);
  const popEl = !isWide ? $('#pop') : null;
  const isPopOpen = Boolean(
    !isWide &&
      document.body.classList.contains('pop-open') &&
      popEl &&
      popEl.classList.contains('on')
  );

  document.body.classList.remove('cat-dock-pad');
  document.body.classList.toggle('stack-day', !isWide && isDayOrLeg);
  document.body.classList.toggle('stack-base', !isWide && !isDayOrLeg);

  const modeChanged = _dmWide !== isWide || _dmUnified !== wantUnified;
  const tripChanged = modeChanged || (!wantUnified && _dmTripId !== tripId);

  if (wantUnified && !modeChanged && _dmTripId !== tripId) {
    // Unified rail already holds both trips — sync active trip, clear #topGhost & .cur with zero reset!
    _dmTripId = tripId;
    _dmTopPreviewTrip = '';
    resetTopDockTransform({ restorePreview: false });
    _dmPopBase = null;
    _dmClosingPopBase = null;
    _dmPopTripId = '';
    _dmWasPopOpen = false;
    if (isDayOrLeg) {
      _dmDayBase = activeDayBaseIdx();
      _dmDayTripId = tripId;
    }
    if (!opts || !opts.keepUnifiedP) {
      const landLocal =
        isDayOrLeg
          ? activeTripCardCount(tripId)
          : opts && typeof opts.targetP === 'number' && Number.isFinite(opts.targetP)
            ? opts.targetP
            : S.cur || 0;
      const landP = tripBaseOffset(tripId) + landLocal;
      if (!_dmAnimRaf && !_dmWheelRaf && !_dmDragActive) {
        _dmP = landP;
        _dmTargetP = landP;
      }
    }
    const activeCur =
      opts && typeof opts.targetP === 'number' && Number.isFinite(opts.targetP)
        ? Math.round(opts.targetP)
        : S.cur || 0;
    setCardCurClassOnly(activeCur, tripId);
    if (!_dmAnimRaf && !_dmWheelRaf && !_dmDragActive) layoutCardMorph(_dmP);
    syncMobileLayoutVars(opts);
    return;
  }

  if (tripChanged) {
    cancelAllMorphInput({ clearCoast: true });
    clearPopGlide();
    resetTopDockTransform({ restorePreview: false });
    _dmTopPreviewTrip = '';
    removeDayFront(true);
    _dmDayBase = isDayOrLeg ? activeDayBaseIdx() : null;
    _dmDayTripId = isDayOrLeg ? tripId : '';
    _dmFromDayBase = null;
    _dmDayOpenStartC = null;
    _dmClosingDayBase = null;
    _dmClosingTargetIdx = null;
    _dmClosingDayTripId = '';
    _dmClosingDayFrontH = 0;
    _dmPopBase = null;
    _dmClosingPopBase = null;
    _dmPopTripId = '';
    _dmWasPopOpen = false;
    _dmBarMode = '';
    ensureCardMorphReady(true, tripId);
    const landLocal =
      isDayOrLeg
        ? activeTripCardCount(tripId)
        : opts && typeof opts.targetP === 'number' && Number.isFinite(opts.targetP)
          ? opts.targetP
          : S.cur || 0;
    const landP = tripBaseOffset(tripId) + landLocal;
    _dmP = landP;
    _dmTargetP = landP;
    const activeCur = Math.round(landLocal);
    setCardCurClassOnly(activeCur, tripId);
    layoutCardMorph(_dmP);
    syncMobileLayoutVars(opts);
    return;
  }

  if (!ensureCardMorphReady(false, tripId)) return;

  if (isWide) {
    if (_dmDayPopMix > 0.001 || _dmDayPopRaf) resetDayPopMorph({ clearStyles: true });
    _dmWasPopOpen = false;
    _dmPopBase = null;
    _dmClosingPopBase = null;
    _dmPopTripId = '';
    if (!_dmAnimRaf && !_dmWheelRaf && !_dmDragActive) layoutCardMorph(_dmP);
    syncMobileLayoutVars(opts);
    return;
  }

  // Mobile (< 760px) 3-layer & 2-layer #pop stack coordination
  const popH = isPopOpen ? readMobilePopH() : 0;
  const wasPopOpen = _dmWasPopOpen;
  const popHChanged = isPopOpen && wasPopOpen && Math.abs(popH - _dmLastPopH) >= 1;
  _dmWasPopOpen = isPopOpen;
  if (isPopOpen) _dmLastPopH = popH;

  if (isDayOrLeg) {
    _dmPopBase = null;
    _dmClosingPopBase = null;
    _dmPopTripId = '';
    clearPopGlide();
    if (isPopOpen && (Boolean(opts && opts.fromPopOpen) || !wasPopOpen || _dmDayPopTargetMix < 0.5)) {
      animateDayPopMorph({
        targetMix: 1,
        targetPopH: popH,
        durMs: 380,
        instant: RM() || Boolean(opts && opts.instant)
      });
    } else if (
      isPopOpen &&
      (Boolean(opts && opts.fromPopSwap) || Math.abs(popH - _dmDayPopTargetH) >= 1)
    ) {
      animateDayPopMorph({
        targetMix: 1,
        targetPopH: popH,
        durMs: 280,
        instant: RM() || Boolean(opts && opts.instant)
      });
    } else if (!isPopOpen && (wasPopOpen || _dmDayPopMix > 0.001 || _dmDayPopTargetMix > 0.001)) {
      const smoothClose = Boolean(opts && opts.fromPopClose) && !RM() && !(opts && opts.instant);
      animateDayPopMorph({
        targetMix: 0,
        targetPopH: _dmDayPopH || _dmLastPopH,
        durMs: 360,
        instant: !smoothClose,
        onDone: () => {
          syncMobileLayoutVars({ fromPopClose: Boolean(opts && opts.fromPopClose) });
        }
      });
    } else if (!_dmAnimRaf && !_dmDragActive && !_dmDayPopRaf) {
      layoutCardMorph(_dmP);
    }
    syncMobileLayoutVars(opts);
    return;
  }

  // Mobile Base/Overview 2-layer stack when #pop opens / swaps / closes
  const tripOff = tripBaseOffset(tripId);
  const tripCnt = activeTripCardCount(tripId);
  if (isPopOpen && !wasPopOpen) {
    const baseC = Math.max(0, Math.min(S.cur || 0, Math.max(0, tripCnt - 1)));
    _dmPopBase = baseC;
    _dmPopTripId = tripId;
    _dmClosingPopBase = null;
    animateCardP(tripOff + baseC + 1, { instant: RM(), durMs: 380, ease: dmEaseOutQuart });
    syncMobileLayoutVars(opts);
    return;
  }
  if (isPopOpen && wasPopOpen) {
    if (Boolean(opts && opts.fromPopSwap) || popHChanged) {
      startPopGlide(380);
    }
    if (!_dmAnimRaf && !_dmDragActive) layoutCardMorph(_dmP);
    syncMobileLayoutVars(opts);
    return;
  }
  if (!isPopOpen && wasPopOpen) {
    const prevPopBase =
      _dmPopBase != null ? _dmPopBase : Math.max(0, Math.min(S.cur || 0, Math.max(0, tripCnt - 1)));
    _dmPopBase = null;
    _dmClosingPopBase = prevPopBase;
    const landC = Math.max(0, Math.min(S.cur || 0, Math.max(0, tripCnt - 1)));
    animateCardP(tripOff + landC, {
      instant: RM() || !(opts && opts.fromPopClose),
      durMs: 360,
      ease: dmEaseOutQuart,
      onDone: () => {
        _dmClosingPopBase = null;
        _dmPopTripId = '';
        layoutCardMorph(_dmP);
        syncMobileLayoutVars();
      }
    });
    syncMobileLayoutVars(opts);
    return;
  }

  if (!_dmAnimRaf && !_dmDragActive) layoutCardMorph(_dmP);
  syncMobileLayoutVars(opts);
}

export function setRailTripHandler(fn) {
  _railTripHandler = typeof fn === 'function' ? fn : null;
}

function curTripId() {
  return (S.TRIP && S.TRIP.id) || 'eurotour';
}

function tripStepNeighbor(dir) {
  if (!Array.isArray(S.TRIPS) || S.TRIPS.length < 2) return null;
  const idx = S.TRIPS.findIndex(t => t && t.id === curTripId());
  if (idx < 0) return null;
  return S.TRIPS[idx + dir] || null;
}

function hasUnifiedRail() {
  return (
    Array.isArray(S.TRIPS) &&
    S.TRIPS.length > 1 &&
    Boolean(getTripCore('istanbul')) &&
    Boolean(getTripCore('eurotour'))
  );
}

function cardEls(cards = $('#cards')) {
  return cards ? [...cards.querySelectorAll('.card2')] : [];
}

function findCardEl(c, tripId = curTripId(), cards = $('#cards')) {
  if (!cards) return null;
  if (typeof c !== 'number') return c;
  return (
    cards.querySelector(`.card2[data-trip-id="${tripId}"][data-c="${c}"]`) ||
    cardEls(cards)[CI(c, tripId)] ||
    null
  );
}

export function syncActiveOffId() {
  const active = curTripId();
  const btns = [...document.querySelectorAll('[data-off-trip]')];
  if (!btns.length) return;
  btns.forEach(btn => {
    if (btn.dataset.offTrip === active) btn.id = 'offb';
    else if (btn.id === 'offb') btn.removeAttribute('id');
  });
}

export function syncInlineBar() {
  const bar = $('#euroInlineBar');
  if (!bar) return;
  const vp = bar.querySelector('[data-ib="vp"]');
  if (vp) {
    vp.classList.toggle('on', !!S.VP_ON);
    vp.setAttribute('aria-pressed', String(!!S.VP_ON));
  }
  const vault = bar.querySelector('[data-ib="vault"]');
  if (vault) {
    const u = isVaultUnlocked();
    const was = vault.classList.contains('unlocked');
    if (was !== u || !vault.firstElementChild) {
      vault.classList.toggle('unlocked', u);
      vault.innerHTML = svgI(u ? 'unlock' : 'lock');
      vault.title = u ? 'Брони и билеты (открыто)' : 'Брони и билеты';
    }
  }
  const activeEuro = curTripId() === 'eurotour';
  bar.querySelectorAll('.sg').forEach((sg, j) => {
    sg.classList.toggle('on', !activeEuro || S.cur === 0 || j === S.cur - 1);
    let hasSel = false;
    sg.querySelectorAll('.dy').forEach(e => {
      const isSel = activeEuro && e.dataset.d === S.DAY;
      e.classList.toggle('sel', isSel);
      if (isSel) hasSel = true;
    });
    sg.classList.toggle('has-sel', hasSel);
  });
}

function triggerRailTripSwitch(tripId, opts = {}) {
  if (!tripId || tripId === curTripId() || !_railTripHandler || _railSwitchBusy) return;
  _railSwitchBusy = true;
  Promise.resolve(_railTripHandler(tripId, { fromRail: true, ...opts })).finally(() => {
    _railSwitchBusy = false;
    syncActiveOffId();
    syncInlineBar();
    scheduleRailDock();
  });
}

function updateRailDock() {
  _railDockRaf = 0;
  if (!_dmAnimRaf && !_dmWheelRaf && !_dmDragActive) {
    resetTopDockTransform({ restorePreview: false });
  }
  const cards = $('#cards');
  if (cards && cards.style.getPropertyValue('--rail-clip')) cards.style.removeProperty('--rail-clip');
  refreshCardMorphMetrics(false);
  syncCardStack();
}

function scheduleRailDock() {
  if (_railDockRaf) return;
  _railDockRaf = requestAnimationFrame(updateRailDock);
}

export function scrollRailToTrip(tripId, { smooth = true, targetC = 0 } = {}) {
  if (!hasUnifiedRail()) return false;
  const cards = $('#cards');
  if (!cards) return false;
  if (S.DAY || S.LEGM) {
    S.DAY = null;
    S.lastDay = null;
    S.LEGM = null;
    markStrip();
    removeDayFront(true);
    _dmDayBase = null;
    _dmDayTripId = '';
    _dmFromDayBase = null;
    _dmDayOpenStartC = null;
    _dmClosingDayBase = null;
    _dmClosingTargetIdx = null;
    _dmClosingDayTripId = '';
    _dmClosingDayFrontH = 0;
    document.body.classList.remove('cat-dock-pad', 'stack-day');
  }
  if (!cards.querySelector('.card2.ov-card') && S.ch) {
    cleanupElevCharts(cards);
    cards.innerHTML = S.ch;
    paintWx();
    updOff();
  }
  syncActiveOffId();
  syncInlineBar();
  const useSmooth = !!smooth && !RM();
  const wantUnified = isUnifiedRail();
  const tripChanged = !wantUnified && _dmTripId !== tripId;
  const localC = typeof targetC === 'number' && Number.isFinite(targetC) ? Math.max(0, targetC) : 0;
  ensureCardMorphReady(tripChanged, tripId);
  const landP = unifiedPFor(tripId, localC);
  if (tripChanged) {
    _dmP = landP;
    _dmTargetP = landP;
    layoutCardMorph(landP);
    syncMobileLayoutVars();
  } else {
    animateCardP(landP, { instant: !useSmooth });
  }
  return true;
}

export function resetCardsScroll() {
  cancelAllMorphInput({ clearCoast: true });
  cancelAnimationFrame(_railDockRaf);
  _railDockRaf = 0;
  clearPopGlide();
  removeDayFront(true);
  _dmDayBase = null;
  _dmDayTripId = '';
  _dmFromDayBase = null;
  _dmDayOpenStartC = null;
  _dmClosingDayBase = null;
  _dmClosingTargetIdx = null;
  _dmClosingDayTripId = '';
  _dmClosingDayFrontH = 0;
  _dmPopBase = null;
  _dmClosingPopBase = null;
  _dmPopTripId = '';
  _dmWasPopOpen = false;
  resetTopDockTransform({ restorePreview: false });
  _dmTopPreviewTrip = '';
  document.body.classList.remove('cat-dock-pad', 'stack-day');
  const cards = $('#cards');
  if (!cards) return;
  cards.style.scrollSnapType = '';
  cards.style.removeProperty('--rail-clip');
  cards.scrollTop = 0;
  cards.scrollLeft = 0;
}

function animateCards(dx = 0, baseDelay = 0) {
  const cards = $('#cards');
  if (!cards) return;
  [...cards.children].forEach((c, i) => {
    if (!c.classList.contains('card2')) return;
    if (dx) {
      c.style.setProperty('--dx', dx * 28 + 'px');
      c.style.setProperty('--dy', '0px');
    }
    animateEl(c, baseDelay + Math.min(i, 5) * 35);
  });
}

function coreDayGrad(core, k) {
  const dp = (core && core.DAYPLAN) || {};
  const bArr = (core && core.B) || [];
  const sg = (core && core.STRIP_GRAD) || {};
  const bi = dp[k] ? dp[k].b : 0;
  const fallbackCc = (bArr[bi] && bArr[bi].cc) || 'fr';
  const raw = sg[k] && sg[k].length ? sg[k] : [[fallbackCc, 1]];
  if (raw.length === 1) {
    const c = raw[0][0];
    return `linear-gradient(90deg,var(--c-${c}) 0%,var(--c-${c}) 100%)`;
  }
  const tot = raw.reduce((s, [, f]) => s + (Number(f) || 0), 0) || 1;
  const segs = [];
  let acc = 0;
  for (const [c, f] of raw) {
    const start = (acc / tot) * 100;
    acc += Number(f) || 0;
    const end = (acc / tot) * 100;
    segs.push({ c, start, end, mid: (start + end) * 0.5 });
  }
  const BLEND_HALF = 14;
  const stops = [];
  segs.forEach((seg, i) => {
    const s = i === 0 ? 0 : Math.min(seg.mid, seg.start + BLEND_HALF);
    const e = i === segs.length - 1 ? 100 : Math.max(seg.mid, seg.end - BLEND_HALF);
    stops.push(`var(--c-${seg.c}) ${s.toFixed(1)}%`);
    if (e > s + 0.2) stops.push(`var(--c-${seg.c}) ${e.toFixed(1)}%`);
  });
  return `linear-gradient(90deg,${stops.join(',')})`;
}

function dayGrad(k) {
  return coreDayGrad(D, k);
}

export function markStrip() {
  document.querySelectorAll('#strip .sg').forEach(sg => {
    let hasSel = false;
    sg.querySelectorAll('.dy').forEach(e => {
      const isSel = e.dataset.d === S.DAY;
      e.classList.toggle('sel', isSel);
      if (isSel) hasSel = true;
    });
    sg.classList.toggle('has-sel', hasSel);
  });
  syncInlineBar();
}

export function initStrip() {
  const strip = $('#strip');
  if (!strip) return;
  if (isSingleBase() && D.B.length) {
    const b0 = D.B[0];
    strip.innerHTML = (b0.days || [])
      .map(
        (d, idx) =>
          `<div class="sg${d.d === TD0 ? ' has-now' : ''}" style="--n:1" data-i="${idx + 1}" data-d="${d.d}"><button class="dy${isPast(d.d) ? ' past' : ''}${d.d === TD0 ? ' now' : ''}" data-d="${d.d}" aria-label="${d.d} · ${escH(d.t)}"></button><small>${d.d.split('.')[0]}</small></div>`
      )
      .join('');
  } else {
    strip.innerHTML = D.B.map(
      (b, i) =>
        `<div class="sg${b.days.some(d => d.d === TD0) ? ' has-now' : ''}" style="--n:${b.days.length}" data-i="${i + 1}">${b.days
          .map(
            d =>
              `<button class="dy${isPast(d.d) ? ' past' : ''}${d.d === TD0 ? ' now' : ''}" data-d="${d.d}" aria-label="${d.d} · ${escH(d.t)}"></button>`
          )
          .join('')}<small>${b.days[0].d.split('.')[0]}</small></div>`
    ).join('');
  }

  document.querySelectorAll('#strip .dy').forEach(e => {
    if (D.DAYPLAN[e.dataset.d]) e.style.setProperty('--g', dayGrad(e.dataset.d));
  });

  strip.onclick = e => {
    const s = e.target.closest('.dy');
    if (s) {
      if (WIDE() && S.POPLL) hidePop();
      if (S.DAY === s.dataset.d) {
        exitDay(isSingleBase() ? 1 : D.DAYPLAN[S.DAY].b + 1);
      } else {
        selectDay(s.dataset.d);
      }
    }
  };
}

export function elvHtml(k, walk) {
  return elevMarkup(k, !!walk);
}

function dayWxHtml(k, p, b) {
  const f = S.WX && S.WX.b && fmtD(S.WX.b[p.b], iso(k));
  const wic = f ? WIc(f.w) : WIc(normWxCode(b && b.wn));
  const tzOff = S.TRIP && Number.isFinite(S.TRIP.tzOffset) ? S.TRIP.tzOffset : 1;
  const ss = sunset(k, b.ll, tzOff);
  const wx = f
    ? `<b class="v">${f.mx}° / ${f.mn}°</b><small>${f.mn <= 1 ? 'гололёд' : 'прогноз'} · закат ${ss}</small>`
    : `<b class="v">${b.w}</b><small>норма · закат ${ss}</small>`;
  const wxd = S.WXERR
    ? `<i class="wxd" title="Нет сети${f ? ' · прогноз от ' + dtf(S.WX.t) : ''}" aria-label="нет сети"></i>`
    : '';
  return `${wic}<span>${wx}</span>${wxd}`;
}

export function dayCard(k, { inline = false, dayNum = 0 } = {}) {
  const p = D.DAYPLAN[k];
  const b = D.B[p.b];
  const d = b.days.find(x => x.d === k);
  const r = D.DAYR[k] || { km: 0 };
  const dd = k.split('.')[0];
  const cnt = stopsOf(k).filter(s => s.s).length;
  const wkm = WALK_DAY_KM(k);
  const wup = WALK_DAY_UP(k);
  const wkmS = wkm >= 0.3 ? wkm.toFixed(1).replace('.', ',') : '';
  const hasBoat = (D.LIFT || []).some(l => l.d === k && l.kind === 'boat');
  const isBoat = p.mode === 'boat';
  const dk = !r.km || p.walk === 1;
  const isBus = p.mode === 'bus';
  const isTrn = p.mode === 'trn' || isBus || isBoat;
  const wmin =
    wkm > 0
      ? Math.max(5, Math.round(((wkm / 4.2) * 60 + (wup > 50 ? (wup / 600) * 60 : 0)) / 5) * 5)
      : 0;
  const wh = Math.floor(wmin / 60);
  const wmm = wmin % 60;
  const wtS = wh ? (wmm ? `${wh} ч ${wmm} мин` : `${wh} ч`) : `${wmm} мин`;
  const upS = wup > 50 ? ` ↑${wup} м` : '';
  const drv = isBoat
    ? `<b class="v">${D.TRN_DAY[k] || (r.km ? r.km + ' км' : 'паром')}</b><small>${wkmS ? `+${wkmS} км${upS ? ' ·' + upS : ' пешком'}` : 'паром и пешком'}</small>`
    : dk
      ? wkmS
        ? `<b class="v">${wkmS} км</b><small>${wtS}${upS ? ' ·' + upS : hasBoat ? ' · паром' : ' пешком'}</small>`
        : `<b class="v">пешком</b><small>${hasBoat ? 'и паром' : 'и транспорт'}</small>`
      : isTrn
        ? `<b class="v">${D.TRN_DAY[k] || r.km + ' км'}</b><small>${wkmS ? `+${wkmS} км${upS}` : hasBoat ? 'паром, транспорт' : isBus ? 'автобус / такси' : 'поезда / канатки'}</small>`
        : wkmS
          ? `<b class="v">${r.km} км · ${durS(r)}</b><small>+${wkmS} км${upS ? ' ·' + upS : ' пешком'}</small>`
          : `<b class="v">${r.km} км</b><small>${dur(r)}</small>`;

  const ix0 = S.SEQ.findIndex(x => x.d === k);
  const last = ix0 === S.SEQ.length - 1;
  const drvIco = isBoat ? 'boat' : dk ? (hasBoat && !wkmS ? 'boat' : 'wlk') : isBus ? 'bus' : isTrn ? 'trn' : 'car';

  const isEuroLast = (!S.TRIP || S.TRIP.id === 'eurotour') && k === '8.02';
  const isSingleFirst = inline && ix0 === 0;
  const isSingleLast = inline && last;
  const ov = S.TRIP && S.TRIP.overview;
  const subTail = isEuroLast
    ? 'вылет из Будапешта (BUD)'
    : isSingleLast && ov && ov.outSub
      ? 'вылет · ' + escH(ov.outSub)
      : isSingleFirst && ov && ov.inSub
        ? 'прилёт · ' + escH(ov.inSub)
        : 'база: ' + shortN(b.n);

  const elvBlock = inline ? (D.ELEV && D.ELEV[k] ? elvHtml(k, p.walk === 1) : '') : elvHtml(k, p.walk === 1);
  const headRight = inline
    ? `<div class="nts"><strong>${dayNum || ix0 + 1}</strong>день</div>`
    : `<button class="x" data-xday aria-label="К базе">${svgI('x', '')}</button>`;
  const hasNextBtn = !last || !!tripStepNeighbor(1);
  const navBtns = inline
    ? ''
    : `<div class="act-dock"><button class="act-dk" data-seq="${ix0 - 1}" aria-label="${ix0 > 0 ? 'Назад' : 'К обзору'}">${svgI('cl')}</button>${hasNextBtn ? `<button class="act-dk" data-seq="${ix0 + 1}" aria-label="${last ? 'К следующей поездке' : 'Дальше'}">${svgI('cr')}</button>` : ''}</div>`;

  return `<article class="card2" data-ctry="${ctB(p.b)}"${inline ? ` data-daycard="${k}"` : ''}><div class="chd"><div class="num numc" style="--cc:var(--c-${ctB(p.b)})">${dd}</div><div><div class="nm one">${d.t}</div><div class="sub one">${d.wd} · ${subTail}</div></div>${headRight}</div><div class="cbd-wrap"><div class="cbd">
<div class="row dr2"><div>${svgI(drvIco)}<span>${drv}</span></div><div data-wxday="${k}">${dayWxHtml(k, p, b)}</div></div>${k === TD0 && nowLine(k) ? `<div class="nowl" data-k="${k}">${nowLine(k)}</div>` : ''}${elvBlock}
<div class="acts"><button class="btn btn-primary" data-dsh="${k}" data-t="pl">Места <span>${cnt}</span></button><button class="btn btn-secondary" data-dsh="${k}" data-t="days"><i class="ll">Расписание</i><i class="sl">План</i></button>${navBtns}</div></div></div></article>`;
}

function toB(i) {
  const b = legB(i);
  const tr = !!(b.leg.trn || b.leg.bus);
  const dst = i === D.B.length ? D.AIR_OUT : b.ll;
  const d0 = b.days && b.days[0] && b.days[0].d;
  const dpS = d0 && D.DAYPLAN[d0] ? D.DAYPLAN[d0].s : [];
  const dWalks = !tr && d0 ? (D.WALK || []).filter(w => w.d === d0 && w.p) : [];
  const wp = tr
    ? ''
    : [
        ...new Set(
          [...b.en]
            .sort(byC)
            .filter(s => !dpS.includes('~' + s[0]))
            .map(s => {
              let p = D.PARK[s[0]];
              if (!p && dWalks.length) {
                let bd = 1.2;
                for (const w of dWalks) {
                  const d = hv([s[1], s[2]], w.p);
                  if (d <= bd) {
                    bd = d;
                    p = w.p;
                  }
                }
              }
              return (p ? p[0] : s[1]) + ',' + (p ? p[1] : s[2]);
            })
        )
      ].join('|');
  const u =
    'https://www.google.com/maps/dir/?api=1&travelmode=' +
    (tr ? 'transit' : 'driving') +
    '&destination=' +
    dst.join(',') +
    (wp ? '&waypoints=' + encodeURIComponent(wp) : '');
  return `<a class="btn btn-secondary" style="text-decoration:none" href="${u}" target="_blank" rel="noopener">В путь<span>→</span></a>`;
}

const goU = b =>
  'https://www.google.com/maps/dir/?api=1&travelmode=' +
  (b.leg.trn || b.leg.bus ? 'transit' : 'driving') +
  '&destination=' +
  b.ll.join(',');

export function legCard(i) {
  const b = legB(i);
  const d = b.days[0];
  const bus = !!b.leg.bus;
  const tr = !!b.leg.trn;
  const modeLabel = bus ? 'автобус' : tr ? 'поезд' : 'перегон';
  const modeIcon = bus ? 'bus' : tr ? 'trn' : 'car';
  const destName = String(shortN(b.n)).replace(/\s+Будапешт\s*\(BUD\)/i, ' BUD');
  return `<article class="card2 leg" data-ctry="${ctB(Math.min(i, D.B.length - 1))}"><div class="chd" style="grid-template-columns:1fr auto"><div><div class="nm">${shortN(D.B[i - 1].n)} → ${destName}</div><div class="sub">${modeLabel} · ${d.wd}, ${d.d}</div></div><button class="x" data-xleg aria-label="К базе">${svgI('x', '')}</button></div><div class="cbd-wrap"><div class="cbd">
<div class="row"><div>${svgI(modeIcon)}<span><b>${b.leg.t} · ${b.leg.k}</b><small>${b.leg.v}</small></span></div></div>${elvHtml(i === D.B.length ? '8.02' : 'L' + i)}
<div class="acts">${b.en.length ? `<button class="btn btn-primary" data-sh="${i}" data-t="pl" data-leg="1">Места по пути <span>${b.en.length}</span></button>` : `<span style="flex:1;align-self:center;font-size:12px;color:var(--color-neutral-500)">Прямой переезд</span>`}${toB(i)}</div></div></div></article>`;
}

function singleBaseOverviewBounds() {
  const b0 = D.B[0];
  if (!b0) return L.latLngBounds(D.routeAll);
  const nonPln = b0.all.filter(s => s[3] !== 'pln').map(s => [s[1], s[2]]);
  const lls = [
    b0.ll,
    ...(nonPln.length ? nonPln : b0.all.map(s => [s[1], s[2]])),
    ...(D.LIFT || []).flatMap(l => l.c),
    ...(D.WALK || []).flatMap(w => w.c)
  ].filter(Boolean);
  return L.latLngBounds(lls.length ? lls : D.routeAll.length ? D.routeAll : [b0.ll]);
}

function runDayOrLegClose({ targetIdx, prevDayBase, prevDayTrip, prevFrontH, anim = true, preserveBridge = false }) {
  _dmDayBase = null;
  _dmDayTripId = '';
  _dmFromDayBase = null;
  _dmDayOpenStartC = null;
  _dmClosingDayBase = prevDayBase;
  _dmClosingTargetIdx = targetIdx;
  _dmClosingDayTripId = prevDayTrip;
  _dmClosingDayFrontH = prevFrontH;
  _dmPopBase = null;
  _dmClosingPopBase = null;
  _dmPopTripId = '';
  _dmWasPopOpen = false;
  if (S.POPLL) hidePop({ instant: true });
  const runInstant = !anim || RM();
  removeDayFront(runInstant);
  document.body.classList.remove('cat-dock-pad', 'stack-day');

  const blendOutActive = !runInstant && prevDayBase != null && targetIdx > prevDayBase;
  if (blendOutActive) {
    _dmBaseBlendFrom = prevDayBase;
    _dmBaseBlendTo = null;
    _dmBaseBlendU = 0;
  }

  const startUnfold = () => {
    _dmDayCloseTimer = null;
    if (S.DAY || S.LEGM) return;
    const fSeq = ++_dmFocusSeq;
    const tripId = curTripId();
    if (!ensureCardMorphReady(false, tripId)) return;
    if (!preserveBridge) _dayBrowseBridge = null;
    S.OV_CTRY = null;
    S.cur = targetIdx;
    S.LEG = false;
    setCardCurClassOnly(targetIdx, tripId);

    const destP = unifiedPFor(tripId, targetIdx);
    animateCardP(destP, {
      instant: runInstant,
      baseMs: 320,
      perCardMs: 55,
      maxMs: 740,
      deferLayout: !runInstant,
      onStep: blendOutActive
        ? u => {
            _dmBaseBlendU = dmSmooth(u);
          }
        : null,
      onDone: () => {
        _dmClosingDayBase = null;
        _dmClosingTargetIdx = null;
        _dmClosingDayTripId = '';
        _dmClosingDayFrontH = 0;
        _dmBaseBlendFrom = null;
        _dmBaseBlendTo = null;
        _dmBaseBlendU = 1;
        layoutCardMorph(_dmP);
        if (runInstant) {
          if (fSeq === _dmFocusSeq && !S.DAY && !S.LEGM && curTripId() === tripId) {
            focus(targetIdx, anim, false);
          }
          return;
        }
        scheduleDeferredFocus(targetIdx, fSeq, tripId, { anim, preserveBridge });
      }
    });
  };

  if (runInstant) {
    startUnfold();
  } else {
    // Keep all n tabs rock-steady while .dm-day-front fades away (110ms head-start), then unfold right-tabs-first!
    layoutCardMorph(_dmP);
    _dmDayCloseTimer = setTimeout(startUnfold, 110);
  }
}

export function selectDay(k, anim = true) {
  if (!D.DAYPLAN[k]) return;
  cancelSheetCardSync();
  const keepSpring = S.DAY || S.LEGM ? _dmTabSpring : null;
  closeBookingPopover();
  cancelAllMorphInput({ clearCoast: true });
  _dayBrowseBridge = null;
  S.OV_CTRY = null;
  syncOvCtryPressed();
  const wasDayOrLeg = Boolean(S.DAY || S.LEGM);
  const prevDayBase = wasDayOrLeg ? _dmDayBase : null;
  S.lastDay = k;
  S.FLY_ANIM = anim;
  S.DAY = k;
  S.LEGM = null;
  S.LEG = false;
  const single = isSingleBase();
  S.cur = D.DAYPLAN[k].b + 1;
  setCtry(ctB(D.DAYPLAN[k].b));
  hidePop({ instant: true });
  closeSheet();
  resetTopDockTransform({ restorePreview: true });
  if (single) {
    document.querySelectorAll('#strip .sg').forEach(e => e.classList.toggle('on', e.dataset.d === k));
  } else {
    document.querySelectorAll('#strip .sg').forEach((e, j) => e.classList.toggle('on', j === S.cur - 1));
  }
  markStrip();
  const cards = $('#cards');
  if (!cards.querySelector('.card2.ov-card') && S.ch) {
    cleanupElevCharts(cards);
    cards.innerHTML = S.ch;
    syncActiveOffId();
    syncInlineBar();
    paintWx();
    updOff();
  }
  const activeBaseC = activeDayBaseIdx();
  const tid = curTripId();
  _dmFromDayBase = wasDayOrLeg && prevDayBase != null && prevDayBase !== activeBaseC ? prevDayBase : null;
  _dmClosingDayBase = null;
  _dmClosingTargetIdx = null;
  _dmClosingDayTripId = '';
  _dmClosingDayFrontH = 0;
  _dmPopBase = null;
  _dmClosingPopBase = null;
  _dmPopTripId = '';
  _dmWasPopOpen = false;
  _dmDayBase = activeBaseC;
  _dmDayTripId = tid;
  ensureCardMorphReady();
  const dayOff = tripBaseOffset(tid);
  const dayCnt = activeTripCardCount(tid);
  const startLocalP = dmClamp(_dmP - dayOff, 0, dayCnt);
  _dmDayOpenStartC = wasDayOrLeg ? null : Math.round(startLocalP);
  clearAllCardsCurClass();
  mountDayFront(dayCard(k), { instant: !anim || RM() || wasDayOrLeg, delayMs: 140 });
  if (anim && !RM()) {
    if (wasDayOrLeg && prevDayBase != null && prevDayBase !== activeBaseC) {
      startBaseBlend(prevDayBase, activeBaseC, { offset: dayOff, count: dayCnt, prevSpring: keepSpring });
    } else if (!wasDayOrLeg && activeBaseC < Math.floor(startLocalP)) {
      startBaseBlend(null, activeBaseC, { offset: dayOff, count: dayCnt });
    }
  }
  animateCardP(dayOff + dayCnt, {
    instant: !anim || RM(),
    baseMs: 300,
    perCardMs: 50,
    maxMs: 680,
    onDone: () => {
      _dmFromDayBase = null;
      _dmDayOpenStartC = null;
      layoutCardMorph(_dmP);
      syncMobileLayoutVars();
    }
  });
  syncCardStack();
  renderDay(anim);
  const st = stopsOf(k);
  const r = D.DAYR[k];
  const lf = D.LIFT.filter(l => l.d === k);
  const wk = D.WALK.filter(w => w.d === k);
  const xf = D.XFER[k] || [];
  const lls = [
    ...st.map(s => s.ll),
    ...dayPts(r),
    ...lf.flatMap(l => l.c),
    ...wk.flatMap(w => w.c),
    ...xf.map(x => x.ll)
  ];
  fly(L.latLngBounds(lls), 15, anim);
}

export function exitDay(i = 0, anim = true) {
  cancelSheetCardSync();
  closeBookingPopover();
  cancelAllMorphInput({ clearCoast: true });
  const prevDayBase = _dmDayBase != null ? _dmDayBase : activeDayBaseIdx();
  const prevDayTrip = _dmDayTripId || curTripId();
  const prevFrontH = _dmDayFrontH || S._frontCardH || 240;
  S.DAY = null;
  S.lastDay = null;
  markStrip();
  const targetIdx = isSingleBase() ? Math.min(i, 1) : Math.max(0, Math.min(i, D.B.length));
  runDayOrLegClose({
    targetIdx,
    prevDayBase,
    prevDayTrip,
    prevFrontH,
    anim,
    preserveBridge: true
  });
}

export function openLeg(i, anim = true, fromDay = true) {
  if (isSingleBase() || !legB(i) || i < 1) return;
  cancelSheetCardSync();
  const keepSpring = S.DAY || S.LEGM ? _dmTabSpring : null;
  closeBookingPopover();
  cancelAllMorphInput({ clearCoast: true });
  S.OV_CTRY = null;
  syncOvCtryPressed();
  const wasDayOrLeg = Boolean(S.DAY || S.LEGM);
  const prevDayBase = wasDayOrLeg ? _dmDayBase : null;
  S.DAY = null;
  S.lastDay = null;
  markStrip();
  S.LEGM = i;
  S.LEGD = !!fromDay;
  resetTopDockTransform({ restorePreview: true });
  document.body.classList.remove('cat-dock-pad', 'stack-day');
  const cards = $('#cards');
  const mountLegFront = () => {
    if (!cards.querySelector('.card2.ov-card') && S.ch) {
      cleanupElevCharts(cards);
      cards.innerHTML = S.ch;
      syncActiveOffId();
      syncInlineBar();
      paintWx();
      updOff();
    }
    const activeBaseC = activeDayBaseIdx();
    const tid = curTripId();
    _dmFromDayBase = wasDayOrLeg && prevDayBase != null && prevDayBase !== activeBaseC ? prevDayBase : null;
    _dmClosingDayBase = null;
    _dmClosingTargetIdx = null;
    _dmClosingDayTripId = '';
    _dmClosingDayFrontH = 0;
    _dmPopBase = null;
    _dmClosingPopBase = null;
    _dmPopTripId = '';
    _dmWasPopOpen = false;
    _dmDayBase = activeBaseC;
    _dmDayTripId = tid;
    ensureCardMorphReady();
    const dayOff = tripBaseOffset(tid);
    const dayCnt = activeTripCardCount(tid);
    const startLocalP = dmClamp(_dmP - dayOff, 0, dayCnt);
    _dmDayOpenStartC = wasDayOrLeg ? null : Math.round(startLocalP);
    clearAllCardsCurClass();
    mountDayFront(legCard(i), { instant: !anim || RM() || wasDayOrLeg, delayMs: 140 });
    if (anim && !RM()) {
      if (wasDayOrLeg && prevDayBase != null && prevDayBase !== activeBaseC) {
        startBaseBlend(prevDayBase, activeBaseC, { offset: dayOff, count: dayCnt, prevSpring: keepSpring });
      } else if (!wasDayOrLeg && activeBaseC < Math.floor(startLocalP)) {
        startBaseBlend(null, activeBaseC, { offset: dayOff, count: dayCnt });
      }
    }
    animateCardP(dayOff + dayCnt, {
      instant: !anim || RM(),
      baseMs: 300,
      perCardMs: 50,
      maxMs: 680,
      onDone: () => {
        _dmFromDayBase = null;
        _dmDayOpenStartC = null;
        layoutCardMorph(_dmP);
        syncMobileLayoutVars();
      }
    });
    syncCardStack();
  };
  if (i === D.B.length) {
    S.FLY_ANIM = anim;
    S.cur = i;
    S.LEG = false;
    setCtry(ctB(D.B.length - 1));
    hidePop({ instant: true });
    closeSheet();
    document.querySelectorAll('#strip .sg').forEach((e, j) => e.classList.toggle('on', j === D.B.length - 1));
    mountLegFront();
    renderEndLeg(anim);
    return;
  }
  hidePop({ instant: true });
  closeSheet();
  mountLegFront();
  focus(i + 1, anim, true);
}

export function exitLeg(c) {
  cancelSheetCardSync();
  closeBookingPopover();
  cancelAllMorphInput({ clearCoast: true });
  const prevDayBase = _dmDayBase != null ? _dmDayBase : activeDayBaseIdx();
  const prevDayTrip = _dmDayTripId || curTripId();
  const prevFrontH = _dmDayFrontH || S._frontCardH || 240;
  S.LEGM = null;
  const targetC = Math.max(0, Math.min(c, D.B.length));
  runDayOrLegClose({
    targetIdx: targetC,
    prevDayBase,
    prevDayTrip,
    prevFrontH,
    anim: true,
    preserveBridge: false
  });
}

function boundsForCard(i, leg = false) {
  if (isSingleBase()) return singleBaseOverviewBounds();
  if (i === 0) return L.latLngBounds(D.routeAll);
  const bb = D.B[i - 1];
  if (!bb) return L.latLngBounds(D.routeAll);
  const lls = leg
    ? [...rtPts(bb.route), ...bb.en.map(s => [s[1], s[2]])]
    : [
        bb.ll,
        ...(i === 1 ? bb.all : bb.all.filter((s, j) => j >= bb.en.length)).map(s => [s[1], s[2]])
      ];
  return L.latLngBounds(lls);
}

function syncOvCtryPressed() {
  document.querySelectorAll('[data-ov-ctry]').forEach(el => {
    el.setAttribute('aria-pressed', String(!!S.OV_CTRY && el.dataset.ovCtry === S.OV_CTRY));
  });
}

function selectOverviewCountry(cc) {
  if (!cc || isSingleBase()) return;
  cancelPendingMorphFocus();
  _dayBrowseBridge = null;
  if (!S.DAY && !S.LEGM && S.cur === 0 && S.OV_CTRY === cc) {
    S.OV_CTRY = null;
    syncOvCtryPressed();
    focus(0, true, false);
    return;
  }
  S.OV_CTRY = cc;
  S.FLY_ANIM = true;
  S.cur = 0;
  S.LEG = false;
  S.DAY = null;
  S.LEGM = null;
  hidePop({ instant: true });
  setCtry(cc);
  document.querySelectorAll('#strip .sg').forEach((e, j) => {
    const b = D.B[j];
    const touches =
      !!b &&
      (ctB(j) === cc ||
        (b.days || []).some(dy => (D.STRIP_GRAD[dy.d] || []).some(([c]) => c === cc)));
    e.classList.toggle('on', touches);
  });
  syncInlineBar();
  const cards = $('#cards');
  const activeTrip = curTripId();
  cardEls(cards).forEach(c => {
    const sameTrip = !c.dataset.tripId || c.dataset.tripId === activeTrip;
    const cIdx = c.dataset.c != null ? +c.dataset.c : -1;
    c.classList.toggle('cur', sameTrip && cIdx === 0);
  });
  syncOvCtryPressed();
  syncCardStack();
  render(false);
  const bb = countryOverviewBounds(cc);
  if (bb && bb.isValid()) fly(bb, 13, true);
}

export function focus(i, anim = true, leg = false) {
  cancelSheetCardSync();
  closeBookingPopover();
  cancelPendingMorphFocus();
  _dayBrowseBridge = null;
  S.OV_CTRY = null;
  syncOvCtryPressed();
  S.FLY_ANIM = anim;
  S.cur = i;
  S.LEG = !!leg && i > 1;
  setCtry(i > 0 ? ctB(Math.min(i - 1, Math.max(0, D.B.length - 1))) : (S.TRIP && S.TRIP.cc) || ctB(0) || 'fr');
  hidePop({ instant: true });
  if (isSingleBase()) {
    document.querySelectorAll('#strip .sg').forEach(e => e.classList.add('on'));
  } else {
    document.querySelectorAll('#strip .sg').forEach((e, j) => e.classList.toggle('on', i === 0 || j === i - 1));
  }
  syncInlineBar();
  const cards = $('#cards');
  const activeTrip = curTripId();
  cardEls(cards).forEach(c => {
    const sameTrip = !c.dataset.tripId || c.dataset.tripId === activeTrip;
    const cc = c.dataset.c != null ? +c.dataset.c : -1;
    c.classList.toggle('cur', !S.DAY && !S.LEGM && sameTrip && cc === i);
  });
  syncCardStack();
  render(anim);
  const bb = boundsForCard(i, S.LEG);
  if (bb && bb.isValid()) fly(bb, 14, anim);
}

export function toCard(c, sm) {
  const cards = $('#cards');
  if (!cards) return;
  const el = typeof c === 'number' ? findCardEl(c, curTripId(), cards) : c;
  if (!el) return;
  const useSmooth = !!sm && !RM();
  const targetC = el.dataset.c != null ? +el.dataset.c : typeof c === 'number' ? c : 0;
  const cardTrip = el.dataset.tripId || curTripId();
  if (!_dmUnified && cardTrip !== _dmTripId) {
    ensureCardMorphReady(true, cardTrip);
  } else {
    ensureCardMorphReady(false, curTripId());
  }
  animateCardP(unifiedPFor(cardTrip, targetC), { instant: !useSmooth });
}

export function goCard(i, leg = false) {
  _dayBrowseBridge = null;
  leg = !!leg && i > 1 && !isSingleBase();
  if (leg) {
    openLeg(i - 1);
    return;
  }
  if (S.DAY) {
    exitDay(i);
    return;
  }
  if (S.LEGM) {
    exitLeg(i);
    return;
  }
  if (i !== S.cur || S.LEG || S.OV_CTRY) {
    morphToCard(i, { anim: true });
    return;
  }
  hidePop();
  const bb = boundsForCard(i, false);
  if (bb && bb.isValid()) fly(bb, 14, true);
  toCard(i, true);
}

export function seqPos() {
  return S.DAY ? S.SEQ.findIndex(x => x.d === S.DAY) : S.SEQ.findIndex(x => x.l === S.LEGM);
}

export function goSeq(n) {
  if (n < 0) {
    const tid = curTripId();
    exitDay(0, true);
    _dayBrowseBridge = tid;
    return true;
  }
  if (n >= S.SEQ.length) {
    const nextTrip = tripStepNeighbor(1);
    if (nextTrip && _railTripHandler) {
      const nextId = nextTrip.id;
      _dayBrowseBridge = nextId;
      if (!WIDE() && isUnifiedRail()) {
        morphToTripCard(nextId, 0, { anim: true, minDurMs: 440, preserveBridge: true });
        return true;
      }
      Promise.resolve(_railTripHandler(nextId, { fromRail: false, anim: true, userInitiated: true })).then(() => {
        if (!S.DAY && !S.LEGM && S.cur === 0 && curTripId() === nextId) {
          _dayBrowseBridge = nextId;
        }
      });
      return true;
    }
    return false;
  }
  const x = S.SEQ[n];
  if (!x) return false;
  _dayBrowseBridge = null;
  x.d ? selectDay(x.d) : openLeg(x.l, true, true);
  return true;
}

export function stepSeq(d) {
  return S.DAY ? goSeq(seqPos() + d) : false;
}

export function stepOverviewBridge(dir) {
  if (S.DAY || S.LEGM || S.cur !== 0 || _dayBrowseBridge !== curTripId()) return false;
  if (dir < 0) {
    const prevTrip = tripStepNeighbor(-1);
    if (!prevTrip || !_railTripHandler) return false;
    const prevCore = getTripCore(prevTrip.id);
    const lastDk = prevCore && prevCore.DKEYS && prevCore.DKEYS[prevCore.DKEYS.length - 1];
    _dayBrowseBridge = null;
    _railTripHandler(prevTrip.id, { fromRail: false, dayKey: lastDk || null, anim: true, userInitiated: true });
    return true;
  }
  if (dir > 0) {
    _dayBrowseBridge = null;
    if (D.DKEYS && D.DKEYS[0]) {
      selectDay(D.DKEYS[0], true);
      return true;
    }
  }
  return false;
}

function coreCountryWeights(core, countries) {
  const weights = {};
  const sg = (core && core.STRIP_GRAD) || {};
  const sgKeys = Object.keys(sg);
  if (sgKeys.length) {
    sgKeys.forEach(dk => {
      (sg[dk] || []).forEach(([c, f]) => {
        if (c && Number.isFinite(f)) weights[c] = (weights[c] || 0) + f;
      });
    });
  } else {
    ((core && core.B) || []).forEach(b => {
      const c = (b && b.cc) || 'fr';
      weights[c] = (weights[c] || 0) + (Number(b && b.ni) || 1);
    });
  }
  return countries.map(c => ({
    cc: c,
    w: Math.max(0.85, Number(weights[c]) || 0)
  }));
}

function coreChronDay(core, s) {
  const n = s[0];
  const dp = (core && core.DAYPLAN) || {};
  const dkeys = (core && core.DKEYS) || [];
  const pos = k => (dp[k] ? dp[k].s.findIndex(x => x.replace(/^~/, '') === n) : -1);
  const m = String(s[4] || '').match(/(\d+)(?:–\d+)?\.(0[1-9]|1[0-2])/);
  const k0 = m ? m[1] + '.' + m[2] : null;
  if (k0 && pos(k0) >= 0) return dkeys.indexOf(k0);
  for (let i = 0; i < dkeys.length; i++) {
    if (pos(dkeys[i]) >= 0) return i;
  }
  return k0 ? dkeys.indexOf(k0) : -1;
}

function coreOwnCount(core, i) {
  const b = core && core.B && core.B[i];
  if (!b) return 0;
  const dp = core.DAYPLAN || {};
  const dkeys = core.DKEYS || [];
  const seen = new Set();
  (b.all || []).forEach(s => {
    const idx = coreChronDay(core, s);
    const k = dkeys[idx];
    if (!k || (dp[k] && dp[k].b === i)) seen.add(s[0]);
  });
  return seen.size;
}

function fmtOvIoCell(title, dateStr, subStr) {
  const dm = String(dateStr || '').match(/(\d{1,2})\.(0[1-9]|1[0-2])/);
  const niceDate = dm ? `${parseInt(dm[1], 10)} ${monShort(dm[0])}` : String(dateStr || '').trim();
  const k = niceDate ? `${title} · ${niceDate}` : String(title || '').trim();
  const parts = String(subStr || '')
    .split(' · ')
    .map(x => x.trim())
    .filter(Boolean);
  let v = parts[0] || '';
  let s = parts.slice(1).join(' · ');
  if (/^[A-Z]{2}\s*\d+/.test(v) && s) {
    const fl = v;
    const apTime = s.match(/^([A-Z]{3})\s+(\d\d:\d\d)(?:\s*→\s*([A-Z]{3}))?$/);
    if (apTime) {
      v = apTime[3] ? `${apTime[1]} → ${apTime[3]}` : apTime[1] === 'IST' ? 'Стамбул IST' : apTime[1];
      s = `${fl} · ${apTime[2]}`;
    }
  } else {
    v = v.replace(/\s+T\d\b/, '').trim();
    const fltM = s.match(/^([A-Z]{2}\s*\d+)\s+(\d\d:\d\d)$/);
    if (fltM) s = `${fltM[1]} · ${fltM[2]}`;
  }
  return { k, v: v || k, s };
}

const IST_SEG_LABELS = ['Галата', 'Бююкада', 'Балат', 'Босфор', 'Вылет'];
const IST_SEG_COLORS = [
  'var(--c-tr)',
  'color-mix(in srgb, var(--c-tr) 78%, var(--c-it))',
  'color-mix(in srgb, var(--c-tr) 62%, var(--c-ch))',
  'color-mix(in srgb, var(--c-tr) 72%, var(--c-fr))',
  'color-mix(in srgb, var(--c-tr) 48%, var(--color-neutral-500))'
];

function ovCardHtml(trip, core, isActiveTrip) {
  const tripId = (trip && trip.id) || 'eurotour';
  const single = !!(trip && trip.singleBase);
  const ov = (trip && trip.overview) || {
    title: 'EuroTour',
    countries: ['fr', 'de', 'ch', 'li', 'at', 'it', 'hu'],
    nights: 19,
    inTitle: 'Прилёт',
    inDate: 'ср 20.01',
    inSub: 'Париж CDG T1 · TK 1825 14:30',
    outTitle: 'Вылет',
    outDate: 'пн 8.02',
    outSub: 'Будапешт BUD · 20-й день визы'
  };
  const bArr = (core && core.B) || [];
  const dkeys = (core && core.DKEYS) || [];
  const tripCc = (trip && trip.cc) || (bArr[0] && bArr[0].cc) || 'fr';
  const countries = Array.isArray(ov.countries) && ov.countries.length ? ov.countries : [tripCc];
  const ctryBarHtml =
    countries.length > 1
      ? `<div class="ov-ctry" aria-label="Страны маршрута">${coreCountryWeights(core, countries)
          .map(
            ({ cc, w }) =>
              `<button type="button" class="ov-cseg" data-ov-ctry="${cc}" style="flex:${w.toFixed(2)} 1 0" aria-pressed="false" aria-label="Страна маршрута: ${cc.toUpperCase()}"><span class="ov-cbar" style="background:var(--c-${cc})"></span><span class="ov-clbl">${cc.toUpperCase()}</span></button>`
          )
          .join('')}</div>`
      : single && dkeys.length
        ? `<div class="ov-ctry is-days" aria-label="Дни и районы маршрута">${dkeys
            .map((dk, idx) => {
              const lbl = IST_SEG_LABELS[idx] || dk.split('.')[0];
              const col = IST_SEG_COLORS[idx % IST_SEG_COLORS.length];
              return `<div class="ov-cseg" style="flex:1 1 0"><span class="ov-cbar" style="background:${col}"></span><span class="ov-clbl">${escH(lbl)}</span></div>`;
            })
            .join('')}</div>`
        : '';
  const nightsNum = Number(ov.nights) || 0;

  let ovStatsHtml = '';
  if (single) {
    const elevKm = Object.values((core && core.ELEV) || {}).reduce(
      (sum, obj) =>
        sum + ((obj && Array.isArray(obj.segs) ? obj.segs : []).reduce((a, s) => a + (Number(s && s.km) || 0), 0)),
      0
    );
    const istKm = Math.round(elevKm) || (core && core.TOT_KM) || 0;
    const istKmStr = String(istKm).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    ovStatsHtml = `<div class="ov-stats"><div class="ov-stat"><b class="ov-sv">2 материка</b></div><div class="ov-stat"><b class="ov-sv">${escH(istKmStr)} км</b></div><div class="ov-stat"><b class="ov-sv">5 районов</b></div></div>`;
  } else {
    const totKmS = (core && core.TOT_KM_S) || '0';
    ovStatsHtml = `<div class="ov-stats"><div class="ov-stat"><b class="ov-sv">${countries.length} стран</b></div><div class="ov-stat"><b class="ov-sv">${escH(totKmS)} км</b></div><div class="ov-stat"><b class="ov-sv">${bArr.length} баз</b></div></div>`;
  }

  const inCell = fmtOvIoCell(ov.inTitle, ov.inDate, ov.inSub);
  const outCell = fmtOvIoCell(ov.outTitle, ov.outDate, ov.outSub);
  const offIdAttr = isActiveTrip ? ' id="offb"' : '';
  const offBtnHtml = `<button class="btn btn-secondary btn-icon offb-ov"${offIdAttr} data-off-trip="${escH(tripId)}" type="button" aria-label="Сохранить карту для офлайна" title="Сохранить карту для офлайна"><svg class="ic off-ic-dl" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/></svg><svg class="ic off-ic-ok" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m8 9 3 3 5-6"/></svg><span class="off-pct" aria-hidden="true"></span></button>`;

  return `<article class="card2 ov ov-card" data-trip-id="${escH(tripId)}" data-c="0" data-ctry="${tripCc}" data-full-name="${escAttr(ov.title)}"><div class="ov-hd"><div class="ov-slot">${offBtnHtml}<div class="num ov-star-num" aria-hidden="true">${catStarSvg(tripId, 'ov')}</div></div><div class="ov-ttl"><div class="nm">${escH(ov.title)}</div></div><div class="nts"><strong>${escH(ov.nights)}</strong>${nw(nightsNum)}</div></div><div class="cbd">${ctryBarHtml}
${ovStatsHtml}
<div class="ov-io"><div>${svgI('plnl', 'ic')}<span><b class="v">${escH(inCell.v)}</b>${inCell.s ? `<small>${escH(inCell.s)}</small>` : ''}</span></div><div>${svgI('plnt', 'ic')}<span><b class="v">${escH(outCell.v)}</b>${outCell.s ? `<small>${escH(outCell.s)}</small>` : ''}</span></div></div>
<div class="acts ov-acts"><button class="btn btn-secondary" data-guide="chk">Чеклист</button><button class="btn btn-secondary" data-guide="ref">Справочник</button><button class="btn btn-secondary" data-guide="bk">Брони</button></div></div></article>`;
}

function baseCardHtml(trip, core, b, i) {
  const tripId = (trip && trip.id) || 'eurotour';
  const cc = (b && b.cc) || (trip && trip.cc) || 'fr';
  const leg = (b && b.leg) || {};
  const arrIco = leg.k ? (leg.bus ? 'bus' : leg.trn ? 'trn' : 'car') : 'bed';
  const arrTop = leg.k || `${b.ni} ${nw(b.ni)}`;
  const airM = leg.f && String(leg.f).match(/\b(IST|CDG)\b/i);
  const arrSub = leg.k
    ? airM
      ? `${leg.t} · из ${airM[1].toUpperCase()}`
      : `${leg.t} · ${leg.bus ? 'автобус' : leg.trn ? (leg.v && /TGV/i.test(leg.v) ? 'TGV+авто' : 'поезд') : 'авто'}`
    : shortN((b.h && b.h.n) || b.n);
  const ownCnt = coreOwnCount(core, i);
  const wxIdAttr = tripId === 'eurotour' ? ` id="wx${i}"` : '';
  const wxIco = WIc(normWxCode(b && b.wn));
  const daysArr = b.days || [];
  return `<article class="card2 base-card" data-trip-id="${escH(tripId)}" data-c="${i + 1}" data-ctry="${cc}" data-full-name="${escAttr(b.n)}"><div class="chd"><div class="num numc" style="--cc:var(--c-${cc})">${i + 1}</div><div><div class="nm">${escH(b.n)}</div><div class="sub">${escH(b.c)} · ${escH(b.dt)}</div></div><div class="nts"><strong>${b.ni}</strong>${nw(b.ni)}</div></div><div class="cbd">
<div class="row dr2"><div>${svgI(arrIco)}<span><b class="v">${escH(arrTop)}</b><small>${escH(arrSub)}</small></span></div><div>${wxIco}<span${wxIdAttr} data-wx-trip="${escH(tripId)}" data-wx-b="${i}"><b class="v">${escH(b.w)}</b><small>${escH(b.wn)}</small></span></div></div>
<div class="dts dchips${daysArr.length >= 5 ? ' dts-5' : ''}">${daysArr.map(d => `<button class="dtc dc${d.d === TD0 ? ' now' : ''}" data-day="${d.d}" aria-label="${escH(d.d)} · ${escH(d.t)} — на карте">${d.d.split('.')[0]}<small>${d.wd}</small></button>`).join('')}</div>
<div class="acts"><button class="btn btn-primary" data-sh="${i}" data-t="pl">Места <span>${ownCnt}</span></button><button class="btn btn-secondary" data-sh="${i}" data-t="days"><i class="ll">Расписание</i><i class="sl">План</i></button><div class="act-dock"><button class="act-dk" data-sh="${i}" data-t="home" aria-label="Жильё" title="Жильё">${svgI('bed')}</button></div></div></div></article>`;
}

function euroInlineBarHtml(trip, core) {
  const bArr = (core && core.B) || [];
  const tLong = (trip && trip.titleLong) || 'EuroTour · 7 стран';
  const tShort = (trip && trip.titleShort) || tLong;
  const tMin = (trip && trip.titleMin) || 'EuroTour';
  const dates = (trip && trip.dates) || '20.01–8.02';
  const stripHtml = bArr
    .map(
      (b, i) =>
        `<div class="sg on${b.days.some(d => d.d === TD0) ? ' has-now' : ''}" style="--n:${b.days.length}" data-i="${i + 1}">${b.days
          .map(
            d =>
              `<button class="dy${isPast(d.d) ? ' past' : ''}${d.d === TD0 ? ' now' : ''}" type="button" data-d="${d.d}" data-ib-day="${d.d}" style="--g:${coreDayGrad(core, d.d)}" aria-label="${d.d} · ${escH(d.t)}"></button>`
          )
          .join('')}<small>${b.days[0].d.split('.')[0]}</small></div>`
    )
    .join('');

  const vUnlocked = isVaultUnlocked();
  return `<div class="trip-bar-inline" id="euroInlineBar" data-trip-id="eurotour" data-ctry="${(trip && trip.cc) || 'fr'}">
  <div class="trip-hd">
    <div class="ib-h1"><span class="ht"><i class="h-long">${escH(tLong)}</i><i class="h-short">${escH(tShort)}</i><i class="h-min">${escH(tMin)}</i></span><span>${escH(dates)}</span></div>
  </div>
  <div class="tb" aria-hidden="true">
    <button class="btn btn-secondary btn-icon${vUnlocked ? ' unlocked' : ''}" type="button" tabindex="-1" data-ib="vault" aria-label="Брони и билеты" title="${vUnlocked ? 'Брони и билеты (открыто)' : 'Брони и билеты'}">${svgI(vUnlocked ? 'unlock' : 'lock')}</button>
    <button class="btn btn-secondary btn-icon" type="button" tabindex="-1" data-ib="theme" aria-label="Тёмная / светлая тема"><svg class="ic th-m" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg><svg class="ic th-s" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m-7.07-2.93 1.41-1.41m11.32-11.32 1.41-1.41M2 12h2m16 0h2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41"/></svg></button>
    <button class="btn btn-secondary btn-icon${S.VP_ON ? ' on' : ''}" type="button" tabindex="-1" data-ib="vp" aria-label="Фототочки на карте" aria-pressed="${S.VP_ON ? 'true' : 'false'}" title="Фототочки по дороге"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg></button>
    <button class="btn btn-secondary btn-icon" type="button" tabindex="-1" data-ib="fit" aria-label="Весь маршрут"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg></button>
  </div>
  <div class="ib-strip">${stripHtml}</div>
  <span class="ib-mob-go" aria-hidden="true">→</span>
</div>`;
}

export function buildOverviewCards() {
  const activeId = curTripId();
  S.SEQ = D.DKEYS.map(k => ({ d: k }));
  S.CARD = [];
  let ch = '';

  if (hasUnifiedRail()) {
    const istTrip = S.TRIPS.find(t => t.id === 'istanbul');
    const euroTrip = S.TRIPS.find(t => t.id === 'eurotour');
    const istCore = getTripCore('istanbul');
    const euroCore = getTripCore('eurotour');

    S.CARD.push({ tripId: 'istanbul', c: 0, l: false, d: null });
    ch += ovCardHtml(istTrip, istCore, activeId === 'istanbul');
    (istCore.B || []).forEach((b, i) => {
      S.CARD.push({ tripId: 'istanbul', c: i + 1, l: false, d: null });
      ch += baseCardHtml(istTrip, istCore, b, i);
    });

    ch += euroInlineBarHtml(euroTrip, euroCore);

    S.CARD.push({ tripId: 'eurotour', c: 0, l: false, d: null });
    ch += ovCardHtml(euroTrip, euroCore, activeId === 'eurotour');
    (euroCore.B || []).forEach((b, i) => {
      S.CARD.push({ tripId: 'eurotour', c: i + 1, l: false, d: null });
      ch += baseCardHtml(euroTrip, euroCore, b, i);
    });
  } else {
    const trip = S.TRIP || {};
    S.CARD.push({ tripId: activeId, c: 0, l: false, d: null });
    ch += ovCardHtml(trip, D, true);
    D.B.forEach((b, i) => {
      S.CARD.push({ tripId: activeId, c: i + 1, l: false, d: null });
      ch += baseCardHtml(trip, D, b, i);
    });
  }

  S.ch = ch;
  const cards = $('#cards');
  if (cards) {
    cleanupElevCharts();
    cards.innerHTML = ch;
    _dmActive = false;
    _dmUnified = false;
    _dmSplit = 0;
    _dmTripId = '';
    _dmCards = [];
    _dmFullH = [];
    _dmMeasureKey = '';
    _dmP = 0;
    _dmTargetP = 0;
    _dmDayBase = null;
    _dmDayTripId = '';
    _dmFromDayBase = null;
    _dmDayOpenStartC = null;
    _dmClosingDayBase = null;
    _dmClosingTargetIdx = null;
    _dmClosingDayTripId = '';
    _dmClosingDayFrontH = 0;
    _dmDayFrontH = 0;
    _dmPopBase = null;
    _dmClosingPopBase = null;
    _dmPopTripId = '';
    _dmWasPopOpen = false;
    _dmTopH = 0;
    _dmTopPreviewTrip = '';
    _dmBarH = 0;
    _dmBarMode = '';
    mountElevCharts(cards);
    syncActiveOffId();
    syncInlineBar();
    updOff();
    resetCardsScroll();
    ensureCardMorphReady(true, activeId);
    const initP = unifiedPFor(activeId, S.cur || 0);
    _dmP = initP;
    _dmTargetP = initP;
    layoutCardMorph(initP);
    syncCardStack();
  }
}

function snapRangeBoundary(p, dir, fwdThreshold = 0.14) {
  const lo = Math.floor(p);
  const hi = Math.ceil(p);
  if (lo === hi) return lo;
  const frac = p - lo;
  if (dir > 0) return frac >= fwdThreshold ? hi : lo;
  if (dir < 0) return frac <= 1 - fwdThreshold ? lo : hi;
  return frac >= 0.5 ? hi : lo;
}

function settleWheelScrub() {
  if (_dmWheelSettleTimer) {
    clearTimeout(_dmWheelSettleTimer);
    _dmWheelSettleTimer = null;
  }
  if (!_dmWheelActive && !_dmWheelRaf) return;
  const dir = _dmWheelDir;
  const targetAtStop = _dmWheelTarget;
  cancelWheelScrub({ clearCoast: false });
  if (S.DAY || S.LEGM || !_dmCards.length) return;
  const maxP = Math.max(0, _dmCards.length - 1);
  let lo = Math.floor(_dmP);
  let hi = Math.ceil(_dmP);
  if (lo === hi) {
    if (dir > 0 && targetAtStop >= _dmP + 0.15) hi = Math.min(maxP, lo + 1);
    else if (dir < 0 && targetAtStop <= _dmP - 0.15) lo = Math.max(0, hi - 1);
  }
  let snapP = lo;
  if (lo !== hi) {
    const evalP = dmClamp(targetAtStop, lo, hi);
    const frac = evalP - lo;
    if (dir > 0) snapP = frac >= 0.15 ? hi : lo;
    else if (dir < 0) snapP = frac <= 0.85 ? lo : hi;
    else snapP = frac >= 0.5 ? hi : lo;
  }
  snapP = dmClamp(snapP, 0, maxP);
  const fSeq = ++_dmFocusSeq;
  const { tripId, c } = decodeUnifiedP(snapP);
  setCardCurClassOnly(c, tripId);
  animateCardP(snapP, {
    instant: RM(),
    durMs: 400,
    ease: dmEaseOutQuart,
    deferLayout: !RM(),
    onDone: () => {
      commitLandedP(snapP, fSeq, { anim: true, skipMapIfSame: true });
    }
  });
}

function runWheelChase(now) {
  _dmWheelRaf = 0;
  if (!_dmWheelActive || S.DAY || S.LEGM) {
    _dmWheelVel = 0;
    return;
  }
  const dt = Math.min(0.033, Math.max(0.001, (now - (_dmWheelLastFrame || now - 16)) / 1000));
  _dmWheelLastFrame = now;
  const x = _dmP - _dmWheelTarget;
  const w = DM_WHEEL_OMEGA;
  const exp = Math.exp(-w * dt);
  const nextX = (x + (_dmWheelVel + w * x) * dt) * exp;
  _dmWheelVel = (_dmWheelVel - w * (_dmWheelVel + w * x) * dt) * exp;
  const maxP = Math.max(0, _dmCards.length - 1);
  const nextP = dmClamp(_dmWheelTarget + nextX, 0, maxP);
  layoutCardMorph(nextP);
  if (Math.abs(_dmP - _dmWheelTarget) > 0.0008 || Math.abs(_dmWheelVel) > 0.01) {
    _dmWheelRaf = requestAnimationFrame(runWheelChase);
  } else {
    _dmWheelVel = 0;
    layoutCardMorph(_dmWheelTarget);
  }
}

function stepMobileTrackpadCard(dir) {
  _dayBrowseBridge = null;
  if (!ensureCardMorphReady()) return;
  const curP = Math.round(_dmTargetP);
  const maxP = Math.max(0, _dmCards.length - 1);
  const nextP = dmClamp(curP + dir, 0, maxP);
  if (nextP === curP) return;
  const { tripId, c } = decodeUnifiedP(nextP);
  if (tripId !== curTripId()) {
    morphToTripCard(tripId, c, { anim: true, minDurMs: 420 });
  } else {
    morphToCard(c, { anim: true });
  }
}

let _cardsInited = false;

export function initCards() {
  buildOverviewCards();

  S.actions.openLeg = openLeg;
  S.actions.goCard = goCard;
  S.actions.selectDay = selectDay;
  S.actions.exitDay = exitDay;
  S.actions.exitLeg = exitLeg;
  S.actions.focus = focus;
  S.actions.toCard = toCard;
  S.actions.flushSheetCardSync = flushSheetCardSync;
  S.actions.cancelSheetCardSync = cancelSheetCardSync;
  S.actions.refreshDayCard = () => {
    const cards = $('#cards');
    if (!cards || !S.DAY) return;
    const keepMix = !WIDE() ? _dmDayPopMix : 0;
    const keepPopH = !WIDE() ? _dmDayPopH || _dmLastPopH : 0;
    mountDayFront(dayCard(S.DAY), { instant: true });
    if (keepMix > 0.001) {
      const front = $('#cards > .dm-day-front:not(.dm-closing)');
      if (front) cacheDayFrontMetrics(front);
      _dmDayPopMix = keepMix;
      _dmDayPopH = keepPopH;
      applyDayPopMorph(keepMix, keepPopH);
    }
    layoutCardMorph(_dmP);
    syncMobileLayoutVars();
    if (!WIDE()) layout({ fromStack: true });
  };
  S.actions.syncInlineBar = syncInlineBar;
  S.actions.syncActiveOffId = syncActiveOffId;
  S.actions.updateRailDock = updateRailDock;
  S.actions.syncCardStack = syncCardStack;

  if (!_dmFontsHooked && document.fonts && document.fonts.ready) {
    _dmFontsHooked = true;
    document.fonts.ready
      .then(() => {
        refreshCardMorphMetrics(true);
      })
      .catch(() => {});
  }

  if (_cardsInited) return;
  _cardsInited = true;

  const cards = $('#cards');
  if (!cards) return;

  // Suppress accidental click events right after a committed touch swipe inside #cards
  document.addEventListener(
    'click',
    e => {
      if (performance.now() < _dmSuppressClickUntil && e.target && e.target.closest && e.target.closest('#cards')) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true
  );

  // Desktop mouse wheel & trackpad: 1:1 velocity-proportional critically-damped scrub + ZERO inertia coasting
  window.addEventListener(
    'wheel',
    e => {
      if (!WIDE() || S.DAY || S.LEGM) return;
      if (document.body.classList.contains('vault-open')) return;
      const sheet = $('#sheet');
      if (sheet && sheet.classList.contains('on')) return;
      if (e.target && e.target.closest && e.target.closest('#pop, #sheet, #top, .elv')) return;

      const overBar = !!(e.target && e.target.closest && e.target.closest('#euroInlineBar'));
      if (!overBar) {
        const rect = cards.getBoundingClientRect();
        const lowestVisibleBottom = Math.min(rect.bottom, rect.top + _dmLowestBottomRel);
        if (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > lowestVisibleBottom + 18
        ) {
          return;
        }
      }

      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 28;
      else if (e.deltaMode === 2) dy *= 320;
      if (Math.abs(e.deltaX) > Math.abs(dy) * 1.4 || !dy) return;
      e.preventDefault();
      e.stopPropagation();

      const now = performance.now();
      const dtEvt = now - _dmWheelLastEvtTs;
      _dmWheelLastEvtTs = now;
      const absDy = Math.abs(dy);
      const dir = dy > 0 ? 1 : -1;

      if (dtEvt > 130 || (dir !== _dmWheelDir && _dmWheelDir !== 0)) {
        _dmWheelCoastLocked = false;
        _dmWheelCoastFloor = Infinity;
        _dmWheelPeak = absDy;
        _dmWheelPrevAbs = absDy;
        _dmWheelDecayStreak = 0;
      } else if (_dmWheelCoastLocked) {
        if (absDy > _dmWheelCoastFloor * 1.9 + 6) {
          _dmWheelCoastLocked = false;
          _dmWheelCoastFloor = Infinity;
          _dmWheelPeak = absDy;
          _dmWheelPrevAbs = absDy;
          _dmWheelDecayStreak = 0;
        } else {
          _dmWheelCoastFloor = Math.min(_dmWheelCoastFloor, absDy);
          _dmWheelPrevAbs = absDy;
          return;
        }
      } else {
        if (absDy > _dmWheelPeak) {
          _dmWheelPeak = absDy;
          _dmWheelDecayStreak = 0;
        } else if (dtEvt <= 45 && absDy <= _dmWheelPrevAbs + 0.5 && absDy < _dmWheelPeak * 0.68) {
          _dmWheelDecayStreak++;
          if (_dmWheelDecayStreak >= 3 && _dmWheelPeak >= 12) {
            _dmWheelCoastLocked = true;
            _dmWheelCoastFloor = absDy;
            _dmWheelPrevAbs = absDy;
            settleWheelScrub();
            return;
          }
        } else if (absDy > _dmWheelPrevAbs + 2) {
          _dmWheelDecayStreak = 0;
        }
        _dmWheelPrevAbs = absDy;
      }

      _dmWheelDir = dir;
      if (S.POPLL) hidePop();
      if (!ensureCardMorphReady()) return;
      const maxP = Math.max(0, _dmCards.length - 1);
      if (!_dmWheelActive) {
        cancelPendingMorphFocus();
        cancelCardMorphAnim();
        clearClosingDayState();
        _dmWheelActive = true;
        _dmWheelTarget = _dmP;
        _dmWheelVel = 0;
        _dmWheelLastFrame = now;
      }
      _dmWheelTarget = dmClamp(_dmWheelTarget + dy / DM_WHEEL_PX, 0, maxP);
      if (!_dmWheelRaf) {
        _dmWheelLastFrame = now;
        _dmWheelRaf = requestAnimationFrame(runWheelChase);
      }
      if (_dmWheelSettleTimer) clearTimeout(_dmWheelSettleTimer);
      _dmWheelSettleTimer = setTimeout(settleWheelScrub, DM_WHEEL_SETTLE_MS);
    },
    { passive: false, capture: true }
  );

  cards.onclick = async e => {
    if (performance.now() < _dmSuppressClickUntil) return;
    if (e.target.closest('#offb,[data-off-trip]')) {
      if (WIDE() && S.POPLL) hidePop();
      return;
    }
    if (e.target.closest('.elv,#euroInlineBar')) return;
    if (WIDE() && S.POPLL) hidePop();
    const sq = e.target.closest('[data-seq]');
    if (!sq) _dayBrowseBridge = null;
    const cardEl = e.target.closest('.card2');
    const clickedTrip = cardEl && cardEl.dataset.tripId;
    const clickedC = cardEl && cardEl.dataset.c != null ? +cardEl.dataset.c : null;
    const g = e.target.closest('[data-go]');
    const dy = e.target.closest('[data-day]');
    const dyKey = dy && dy.dataset.day;
    const xday = e.target.closest('[data-xday]');
    const sqVal = sq && +sq.dataset.seq;
    const lg = e.target.closest('[data-lg]');
    const lgVal = lg && +lg.dataset.lg;
    const gb = e.target.closest('[data-gob]');
    const gbVal = gb && +gb.dataset.gob;
    const xleg = e.target.closest('[data-xleg]');
    const ds = e.target.closest('[data-dsh]');
    const dsKey = ds && ds.dataset.dsh;
    const dsTab = ds && ds.dataset.t;
    const gd = e.target.closest('[data-guide]');
    const gdTab = gd && gd.dataset.guide;
    const sh = e.target.closest('[data-sh]');
    const shIdx = sh && +sh.dataset.sh;
    const shTab = sh && sh.dataset.t;
    const shLeg = sh && sh.dataset.leg;
    const ovc = e.target.closest('[data-ov-ctry]');
    const ovcCc = ovc && ovc.dataset.ovCtry;
    const popEl = $('#pop');
    const popOpen = Boolean(
      document.body.classList.contains('pop-open') && popEl && popEl.classList.contains('on')
    );

    // Tap any folded Base/Overview tab while in Day/Leg mode (Desktop & Mobile)
    if (
      (S.DAY || S.LEGM) &&
      cardEl &&
      cardEl.classList.contains('dm-card') &&
      !cardEl.classList.contains('dm-day-front') &&
      clickedC != null
    ) {
      if (popOpen) hidePop({ instant: true });
      if (S.DAY) exitDay(clickedC, true);
      else exitLeg(clickedC);
      return;
    }

    // Tap peeked Day/Leg front header on Mobile while #pop is open -> close #pop
    if (
      !WIDE() &&
      popOpen &&
      (S.DAY || S.LEGM) &&
      cardEl &&
      cardEl.classList.contains('dm-day-front') &&
      !e.target.closest('[data-xday],[data-xleg]')
    ) {
      closePop();
      return;
    }

    // Tap folded tab on Mobile 2-layer stack while #pop is open over Base/Overview
    if (
      !WIDE() &&
      popOpen &&
      !S.DAY &&
      !S.LEGM &&
      cardEl &&
      cardEl.classList.contains('dm-card') &&
      clickedC != null
    ) {
      if (clickedC === S.cur) {
        closePop();
      } else {
        hidePop({ instant: true });
        goCard(clickedC);
      }
      return;
    }

    if (
      (S.DAY || S.LEGM) &&
      cardEl &&
      !e.target.closest('button,a,.elv,[data-xday],[data-seq],[data-dsh],[data-xleg],[data-gob],[data-sh],[data-guide]')
    ) {
      hidePop();
      restoreViewBounds();
      return;
    }

    const ensureTrip = async (skipRender = false, extra = {}) => {
      if (clickedTrip && clickedTrip !== curTripId() && _railTripHandler) {
        await _railTripHandler(clickedTrip, { fromRail: true, skipRender, ...extra });
        syncActiveOffId();
        syncInlineBar();
      }
    };

    if (
      !S.DAY &&
      !S.LEGM &&
      cardEl &&
      clickedC != null &&
      !e.target.closest('button,[data-go],[data-lg],[data-day],[data-dsh],[data-sh],[data-guide],[data-ov-ctry],#offb,[data-off-trip],.elv,a')
    ) {
      if (clickedTrip && clickedTrip !== curTripId()) {
        if (isUnifiedRail()) {
          morphToTripCard(clickedTrip, clickedC, { anim: true, minDurMs: WIDE() ? 560 : 420 });
        } else {
          await ensureTrip(true);
          focus(clickedC, true, false);
          toCard(cardEl, true);
        }
      } else {
        const destP = unifiedPFor(curTripId(), clickedC);
        if (clickedC !== S.cur || (clickedC === 0 && S.OV_CTRY) || Math.abs(_dmTargetP - destP) > 0.01) {
          morphToCard(clickedC, { anim: true });
        } else {
          hidePop();
          const bb = boundsForCard(clickedC, S.LEG);
          if (bb && bb.isValid()) fly(bb, 14, true);
        }
      }
    }
    if (ovc && ovcCc) {
      const switched = !!(clickedTrip && clickedTrip !== curTripId());
      if (switched) {
        await ensureTrip(true, { keepUnifiedP: isUnifiedRail() });
      }
      selectOverviewCountry(ovcCc);
      if (switched) {
        scrollRailToTrip(clickedTrip || curTripId(), { smooth: true });
      } else {
        animateCardP(unifiedPFor(curTripId(), 0));
      }
      return;
    }
    if (g) {
      const x = S.CARD[+g.dataset.go];
      if (x) goCard(x.c, x.l);
      return;
    }
    if (dy) {
      if (dyKey) {
        if (clickedTrip && clickedTrip !== curTripId()) {
          await ensureTrip(true);
        }
        selectDay(dyKey);
      }
      return;
    }
    if (xday) {
      exitDay(isSingleBase() ? 1 : D.DAYPLAN[S.DAY].b + 1);
      return;
    }
    if (sq) {
      goSeq(sqVal);
      return;
    }
    if (lg) {
      if (clickedTrip && clickedTrip !== curTripId()) {
        await ensureTrip(true);
      }
      openLeg(lgVal);
      return;
    }
    if (gb) {
      exitLeg(gbVal);
      return;
    }
    if (xleg) {
      exitLeg(S.LEGM);
      return;
    }
    if (ds) {
      S.SLEG = 0;
      openSheet(D.DAYPLAN[dsKey].b, dsTab, dsKey, { originEl: ds });
      return;
    }
    if (gd) {
      if (clickedTrip && clickedTrip !== curTripId()) {
        await ensureTrip(false);
      }
      openGuide(gdTab, { originEl: gd });
      return;
    }
    if (sh) {
      const targetC = shLeg ? (clickedC != null ? clickedC : shIdx) : shIdx + 1;
      if (clickedTrip && clickedTrip !== curTripId()) {
        await ensureTrip(false, { targetC });
      } else if (!shLeg && !S.DAY && !S.LEGM && (S.cur !== targetC || S.OV_CTRY || S.LEG)) {
        focus(targetC, true, false);
        scheduleSheetCardSync(targetC, curTripId());
      }
      S.SLEG = shLeg ? 1 : shIdx > 0 ? 2 : 0;
      openSheet(shIdx, shTab, null, { originEl: sh });
    }
  };

  // Touch gestures: 1:1 continuous Desktop vertical & Mobile horizontal scrub + ZERO inertia on release
  let x0 = 0;
  let y0 = 0;
  let dragAnchorX = 0;
  let dragAnchorY = 0;
  let dragStartP = 0;
  let dragLastPos = 0;
  let dragDir = 0;
  let touchActive = false;
  let touchInElv = false;
  let touchLock = '';
  let bridgeCommitted = false;

  const scheduleDragLayout = () => {
    if (_dmDragRaf) return;
    _dmDragRaf = requestAnimationFrame(() => {
      _dmDragRaf = 0;
      if (_dmDragActive) layoutCardMorph(_dmDragPendingP);
    });
  };

  cards.addEventListener(
    'touchstart',
    e => {
      if (!e.touches || e.touches.length !== 1) {
        touchActive = false;
        return;
      }
      touchInElv = !!(e.target && e.target.closest && e.target.closest('.elv'));
      touchActive = true;
      touchLock = '';
      bridgeCommitted = false;
      dragDir = 0;
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    },
    { passive: true }
  );

  cards.addEventListener(
    'touchmove',
    e => {
      if (!touchActive || touchInElv || !e.touches || e.touches.length !== 1) return;
      if (S.DAY || S.LEGM) return;
      if (document.body.classList.contains('vault-open')) return;
      const sheet = $('#sheet');
      if (sheet && sheet.classList.contains('on')) return;

      const curX = e.touches[0].clientX;
      const curY = e.touches[0].clientY;
      const dx = curX - x0;
      const dy = curY - y0;
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);

      if (WIDE()) {
        if (!touchLock) {
          if (ady > 6 && ady > adx * 1.15) touchLock = 'v';
          else if (adx > 6 && adx > ady * 1.15) touchLock = 'h';
        }
        if (touchLock !== 'v') return;
        if (e.cancelable) e.preventDefault();
        if (S.POPLL) hidePop();
        if (!_dmDragActive) {
          cancelAllMorphInput({ clearCoast: true });
          clearClosingDayState();
          if (!ensureCardMorphReady()) return;
          _dmDragActive = true;
          dragStartP = _dmP;
          dragAnchorY = curY;
          dragLastPos = curY;
          dragDir = dy < 0 ? 1 : -1;
        }
        const step = curY - dragLastPos;
        if (Math.abs(step) >= 1.5) {
          dragDir = step < 0 ? 1 : -1;
          dragLastPos = curY;
        }
        const maxP = Math.max(0, _dmCards.length - 1);
        const rawP = dragStartP - (curY - dragAnchorY) / DM_DESK_DRAG_PX;
        _dmDragPendingP = dmClamp(rawP, 0, maxP);
        scheduleDragLayout();
        return;
      }

      // Mobile (< 760px) 1:1 horizontal scrub (disabled while #pop is open)
      const popEl = $('#pop');
      const popOpen = Boolean(
        document.body.classList.contains('pop-open') && popEl && popEl.classList.contains('on')
      );
      if (popOpen) return;

      if (!touchLock) {
        if (adx > 6 && adx > ady * 1.15) touchLock = 'h';
        else if (ady > 6 && ady > adx * 1.15) touchLock = 'v';
      }
      if (touchLock !== 'h') return;
      if (e.cancelable) e.preventDefault();

      if (!_dmDragActive && S.cur === 0 && _dayBrowseBridge === curTripId()) {
        if (!bridgeCommitted && adx >= 26) {
          const dir = dx < 0 ? 1 : -1;
          if (stepOverviewBridge(dir)) {
            bridgeCommitted = true;
            _dmSuppressClickUntil = performance.now() + 340;
            return;
          }
        }
        if (bridgeCommitted) return;
      }

      if (!_dmDragActive) {
        cancelAllMorphInput({ clearCoast: true });
        clearClosingDayState();
        if (!ensureCardMorphReady()) return;
        _dmDragActive = true;
        dragStartP = _dmP;
        dragAnchorX = curX;
        dragLastPos = curX;
        dragDir = dx < 0 ? 1 : -1;
      }
      const step = curX - dragLastPos;
      if (Math.abs(step) >= 1.5) {
        dragDir = step < 0 ? 1 : -1;
        dragLastPos = curX;
      }
      const maxP = Math.max(0, _dmCards.length - 1);
      const rawP = dragStartP - (curX - dragAnchorX) / DM_MOB_DRAG_PX;
      _dmDragPendingP = dmClamp(rawP, 0, maxP);
      scheduleDragLayout();
    },
    { passive: false }
  );

  const finishDragRelease = () => {
    if (!_dmDragActive) return false;
    if (_dmDragRaf) {
      cancelAnimationFrame(_dmDragRaf);
      _dmDragRaf = 0;
      layoutCardMorph(_dmDragPendingP);
    }
    _dmDragActive = false;
    _dmSuppressClickUntil = performance.now() + 340;

    const maxP = Math.max(0, _dmCards.length - 1);
    const dir = dragDir || (_dmP >= dragStartP ? 1 : -1);
    const snapP = dmClamp(snapRangeBoundary(_dmP, dir, 0.14), 0, maxP);
    const dist = Math.abs(snapP - _dmP);
    const durMs = Math.round(dmLerp(380, 440, dmClamp(dist, 0, 1)));
    const fSeq = ++_dmFocusSeq;
    const { tripId, c } = decodeUnifiedP(snapP);
    setCardCurClassOnly(c, tripId);
    animateCardP(snapP, {
      instant: RM(),
      durMs,
      ease: dmEaseOutQuart,
      deferLayout: !RM(),
      onDone: () => {
        commitLandedP(snapP, fSeq, { anim: true, skipMapIfSame: true });
      }
    });
    return true;
  };

  cards.addEventListener(
    'touchcancel',
    () => {
      touchActive = false;
      touchLock = '';
      bridgeCommitted = false;
      finishDragRelease();
    },
    { passive: true }
  );

  cards.addEventListener(
    'touchend',
    e => {
      const wasElv = touchInElv;
      const wasBridge = bridgeCommitted;
      touchActive = false;
      touchLock = '';
      bridgeCommitted = false;
      if (finishDragRelease()) return;
      if (wasElv || wasBridge || !e.changedTouches || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - x0;
      const dy = e.changedTouches[0].clientY - y0;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      const dir = dx < 0 ? 1 : -1;
      if (S.DAY) {
        const animTarget = () => cards.querySelector(':scope > .dm-day-front');
        if (stepSeq(dir) && animTarget()) {
          animTarget().animate(
            [
              { transform: `translateX(${dir > 0 ? 40 : -40}px)`, opacity: 0.4 },
              { transform: 'none', opacity: 1 }
            ],
            { duration: 340, easing: 'cubic-bezier(.22, 1, .36, 1)' }
          );
        }
        return;
      }
      if (!S.LEGM && S.cur === 0 && _dayBrowseBridge === curTripId()) {
        stepOverviewBridge(dir);
      }
    },
    { passive: true }
  );

  wSwipe(cards, d => {
    if (S.DAY) {
      const animTarget = () => cards.querySelector(':scope > .dm-day-front');
      if (stepSeq(d) && animTarget()) {
        animTarget().animate(
          [
            { transform: `translateX(${d > 0 ? 40 : -40}px)`, opacity: 0.4 },
            { transform: 'none', opacity: 1 }
          ],
          { duration: 340, easing: 'cubic-bezier(.22, 1, .36, 1)' }
        );
      }
    } else if (S.LEGM) {
      const n = S.LEGM + d;
      if (n >= 1 && n <= D.B.length) openLeg(n);
    } else if (S.cur === 0 && _dayBrowseBridge === curTripId() && stepOverviewBridge(d)) {
      return;
    } else if (!WIDE()) {
      const popEl = $('#pop');
      const popOpen = Boolean(
        document.body.classList.contains('pop-open') && popEl && popEl.classList.contains('on')
      );
      if (!popOpen) stepMobileTrackpadCard(d);
    }
  });

  addEventListener('resize', scheduleRailDock, { passive: true });

  setInterval(() => {
    document.querySelectorAll('.nowl').forEach(e => {
      e.innerHTML = nowLine(e.dataset.k);
    });
  }, 60000);
}
