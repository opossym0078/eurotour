// Eurotour · ES-module entry point, multi-trip switcher, boot sequence & global UX handlers

import {
  S,
  $,
  DARK,
  WIDE,
  RM,
  TODAY,
  lsSet,
  setCtry,
  resolveAutoTrip,
  setActiveTripState,
  showToast
} from './state.js';
import {
  D,
  isSingleBase,
  ctB,
  getTripSeq,
  bumpTripSeq,
  loadTripsRegistry,
  loadTripCore,
  applyCachedTripCore,
  preloadAllTripCores,
  ensurePlacesExtra,
  ensureViewpoints,
  ensureGuide
} from './data.js';
import {
  initMap,
  resetMapForTrip,
  layout,
  fly,
  flyTrip,
  render,
  renderEndLeg,
  flushStaticCanvas,
  renderViewpoints,
  syncVpBtn,
  toggleViewpoints,
  hidePop,
  closePop,
  closeBookingPopover,
  refreshBookingPopoverIfOpen,
  repositionBookingPopover,
  refreshPopMetrics,
  placePop
} from './map.js';
import {
  openGuide,
  renderGuide,
  renderTab,
  closeSheet,
  resetSheetCache,
  initSheetEvents,
  syncScheduleMode,
  hasMobileScheduleReturn,
  dismissScheduleFocus,
  restoreChecklistBackups,
  getChecklistTripIds,
  readChecklistTripState,
  writeChecklistTripState,
  refreshChecklistView,
  updateChecklistSyncPill
} from './ui-sheet.js';
import { svgI } from './icons.js';
import { initVault, isVaultUnlocked, openUnlockModal, closeVaultOverlay } from './vault.js';
import { initChecklistSync, pullChecklistSync } from './sync.js';
import { runDeclutterNow } from './declutter.js';
import {
  CI,
  initStrip,
  initCards,
  selectDay,
  exitDay,
  openLeg,
  exitLeg,
  focus,
  goCard,
  toCard,
  morphToTripCard,
  stepSeq,
  stepOverviewBridge,
  setRailTripHandler,
  scrollRailToTrip,
  syncInlineBar,
  syncActiveOffId,
  syncViewportCardsMode
} from './ui-cards.js';
import { initWeather, paintWx } from './weather.js';
import { initGps } from './gps.js';
import { initOffline, resetOfflineForTrip, updOff, scheduleBgPreload } from './offline.js';

// Global error safety boundary (graceful toast, throttled, never silent crash)
let _lastErrToast = 0;
function reportRuntimeError(err) {
  console.error('[Eurotour]', err);
  const now = Date.now();
  if (now - _lastErrToast > 5000) {
    _lastErrToast = now;
    showToast('Произошла ошибка — попробуйте повторить действие', 4200);
  }
}

addEventListener('error', e => {
  if (e && e.message && /ResizeObserver loop/i.test(e.message)) return;
  reportRuntimeError(e.error || e.message || e);
});

addEventListener('unhandledrejection', e => {
  reportRuntimeError(e.reason || e);
});

// Android MainActivity.java hardware Back button & desktop Escape contract
// Priority: vault overlay -> (desktop: #pop -> #sheet; mobile: #sheet -> #pop) -> schedule focus -> DAY -> LEGM -> cur > 0 -> 0 (allow exit)
function eurotourBack() {
  if (closeVaultOverlay()) return 1;
  if (closeBookingPopover()) return 1;
  const sheet = $('#sheet');
  const pop = $('#pop');
  if (WIDE() && pop && pop.classList.contains('on')) {
    closePop();
    return 1;
  }
  if (sheet && sheet.classList.contains('on')) {
    closeSheet();
    return 1;
  }
  if (pop && pop.classList.contains('on')) {
    closePop();
    return 1;
  }
  if (dismissScheduleFocus()) return 1;
  if (S.DAY && D.DAYPLAN && D.DAYPLAN[S.DAY]) {
    exitDay(D.DAYPLAN[S.DAY].b + 1);
    return 1;
  }
  if (S.LEGM) {
    exitLeg(Math.min(S.LEGM, D.B.length));
    return 1;
  }
  if (S.cur > 0 || S.OV_CTRY) {
    goCard(0);
    return 1;
  }
  return 0;
}

window.EurotourBack = eurotourBack;

let _activeThemeVt = null;
let _themeWaveSeed = 0;

