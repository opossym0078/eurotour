// Eurotour · Service Worker registration, A2HS prompt & chunked offline tile pre-cache

import { S, lsGet, lsSet, showToast } from './state.js';
import { rtSegs, daySegs } from './geo.js';
import { D, getTripCore } from './data.js';
import { isVaultUnlocked } from './vault.js';

const SWOK =
  'serviceWorker' in navigator &&
  location.protocol === 'https:' &&
  window.top === window;

const TKEY = (st, z, x, y) => `https://t.local/${st}/${z}/${x}/${y}`;
const STATIC_ESTIMATE_MB = 43;
const BG_CHUNK_SIZE = 8;
const BG_TILE_PACE_MS = 650;
const BG_CHUNK_BREATHER_MS = 2200;
const BG_COOLDOWN_MS = 600000;
const MANUAL_TILE_PACE_MS = 420;
const MAX_CONSEC_FAIL = 5;

const RESTORE_KEY = 'eurotour_restore_v1';
const AUTO_GUARD_KEY = 'eurotour_auto_upd_guard';
const AUTO_COOLDOWN_MS = 25000;
const AUTO_WINDOW_MS = 300000;
const AUTO_MAX_IN_WINDOW = 2;
const AUTO_CHECK_MIN_MS = 180000;
const AUTO_EARLY_BOOT_MS = 12000;

const LIST_BY_TRIP = new Map();
const IN_FLIGHT = new Set();
let RUN = false;
let RUN_TRIP_ID = null;
let RUN_MODE = null; // 'bg' | 'manual' | null
let done = 0;
let cursorIdx = 0;
let bytes = 0;
let fail = 0;
let _offRunSeq = 0;
let _offInited = false;
let _bgTimer = null;
let _bgCooldownUntil = 0;

// Silent auto-update engine state (event-driven, zero polling)
let _pendingAuto = null;
let _autoTimer = null;
let _autoTimerMode = null; // 'fast' | 'idle' | null
let _autoTimerResume = false;
let _bodyObs = null;
let _focusOutBound = false;
let _wasHidden = typeof document !== 'undefined' && !!document.hidden;
let _lastAutoCheckMs = 0;
let _autoCheckTimer = null;

const sleep = ms => new Promise(r => setTimeout(r, ms));

function offMeta(tripId = null) {
  const t = (tripId && Array.isArray(S.TRIPS) && S.TRIPS.find(x => x.id === tripId)) || S.TRIP;
  return {
    id: (t && t.id) || 'eurotour',
    key: (t && t.offKey) || 'eurotour_off_v3',
    fallback: t ? t.offFallback : 'alps_off_v3',
    estMb: (t && t.offEstMb) || STATIC_ESTIMATE_MB
  };
}

function curTileInfo() {
  return S.curTile ? S.curTile() : { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', st: 'osm', sd: 'abc' };
}

function readOffState(meta) {
  try {
    return JSON.parse(lsGet(meta.key, meta.fallback) || 'null');
  } catch (e) {
    return null;
  }
}

function writeOffState(meta, stObj) {
  try {
    lsSet(meta.key, JSON.stringify(stObj));
  } catch (e) {}
}

function isTripFull(sv, st) {
  return !!(sv && sv.full && (!sv.st || sv.st === st));
}

export function resetOfflineForTrip() {
  clearTimeout(_bgTimer);
  _bgTimer = null;
  RUN = false;
  RUN_TRIP_ID = null;
  RUN_MODE = null;
  ++_offRunSeq;
  LIST_BY_TRIP.clear();
  done = 0;
  cursorIdx = 0;
  bytes = 0;
  fail = 0;
  updOff();
  if (_pendingAuto) tryApplyPending('idle');
}

// ─── Silent Auto-Update Engine (zero polling, loop-proof, non-interruptive) ───

function saveRestoreSnapshot() {
  if (RUN && RUN_MODE === 'bg') stopBgQuietly();
  try {
    const snap = {
      ts: Date.now(),
      tripId: (S.TRIP && S.TRIP.id) || null,
      day: S.DAY || null,
      legm: S.LEGM || null,
      legd: !!S.LEGD,
      cur: S.cur || 0,
      leg: !!S.LEG
    };
    sessionStorage.setItem(RESTORE_KEY, JSON.stringify(snap));
  } catch (e) {}
}

function claimAutoReload(versionKey) {
  try {
    const now = Date.now();
    let st = null;
    const raw = sessionStorage.getItem(AUTO_GUARD_KEY);
    if (raw) {
      try {
        st = JSON.parse(raw);
      } catch (e) {
        st = null;
      }
    }
    const lastTs = st && typeof st.lastTs === 'number' ? st.lastTs : 0;
    const lastKey = st && typeof st.lastKey === 'string' ? st.lastKey : '';
    const recentTs = Array.isArray(st && st.recentTs)
      ? st.recentTs.filter(t => typeof t === 'number' && now - t >= 0 && now - t < AUTO_WINDOW_MS)
      : [];

    if (lastKey && versionKey && lastKey === versionKey) return false;
    if (lastTs > 0 && now - lastTs < AUTO_COOLDOWN_MS) return false;
    if (recentTs.length >= AUTO_MAX_IN_WINDOW) return false;

    recentTs.push(now);
    sessionStorage.setItem(
      AUTO_GUARD_KEY,
      JSON.stringify({ lastTs: now, lastKey: String(versionKey || ''), recentTs })
    );
    return true;
  } catch (e) {
    return false;
  }
}

function isCriticalBusy(isNativeOta) {
  const body = document.body;
  if (body && body.classList.contains('vault-open')) return true;
  if (S.SGUIDE && S.GTAB === 'bk' && isVaultUnlocked()) return true;
  const ae = document.activeElement;
  if (ae) {
    const tag = ae.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ae.isContentEditable) return true;
  }
  if (RUN && RUN_MODE === 'manual') return true;
  if (!isNativeOta && navigator.onLine === false) return true;
  return false;
}

