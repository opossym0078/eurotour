// Eurotour · Shared runtime state, DOM helpers, storage migration & toast

export const $ = s => document.querySelector(s);

export const ACC = '#2663a8';
export const DARK = () => document.documentElement.dataset.theme === 'dark';
export const CAS = () => (DARK() ? '#1c1917' : '#fff');
export const CV = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

const _CTRY_KEYS = ['fr', 'de', 'ch', 'li', 'at', 'it', 'hu', 'tr'];
let _ccCache = null;
let _ccDark = null;
addEventListener('themechange', () => {
  _ccCache = null;
});
export const CC = c => {
  const d = DARK();
  if (!_ccCache || _ccDark !== d) {
    const cs = getComputedStyle(document.documentElement);
    _ccCache = {};
    _ccDark = d;
    for (const k of _CTRY_KEYS) {
      const v = cs.getPropertyValue('--c-' + k).trim();
      if (v) _ccCache[k] = v;
    }
  }
  return (c && _ccCache[c]) || (c && CV('--c-' + c)) || ACC;
};

const _mqWide = matchMedia('(min-width:760px)');
const _mqRm = matchMedia('(prefers-reduced-motion: reduce)');
export const WIDE = () => _mqWide.matches;
export const RM = () => _mqRm.matches;

export const esc = s =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const escH = v =>
  String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const escAttr = escH;