function buildOilWaveFrames(cx, cy, endR) {
  const STEPS = 32;
  const VERTS = 120;
  const maxAmp = Math.max(24, Math.min(44, endR * 0.038));
  const fullR = endR + maxAmp + 24;
  // Golden-angle phase rotation so each toggle has a fresh organic oil ripple
  const ph1 = ((++_themeWaveSeed * 2.39996) % (Math.PI * 2));
  const ph2 = ph1 * 1.618 + 1.2;
  const ph3 = ph1 * 0.73 + 2.5;
  const ph4 = ph1 * 2.1 + 0.7;
  const frames = [];

  for (let s = 0; s <= STEPS; s++) {
    const u = s / STEPS;
    // C∞-smooth viscous oil spread curve (soft release, unhurried fluid sweep, gentle cushion)
    const sCurve = u * u * (3 - 2 * u);
    const e = s === 0 ? 0 : s === STEPS ? 1 : sCurve * 0.68 + (1 - Math.pow(1 - u, 2.3)) * 0.32;
    const baseR = fullR * e;
    // Ripple envelope grows swiftly out of the button and tapers smoothly past all 4 corners
    const env = s === 0 || s === STEPS ? 0 : Math.pow(Math.sin(Math.PI * u), 0.48);
    const amp = Math.min(maxAmp, baseR * 0.16 + 8) * env;
    const d1 = u * 2.2;
    const d2 = -u * 4.4;
    const d3 = u * 5.8;
    const d4 = -u * 7.2;
    const pts = new Array(VERTS);

    for (let i = 0; i < VERTS; i++) {
      const a = (i / VERTS) * Math.PI * 2;
      const w =
        amp > 0.05
          ? amp *
            (0.28 * Math.sin(4 * a + ph1 + d1) +
              0.34 * Math.sin(11 * a + ph2 + d2) +
              0.24 * Math.sin(17 * a + ph3 + d3) +
              0.14 * Math.sin(25 * a + ph4 + d4))
          : 0;
      const r = Math.max(0, baseR + w);
      const px = cx + r * Math.cos(a);
      const py = cy + r * Math.sin(a);
      pts[i] = `${px.toFixed(1)}px ${py.toFixed(1)}px`;
    }
    frames.push(`polygon(${pts.join(',')})`);
  }
  return frames;
}

function toggleThemeAt(btn) {
  if (!window.__thm) return;
  const next = DARK() ? 'light' : 'dark';
  const root = document.documentElement;
  if (RM() || typeof document.startViewTransition !== 'function') {
    window.__thm.set(next);
    return;
  }
  if (_activeThemeVt && typeof _activeThemeVt.skipTransition === 'function') {
    try {
      _activeThemeVt.skipTransition();
    } catch (e) {}
  }
  const targetBtn =
    btn && typeof btn.getBoundingClientRect === 'function' && btn.getBoundingClientRect().width > 0
      ? btn
      : $('#themeBtn');
  const r =
    targetBtn && typeof targetBtn.getBoundingClientRect === 'function' ? targetBtn.getBoundingClientRect() : null;
  const vw = Math.max(root.clientWidth || 0, innerWidth || 0);
  const vh = Math.max(root.clientHeight || 0, innerHeight || 0);
  const hasRect = !!(r && r.width > 0 && r.height > 0);
  const cx = hasRect ? r.left + r.width / 2 : vw - 40;
  const cy = hasRect ? r.top + r.height / 2 : 40;
  const endR = Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy)) + 4;
  const waveFrames = buildOilWaveFrames(cx, cy, endR);
  let vt;
  try {
    vt = document.startViewTransition(() => {
      root.classList.add('theme-snap');
      window.__thm.set(next);
    });
  } catch (e) {
    root.classList.remove('theme-snap');
    window.__thm.set(next);
    return;
  }
  _activeThemeVt = vt;
  vt.ready
    .then(() => {
      if (_activeThemeVt !== vt) return;
      root.animate(
        {
          clipPath: waveFrames
        },
        {
          duration: 760,
          easing: 'linear',
          pseudoElement: '::view-transition-new(root)',
          fill: 'both'
        }
      );
    })
    .catch(() => {});
  vt.finished
    .finally(() => {
      if (_activeThemeVt === vt) {
        _activeThemeVt = null;
        root.classList.remove('theme-snap');
      }
    })
    .catch(() => {});
}

function applyTheme() {
  const d = DARK();
  S.GREY = d ? '#6f6966' : '#9b9797';
  S.GREY4 = d ? '#4f4a47' : '#bab6b6';
  if (S.paintBase) S.paintBase();
  if (S.setTiles) S.setTiles();
}

function curTripIdx() {
  return S.TRIP ? S.TRIPS.findIndex(t => t.id === S.TRIP.id) : 0;
}

