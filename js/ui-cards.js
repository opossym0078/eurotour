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

function catStarSvg(tripId) {
  const cfg = CAT_OV_GRADS[tripId] || CAT_OV_GRADS.eurotour;
  const gid = `ctStarGrad-${tripId === 'istanbul' ? 'ist' : 'eu'}`;
  const stopsHtml = cfg.stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('');
  return `<svg class="ct-star-ic" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="${gid}" x1="0%" y1="0%" x2="100%" y2="100%">${stopsHtml}</linearGradient></defs><path fill="url(#${gid})" d="M12 2.4l2.92 5.92 6.53.95-4.72 4.6 1.11 6.5L12 17.3l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.4z"/></svg>`;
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
  const topEl = $('#top');
  if (!dock || !row || !cards) return;

  const isWide = WIDE();
  const tripId = curTripId();
  const bLen = Array.isArray(D.B) ? D.B.length : 0;
  const isDayOrLeg = Boolean(S.DAY || S.LEGM);
  const popEl = $('#pop');
  const isPopOpen =
    !isWide &&
    document.body.classList.contains('pop-open') &&
    Boolean(popEl && popEl.classList.contains('on'));

  document.body.classList.toggle('stack-day', !isWide && isDayOrLeg);
  document.body.classList.toggle('stack-base', !isWide && !isDayOrLeg);

  let tabCount = 0;
  let curBaseTab = -1;

  if (isDayOrLeg && bLen > 0) {
    let activeBaseC = 1;
    if (S.DAY && D.DAYPLAN && D.DAYPLAN[S.DAY]) {
      activeBaseC = D.DAYPLAN[S.DAY].b + 1;
    } else if (S.LEGM) {
      activeBaseC = Math.min(S.LEGM + 1, bLen);
    } else {
      activeBaseC = Math.max(1, Math.min(S.cur || 1, bLen));
    }
    activeBaseC = Math.max(1, Math.min(activeBaseC, bLen));
    tabCount = activeBaseC + 1;
    curBaseTab = activeBaseC;
  } else if (!isWide) {
    const activeC = Math.max(0, Math.min(S.cur || 0, bLen));
    if (isPopOpen) {
      tabCount = activeC + 1;
      curBaseTab = activeC;
    } else {
      tabCount = activeC;
      curBaseTab = -1;
    }
  } else if (bLen > 0) {
    const bar = $('#euroInlineBar');
    const topY = topEl ? parseFloat(getComputedStyle(topEl).top) || 10 : 10;
    const topBottom = topY + (topEl ? topEl.offsetHeight || 86 : 86);
    let inTripTransition = Boolean(topEl && topEl.style.transform);
    if (!inTripTransition && bar && bar.isConnected && bar.style.visibility !== 'hidden') {
      const barTop = bar.getBoundingClientRect().top;
      if (barTop > topY + 2 && barTop < topBottom + 64) {
        inTripTransition = true;
      }
    }
    if (!inTripTransition) {
      const tripCards = [...cards.querySelectorAll(`.card2[data-trip-id="${tripId}"]`)];
      const list = tripCards.length ? tripCards : cardEls(cards);
      let tucked = 0;
      for (let idx = 0; idx < list.length; idx++) {
        const cel = list[idx];
        const ccVal = cel.dataset.c != null ? +cel.dataset.c : idx;
        if (ccVal < 0 || ccVal >= bLen) continue;
        const cr = cel.getBoundingClientRect();
        if (cr.bottom <= topBottom + 50) {
          tucked = Math.max(tucked, ccVal + 1);
        } else {
          break;
        }
      }
      tabCount = Math.min(tucked, bLen);
    }
    curBaseTab = -1;
  }

  if (isWide && !isDayOrLeg) {
    const allRailCards = cardEls(cards);
    for (let idx = 0; idx < allRailCards.length; idx++) {
      const cel = allRailCards[idx];
      const sameTrip = !cel.dataset.tripId || cel.dataset.tripId === tripId;
      const ccVal = cel.dataset.c != null ? +cel.dataset.c : idx;
      const inCat = sameTrip && tabCount > 0 && ccVal >= 0 && ccVal < tabCount;
      if (cel.classList.contains('in-cat') !== inCat) {
        cel.classList.toggle('in-cat', inCat);
      }
    }
  } else {
    const staleInCat = cards.querySelectorAll('.card2.in-cat');
    for (let idx = 0; idx < staleInCat.length; idx++) {
      staleInCat[idx].classList.remove('in-cat');
    }
  }

  const wasHidden = dock.hidden;
  const wantHidden = tabCount <= 0;
  dock.hidden = wantHidden;
  dock.classList.toggle('is-substack', isWide && isDayOrLeg && !wantHidden);
  dock.classList.toggle('is-pop-3layer', !isWide && isPopOpen && isDayOrLeg && !wantHidden);
  dock.classList.toggle('is-pop-2layer', !isWide && isPopOpen && !isDayOrLeg && !wantHidden);
  row.classList.toggle('is-compact', tabCount >= 4);

  const lip = $('#catLip');
  if (lip) lip.classList.toggle('is-single', tabCount <= 1);

  const sig = wantHidden ? 'hidden' : `${tripId}|${tabCount}|${curBaseTab}|${bLen}`;
  if (sig !== _lastCatSig) {
    _lastCatSig = sig;
    row.innerHTML = wantHidden ? '' : renderCatalogTabsHtml(tripId, tabCount, curBaseTab);
  }

  if (_stackSettleTimer && (isWide || isPopOpen || !opts || !opts.fromPopClose)) {
    clearTimeout(_stackSettleTimer);
    _stackSettleTimer = null;
  }

  if (isWide) {
    const wantDockPad = isDayOrLeg && !wantHidden;
    document.body.classList.toggle('cat-dock-pad', wantDockPad);
    const dockH = wantHidden ? 0 : Math.ceil(dock.getBoundingClientRect().height);
    setCatDockHVar(dockH);
  } else {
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
  const topEl = $('#top');
  const cards = $('#cards');
  const bar = $('#euroInlineBar');
  const tb = bar ? bar.querySelector('.tb') : null;
  if (!topEl) return;
  if (!WIDE() || S.DAY || S.LEGM || !bar || !bar.isConnected) {
    resetTopDockTransform();
    if (cards && cards.style.getPropertyValue('--rail-clip')) cards.style.removeProperty('--rail-clip');
    if (bar && bar.style.visibility) bar.style.visibility = '';
    if (tb && tb.style.opacity) tb.style.opacity = '';
    if (WIDE()) syncCardStack();
    return;
  }
  const topY = parseFloat(getComputedStyle(topEl).top) || 10;
  const topH = topEl.offsetHeight || 86;
  const midClip = Math.round(topH * 0.5);
  const pushAt = topY + topH + 10;
  const barTop = bar.getBoundingClientRect().top;
  const now = Date.now();
  const inProg = now < _progRailUntil;

  if (barTop <= topY + 2) {
    if (topEl.style.transform) topEl.style.transform = '';
    if (cards) cards.style.setProperty('--rail-clip', midClip + 'px');
    if (bar.style.visibility !== 'hidden') bar.style.visibility = 'hidden';
    if (tb && tb.style.opacity !== '1') tb.style.opacity = '1';
    if (!inProg || _railTargetTrip === 'eurotour') {
      if (_railTargetTrip === 'eurotour') _railTargetTrip = null;
      if (curTripId() !== 'eurotour') triggerRailTripSwitch('eurotour');
    }
  } else {
    if (cards) {
      const clip = Math.max(0, Math.min(midClip, Math.floor(barTop - topY)));
      cards.style.setProperty('--rail-clip', clip + 'px');
    }
    if (bar.style.visibility) bar.style.visibility = '';
    if (barTop < pushAt) {
      const dy = Math.round(barTop - pushAt);
      topEl.style.transform = `translate3d(0, ${dy}px, 0)`;
      if (tb) {
        if (RM()) {
          tb.style.opacity = '0';
        } else {
          const p = (pushAt - barTop) / Math.max(1, pushAt - topY);
          const op = Math.max(0, Math.min(1, (p - 0.4) / 0.6));
          tb.style.opacity = op.toFixed(3);
        }
      }
    } else {
      if (topEl.style.transform) topEl.style.transform = '';
      if (tb && tb.style.opacity !== '0') tb.style.opacity = '0';
    }
    if (!inProg || _railTargetTrip === 'istanbul') {
      if (_railTargetTrip === 'istanbul' && barTop >= pushAt) _railTargetTrip = null;
      if (curTripId() !== 'istanbul') triggerRailTripSwitch('istanbul');
    }
  }
  syncCardStack();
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
    cleanupElevCharts(cards);
    cards.innerHTML = S.ch;
    document.body.classList.remove('cat-dock-pad', 'stack-day');
    paintWx();
    updOff();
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
    if (tripId === 'istanbul') {
      if (useSmooth) cards.scrollTo({ top: 0, behavior: 'smooth' });
      else cards.scrollTop = 0;
    } else {
      const bar = $('#euroInlineBar');
      const targetTop = bar ? Math.max(0, Math.round(bar.offsetTop)) : 0;
      if (useSmooth) cards.scrollTo({ top: targetTop, behavior: 'smooth' });
      else cards.scrollTop = targetTop;
    }
    if (!useSmooth) {
      updateRailDock();
      if (tripId === 'eurotour') {
        cancelAnimationFrame(_toCardRaf);
        _toCardRaf = requestAnimationFrame(() => {
          _toCardRaf = 0;
          if (!WIDE() || S.DAY || S.LEGM || curTripId() !== 'eurotour') return;
          const bar2 = $('#euroInlineBar');
          if (!bar2 || !bar2.isConnected) return;
          const nextTop = Math.max(0, Math.round(bar2.offsetTop));
          if (Math.abs(cards.scrollTop - nextTop) > 2) {
            cards.scrollTop = nextTop;
          }
          updateRailDock();
        });
      }
    } else {
      let settled = false;
      const onSettled = () => {
        if (settled) return;
        settled = true;
        if (_railSettleCleanup === cleanup) _railSettleCleanup = null;
        cleanup();
        updateRailDock();
      };
      const timer = setTimeout(onSettled, 780);
      const cleanup = () => {
        clearTimeout(timer);
        cards.removeEventListener('scrollend', onSettled);
      };
      _railSettleCleanup = cleanup;
      cards.addEventListener('scrollend', onSettled, { once: true });
    }
    scheduleRailDock();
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
  cleanupElevCharts(cards);
  cards.innerHTML = dayCard(k);
  cards.scrollLeft = 0;
  cards.scrollTop = 0;
  mountElevCharts(cards);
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
  S.DAY = null;
  S.lastDay = null;
  markStrip();
  const cards = $('#cards');
  cleanupElevCharts(cards);
  cards.innerHTML = S.ch;
  document.body.classList.remove('cat-dock-pad', 'stack-day');
  syncActiveOffId();
  syncInlineBar();
  paintWx();
  updOff();
  const targetIdx = isSingleBase() ? Math.min(i, 1) : i;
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
  S.DAY = null;
  S.lastDay = null;
  markStrip();
  S.LEGM = i;
  S.LEGD = !!fromDay;
  resetTopDockTransform();
  document.body.classList.remove('cat-dock-pad', 'stack-day');
  const cards = $('#cards');
  if (i === D.B.length) {
    S.FLY_ANIM = anim;
    S.cur = i;
    S.LEG = false;
    setCtry(ctB(D.B.length - 1));
    hidePop({ instant: true });
    closeSheet();
    document.querySelectorAll('#strip .sg').forEach((e, j) => e.classList.toggle('on', j === D.B.length - 1));
    cleanupElevCharts(cards);
    cards.innerHTML = legCard(i);
    cards.scrollLeft = 0;
    cards.scrollTop = 0;
    mountElevCharts(cards);
    syncCardStack();
    renderEndLeg(anim);
    return;
  }
  hidePop({ instant: true });
  closeSheet();
  cleanupElevCharts(cards);
  cards.innerHTML = legCard(i);
  cards.scrollLeft = 0;
  cards.scrollTop = 0;
  mountElevCharts(cards);
  syncCardStack();
  focus(i + 1, anim, true);
}

export function exitLeg(c) {
  S.LEGM = null;
  const cards = $('#cards');
  cleanupElevCharts(cards);
  cards.innerHTML = S.ch;
  document.body.classList.remove('cat-dock-pad', 'stack-day');
  syncActiveOffId();
  syncInlineBar();
  paintWx();
  updOff();
  const el = findCardEl(c, curTripId(), cards);
  focus(c, true, false);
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
    const computeDesktopTargetTop = () => {
      const firstCard = cardEls(cards)[0];
      if (el === firstCard) return 0;
      const elC = el.dataset.c != null ? +el.dataset.c : typeof c === 'number' ? c : 0;
      const cardsTop = cards.getBoundingClientRect().top;
      const topEl = $('#top');
      const topBottom = topEl ? topEl.getBoundingClientRect().bottom : cardsTop + 86;
      let desiredTop = topBottom + 10;
      if (elC > 0) {
        const dock = $('#catDock');
        const dockH =
          dock && !dock.hidden && dock.offsetHeight > 0
            ? dock.offsetHeight
            : _lastCatDockH > 0
              ? _lastCatDockH
              : elC === 1
                ? 39
                : 41;
        desiredTop = topBottom + 8 + dockH + 6;
      }
      return Math.max(0, Math.round(el.offsetTop - (desiredTop - cardsTop)));
    };
    if (hasUnifiedRail() && el.dataset.tripId) {
      _railTargetTrip = el.dataset.tripId;
      _progRailUntil = Date.now() + (useSmooth ? 720 : 320);
    }
    const targetTop = computeDesktopTargetTop();
    if (useSmooth) {
      cards.scrollTo({ top: targetTop, behavior: 'smooth' });
      scheduleRailDock();
    } else {
      cards.scrollTop = targetTop;
      updateRailDock();
      let frame = 0;
      const correctDesktopScroll = () => {
        _toCardRaf = 0;
        if (!el.isConnected || !WIDE() || S.DAY || S.LEGM) return;
        const nextTop = computeDesktopTargetTop();
        if (Math.abs(cards.scrollTop - nextTop) > 1) {
          cards.scrollTop = nextTop;
        }
        updateRailDock();
        if (++frame < 3) {
          _toCardRaf = requestAnimationFrame(correctDesktopScroll);
        }
      };
      _toCardRaf = requestAnimationFrame(correctDesktopScroll);
    }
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

  return `<article class="card2 ov ov-card" data-trip-id="${escH(tripId)}" data-c="0" data-ctry="${tripCc}"><div class="ov-hd">${offBtnHtml}<div class="nm">${escH(ov.title)}</div><div class="nts"><strong>${escH(ov.nights)}</strong>${nw(nightsNum)}</div></div><div class="cbd">${ctryBarHtml}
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
  return `<article class="card2 base-card" data-trip-id="${escH(tripId)}" data-c="${i + 1}" data-ctry="${cc}"><div class="chd"><div class="num numc" style="--cc:var(--c-${cc})">${i + 1}</div><div><div class="nm">${escH(b.n)}</div><div class="sub">${escH(b.c)} · ${escH(b.dt)}</div></div><div class="nts"><strong>${b.ni}</strong>${nw(b.ni)}</div></div><div class="cbd">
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
    mountElevCharts(cards);
    syncActiveOffId();
    syncInlineBar();
    updOff();
    resetCardsScroll();
    if (hasUnifiedRail() && activeId === 'eurotour') {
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
    if (!cards) return;
    if (S.DAY) {
      cleanupElevCharts(cards);
      cards.innerHTML = dayCard(S.DAY);
      mountElevCharts(cards);
      layout();
    }
  };
  S.actions.syncInlineBar = syncInlineBar;
  S.actions.syncActiveOffId = syncActiveOffId;
  S.actions.updateRailDock = updateRailDock;
  S.actions.syncCardStack = syncCardStack;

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
    'scroll',
    () => {
      if (WIDE()) {
        if (Date.now() >= _progScrollUntil && Date.now() >= _progRailUntil) _dayBrowseBridge = null;
        scheduleRailDock();
        return;
      }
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
    const isInteractiveChild = !!e.target.closest(
      'button,[data-go],[data-lg],[data-day],[data-dsh],[data-sh],[data-guide],[data-ov-ctry],#offb,[data-off-trip],.elv,a'
    );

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

    if (!S.DAY && !S.LEGM && cardEl && clickedC != null && !isInteractiveChild) {
      if (clickedTrip && clickedTrip !== curTripId()) {
        await ensureTrip(true);
        focus(clickedC, true, false);
        if (WIDE()) {
          if (clickedC === 0) {
            scrollRailToTrip(clickedTrip, { smooth: true });
          } else {
            _railTargetTrip = clickedTrip;
            _progRailUntil = Date.now() + 720;
            toCard(cardEl, true);
          }
        } else {
          toCard(cardEl, true);
        }
      } else if (clickedC !== S.cur || (clickedC === 0 && S.OV_CTRY)) {
        focus(clickedC, true, false);
        if (!WIDE()) toCard(cardEl, true);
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
      const inlineBar = $('#euroInlineBar');
      if (
        switched ||
        (WIDE() &&
          (clickedTrip === 'eurotour' || curTripId() === 'eurotour') &&
          inlineBar &&
          inlineBar.style.visibility !== 'hidden')
      ) {
        scrollRailToTrip(clickedTrip || curTripId(), { smooth: true });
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
        if (stepSeq(dir) && cards.firstElementChild) {
          cards.firstElementChild.animate(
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
      if (stepSeq(d) && cards.firstElementChild) {
        cards.firstElementChild.animate(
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
