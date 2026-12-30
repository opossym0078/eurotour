// Eurotour · Zero-dependency Web Crypto AES-256-GCM Vault, Wallet & Offline Ticket/PDF Viewer

import { S, $, escH, escAttr, lsGet, lsSet, showToast, getNowMs } from './state.js';
import { getTripCore } from './data.js';
import { svgI } from './icons.js';

const STORAGE_KEY = 'eurotour_vault_key';
const NATIVE_PREF_KEY = 'vault_key';
const INDEX_URL = './data/vault/index.enc';
const ASSET_BASE = './data/vault/';
const MAGIC_INDEX = 'ETV1';
const MAGIC_ASSET = 'ETV2';
const WORD_RE = /[\p{L}\p{N}]/u;

// Local SVG icon paths for vault-specific controls (independent of icons.js additions)
const VI = {
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  unlock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  qr: '<rect width="5" height="5" x="3" y="3" rx="1"/><rect width="5" height="5" x="16" y="3" rx="1"/><rect width="5" height="5" x="3" y="16" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3"/><path d="M21 21v.01"/><path d="M12 7v3a2 2 0 0 1-2 2H7"/><path d="M3 12h.01"/><path d="M12 3h.01"/><path d="M12 16v.01"/><path d="M16 12h1"/><path d="M21 12v.01"/><path d="M12 21v-1"/>',
  doc: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 13H8"/><path d="M16 17H8"/><path d="M16 13h-2"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  paste: '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  bag: '<path d="M6 20h12a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2Z"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M8 20v2"/><path d="M16 20v2"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  min: '<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>'
};