function renderTripHeader(trip) {
  if (!trip) return;
  document.title = trip.docTitle || trip.titleLong || 'EuroTour';
  const topEl = $('#top');
  if (topEl) topEl.removeAttribute('data-ctry');
  const hLong = $('#top h1 .h-long');
  const hShort = $('#top h1 .h-short');
  const hMin = $('#top h1 .h-min');
  const hDates = $('#top h1 > span:not(.ht)');
  if (hLong) hLong.textContent = trip.titleLong || trip.titleShort || '';
  if (hShort) hShort.textContent = trip.titleShort || trip.titleLong || '';
  if (hMin) hMin.textContent = trip.titleMin || trip.titleShort || '';
  if (hDates) hDates.textContent = trip.dates || '';

  const todayBtn = $('#todayBtn');
  if (todayBtn) {
    const hasToday = !!(S.ACTIVE_TODAY_TRIP && S.ACTIVE_TODAY_KEY);
    todayBtn.hidden = !hasToday;
    if (topEl) topEl.classList.toggle('has-today', hasToday);
    if (hasToday) {
      todayBtn.title = `${S.ACTIVE_TODAY_TRIP.titleShort} · ${S.ACTIVE_TODAY_KEY}`;
    }
  }
}

function animateTopSlide(dir) {
  if (RM()) return;
  const topEl = $('#top');
  if (!topEl || typeof topEl.animate !== 'function') return;
  topEl.animate(
    [
      { transform: `translate3d(${dir > 0 ? 28 : -28}px, 0, 0)`, opacity: 0.72 },
      { transform: 'translate3d(0, 0, 0)', opacity: 1 }
    ],
    { duration: 340, easing: 'cubic-bezier(.22, 1, .36, 1)' }
  );
}

function kickLazyPreloads(trip, seq) {
  ensureViewpoints(trip)
    .then(() => {
      if (seq === getTripSeq()) renderViewpoints();
    })
    .catch(() => {});
  ensurePlacesExtra(trip).catch(() => {});
  ensureGuide(trip).catch(() => {});
  initWeather();
}

function fitTripOverview(anim = false, { cinematic = false } = {}) {
  if (!S.map) return;
  const fn = cinematic && anim ? flyTrip : fly;
  const pts = [];
  if (isSingleBase()) {
    (D.B || []).forEach(b => {
      if (b.ll) pts.push(b.ll);
      (b.all || []).forEach(s => {
        if (s && s[1] != null && s[2] != null) pts.push([s[1], s[2]]);
      });
    });
    if (D.routeAll && D.routeAll.length) pts.push(...D.routeAll);
    if (pts.length) fn(L.latLngBounds(pts), 14, anim);
    return;
  }
  const lls = D.routeAll && D.routeAll.length ? D.routeAll : (D.B || []).map(b => b.ll).filter(Boolean);
  if (lls.length) fn(L.latLngBounds(lls), 14, anim);
}