function isReadingBusy() {
  const body = document.body;
  if (!body) return false;
  return (
    body.classList.contains('sheet-open') ||
    body.classList.contains('pop-open') ||
    body.classList.contains('map-moving')
  );
}

function onAutoFocusOut() {
  if (!_pendingAuto) return;
  setTimeout(() => {
    if (_pendingAuto) tryApplyPending('idle');
  }, 0);
}

function stopAutoWatchers() {
  clearTimeout(_autoTimer);
  _autoTimer = null;
  _autoTimerMode = null;
  _autoTimerResume = false;
  if (_bodyObs) {
    _bodyObs.disconnect();
    _bodyObs = null;
  }
  if (_focusOutBound) {
    document.removeEventListener('focusout', onAutoFocusOut, true);
    _focusOutBound = false;
  }
}

function ensureAutoWatchers() {
  if (!_pendingAuto) return;
  if (!_bodyObs && typeof MutationObserver !== 'undefined' && document.body) {
    _bodyObs = new MutationObserver(() => {
      if (_pendingAuto) tryApplyPending('idle');
    });
    _bodyObs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  if (!_focusOutBound) {
    document.addEventListener('focusout', onAutoFocusOut, true);
    _focusOutBound = true;
  }
}

function executePendingAuto(job) {
  if (!_pendingAuto || _pendingAuto !== job) return;
  stopAutoWatchers();
  _pendingAuto = null;
  const { key, applyFn } = job;
  if (!claimAutoReload(key)) {
    showToast(
      'Доступно обновление',
      12000,
      () => {
        saveRestoreSnapshot();
        applyFn();
      },
      'Обновить'
    );
    return;
  }
  saveRestoreSnapshot();
  applyFn();
}

function tryApplyPending(reason = 'idle') {
  const job = _pendingAuto;
  if (!job) return;
  if (document.hidden || isCriticalBusy(job.isNativeOta)) {
    clearTimeout(_autoTimer);
    _autoTimer = null;
    _autoTimerMode = null;
    _autoTimerResume = false;
    return;
  }

  const isResume = reason === 'resume';
  const isEarlyReady =
    reason === 'ready' &&
    typeof performance !== 'undefined' &&
    performance.now() < AUTO_EARLY_BOOT_MS &&
    !isReadingBusy();

  if (isResume || isEarlyReady) {
    if (_autoTimer && _autoTimerMode === 'fast' && (!isResume || _autoTimerResume)) return;
    clearTimeout(_autoTimer);
    _autoTimerMode = 'fast';
    _autoTimerResume = isResume;
    _autoTimer = setTimeout(() => {
      _autoTimer = null;
      _autoTimerMode = null;
      _autoTimerResume = false;
      if (_pendingAuto !== job || document.hidden) return;
      if (isCriticalBusy(job.isNativeOta)) return;
      if (!isResume && isReadingBusy()) return;
      executePendingAuto(job);
    }, 180);
    return;
  }

  if (!isReadingBusy()) {
    if (_autoTimer) return;
    _autoTimerMode = 'idle';
    _autoTimerResume = false;
    _autoTimer = setTimeout(() => {
      _autoTimer = null;
      _autoTimerMode = null;
      _autoTimerResume = false;
      if (_pendingAuto !== job || document.hidden) return;
      if (isCriticalBusy(job.isNativeOta) || isReadingBusy()) return;
      executePendingAuto(job);
    }, 700);
    return;
  }

  if (_autoTimer && !_autoTimerResume) {
    clearTimeout(_autoTimer);
    _autoTimer = null;
    _autoTimerMode = null;
  }
}

function queueAutoUpdate({ key, isNativeOta, applyFn }) {
  if (!key || typeof applyFn !== 'function') return;
  if (_pendingAuto && _pendingAuto.key === key) return;
  clearTimeout(_autoTimer);
  _autoTimer = null;
  _autoTimerMode = null;
  _autoTimerResume = false;
  _pendingAuto = { key, isNativeOta: !!isNativeOta, applyFn };
  ensureAutoWatchers();
  tryApplyPending('ready');
}

const isNativeApp = () => !!window.EurotourApp || /EurotourApp/.test(navigator.userAgent);

const mb = b =>
  b >= 1048576
    ? (b / 1048576).toFixed(b >= 1e8 ? 0 : 1).replace('.', ',') + ' МБ'
    : Math.max(1, Math.round(b / 1024)) + ' КБ';

// Zoom-ordered deduplicated tile list (z=5 -> 15 so overview & corridor flyover tiles load first)
function tileList(tripId = null) {
  const meta = offMeta(tripId);
  const cached = LIST_BY_TRIP.get(meta.id);
  if (cached) return cached;
  const src = getTripCore(meta.id) || D;
  const set = new Set();
  const add = (z, x, y) => set.add(z + '/' + x + '/' + y);
  const tx = (lo, z) => Math.floor(((lo + 180) / 360) * 2 ** z);
  const ty = (la, z) => {
    const s = Math.sin((la * Math.PI) / 180);
    return Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z);
  };
  const box = (la, lo, km, z) => {
    const dl = km / 111;
    const dn = km / (111 * Math.cos((la * Math.PI) / 180));
    for (let x = tx(lo - dn, z); x <= tx(lo + dn, z); x++) {
      for (let y = ty(la + dl, z); y <= ty(la - dl, z); y++) add(z, x, y);
    }
  };

  const lines = [
    ...(src.B || []).flatMap(b => rtSegs(b.route).map(sg => sg.p)),
    ...Object.values(src.DAYR || {}).flatMap(r => daySegs(r).map(sg => sg.p)),
    ...(src.WALK || []).map(w => w.c),
    ...(src.LIFT || []).map(lf => lf.c)
  ].filter(l => l && l.length);

  const pts = [
    ...(src.B || []).map(b => b.ll),
    ...(src.B || []).flatMap(b => (b.all || []).map(s => [s[1], s[2]]))
  ].filter(Boolean);

  let a0 = 90;
  let a1 = -90;
  let o0 = 180;
  let o1 = -180;
  const expand = p => {
    if (p[0] < a0) a0 = p[0];
    if (p[0] > a1) a1 = p[0];
    if (p[1] < o0) o0 = p[1];
    if (p[1] > o1) o1 = p[1];
  };
  lines.forEach(l => l.forEach(expand));
  pts.forEach(expand);
  if (a0 > a1 || o0 > o1) {
    LIST_BY_TRIP.set(meta.id, []);
    return [];
  }
  a0 -= 0.2;
  a1 += 0.2;
  o0 -= 0.2;
  o1 += 0.2;

  for (let z = 5; z <= 8; z++) {
    for (let x = tx(o0, z); x <= tx(o1, z); x++) {
      for (let y = ty(a1, z); y <= ty(a0, z); y++) add(z, x, y);
    }
  }
  lines.forEach(l =>
    l.forEach((p, i) => {
      if (i % 6 === 0 || i === l.length - 1) {
        box(p[0], p[1], 22, 9);
        box(p[0], p[1], 12, 10);
        box(p[0], p[1], 6, 11);
      }
    })
  );
  lines.forEach(l =>
    l.forEach((p, i) => {
      if (i % 4 === 0 || i === l.length - 1) box(p[0], p[1], 2.2, 12);
    })
  );
  pts.forEach(p => {
    box(p[0], p[1], 2.2, 13);
    box(p[0], p[1], 1.0, 14);
    box(p[0], p[1], 0.6, 15);
  });

  const list = [...set].sort((a, b) => {
    const pa = a.split('/');
    const pb = b.split('/');
    return (+pa[0] - +pb[0]) || (+pa[1] - +pb[1]) || (+pa[2] - +pb[2]);
  });
  LIST_BY_TRIP.set(meta.id, list);
  return list;
}

