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

let _scrollDebounce = null;
let _progScrollUntil = 0;
let _toCardRaf = 0;
let _snapRestoreTimer = null;
let _railTripHandler = null;
let _railDockRaf = 0;
let _railTargetTrip = null;
let _progRailUntil = 0;
let _railSwitchBusy = false;
let _railSettleCleanup = null;
let _dayBrowseBridge = null;
let _lastCatSig = '';
let _lastCatDockH = null;
let _lastStackFrontH = null;
let _stackSettleTimer = null;
let _catDockBound = false;

// ═══ Desktop (>= 760px) Continuous Card-to-Tab Morph State ═══
const DM_TAB_VISIBLE_H = 42;
const DM_TAB_TUCK = 10;
const DM_TAB_H = DM_TAB_VISIBLE_H + DM_TAB_TUCK;
const DM_BELOW_TABS_Y = DM_TAB_VISIBLE_H;
const DM_TAB_GAP = 3;
const DM_CARD_GAP = 10;
const DM_FALLBACK_H = 236;
const DM_WHEEL_THRESHOLD = 22;
const DM_WHEEL_COOLDOWN_MS = 240;

let _dmActive = false;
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
let _dmFromDayBase = null;
let _dmClosingDayBase = null;
let _dmFrontShowTimer = null;
let _dmFrontRemoveTimer = null;
let _dmWheelAcc = 0;
let _dmWheelLastTs = 0;
let _dmWheelCooldownUntil = 0;
let _dmFontsHooked = false;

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
const dmEaseInOutCubic = t => {
  const x = dmClamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

const CAT_OV_GRADS = {
  eurotour: {
    stops: [
      ['0%', '#4d8ce0'],
      ['25%', '#d95355'],
      ['50%', '#299b7c'],
      ['75%', '#e06c42'],
      ['100%', '#e3a22e']
    ],
    css: 'linear-gradient(90deg, #4d8ce0 0%, #d95355 25%, #299b7c 50%, #e06c42 75%, #e3a22e 100%)'
  },
  istanbul: {
    stops: [
      ['0%', '#c24486'],
      ['50%', '#e06c42'],
      ['100%', '#4d8ce0']
    ],
    css: 'linear-gradient(90deg, #c24486 0%, #e06c42 50%, #4d8ce0 100%)'
  }
};

function catStarSvg(tripId, scope = 'cat') {
  const cfg = CAT_OV_GRADS[tripId] || CAT_OV_GRADS.eurotour;
  const gid = `ctStarGrad-${tripId === 'istanbul' ? 'ist' : 'eu'}-${scope}`;
  const stopsHtml = cfg.stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('');
  return `<svg class="ct-star-ic" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="${gid}" x1="0%" y1="0%" x2="100%" y2="100%">${stopsHtml}</linearGradient></defs><path fill="url(#${gid})" d="M12 2.4l2.92 5.92 6.53.95-4.72 4.6 1.11 6.5L12 17.3l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.4z"/></svg>`;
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

function tabSlot(i, count, activeCurBaseIdx, railW) {
  if (count <= 1) return { x: 0, w: railW };
  const gap = railW < 360 && count >= 7 ? 2 : DM_TAB_GAP;
  const totalW = railW - gap * (count - 1);
  if (activeCurBaseIdx != null && activeCurBaseIdx === count - 1) {
    const activeW = Math.min(168, Math.max(146, Math.round(railW * 0.44)));
    const prevCount = count - 1;
    const prevW = Math.max(16, (totalW - activeW) / prevCount);
    if (i < prevCount) return { x: i * (prevW + gap), w: prevW };
    return { x: prevCount * (prevW + gap), w: totalW - prevW * prevCount };
  }
  const w = totalW / count;
  return { x: i * (w + gap), w };
}

function cancelDesktopMorphAnim() {
  if (_dmAnimRaf) {
    cancelAnimationFrame(_dmAnimRaf);
    _dmAnimRaf = 0;
  }
}

function clearCardMorphInline(el) {
  if (!el) return;
  el.classList.remove('dm-card', 'dm-tab', 'dm-front', 'dm-cur-base', 'dm-other-trip', 'dm-offscreen');
  el.style.transform = '';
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
    hd.style.minHeight = '';
    hd.style.gap = '';
    hd.style.borderBottomColor = '';
    const badge = isOv ? hd.querySelector('.ov-slot') : hd.querySelector('.num');
    if (badge) {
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
    }
    const nts = hd.querySelector('.nts');
    if (nts) {
      nts.style.display = '';
      nts.style.opacity = '';
    }
  }
  const bd = el.querySelector(':scope > .cbd');
  if (bd) {
    bd.style.opacity = '';
    bd.style.pointerEvents = '';
  }
}

function removeDesktopDayFront(immediate = false) {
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
  if (!fronts.length) return;
  if (immediate || RM()) {
    fronts.forEach(el => {
      cleanupElevCharts(el);
      el.remove();
    });
    return;
  }
  fronts.forEach(el => {
    cleanupElevCharts(el);
    el.classList.remove('on');
    el.dataset.closing = '1';
    el.style.pointerEvents = 'none';
  });
  _dmFrontRemoveTimer = setTimeout(() => {
    _dmFrontRemoveTimer = null;
    fronts.forEach(el => {
      if (el.isConnected) el.remove();
    });
  }, 240);
}

function mountDesktopDayFront(html, { instant = false } = {}) {
  const cards = $('#cards');
  if (!cards) return null;
  removeDesktopDayFront(true);
  const tmp = document.createElement('div');
  tmp.innerHTML = html.trim();
  const front = tmp.firstElementChild;
  if (!front) return null;
  front.classList.add('dm-day-front');
  if (instant || RM()) front.classList.add('on');
  cards.appendChild(front);
  mountElevCharts(front);
  if (!instant && !RM()) {
    _dmFrontShowTimer = setTimeout(() => {
      _dmFrontShowTimer = null;
      if (front.isConnected && !front.dataset.closing && (S.DAY || S.LEGM)) {
        front.classList.add('on');
      }
    }, 70);
  }
  return front;
}

function teardownDesktopMorph() {
  cancelDesktopMorphAnim();
  removeDesktopDayFront(true);
  const cards = $('#cards');
  if (cards) {
    cards.querySelectorAll(':scope > .card2').forEach(clearCardMorphInline);
  }
  _dmActive = false;
  _dmTripId = '';
  _dmCards = [];
  _dmFullH = [];
  _dmMeasureKey = '';
  _dmDayBase = null;
  _dmFromDayBase = null;
  _dmClosingDayBase = null;
}

function collectDesktopCards(tripId = curTripId()) {
  const cards = $('#cards');
  if (!cards) return false;
  const all = [...cards.querySelectorAll(':scope > .card2:not(.dm-day-front)')];
  if (!all.length) {
    _dmCards = [];
    return false;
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
    el.classList.remove('dm-other-trip');
    el.classList.add('dm-card');
    const c = el.dataset.c != null ? +el.dataset.c : activeList.length;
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
    activeList.push({
      el,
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
      shortName
    });
  }
  activeList.sort((a, b) => a.c - b.c);
  _dmCards = activeList;
  _dmTripId = tripId;
  _dmActive = true;
  return activeList.length > 0;
}

function readDesktopRailMetrics() {
  const cards = $('#cards');
  const topEl = $('#top');
  const rawW =
    (cards && cards.clientWidth) ||
    (topEl && topEl.offsetWidth) ||
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sw')) ||
    400;
  const rawH = (cards && cards.clientHeight) || Math.max(420, innerHeight - 120);
  return { railW: Math.round(rawW), railH: Math.round(rawH) };
}

function measureDesktopCards(force = false) {
  if (!WIDE() || !_dmCards.length) return false;
  const { railW, railH } = readDesktopRailMetrics();
  const key = `${_dmTripId}|${railW}`;
  if (!force && _dmMeasureKey === key && _dmFullH.length === _dmCards.length && _dmFullH.every(h => h > 80)) {
    _dmRailW = railW;
    _dmRailH = railH;
    return false;
  }

  for (let i = 0; i < _dmCards.length; i++) {
    const r = _dmCards[i];
    r.el.classList.remove('dm-tab', 'dm-front', 'dm-cur-base', 'dm-offscreen');
    r.el.style.width = railW + 'px';
    r.el.style.height = 'auto';
    r.el.style.visibility = '';
    if (r.hd) {
      r.hd.style.padding = '';
      r.hd.style.minHeight = '';
      r.hd.style.gap = '';
      r.hd.style.borderBottomColor = '';
    }
    if (r.badge) {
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
    }
    if (r.nts) {
      r.nts.style.display = '';
      r.nts.style.opacity = '';
    }
    if (r.bd) {
      r.bd.style.opacity = '';
      r.bd.style.pointerEvents = '';
    }
  }

  const heights = new Array(_dmCards.length);
  let allValid = true;
  for (let i = 0; i < _dmCards.length; i++) {
    const h = Math.ceil(_dmCards[i].el.offsetHeight);
    if (h > 80) {
      heights[i] = h;
    } else {
      heights[i] = DM_FALLBACK_H;
      allValid = false;
    }
  }
  _dmFullH = heights;
  _dmRailW = railW;
  _dmRailH = railH;
  _dmMeasureKey = allValid ? key : '';
  return true;
}

function ensureDesktopMorphReady(forceMeasure = false, tripId = curTripId()) {
  if (!WIDE()) return false;
  const needCollect =
    !_dmActive ||
    _dmTripId !== tripId ||
    !_dmCards.length ||
    !_dmCards[0].el ||
    !_dmCards[0].el.isConnected;
  if (needCollect) {
    if (!collectDesktopCards(tripId)) return false;
    _dmMeasureKey = '';
  }
  measureDesktopCards(forceMeasure || needCollect);
  return _dmCards.length > 0;
}

function layoutDesktopMorph(progress) {
  if (!WIDE() || !_dmCards.length) return;
  const n = _dmCards.length;
  const isDay = Boolean(S.DAY || S.LEGM);
  const activeDayBase = isDay ? (_dmDayBase != null ? _dmDayBase : activeDayBaseIdx()) : null;
  const closingBase = !isDay ? _dmClosingDayBase : null;
  const maxP = isDay || closingBase != null ? n : n - 1;
  _dmP = dmClamp(progress, 0, maxP);

  const k = Math.min(n - 1, Math.floor(_dmP));
  const t = dmClamp(_dmP - k, 0, 1);
  const railW = _dmRailW || 400;
  const railH = _dmRailH || 600;
  const tabRowScale = isDay ? 0.96 : 0.97;

  const s0Active =
    isDay && activeDayBase != null && k === activeDayBase + 1
      ? activeDayBase
      : isDay && _dmFromDayBase != null && k === _dmFromDayBase + 1
        ? _dmFromDayBase
        : closingBase != null && k === closingBase + 1
          ? closingBase
          : null;
  const s1Active =
    isDay && activeDayBase != null && k === activeDayBase
      ? activeDayBase
      : isDay && _dmFromDayBase != null && k === _dmFromDayBase
        ? _dmFromDayBase
        : closingBase != null && k === closingBase
          ? closingBase
          : null;

  const hK = _dmFullH[k] || DM_FALLBACK_H;
  let trailY =
    k === 0
      ? dmLerp(hK + DM_CARD_GAP, DM_BELOW_TABS_Y, dmEaseOutCubic(t))
      : dmLerp(DM_BELOW_TABS_Y + hK + DM_CARD_GAP, DM_BELOW_TABS_Y, dmEaseOutCubic(t));

  for (let i = 0; i < n; i++) {
    const r = _dmCards[i];
    const fullH = _dmFullH[i] || DM_FALLBACK_H;
    const hideAfterDay = isDay && activeDayBase != null && i > activeDayBase;

    let x = 0;
    let y = 0;
    let w = railW;
    let h = fullH;
    let op = hideAfterDay ? 0 : 1;
    let z = 10;
    let foldAmt = 0;
    let isTab = false;
    let isFront = false;
    let radius = 20;
    let cardScale = 1;

    if (i < k) {
      const u = dmSmooth(t / 0.72);
      const s0 = tabSlot(i, k, s0Active, railW);
      const s1 = tabSlot(i, k + 1, s1Active, railW);
      x = dmLerp(s0.x, s1.x, u);
      w = dmLerp(s0.w, s1.w, u);
      y = 0;
      h = DM_TAB_H;
      foldAmt = 1;
      isTab = true;
      cardScale = tabRowScale;
      z = 6 + i;
      radius = 13;
    } else if (i === k) {
      if (k === 0) {
        const fy = dmSmooth(t);
        x = 0;
        y = 0;
        w = railW;
        h = dmLerp(fullH, DM_TAB_H, fy);
        foldAmt = fy;
        isTab = t > 0.35;
        isFront = !isDay && t <= 0.12;
        cardScale = dmLerp(1, tabRowScale, fy);
        z = t > 0.08 ? 5 : 22;
        radius = dmLerp(20, 13, fy);
      } else {
        const fh = dmSmooth(t / 0.68);
        const fx = dmSmooth((t - 0.08) / 0.74);
        const fy = dmSmooth((t - 0.28) / 0.72);
        const sEnd = tabSlot(k, k + 1, s1Active, railW);
        x = dmLerp(0, sEnd.x, fx);
        w = dmLerp(railW, sEnd.w, fx);
        y = dmLerp(DM_BELOW_TABS_Y, 0, fy);
        h = dmLerp(fullH, DM_TAB_H, fh);
        foldAmt = fh;
        isTab = t > 0.32;
        isFront = !isDay && t <= 0.12;
        cardScale = dmLerp(1, tabRowScale, fh);
        z = t <= 0.08 ? 22 : 6 + k;
        radius = dmLerp(20, 13, fh);
      }
    } else {
      const pos = i - k;
      y = trailY;
      trailY += fullH + DM_CARD_GAP;
      x = 0;
      w = railW;
      h = fullH;
      foldAmt = 0;
      isFront = !isDay && pos === 1 && t > 0.25;
      z = pos === 1 && t > 0.08 ? 22 : Math.max(1, 22 - pos);
    }

    const isCurBase = Boolean(isDay && activeDayBase != null && i === activeDayBase && isTab);
    const insetX = railW * (1 - cardScale) * 0.5;
    const drawX = insetX + x * cardScale;
    const drawW = w * cardScale;

    r.el.style.transform = `translate3d(${drawX.toFixed(1)}px,${y.toFixed(1)}px,0)`;
    r.el.style.width = drawW.toFixed(1) + 'px';
    r.el.style.height = h.toFixed(1) + 'px';
    r.el.style.borderRadius = isTab
      ? `${radius.toFixed(1)}px ${radius.toFixed(1)}px 8px 8px`
      : `${radius.toFixed(1)}px`;
    r.el.style.zIndex = String(z);
    r.el.style.opacity = String(op);
    r.el.style.visibility = hideAfterDay ? 'hidden' : '';
    r.el.style.pointerEvents = hideAfterDay || op < 0.05 ? 'none' : 'auto';
    r.el.classList.toggle('dm-tab', isTab);
    r.el.classList.toggle('dm-front', isFront);
    r.el.classList.toggle('dm-cur-base', isCurBase);
    r.el.classList.toggle('dm-offscreen', !hideAfterDay && !isTab && y > railH + 80);

    if (isTab) {
      const tabTitle = r.isOv ? 'Обзор маршрута' : `${r.c}. ${r.shortName}`;
      if (r.el.title !== tabTitle) r.el.title = tabTitle;
      r.el.dataset.dmTitled = '1';
    } else if (r.el.dataset.dmTitled) {
      r.el.removeAttribute('title');
      delete r.el.dataset.dmTitled;
    }

    const bodyOp = dmClamp(1 - foldAmt * 2.2, 0, 1);
    if (r.bd) {
      r.bd.style.opacity = bodyOp.toFixed(3);
      r.bd.style.pointerEvents = bodyOp < 0.15 ? 'none' : '';
    }
    if (r.sub) {
      if (bodyOp <= 0.02) {
        r.sub.style.display = 'none';
      } else {
        r.sub.style.display = '';
        r.sub.style.opacity = bodyOp.toFixed(3);
        r.sub.style.maxHeight = (bodyOp * 18).toFixed(1) + 'px';
        r.sub.style.marginTop = (bodyOp * 2).toFixed(1) + 'px';
      }
    }
    if (r.nts) {
      if (bodyOp <= 0.02) {
        r.nts.style.display = 'none';
      } else {
        r.nts.style.display = '';
        r.nts.style.opacity = bodyOp.toFixed(3);
      }
    }

    const titleKeep =
      foldAmt < 0.2
        ? 1
        : isCurBase && drawW >= 120
          ? 1
          : dmClamp((drawW - 76) / 28, 0, 1);
    if (r.txt) {
      if (titleKeep <= 0.02) {
        r.txt.style.opacity = '0';
        r.txt.style.maxWidth = '0px';
        r.txt.style.flex = '0 0 0px';
      } else {
        r.txt.style.opacity = titleKeep.toFixed(3);
        r.txt.style.maxWidth = '';
        r.txt.style.flex = '1 1 0px';
      }
    }

    const targetBadge =
      drawW >= 36
        ? 28
        : drawW >= 24
          ? Math.min(28, Math.max(20, Math.floor(drawW - 4)))
          : Math.max(16, Math.floor(drawW - 4));
    const badgeSz = dmLerp(30, targetBadge, foldAmt);
    const compactCenter = (1 - titleKeep) * foldAmt;
    const centeredPadX = Math.max(1, (drawW - 2 - badgeSz) / 2);
    const tabPadX =
      titleKeep <= 0.04 ? centeredPadX : dmLerp(isCurBase ? 7 : 8, centeredPadX, 1 - titleKeep);
    const padX = dmLerp(13, tabPadX, foldAmt);
    const tabPadTop = Math.max(3, (DM_TAB_VISIBLE_H - 2 - badgeSz) / 2);
    const tabPadBot = Math.max(8, DM_TAB_H - 2 - badgeSz - tabPadTop);
    const padTop = dmLerp(10, tabPadTop, foldAmt);
    const padBot = dmLerp(9, tabPadBot, foldAmt);
    const gapVal = dmLerp(10, compactCenter > 0.5 ? 0 : isCurBase ? 5.5 : 6, foldAmt);

    if (r.hd) {
      r.hd.style.padding = `${padTop.toFixed(1)}px ${padX.toFixed(1)}px ${padBot.toFixed(1)}px`;
      r.hd.style.minHeight = foldAmt > 0.05 ? dmLerp(48, DM_TAB_H, foldAmt).toFixed(1) + 'px' : '';
      r.hd.style.gap = gapVal.toFixed(1) + 'px';
      r.hd.style.borderBottomColor = foldAmt > 0.2 ? 'transparent' : '';
    }
    if (r.badge) {
      r.badge.style.width = badgeSz.toFixed(1) + 'px';
      r.badge.style.height = badgeSz.toFixed(1) + 'px';
      r.badge.style.flexBasis = badgeSz.toFixed(1) + 'px';
      r.badge.style.borderRadius = badgeSz < 24 ? '6.5px' : '';
      if (!r.isOv) {
        r.badge.style.fontSize = badgeSz < 25 ? Math.max(10, badgeSz * 0.48).toFixed(1) + 'px' : '';
      }
    }
    if (r.isOv) {
      if (r.offBtn) {
        r.offBtn.style.opacity = bodyOp.toFixed(3);
        r.offBtn.style.pointerEvents = foldAmt > 0.25 ? 'none' : '';
      }
      if (r.starNum) {
        const starOp = dmClamp((foldAmt - 0.14) / 0.52, 0, 1);
        r.starNum.style.opacity = starOp.toFixed(3);
      }
      if (r.starIc) {
        const icSz = Math.round(badgeSz * 0.57);
        r.starIc.style.width = icSz + 'px';
        r.starIc.style.height = icSz + 'px';
      }
    }
    if (r.nm) {
      const baseNmSz = railW <= 360 ? 16 : 18;
      const tabNmSz = isCurBase ? 12 : 12.5;
      r.nm.style.fontSize = foldAmt > 0.02 ? dmLerp(baseNmSz, tabNmSz, foldAmt).toFixed(2) + 'px' : '';
      const wantNm = foldAmt > 0.5 ? r.shortName : r.fullName;
      if (r.nm.textContent !== wantNm) r.nm.textContent = wantNm;
    }
  }
}

function animateDesktopP(targetP, { instant = false, baseMs = 240, perCardMs = 130, maxMs = 860, onDone = null } = {}) {
  if (!WIDE()) return;
  if (!ensureDesktopMorphReady()) return;
  const maxP = S.DAY || S.LEGM || _dmClosingDayBase != null ? _dmCards.length : _dmCards.length - 1;
  const clampedTarget = dmClamp(targetP, 0, maxP);
  _dmTargetP = clampedTarget;
  cancelDesktopMorphAnim();

  const startP = _dmP;
  const dist = Math.abs(clampedTarget - startP);
  if (instant || RM() || dist < 0.002) {
    layoutDesktopMorph(clampedTarget);
    if (onDone) onDone();
    return;
  }

  const dur = Math.min(maxMs, baseMs + dist * perCardMs);
  const t0 = performance.now();
  const step = now => {
    if (!WIDE()) {
      _dmAnimRaf = 0;
      return;
    }
    const u = dmClamp((now - t0) / dur, 0, 1);
    layoutDesktopMorph(dmLerp(startP, clampedTarget, dmEaseInOutCubic(u)));
    if (u < 1) {
      _dmAnimRaf = requestAnimationFrame(step);
    } else {
      _dmAnimRaf = 0;
      layoutDesktopMorph(clampedTarget);
      if (onDone) onDone();
    }
  };
  _dmAnimRaf = requestAnimationFrame(step);
}

function refreshDesktopMorphMetrics(force = false) {
  if (!WIDE()) return;
  if (!ensureDesktopMorphReady(force)) return;
  layoutDesktopMorph(_dmP);
}

export function syncViewportCardsMode(crossed = false) {
  const cards = $('#cards');
  if (!cards) return;
  if (WIDE()) {
    if (crossed) {
      if (!cards.querySelector('.card2.ov-card') && S.ch) {
        cleanupElevCharts(cards);
        cards.innerHTML = S.ch;
        syncActiveOffId();
        syncInlineBar();
        paintWx();
        updOff();
      }
      _dmActive = false;
      _dmMeasureKey = '';
      ensureDesktopMorphReady(true);
      if (S.DAY) {
        const baseC = activeDayBaseIdx();
        _dmDayBase = baseC;
        _dmFromDayBase = null;
        _dmClosingDayBase = null;
        mountDesktopDayFront(dayCard(S.DAY), { instant: true });
        animateDesktopP(baseC + 1, { instant: true });
      } else if (S.LEGM) {
        const baseC = activeDayBaseIdx();
        _dmDayBase = baseC;
        _dmFromDayBase = null;
        _dmClosingDayBase = null;
        mountDesktopDayFront(legCard(S.LEGM), { instant: true });
        animateDesktopP(baseC + 1, { instant: true });
      } else {
        removeDesktopDayFront(true);
        _dmDayBase = null;
        _dmFromDayBase = null;
        _dmClosingDayBase = null;
        animateDesktopP(S.cur || 0, { instant: true });
      }
    } else {
      refreshDesktopMorphMetrics(false);
    }
  } else if (crossed) {
    teardownDesktopMorph();
    cards.scrollTop = 0;
    if (S.DAY) {
      cleanupElevCharts(cards);
      cards.innerHTML = dayCard(S.DAY);
      cards.scrollLeft = 0;
      mountElevCharts(cards);
    } else if (S.LEGM) {
      cleanupElevCharts(cards);
      cards.innerHTML = legCard(S.LEGM);
      cards.scrollLeft = 0;
      mountElevCharts(cards);
    }
  }
}

function setCatDockHVar(px) {
  const v = Math.max(0, Math.round(px));
  if (_lastCatDockH === v) return;
  _lastCatDockH = v;
  document.documentElement.style.setProperty('--catDockH', v + 'px');
}

function setStackFrontHVar(px) {
  const v = Math.max(0, Math.round(px));
  if (_lastStackFrontH === v) return;
  _lastStackFrontH = v;
  document.documentElement.style.setProperty('--stackFrontH', v + 'px');
}

function renderCatalogTabsHtml(tripId, tabCount, curBaseTab) {
  const ovGrad = (CAT_OV_GRADS[tripId] || CAT_OV_GRADS.eurotour).css;
  let html = '';
  for (let c = 0; c < tabCount; c++) {
    const isCur = c === curBaseTab;
    if (c === 0) {
      html += `<button type="button" class="ct-tab is-ov${isCur ? ' is-cur-base' : ''}" data-cat-c="0" style="--tab-grad:${ovGrad}" title="Обзор" aria-label="Обзор маршрута"${isCur ? ' aria-current="true"' : ''}><span class="ct-n ct-star" aria-hidden="true">${catStarSvg(tripId)}</span><span class="ct-lbl">Обзор</span></button>`;
    } else {
      const bi = c - 1;
      const b = D.B && D.B[bi];
      if (!b) continue;
      const cc = ctB(bi);
      const lbl = shortN(b.n);
      const fullTitle = `${c}. ${lbl}`;
      html += `<button type="button" class="ct-tab${isCur ? ' is-cur-base' : ''}" data-cat-c="${c}" style="--tab-col:var(--c-${cc});--tab-tint:color-mix(in srgb, var(--c-${cc}) 14%, transparent)" title="${escAttr(fullTitle)}" aria-label="${escAttr(fullTitle)}"${isCur ? ' aria-current="true"' : ''}><span class="ct-n">${c}</span><span class="ct-lbl">${escH(lbl)}</span></button>`;
    }
  }
  return html;
}

export function syncCardStack(opts = {}) {
  const dock = $('#catDock');
  const row = $('#catTabsRow');
  const cards = $('#cards');
  if (!dock || !row || !cards) return;

  const isWide = WIDE();
  const tripId = curTripId();
  const bLen = Array.isArray(D.B) ? D.B.length : 0;
  const isDayOrLeg = Boolean(S.DAY || S.LEGM);

  if (isWide) {
    dock.hidden = true;
    document.body.classList.remove('cat-dock-pad', 'stack-day', 'stack-base');
    setCatDockHVar(0);
    if (_stackSettleTimer) {
      clearTimeout(_stackSettleTimer);
      _stackSettleTimer = null;
    }
    const tripChanged = _dmTripId !== tripId;
    if (tripChanged) {
      cancelDesktopMorphAnim();
      removeDesktopDayFront(true);
      _dmDayBase = isDayOrLeg ? activeDayBaseIdx() : null;
      _dmFromDayBase = null;
      _dmClosingDayBase = null;
      _dmP = isDayOrLeg ? (_dmDayBase || 1) + 1 : S.cur || 0;
      _dmTargetP = _dmP;
    }
    if (ensureDesktopMorphReady(false, tripId) && !_dmAnimRaf) {
      layoutDesktopMorph(_dmP);
    }
    return;
  }

  if (_dmActive) {
    teardownDesktopMorph();
  }

  const popEl = $('#pop');
  const isPopOpen =
    document.body.classList.contains('pop-open') &&
    Boolean(popEl && popEl.classList.contains('on'));

  document.body.classList.toggle('stack-day', isDayOrLeg);
  document.body.classList.toggle('stack-base', !isDayOrLeg);

  let tabCount = 0;
  let curBaseTab = -1;

  if (isDayOrLeg && bLen > 0) {
    const activeBaseC = activeDayBaseIdx();
    tabCount = activeBaseC + 1;
    curBaseTab = activeBaseC;
  } else {
    const activeC = Math.max(0, Math.min(S.cur || 0, bLen));
    if (isPopOpen) {
      tabCount = activeC + 1;
      curBaseTab = activeC;
    } else {
      tabCount = activeC;
      curBaseTab = -1;
    }
  }

  const wasHidden = dock.hidden;
  const wantHidden = tabCount <= 0;
  dock.hidden = wantHidden;
  dock.classList.remove('is-substack');
  dock.classList.toggle('is-pop-3layer', isPopOpen && isDayOrLeg && !wantHidden);
  dock.classList.toggle('is-pop-2layer', isPopOpen && !isDayOrLeg && !wantHidden);
  row.classList.toggle('is-single', tabCount <= 1);
  row.classList.toggle('is-compact', tabCount >= 4);
  row.classList.toggle('is-dense', tabCount >= 6);
  row.classList.toggle('is-ultra', tabCount >= 8);
  row.classList.toggle('has-cur', curBaseTab >= 0);

  const lip = $('#catLip');
  if (lip) lip.classList.toggle('is-single', tabCount <= 1);

  const sig = wantHidden ? 'hidden' : `${tripId}|${tabCount}|${curBaseTab}|${bLen}`;
  if (sig !== _lastCatSig) {
    _lastCatSig = sig;
    row.innerHTML = wantHidden ? '' : renderCatalogTabsHtml(tripId, tabCount, curBaseTab);
  }

  if (_stackSettleTimer && (isPopOpen || !opts || !opts.fromPopClose)) {
    clearTimeout(_stackSettleTimer);
    _stackSettleTimer = null;
  }

  document.body.classList.remove('cat-dock-pad');
  setCatDockHVar(0);
  if (!isPopOpen) {
    if (opts && opts.fromPopClose && _lastStackFrontH > 0) {
      if (!_stackSettleTimer) {
        _stackSettleTimer = setTimeout(() => {
          _stackSettleTimer = null;
          if (!WIDE() && !document.body.classList.contains('pop-open')) {
            syncCardStack();
            layout({ fromStack: true });
          }
        }, 320);
      }
    } else {
      const activeEl = isDayOrLeg
        ? cards.querySelector('.card2')
        : cards.querySelector('.card2.cur') || findCardEl(S.cur, tripId, cards) || cards.querySelector('.card2');
      if (activeEl) {
        const ch = activeEl.offsetHeight;
        if (ch > 0) {
          S._frontCardH = ch;
          setStackFrontHVar(ch + 9);
        }
      }
    }
  }
  if ((!opts || !opts.fromLayout) && wasHidden !== wantHidden) {
    layout({ fromStack: true, fromPopClose: Boolean(opts && opts.fromPopClose) });
  }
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

function resetTopDockTransform() {
  const topEl = $('#top');
  if (topEl && topEl.style.transform) topEl.style.transform = '';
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
  resetTopDockTransform();
  const cards = $('#cards');
  if (cards && cards.style.getPropertyValue('--rail-clip')) cards.style.removeProperty('--rail-clip');
  if (WIDE()) {
    refreshDesktopMorphMetrics(false);
    syncCardStack();
  }
}

function scheduleRailDock() {
  if (_railDockRaf) return;
  _railDockRaf = requestAnimationFrame(updateRailDock);
}

export function scrollRailToTrip(tripId, { smooth = true } = {}) {
  if (!hasUnifiedRail()) return false;
  const cards = $('#cards');
  if (!cards) return false;
  if (S.DAY || S.LEGM) {
    S.DAY = null;
    S.lastDay = null;
    S.LEGM = null;
    markStrip();
    if (WIDE()) {
      removeDesktopDayFront(true);
      _dmDayBase = null;
      _dmFromDayBase = null;
      _dmClosingDayBase = null;
    } else {
      cleanupElevCharts(cards);
      cards.innerHTML = S.ch;
      paintWx();
      updOff();
    }
    document.body.classList.remove('cat-dock-pad', 'stack-day');
  }
  syncActiveOffId();
  syncInlineBar();
  const useSmooth = !!smooth && !RM();
  _railTargetTrip = tripId;
  _progRailUntil = Date.now() + (useSmooth ? 720 : 320);
  _progScrollUntil = Date.now() + (useSmooth ? 850 : 320);

  if (_railSettleCleanup) {
    const fn = _railSettleCleanup;
    _railSettleCleanup = null;
    fn();
  }

  if (WIDE()) {
    if (!cards.querySelector('.card2.ov-card') && S.ch) {
      cleanupElevCharts(cards);
      cards.innerHTML = S.ch;
      syncActiveOffId();
      syncInlineBar();
      paintWx();
      updOff();
    }
    const tripChanged = _dmTripId !== tripId;
    ensureDesktopMorphReady(tripChanged, tripId);
    if (tripChanged) {
      _dmP = 0;
      _dmTargetP = 0;
      layoutDesktopMorph(0);
    } else {
      animateDesktopP(0, { instant: !useSmooth });
    }
    return true;
  }

  const ovEl = findCardEl(0, tripId, cards);
  if (ovEl) toCard(ovEl, useSmooth);
  return true;
}

export function resetCardsScroll() {
  cancelAnimationFrame(_toCardRaf);
  _toCardRaf = 0;
  cancelAnimationFrame(_railDockRaf);
  _railDockRaf = 0;
  cancelDesktopMorphAnim();
  removeDesktopDayFront(true);
  _dmDayBase = null;
  _dmFromDayBase = null;
  _dmClosingDayBase = null;
  clearTimeout(_scrollDebounce);
  clearTimeout(_snapRestoreTimer);
  _snapRestoreTimer = null;
  if (_railSettleCleanup) {
    const fn = _railSettleCleanup;
    _railSettleCleanup = null;
    fn();
  }
  _railTargetTrip = null;
  _progRailUntil = 0;
  _progScrollUntil = Date.now() + 260;
  resetTopDockTransform();
  document.body.classList.remove('cat-dock-pad', 'stack-day');
  const cards = $('#cards');
  if (!cards) return;
  cards.style.scrollSnapType = '';
  cards.style.removeProperty('--rail-clip');
  cards.scrollTo({ top: 0, left: 0, behavior: 'auto' });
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

export function selectDay(k, anim = true) {
  if (!D.DAYPLAN[k]) return;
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
  resetTopDockTransform();
  if (single) {
    document.querySelectorAll('#strip .sg').forEach(e => e.classList.toggle('on', e.dataset.d === k));
  } else {
    document.querySelectorAll('#strip .sg').forEach((e, j) => e.classList.toggle('on', j === S.cur - 1));
  }
  markStrip();
  const cards = $('#cards');
  if (WIDE()) {
    if (!cards.querySelector('.card2.ov-card') && S.ch) {
      cleanupElevCharts(cards);
      cards.innerHTML = S.ch;
      syncActiveOffId();
      syncInlineBar();
      paintWx();
      updOff();
    }
    const activeBaseC = activeDayBaseIdx();
    _dmFromDayBase = wasDayOrLeg && prevDayBase != null && prevDayBase !== activeBaseC ? prevDayBase : null;
    _dmClosingDayBase = null;
    _dmDayBase = activeBaseC;
    ensureDesktopMorphReady();
    mountDesktopDayFront(dayCard(k), { instant: !anim || RM() || wasDayOrLeg });
    animateDesktopP(activeBaseC + 1, {
      instant: !anim || RM(),
      baseMs: 280,
      perCardMs: 110,
      onDone: () => {
        _dmFromDayBase = null;
        layoutDesktopMorph(_dmP);
      }
    });
    syncCardStack();
  } else {
    cleanupElevCharts(cards);
    cards.innerHTML = dayCard(k);
    cards.scrollLeft = 0;
    cards.scrollTop = 0;
    mountElevCharts(cards);
    syncCardStack();
  }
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
  const prevDayBase = _dmDayBase != null ? _dmDayBase : activeDayBaseIdx();
  S.DAY = null;
  S.lastDay = null;
  markStrip();
  const cards = $('#cards');
  const targetIdx = isSingleBase() ? Math.min(i, 1) : Math.max(0, Math.min(i, D.B.length));
  if (WIDE()) {
    _dmDayBase = null;
    _dmFromDayBase = null;
    _dmClosingDayBase = prevDayBase;
    removeDesktopDayFront(!anim || RM());
    document.body.classList.remove('cat-dock-pad', 'stack-day');
    focus(targetIdx, anim, false);
    animateDesktopP(targetIdx, {
      instant: !anim || RM(),
      onDone: () => {
        _dmClosingDayBase = null;
        layoutDesktopMorph(_dmP);
      }
    });
    return;
  }
  cleanupElevCharts(cards);
  cards.innerHTML = S.ch;
  document.body.classList.remove('cat-dock-pad', 'stack-day');
  syncActiveOffId();
  syncInlineBar();
  paintWx();
  updOff();
  const el = findCardEl(targetIdx, curTripId(), cards);
  focus(targetIdx, anim, false);
  if (el) toCard(el, false);
  updateRailDock();
  syncCardStack();
}

export function openLeg(i, anim = true, fromDay = true) {
  if (isSingleBase() || !legB(i) || i < 1) return;
  S.OV_CTRY = null;
  syncOvCtryPressed();
  const wasDayOrLeg = Boolean(S.DAY || S.LEGM);
  const prevDayBase = wasDayOrLeg ? _dmDayBase : null;
  S.DAY = null;
  S.lastDay = null;
  markStrip();
  S.LEGM = i;
  S.LEGD = !!fromDay;
  resetTopDockTransform();
  document.body.classList.remove('cat-dock-pad', 'stack-day');
  const cards = $('#cards');
  const mountLegDesktop = () => {
    if (!cards.querySelector('.card2.ov-card') && S.ch) {
      cleanupElevCharts(cards);
      cards.innerHTML = S.ch;
      syncActiveOffId();
      syncInlineBar();
      paintWx();
      updOff();
    }
    const activeBaseC = activeDayBaseIdx();
    _dmFromDayBase = wasDayOrLeg && prevDayBase != null && prevDayBase !== activeBaseC ? prevDayBase : null;
    _dmClosingDayBase = null;
    _dmDayBase = activeBaseC;
    ensureDesktopMorphReady();
    mountDesktopDayFront(legCard(i), { instant: !anim || RM() || wasDayOrLeg });
    animateDesktopP(activeBaseC + 1, {
      instant: !anim || RM(),
      baseMs: 280,
      perCardMs: 110,
      onDone: () => {
        _dmFromDayBase = null;
        layoutDesktopMorph(_dmP);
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
    if (WIDE()) {
      mountLegDesktop();
    } else {
      cleanupElevCharts(cards);
      cards.innerHTML = legCard(i);
      cards.scrollLeft = 0;
      cards.scrollTop = 0;
      mountElevCharts(cards);
      syncCardStack();
    }
    renderEndLeg(anim);
    return;
  }
  hidePop({ instant: true });
  closeSheet();
  if (WIDE()) {
    mountLegDesktop();
  } else {
    cleanupElevCharts(cards);
    cards.innerHTML = legCard(i);
    cards.scrollLeft = 0;
    cards.scrollTop = 0;
    mountElevCharts(cards);
    syncCardStack();
  }
  focus(i + 1, anim, true);
}

export function exitLeg(c) {
  const prevDayBase = _dmDayBase != null ? _dmDayBase : activeDayBaseIdx();
  S.LEGM = null;
  const cards = $('#cards');
  const targetC = Math.max(0, Math.min(c, D.B.length));
  if (WIDE()) {
    _dmDayBase = null;
    _dmFromDayBase = null;
    _dmClosingDayBase = prevDayBase;
    removeDesktopDayFront(RM());
    document.body.classList.remove('cat-dock-pad', 'stack-day');
    focus(targetC, true, false);
    animateDesktopP(targetC, {
      instant: RM(),
      onDone: () => {
        _dmClosingDayBase = null;
        layoutDesktopMorph(_dmP);
      }
    });
    return;
  }
  cleanupElevCharts(cards);
  cards.innerHTML = S.ch;
  document.body.classList.remove('cat-dock-pad', 'stack-day');
  syncActiveOffId();
  syncInlineBar();
  paintWx();
  updOff();
  const el = findCardEl(targetC, curTripId(), cards);
  focus(targetC, true, false);
  if (el) toCard(el, false);
  updateRailDock();
  syncCardStack();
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
  cancelAnimationFrame(_toCardRaf);
  _toCardRaf = 0;
  clearTimeout(_scrollDebounce);
  clearTimeout(_snapRestoreTimer);
  _snapRestoreTimer = null;
  const useSmooth = !!sm && !RM();
  _progScrollUntil = Date.now() + (useSmooth ? 850 : 250);
  if (WIDE()) {
    const targetC = el.dataset.c != null ? +el.dataset.c : typeof c === 'number' ? c : 0;
    if (el.dataset.tripId && el.dataset.tripId !== _dmTripId) {
      ensureDesktopMorphReady(true, el.dataset.tripId);
    }
    animateDesktopP(targetC, { instant: !useSmooth });
    return;
  }
  const runMobileScroll = () => {
    _toCardRaf = 0;
    if (!el.isConnected) return;
    const targetLeft = Math.max(0, Math.round(el.offsetLeft - (cards.clientWidth - el.offsetWidth) / 2));
    cards.style.scrollSnapType = 'none';
    if (!useSmooth) {
      cards.scrollLeft = targetLeft;
      _snapRestoreTimer = setTimeout(() => {
        _snapRestoreTimer = null;
        cards.style.scrollSnapType = '';
      }, 60);
      return;
    }
    cards.scrollTo({ left: targetLeft, behavior: 'smooth' });
    _snapRestoreTimer = setTimeout(() => {
      _snapRestoreTimer = null;
      cards.style.scrollSnapType = '';
    }, 540);
  };
  _toCardRaf = requestAnimationFrame(runMobileScroll);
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
    focus(i, true, false);
  } else {
    hidePop();
    const bb = boundsForCard(i, false);
    if (bb && bb.isValid()) fly(bb, 14, true);
  }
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
  <div class="tb">
    <button class="btn btn-secondary btn-icon${vUnlocked ? ' unlocked' : ''}" type="button" data-ib="vault" aria-label="Брони и билеты" title="${vUnlocked ? 'Брони и билеты (открыто)' : 'Брони и билеты'}">${svgI(vUnlocked ? 'unlock' : 'lock')}</button>
    <button class="btn btn-secondary btn-icon" type="button" data-ib="theme" aria-label="Тёмная / светлая тема"><svg class="ic th-m" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg><svg class="ic th-s" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m-7.07-2.93 1.41-1.41m11.32-11.32 1.41-1.41M2 12h2m16 0h2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41"/></svg></button>
    <button class="btn btn-secondary btn-icon${S.VP_ON ? ' on' : ''}" type="button" data-ib="vp" aria-label="Фототочки на карте" aria-pressed="${S.VP_ON ? 'true' : 'false'}" title="Фототочки по дороге"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg></button>
    <button class="btn btn-secondary btn-icon" type="button" data-ib="fit" aria-label="Весь маршрут"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg></button>
  </div>
  <div class="ib-strip">${stripHtml}</div>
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
    _dmTripId = '';
    _dmCards = [];
    _dmFullH = [];
    _dmMeasureKey = '';
    _dmP = 0;
    _dmTargetP = 0;
    _dmDayBase = null;
    _dmFromDayBase = null;
    _dmClosingDayBase = null;
    mountElevCharts(cards);
    syncActiveOffId();
    syncInlineBar();
    updOff();
    resetCardsScroll();
    if (WIDE()) {
      ensureDesktopMorphReady(true, activeId);
      layoutDesktopMorph(0);
    } else if (hasUnifiedRail() && activeId === 'eurotour') {
      scrollRailToTrip('eurotour', { smooth: false });
    } else {
      scheduleRailDock();
    }
    syncCardStack();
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
  S.actions.refreshDayCard = () => {
    const cards = $('#cards');
    if (!cards || !S.DAY) return;
    if (WIDE()) {
      mountDesktopDayFront(dayCard(S.DAY), { instant: true });
      return;
    }
    cleanupElevCharts(cards);
    cards.innerHTML = dayCard(S.DAY);
    mountElevCharts(cards);
    layout();
  };
  S.actions.syncInlineBar = syncInlineBar;
  S.actions.syncActiveOffId = syncActiveOffId;
  S.actions.updateRailDock = updateRailDock;
  S.actions.syncCardStack = syncCardStack;

  if (!_dmFontsHooked && document.fonts && document.fonts.ready) {
    _dmFontsHooked = true;
    document.fonts.ready
      .then(() => {
        if (WIDE()) refreshDesktopMorphMetrics(true);
      })
      .catch(() => {});
  }

  const dock = $('#catDock');
  if (dock && !_catDockBound) {
    _catDockBound = true;
    dock.onclick = e => {
      const tab = e.target.closest('.ct-tab[data-cat-c]');
      if (!tab) return;
      const tabIdx = +tab.dataset.catC;
      if (!Number.isFinite(tabIdx)) return;
      const popEl = $('#pop');
      const popOpen = Boolean(
        popEl && popEl.classList.contains('on') && document.body.classList.contains('pop-open')
      );
      if (S.DAY) {
        if (popOpen) hidePop({ instant: true });
        exitDay(tabIdx);
        return;
      }
      if (S.LEGM) {
        if (popOpen) hidePop({ instant: true });
        exitLeg(tabIdx);
        return;
      }
      if (!WIDE() && popOpen) {
        if (tabIdx === S.cur) {
          closePop();
          return;
        }
        hidePop({ instant: true });
      }
      goCard(tabIdx);
    };
  }

  if (_cardsInited) return;
  _cardsInited = true;

  const cards = $('#cards');
  if (!cards) return;

  cards.addEventListener(
    'wheel',
    e => {
      if (!WIDE() || S.DAY || S.LEGM) return;
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 28;
      else if (e.deltaMode === 2) dy *= 320;
      if (Math.abs(e.deltaX) > Math.abs(dy) * 1.4 || !dy) return;
      e.preventDefault();
      _dayBrowseBridge = null;

      const now = performance.now();
      if (now - _dmWheelLastTs > 220 || _dmWheelAcc * dy < 0) {
        _dmWheelAcc = 0;
      }
      _dmWheelLastTs = now;
      if (now < _dmWheelCooldownUntil) return;

      _dmWheelAcc += dy;
      if (Math.abs(_dmWheelAcc) < DM_WHEEL_THRESHOLD) return;

      const dir = _dmWheelAcc > 0 ? 1 : -1;
      _dmWheelAcc = 0;
      _dmWheelCooldownUntil = now + DM_WHEEL_COOLDOWN_MS;

      const curTarget = Math.round(_dmTargetP);
      const maxIdx = Array.isArray(D.B) ? D.B.length : 0;
      if (dir > 0) {
        if (curTarget < maxIdx) {
          const nextIdx = Math.min(maxIdx, curTarget + 1);
          focus(nextIdx, true, false);
          animateDesktopP(nextIdx);
        } else if (isSingleBase() && curTripId() === 'istanbul' && hasUnifiedRail() && _railTripHandler && !_railSwitchBusy) {
          _dmWheelCooldownUntil = now + 520;
          triggerRailTripSwitch('eurotour');
        }
      } else {
        if (curTarget > 0) {
          const prevIdx = Math.max(0, curTarget - 1);
          focus(prevIdx, true, false);
          animateDesktopP(prevIdx);
        } else if (curTripId() === 'eurotour' && hasUnifiedRail() && _railTripHandler && !_railSwitchBusy) {
          _dmWheelCooldownUntil = now + 520;
          triggerRailTripSwitch('istanbul');
        }
      }
    },
    { passive: false }
  );

  cards.addEventListener(
    'scroll',
    () => {
      if (WIDE()) return;
      if (S.DAY || S.LEGM || Date.now() < _progScrollUntil) return;
      _dayBrowseBridge = null;
      clearTimeout(_scrollDebounce);
      _scrollDebounce = setTimeout(async () => {
        if (S.DAY || S.LEGM || WIDE() || Date.now() < _progScrollUntil) return;
        const mid = cards.scrollLeft + cards.clientWidth / 2;
        const els = cardEls(cards);
        let bestEl = null;
        let bd = 1e9;
        els.forEach(c => {
          const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid);
          if (d < bd) {
            bd = d;
            bestEl = c;
          }
        });
        if (!bestEl) return;
        const targetTrip = bestEl.dataset.tripId || curTripId();
        const targetC = bestEl.dataset.c != null ? +bestEl.dataset.c : 0;
        if (targetTrip !== curTripId() && _railTripHandler) {
          await _railTripHandler(targetTrip, { fromRail: true, skipRender: true });
          syncActiveOffId();
          syncInlineBar();
          focus(targetC, true, false);
        } else if (targetC !== S.cur || S.LEG) {
          focus(targetC, true, false);
        }
      }, 90);
    },
    { passive: true }
  );

  cards.onclick = async e => {
    if (e.target.closest('.elv,#offb,[data-off-trip],#euroInlineBar')) return;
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

    if (
      WIDE() &&
      (S.DAY || S.LEGM) &&
      cardEl &&
      cardEl.classList.contains('dm-card') &&
      !cardEl.classList.contains('dm-day-front') &&
      clickedC != null
    ) {
      if (S.DAY) exitDay(clickedC, true);
      else exitLeg(clickedC);
      return;
    }

    if (
      !WIDE() &&
      document.body.classList.contains('pop-open') &&
      (S.DAY || S.LEGM) &&
      cardEl &&
      !e.target.closest('[data-xday],[data-xleg]')
    ) {
      closePop();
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

    const ensureTrip = async (skipRender = false) => {
      if (clickedTrip && clickedTrip !== curTripId() && _railTripHandler) {
        await _railTripHandler(clickedTrip, { fromRail: true, skipRender });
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
        await ensureTrip(true);
        focus(clickedC, true, false);
        toCard(cardEl, true);
      } else if (clickedC !== S.cur || (clickedC === 0 && S.OV_CTRY) || (WIDE() && Math.abs(_dmTargetP - clickedC) > 0.01)) {
        focus(clickedC, true, false);
        if (WIDE()) animateDesktopP(clickedC);
        else toCard(cardEl, true);
      } else {
        hidePop();
        const bb = boundsForCard(clickedC, S.LEG);
        if (bb && bb.isValid()) fly(bb, 14, true);
      }
    }
    if (ovc && ovcCc) {
      const switched = !!(clickedTrip && clickedTrip !== curTripId());
      await ensureTrip(true);
      selectOverviewCountry(ovcCc);
      if (switched) {
        scrollRailToTrip(clickedTrip || curTripId(), { smooth: true });
      } else if (WIDE()) {
        animateDesktopP(0);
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
        await ensureTrip(true);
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
      await ensureTrip(true);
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
      await ensureTrip(false);
      openGuide(gdTab, { originEl: gd });
      return;
    }
    if (sh) {
      await ensureTrip(false);
      S.SLEG = shLeg ? 1 : shIdx > 0 ? 2 : 0;
      openSheet(shIdx, shTab, null, { originEl: sh });
    }
  };

  let x0;
  let y0;
  let touchInElv = false;
  cards.addEventListener(
    'touchstart',
    e => {
      touchInElv = !!(e.target && e.target.closest && e.target.closest('.elv'));
      if (_snapRestoreTimer) {
        clearTimeout(_snapRestoreTimer);
        _snapRestoreTimer = null;
        cards.style.scrollSnapType = '';
      }
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    },
    { passive: true }
  );
  cards.addEventListener(
    'touchend',
    e => {
      if (touchInElv) return;
      const dx = e.changedTouches[0].clientX - x0;
      const dy = e.changedTouches[0].clientY - y0;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      const dir = dx < 0 ? 1 : -1;
      if (S.DAY) {
        const animTarget = () => (WIDE() ? cards.querySelector(':scope > .dm-day-front') : cards.firstElementChild);
        if (stepSeq(dir) && animTarget()) {
          animTarget().animate(
            [
              { transform: `translateX(${dir > 0 ? 40 : -40}px)`, opacity: 0.4 },
              { transform: 'none', opacity: 1 }
            ],
            { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }
          );
        }
        return;
      }
      if (!S.LEGM && S.cur === 0 && _dayBrowseBridge === curTripId()) {
        clearTimeout(_scrollDebounce);
        _progScrollUntil = Date.now() + 600;
        stepOverviewBridge(dir);
      }
    },
    { passive: true }
  );

  wSwipe(cards, d => {
    if (S.DAY) {
      const animTarget = () => (WIDE() ? cards.querySelector(':scope > .dm-day-front') : cards.firstElementChild);
      if (stepSeq(d) && animTarget()) {
        animTarget().animate(
          [
            { transform: `translateX(${d > 0 ? 40 : -40}px)`, opacity: 0.4 },
            { transform: 'none', opacity: 1 }
          ],
          { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }
        );
      }
    } else if (S.LEGM) {
      const n = S.LEGM + d;
      if (n >= 1 && n <= D.B.length) openLeg(n);
    } else if (S.cur === 0 && _dayBrowseBridge === curTripId() && stepOverviewBridge(d)) {
      return;
    } else if (!WIDE()) {
      const curIdx = CI(S.cur, curTripId());
      const j = Math.max(0, Math.min(S.CARD.length - 1, curIdx + d));
      const target = S.CARD[j];
      if (target) {
        const el = findCardEl(target.c, target.tripId || curTripId(), cards);
        if (el) toCard(el, true);
      }
    }
  });

  addEventListener('resize', scheduleRailDock, { passive: true });

  setInterval(() => {
    document.querySelectorAll('.nowl').forEach(e => {
      e.innerHTML = nowLine(e.dataset.k);
    });
  }, 60000);
}