export async function switchTrip(tripId, opts = {}) {
  const {
    selectToday = false,
    anim = true,
    userInitiated = false,
    dayKey = null,
    slideDir = 0,
    fromRail = false,
    skipRender = false,
    targetC = null,
    keepUnifiedP = false
  } = opts;

  const trip = S.TRIPS.find(t => t.id === tripId);
  if (!trip) return false;

  const prevTripId = S.TRIP ? S.TRIP.id : null;
  if (fromRail && prevTripId === trip.id) return true;
  const tripChanged = !!(prevTripId && prevTripId !== trip.id);

  const prevIdx = curTripIdx();
  const nextIdx = S.TRIPS.indexOf(trip);
  const dir = slideDir || (prevIdx >= 0 && nextIdx !== prevIdx ? (nextIdx > prevIdx ? 1 : -1) : 0);

  const hasRail = !S.DAY && !S.LEGM && !!$('#euroInlineBar');
  const inRailOverview = !fromRail && hasRail && !dayKey && !(selectToday && TODAY);

  const seq = bumpTripSeq(trip.id);
  resetMapForTrip();
  resetSheetCache();
  if (!fromRail && !inRailOverview) resetOfflineForTrip();

  S.DAY = null;
  S.lastDay = null;
  S.LEGM = null;
  S.LEGD = false;
  S.cur = 0;
  S.LEG = false;
  S.OV_CTRY = null;

  setActiveTripState(trip, S.TRIPS);
  setCtry(trip.cc || 'fr');
  renderTripHeader(trip);
  if (!fromRail && !(inRailOverview && !WIDE()) && dir) animateTopSlide(dir);

  if (!applyCachedTripCore(trip.id)) {
    try {
      await loadTripCore(trip, seq);
    } catch (err) {
      if (seq !== getTripSeq()) return false;
      console.error('[Eurotour] Trip switch load failed:', err);
      showToast('Не удалось загрузить данные поездки — проверьте сеть', 4200);
      return false;
    }
  }
  if (seq !== getTripSeq()) return false;

  S.SEQ = D.DKEYS.map(k => ({ d: k }));
  initStrip();
  const landC =
    typeof targetC === 'number' && Number.isFinite(targetC)
      ? Math.max(0, Math.min(targetC, D.B.length))
      : 0;

  if (fromRail || inRailOverview) {
    S.cur = landC;
    if (landC > 0) {
      setCtry(ctB(Math.min(landC - 1, Math.max(0, D.B.length - 1))));
    }
    syncActiveOffId();
    updOff();
    paintWx();
    syncVpBtn(false);
    syncInlineBar();
    if (isSingleBase()) {
      document.querySelectorAll('#strip .sg').forEach(el => el.classList.add('on'));
    } else {
      document.querySelectorAll('#strip .sg').forEach((el, j) => el.classList.toggle('on', landC === 0 || j === landC - 1));
    }

    if (inRailOverview) {
      const scrolled = scrollRailToTrip(trip.id, { smooth: anim && !RM(), targetC: landC });
      if (!scrolled) {
        initCards();
        scrollRailToTrip(trip.id, { smooth: false, targetC: landC });
      }
    } else {
      S.actions.syncCardStack && S.actions.syncCardStack({ targetP: landC, keepUnifiedP });
    }

    if (!skipRender) {
      if (landC > 0) {
        focus(landC, anim, false);
      } else {
        render(false);
        fitTripOverview(anim, { cinematic: tripChanged });
      }
    }
  } else {
    initCards();
    syncActiveOffId();
    updOff();
    paintWx();

    const targetDay = dayKey || (selectToday && TODAY && D.DAYPLAN[TODAY] ? TODAY : null);
    if (targetDay && D.DAYPLAN[targetDay]) {
      const ti = D.B.map((b, i) => (b.days.some(d => d.d === targetDay) ? i : -1))
        .filter(i => i >= 0)
        .pop();
      if (ti >= 0) focus(ti + 1, false);
      selectDay(targetDay, anim);
    } else if (tripChanged && anim) {
      S.cur = landC;
      scrollRailToTrip(trip.id, { smooth: false, targetC: landC });
      document.querySelectorAll('#strip .sg').forEach(el => el.classList.add('on'));
      render(false);
      fitTripOverview(true, { cinematic: true });
    } else {
      focus(landC, anim, false);
      scrollRailToTrip(trip.id, { smooth: false, targetC: landC });
    }
    syncVpBtn(false);
    syncInlineBar();
  }
  S.actions.syncCardStack &&
    S.actions.syncCardStack(S.DAY || S.LEGM ? {} : { targetP: landC, keepUnifiedP });

  requestAnimationFrame(() => {
    if (seq !== getTripSeq()) return;
    setTimeout(() => {
      if (seq === getTripSeq()) kickLazyPreloads(trip, seq);
    }, 0);
  });
  return true;
}

function closeActiveWindowsForFit({ skipStripRestore = false } = {}) {
  for (let k = 0; k < 4 && closeVaultOverlay(); k++) {}
  closeBookingPopover();
  const sheetEl = $('#sheet');
  const hasSheetOrSch =
    (sheetEl && sheetEl.classList.contains('on')) ||
    hasMobileScheduleReturn() ||
    document.body.classList.contains('sheet-open');
  closeSheet({ restoreBaseView: false, skipStripRestore });
  const popEl = $('#pop');
  if (S.POPLL || (popEl && popEl.classList.contains('on'))) {
    hidePop({ instant: Boolean(S.DAY || S.LEGM || hasSheetOrSch) });
  }
}

function handleVaultBtnClick(originBtn = null) {
  if (WIDE() && S.POPLL) hidePop();
  const btn =
    originBtn && typeof originBtn.getBoundingClientRect === 'function' ? originBtn : $('#vaultBtn');
  if (isVaultUnlocked()) openGuide('bk', { originEl: btn });
  else openUnlockModal(btn);
}

function syncVaultUi() {
  const unlocked = isVaultUnlocked();
  const btn = $('#vaultBtn');
  if (btn) {
    btn.classList.toggle('unlocked', unlocked);
    btn.innerHTML = svgI(unlocked ? 'unlock' : 'lock');
    btn.title = unlocked ? 'Брони и билеты (открыто)' : 'Брони и билеты';
  }
  syncInlineBar();
  const sheet = $('#sheet');
  if (sheet && sheet.classList.contains('on')) {
    if (S.SGUIDE) renderGuide();
    else renderTab();
  }
  refreshBookingPopoverIfOpen();
}