function paintOffBtn(el) {
  if (!el) return;
  const tripId = el.dataset.offTrip || (S.TRIP && S.TRIP.id) || 'eurotour';
  if (!el._offBound) {
    el._offBound = true;
    el.onclick = e => {
      e.stopPropagation();
      offToggle(el.dataset.offTrip || null);
    };
  }
  const pctEl = el.querySelector('.off-pct');
  const meta = offMeta(tripId);
  const cachedList = LIST_BY_TRIP.get(meta.id) || null;
  const st = curTileInfo().st;
  const sv = readOffState(meta);

  el.classList.remove('done', 'run', 'paused');
  el.removeAttribute('aria-pressed');
  if (RUN && RUN_TRIP_ID === meta.id) {
    const n = (cachedList && cachedList.length) || 1;
    const pct = Math.min(100, Math.max(0, (done / n) * 100));
    const pctInt = Math.floor(pct);
    el.classList.add('run');
    el.setAttribute('aria-pressed', 'true');
    el.style.setProperty('--p', pct.toFixed(1) + '%');
    if (pctEl) pctEl.textContent = `${pctInt}%`;
    const lbl = `Сохраняю карту… ${pctInt}% (${mb(bytes)}) · нажмите для паузы`;
    el.title = lbl;
    el.setAttribute('aria-label', lbl);
    return;
  }

  if (isTripFull(sv, st)) {
    el.classList.add('done');
    el.setAttribute('aria-pressed', 'true');
    el.style.setProperty('--p', '100%');
    if (pctEl) pctEl.textContent = '';
    const lbl = `Карта сохранена для офлайна (${mb(sv.b || meta.estMb * 1048576)}${sv.fail ? ` · ${sv.fail} ошиб.` : ''})`;
    el.title = lbl;
    el.setAttribute('aria-label', lbl);
  } else if (sv && sv.n && (sv.done > 0 || sv.idx > 0)) {
    const pct = Math.min(100, Math.max(0, ((sv.done || sv.idx) / sv.n) * 100));
    const pctInt = Math.floor(pct);
    el.classList.add('paused');
    el.style.setProperty('--p', pct.toFixed(1) + '%');
    if (pctEl) pctEl.textContent = `${pctInt}%`;
    const lbl = `Пауза · ${pctInt}% — нажмите, чтобы продолжить сохранение карты`;
    el.title = lbl;
    el.setAttribute('aria-label', lbl);
  } else {
    el.style.setProperty('--p', '0%');
    if (pctEl) pctEl.textContent = '';
    const estMb = cachedList ? Math.max(1, Math.round((cachedList.length * 18) / 1024)) : meta.estMb;
    const lbl = `Сохранить карту для офлайна (~${estMb} МБ)`;
    el.title = lbl;
    el.setAttribute('aria-label', lbl);
  }
}

