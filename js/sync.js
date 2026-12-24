// Eurotour · Offline-first LWW checklist synchronization via private GitHub Gist

import { lsGet, lsSet } from './state.js';
import { isVaultUnlocked, getSyncConfig } from './vault.js';

const GIST_FILENAME = 'eurotour-checklist.json';
const DIRTY_KEY = 'eurotour_chk_dirty';
const PULL_THROTTLE_MS = 10000;
const PUSH_DEBOUNCE_MS = 600;
const FETCH_TIMEOUT_MS = 12000;

let _status = 'idle';
let _lastPullAt = 0;
let _pushTimer = null;
let _inFlight = null;
let _pendingPush = false;
let _mutationSeq = 0;
let _eventsBound = false;

let _hooks = {
  readTripState: null,
  writeTripState: null,
  getTripKeys: null,
  onRemoteUpdate: null,
  onStatusChange: null
};

export function normalizeEntry(raw) {
  if (raw === 0 || raw === 1 || typeof raw === 'boolean') {
    return { v: raw ? 1 : 0, ts: 0 };
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const rv = raw.v;
    if (rv === 0 || rv === 1 || typeof rv === 'boolean') {
      const n = Number(raw.ts);
      const ts = Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
      return { v: rv ? 1 : 0, ts };
    }
  }
  return null;
}

export function normalizeTripMap(rawMap) {
  const out = {};
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return out;
  for (const [id, raw] of Object.entries(rawMap)) {
    const norm = normalizeEntry(raw);
    if (norm) out[id] = norm;
  }
  return out;
}

export function mergeStates(localMap, remoteMap) {
  const local = normalizeTripMap(localMap);
  const remote = normalizeTripMap(remoteMap);
  const merged = {};
  let changedLocal = false;
  let changedRemote = false;

  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  for (const id of keys) {
    const l = Object.prototype.hasOwnProperty.call(local, id) ? local[id] : null;
    const r = Object.prototype.hasOwnProperty.call(remote, id) ? remote[id] : null;
    if (l && !r) {
      merged[id] = { v: l.v, ts: l.ts };
      changedRemote = true;
    } else if (!l && r) {
      merged[id] = { v: r.v, ts: r.ts };
      changedLocal = true;
    } else if (l && r) {
      if (r.ts > l.ts) {
        merged[id] = { v: r.v, ts: r.ts };
        changedLocal = true;
      } else {
        // Tie-breaker: local wins when l.ts >= r.ts
        merged[id] = { v: l.v, ts: l.ts };
        if (l.ts > r.ts || l.v !== r.v) {
          changedRemote = true;
        }
      }
    }
  }

  return { merged, changedLocal, changedRemote };
}

function isOnline() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function isDirty() {
  return lsGet(DIRTY_KEY) === '1';
}

function markDirty() {
  lsSet(DIRTY_KEY, '1');
}

function clearDirty() {
  lsSet(DIRTY_KEY, '0');
}

export function isSyncAvailable() {
  return Boolean(isVaultUnlocked() && getSyncConfig());
}

export function getSyncStatus() {
  if (!isSyncAvailable()) return 'disabled';
  return _status;
}

function setStatus(next) {
  if (_status === next) return;
  _status = next;
  if (typeof _hooks.onStatusChange === 'function') {
    try {
      _hooks.onStatusChange(getSyncStatus());
    } catch (e) {}
  }
}

function tripIds() {
  if (typeof _hooks.getTripKeys === 'function') {
    const keys = _hooks.getTripKeys();
    if (Array.isArray(keys) && keys.length) return keys;
  }
  return ['eurotour', 'istanbul'];
}

function readLocalTrip(tripId) {
  if (typeof _hooks.readTripState !== 'function') return {};
  return normalizeTripMap(_hooks.readTripState(tripId));
}

function writeLocalTrip(tripId, map) {
  if (typeof _hooks.writeTripState === 'function') {
    _hooks.writeTripState(tripId, map);
  }
}