function initInlineBarEvents() {
  const cards = $('#cards');
  if (!cards) return;
  cards.addEventListener(
    'click',
    async e => {
      const bar = e.target.closest && e.target.closest('#euroInlineBar');
      if (!bar) return;
      const barTripId = bar.dataset.tripId || 'eurotour';

      const dayBtn = e.target.closest('[data-ib-day]');
      if (dayBtn && dayBtn.dataset.ibDay) {
        e.stopPropagation();
        if (WIDE() && S.POPLL) hidePop();
        const dk = dayBtn.dataset.ibDay;
        if (!S.TRIP || S.TRIP.id !== barTripId) {
          const ok = await switchTrip(barTripId, { fromRail: true, skipRender: true, userInitiated: true });
          if (!ok) return;
        }
        if (D.DAYPLAN && D.DAYPLAN[dk]) selectDay(dk, true);
        return;
      }

      const ctrl = e.target.closest('[data-ib]');
      if (!ctrl) {
        e.stopPropagation();
        if (WIDE() && S.POPLL) hidePop();
        if (WIDE()) {
          morphToTripCard(barTripId, 0, { anim: true, minDurMs: 560 });
          return;
        }
        const switched = !S.TRIP || S.TRIP.id !== barTripId;
        if (switched) {
          const ok = await switchTrip(barTripId, { fromRail: true, userInitiated: true, targetC: 0 });
          if (!ok) return;
        }
        scrollRailToTrip(barTripId, { smooth: !switched && !RM(), targetC: 0 });
        return;
      }
      const act = ctrl.dataset.ib;
      e.stopPropagation();

      if (act === 'vault') {
        handleVaultBtnClick(ctrl);
        return;
      }

      if (act === 'theme') {
        toggleThemeAt(ctrl);
        return;
      }

      if (act === 'vp') {
        const popEl = $('#pop');
        if (WIDE() && S.POPLL && popEl && popEl.dataset.vp === '1') hidePop();
        toggleViewpoints();
        syncInlineBar();
        return;
      }

      if (act === 'fit') {
        closeActiveWindowsForFit({ skipStripRestore: true });
        if (WIDE()) {
          morphToTripCard(barTripId, 0, { anim: true, minDurMs: 560 });
          return;
        }
        const switched = !S.TRIP || S.TRIP.id !== barTripId;
        if (switched) {
          await switchTrip(barTripId, { fromRail: true, userInitiated: true });
          scrollRailToTrip(barTripId, { smooth: !RM() });
        } else {
          scrollRailToTrip(barTripId, { smooth: !RM() });
          focus(0, true, false);
        }
      }
    },
    true
  );
}