export const iso = d => {
  const [dd, mm] = d.split('.');
  const yr = (S.TRIP && S.TRIP.startIso && S.TRIP.startIso.slice(0, 4)) || '2027';
  return `${yr}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
};

export const dtf = t => {
  const d = new Date(t);
  const p = n => String(n).padStart(2, '0');
  return p(d.getDate()) + '.' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
};

const _QS = new URLSearchParams(location.search);
const _Q_TODAY = _QS.get('today');
export const QN = _QS.get('now');
export const Q_TRIP = _QS.get('trip');
const _HAS_TODAY_Q = !!_Q_TODAY;

function formatTzOffset(off) {
  const n = Number.isFinite(off) ? off : 1;
  const sign = n < 0 ? '-' : '+';
  const abs = Math.abs(n);
  const hh = String(Math.floor(abs)).padStart(2, '0');
  const mm = String(Math.round((abs - Math.floor(abs)) * 60)).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

export function getNowMs(trips = S.TRIPS) {
  if (_Q_TODAY && /^\d{4}-\d{2}-\d{2}$/.test(_Q_TODAY)) {
    let hh = '12';
    let mm = '00';
    if (QN) {
      const m = /^(\d{1,2}):(\d\d)$/.exec(QN);
      if (m) {
        hh = m[1].padStart(2, '0');
        mm = m[2];
      }
    }
    let tzOff = 1;
    if (Array.isArray(trips) && trips.length) {
      const match = trips.find(t => {
        if (!t || !t.startIso || !t.endIso) return false;
        const sDate = t.startIso.slice(0, 10);
        const eDate = t.endIso.slice(0, 10);
        return _Q_TODAY >= sDate && _Q_TODAY <= eDate;
      });
      if (match && Number.isFinite(match.tzOffset)) {
        tzOff = match.tzOffset;
      } else if (S.TRIP && Number.isFinite(S.TRIP.tzOffset)) {
        tzOff = S.TRIP.tzOffset;
      }
    }
    const ms = Date.parse(`${_Q_TODAY}T${hh}:${mm}:00${formatTzOffset(tzOff)}`);
    if (Number.isFinite(ms)) return ms;
  }
  return Date.now();
}

export function getTodayForTrip(trip, trips = S.TRIPS) {
  if (!trip || !trip.startIso || !trip.endIso) return null;
  const startMs = Date.parse(trip.startIso);
  const endMs = Date.parse(trip.endIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  const nowMs = getNowMs(trips);
  if (nowMs < startMs || nowMs >= endMs) return null;
  const off = Number.isFinite(trip.tzOffset) ? trip.tzOffset : 1;
  const d = new Date(nowMs + off * 36e5);
  return `${d.getUTCDate()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function resolveAutoTrip(trips = S.TRIPS) {
  const list = Array.isArray(trips) ? trips : [];
  if (!list.length) return { trip: null, activeTrip: null, activeDayKey: null, forced: false };
  let activeTrip = null;
  let activeDayKey = null;
  for (const t of list) {
    const dk = getTodayForTrip(t, list);
    if (dk) {
      activeTrip = t;
      activeDayKey = dk;
      break;
    }
  }
  if (Q_TRIP) {
    const forcedTrip = list.find(t => t.id === Q_TRIP);
    if (forcedTrip) {
      return { trip: forcedTrip, activeTrip, activeDayKey, forced: true };
    }
  }
  if (activeTrip) {
    return { trip: activeTrip, activeTrip, activeDayKey, forced: false };
  }
  return { trip: list[0], activeTrip: null, activeDayKey: null, forced: false };
}

export let TD0 = null;
export let TODAY = null;

export function setActiveTripState(trip, trips = S.TRIPS) {
  S.TRIP = trip || null;
  const dk = trip ? getTodayForTrip(trip, trips) : null;
  TD0 = dk;
  TODAY = dk;
  return dk;
}

export const NOWM = () => {
  if (QN) {
    const m = /^(\d{1,2}):(\d\d)$/.exec(QN);
    if (m) return +m[1] * 60 + +m[2];
  }
  if (_HAS_TODAY_Q) return 12 * 60;
  const off = S.TRIP && Number.isFinite(S.TRIP.tzOffset) ? S.TRIP.tzOffset : null;
  if (off != null) {
    const d = new Date(Date.now() + off * 36e5);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
  }
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

export const isPast = k => !!TD0 && iso(k) < iso(TD0);

export function lsGet(key, fallbackKey) {
  try {
    const v = localStorage.getItem(key);
    if (v != null) return v;
    if (fallbackKey) return localStorage.getItem(fallbackKey);
  } catch (e) {}
  return null;
}

export function lsSet(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch (e) {}
}

let _toastTimer = null;
const TOAST_IC_UPD =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
const TOAST_IC_UNDO =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>';
const TOAST_IC_DL =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/></svg>';
const TOAST_IC_X =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

export function showToast(msg, duration = 3800, onClick = null, actionLabel = '') {
  const el = document.getElementById('gtoast');
  if (!el) return;
  const hideToast = () => {
    clearTimeout(_toastTimer);
    _toastTimer = null;
    el.classList.remove('on');
    el.onclick = null;
    el.style.pointerEvents = '';
    el.style.cursor = '';
  };
  clearTimeout(_toastTimer);
  if (onClick) {
    const lbl = actionLabel || 'Обновить';
    const ic = /отмен/i.test(lbl)
      ? TOAST_IC_UNDO
      : /скачат|apk/i.test(`${lbl} ${msg}`)
        ? TOAST_IC_DL
        : TOAST_IC_UPD;
    el.classList.add('act');
    el.innerHTML = `<span class="gt-ic" aria-hidden="true">${ic}</span><span class="gt-t">${escH(msg)}</span><span class="gt-cta">${escH(lbl)}</span><button class="gt-x" type="button" aria-label="Закрыть">${TOAST_IC_X}</button>`;
    const xBtn = el.querySelector('.gt-x');
    if (xBtn) {
      xBtn.onclick = e => {
        e.stopPropagation();
        hideToast();
      };
    }
    el.style.pointerEvents = 'auto';
    el.style.cursor = 'pointer';
    el.onclick = () => {
      hideToast();
      onClick();
    };
  } else {
    el.classList.remove('act');
    el.textContent = msg;
    el.style.pointerEvents = '';
    el.style.cursor = '';
    el.onclick = null;
  }
  el.classList.add('on');
  _toastTimer = setTimeout(hideToast, duration);
}

const _animCleanup = new WeakMap();
export function animateEl(el, delay = 0) {
  if (!el || RM()) return;
  const prev = _animCleanup.get(el);
  if (prev) {
    el.removeEventListener('animationend', prev);
    el.removeEventListener('animationcancel', prev);
    _animCleanup.delete(el);
  }
  const start = () => {
    if (!el.isConnected) return;
    if (delay != null) el.style.animationDelay = delay + 'ms';
    el.classList.add('an');
    const onEnd = () => {
      el.removeEventListener('animationend', onEnd);
      el.removeEventListener('animationcancel', onEnd);
      _animCleanup.delete(el);
      el.classList.remove('an');
      el.style.animationDelay = '';
      el.style.removeProperty('--dx');
      el.style.removeProperty('--dy');
    };
    _animCleanup.set(el, onEnd);
    el.addEventListener('animationend', onEnd, { once: true });
    el.addEventListener('animationcancel', onEnd, { once: true });
  };
  if (el.classList.contains('an')) {
    el.classList.remove('an');
    requestAnimationFrame(start);
  } else {
    start();
  }
}

export function setCtry(c) {
  const next = c || 'fr';
  if (document.documentElement.dataset.ctry !== next) {
    document.documentElement.dataset.ctry = next;
  }
}

export const S = {
  TRIPS: [],
  TRIP: null,
  ACTIVE_TODAY_TRIP: null,
  ACTIVE_TODAY_KEY: null,
  map: null,
  rdStatic: null,
  lyrRoute: null,
  lyrSights: null,
  lyrBases: null,
  lyrView: null,
  GREY: '#9b9797',
  GREY4: '#bab6b6',
  cur: 0,
  topH: 90,
  cardsH: 220,
  SW: 0,
  DAY: null,
  LEG: false,
  LEGM: null,
  LEGD: false,
  OV_CTRY: null,
  VP_ON: lsGet('eurotour_vp_v2') !== '0',
  BT: [],
  TRIMS: [],
  CARD: [],
  SEQ: [],
  ch: '',
  SELT: null,
  PREV: null,
  POPLL: null,
  sb: 0,
  stab: 'pl',
  SLEG: 0,
  SDAY: null,
  SGUIDE: false,
  GTAB: 'chk',
  WX: null,
  WXERR: false,
  FLY_ANIM: true,
  G: false,
  lastDay: null,
  curTile: null,
  setTiles: null,
  paintBase: null,
  setBaseVis: null,
  actions: {}
};