export function updOff() {
  const btns = [...document.querySelectorAll('[data-off-trip]')];
  const fallback = document.getElementById('offb');
  if (fallback && !btns.includes(fallback)) btns.push(fallback);
  for (let i = 0; i < btns.length; i++) paintOffBtn(btns[i]);
}

function canBgRun() {
  const native = isNativeApp();
  if (!native && (!SWOK || !('caches' in window))) return false;
  if (document.hidden || navigator.onLine === false) return false;
  if (Date.now() < _bgCooldownUntil) return false;
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (conn) {
    if (conn.saveData) return false;
    if (conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g') return false;
  }
  return true;
}

function persistActiveRun(meta, totalLen, st, pausedByUser, full = false) {
  if (done > 0 || cursorIdx > 0 || pausedByUser) {
    writeOffState(meta, {
      n: totalLen,
      done,
      idx: cursorIdx,
      b: bytes,
      fail,
      full,
      st,
      pausedByUser: !!pausedByUser,
      t: Date.now()
    });
  }
}

function stopBgQuietly() {
  if (!RUN || RUN_MODE !== 'bg') return;
  const meta = offMeta(RUN_TRIP_ID);
  const L = LIST_BY_TRIP.get(meta.id) || [];
  const st = curTileInfo().st;
  ++_offRunSeq;
  RUN = false;
  RUN_TRIP_ID = null;
  RUN_MODE = null;
  if (L.length) persistActiveRun(meta, L.length, st, false, false);
  updOff();
}

function pickNextBgTripId() {
  const st = curTileInfo().st;
  const list = [];
  if (S.TRIP && S.TRIP.id) list.push(S.TRIP.id);
  if (Array.isArray(S.TRIPS)) {
    for (let i = 0; i < S.TRIPS.length; i++) {
      const id = S.TRIPS[i] && S.TRIPS[i].id;
      if (id && !list.includes(id)) list.push(id);
    }
  }
  for (let i = 0; i < list.length; i++) {
    const id = list[i];
    const meta = offMeta(id);
    const sv = readOffState(meta);
    if (isTripFull(sv, st)) continue;
    if (sv && sv.pausedByUser) continue;
    if (sv && sv.n && sv.idx >= sv.n && !sv.full && (!sv.st || sv.st === st)) continue;
    if (!getTripCore(id) && (!S.TRIP || S.TRIP.id !== id)) continue;
    return id;
  }
  return null;
}

export function scheduleBgPreload(delayMs = 5000) {
  clearTimeout(_bgTimer);
  _bgTimer = null;
  if (!canBgRun() || RUN) return;
  const nextId = pickNextBgTripId();
  if (!nextId) return;
  _bgTimer = setTimeout(() => {
    _bgTimer = null;
    if (RUN || !canBgRun()) return;
    const id = pickNextBgTripId();
    if (!id) return;
    startOffRun(id, 'bg');
  }, delayMs);
}

async function startOffRun(tripId, mode) {
  const meta = offMeta(tripId);
  const native = isNativeApp();
  const isBg = mode === 'bg';

  if (!native && (!SWOK || !('caches' in window))) {
    if (!isBg) {
      showToast(
        window.top !== window
          ? 'Офлайн-сохранение работает на опубликованном сайте, не в предпросмотре'
          : 'Офлайн-режим работает только на https-версии сайта',
        4000
      );
    }
    return;
  }
  if (navigator.onLine === false) {
    if (!isBg) showToast('Нет сети — сохраните карту, когда появится интернет', 4000);
    return;
  }

  const t = curTileInfo();
  const L = tileList(meta.id);
  if (!L.length) return;

  const sv = readOffState(meta);
  if (isTripFull(sv, t.st)) {
    updOff();
    if (!isBg) showToast(`Карта уже сохранена (${mb(sv.b || meta.estMb * 1048576)})`, 3200);
    return;
  }

  if (!isBg && navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }

  clearTimeout(_bgTimer);
  _bgTimer = null;

  const runToken = ++_offRunSeq;
  RUN = true;
  RUN_TRIP_ID = meta.id;
  RUN_MODE = mode;

  // Resume cleanly from saved cursor idx when list & tile provider match
  const canResume =
    sv && !sv.full && sv.n === L.length && (!sv.st || sv.st === t.st) && (Number(sv.idx) || 0) < L.length;
  if (canResume) {
    cursorIdx = Math.max(0, Math.min(L.length, Number(sv.idx != null ? sv.idx : sv.done) || 0));
    done = Math.max(cursorIdx, Number(sv.done) || 0);
    bytes = Number(sv.b) || 0;
    fail = Number(sv.fail) || 0;
  } else {
    cursorIdx = 0;
    done = 0;
    bytes = 0;
    fail = 0;
  }

  if (!isBg) {
    // Clear pausedByUser immediately when user explicitly resumes/starts
    writeOffState(meta, {
      n: L.length,
      done,
      idx: cursorIdx,
      b: bytes,
      fail,
      full: false,
      st: t.st,
      pausedByUser: false,
      t: Date.now()
    });
  }
  updOff();

  // Inside Android EurotourApp, MainActivity.handleTile() already persists tiles
  // to native files/tiles/, so avoid redundant JS CacheStorage writes.
  let c = null;
  let cRt = null;
  if (!native) {
    try {
      c = await caches.open('tiles-pre');
      cRt = await caches.open('tiles-rt').catch(() => null);
    } catch (e) {
      if (runToken === _offRunSeq) {
        RUN = false;
        RUN_TRIP_ID = null;
        RUN_MODE = null;
        updOff();
        if (!isBg) showToast('Не удалось открыть хранилище кэша', 4000);
        if (_pendingAuto) tryApplyPending('idle');
      }
      return;
    }
  }
  if (!RUN || runToken !== _offRunSeq) {
    if (runToken === _offRunSeq) updOff();
    return;
  }

  const sd = t.sd || 'abc';
  const tileUrl = (z, x, y, n) =>
    t.url
      .replace('{s}', sd[n % sd.length])
      .replace('{r}', '')
      .replace('{z}', z)
      .replace('{x}', x)
      .replace('{y}', y);

  let consecFail = 0;
  let circuitTripped = false;
  let chunkNetCount = 0;
  let nextIdx = cursorIdx;

  const worker = async () => {
    while (RUN && runToken === _offRunSeq && nextIdx < L.length) {
      if (isBg) {
        if (document.hidden || navigator.onLine === false || !canBgRun()) {
          RUN = false;
          return;
        }
        while (
          RUN &&
          runToken === _offRunSeq &&
          document.body &&
          document.body.classList.contains('map-moving')
        ) {
          await sleep(400);
        }
        if (!RUN || runToken !== _offRunSeq || document.hidden || navigator.onLine === false) {
          RUN = false;
          return;
        }
      }

      const j = nextIdx++;
      const coord = L[j];
      const [z, x, y] = coord.split('/');
      const key = TKEY(t.st, z, x, y);
      const flightKey = `${t.st}/${coord}`;

      if (IN_FLIGHT.has(flightKey)) {
        cursorIdx = Math.max(cursorIdx, j + 1);
        done++;
        if (done % 20 === 0 || done >= L.length) updOff();
        continue;
      }

      if (c) {
        const hit = await c.match(key);
        if (runToken !== _offRunSeq) return;
        if (hit) {
          bytes += +(hit.headers.get('x-size') || 0);
          cursorIdx = Math.max(cursorIdx, j + 1);
          done++;
          consecFail = 0;
          if (done % 25 === 0 || done >= L.length) updOff();
          continue;
        }
        if (cRt) {
          const rtHit = await cRt.match(key);
          if (runToken !== _offRunSeq) return;
          if (rtHit) {
            try {
              const rtBlob = await rtHit.clone().blob();
              if (runToken !== _offRunSeq) return;
              bytes += rtBlob.size;
              await c.put(
                key,
                new Response(rtBlob, {
                  headers: { 'content-type': rtBlob.type || 'image/png', 'x-size': String(rtBlob.size) }
                })
              );
            } catch (e) {}
            cursorIdx = Math.max(cursorIdx, j + 1);
            done++;
            consecFail = 0;
            if (done % 20 === 0 || done >= L.length) updOff();
            continue;
          }
        }
      }

      IN_FLIGHT.add(flightKey);
      const t0 = Date.now();
      let fetchedFromNet = true;
      try {
        const r = await fetch(tileUrl(z, x, y, j), {
          mode: 'cors',
          cache: 'no-store',
          credentials: 'omit'
        });
        if (runToken !== _offRunSeq) return;
        if (r.ok) {
          const b = await r.blob();
          if (runToken !== _offRunSeq) return;
          bytes += b.size;
          consecFail = 0;
          if (c) {
            await c.put(
              key,
              new Response(b, {
                headers: { 'content-type': b.type || 'image/png', 'x-size': String(b.size) }
              })
            );
          }
        } else {
          fail++;
          consecFail++;
          if (r.status === 429 || r.status === 403 || consecFail >= MAX_CONSEC_FAIL) {
            circuitTripped = true;
            RUN = false;
          }
        }
      } catch (e) {
        if (runToken !== _offRunSeq) return;
        fail++;
        consecFail++;
        if (navigator.onLine === false || consecFail >= MAX_CONSEC_FAIL) {
          circuitTripped = true;
          RUN = false;
        }
      } finally {
        IN_FLIGHT.delete(flightKey);
      }

      if (runToken !== _offRunSeq) return;
      cursorIdx = Math.max(cursorIdx, j + 1);
      done++;
      const elapsed = Date.now() - t0;
      if (native && elapsed < 25) fetchedFromNet = false;

      if (done % (fetchedFromNet ? 1 : 20) === 0 || done >= L.length) updOff();
      if (!RUN || runToken !== _offRunSeq) return;

      if (fetchedFromNet) {
        if (isBg) {
          chunkNetCount++;
          if (chunkNetCount >= BG_CHUNK_SIZE) {
            chunkNetCount = 0;
            persistActiveRun(meta, L.length, t.st, false, false);
            await sleep(BG_CHUNK_BREATHER_MS);
          } else {
            const w = BG_TILE_PACE_MS - elapsed;
            if (w > 0) await sleep(w);
          }
        } else {
          const w = MANUAL_TILE_PACE_MS - elapsed;
          if (w > 0) await sleep(w);
        }
      }
    }
  };

  if (isBg) {
    await worker();
  } else {
    await Promise.all([worker(), worker()]);
  }

  if (runToken !== _offRunSeq) return;

  const ok = done - fail;
  const full = L.length > 0 && cursorIdx >= L.length && ok > 0 && fail < L.length * 0.2;
  if (circuitTripped && isBg) {
    _bgCooldownUntil = Date.now() + BG_COOLDOWN_MS;
  }
  persistActiveRun(meta, L.length, t.st, false, full);

  RUN = false;
  RUN_TRIP_ID = null;
  RUN_MODE = null;
  updOff();
  if (!isBg && _pendingAuto) tryApplyPending('idle');

  if (isBg) {
    if (full) scheduleBgPreload(2500);
    return;
  }

  showToast(
    full
      ? `Карта сохранена: ${mb(bytes)}. Без сети откроется с экрана «Домой» или по ссылке`
      : cursorIdx >= L.length
        ? `Не удалось сохранить карту (${fail} ошибок из ${L.length})`
        : 'Сохранение приостановлено',
    4000
  );
  if (full) scheduleBgPreload(2500);
}

export async function offToggle(tripId = null) {
  const meta = offMeta(tripId);
  const st = curTileInfo().st;

  // Clicking while actively running on this trip -> pause & mark pausedByUser
  if (RUN && RUN_TRIP_ID === meta.id) {
    const L = LIST_BY_TRIP.get(meta.id) || [];
    ++_offRunSeq;
    RUN = false;
    RUN_TRIP_ID = null;
    RUN_MODE = null;
    clearTimeout(_bgTimer);
    _bgTimer = null;
    persistActiveRun(meta, L.length || (readOffState(meta) && readOffState(meta).n) || 0, st, true, false);
    updOff();
    showToast('Сохранение приостановлено', 3200);
    if (_pendingAuto) tryApplyPending('idle');
    return;
  }

  // Already fully cached -> info toast only, never re-download
  const sv = readOffState(meta);
  if (isTripFull(sv, st)) {
    updOff();
    showToast(`Карта уже сохранена (~${mb(sv.b || meta.estMb * 1048576)})`, 3200);
    return;
  }

  _bgCooldownUntil = 0;
  await startOffRun(meta.id, 'manual');
}

export function initOffline() {
  if (_offInited) {
    updOff();
    return;
  }
  _offInited = true;

  const native = isNativeApp();
  let swReg = null;
  _lastAutoCheckMs = navigator.onLine === false ? 0 : Date.now();
  _wasHidden = !!document.hidden;

  const triggerAutoCheck = () => {
    if (document.hidden || navigator.onLine === false) return;
    if (document.body && document.body.classList.contains('map-moving')) return;
    const now = Date.now();
    if (now - _lastAutoCheckMs < AUTO_CHECK_MIN_MS) return;
    _lastAutoCheckMs = now;
    if (native) {
      try {
        if (window.EurotourApp && typeof window.EurotourApp.checkUpdate === 'function') {
          window.EurotourApp.checkUpdate();
        }
      } catch (e) {}
    } else if (swReg && typeof swReg.update === 'function') {
      swReg.update().catch(() => {});
    }
  };

  const scheduleAutoCheck = () => {
    clearTimeout(_autoCheckTimer);
    _autoCheckTimer = setTimeout(() => {
      _autoCheckTimer = null;
      triggerAutoCheck();
    }, 1500);
  };

  if (native) {
    // Inside Android EurotourApp, MainActivity serves files directly from local disk/OTA
    // and caches map tiles in native files/tiles/. Remove any legacy SW from older APKs
    // so stale CacheStorage entries can never shadow OTA updates.
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then(regs => Promise.all(regs.map(r => r.unregister())))
        .catch(() => {});
    }
    if ('caches' in window) {
      caches
        .keys()
        .then(ks =>
          Promise.all(
            ks
              .filter(k => k.startsWith('eurotour-shell') || k.startsWith('alps-'))
              .map(k => caches.delete(k))
          )
        )
        .catch(() => {});
    }

    let apkHandledKey = null;
    const showNativeUpdate = raw => {
      if (!raw) return;
      let info = raw;
      if (typeof raw === 'string') {
        try {
          info = JSON.parse(raw);
        } catch (e) {
          return;
        }
      }
      if (!info || !info.type) return;
      const app = window.EurotourApp;
      if (info.type === 'ota' && app && typeof app.applyUpdate === 'function') {
        const key = 'ota:' + (info.build || '') + ':' + (info.shell || '');
        queueAutoUpdate({
          key,
          isNativeOta: true,
          applyFn: () => {
            try {
              window.EurotourApp.applyUpdate();
            } catch (e) {
              location.reload();
            }
          }
        });
      } else if (info.type === 'apk' && info.url) {
        const key = `apk:${info.nativeVersion || ''}`;
        if (apkHandledKey === key) return;
        apkHandledKey = key;
        showToast(
          'Новая сборка APK',
          15000,
          () => {
            try {
              if (app && typeof app.openExternalUrl === 'function') app.openExternalUrl(info.url);
              else location.href = info.url;
            } catch (e) {}
          },
          'Скачать'
        );
      }
    };

    addEventListener('eurotour:update-ready', e => showNativeUpdate(e && e.detail));
    try {
      if (window.EurotourApp && typeof window.EurotourApp.getPendingUpdate === 'function') {
        const pending = window.EurotourApp.getPendingUpdate();
        if (pending) setTimeout(() => showNativeUpdate(pending), 1200);
      }
    } catch (e) {}
  } else if (SWOK) {
    const hadController = !!navigator.serviceWorker.controller;
    let swQueuedKey = null;
    const onSwUpdate = version => {
      if (!hadController) return;
      const ver = typeof version === 'string' ? version.trim() : '';
      const key = 'sw:' + (ver || 'ctrl');
      if (swQueuedKey === key) return;
      if (swQueuedKey && !ver) return;
      if (ver && swQueuedKey === 'sw:ctrl' && _pendingAuto && _pendingAuto.key === 'sw:ctrl') {
        swQueuedKey = key;
        _pendingAuto.key = key;
        return;
      }
      swQueuedKey = key;
      queueAutoUpdate({
        key,
        isNativeOta: false,
        applyFn: () => location.reload()
      });
    };
    navigator.serviceWorker.addEventListener('message', e => {
      if (e && e.data && e.data.type === 'SW_ACTIVATED') {
        onSwUpdate(e.data.version);
      }
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      onSwUpdate('');
    });
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then(reg => {
        swReg = reg;
      })
      .catch(() => {});
  }

  // Lifecycle hooks for safe background preloading & silent auto-update
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      _wasHidden = true;
      clearTimeout(_autoTimer);
      _autoTimer = null;
      _autoTimerMode = null;
      _autoTimerResume = false;
      clearTimeout(_autoCheckTimer);
      _autoCheckTimer = null;
      clearTimeout(_bgTimer);
      _bgTimer = null;
      if (RUN && RUN_MODE === 'bg') stopBgQuietly();
    } else {
      const resumed = _wasHidden;
      _wasHidden = false;
      if (resumed) {
        if (_pendingAuto) tryApplyPending('resume');
        scheduleAutoCheck();
      }
      scheduleBgPreload(2500);
    }
  });
  addEventListener('offline', () => {
    clearTimeout(_autoCheckTimer);
    _autoCheckTimer = null;
    clearTimeout(_bgTimer);
    _bgTimer = null;
    if (RUN && RUN_MODE === 'bg') stopBgQuietly();
  });
  addEventListener('online', () => {
    _bgCooldownUntil = 0;
    if (_pendingAuto) tryApplyPending('idle');
    scheduleAutoCheck();
    scheduleBgPreload(2500);
  });

  // Add-to-Home-Screen banner (with alps_a2hs fallback migration)
  const std =
    matchMedia('(display-mode: standalone)').matches ||
    navigator.standalone ||
    isNativeApp();
  let bip = null;
  const a = document.getElementById('a2hs');
  const ab = document.getElementById('a2b');
  const at = document.getElementById('a2t');
  if (a && ab && at) {
    const ios =
      /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios) {
      at.textContent =
        'Добавьте на экран «Домой», чтобы карта работала без сети: «Поделиться» → «На экран „Домой“»';
    }
    addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      bip = e;
      ab.textContent = 'Установить';
    });
    ab.onclick = async () => {
      if (bip) {
        bip.prompt();
        try {
          await bip.userChoice;
        } catch (e) {}
        bip = null;
      }
      a.classList.remove('on');
      lsSet('eurotour_a2hs', '1');
    };
    if (
      SWOK &&
      !std &&
      matchMedia('(pointer:coarse)').matches &&
      !lsGet('eurotour_a2hs', 'alps_a2hs')
    ) {
      setTimeout(() => {
        if (!document.querySelector('#sheet.on')) a.classList.add('on');
      }, 2500);
    }
  }

  updOff();
  scheduleBgPreload(5000);
}