function initInteractions() {
  // Subtle haptics on interactive taps
  const HAPTIC_SEL = 'button,.btn,.dy,.sg,.pl,.sr.sr-i,.x,.tabs button,a,.card2,.ct-tab,#euroInlineBar,[data-ib],[data-ib-day]';
  const hz = n => {
    try {
      if (window.EurotourApp) {
        window.EurotourApp.haptic();
        return;
      }
      navigator.vibrate && navigator.vibrate(n);
    } catch (x) {}
  };
  document.addEventListener(
    'click',
    e => {
      if (e.target.closest(HAPTIC_SEL)) hz(6);
    },
    true
  );

  // Lightweight CSS ripple on interactive taps
  if (!RM()) {
    document.addEventListener(
      'pointerdown',
      e => {
        const el = e.target.closest('.btn,.dtc,.tabs button,.pl');
        if (!el || el.disabled || el.id === 'themeBtn' || el.dataset.ib === 'theme') return;
        if (e.target.closest('.pl-dk, [data-bk-place]')) return;
        if (!WIDE() && el.matches('[data-sh],[data-dsh],[data-guide]') && el.closest('#cards')) return;
        const r = el.getBoundingClientRect();
        const s = Math.hypot(r.width, r.height) * 2;
        const sp = document.createElement('span');
        sp.className = 'rp';
        sp.style.cssText =
          'width:' +
          s +
          'px;height:' +
          s +
          'px;left:' +
          (e.clientX - r.left) +
          'px;top:' +
          (e.clientY - r.top) +
          'px';
        el.appendChild(sp);
        const rm = () => sp.remove();
        sp.addEventListener('animationend', rm, { once: true });
        sp.addEventListener('animationcancel', rm, { once: true });
        setTimeout(rm, 960);
      },
      { passive: true }
    );
  }

  // Desktop keyboard navigation (Escape + ArrowLeft / ArrowRight)
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && closeVaultOverlay()) {
      e.preventDefault();
      return;
    }
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) {
      return;
    }
    if (e.key === 'Escape') {
      if (eurotourBack()) e.preventDefault();
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const sheet = $('#sheet');
      const pop = $('#pop');
      if (
        document.body.classList.contains('vault-open') ||
        document.body.classList.contains('bkp-open') ||
        (sheet && sheet.classList.contains('on')) ||
        (pop && pop.classList.contains('on'))
      ) {
        return;
      }
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      if (S.DAY) {
        if (stepSeq(dir)) e.preventDefault();
      } else if (S.LEGM) {
        const next = S.LEGM + dir;
        if (next >= 1 && next <= D.B.length) {
          openLeg(next);
          e.preventDefault();
        }
      } else if (stepOverviewBridge(dir)) {
        e.preventDefault();
      } else if (S.CARD.length) {
        const curTid = S.TRIP && S.TRIP.id;
        const idx = CI(S.cur, curTid);
        const nextIdx = Math.max(0, Math.min(S.CARD.length - 1, idx + dir));
        if (nextIdx !== idx) {
          const target = S.CARD[nextIdx];
          if (target.tripId && target.tripId !== curTid) {
            if (!morphToTripCard(target.tripId, target.c, { anim: true, minDurMs: WIDE() ? 560 : 420 })) {
              switchTrip(target.tripId, {
                fromRail: true,
                skipRender: true,
                userInitiated: true,
                targetC: target.c
              }).then(ok => {
                if (!ok) return;
                focus(target.c, true, false);
                toCard(target.c, false);
              });
            }
          } else {
            goCard(target.c);
          }
          e.preventDefault();
        }
      }
    }
  });

  // Browser Back history guard (no duplicate touchend + 400ms delay)
  const isDeep = () => {
    const sheet = $('#sheet');
    const pop = $('#pop');
    return (
      document.body.classList.contains('vault-open') ||
      document.body.classList.contains('bkp-open') ||
      (sheet && sheet.classList.contains('on')) ||
      (pop && pop.classList.contains('on')) ||
      hasMobileScheduleReturn() ||
      !!S.DAY ||
      !!S.LEGM ||
      S.cur > 0
    );
  };
  const guard = () => {
    if (!S.G && isDeep()) {
      try {
        history.pushState({ g: 1 }, '');
        S.G = true;
      } catch (e) {}
    }
  };
  document.addEventListener('click', () => queueMicrotask(guard), true);
  addEventListener('popstate', () => {
    S.G = false;
    if (eurotourBack()) setTimeout(guard, 50);
  });
}

function initResizeSync() {
  // Single unified debounced handler merging window.resize + #top ResizeObserver
  let rzTimer = null;
  let lastWide = WIDE();
  let lastTopSize = null;

  const onViewportChange = () => {
    clearTimeout(rzTimer);
    rzTimer = setTimeout(() => {
      const nowWide = WIDE();
      const crossed = nowWide !== lastWide;
      lastWide = nowWide;

      layout();
      if (S.map) S.map.invalidateSize();
      if (crossed) {
        syncScheduleMode();
        syncInlineBar();
      }
      syncViewportCardsMode(crossed);

      const pop = $('#pop');
      const popOpen = !!(pop && pop.classList.contains('on'));
      if (popOpen) {
        if (!S.DAY && !S.LEGM && crossed && nowWide) {
          toCard(S.cur, false);
        }
        refreshPopMetrics();
        placePop();
      } else if (crossed) {
        if (S.DAY) {
          selectDay(S.DAY, false);
        } else if (S.LEGM) {
          openLeg(S.LEGM, false, S.LEGD);
        } else {
          focus(S.cur, false, S.LEG);
          toCard(S.cur, false);
          requestAnimationFrame(() => toCard(S.cur, false));
        }
      }
      S.actions.syncCardStack && S.actions.syncCardStack();
      repositionBookingPopover();
    }, 150);
  };

  addEventListener('resize', onViewportChange);

  const mqWide = matchMedia('(min-width:760px)');
  if (mqWide.addEventListener) mqWide.addEventListener('change', onViewportChange);
  else if (mqWide.addListener) mqWide.addListener(onViewportChange);

  const topEl = $('#top');
  if (window.ResizeObserver && topEl) {
    new ResizeObserver(() => {
      const sz = topEl.offsetWidth + 'x' + topEl.offsetHeight;
      if (sz === lastTopSize) return;
      const first = lastTopSize === null;
      lastTopSize = sz;
      if (first) {
        layout();
      } else {
        onViewportChange();
      }
    }).observe(topEl);
  }

  ['pageshow', 'visibilitychange'].forEach(ev =>
    addEventListener(ev, () => {
      if (!document.hidden) layout();
    })
  );
}