async function fetchJsonWithTimeout(url, options) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tid = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
  try {
    return await fetch(url, ctrl ? { ...options, signal: ctrl.signal } : options);
  } finally {
    if (tid !== null) clearTimeout(tid);
  }
}

async function fetchRemoteTrips(cfg) {
  const url = `https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`;
  const res = await fetchJsonWithTimeout(url, {
    method: 'GET',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json'
    }
  });
  if (!res.ok) {
    const err = new Error(`Gist GET HTTP ${res.status}`);
    err.httpStatus = res.status;
    throw err;
  }
  const gist = await res.json();
  const fileObj = gist && gist.files && gist.files[GIST_FILENAME];
  if (!fileObj || typeof fileObj.content !== 'string' || !fileObj.content.trim()) {
    return {};
  }
  try {
    const parsed = JSON.parse(fileObj.content);
    if (parsed && typeof parsed === 'object' && parsed.trips && typeof parsed.trips === 'object') {
      return parsed.trips;
    }
  } catch (e) {}
  return {};
}

async function patchRemoteTrips(cfg, tripsPayload) {
  const url = `https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`;
  const body = JSON.stringify({
    files: {
      [GIST_FILENAME]: {
        content: JSON.stringify({
          v: 1,
          updatedAt: new Date().toISOString(),
          trips: tripsPayload
        })
      }
    }
  });
  const res = await fetchJsonWithTimeout(url, {
    method: 'PATCH',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json'
    },
    body
  });
  if (!res.ok) {
    const err = new Error(`Gist PATCH HTTP ${res.status}`);
    err.httpStatus = res.status;
    throw err;
  }
  return true;
}

function classifyError(err) {
  if (!isOnline()) return 'offline';
  if (err && typeof err.httpStatus === 'number') return 'error';
  // Fetch network failure / AbortError timeout
  return 'offline';
}

function mergeAllTripsWithRemote(remoteTrips) {
  const mergedTrips = {};
  // Preserve any unknown trip IDs already stored in remote Gist
  if (remoteTrips && typeof remoteTrips === 'object' && !Array.isArray(remoteTrips)) {
    for (const [tid, map] of Object.entries(remoteTrips)) {
      mergedTrips[tid] = normalizeTripMap(map);
    }
  }

  let anyLocalChanged = false;
  let anyRemoteChanged = false;
  for (const tid of tripIds()) {
    const localMap = readLocalTrip(tid);
    const remoteMap = mergedTrips[tid] || {};
    const { merged, changedLocal, changedRemote } = mergeStates(localMap, remoteMap);
    mergedTrips[tid] = merged;
    if (changedLocal) {
      writeLocalTrip(tid, merged);
      anyLocalChanged = true;
    }
    if (changedRemote) {
      anyRemoteChanged = true;
    }
  }

  return { mergedTrips, anyLocalChanged, anyRemoteChanged };
}

function notifyRemoteUpdate() {
  if (typeof _hooks.onRemoteUpdate === 'function') {
    try {
      _hooks.onRemoteUpdate();
    } catch (e) {}
  }
}

function runSerialized(fn) {
  if (_inFlight) return _inFlight;
  const p = (async () => {
    try {
      return await fn();
    } finally {
      _inFlight = null;
      if (_pendingPush && isSyncAvailable() && isOnline()) {
        _pendingPush = false;
        scheduleChecklistPush();
      }
    }
  })();
  _inFlight = p;
  return p;
}