function vIco(k, cls = 'ic') {
  const path = VI[k];
  if (!path) return svgI(k, cls);
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

// ─── Module runtime state ─────────────────────────────────────────────────────

let _initialized = false;
let _onChange = null;
let _unlocked = false;
let _data = null;
let _cekKey = null;
let _indexBufPromise = null;
let _unlockInFlight = null;

const _blobUrlCache = new Map();
const _assetInFlight = new Map();

let _walletFilter = 'all';
let _viewerOpen = false;
let _modalOpen = false;
let _viewerToken = 0;
let _viewerState = null;

export function resetWalletFilter() {
  _walletFilter = 'all';
}

const _td = new TextDecoder();
const _te = new TextEncoder();

// ─── Key extraction, storage & Web Crypto helpers ─────────────────────────────

function readNativeKey() {
  try {
    const app = window.EurotourApp;
    if (app && typeof app.loadPref === 'function') {
      const v = app.loadPref(NATIVE_PREF_KEY);
      if (v && typeof v === 'string' && v.trim()) return v.trim();
    }
  } catch (e) {}
  return '';
}

function savePersistedKey(key) {
  lsSet(STORAGE_KEY, key);
  try {
    const app = window.EurotourApp;
    if (app && typeof app.savePref === 'function') app.savePref(NATIVE_PREF_KEY, key);
  } catch (e) {}
}

function extractKey(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  const mHash = /#unlock=([^\s&#]+)/i.exec(s);
  if (mHash) {
    s = mHash[1];
  } else {
    const mDeepHash = /eurotour:\/\/unlock#([^\s&#]+)/i.exec(s);
    if (mDeepHash) {
      s = mDeepHash[1];
    } else {
      const mDeepQuery = /eurotour:\/\/unlock\?(?:[^#\s]*&)?(?:key|unlock)=([^\s&#]+)/i.exec(s);
      if (mDeepQuery) {
        s = mDeepQuery[1];
      } else {
        const mQuery = /[?&](?:unlock|key)=([^\s&#]+)/i.exec(s);
        if (mQuery) s = mQuery[1];
      }
    }
  }
  try {
    s = decodeURIComponent(s);
  } catch (e) {}
  return s.trim();
}

function consumeHashUnlockKey() {
  const h = String(location.hash || '');
  const m = /^#unlock=(.+)$/i.exec(h);
  if (!m) return '';
  // Strip secret key from URL bar and history BEFORE any async work
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch (e) {}
  return extractKey(h);
}

function b64ToBytes(b64) {
  const bin = atob(String(b64 || '').trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function readAscii(bytes, start, len) {
  let out = '';
  for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[start + i]);
  return out;
}

async function fetchIndexBuffer() {
  if (!_indexBufPromise) {
    _indexBufPromise = fetch(INDEX_URL, { cache: 'default' })
      .then(res => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.arrayBuffer();
      })
      .catch(err => {
        _indexBufPromise = null;
        throw err;
      });
  }
  return _indexBufPromise;
}

async function decryptIndexWithKey(buf, passphrase) {
  if (!window.crypto || !crypto.subtle) {
    const err = new Error('Web Crypto недоступен (нужен HTTPS)');
    err.code = 'NO_CRYPTO';
    throw err;
  }
  if (!buf || buf.byteLength < 52) {
    const err = new Error('Повреждённый индекс хранилища');
    err.code = 'BAD_FORMAT';
    throw err;
  }
  const bytes = new Uint8Array(buf);
  if (readAscii(bytes, 0, 4) !== MAGIC_INDEX) {
    const err = new Error('Неверный формат хранилища');
    err.code = 'BAD_FORMAT';
    throw err;
  }
  const dv = new DataView(buf);
  const iterations = dv.getUint32(4, false);
  const salt = new Uint8Array(buf, 8, 16);
  const iv = new Uint8Array(buf, 24, 12);
  const ctAndTag = new Uint8Array(buf, 36);

  const baseKey = await crypto.subtle.importKey('raw', _te.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const kek = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  let plainBuf;
  try {
    plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, kek, ctAndTag);
  } catch (e) {
    const err = new Error('Неверный ключ доступа');
    err.code = 'WRONG_KEY';
    throw err;
  }

  const data = JSON.parse(_td.decode(plainBuf));
  if (!data || typeof data !== 'object' || !data.cek) {
    const err = new Error('Повреждённые данные хранилища');
    err.code = 'BAD_FORMAT';
    throw err;
  }
  const cekBytes = b64ToBytes(data.cek);
  const cekKey = await crypto.subtle.importKey(
    'raw',
    cekBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  return { data, cekKey };
}

async function decryptAssetUrl(fname, mime = 'image/jpeg') {
  if (!_unlocked || !_cekKey || !fname) throw new Error('Хранилище закрыто');
  const cached = _blobUrlCache.get(fname);
  if (cached) return cached;
  const inflight = _assetInFlight.get(fname);
  if (inflight) return inflight;

  const p = (async () => {
    const res = await fetch(ASSET_BASE + encodeURIComponent(fname), { cache: 'default' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 32) throw new Error('Повреждённый файл билета');
    const bytes = new Uint8Array(buf);
    if (readAscii(bytes, 0, 4) !== MAGIC_ASSET) throw new Error('Неверный формат файла');
    const iv = new Uint8Array(buf, 4, 12);
    const ctAndTag = new Uint8Array(buf, 16);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, _cekKey, ctAndTag);
    const blob = new Blob([plainBuf], { type: mime || 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    _blobUrlCache.set(fname, url);
    return url;
  })().finally(() => {
    _assetInFlight.delete(fname);
  });

  _assetInFlight.set(fname, p);
  return p;
}

function copyText(text, toastLabel) {
  const val = String(text || '').trim();
  if (!val) return Promise.resolve(false);
  const done = () => {
    if (toastLabel !== null) {
      showToast(toastLabel || `Скопировано: ${val}`, 2200);
    }
    return true;
  };
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    return navigator.clipboard
      .writeText(val)
      .then(done)
      .catch(() => fallbackCopy(val, done));
  }
  return Promise.resolve(fallbackCopy(val, done));
}

function fallbackCopy(val, onOk) {
  try {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, val.length);
    const ok = document.execCommand('copy');
    ta.remove();
    if (ok) return onOk();
  } catch (e) {}
  return false;
}

function showPostUnlockToast(usedKey, source) {
  const isAndroidBrowser = /Android/i.test(navigator.userAgent || '') && !window.EurotourApp;
  if (source === 'hash' && isAndroidBrowser) {
    showToast(
      'Брони открыты — перенести в APK?',
      9000,
      () => {
        const deepUrl = 'eurotour://unlock#' + encodeURIComponent(usedKey);
        try {
          location.href = deepUrl;
        } catch (e) {}
        setTimeout(() => {
          if (!document.hidden) {
            copyText(usedKey, 'Ключ скопирован — вставьте в приложении');
          }
        }, 1200);
      },
      'Открыть в APK'
    );
    return;
  }
  showToast('Брони и билеты открыты', 3200);
}

async function unlockWithKey(rawInput, { source = 'silent', showSuccessToast = false } = {}) {
  const key = extractKey(rawInput);
  if (!key) {
    const err = new Error('Введите ключ доступа');
    err.code = 'EMPTY';
    throw err;
  }
  if (_unlocked) {
    if (showSuccessToast) showPostUnlockToast(key, source);
    return true;
  }
  if (_unlockInFlight) {
    try {
      await _unlockInFlight;
    } catch (e) {}
    if (_unlocked) return true;
  }

  const run = (async () => {
    const buf = await fetchIndexBuffer();
    let usedKey = key;
    let dec;
    try {
      dec = await decryptIndexWithKey(buf, usedKey);
    } catch (err) {
      if (err && err.code === 'WRONG_KEY' && /^[a-z0-9-]+$/i.test(usedKey) && usedKey !== usedKey.toUpperCase()) {
        usedKey = usedKey.toUpperCase();
        dec = await decryptIndexWithKey(buf, usedKey);
      } else {
        throw err;
      }
    }
    _data = dec.data;
    _cekKey = dec.cekKey;
    _unlocked = true;
    savePersistedKey(usedKey);
    closeUnlockModal();
    if (typeof _onChange === 'function') {
      try {
        _onChange(true);
      } catch (e) {
        console.error('[Vault] onChange callback error:', e);
      }
    }
    if (showSuccessToast) showPostUnlockToast(usedKey, source);
    return true;
  })().finally(() => {
    _unlockInFlight = null;
  });

  _unlockInFlight = run;
  return run;
}

// ─── Public init & state query API ────────────────────────────────────────────

export function isVaultUnlocked() {
  return _unlocked;
}

export function getSyncConfig() {
  return _unlocked && _data && _data.sync && _data.sync.gistId && _data.sync.token
    ? _data.sync
    : null;
}

export function initVault(onUnlock) {
  if (typeof onUnlock === 'function') _onChange = onUnlock;

  // Synchronously strip #unlock= fragment BEFORE async work
  const hashKey = consumeHashUnlockKey();

  if (!_initialized) {
    _initialized = true;
    window.addEventListener('eurotour:unlock', e => {
      const detail = e && e.detail;
      const raw = typeof detail === 'string' ? detail : detail && detail.key ? detail.key : '';
      if (!raw) return;
      unlockWithKey(raw, { source: 'deeplink', showSuccessToast: true }).catch(() => {
        showToast('Не удалось открыть брони по ссылке', 3500);
      });
    });

    window.addEventListener('hashchange', () => {
      const hk = consumeHashUnlockKey();
      if (!hk) return;
      unlockWithKey(hk, { source: 'hash', showSuccessToast: true }).catch(() => {
        showToast('Неверный ключ в ссылке', 3500);
      });
    });
  }

  if (_unlocked) {
    if (typeof _onChange === 'function') {
      try {
        _onChange(true);
      } catch (e) {}
    }
    return Promise.resolve(true);
  }

  const storedLs = String(lsGet(STORAGE_KEY) || '').trim();
  const storedNative = readNativeKey();

  return (async () => {
    if (hashKey) {
      try {
        return await unlockWithKey(hashKey, { source: 'hash', showSuccessToast: true });
      } catch (err) {
        if (!storedLs && !storedNative) {
          showToast(err && err.code === 'WRONG_KEY' ? 'Неверный ключ в ссылке' : 'Не удалось открыть брони', 3800);
          return false;
        }
      }
    }

    const candidates = [];
    if (storedLs) candidates.push(storedLs);
    if (storedNative && storedNative !== storedLs) candidates.push(storedNative);

    for (const cand of candidates) {
      try {
        return await unlockWithKey(cand, { source: 'silent', showSuccessToast: false });
      } catch (e) {
        // Stay quietly locked on startup if stored key is stale or offline uncached
      }
    }
    return false;
  })();
}

// ─── Data lookup API for schedule & accommodation ─────────────────────────────

const normDay = k => String(k || '').trim().replace(/^0(\d\.)/, '$1');

const TRANSIT_HEAD_RE =
  /^(?:переезд|трансфер|дорога|такси|автобус|метро|трамвай|электричка|поезд\s+к(?=$|[^\p{L}\p{N}])|пешком\s+к(?=$|[^\p{L}\p{N}])|выход(?=$|[^\p{L}\p{N}])|выезд(?=$|[^\p{L}\p{N}])|прям(?:ое|ой)\s+(?:метро|автобус|трамвай|поезд)(?=$|[^\p{L}\p{N}]))/iu;
const FLIGHT_ACTION_RE = /вылет|прил[её]т|рейс/iu;
const SUB_CLAUSE_REMINDER_RE = /(?:предупред|напомн|не\s+заб|пройти\s+чек-?ин)/iu;
const SUB_PREFIX_REF_RE =
  /(?:^|[^\p{L}\p{N}])(?:перед\s+|после\s+|собрать?ся\s+|перееда|о\s+билет|к\s+билет|до\s+начала\s+|к\s+началу\s+|при\s+пунктуальн)/iu;

function findWordMatchIdx(hayLow, kwLow, fromPos = 0) {
  if (!hayLow || !kwLow) return -1;
  const startsW = WORD_RE.test(kwLow[0]);
  const endsW = WORD_RE.test(kwLow[kwLow.length - 1]);
  let pos = fromPos;
  while (pos < hayLow.length) {
    const idx = hayLow.indexOf(kwLow, pos);
    if (idx < 0) return -1;
    const end = idx + kwLow.length;
    const okLeft = !startsW || idx === 0 || !WORD_RE.test(hayLow[idx - 1]);
    const okRight = !endsW || end === hayLow.length || !WORD_RE.test(hayLow[end]);
    if (okLeft && okRight) return idx;
    pos = idx + 1;
  }
  return -1;
}

function hasWordMatch(hayLow, kwLow) {
  return findWordMatchIdx(hayLow, kwLow, 0) >= 0;
}

function hasCleanSubMatch(subClauses, kwLow) {
  for (let i = 0; i < subClauses.length; i++) {
    const clause = subClauses[i];
    if (SUB_CLAUSE_REMINDER_RE.test(clause)) continue;
    let pos = 0;
    while (pos < clause.length) {
      const idx = findWordMatchIdx(clause, kwLow, pos);
      if (idx < 0) break;
      const before = clause.slice(0, idx);
      if (!SUB_PREFIX_REF_RE.test(before)) return true;
      pos = idx + 1;
    }
  }
  return false;
}

function parseClockMin(str) {
  const m = /(\d{1,2}):(\d{2})/.exec(String(str || ''));
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function parseClockList(val) {
  const arr = Array.isArray(val) ? val : val != null ? [val] : [];
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const mins = parseClockMin(arr[i]);
    if (mins != null && !out.includes(mins)) out.push(mins);
  }
  return out;
}

function getExplicitRowMins(item, tid, nd) {
  const rt = item && item.rowTimes;
  if (rt && typeof rt === 'object' && !Array.isArray(rt)) {
    for (const [k, v] of Object.entries(rt)) {
      const colon = k.indexOf(':');
      if (colon <= 0) continue;
      if (k.slice(0, colon).trim() === tid && normDay(k.slice(colon + 1)) === nd) {
        const parsed = parseClockList(v);
        if (parsed.length) return parsed;
      }
    }
    for (const [k, v] of Object.entries(rt)) {
      if (k.includes(':')) continue;
      if (normDay(k) === nd) {
        const parsed = parseClockList(v);
        if (parsed.length) return parsed;
      }
    }
  }
  if (item && item.rowTime != null) {
    return parseClockList(item.rowTime);
  }
  return [];
}

function parseItemTimeTokens(item) {
  const raw = String((item && item.time) || '');
  const primary = [];
  const secondary = [];
  const isFlight = Boolean(item && item.cat === 'flight');
  const re = /(\d{1,2}:\d{2})/g;
  let m;
  let idx = 0;
  while ((m = re.exec(raw)) !== null) {
    const mins = parseClockMin(m[1]);
    if (mins == null) continue;
    const before = raw.slice(0, m.index).trimEnd();
    const afterArrow = /(?:→|->)$/.test(before);
    const afterDash = /[–—-]$/.test(before) && !afterArrow;
    if (idx === 0 || (isFlight && afterArrow)) {
      if (!primary.includes(mins)) primary.push(mins);
    } else if (!afterDash) {
      if (!primary.includes(mins) && !secondary.includes(mins)) secondary.push(mins);
    }
    idx++;
  }
  return { primary, secondary };
}

export function getStayVault(tripId, baseIdx) {
  if (!_unlocked || !_data || !Array.isArray(_data.stays)) return null;
  const tid = tripId || (S.TRIP && S.TRIP.id) || 'eurotour';
  const bi = Number(baseIdx);
  if (!Number.isFinite(bi)) return null;
  return _data.stays.find(s => s && s.trip === tid && Number(s.baseIdx) === bi) || null;
}

export function resolveDayVaultItems(tripId, dayKey, rows) {
  const list = Array.isArray(rows) ? rows : [];
  const result = Array.from({ length: list.length }, () => []);
  if (!_unlocked || !_data || !Array.isArray(_data.items) || !list.length) return result;
  const tid = tripId || (S.TRIP && S.TRIP.id) || 'eurotour';
  const nd = normDay(dayKey);
  if (!nd) return result;

  const parsedRows = list.map(r => {
    const timeStr = r && r[0] != null ? String(r[0]).trim() : '';
    const raw = r && r[1] != null ? String(r[1]) : '';
    const lines = raw
      .split('\n')
      .map(l => l.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const head = lines[0] || '';
    const sub = lines.slice(1).join('\n');
    const headLow = head.toLowerCase();
    const subClauses = sub
      ? sub
          .split(/(?:[·;\n]+|[.!?]\s+)/)
          .map(c => c.trim().toLowerCase())
          .filter(Boolean)
      : [];
    const isTransitRow = Boolean(r && Number(r[2]) === 1) || TRANSIT_HEAD_RE.test(head);
    return {
      rowMin: parseClockMin(timeStr),
      headLow,
      subClauses,
      isTransitRow,
      isFlightActionHead: FLIGHT_ACTION_RE.test(headLow)
    };
  });

  const usedIds = new Set();
  for (const item of _data.items) {
    if (!item || !item.id || usedIds.has(item.id)) continue;
    if (Array.isArray(item.trips) && item.trips.length && !item.trips.includes(tid)) continue;
    if (Array.isArray(item.days) && item.days.length && !item.days.some(d => normDay(d) === nd)) continue;

    const kws = Array.isArray(item.match)
      ? [...new Set(item.match.map(kw => String(kw || '').trim().toLowerCase()).filter(Boolean))]
      : [];
    if (!kws.length) continue;

    const excludes = Array.isArray(item.exclude)
      ? [...new Set(item.exclude.map(ex => String(ex || '').trim().toLowerCase()).filter(Boolean))]
      : [];
    const isEventCat = item.cat === 'ticket' || item.cat === 'tour';
    const isFlightCat = item.cat === 'flight';
    const explicitMins = getExplicitRowMins(item, tid, nd);
    const { primary: primaryMins, secondary: secondaryMins } = parseItemTimeTokens(item);

    const headCands = [];
    const subCands = [];

    for (let ri = 0; ri < parsedRows.length; ri++) {
      const row = parsedRows[ri];
      if (!row.headLow && !row.subClauses.length) continue;
      if (excludes.length && excludes.some(ex => hasWordMatch(row.headLow, ex))) continue;
      if (isEventCat && row.isTransitRow) continue;

      let headScore = 0;
      const headHitKws = new Set();
      for (let k = 0; k < kws.length; k++) {
        const kw = kws[k];
        if (row.headLow && hasWordMatch(row.headLow, kw)) {
          headScore += 100 + kw.length;
          headHitKws.add(kw);
        }
      }

      let timeBonus = 0;
      if (row.rowMin != null) {
        if (explicitMins.length) {
          let bestDiff = Infinity;
          for (let m = 0; m < explicitMins.length; m++) {
            const diff = Math.abs(row.rowMin - explicitMins[m]);
            if (diff < bestDiff) bestDiff = diff;
          }
          if (bestDiff === 0) timeBonus = 250;
          else if (bestDiff <= 30) timeBonus = 40;
        } else {
          if (primaryMins.length) {
            let bestDiff = Infinity;
            for (let m = 0; m < primaryMins.length; m++) {
              const diff = Math.abs(row.rowMin - primaryMins[m]);
              if (diff < bestDiff) bestDiff = diff;
            }
            if (bestDiff === 0) timeBonus = 150;
            else if (bestDiff <= 30) timeBonus = 40;
          }
          if (timeBonus < 110 && secondaryMins.length) {
            let bestDiff = Infinity;
            for (let m = 0; m < secondaryMins.length; m++) {
              const diff = Math.abs(row.rowMin - secondaryMins[m]);
              if (diff < bestDiff) bestDiff = diff;
            }
            if (bestDiff === 0) timeBonus = Math.max(timeBonus, 110);
            else if (bestDiff <= 30) timeBonus = Math.max(timeBonus, 30);
          }
        }
      }

      const catAdjust = isFlightCat && row.isTransitRow && !row.isFlightActionHead ? -120 : 0;

      if (headScore > 0) {
        let subBonus = 0;
        if (row.subClauses.length) {
          for (let k = 0; k < kws.length; k++) {
            const kw = kws[k];
            if (!headHitKws.has(kw) && hasCleanSubMatch(row.subClauses, kw)) {
              subBonus += 15 + Math.min(10, kw.length);
            }
          }
        }
        headCands.push({ ri, score: headScore + subBonus + timeBonus + catAdjust });
      } else if (row.subClauses.length) {
        let subScore = 0;
        for (let k = 0; k < kws.length; k++) {
          const kw = kws[k];
          if (hasCleanSubMatch(row.subClauses, kw)) {
            subScore += 40 + kw.length;
          }
        }
        if (subScore > 0) {
          subCands.push({ ri, score: subScore + timeBonus + catAdjust });
        }
      }
    }

    const pool = headCands.length ? headCands : subCands;
    let bestRi = -1;
    let bestScore = 0;
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      if (c.score > bestScore) {
        bestScore = c.score;
        bestRi = c.ri;
      }
    }

    if (bestRi >= 0) {
      usedIds.add(item.id);
      result[bestRi].push(item);
    }
  }

  return result;
}

export function findScheduleItems(tripId, dayKey, rowText) {
  const raw = String(rowText || '').trim();
  if (!raw) return [];
  return resolveDayVaultItems(tripId, dayKey, [['', raw, 0]])[0] || [];
}

const VAULT_PLACE_HINT_RE =
  /(?:aura\s+invalides|vinosfera|aqua\s+dome|legenda|danube\s+legend|gare\s+de\s+lyon|salzburg\s+hbf|wien\s+hbf|музей\s+истории\s+искусств|\bkhm\b|нотр-дам|notre-?dame|tgv\s+lyria|rjx\s+\d+|tripster\s*#|airbnb\s*#|qr-?ваучер|qr-?билет)/iu;

const PLACE_STOP_WORDS = new Set([
  'билет',
  'билеты',
  'бронь',
  'тур',
  'вход',
  'поезд',
  'рейс',
  'музей',
  'собор',
  'термы',
  'кораблик',
  'париж',
  'вена',
  'будапешт',
  'зальцбург',
  'стамбул',
  'пристань'
]);

function normPlaceMatchText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'„“]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasVaultTicketHint(placeName, extraText = '') {
  const hay = `${String(placeName || '')} ${String(extraText || '')}`;
  return VAULT_PLACE_HINT_RE.test(hay);
}

export function getVaultMatchForPlace(placeName, extraText = '') {
  if (!_unlocked || !_data || !Array.isArray(_data.items) || !placeName) return null;
  const pLow = normPlaceMatchText(placeName);
  const pClean = pLow.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const eLow = normPlaceMatchText(extraText);
  const fullLow = eLow ? `${pLow} ${eLow}` : pLow;
  const activeTrip = (S.TRIP && S.TRIP.id) || '';

  let bestItem = null;
  let bestScore = 0;

  for (const item of _data.items) {
    if (!item || !item.id) continue;
    if (activeTrip && Array.isArray(item.trips) && item.trips.length && !item.trips.includes(activeTrip)) {
      continue;
    }

    let score = 0;

    // 1. Exact booking / confirmation code match in extraText or placeName
    const allCodes = [];
    if (item.primaryCode && item.primaryCode.value) allCodes.push(String(item.primaryCode.value));
    if (Array.isArray(item.codes)) {
      for (const c of item.codes) {
        if (c && c.value) allCodes.push(String(c.value));
      }
    }
    for (const rawCode of allCodes) {
      const code = rawCode.trim().toLowerCase().replace(/^#/, '');
      if (code.length >= 4 && hasWordMatch(fullLow, code)) {
        score += 320;
        break;
      }
    }

    // 2. Match keywords from Vault item.match
    const kws = Array.isArray(item.match)
      ? [...new Set(item.match.map(kw => normPlaceMatchText(kw)).filter(Boolean))]
      : [];
    const excludes = Array.isArray(item.exclude)
      ? item.exclude.map(ex => normPlaceMatchText(ex)).filter(Boolean)
      : [];

    if (score === 0 && excludes.length && excludes.some(ex => hasWordMatch(pLow, ex))) {
      continue;
    }

    for (const kw of kws) {
      if (hasWordMatch(pLow, kw) || (pClean && hasWordMatch(pClean, kw))) {
        score += 120 + kw.length * 2;
      } else if (eLow && hasWordMatch(eLow, kw)) {
        score += 65 + kw.length;
      }
    }

    // 3. Distinctive title / chip tokens against placeName
    const titleLow = normPlaceMatchText(`${item.title || ''} ${item.chip || ''}`);
    if (titleLow) {
      if (pClean.length >= 4 && hasWordMatch(titleLow, pClean)) {
        score += 140;
      } else {
        const tokens = titleLow.split(/[^a-zа-я0-9-]+/iu).filter(w => w.length >= 4 && !PLACE_STOP_WORDS.has(w));
        for (const tok of tokens) {
          if (hasWordMatch(pLow, tok)) score += 45 + tok.length;
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  return bestScore >= 65 ? bestItem : null;
}

export function renderMiniQrHtml(item) {
  if (!item || !Array.isArray(item.qrs) || !item.qrs.length) return '';
  const q0 = item.qrs[0];
  const label = (q0 && q0.label) || item.title || 'QR-билет';
  const countBadge =
    item.qrs.length > 1 ? `<span class="bkp-qr-cnt" aria-hidden="true">×${item.qrs.length}</span>` : '';
  return (
    `<button type="button" class="bkp-qr-btn" data-bkp-open-vault="${escAttr(item.id)}" aria-label="Открыть QR: ${escAttr(label)}" title="Открыть билет + QR">` +
    `<span class="bkp-qr-box" data-bkp-qr-box="${escAttr(item.id)}"><span class="bkp-qr-skel"></span></span>` +
    countBadge +
    `</button>`
  );
}

export function mountMiniQr(item, rootEl, isStillActive = null) {
  if (!item || !Array.isArray(item.qrs) || !item.qrs.length || !rootEl) return;
  const box = rootEl.querySelector('[data-bkp-qr-box]');
  const q0 = item.qrs[0];
  if (!box || !q0) return;

  const p = q0.url
    ? Promise.resolve(q0.url)
    : q0.f
      ? decryptAssetUrl(q0.f, q0.mime || 'image/png')
      : null;
  if (!p) return;

  p.then(url => {
    if (!box.isConnected) return;
    if (typeof isStillActive === 'function' && !isStillActive()) return;
    const img = document.createElement('img');
    img.className = 'bkp-qr-img';
    img.src = url;
    img.alt = q0.label || 'QR-код билета';
    img.decoding = 'async';
    box.innerHTML = '';
    box.appendChild(img);
  }).catch(() => {
    if (!box.isConnected) return;
    if (typeof isStillActive === 'function' && !isStillActive()) return;
    box.innerHTML = `<span class="bkp-qr-fb">${vIco('qr', '')}</span>`;
  });
}

// ─── Safe text linkifier (escape first, single-pass linkify) ──────────────────

const LINKIFY_RE =
  /(https?:\/\/[^\s<>"')]+)|([\w.-]+@[\w.-]+\.[a-z]{2,})|(\+\d[\d\s-]{7,}\d)|\b((?:[a-z0-9-]+\.)+(?:ru|ch|at|it|fr|de|hu|eu|com|org|net)(?:\/[\w./-]+)?)\b/gi;

function linkifySafe(text) {
  const escaped = escH(text);
  return escaped.replace(LINKIFY_RE, (m, url, email, tel, bare) => {
    if (url) {
      const label = url.replace(/^https?:\/\//i, '');
      return `<a href="${url}" target="_blank" rel="noopener">${label}</a>`;
    }
    if (email) {
      return `<a href="mailto:${email}">${email}</a>`;
    }
    if (tel) {
      const cleanTel = tel.replace(/[^\d+]/g, '');
      return `<a class="vw-inline-tel" href="tel:${cleanTel}">${tel}</a>`;
    }
    if (bare) {
      return `<a href="https://${bare}" target="_blank" rel="noopener">${bare}</a>`;
    }
    return m;
  });
}

// ─── Unlock Modal (#vaultModal) ───────────────────────────────────────────────

function ensureUnlockModal() {
  let el = $('#vaultModal');
  if (el) return el;

  el = document.createElement('div');
  el.id = 'vaultModal';
  el.className = 'vm-backdrop';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'vmTitle');
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML =
    `<div class="vm-card">` +
    `<div class="vm-hd">` +
    `<div class="vm-ico">${vIco('lock', '')}</div>` +
    `<div class="vm-hdt"><h3 id="vmTitle">Брони и билеты</h3><p>Введите ключ доступа или вставьте ссылку</p></div>` +
    `<button type="button" class="x" id="vmClose" aria-label="Закрыть">${svgI('x', '')}</button>` +
    `</div>` +
    `<div class="vm-bd">` +
    `<form class="vm-form" id="vmForm" novalidate>` +
    `<div class="vm-field">` +
    `<input id="vmInput" class="vm-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="XXXX-XXXX-... или ссылка #unlock=" aria-label="Ключ доступа">` +
    `<button type="button" class="vm-paste" id="vmPaste">${vIco('paste', '')}<span>Вставить</span></button>` +
    `</div>` +
    `<div class="vm-err" id="vmErr" role="alert" aria-live="polite"></div>` +
    `<button type="submit" class="btn btn-primary vm-submit" id="vmSubmit">${vIco('unlock', '')}<span>Открыть брони</span></button>` +
    `</form>` +
    `<div class="vm-foot">Ключ сохраняется локально — после ввода замок останется открытым</div>` +
    `</div>` +
    `</div>`;

  document.body.appendChild(el);

  const card = el.querySelector('.vm-card');
  const form = el.querySelector('#vmForm');
  const input = el.querySelector('#vmInput');
  const errEl = el.querySelector('#vmErr');
  const submitBtn = el.querySelector('#vmSubmit');
  const pasteBtn = el.querySelector('#vmPaste');
  const closeBtn = el.querySelector('#vmClose');

  const setErr = msg => {
    errEl.textContent = msg || '';
    errEl.classList.toggle('on', Boolean(msg));
  };

  const applyPastedText = raw => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return false;
    input.value = extractKey(trimmed) || trimmed;
    setErr('');
    submitBtn.focus();
    showToast('Ключ вставлен', 2000);
    return true;
  };

  const triggerShake = () => {
    card.classList.remove('shake');
    requestAnimationFrame(() => {
      card.classList.add('shake');
      setTimeout(() => card.classList.remove('shake'), 420);
    });
  };

  closeBtn.addEventListener('click', () => closeUnlockModal());
  el.addEventListener('click', e => {
    if (e.target === el) closeUnlockModal();
  });

  input.addEventListener('input', () => {
    if (errEl.classList.contains('on')) setErr('');
  });

  input.addEventListener('paste', e => {
    const cd = e.clipboardData || window.clipboardData;
    const raw = cd && typeof cd.getData === 'function' ? cd.getData('text') : '';
    if (!raw || !raw.trim()) return;
    const cleaned = extractKey(raw);
    if (cleaned && cleaned !== raw) {
      e.preventDefault();
      input.value = cleaned;
      setErr('');
    }
  });

  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeUnlockModal();
    }
  });

  pasteBtn.addEventListener('click', async () => {
    setErr('');
    let txt = '';
    try {
      if (window.EurotourApp && typeof window.EurotourApp.readClipboard === 'function') {
        txt = String(window.EurotourApp.readClipboard() || '').trim();
      }
    } catch (e) {}

    if (!txt && navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      try {
        txt = String((await navigator.clipboard.readText()) || '').trim();
      } catch (e) {}
    }

    if (txt) {
      applyPastedText(txt);
      return;
    }

    let pasteEvtText = '';
    const onPasteCapture = ev => {
      const cd = ev.clipboardData || window.clipboardData;
      if (cd && typeof cd.getData === 'function') {
        pasteEvtText = String(cd.getData('text') || '').trim();
      }
    };
    input.addEventListener('paste', onPasteCapture, { capture: true, once: true });
    const prevVal = String(input.value || '').trim();
    input.focus();
    input.select();
    let pasted = '';
    try {
      const ok = document.execCommand('paste');
      if (pasteEvtText) {
        pasted = pasteEvtText;
      } else if (ok) {
        const curVal = String(input.value || '').trim();
        if (curVal && curVal !== prevVal) pasted = curVal;
      }
    } catch (e) {}
    input.removeEventListener('paste', onPasteCapture, { capture: true });

    if (pasted) {
      applyPastedText(pasted);
      return;
    }

    input.focus();
    if (input.value) input.select();
    showToast('Нажмите «Вставить» на клавиатуре', 2600);
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const raw = input.value;
    const extracted = extractKey(raw);
    if (!extracted) {
      setErr('Введите ключ или вставьте ссылку целиком');
      triggerShake();
      input.focus();
      return;
    }
    setErr('');
    submitBtn.disabled = true;
    const lbl = submitBtn.querySelector('span');
    if (lbl) lbl.textContent = 'Расшифровка…';

    try {
      await unlockWithKey(extracted, { source: 'modal', showSuccessToast: true });
      input.value = '';
    } catch (err) {
      const msg =
        err && err.code === 'WRONG_KEY'
          ? 'Неверный ключ — проверьте символы или ссылку'
          : err && err.code === 'NO_CRYPTO'
            ? 'Требуется HTTPS для расшифровки'
            : 'Не удалось загрузить или расшифровать брони';
      setErr(msg);
      triggerShake();
      input.focus();
      input.select();
    } finally {
      submitBtn.disabled = false;
      if (lbl) lbl.textContent = 'Открыть брони';
    }
  });

  return el;
}

function closeUnlockModal() {
  const el = $('#vaultModal');
  if (!el || !_modalOpen) return false;
  _modalOpen = false;
  el.classList.remove('on');
  el.setAttribute('aria-hidden', 'true');
  syncBodyVaultOpen();
  return true;
}

export function openUnlockModal(originEl = null) {
  void originEl;
  if (_unlocked) return;
  const isNew = !$('#vaultModal');
  const el = ensureUnlockModal();
  const errEl = el.querySelector('#vmErr');
  const input = el.querySelector('#vmInput');
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.remove('on');
  }
  _modalOpen = true;
  el.setAttribute('aria-hidden', 'false');
  syncBodyVaultOpen();
  if (isNew) {
    requestAnimationFrame(() => {
      if (!_modalOpen) return;
      requestAnimationFrame(() => {
        if (_modalOpen) el.classList.add('on');
      });
    });
  } else {
    el.classList.add('on');
  }
  setTimeout(() => {
    if (_modalOpen && input) input.focus();
  }, 60);
}

// ─── Unified Wallet Renderer (inside #sheet) ──────────────────────────────────

const WALLET_FILTERS = [
  { id: 'all', label: 'Все', icon: '' },
  { id: 'flight', label: 'Перелёты', icon: 'pln' },
  { id: 'transit', label: 'Поезда и авто', icon: 'trn' },
  { id: 'stays', label: 'Жильё', icon: 'bed' },
  { id: 'tickets', label: 'Билеты', icon: 'tkt' },
  { id: 'passports', label: 'Паспорта', icon: 'idc' },
  { id: 'pending', label: 'План', icon: 'clk' }
];

function extractPendingHtml(arg) {
  if (typeof arg === 'string') return arg;
  if (arg && typeof arg === 'object' && !Array.isArray(arg)) return String(arg.pendingBkHtml || '');
  return '';
}

function countPendingRows(pendingBkHtml) {
  const s = extractPendingHtml(pendingBkHtml).trim();
  if (!s) return 0;
  const m = s.match(/\bclass\s*=\s*["'][^"']*\b(?:ref-row|bk-ckr|sr)\b[^"']*["']/g);
  return m && m.length ? m.length : 1;
}

function normalizeWalletArgs(arg1, arg2) {
  if (arg1 && typeof arg1 === 'object' && !Array.isArray(arg1)) {
    return {
      pendingBkHtml: String(arg1.pendingBkHtml || ''),
      activeTab: typeof arg1.activeTab === 'string' ? arg1.activeTab : typeof arg2 === 'string' ? arg2 : null,
      tripId: arg1.tripId || (S.TRIP && S.TRIP.id) || null,
      externalFilters: arg1.externalFilters === true
    };
  }
  return {
    pendingBkHtml: String(arg1 || ''),
    activeTab: typeof arg2 === 'string' && arg2 ? arg2 : null,
    tripId: (S.TRIP && S.TRIP.id) || null,
    externalFilters: false
  };
}

const VALID_CC = new Set(['fr', 'de', 'ch', 'li', 'at', 'it', 'hu', 'tr']);

function resolveWalletTripId(tripId = null) {
  return tripId || (S.TRIP && S.TRIP.id) || null;
}

function filterItemsForTrip(items, tripId = null) {
  const list = Array.isArray(items) ? items : [];
  const tid = resolveWalletTripId(tripId);
  if (!tid) return list;
  return list.filter(it => it && (!Array.isArray(it.trips) || !it.trips.length || it.trips.includes(tid)));
}

function filterStaysForTrip(stays, tripId = null) {
  const list = Array.isArray(stays) ? stays : [];
  const tid = resolveWalletTripId(tripId);
  if (!tid) return list;
  return list.filter(st => st && (!st.trip || st.trip === tid));
}

function resolveStayCountry(st) {
  if (!st) return (S.TRIP && S.TRIP.cc) || 'fr';
  const explicit = String(st.cc || '').trim().toLowerCase();
  if (VALID_CC.has(explicit)) return explicit;
  const tid = st.trip || (S.TRIP && S.TRIP.id) || 'eurotour';
  const core = getTripCore(tid);
  const bi = Number(st.baseIdx);
  if (core && Array.isArray(core.B) && Number.isFinite(bi) && core.B[bi] && VALID_CC.has(core.B[bi].cc)) {
    return core.B[bi].cc;
  }
  const hay = `${st.city || ''} ${st.name || ''} ${st.address || ''}`;
  if (/стамбул|istanbul|турц/i.test(hay)) return 'tr';
  if (/париж|paris|франц/i.test(hay)) return 'fr';
  if (/гриндельвальд|grindelwald|базел|basel|швейцар|swiss/i.test(hay)) return 'ch';
  if (/вадуц|vaduz|лихтенштейн/i.test(hay)) return 'li';
  if (/ортизеи|ortisei|доббьяко|dobbiaco|доломит|итал|italy/i.test(hay)) return 'it';
  if (/лёррах|lörrach|lorrach|фрайлассинг|freilassing|мюнхен|герман|germany/i.test(hay)) return 'de';
  if (/будапешт|budapest|венгр|hungary/i.test(hay)) return 'hu';
  if (/ленгенфельд|längenfeld|зальцбург|salzburg|санкт-гильген|gilgen|вена|вене|wien|vienna|австр|austria/i.test(hay)) {
    return 'at';
  }
  return tid === 'istanbul' ? 'tr' : 'fr';
}

function resolveItemCountry(it) {
  if (!it) return (S.TRIP && S.TRIP.cc) || 'fr';
  const explicit = String(it.cc || '').trim().toLowerCase();
  if (VALID_CC.has(explicit)) return explicit;

  const title = String(it.title || '');
  const sub = String(it.sub || '');
  const hay = `${title} ${sub}`;

  // Rental car picked up & returned in Germany (Sixt Lörrach <-> Freilassing)
  if (/(?:lörrach|lorrach|лёррах|freilassing|фрайлассинг)/i.test(hay)) return 'de';

  // Cross-border route with explicit destination ("SVO → IST", "IST → CDG", "Париж → Базель", "Wien Hbf → Budapest")
  const arrowMatch = /(?:→|->)\s*([^·(]+)/.exec(title);
  if (arrowMatch) {
    const dest = arrowMatch[1];
    if (/\bist\b|стамбул|istanbul/i.test(dest)) return 'tr';
    if (/\bcdg\b|\bory\b|париж|paris/i.test(dest)) return 'fr';
    if (/базел|basel|цюрих|zurich|гриндельвальд|швейцар/i.test(dest)) return 'ch';
    if (/вадуц|vaduz|лихтенштейн/i.test(dest)) return 'li';
    if (/лёррах|lörrach|фрайлассинг|freilassing|мюнхен|munich/i.test(dest)) return 'de';
    if (/вена|вене|wien|vienna|зальцбург|salzburg|инсбрук|innsbruck/i.test(dest)) return 'at';
    if (/ортизеи|ortisei|доббьяко|dobbiaco|больцано|bolzano|милан|венец/i.test(dest)) return 'it';
    if (/\bbud\b|будапешт|budapest/i.test(dest)) return 'hu';
  }

  // Resolve via trip core DAYPLAN[day].b -> B[b].cc (matches Day & Leg card colors across the app)
  const trips = Array.isArray(it.trips) && it.trips.length ? it.trips : [(S.TRIP && S.TRIP.id) || 'eurotour'];
  const days = Array.isArray(it.days) ? it.days : [];
  const prefTrip = trips.length > 1 && trips.includes('eurotour') ? 'eurotour' : trips[0];
  const core = getTripCore(prefTrip);
  if (core && core.DAYPLAN && Array.isArray(core.B) && days.length) {
    for (let i = 0; i < days.length; i++) {
      const dk = normDay(days[i]);
      const dp = core.DAYPLAN[dk];
      if (dp && core.B[dp.b] && VALID_CC.has(core.B[dp.b].cc)) {
        return core.B[dp.b].cc;
      }
    }
  }

  if (/\bist\b|стамбул|istanbul|турц/i.test(hay)) return 'tr';
  if (/\bcdg\b|париж|paris|invalides|triomphe|vinosfera|франц/i.test(hay)) return 'fr';
  if (/гриндельвальд|базел|basel|швейцар/i.test(hay)) return 'ch';
  if (/вадуц|vaduz|лихтенштейн/i.test(hay)) return 'li';
  if (/ортизеи|доббьяко|доломит|итал/i.test(hay)) return 'it';
  if (/\bbud\b|будапешт|budapest|legenda|danube|венгр/i.test(hay)) return 'hu';
  if (/aqua\s*dome|ленгенфельд|зальцбург|salzburg|вена|вене|wien|vienna|\bkhm\b|öbb|австр/i.test(hay)) return 'at';
  return prefTrip === 'istanbul' ? 'tr' : 'fr';
}

export function getWalletFilterItems(pendingBkHtml = '', tripId = null) {
  if (!_unlocked || !_data) return [];
  const items = filterItemsForTrip(_data.items, tripId);
  const stays = filterStaysForTrip(_data.stays, tripId);
  const passengers = Array.isArray(_data.passengers) ? _data.passengers : [];

  const counts = {
    all: items.length + stays.length,
    flight: items.filter(it => it && it.cat === 'flight').length,
    transit: items.filter(it => it && it.cat === 'train').length,
    stays: stays.length,
    tickets: items.filter(it => it && (it.cat === 'ticket' || it.cat === 'tour')).length,
    passports: passengers.length,
    pending: countPendingRows(pendingBkHtml)
  };

  const out = [];
  for (const f of WALLET_FILTERS) {
    const cnt = counts[f.id] || 0;
    if (f.id !== 'all' && cnt <= 0) continue;
    out.push({ id: f.id, label: f.label, icon: f.icon, count: cnt, active: false });
  }

  if (!out.some(x => x.id === _walletFilter)) {
    _walletFilter = 'all';
  }
  for (const x of out) {
    x.active = x.id === _walletFilter;
  }
  return out;
}

function getTodayIso() {
  const nowMs = getNowMs();
  const off = S.TRIP && Number.isFinite(S.TRIP.tzOffset) ? S.TRIP.tzOffset : 1;
  const d = new Date(nowMs + off * 36e5);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function itemIconKey(item) {
  if (!item) return 'tkt';
  if (item.cat === 'flight') return 'pln';
  if (item.cat === 'train') return /sixt|авто/i.test(item.title || '') ? 'car' : 'trn';
  if (item.cat === 'tour') return 'usr';
  return 'tkt';
}

function hasViewerContent(item) {
  if (!item) return false;
  return Boolean(
    (Array.isArray(item.pages) && item.pages.length) ||
      (Array.isArray(item.qrs) && item.qrs.length) ||
      (Array.isArray(item.details) && item.details.length)
  );
}

function pickNearestEvent() {
  if (!_data) return null;
  const items = Array.isArray(_data.items) ? _data.items : [];
  const stays = Array.isArray(_data.stays) ? _data.stays : [];
  const events = [];
  for (const it of items) {
    if (it && it.sortDate) events.push({ kind: 'item', sortDate: it.sortDate, prio: 0, obj: it });
  }
  for (const st of stays) {
    if (st && st.sortDate) events.push({ kind: 'stay', sortDate: st.sortDate, prio: 1, obj: st });
  }
  if (!events.length) return null;
  events.sort((a, b) => a.sortDate.localeCompare(b.sortDate) || a.prio - b.prio);
  const todayIso = getTodayIso();
  return events.find(ev => ev.sortDate >= todayIso) || events[0];
}

function renderCodeChip(codeObj) {
  if (!codeObj || !codeObj.value) return '';
  const lbl = codeObj.label ? `<small>${escH(codeObj.label)}</small>` : '';
  return (
    `<button type="button" class="vw-code" data-vault-copy="${escAttr(codeObj.value)}" aria-label="Скопировать ${escAttr(codeObj.label || 'код')}: ${escAttr(codeObj.value)}">` +
    `${lbl}<code>${escH(codeObj.value)}</code>` +
    `<span class="vw-cp-ic">${vIco('copy', '')}</span>` +
    `<span class="vw-cp-ok">${svgI('ok', '')}</span>` +
    `</button>`
  );
}

function renderNearestCard() {
  const nearest = pickNearestEvent();
  if (!nearest) return '';

  if (nearest.kind === 'item') {
    const it = nearest.obj;
    const hasQr = Array.isArray(it.qrs) && it.qrs.length > 0;
    const hasPages = Array.isArray(it.pages) && it.pages.length > 0;
    const canOpen = hasViewerContent(it);
    const ctaLabel = hasQr ? 'QR и билет' : hasPages ? 'Открыть билет' : 'Открыть';
    const ctaIco = hasQr ? vIco('qr', '') : hasPages ? vIco('doc', '') : svgI('tkt', '');
    const dt = [it.date, it.time].filter(Boolean).join(' · ');
    const codeHtml = it.primaryCode ? renderCodeChip(it.primaryCode) : '';
    const openBtn = canOpen
      ? `<button type="button" class="btn btn-primary vw-next-btn" data-vault-open="${escAttr(it.id)}">${ctaIco}<span>${ctaLabel}</span></button>`
      : it.url
        ? `<a class="btn btn-primary vw-next-btn" href="${escAttr(it.url)}" target="_blank" rel="noopener">${svgI('lnk', '')}<span>Открыть</span></a>`
        : '';
    const footHtml = codeHtml || openBtn ? `<div class="vw-bd vw-next-foot">${codeHtml}${openBtn}</div>` : '';

    const cc = resolveItemCountry(it);
    return (
      `<article class="vw-card vw-next${canOpen ? ' is-openable' : ''}" data-ctry="${escAttr(cc)}"${canOpen ? ` data-vault-open-card="${escAttr(it.id)}"` : ''}>` +
      `<div class="vw-hero">` +
      `<div class="vw-htop vw-next-htop">` +
      `<div class="vw-ico">${vIco('clock', '')}</div>` +
      `<div class="vw-htxt">` +
      `<div class="vw-next-eyebrow">Ближайшее событие</div>` +
      `<h4>${escH(it.title)}</h4>` +
      (it.sub ? `<small>${escH(it.sub)}</small>` : '') +
      `</div>` +
      (dt ? `<span class="vw-dt-pill">${escH(dt)}</span>` : '') +
      `</div>` +
      `</div>` +
      footHtml +
      `</article>`
    );
  }

  const st = nearest.obj;
  const prov = st.provider || 'Бронь';
  const urlBtn = st.url
    ? `<a class="btn btn-primary vw-next-btn" href="${escAttr(st.url)}" target="_blank" rel="noopener">${svgI('lnk', '')}<span>${escH(prov)}</span></a>`
    : '';
  const codeHtml = st.code ? renderCodeChip({ label: st.codeLabel || 'Код', value: st.code }) : '';
  const footHtml = codeHtml || urlBtn ? `<div class="vw-bd vw-next-foot">${codeHtml}${urlBtn}</div>` : '';
  const cc = resolveStayCountry(st);
  return (
    `<article class="vw-card vw-next" data-ctry="${escAttr(cc)}">` +
    `<div class="vw-hero">` +
    `<div class="vw-htop vw-next-htop">` +
    `<div class="vw-ico">${vIco('clock', '')}</div>` +
    `<div class="vw-htxt">` +
    `<div class="vw-next-eyebrow">Ближайшее событие</div>` +
    `<h4>${escH(st.name)}</h4>` +
    (st.city ? `<small>${escH(st.city)}</small>` : '') +
    `</div>` +
    (st.dates ? `<span class="vw-dt-pill">${escH(st.dates)}</span>` : '') +
    `</div>` +
    `</div>` +
    footHtml +
    `</article>`
  );
}

function renderItemCard(it) {
  const hasQr = Array.isArray(it.qrs) && it.qrs.length > 0;
  const hasPages = Array.isArray(it.pages) && it.pages.length > 0;
  const canOpen = hasViewerContent(it);
  const dt = [it.date, it.time].filter(Boolean).join(' · ');

  const badgeTxt = String(it.badge || '').trim();
  const isMutedBadge = /ожидается|в плане|не\s+оплач/i.test(badgeTxt);
  const isOkBadge = Boolean(
    badgeTxt &&
      !isMutedBadge &&
      (hasQr || hasPages || /оплач|подтвержд|готов|билет|qr|pdf|ok|✓/i.test(badgeTxt))
  );
  const statusPillHtml = badgeTxt
    ? `<span class="vw-pill-st${isOkBadge ? ' is-ok' : isMutedBadge ? ' is-muted' : ''}">${escH(badgeTxt)}</span>`
    : '';

  const dockBtns = [];
  if (it.url) {
    const extLbl = /tripster/i.test(it.url) ? 'Открыть на Tripster' : 'Открыть ссылку';
    dockBtns.push(
      `<a class="pl-dk${canOpen ? '' : ' is-pri'}" href="${escAttr(it.url)}" target="_blank" rel="noopener" title="${escAttr(extLbl)}" aria-label="${escAttr(extLbl)}">${svgI('lnk', '')}</a>`
    );
  }
  if (canOpen) {
    const openLbl = hasQr ? 'QR и билет' : hasPages ? 'Открыть билет' : 'Детали брони';
    const openIco = hasQr ? vIco('qr', '') : hasPages ? vIco('doc', '') : svgI('tkt', '');
    dockBtns.push(
      `<button type="button" class="pl-dk is-pri" data-vault-open="${escAttr(it.id)}" title="${escAttr(openLbl)}" aria-label="${escAttr(openLbl)}">${openIco}</button>`
    );
  }
  const dockHtml = dockBtns.length ? `<span class="pl-dock vw-dock">${dockBtns.join('')}</span>` : '';
  const hmetaHtml = statusPillHtml || dockHtml ? `<div class="vw-hmeta">${statusPillHtml}${dockHtml}</div>` : '';

  const subTrim = String(it.sub || '').trim();
  const titleLow = String(it.title || '').trim().toLowerCase();
  const subDistinct =
    subTrim && subTrim.toLowerCase() !== titleLow && subTrim.toLowerCase() !== dt.toLowerCase();
  const subHtml = subDistinct ? `<div class="vw-sub">${escH(subTrim)}</div>` : '';

  const warnTone = it.warnTone === 'warn' ? 'tone-warn' : 'tone-ok';
  const warnHtml = it.warn ? `<div class="vw-warn ${warnTone}">${escH(it.warn)}</div>` : '';
  const codes = Array.isArray(it.codes) && it.codes.length ? it.codes : it.primaryCode ? [it.primaryCode] : [];
  const codesHtml = codes.length ? `<div class="vw-codes">${codes.map(renderCodeChip).join('')}</div>` : '';
  const bdInner = subHtml + warnHtml + codesHtml;
  const bdHtml = bdInner ? `<div class="vw-bd">${bdInner}</div>` : '';

  const cc = resolveItemCountry(it);
  return (
    `<article class="vw-card${canOpen ? ' is-openable' : ''}" data-ctry="${escAttr(cc)}" data-item-id="${escAttr(it.id)}"${canOpen ? ` data-vault-open-card="${escAttr(it.id)}"` : ''}>` +
    `<div class="vw-hero">` +
    `<div class="vw-htop">` +
    `<div class="vw-ico">${svgI(itemIconKey(it), '')}</div>` +
    `<div class="vw-htxt">` +
    `<h4>${escH(it.title)}</h4>` +
    (dt ? `<small>${escH(dt)}</small>` : '') +
    `</div>` +
    `</div>` +
    hmetaHtml +
    `</div>` +
    bdHtml +
    `</article>`
  );
}

function nightWord(n) {
  const m = Number(n) % 10;
  const m100 = Number(n) % 100;
  if (m === 1 && m100 !== 11) return 'ночь';
  if (m >= 2 && m <= 4 && (m100 < 12 || m100 > 14)) return 'ночи';
  return 'ночей';
}

function renderStayCard(st) {
  const nightsStr = st.nights ? ` · ${st.nights} ${nightWord(st.nights)}` : '';
  const prov = st.provider || 'Бронь';
  const provBtnLabel = /airbnb/i.test(prov)
    ? 'Открыть на Airbnb'
    : /booking/i.test(prov)
      ? 'Открыть на Booking'
      : `Открыть (${prov})`;
  const staySub = [st.city, st.dates ? `${st.dates}${nightsStr}` : ''].filter(Boolean).join(' · ');

  const dockBtns = [];
  if (st.phone) {
    dockBtns.push(
      `<a class="pl-dk" href="tel:${escAttr(st.phone)}" title="Позвонить" aria-label="Позвонить">${vIco('phone', '')}</a>`
    );
  }
  if (st.url) {
    dockBtns.push(
      `<a class="pl-dk is-pri" href="${escAttr(st.url)}" target="_blank" rel="noopener" title="${escAttr(provBtnLabel)}" aria-label="${escAttr(provBtnLabel)}">${svgI('lnk', '')}</a>`
    );
  }
  const dockHtml = dockBtns.length ? `<span class="pl-dock vw-dock">${dockBtns.join('')}</span>` : '';

  const rows = [];
  if (st.code) {
    rows.push(
      `<div class="vw-tbl-row">` +
        `<span class="vw-tbl-lbl">${escH(st.codeLabel || 'Код')}</span>` +
        `<div class="vw-tbl-val">${renderCodeChip({ value: st.code })}</div>` +
        `</div>`
    );
  }
  if (st.address) {
    rows.push(
      `<div class="vw-tbl-row">` +
        `<span class="vw-tbl-lbl">Адрес</span>` +
        `<div class="vw-tbl-val">` +
        `<button type="button" class="vw-copy-inline" data-vault-copy="${escAttr(st.address)}" aria-label="Скопировать адрес">` +
        `<span>${escH(st.address)}</span>` +
        `<span class="vw-cp-ic">${vIco('copy', '')}</span><span class="vw-cp-ok">${svgI('ok', '')}</span>` +
        `</button>` +
        `</div>` +
        `</div>`
    );
  }
  if (st.checkin) {
    rows.push(
      `<div class="vw-tbl-row"><span class="vw-tbl-lbl">Заезд</span><div class="vw-tbl-val">${escH(st.checkin)}</div></div>`
    );
  }
  if (st.checkout) {
    rows.push(
      `<div class="vw-tbl-row"><span class="vw-tbl-lbl">Выезд</span><div class="vw-tbl-val">${escH(st.checkout)}</div></div>`
    );
  }
  if (st.host) {
    rows.push(
      `<div class="vw-tbl-row"><span class="vw-tbl-lbl">Контакты</span><div class="vw-tbl-val">${linkifySafe(st.host)}</div></div>`
    );
  }

  const tblHtml = rows.length ? `<div class="vw-tbl">${rows.join('')}</div>` : '';
  const noteHtml = st.note ? `<div class="vw-note">${escH(st.note)}</div>` : '';
  const bdInner = tblHtml + noteHtml;
  const bdHtml = bdInner ? `<div class="vw-bd">${bdInner}</div>` : '';

  const cc = resolveStayCountry(st);
  return (
    `<article class="vw-card vw-stay" data-ctry="${escAttr(cc)}" data-stay-id="${escAttr(st.id || '')}">` +
    `<div class="vw-hero">` +
    `<div class="vw-htop">` +
    `<div class="vw-ico">${svgI('bed', '')}</div>` +
    `<div class="vw-htxt">` +
    `<h4>${escH(st.name || '')}</h4>` +
    (staySub ? `<small>${escH(staySub)}</small>` : '') +
    `</div>` +
    `</div>` +
    `<div class="vw-hmeta"><span class="vw-pill-st is-ok">${escH(prov)}</span>${dockHtml}</div>` +
    `</div>` +
    bdHtml +
    `</article>`
  );
}

function renderPassportsView(tripId = null) {
  const pax = Array.isArray(_data && _data.passengers) ? _data.passengers : [];
  if (!pax.length) return '<div class="vw-empty">Данные пассажиров не добавлены</div>';

  const cards = pax
    .map(p => {
      const chips = [];
      if (p.passport) chips.push({ label: 'Паспорт', value: p.passport });
      if (p.dob) chips.push({ label: 'Дата рожд.', value: p.dob });
      if (p.name) chips.push({ label: 'Латиница', value: p.name });
      if (p.loyalty) {
        const colonIdx = p.loyalty.indexOf(':');
        if (colonIdx > 0) {
          const lLbl = p.loyalty.slice(0, colonIdx).trim();
          const lVal = p.loyalty.slice(colonIdx + 1).trim();
          const numMatch = /\b\d{6,}\b/.exec(lVal);
          chips.push({ label: lLbl, value: numMatch ? numMatch[0] : lVal, display: lVal });
        } else {
          chips.push({ label: 'Лояльность', value: p.loyalty });
        }
      }

      const isOdd = chips.length % 2 === 1;
      const chipsHtml = chips
        .map((c, idx) => {
          const disp = c.display || c.value;
          const spanCls = isOdd && idx === chips.length - 1 ? ' vw-pass-span' : '';
          return (
            `<button type="button" class="vw-pass-field${spanCls}" data-vault-copy="${escAttr(c.value)}" aria-label="Скопировать ${escAttr(c.label)}">` +
            `<span class="vw-pf-lbl">${escH(c.label)}</span>` +
            `<span class="vw-pf-val"><code>${escH(disp)}</code><span class="vw-cp-ic">${vIco('copy', '')}</span><span class="vw-cp-ok">${svgI('ok', '')}</span></span>` +
            `</button>`
          );
        })
        .join('');

      return (
        `<article class="vw-card vw-pass">` +
        `<div class="vw-hero">` +
        `<div class="vw-htop">` +
        `<div class="vw-ico">${svgI('idc', '')}</div>` +
        `<div class="vw-htxt">` +
        `<h4>${escH(p.ru || p.name || '')}</h4>` +
        (p.name && p.ru ? `<small>${escH(p.name)}</small>` : '') +
        `</div>` +
        `</div>` +
        `</div>` +
        `<div class="vw-bd">` +
        `<div class="vw-pass-grid">${chipsHtml}</div>` +
        (p.note ? `<div class="vw-note vw-bag-note">${vIco('bag', '')}<span>${escH(p.note)}</span></div>` : '') +
        `</div>` +
        `</article>`
      );
    })
    .join('');

  // Compact baggage summary for the active trip's flights (fallback to all flights)
  const tripFlights = filterItemsForTrip(_data.items, tripId).filter(it => it && it.cat === 'flight');
  const flights = tripFlights.length ? tripFlights : (_data.items || []).filter(it => it && it.cat === 'flight');
  const bagRows = flights
    .map(fl => {
      const bagDetail = (fl.details || []).find(d => Array.isArray(d) && /багаж/i.test(d[0]));
      const txt = bagDetail ? bagDetail[1] : fl.warn || '';
      if (!txt) return '';
      return `<div class="vw-tbl-row"><span class="vw-tbl-lbl">${escH(fl.chip || fl.title)}</span><div class="vw-tbl-val">${escH(txt)}</div></div>`;
    })
    .filter(Boolean)
    .join('');

  const bagCard = bagRows
    ? `<article class="vw-card vw-bag-sum">` +
      `<div class="vw-hero"><div class="vw-htop"><div class="vw-ico">${vIco('bag', '')}</div><div class="vw-htxt"><h4>Сводка по багажу</h4><small>Нормы провоза по перелётам</small></div></div></div>` +
      `<div class="vw-bd"><div class="vw-tbl">${bagRows}</div></div>` +
      `</article>`
    : '';

  return cards + bagCard;
}

function renderWalletBody(filter, pendingBkHtml, tripId = null) {
  if (!_data) return '';
  const items = filterItemsForTrip(_data.items, tripId);
  const stays = filterStaysForTrip(_data.stays, tripId);

  if (filter === 'pending') {
    return pendingBkHtml || '<div class="vw-empty">Список запланированных броней пуст</div>';
  }
  if (filter === 'passports') {
    return renderPassportsView(tripId);
  }
  if (filter === 'stays') {
    return stays.length ? stays.map(renderStayCard).join('') : '<div class="vw-empty">Нет подтверждённого жилья</div>';
  }
  if (filter === 'flight') {
    const fl = items.filter(it => it.cat === 'flight');
    return fl.length ? fl.map(renderItemCard).join('') : '<div class="vw-empty">Нет перелётов</div>';
  }
  if (filter === 'transit') {
    const tr = items.filter(it => it.cat === 'train');
    return tr.length ? tr.map(renderItemCard).join('') : '<div class="vw-empty">Нет поездов и аренды авто</div>';
  }
  if (filter === 'tickets') {
    const tk = items.filter(it => it.cat === 'ticket' || it.cat === 'tour');
    return tk.length ? tk.map(renderItemCard).join('') : '<div class="vw-empty">Нет билетов и экскурсий</div>';
  }

  // 'all'
  let html = renderNearestCard();
  if (items.length) {
    html += `<div class="vw-sec-hd">Билеты, рейсы и транспорт</div>` + items.map(renderItemCard).join('');
  }
  if (stays.length) {
    html += `<div class="vw-sec-hd">Жильё</div>` + stays.map(renderStayCard).join('');
  }
  return html;
}

export function applyWalletFilter(rootEl, filterId, pendingBkHtml = '') {
  if (!_unlocked || !_data) return 'all';
  const vw =
    rootEl && rootEl.classList && rootEl.classList.contains('vw-root')
      ? rootEl
      : rootEl && typeof rootEl.querySelector === 'function'
        ? rootEl.querySelector('.vw-root')
        : null;
  const bodyEl =
    rootEl && rootEl.classList && rootEl.classList.contains('vw-body')
      ? rootEl
      : (vw && vw.querySelector('.vw-body')) ||
        (rootEl && typeof rootEl.querySelector === 'function' ? rootEl.querySelector('.vw-body') : null);
  const pendingStr = extractPendingHtml(pendingBkHtml) || (vw && vw._pendingBkHtml) || '';
  const tid = (vw && vw.dataset && vw.dataset.tripId) || resolveWalletTripId();
  const available = getWalletFilterItems(pendingStr, tid);
  const next = available.some(f => f.id === filterId) ? filterId : 'all';
  _walletFilter = next;

  const pillsEl = vw ? vw.querySelector('.vw-pills') : null;
  if (pillsEl) {
    pillsEl.querySelectorAll('[data-vw-filter]').forEach(btn => {
      const on = btn.dataset.vwFilter === next;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  if (bodyEl) {
    bodyEl.innerHTML = renderWalletBody(_walletFilter, pendingStr, tid);
  }
  return _walletFilter;
}

export function renderWalletHtml(pendingBkHtmlOrOpts = '', initialFilter = null) {
  if (!_unlocked || !_data) {
    const args = normalizeWalletArgs(pendingBkHtmlOrOpts, initialFilter);
    return args.pendingBkHtml;
  }
  const args = normalizeWalletArgs(pendingBkHtmlOrOpts, initialFilter);
  if (args.activeTab && WALLET_FILTERS.some(f => f.id === args.activeTab)) {
    _walletFilter = args.activeTab;
  }

  const tid = resolveWalletTripId(args.tripId);
  const filterItems = getWalletFilterItems(args.pendingBkHtml, tid);
  const pillsHtml = args.externalFilters
    ? ''
    : `<div class="vw-pills" role="tablist" aria-label="Разделы кошелька">${filterItems
        .map(
          f =>
            `<button type="button" class="vw-pill${f.active ? ' on' : ''}" data-vw-filter="${f.id}" aria-pressed="${f.active ? 'true' : 'false'}">${escH(f.label)}</button>`
        )
        .join('')}</div>`;

  return (
    `<div class="vw-root${args.externalFilters ? ' vw-ext-flt' : ''}"${tid ? ` data-trip-id="${escAttr(tid)}"` : ''}>` +
    pillsHtml +
    `<div class="vw-body">${renderWalletBody(_walletFilter, args.pendingBkHtml, tid)}</div>` +
    `</div>`
  );
}

function flashCopied(btn) {
  if (!btn) return;
  btn.classList.add('copied');
  clearTimeout(btn._cpTimer);
  btn._cpTimer = setTimeout(() => {
    btn.classList.remove('copied');
  }, 1500);
}

export function bindWalletEvents(rootEl, pendingBkHtmlOrOpts = '') {
  if (!rootEl || !_unlocked || !_data) return;
  const vw = rootEl.querySelector('.vw-root');
  if (!vw) return;

  const args = normalizeWalletArgs(pendingBkHtmlOrOpts);
  vw._pendingBkHtml = args.pendingBkHtml;
  if (vw.dataset.vwBound === '1') return;
  vw.dataset.vwBound = '1';

  const pillsEl = vw.querySelector('.vw-pills');

  // Keep horizontal scrolling on filter pills from triggering #sbody tab swipe
  if (pillsEl) {
    const stopTouch = e => e.stopPropagation();
    pillsEl.addEventListener('touchstart', stopTouch, { passive: true });
    pillsEl.addEventListener('touchmove', stopTouch, { passive: true });
    pillsEl.addEventListener('touchend', stopTouch, { passive: true });
  }

  vw.addEventListener('click', e => {
    const filterBtn = e.target.closest('[data-vw-filter]');
    if (filterBtn) {
      e.stopPropagation();
      const next = filterBtn.dataset.vwFilter;
      if (!next || next === _walletFilter) return;
      applyWalletFilter(vw, next, vw._pendingBkHtml);
      return;
    }

    const openBtn = e.target.closest('[data-vault-open]');
    if (openBtn) {
      e.stopPropagation();
      openTicketViewer(openBtn.dataset.vaultOpen);
      return;
    }

    const copyBtn = e.target.closest('[data-vault-copy]');
    if (copyBtn) {
      e.stopPropagation();
      const val = copyBtn.dataset.vaultCopy;
      if (val) {
        copyText(val);
        flashCopied(copyBtn);
      }
      return;
    }

    if (!e.target.closest('a, button, [data-vault-copy]')) {
      const card = e.target.closest('[data-vault-open-card]');
      if (card && card.dataset.vaultOpenCard) {
        e.stopPropagation();
        openTicketViewer(card.dataset.vaultOpenCard);
      }
    }
  });
}

// ─── Fullscreen Ticket / QR & PDF Page Viewer (#vaultViewer) ──────────────────

const ZOOM_LEVELS = [1, 1.5, 2.2];

function syncBodyVaultOpen() {
  document.body.classList.toggle('vault-open', _viewerOpen || _modalOpen);
}

function setViewerFullscreen(on) {
  const next = Boolean(on);
  if (_viewerState) _viewerState.fs = next;
  const el = $('#vaultViewer');
  if (!el) return;
  el.classList.toggle('vv-fs', next);
  const fsBtn = el.querySelector('[data-vv-fs]');
  if (fsBtn) {
    fsBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
    fsBtn.setAttribute('aria-label', next ? 'Свернуть из полного экрана' : 'На весь экран');
    fsBtn.setAttribute('title', next ? 'Свернуть' : 'На весь экран');
    fsBtn.innerHTML = vIco(next ? 'min' : 'fit', '');
  }
}

function ensureViewerEl() {
  let el = $('#vaultViewer');
  if (el) return el;

  el = document.createElement('div');
  el.id = 'vaultViewer';
  el.className = 'vv-overlay';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'vvTitle');
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML =
    `<div class="vv-panel">` +
    `<div class="vv-hd">` +
    `<button type="button" class="vv-back" id="vvClose" aria-label="Закрыть">` +
    `<span class="vv-ic-mob">${vIco('back', '')}</span>` +
    `<span class="vv-ic-desk">${svgI('x', '')}</span>` +
    `</button>` +
    `<div class="vv-hdt"><h3 id="vvTitle"></h3><div class="vv-sub" id="vvSub"></div></div>` +
    `<div class="pl-dock vv-hd-dock" id="vvExtDock" hidden>` +
    `<a class="pl-dk vv-ext" id="vvExt" target="_blank" rel="noopener" hidden title="Открыть ссылку" aria-label="Открыть ссылку">${svgI('lnk', '')}</a>` +
    `</div>` +
    `</div>` +
    `<div class="vv-tabs" id="vvTabs" hidden></div>` +
    `<div class="vv-body" id="vvBody"></div>` +
    `</div>`;

  document.body.appendChild(el);

  el.querySelector('#vvClose').addEventListener('click', () => closeTicketViewer());

  el.addEventListener('click', e => {
    if (e.target === el) {
      closeTicketViewer();
      return;
    }

    const tabBtn = e.target.closest('[data-vv-tab]');
    if (tabBtn && _viewerState) {
      const t = tabBtn.dataset.vvTab;
      if (t && t !== _viewerState.tab) {
        if (t !== 'pages' && _viewerState.fs) setViewerFullscreen(false);
        _viewerState.tab = t;
        renderViewerContent();
      }
      return;
    }

    const fsBtn = e.target.closest('[data-vv-fs]');
    if (fsBtn && _viewerState) {
      setViewerFullscreen(!_viewerState.fs);
      return;
    }

    const qrSw = e.target.closest('[data-vv-qr]');
    if (qrSw && _viewerState) {
      const idx = Number(qrSw.dataset.vvQr);
      if (Number.isFinite(idx) && idx !== _viewerState.qrIdx) {
        _viewerState.qrIdx = idx;
        renderViewerContent();
      }
      return;
    }

    const pageBtn = e.target.closest('[data-vv-page]');
    if (pageBtn && _viewerState) {
      const total = (_viewerState.item.pages || []).length;
      let next = _viewerState.pageIdx;
      const v = pageBtn.dataset.vvPage;
      if (v === 'prev') next = Math.max(0, next - 1);
      else if (v === 'next') next = Math.min(total - 1, next + 1);
      else next = Math.max(0, Math.min(total - 1, Number(v)));
      if (next !== _viewerState.pageIdx) {
        _viewerState.pageIdx = next;
        _viewerState.zoom = 1;
        renderViewerContent();
      }
      return;
    }

    const zoomBtn = e.target.closest('[data-vv-zoom]');
    if (zoomBtn && _viewerState) {
      const z = Number(zoomBtn.dataset.vvZoom);
      if (Number.isFinite(z)) applyPdfZoom(z);
      return;
    }

    const retryBtn = e.target.closest('[data-vv-retry]');
    if (retryBtn && _viewerState) {
      renderViewerContent();
      return;
    }

    const copyBtn = e.target.closest('[data-vault-copy]');
    if (copyBtn) {
      const val = copyBtn.dataset.vaultCopy;
      if (val) {
        copyText(val);
        flashCopied(copyBtn);
      }
    }
  });

  // Keyboard navigation while viewer is open (Left/Right page flip in PDF mode)
  document.addEventListener('keydown', e => {
    if (!_viewerOpen || !_viewerState) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (_viewerState.tab === 'pages') {
      const total = (_viewerState.item.pages || []).length;
      if (total > 1) {
        if (e.key === 'ArrowRight' && _viewerState.pageIdx < total - 1) {
          e.preventDefault();
          _viewerState.pageIdx++;
          _viewerState.zoom = 1;
          renderViewerContent();
        } else if (e.key === 'ArrowLeft' && _viewerState.pageIdx > 0) {
          e.preventDefault();
          _viewerState.pageIdx--;
          _viewerState.zoom = 1;
          renderViewerContent();
        }
      }
    }
  });

  return el;
}

function applyPdfZoom(nextZoom, focalClientX = null, focalClientY = null) {
  if (!_viewerState) return;
  const el = $('#vaultViewer');
  if (!el) return;
  const stage = el.querySelector('.vv-pdf-stage');
  const box = el.querySelector('.vv-pdf-box');
  const prevZoom = _viewerState.zoom || 1;
  _viewerState.zoom = nextZoom;

  el.querySelectorAll('[data-vv-zoom]').forEach(b => {
    const on = Number(b.dataset.vvZoom) === nextZoom;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });

  if (!stage || !box) return;

  // Compute focus ratio before updating width so zoomed view stays centered on tap point
  const rect = stage.getBoundingClientRect();
  const cx = focalClientX != null ? focalClientX - rect.left : rect.width / 2;
  const cy = focalClientY != null ? focalClientY - rect.top : rect.height / 2;
  const prevW = box.offsetWidth || stage.clientWidth;
  const prevH = box.offsetHeight || stage.clientHeight;
  const relX = prevW > 0 ? (stage.scrollLeft + cx) / prevW : 0.5;
  const relY = prevH > 0 ? (stage.scrollTop + cy) / prevH : 0.5;

  box.style.setProperty('--vv-zoom', String(nextZoom));
  stage.classList.toggle('zoomed', nextZoom > 1);

  if (nextZoom > 1) {
    requestAnimationFrame(() => {
      const newW = box.offsetWidth;
      const newH = box.offsetHeight;
      stage.scrollLeft = Math.max(0, relX * newW - cx);
      stage.scrollTop = Math.max(0, relY * newH - cy);
    });
  } else if (prevZoom > 1) {
    stage.scrollLeft = 0;
    stage.scrollTop = 0;
  }
}

function bindPdfStageInteractions(stage) {
  if (!stage) return;

  // Double-tap on touch to toggle 1x <-> 1.5x zoom at tap coordinates
  let lastTapT = 0;
  let lastTapX = 0;
  let lastTapY = 0;
  stage.addEventListener(
    'touchend',
    e => {
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      const t = e.changedTouches[0];
      const now = Date.now();
      const dt = now - lastTapT;
      const dist = Math.hypot(t.clientX - lastTapX, t.clientY - lastTapY);
      if (dt > 0 && dt < 300 && dist < 30) {
        lastTapT = 0;
        const nextZ = _viewerState && _viewerState.zoom > 1 ? 1 : 1.5;
        applyPdfZoom(nextZ, t.clientX, t.clientY);
      } else {
        lastTapT = now;
        lastTapX = t.clientX;
        lastTapY = t.clientY;
      }
    },
    { passive: true }
  );

  // Double-click on mouse
  stage.addEventListener('dblclick', e => {
    const nextZ = _viewerState && _viewerState.zoom > 1 ? 1 : 1.5;
    applyPdfZoom(nextZ, e.clientX, e.clientY);
  });

  // Mouse drag-to-pan when zoomed on desktop
  let dragging = false;
  let sx = 0;
  let sy = 0;
  let sl = 0;
  let st = 0;
  stage.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || !_viewerState || _viewerState.zoom <= 1) return;
    dragging = true;
    sx = e.clientX;
    sy = e.clientY;
    sl = stage.scrollLeft;
    st = stage.scrollTop;
    stage.classList.add('panning');
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', e => {
    if (!dragging) return;
    stage.scrollLeft = sl - (e.clientX - sx);
    stage.scrollTop = st - (e.clientY - sy);
  });
  const endPan = () => {
    if (!dragging) return;
    dragging = false;
    stage.classList.remove('panning');
  };
  stage.addEventListener('pointerup', endPan);
  stage.addEventListener('pointercancel', endPan);
}

function getViewerItemParts(item) {
  const qrs = Array.isArray(item.qrs) ? item.qrs : [];
  const pages = Array.isArray(item.pages) ? item.pages : [];
  const codes = Array.isArray(item.codes) && item.codes.length ? item.codes : item.primaryCode ? [item.primaryCode] : [];
  const details = Array.isArray(item.details)
    ? item.details.filter(d => Array.isArray(d) && d[0] && d[1])
    : [];
  const hasQrs = qrs.length > 0;
  const hasInfo = Boolean(item.warn || codes.length || details.length || item.url || (!hasQrs && pages.length));
  return { qrs, pages, codes, details, hasQrs, hasInfo };
}

function renderQrDetailsPane(item, qrIdx, token) {
  const { qrs, pages, codes, details, hasQrs, hasInfo } = getViewerItemParts(item);
  const safeQrIdx = hasQrs ? Math.max(0, Math.min(qrs.length - 1, qrIdx)) : 0;

  let qrHtml = '';
  if (hasQrs) {
    const curQr = qrs[safeQrIdx];
    const switcher =
      qrs.length > 1
        ? `<div class="vv-qr-sw">${qrs
            .map(
              (q, i) =>
                `<button type="button" class="vv-qr-pill${i === safeQrIdx ? ' on' : ''}" data-vv-qr="${i}">${escH(q.label || `Билет ${i + 1}`)}</button>`
            )
            .join('')}</div>`
        : '';

    const qrCodeBtn = curQr.code
      ? `<button type="button" class="vv-qr-code" data-vault-copy="${escAttr(curQr.code)}" aria-label="Скопировать код">` +
        `<span class="vv-qr-clbl">${escH(curQr.codeLabel || 'Код')}</span>` +
        `<code>${escH(curQr.code)}</code>` +
        `<span class="vw-cp-ic">${vIco('copy', '')}</span>` +
        `<span class="vw-cp-ok">${svgI('ok', '')}</span>` +
        `</button>`
      : '';

    qrHtml =
      switcher +
      `<div class="vv-qr-card">` +
      `<div class="vv-qr-label">${escH(curQr.label || item.title)}</div>` +
      `<div class="vv-qr-frame" id="vvQrFrame"><div class="vv-skel" aria-label="Расшифровка QR…"></div></div>` +
      qrCodeBtn +
      `</div>`;
  }

  let infoHtml = '';
  if (item.warn) {
    const tone = item.warnTone === 'warn' ? 'tone-warn' : 'tone-ok';
    infoHtml += `<div class="vw-warn ${tone} vv-warn">${escH(item.warn)}</div>`;
  }

  if (codes.length) {
    infoHtml += `<div class="vv-sec"><div class="vv-sec-t">Коды и номера</div><div class="vw-codes">${codes.map(renderCodeChip).join('')}</div></div>`;
  }

  if (!hasQrs && pages.length) {
    infoHtml += `<button type="button" class="btn btn-primary vv-jump-pdf" data-vv-tab="pages">${vIco('doc', '')}<span>Открыть страницы PDF (${pages.length})</span></button>`;
  }

  if (details.length) {
    infoHtml +=
      `<div class="vv-sec"><div class="vv-sec-t">Детали</div><div class="vv-det-card">` +
      details
        .map(d => `<div class="vv-det-row"><span>${escH(d[0])}</span><div>${linkifySafe(d[1])}</div></div>`)
        .join('') +
      `</div></div>`;
  }

  if (item.url) {
    const extLbl = /tripster/i.test(item.url) ? 'Открыть бронь на Tripster' : 'Открыть ссылку';
    infoHtml += `<a class="btn btn-secondary vv-url-btn" href="${escAttr(item.url)}" target="_blank" rel="noopener">${svgI('lnk', '')}<span>${extLbl}</span></a>`;
  }

  const innerHtml =
    hasQrs && hasInfo
      ? `<div class="vv-inner vv-split"><div class="vv-qr-col">${qrHtml}</div><div class="vv-info-col">${infoHtml}</div></div>`
      : `<div class="vv-inner">${qrHtml}${infoHtml}</div>`;
  const html = `<div class="vv-scroll">${innerHtml}</div>`;

  // Async decrypt QR image into #vvQrFrame after DOM insert
  const loadQr = () => {
    if (!hasQrs) return;
    const curQr = qrs[safeQrIdx];
    const frame = $('#vvQrFrame');
    if (!frame || !curQr || !curQr.f) return;

    decryptAssetUrl(curQr.f, curQr.mime || 'image/png')
      .then(url => {
        if (token !== _viewerToken || !_viewerOpen) return;
        const img = document.createElement('img');
        img.className = 'vv-qr-img';
        img.src = url;
        img.alt = curQr.label || 'QR-код билета';
        img.decoding = 'async';
        frame.innerHTML = '';
        frame.appendChild(img);
      })
      .catch(() => {
        if (token !== _viewerToken || !_viewerOpen) return;
        frame.innerHTML = `<div class="vv-err-box"><span>Не удалось расшифровать QR</span><button type="button" class="btn btn-secondary" data-vv-retry="1">Повторить</button></div>`;
      });

    // Warm up other QR codes for instant passenger switching
    qrs.forEach((q, idx) => {
      if (idx !== safeQrIdx && q && q.f && !_blobUrlCache.has(q.f)) {
        decryptAssetUrl(q.f, q.mime || 'image/png').catch(() => {});
      }
    });
  };

  return { html, afterMount: loadQr };
}

function renderPdfPagesPane(item, pageIdx, zoom, token) {
  const pages = Array.isArray(item.pages) ? item.pages : [];
  if (!pages.length) {
    return {
      html: '<div class="vv-scroll"><div class="vv-inner"><div class="vw-empty">PDF-страницы пока не добавлены</div></div></div>',
      afterMount: null
    };
  }
  const idx = Math.max(0, Math.min(pages.length - 1, pageIdx));
  const pg = pages[idx];
  const ratio = pg.w && pg.h ? `${pg.w} / ${pg.h}` : '210 / 297';

  const zoomBtns = ZOOM_LEVELS.map(
    z =>
      `<button type="button" class="vv-zbtn${z === zoom ? ' on' : ''}" data-vv-zoom="${z}" aria-pressed="${z === zoom ? 'true' : 'false'}">${z}×</button>`
  ).join('');

  const navHtml =
    pages.length > 1
      ? `<div class="vv-pg-nav">` +
        `<button type="button" class="vv-nav-btn" data-vv-page="prev" ${idx === 0 ? 'disabled' : ''} aria-label="Предыдущая страница">${svgI('cl', '')}</button>` +
        `<span class="vv-pg-cnt">Стр. ${idx + 1} / ${pages.length}</span>` +
        `<button type="button" class="vv-nav-btn" data-vv-page="next" ${idx === pages.length - 1 ? 'disabled' : ''} aria-label="Следующая страница">${svgI('cr', '')}</button>` +
        `</div>`
      : `<span class="vv-pg-cnt">Стр. 1 / 1</span>`;

  const quickPills =
    pages.length > 1
      ? `<div class="vv-pg-pills">${pages
          .map(
            (_, i) =>
              `<button type="button" class="vv-pg-pill${i === idx ? ' on' : ''}" data-vv-page="${i}" aria-label="Страница ${i + 1}">${i + 1}</button>`
          )
          .join('')}</div>`
      : '';

  const isFs = Boolean(_viewerState && _viewerState.fs);
  const fsBtn =
    `<button type="button" class="vv-fs-btn" data-vv-fs="1" aria-pressed="${isFs ? 'true' : 'false'}" ` +
    `aria-label="${isFs ? 'Свернуть из полного экрана' : 'На весь экран'}" ` +
    `title="${isFs ? 'Свернуть' : 'На весь экран'}">${vIco(isFs ? 'min' : 'fit', '')}</button>`;

  const html =
    `<div class="vv-pdf-wrap">` +
    `<div class="vv-pdf-bar">` +
    `<div class="vv-pdf-bar-row">${navHtml}<div class="vv-pdf-tools"><div class="vv-zoom-grp" role="group" aria-label="Масштаб">${zoomBtns}</div>${fsBtn}</div></div>` +
    quickPills +
    `</div>` +
    `<div class="vv-pdf-stage${zoom > 1 ? ' zoomed' : ''}" id="vvPdfStage">` +
    `<div class="vv-pdf-box" style="--vv-zoom:${zoom};aspect-ratio:${ratio}" id="vvPdfBox">` +
    `<div class="vv-skel vv-skel-page" aria-label="Расшифровка страницы…"></div>` +
    `</div>` +
    `</div>` +
    `</div>`;

  const afterMount = () => {
    const stage = $('#vvPdfStage');
    const box = $('#vvPdfBox');
    bindPdfStageInteractions(stage);
    if (!box || !pg || !pg.f) return;

    decryptAssetUrl(pg.f, pg.mime || 'image/jpeg')
      .then(url => {
        if (token !== _viewerToken || !_viewerOpen) return;
        const img = document.createElement('img');
        img.className = 'vv-pdf-img';
        img.src = url;
        img.alt = `${item.title} — страница ${idx + 1}`;
        img.decoding = 'async';
        img.draggable = false;
        box.innerHTML = '';
        box.appendChild(img);

        // Pre-decrypt adjacent page for snappy page flips
        const nextPg = pages[idx + 1] || pages[idx - 1];
        if (nextPg && nextPg.f && !_blobUrlCache.has(nextPg.f)) {
          decryptAssetUrl(nextPg.f, nextPg.mime || 'image/jpeg').catch(() => {});
        }
      })
      .catch(() => {
        if (token !== _viewerToken || !_viewerOpen) return;
        box.innerHTML = `<div class="vv-err-box"><span>Не удалось загрузить страницу PDF</span><button type="button" class="btn btn-secondary" data-vv-retry="1">Повторить</button></div>`;
      });
  };

  return { html, afterMount };
}

function renderViewerContent() {
  if (!_viewerState) return;
  const el = $('#vaultViewer');
  if (!el) return;
  const { item, tab, qrIdx, pageIdx, zoom } = _viewerState;
  const token = ++_viewerToken;

  const { qrs, pages, hasQrs, hasInfo } = getViewerItemParts(item);

  el.classList.toggle('vv-mode-pages', tab === 'pages');
  el.classList.toggle('vv-has-qr', tab !== 'pages' && hasQrs && hasInfo);
  el.classList.toggle('vv-qr-only', tab !== 'pages' && hasQrs && !hasInfo);

  const titleEl = el.querySelector('#vvTitle');
  const subEl = el.querySelector('#vvSub');
  const extDockEl = el.querySelector('#vvExtDock');
  const extEl = el.querySelector('#vvExt');
  const tabsEl = el.querySelector('#vvTabs');
  const bodyEl = el.querySelector('#vvBody');

  if (titleEl) titleEl.textContent = item.title || 'Билет';
  if (subEl) subEl.textContent = [item.date, item.time].filter(Boolean).join(' · ');
  if (extEl) {
    if (item.url) {
      extEl.href = item.url;
      extEl.hidden = false;
      if (extDockEl) extDockEl.hidden = false;
    } else {
      extEl.hidden = true;
      if (extDockEl) extDockEl.hidden = true;
    }
  }

  if (tabsEl) {
    if (pages.length > 0) {
      const firstLbl = qrs.length > 0 ? 'QR и детали' : 'Детали';
      tabsEl.hidden = false;
      tabsEl.innerHTML =
        `<button type="button" class="vv-tab${tab === 'details' ? ' on' : ''}" data-vv-tab="details">${firstLbl}</button>` +
        `<button type="button" class="vv-tab${tab === 'pages' ? ' on' : ''}" data-vv-tab="pages">Страницы PDF (${pages.length})</button>`;
    } else {
      tabsEl.hidden = true;
      tabsEl.innerHTML = '';
    }
  }

  const pane =
    tab === 'pages'
      ? renderPdfPagesPane(item, pageIdx, zoom, token)
      : renderQrDetailsPane(item, qrIdx, token);

  if (bodyEl) {
    bodyEl.innerHTML = pane.html;
    if (typeof pane.afterMount === 'function') pane.afterMount();
  }
}

export function openTicketViewer(itemId, originEl = null) {
  if (!_unlocked || !_data || !Array.isArray(_data.items)) {
    openUnlockModal(originEl);
    return;
  }
  const item = _data.items.find(it => it && it.id === itemId);
  if (!item) {
    showToast('Билет не найден', 2400);
    return;
  }

  const hasQrs = Array.isArray(item.qrs) && item.qrs.length > 0;
  const hasDetails =
    (Array.isArray(item.details) && item.details.length > 0) ||
    (Array.isArray(item.codes) && item.codes.length > 0);
  const hasPages = Array.isArray(item.pages) && item.pages.length > 0;

  const isNew = !$('#vaultViewer');
  const el = ensureViewerEl();
  el.dataset.ctry = resolveItemCountry(item);
  _viewerState = {
    item,
    tab: !hasQrs && !hasDetails && hasPages ? 'pages' : 'details',
    qrIdx: 0,
    pageIdx: 0,
    zoom: 1,
    fs: false
  };
  _viewerOpen = true;
  el.classList.remove('vv-fs', 'vv-mode-pages', 'vv-has-qr', 'vv-qr-only');
  el.setAttribute('aria-hidden', 'false');
  syncBodyVaultOpen();
  renderViewerContent();
  if (isNew) {
    requestAnimationFrame(() => {
      if (!_viewerOpen) return;
      requestAnimationFrame(() => {
        if (_viewerOpen) el.classList.add('on');
      });
    });
  } else {
    el.classList.add('on');
  }
}

function closeTicketViewer() {
  const el = $('#vaultViewer');
  if (!el || !_viewerOpen) return false;
  _viewerOpen = false;
  _viewerState = null;
  ++_viewerToken;
  el.classList.remove('on', 'vv-fs', 'vv-mode-pages', 'vv-has-qr', 'vv-qr-only');
  el.setAttribute('aria-hidden', 'true');
  syncBodyVaultOpen();
  return true;
}

export function closeVaultOverlay() {
  if (_viewerOpen) {
    if (_viewerState && _viewerState.fs) {
      setViewerFullscreen(false);
      return true;
    }
    return closeTicketViewer();
  }
  if (_modalOpen) return closeUnlockModal();
  return false;
}