const FALLBACK_TRIP = {
  id: 'eurotour',
  titleLong: 'EuroTour · 7 стран',
  titleShort: 'EuroTour · 7 стран',
  titleMin: 'EuroTour',
  dates: '20.01–8.02',
  docTitle: 'EuroTour · 20 янв – 8 фев 2027',
  cc: 'fr',
  tz: 'Europe/Berlin',
  tzOffset: 1,
  startIso: '2027-01-20T12:45:00+03:00',
  endIso: '2027-02-08T23:59:59+01:00',
  dataDir: './data',
  chkKey: 'eurotour_chk_v3',
  chkFallback: 'alps_chk_v3',
  offKey: 'eurotour_off_v3',
  offFallback: 'alps_off_v3',
  wxKey: 'alps_wx3',
  offEstMb: 43,
  singleBase: false
};

const RESTORE_KEY = 'eurotour_restore_v1';

function consumeRestoreSnapshot() {
  try {
    const raw = sessionStorage.getItem(RESTORE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(RESTORE_KEY);
    const snap = JSON.parse(raw);
    if (!snap || typeof snap !== 'object') return null;
    if (typeof snap.ts !== 'number' || !Number.isFinite(snap.ts)) return null;
    const age = Date.now() - snap.ts;
    if (age < -5000 || age >= 15000) return null;
    return snap;
  } catch (e) {
    return null;
  }
}

async function boot() {
  const go = new URLSearchParams(location.search).get('go');
  const rawRestore = consumeRestoreSnapshot();
  const restoreSnap = go ? null : rawRestore;

  let trips = [];
  try {
    trips = await loadTripsRegistry();
  } catch (err) {
    console.warn('[Eurotour] trips.json load failed, using fallback:', err);
  }
  if (!trips || !trips.length) trips = [FALLBACK_TRIP];
  S.TRIPS = trips;
  restoreChecklistBackups(trips).catch(() => {});

  const auto = resolveAutoTrip(trips);
  S.ACTIVE_TODAY_TRIP = auto.activeTrip;
  S.ACTIVE_TODAY_KEY = auto.activeDayKey;
  const restoredTrip =
    restoreSnap && restoreSnap.tripId ? trips.find(t => t.id === restoreSnap.tripId) : null;
  const initialTrip = (!auto.forced && restoredTrip) || auto.trip || trips[0];
  const bootSeq = bumpTripSeq(initialTrip.id);
  setActiveTripState(initialTrip, trips);
  setCtry(initialTrip.cc || 'fr');
  renderTripHeader(initialTrip);

  try {
    await Promise.all([loadTripCore(initialTrip, bootSeq), preloadAllTripCores(trips)]);
  } catch (err) {
    console.error('[Eurotour] Core data load failed:', err);
    showToast('Не удалось загрузить данные маршрута — проверьте сеть и обновите страницу', 8000);
    return;
  }

  try {
    initMap();
  } catch (err) {
    console.error('[Eurotour] Map init failed:', err);
    showToast('Не удалось инициализировать карту — обновите страницу', 8000);
    return;
  }
  applyTheme();

  addEventListener('themechange', () => {
    applyTheme();
    syncInlineBar();
    if (!isSingleBase() && S.LEGM === D.B.length) renderEndLeg(false);
    else render(false);
    flushStaticCanvas();
    runDeclutterNow();
  });

  const vaultBtn = $('#vaultBtn');
  if (vaultBtn) vaultBtn.onclick = () => handleVaultBtnClick(vaultBtn);

  const themeBtn = $('#themeBtn');
  if (themeBtn) {
    themeBtn.onclick = () => toggleThemeAt(themeBtn);
  }

  const fitBtn = $('#fitBtn');
  if (fitBtn) {
    fitBtn.onclick = () => {
      closeActiveWindowsForFit({
        skipStripRestore: Boolean(S.DAY || S.LEGM || S.cur > 0 || S.OV_CTRY || S.LEG)
      });
      goCard(0);
    };
  }

  const vpBtn = $('#vpBtn');
  if (vpBtn) {
    vpBtn.onclick = () => {
      const popEl = $('#pop');
      if (WIDE() && S.POPLL && popEl && popEl.dataset.vp === '1') hidePop();
      toggleViewpoints();
      syncInlineBar();
    };
  }

  const todayBtn = $('#todayBtn');
  if (todayBtn) {
    todayBtn.onclick = () => {
      if (WIDE() && S.POPLL) hidePop();
      const at = S.ACTIVE_TODAY_TRIP;
      const dk = S.ACTIVE_TODAY_KEY;
      if (!at || !dk) return;
      if (S.TRIP && S.TRIP.id === at.id) {
        if (D.DAYPLAN[dk]) selectDay(dk);
      } else {
        switchTrip(at.id, { dayKey: dk, anim: true, userInitiated: true });
      }
    };
  }

  setRailTripHandler((tripId, opts = {}) => switchTrip(tripId, { fromRail: true, ...opts }));
  initInlineBarEvents();
  initStrip();
  initCards();
  initSheetEvents();
  initGps();
  const gpsBtn = $('#gps');
  if (gpsBtn) {
    gpsBtn.addEventListener('click', () => {
      if (WIDE() && S.POPLL) hidePop();
    });
  }
  initOffline();
  initInteractions();
  initResizeSync();

  const canRestoreView =
    !!restoreSnap && (!restoreSnap.tripId || restoreSnap.tripId === initialTrip.id);

  if (canRestoreView) {
    if (restoreSnap.day && D.DAYPLAN && D.DAYPLAN[restoreSnap.day]) {
      const bIdx = D.DAYPLAN[restoreSnap.day].b;
      if (typeof bIdx === 'number' && bIdx >= 0 && bIdx < D.B.length) {
        focus(bIdx + 1, false);
      }
      selectDay(restoreSnap.day, false);
    } else if (
      typeof restoreSnap.legm === 'number' &&
      restoreSnap.legm >= 1 &&
      restoreSnap.legm <= D.B.length &&
      !isSingleBase()
    ) {
      openLeg(restoreSnap.legm, false, !!restoreSnap.legd);
    } else if (
      typeof restoreSnap.cur === 'number' &&
      restoreSnap.cur > 0 &&
      restoreSnap.cur <= D.B.length
    ) {
      focus(restoreSnap.cur, false, !!restoreSnap.leg);
      toCard(restoreSnap.cur, false);
    } else {
      focus(0, false);
      if (trips.length > 1) {
        scrollRailToTrip(initialTrip.id, { smooth: false });
      }
    }
  } else if (TODAY && D.DAYPLAN[TODAY]) {
    const ti = D.B.map((b, i) => (b.days.some(d => d.d === TODAY) ? i : -1))
      .filter(i => i >= 0)
      .pop();
    if (ti >= 0) focus(ti + 1, false);
    selectDay(TODAY, false);
  } else {
    focus(0, false);
    if (trips.length > 1 && initialTrip.id !== trips[0].id) {
      scrollRailToTrip(initialTrip.id, { smooth: false });
    }
  }
  syncVpBtn(false);
  syncInlineBar();
  S.actions.syncCardStack && S.actions.syncCardStack();
  initChecklistSync({
    readTripState: readChecklistTripState,
    writeTripState: writeChecklistTripState,
    getTripKeys: getChecklistTripIds,
    onRemoteUpdate: refreshChecklistView,
    onStatusChange: updateChecklistSyncPill
  });
  initVault(() => {
    syncVaultUi();
    pullChecklistSync({ force: true });
  });

  // Handle manifest / deep-link shortcuts (?go=today, ?go=book)
  if (go) {
    setTimeout(() => {
      try {
        if (go === 'today' && S.ACTIVE_TODAY_TRIP && S.ACTIVE_TODAY_KEY) {
          if (S.TRIP && S.TRIP.id === S.ACTIVE_TODAY_TRIP.id) {
            if (D.DAYPLAN[S.ACTIVE_TODAY_KEY]) selectDay(S.ACTIVE_TODAY_KEY);
          } else {
            switchTrip(S.ACTIVE_TODAY_TRIP.id, { dayKey: S.ACTIVE_TODAY_KEY, anim: true });
          }
        }
        if (go === 'book') openGuide('bk');
        history.replaceState(null, '', location.pathname);
      } catch (x) {}
    }, 150);
  }

  // Kick off background lazy preloads AFTER first map paint (basemap.json loads ONLY if offline/tileerror)
  requestAnimationFrame(() => {
    setTimeout(() => {
      if (bootSeq === getTripSeq()) {
        kickLazyPreloads(initialTrip, bootSeq);
        scheduleBgPreload(5000);
      }
    }, 0);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