export async function pushChecklistSync() {
  if (!isSyncAvailable()) {
    setStatus('disabled');
    return false;
  }
  if (!isOnline()) {
    setStatus('offline');
    return false;
  }
  if (_inFlight) {
    _pendingPush = true;
    return _inFlight;
  }

  return runSerialized(async () => {
    const cfg = getSyncConfig();
    if (!cfg) {
      setStatus('disabled');
      return false;
    }
    setStatus('syncing');
    try {
      const remoteTrips = await fetchRemoteTrips(cfg);
      const seqBeforeMerge = _mutationSeq;
      const { mergedTrips, anyLocalChanged, anyRemoteChanged } = mergeAllTripsWithRemote(remoteTrips);
      if (anyLocalChanged) notifyRemoteUpdate();

      if (anyRemoteChanged) {
        await patchRemoteTrips(cfg, mergedTrips);
      }

      _lastPullAt = Date.now();
      if (_mutationSeq === seqBeforeMerge) {
        clearDirty();
      } else {
        _pendingPush = true;
      }
      setStatus('ok');
      return true;
    } catch (err) {
      setStatus(classifyError(err));
      return false;
    }
  });
}

export async function pullChecklistSync({ force = false } = {}) {
  if (!isSyncAvailable()) {
    setStatus('disabled');
    return false;
  }
  if (!isOnline()) {
    setStatus('offline');
    return false;
  }
  if (!force && !isDirty() && Date.now() - _lastPullAt < PULL_THROTTLE_MS) {
    return false;
  }
  if (_inFlight) return _inFlight;

  return runSerialized(async () => {
    const cfg = getSyncConfig();
    if (!cfg) {
      setStatus('disabled');
      return false;
    }
    setStatus('syncing');
    try {
      const remoteTrips = await fetchRemoteTrips(cfg);
      const seqBeforeMerge = _mutationSeq;
      const { mergedTrips, anyLocalChanged, anyRemoteChanged } = mergeAllTripsWithRemote(remoteTrips);
      if (anyLocalChanged) notifyRemoteUpdate();

      if (anyRemoteChanged) {
        await patchRemoteTrips(cfg, mergedTrips);
      }

      _lastPullAt = Date.now();
      if (_mutationSeq === seqBeforeMerge) {
        clearDirty();
      } else {
        _pendingPush = true;
      }
      setStatus('ok');
      return true;
    } catch (err) {
      setStatus(classifyError(err));
      return false;
    }
  });
}

export function scheduleChecklistPush(_tripChkKey) {
  _mutationSeq += 1;
  markDirty();
  if (!isSyncAvailable()) return;
  if (!isOnline()) {
    setStatus('offline');
    return;
  }
  clearTimeout(_pushTimer);
  _pushTimer = setTimeout(() => {
    _pushTimer = null;
    if (_inFlight) {
      _pendingPush = true;
      return;
    }
    pushChecklistSync();
  }, PUSH_DEBOUNCE_MS);
}

export function triggerSyncNow() {
  if (!isSyncAvailable()) return Promise.resolve(false);
  if (!isOnline()) {
    setStatus('offline');
    return Promise.resolve(false);
  }
  clearTimeout(_pushTimer);
  _pushTimer = null;
  if (isDirty()) return pushChecklistSync();
  return pullChecklistSync({ force: true });
}

export function initChecklistSync({
  readTripState,
  writeTripState,
  getTripKeys,
  onRemoteUpdate,
  onStatusChange
} = {}) {
  _hooks = {
    readTripState: readTripState || null,
    writeTripState: writeTripState || null,
    getTripKeys: getTripKeys || null,
    onRemoteUpdate: onRemoteUpdate || null,
    onStatusChange: onStatusChange || null
  };

  if (!_eventsBound && typeof window !== 'undefined' && typeof document !== 'undefined') {
    _eventsBound = true;
    window.addEventListener('online', () => {
      if (!isSyncAvailable()) return;
      if (isDirty()) pushChecklistSync();
      else pullChecklistSync({ force: true });
    });
    window.addEventListener('offline', () => {
      if (isSyncAvailable()) setStatus('offline');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || !isSyncAvailable()) return;
      if (!isOnline()) {
        setStatus('offline');
        return;
      }
      if (isDirty()) pushChecklistSync();
      else pullChecklistSync({ force: false });
    });
  }
}
