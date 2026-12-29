// Eurotour · Synchronized interactive Canvas elevation profile (mode-colored, scrubbable, proportional zoom)

import { S, DARK, CAS, CC, RM, escH, escAttr } from './state.js';
import { I } from './icons.js';
import { D, ctB, isSingleBase } from './data.js';
import {
  highlightTimelineRange,
  setRouteScrub,
  clearRouteScrub,
  focusTimelineRange,
  restoreViewBounds
} from './map.js';
import { onRouteAnimProgress, getRouteAnimState, drawModeBadge } from './route-anim.js';

const MIN_Y_SPAN = 40;
const MIN_SEG_SPAN = 0.065;
const MORPH_MS = 340;
const HEAD_FADE_MS = 420;
const SPRING_OMEGA = 6.2;
const SPRING_ZETA = 0.9;
const TAP_SLOP_PX = 8;
const BADGE_R = 9;
const PAD_X = 12;
const PAD_TOP = 6;
const PAD_BOT = 4;

const MODE_COLORS_LIGHT = {
  rail: '#2663a8',
  metro: '#b84366',
  bus: '#b57614',
  walk: '#2f8548',
  lift: '#6f48a8',
  boat: '#0e7490',
  snow: '#0284c7'
};

const MODE_COLORS_DARK = {
  rail: '#63a4ed',
  metro: '#eb7fa0',
  bus: '#edb54c',
  walk: '#5ecc7d',
  lift: '#b28df0',
  boat: '#58c4dc',
  snow: '#7dd3fc'
};

const _rgbCache = new Map();
const _charts = new Set();
let _activeZoomChart = null;
let _hlOwner = null;
let _lastHlKey = null;
let _lastHlA = -1;
let _lastHlB = -1;
let _scrubOwner = null;
let _lastScrubKey = null;
let _lastScrubScopeA = -1;
let _lastScrubScopeB = -1;
let _lastScrubStep = -1;
let _lastScrubQFrac = -1;
let _docDownX = 0;
let _docDownY = 0;
let _docDownTs = 0;
let _docDownActive = false;
let _docWasDrag = false;
let _globalsBound = false;
let _resizeObs = null;

const OUTSIDE_IGNORE_SEL =
  '.leaflet-tooltip.lb.lleg, .leaflet-tooltip.lb.lwk, .leaflet-tooltip.lb.lxfer, .leaflet-tooltip.lb.llift, .leaflet-control-zoom, #themeBtn';
const NO_RESTORE_SEL =
  '.dn, .sm, .pk, .xf, .vp, .bm, .dy, [data-day], [data-xday], [data-seq], [data-lg], [data-xleg], [data-go], [data-gob], #fitBtn, [data-ib="fit"], #todayBtn, [data-trip], .trip-arr, .trip-peek';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function stepSpring(val, vel, target, h) {
  const acc = SPRING_OMEGA * SPRING_OMEGA * (target - val) - 2 * SPRING_ZETA * SPRING_OMEGA * vel;
  const nv = vel + acc * h;
  return [val + nv * h, nv];
}

function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = t => ((ax * t + bx) * t + cx) * t;
  const sampleY = t => ((ay * t + by) * t + cy) * t;
  const sampleDX = t => (3 * ax * t + 2 * bx) * t + cx;
  return x => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-5) break;
      const d = sampleDX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    return sampleY(clamp(t, 0, 1));
  };
}

const easeMorph = cubicBezier(0.22, 1, 0.36, 1);

function parseRgb(col) {
  if (!col || typeof col !== 'string') return [38, 99, 168];
  const cached = _rgbCache.get(col);
  if (cached) return cached;
  const s = col.trim();
  let rgb = [38, 99, 168];
  if (s[0] === '#') {
    const hex = s.slice(1);
    if (hex.length === 3) {
      rgb = [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16)
      ];
    } else if (hex.length >= 6) {
      rgb = [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16)
      ];
    }
  } else {
    const m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) rgb = [+m[1], +m[2], +m[3]];
  }
  _rgbCache.set(col, rgb);
  return rgb;
}

function rgba(col, alpha) {
  const [r, g, b] = parseRgb(col);
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

function fmtM(v) {
  const n = Math.round(Number(v) || 0);
  const neg = n < 0 ? '−' : '';
  return neg + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
}

function fmtKm(km) {
  const v = Number(km) || 0;
  if (v <= 0) return '0 км';
  if (v < 0.95) return `${Math.max(10, Math.round((v * 1000) / 10) * 10)} м`;
  if (v < 10) return `${v.toFixed(1).replace('.', ',')} км`;
  if (v < 100) return `${v.toFixed(1).replace(/\.0$/, '').replace('.', ',')} км`;
  return `${Math.round(v)} км`;
}

function defaultCcForKey(key) {
  if (!key) return (S.TRIP && S.TRIP.cc) || 'fr';
  if (D.DAYPLAN && D.DAYPLAN[key]) return ctB(D.DAYPLAN[key].b);
  if (key[0] === 'L') {
    const bi = parseInt(key.slice(1), 10);
    if (Number.isFinite(bi) && D.B && D.B.length) {
      return ctB(Math.min(Math.max(0, bi), D.B.length - 1));
    }
  }
  return (S.TRIP && S.TRIP.cc) || 'fr';
}

function isMapActiveKey(key) {
  if (!key) return false;
  if (S.DAY) return S.DAY === key;
  if (!isSingleBase() && S.LEGM) {
    const expected = S.LEGM === D.B.length ? '8.02' : 'L' + S.LEGM;
    return key === expected;
  }
  return false;
}

function modeColor(mode, cc, fallbackCc) {
  if (!mode || mode === 'car') return CC(cc || fallbackCc);
  const pal = DARK() ? MODE_COLORS_DARK : MODE_COLORS_LIGHT;
  return pal[mode] || CC(cc || fallbackCc);
}

function computeYDomain(minH, maxH) {
  const span = Math.max(0, maxH - minH);
  if (span < MIN_Y_SPAN) {
    const mid = (minH + maxH) * 0.5;
    const half = MIN_Y_SPAN * 0.5;
    const lo = minH >= 0 ? Math.max(0, mid - half) : mid - half;
    return [lo, lo + MIN_Y_SPAN];
  }
  return [minH - span * 0.08, maxH + span * 0.14];
}

function normalizeSpans(rawWeights) {
  const n = rawWeights.length;
  if (!n) return [];
  if (n === 1) return [[0, 1]];
  const floor = Math.min(MIN_SEG_SPAN, 0.85 / n);
  const w = rawWeights.map(x => Math.max(1e-4, x));
  const fixed = new Uint8Array(n);
  const out = new Float64Array(n);

  // Iteratively clamp tiny segments to minimum clickable floor while preserving proportionality
  let changed = true;
  let guard = 0;
  while (changed && guard < n + 2) {
    changed = false;
    guard++;
    let fixedSum = 0;
    let freeW = 0;
    for (let i = 0; i < n; i++) {
      if (fixed[i]) fixedSum += out[i];
      else freeW += w[i];
    }
    const rem = Math.max(0, 1 - fixedSum);
    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue;
      const frac = freeW > 0 ? (w[i] / freeW) * rem : rem / Math.max(1, n);
      if (frac < floor) {
        out[i] = floor;
        fixed[i] = 1;
        changed = true;
      } else {
        out[i] = frac;
      }
    }
  }

  let total = 0;
  for (let i = 0; i < n; i++) total += out[i];
  const scale = total > 0 ? 1 / total : 1 / n;
  const spans = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const x0 = acc;
    acc = i === n - 1 ? 1 : acc + out[i] * scale;
    spans.push([x0, acc]);
  }
  return spans;
}

function statsForH(h) {
  let minH = Infinity;
  let maxH = -Infinity;
  let up = 0;
  let dn = 0;
  let peakIdx = 0;
  for (let i = 0; i < h.length; i++) {
    const v = h[i];
    if (v < minH) minH = v;
    if (v > maxH) {
      maxH = v;
      peakIdx = i;
    }
    if (i > 0) {
      const dv = v - h[i - 1];
      if (dv > 0) up += dv;
      else if (dv < 0) dn -= dv;
    }
  }
  return {
    minH: Number.isFinite(minH) ? minH : 0,
    maxH: Number.isFinite(maxH) ? maxH : 0,
    up: Math.round(up),
    dn: Math.round(dn),
    peakIdx
  };
}

function inferFallbackMode(key, walk) {
  if (walk) return 'walk';
  const dp = D.DAYPLAN && D.DAYPLAN[key];
  if (dp) {
    if (dp.walk === 1) return 'walk';
    if (dp.mode === 'boat') return 'boat';
    if (dp.mode === 'bus') return 'bus';
    if (dp.mode === 'trn') return 'rail';
  }
  if (key && key[0] === 'L') {
    const bi = parseInt(key.slice(1), 10);
    const b = D.B && D.B[bi];
    if (b && b.leg) {
      if (b.leg.bus) return 'bus';
      if (b.leg.trn) return 'rail';
    }
  }
  if (key === '8.02') return 'bus';
  return 'car';
}

function haversineM(p1, p2) {
  const rad = Math.PI / 180;
  const dLat = (p2[0] - p1[0]) * rad;
  const dLng = (p2[1] - p1[1]) * rad;
  const a =
    Math.sin(dLat * 0.5) ** 2 +
    Math.cos(p1[0] * rad) * Math.cos(p2[0] * rad) * Math.sin(dLng * 0.5) ** 2;
  return 12742000 * Math.asin(Math.sqrt(a < 0 ? 0 : a > 1 ? 1 : a));
}

function slicePolyLenM(pts, lo, hi) {
  if (!Array.isArray(pts) || pts.length < 2) return 0;
  const a = clamp(lo, 0, pts.length - 1);
  const b = clamp(hi, 0, pts.length - 1);
  const s = Math.min(a, b);
  const e = Math.max(a, b);
  let sum = 0;
  for (let i = s; i < e; i++) sum += haversineM(pts[i], pts[i + 1]);
  return sum;
}

function buildStepGeoLookup(key, isEndLegCard) {
  if (!key) return null;
  if (key[0] === 'L') {
    const bi = parseInt(key.slice(1), 10);
    const rt = Number.isFinite(bi) && D.ROUTES ? D.ROUTES[bi] : null;
    const legSegs = Array.isArray(rt) ? (rt.length ? [{ p: rt }] : []) : (rt && rt.s) || [];
    return { legSegs };
  }
  if (isEndLegCard) {
    const r = D.DAYR && D.DAYR[key];
    const legSegs = r && Array.isArray(r.s) ? r.s : [];
    return { legSegs };
  }
  const tl = D.TIMELINE && Array.isArray(D.TIMELINE[key]) ? D.TIMELINE[key] : null;
  const r = D.DAYR && D.DAYR[key];
  const daySegsList = r && Array.isArray(r.s) ? r.s : r && Array.isArray(r.p) ? [{ p: r.p }] : [];
  const dayWalks = Array.isArray(D.WALK) ? D.WALK.filter(w => w.d === key) : [];
  const dayLifts = Array.isArray(D.LIFT) ? D.LIFT.filter(l => l.d === key) : [];
  return { tl, daySegsList, dayWalks, dayLifts };
}

function stepLenM(geo, stepIdx) {
  if (!geo) return 0;
  if (geo.legSegs) {
    const sg = geo.legSegs[stepIdx];
    return sg && Array.isArray(sg.p) ? slicePolyLenM(sg.p, 0, sg.p.length - 1) : 0;
  }
  const t = geo.tl && geo.tl[stepIdx];
  if (!Array.isArray(t) || t.length < 2) return 0;
  const kind = t[0];
  const idx = Math.trunc(Number(t[1]));
  if (!Number.isFinite(idx) || idx < 0) return 0;
  let raw = null;
  if (kind === 's') raw = geo.daySegsList[idx] && geo.daySegsList[idx].p;
  else if (kind === 'w') raw = geo.dayWalks[idx] && geo.dayWalks[idx].c;
  else if (kind === 'l') raw = geo.dayLifts[idx] && geo.dayLifts[idx].c;
  if (!Array.isArray(raw) || raw.length < 2) return 0;
  const lo = t.length >= 4 ? Math.trunc(Number(t[2])) : 0;
  const hi = t.length >= 4 ? Math.trunc(Number(t[3])) : raw.length - 1;
  return slicePolyLenM(raw, lo, hi);
}

function buildStepCum(geo, ti) {
  if (!Array.isArray(ti) || ti.length < 2) return null;
  const a = ti[0];
  const b = ti[1];
  const cnt = b - a + 1;
  if (cnt <= 1) return [0, 1];
  const lens = new Float64Array(cnt);
  let total = 0;
  for (let k = 0; k < cnt; k++) {
    const len = stepLenM(geo, a + k);
    lens[k] = len;
    total += len;
  }
  const cum = new Array(cnt + 1);
  cum[0] = 0;
  if (total > 1e-3) {
    let acc = 0;
    for (let k = 0; k < cnt; k++) {
      acc += lens[k] / total;
      cum[k + 1] = k === cnt - 1 ? 1 : acc;
    }
  } else {
    for (let k = 0; k < cnt; k++) {
      cum[k + 1] = k === cnt - 1 ? 1 : (k + 1) / cnt;
    }
  }
  return cum;
}

function mapSegFracToStep(seg, lf) {
  if (!seg || !seg.ti) return null;
  const a = seg.ti[0];
  const b = seg.ti[1];
  const f = clamp(lf, 0, 1);
  if (b <= a) return { stepIdx: a, stepFrac: f };
  const cnt = b - a + 1;
  const cum = seg.stepCum;
  if (!cum || cum.length !== cnt + 1) {
    const pos = f * cnt;
    const k = Math.min(cnt - 1, Math.floor(pos));
    return { stepIdx: a + k, stepFrac: clamp(pos - k, 0, 1) };
  }
  if (f >= 1) return { stepIdx: b, stepFrac: 1 };
  for (let k = 0; k < cnt; k++) {
    if (f <= cum[k + 1] + 1e-9 || k === cnt - 1) {
      const span = cum[k + 1] - cum[k];
      const stepFrac = span > 1e-6 ? clamp((f - cum[k]) / span, 0, 1) : 1;
      return { stepIdx: a + k, stepFrac };
    }
  }
  return { stepIdx: b, stepFrac: 1 };
}

function normalizeElevData(key, walk) {
  const E = D.ELEV && D.ELEV[key];
  const fallbackCc = defaultCcForKey(key);
  const isLeg = !!key && key[0] === 'L';
  const flatLabel = walk ? 'Пешком по городу' : isLeg ? 'Равнинный перегон' : 'Равнинный день';

  if (!E) {
    return { empty: true, key, fallbackCc, flatLabel, segs: [] };
  }

  let rawSegs = [];
  const isEndLegCard = key === '8.02' && !S.DAY && S.LEGM === D.B.length;
  const geo = buildStepGeoLookup(key, isEndLegCard);
  if (Array.isArray(E.segs) && E.segs.length) {
    const srcSegs = isEndLegCard
      ? (() => {
          const busSeg = E.segs.find(s => s && s.m === 'bus');
          return busSeg ? [{ ...busSeg, ti: [0, 0] }] : E.segs;
        })()
      : E.segs;
    for (let i = 0; i < srcSegs.length; i++) {
      const s = srcSegs[i];
      if (!s || !Array.isArray(s.h) || !s.h.length) continue;
      const h = s.h.length >= 2 ? s.h.map(Number) : [Number(s.h[0]), Number(s.h[0])];
      const st = statsForH(h);
      const ti = Array.isArray(s.ti) && s.ti.length >= 2 ? [Number(s.ti[0]), Number(s.ti[1])] : null;
      const up = Number.isFinite(s.up) ? Math.round(s.up) : st.up;
      const dn = Number.isFinite(s.dn) ? Math.round(s.dn) : st.dn;
      rawSegs.push({
        n: String(s.n || 'Участок'),
        m: String(s.m || 'car'),
        cc: String(s.cc || fallbackCc),
        km: Number.isFinite(s.km) ? Math.max(0, Number(s.km)) : 0,
        up,
        dn,
        ti,
        stepCum: buildStepCum(geo, ti),
        h,
        minH: st.minH,
        maxH: st.maxH,
        peakIdx: st.peakIdx
      });
    }
  }

  if (!rawSegs.length && Array.isArray(E.h) && E.h.length) {
    const h = E.h.length >= 2 ? E.h.map(Number) : [Number(E.h[0]), Number(E.h[0])];
    const st = statsForH(h);
    const tl = D.TIMELINE && D.TIMELINE[key];
    const ti = Array.isArray(tl) && tl.length ? [0, tl.length - 1] : null;
    rawSegs.push({
      n: flatLabel,
      m: inferFallbackMode(key, walk),
      cc: fallbackCc,
      km: Number.isFinite(E.km) ? Math.max(0, Number(E.km)) : 0,
      up: Number.isFinite(E.up) ? Math.round(E.up) : st.up,
      dn: st.dn,
      ti,
      stepCum: buildStepCum(geo, ti),
      h,
      minH: st.minH,
      maxH: st.maxH,
      peakIdx: st.peakIdx
    });
  }

  if (!rawSegs.length) {
    return { empty: true, key, fallbackCc, flatLabel, segs: [] };
  }

  // Balanced sub-linear weights so short mountain lifts & walks stay visible and clickable
  const weights = rawSegs.map(s => {
    const effKm = Math.max(0.25, s.km || 0.25) + ((s.up + s.dn) / 1000) * 2.2;
    return Math.max(0.06, Math.pow(effKm, 0.55));
  });
  const spans = normalizeSpans(weights);

  let dayMin = Infinity;
  let dayMax = -Infinity;
  let peakSegIdx = 0;
  let peakLocalFrac = 0;
  let sumUp = 0;

  for (let i = 0; i < rawSegs.length; i++) {
    const seg = rawSegs[i];
    seg.x0 = spans[i][0];
    seg.x1 = spans[i][1];
    seg.yDomain = computeYDomain(seg.minH, seg.maxH);
    sumUp += seg.up;
    if (seg.minH < dayMin) dayMin = seg.minH;
    if (seg.maxH > dayMax) {
      dayMax = seg.maxH;
      peakSegIdx = i;
      peakLocalFrac = seg.h.length > 1 ? seg.peakIdx / (seg.h.length - 1) : 0.5;
    }
  }

  const dayUp = Number.isFinite(E.up) ? Math.round(E.up) : Math.round(sumUp);
  const peakSeg = rawSegs[peakSegIdx];
  const peakU = lerp(peakSeg.x0, peakSeg.x1, peakLocalFrac);

  const startH = rawSegs[0].h[0];
  let initDir = 0;
  if (dayMax - dayMin >= 4) {
    const firstSeg = rawSegs[0];
    const winCap = Math.min(0.1, firstSeg.x1);
    let earlyMin = startH;
    let earlyMax = startH;
    const fh = firstSeg.h;
    const fm = fh.length;
    for (let j = 0; j < fm; j++) {
      const u = lerp(firstSeg.x0, firstSeg.x1, fm > 1 ? j / (fm - 1) : 0);
      if (u > winCap + 1e-6) break;
      const v = fh[j];
      if (v < earlyMin) earlyMin = v;
      if (v > earlyMax) earlyMax = v;
    }
    const drop = startH - earlyMin;
    const rise = earlyMax - startH;
    if (Math.max(drop, rise) >= 1) {
      initDir = drop > rise ? -1 : 1;
    } else {
      for (let i = 0; i < rawSegs.length && !initDir; i++) {
        const h = rawSegs[i].h;
        for (let j = 0; j < h.length; j++) {
          const v = h[j];
          if (Math.abs(v - startH) >= 1) {
            initDir = v < startH ? -1 : 1;
            break;
          }
        }
      }
    }
  }

  return {
    empty: false,
    key,
    fallbackCc,
    flatLabel,
    segs: rawSegs,
    dayMin,
    dayMax,
    dayUp,
    dayYDomain: computeYDomain(dayMin, dayMax),
    peakSegIdx,
    peakU,
    peakH: dayMax,
    startH,
    initDir
  };
}

function normalizeCustomSeg(raw, fallbackCc) {
  if (!raw || !Array.isArray(raw.h) || raw.h.length < 2) return null;
  const h = raw.h.map(v => Number(v) || 0);
  const st = statsForH(h);
  const ti =
    Array.isArray(raw.ti) && raw.ti.length >= 2
      ? [
          Math.min(Math.trunc(Number(raw.ti[0])), Math.trunc(Number(raw.ti[1]))),
          Math.max(Math.trunc(Number(raw.ti[0])), Math.trunc(Number(raw.ti[1])))
        ]
      : null;
  return {
    n: String(raw.n || 'Пешком').trim() || 'Пешком',
    m: raw.m || 'walk',
    cc: raw.cc || fallbackCc,
    km: Number(raw.km) || 0,
    up: Math.round(st.up),
    dn: Math.round(st.dn),
    ti,
    h,
    minH: st.minH,
    maxH: st.maxH,
    peakIdx: st.peakIdx,
    yDomain: computeYDomain(st.minH, st.maxH),
    x0: 0,
    x1: 1
  };
}

function syncMapHighlight(owner, key, tiRange) {
  if (!key || !Array.isArray(tiRange) || tiRange.length < 2) {
    if (_hlOwner === owner || owner === null) {
      const prevKey = _lastHlKey;
      _hlOwner = null;
      _lastHlKey = null;
      _lastHlA = -1;
      _lastHlB = -1;
      if (prevKey !== null) {
        highlightTimelineRange(prevKey, null);
      }
    }
    return;
  }
  if (!isMapActiveKey(key)) return;
  const a = tiRange[0];
  const b = tiRange[1];
  if (_hlOwner === owner && _lastHlKey === key && _lastHlA === a && _lastHlB === b) return;
  _hlOwner = owner;
  _lastHlKey = key;
  _lastHlA = a;
  _lastHlB = b;
  highlightTimelineRange(key, [a, b]);
}

function resetHighlightCache() {
  _hlOwner = null;
  _lastHlKey = null;
  _lastHlA = -1;
  _lastHlB = -1;
}

function clearAllMapHighlights() {
  syncMapHighlight(null, null, null);
}

function resetScrubCache() {
  _scrubOwner = null;
  _lastScrubKey = null;
  _lastScrubScopeA = -1;
  _lastScrubScopeB = -1;
  _lastScrubStep = -1;
  _lastScrubQFrac = -1;
}

function syncRouteScrub(owner, key, scopeTi, stepIdx, stepFrac) {
  if (!key || stepIdx == null || stepIdx < 0) {
    if (_scrubOwner === owner || owner === null) {
      const had = _lastScrubKey !== null;
      resetScrubCache();
      if (had) clearRouteScrub();
    }
    return;
  }
  if (!isMapActiveKey(key)) return;
  const hasScope = Array.isArray(scopeTi) && scopeTi.length >= 2;
  const sa = hasScope ? scopeTi[0] : -1;
  const sb = hasScope ? scopeTi[1] : -1;
  const f = clamp(stepFrac, 0, 1);
  const qf = Math.round(f * 2000);
  if (
    _scrubOwner === owner &&
    _lastScrubKey === key &&
    _lastScrubScopeA === sa &&
    _lastScrubScopeB === sb &&
    _lastScrubStep === stepIdx &&
    _lastScrubQFrac === qf
  ) {
    return;
  }
  _scrubOwner = owner;
  _lastScrubKey = key;
  _lastScrubScopeA = sa;
  _lastScrubScopeB = sb;
  _lastScrubStep = stepIdx;
  _lastScrubQFrac = qf;
  setRouteScrub(key, {
    scopeTi: hasScope ? [sa, sb] : null,
    stepIdx,
    stepFrac: f
  });
}

function clearAllRouteScrubs() {
  syncRouteScrub(null, null, null, -1, 0);
}

const TIP_FONT_BOLD = '700 11px Onest, system-ui, sans-serif';
const TIP_FONT_REG = '400 11px Onest, system-ui, sans-serif';

const MODE_ICO_KEY = {
  car: 'car',
  rail: 'trn',
  metro: 'metro',
  bus: 'bus',
  walk: 'wlk',
  xfer: 'wlk',
  lift: 'cbl',
  boat: 'boat',
  snow: 'snow'
};
const MODE_LABEL = {
  car: 'Авто',
  rail: 'Поезд',
  metro: 'Метро',
  bus: 'Автобус',
  walk: 'Пешком',
  xfer: 'Пешком',
  lift: 'Канатка',
  boat: 'Паром',
  snow: 'Снегоход'
};
const _modeSvgCache = new Map();

function modeSvgMarkup(mode) {
  const k = MODE_ICO_KEY[mode] || 'car';
  let svg = _modeSvgCache.get(k);
  if (!svg) {
    svg = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block">${I[k] || I.car}</svg>`;
    _modeSvgCache.set(k, svg);
  }
  return svg;
}

function measureTipWidth(ctx, hasIcon, boldTxt, labelTxt) {
  let w = 0;
  if (hasIcon) w += 16; // 12px inline mode icon + 4px flex gap
  if (ctx && boldTxt) {
    ctx.font = TIP_FONT_BOLD;
    w += ctx.measureText(boldTxt).width;
  } else if (boldTxt) {
    w += boldTxt.length * 6.5;
  }
  if (ctx && labelTxt) {
    ctx.font = TIP_FONT_REG;
    w += (boldTxt ? 4 : 0) + ctx.measureText(labelTxt).width;
  } else if (labelTxt) {
    w += (boldTxt ? 4 : 0) + labelTxt.length * 6;
  }
  return Math.ceil(w + 4);
}

function ensureTripletNodes(host) {
  if (!host) return { ico: null, val: null, lbl: null, lastMode: '' };
  let ico = host.querySelector('.elv-mico');
  let val = host.querySelector('b');
  let lbl = host.querySelector('span');
  if (!ico) {
    ico = document.createElement('i');
    ico.className = 'elv-mico';
    ico.style.cssText = 'display:none;align-items:center;justify-content:center;width:12px;height:12px;flex:0 0 12px';
    host.appendChild(ico);
  }
  if (!val) {
    val = document.createElement('b');
    val.hidden = true;
    host.appendChild(val);
  }
  if (!lbl) {
    lbl = document.createElement('span');
    lbl.hidden = true;
    host.appendChild(lbl);
  }
  return { ico, val, lbl, lastMode: '' };
}

class ElevChart {
  constructor(root) {
    this.root = root;
    this.key = root.dataset.elv || '';
    this.walk = root.dataset.walk === '1';
    this.hdEl = root.querySelector('.elv-hd');
    this.backBtn = root.querySelector('.elv-back');
    this.modesEl = root.querySelector('.elv-modes');
    this.tipEl = root.querySelector('.elv-tip');
    this.zmetaEl = root.querySelector('.elv-zmeta');
    this.elcEl = root.querySelector('.elc');
    this.canvas = root.querySelector('.elv-cv');
    this.etEl = root.querySelector('.et');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;

    this.tipNodes = ensureTripletNodes(this.tipEl);
    this.zmetaNodes = ensureTripletNodes(this.zmetaEl);

    this.data = normalizeElevData(this.key, this.walk);
    this.ac = new AbortController();
    this.destroyed = false;

    this.cssW = 0;
    this.cssH = 0;
    this.dpr = 1;

    // Playback sync state
    this.animActive = false;
    this.revealX = 1;
    this.headFade = 0;
    this.headFadeRaf = 0;
    this.headFadeStart = 0;
    this.lastStepSpans = null;
    this.animY = null;
    this.animYEndFrom = null;

    // Interactive scrub & zoom morph state
    this.hoverX = null;
    this.hoverSegIdx = -1;
    this.zoomSegIdx = -1;
    this.customSeg = null;
    this.morphSegIdx = -1;
    this.fromVp = null;
    this.morphP = 0;
    this.morphFrom = 0;
    this.morphTo = 0;
    this.morphStart = 0;
    this.morphDur = MORPH_MS;
    this.morphRaf = 0;
    this.drawRaf = 0;

    // Cached DOM values to avoid redundant writes & zero layout reflows
    this.lastModesKey = '';
    this.modesW = 0;
    this.lastModesHidden = false;
    this.lastTipKey = '';
    this.lastTipW = 0;
    this.lastTipTx = null;
    this.lastZMetaKey = '';
    this.lastFooterHtml = '';

    // Pointer tracking
    this.ptrDown = false;
    this.ptrId = null;
    this.ptrType = 'mouse';
    this.downX = 0;
    this.downY = 0;
    this.touchScrub = false;
    this.touchScrollLocked = false;

    this.root.classList.toggle('is-multi', !this.data.empty && this.data.segs.length >= 1);
    this.bindEvents();
    this.syncInitialAnimState();
    this.measure();
    this.renderModeLegend();
    this.drawNow();
  }

  isMapActive() {
    return isMapActiveKey(this.key);
  }

  bindEvents() {
    const sig = { signal: this.ac.signal };

    if (this.backBtn) {
      this.backBtn.addEventListener(
        'click',
        e => {
          e.stopPropagation();
          this.collapseZoom();
        },
        sig
      );
    }

    if (!this.elcEl || this.data.empty) return;

    this.elcEl.addEventListener(
      'pointerdown',
      e => {
        if (e.button && e.button !== 0) return;
        this.ptrDown = true;
        this.ptrId = e.pointerId;
        this.ptrType = e.pointerType || 'mouse';
        this.downX = e.clientX;
        this.downY = e.clientY;
        this.touchScrub = false;
        this.touchScrollLocked = false;
      },
      sig
    );

    this.elcEl.addEventListener(
      'pointermove',
      e => {
        const isMouse = e.pointerType === 'mouse';
        if (!isMouse) {
          if (!this.ptrDown || e.pointerId !== this.ptrId || this.touchScrollLocked) return;
          const dx = e.clientX - this.downX;
          const dy = e.clientY - this.downY;
          if (!this.touchScrub) {
            if (Math.abs(dy) >= 8 && Math.abs(dy) > Math.abs(dx)) {
              this.touchScrollLocked = true;
              return;
            }
            if (Math.abs(dx) >= 6 && Math.abs(dx) >= Math.abs(dy) * 0.9) {
              this.touchScrub = true;
              try {
                this.elcEl.setPointerCapture(e.pointerId);
              } catch (err) {}
            } else {
              return;
            }
          }
          e.stopPropagation();
        }
        this.updateHoverFromClientX(e.clientX);
      },
      sig
    );

    const endTouch = (e, isCancel) => {
      if (!this.ptrDown || (this.ptrId !== null && e.pointerId !== this.ptrId)) return;
      const wasScrub = this.touchScrub;
      const wasScroll = this.touchScrollLocked;
      const dist = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
      const isMouse = e.pointerType === 'mouse';
      this.ptrDown = false;
      this.ptrId = null;
      this.touchScrub = false;
      this.touchScrollLocked = false;

      if (!isCancel && !wasScrub && !wasScroll && dist < TAP_SLOP_PX) {
        this.handleTap(e.clientX);
        return;
      }

      if (!isMouse && wasScrub) {
        this.hoverX = null;
        this.hoverSegIdx = -1;
        syncRouteScrub(this, null, null, -1, 0);
        if (this.zoomSegIdx < 0 && !this.customSeg) {
          syncMapHighlight(this, this.key, null);
        }
        this.scheduleDraw();
      }
    };

    this.elcEl.addEventListener('pointerup', e => endTouch(e, false), sig);
    this.elcEl.addEventListener('pointercancel', e => endTouch(e, true), sig);

    this.elcEl.addEventListener(
      'pointerleave',
      e => {
        if (e.pointerType !== 'mouse') return;
        this.hoverX = null;
        this.hoverSegIdx = -1;
        syncRouteScrub(this, null, null, -1, 0);
        if (this.zoomSegIdx < 0 && !this.customSeg) {
          syncMapHighlight(this, this.key, null);
        }
        this.scheduleDraw();
      },
      sig
    );

    if (_resizeObs) {
      _resizeObs.observe(this.elcEl);
    }
  }

  prefixElevRange(u) {
    const segs = this.data.segs;
    let lo = this.data.startH;
    let hi = this.data.startH;
    const uu = clamp(u, 0, 1);
    if (uu <= 0 || !segs.length) return { lo, hi };
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (seg.x1 <= uu + 1e-6) {
        if (seg.minH < lo) lo = seg.minH;
        if (seg.maxH > hi) hi = seg.maxH;
      } else {
        if (uu > seg.x0) {
          const h = seg.h;
          const lf = clamp((uu - seg.x0) / Math.max(1e-6, seg.x1 - seg.x0), 0, 1);
          const pos = lf * (h.length - 1);
          const i0 = Math.floor(pos);
          const i1 = Math.min(h.length - 1, i0 + 1);
          for (let j = 0; j <= i0; j++) {
            const v = h[j];
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
          const tipH = h[i0] + (h[i1] - h[i0]) * (pos - i0);
          if (tipH < lo) lo = tipH;
          if (tipH > hi) hi = tipH;
        }
        break;
      }
    }
    return { lo, hi };
  }

  computeRevealTargetY(u) {
    const [finalLo, finalHi] = this.data.dayYDomain;
    const daySpan = this.data.dayMax - this.data.dayMin;
    if (RM() || daySpan < 4 || !this.data.initDir) {
      return {
        lo: finalLo,
        hi: finalHi,
        peak: this.data.dayMax,
        seenMin: this.data.dayMin,
        seenMax: this.data.dayMax
      };
    }
    const { lo: seenMin, hi: seenMax } = this.prefixElevRange(u);
    const seenSpan = seenMax - seenMin;
    const seedSpan = clamp(daySpan * 0.11, 22, 68);
    let effMin;
    let effMax;
    if (seenSpan < seedSpan) {
      if (this.data.initDir < 0) {
        effMax = seenMax;
        effMin = seenMax - seedSpan;
      } else {
        effMin = seenMin;
        effMax = seenMin + seedSpan;
      }
    } else {
      effMin = seenMin;
      effMax = seenMax;
    }
    const effSpan = Math.max(1e-4, effMax - effMin);
    const endBlend = clamp((u - 0.72) / 0.28, 0, 1);
    const sEnd = endBlend * endBlend * (3 - 2 * endBlend);
    const padLo = lerp(0.11, 0.08, sEnd);
    const padHi = lerp(0.18, 0.14, sEnd);
    let lo = effMin - effSpan * padLo;
    let hi = effMax + effSpan * padHi;
    let peak = effMax;
    if (daySpan < MIN_Y_SPAN) {
      const b = clamp((u - 0.55) / 0.45, 0, 1);
      const sb = b * b * (3 - 2 * b);
      lo = lerp(lo, finalLo, sb);
      hi = lerp(hi, finalHi, sb);
      peak = lerp(peak, this.data.dayMax, sb);
    }
    return { lo, hi, peak, seenMin, seenMax };
  }

  initAnimY(u) {
    if (RM() || this.data.empty || this.data.dayMax - this.data.dayMin < 4 || !this.data.initDir) {
      this.animY = null;
      this.animYEndFrom = null;
      return;
    }
    const t = this.computeRevealTargetY(u);
    this.animY = {
      lo: t.lo,
      vLo: 0,
      hi: t.hi,
      vHi: 0,
      peak: t.peak,
      vPeak: 0,
      ts: performance.now()
    };
    this.animYEndFrom = null;
  }

  stepAnimY(u) {
    if (RM() || this.data.empty || this.data.dayMax - this.data.dayMin < 4 || !this.data.initDir) {
      this.animY = null;
      this.animYEndFrom = null;
      return;
    }
    if (!this.animY) {
      this.initAnimY(u);
      return;
    }
    const t = this.computeRevealTargetY(u);
    const now = performance.now();
    const dtSec = clamp((now - this.animY.ts) / 1000, 0.001, 0.036);
    const h = dtSec * 0.5;
    let { lo, vLo, hi, vHi, peak, vPeak } = this.animY;

    for (let s = 0; s < 2; s++) {
      [lo, vLo] = stepSpring(lo, vLo, t.lo, h);
      [hi, vHi] = stepSpring(hi, vHi, t.hi, h);
      [peak, vPeak] = stepSpring(peak, vPeak, t.peak, h);
    }

    const span = Math.max(1e-4, hi - lo);
    if (t.seenMax > hi - span * 0.015) {
      const goalHi = t.seenMax + span * 0.06;
      const nextHi = lerp(hi, goalHi, 0.25);
      vHi = Math.max(vHi, ((nextHi - hi) / dtSec) * 0.65);
      hi = nextHi;
    }
    if (t.seenMin < lo + span * 0.015) {
      const goalLo = t.seenMin - span * 0.06;
      const nextLo = lerp(lo, goalLo, 0.25);
      vLo = Math.min(vLo, ((nextLo - lo) / dtSec) * 0.65);
      lo = nextLo;
    }
    if (t.seenMax > peak) {
      peak = lerp(peak, t.seenMax, 0.25);
    }
    this.animY = { lo, vLo, hi, vHi, peak, vPeak, ts: now };
  }

  syncInitialAnimState() {
    const st = getRouteAnimState();
    if (!st || st.key !== this.key || !this.isMapActive()) {
      this.animActive = false;
      this.revealX = 1;
      this.headFade = 0;
      this.animY = null;
      this.animYEndFrom = null;
      return;
    }
    if (st.phase === 'prepare') {
      this.animActive = true;
      this.revealX = 0;
      this.headFade = 1;
      this.initAnimY(0);
    } else if (st.phase === 'start' || st.phase === 'frame') {
      this.animActive = true;
      this.lastStepSpans = st.stepSpans || null;
      this.revealX = this.computeAnimRevealX(st);
      this.headFade = 1;
      this.initAnimY(this.revealX);
    } else {
      this.animActive = false;
      this.revealX = 1;
      this.headFade = 0;
      this.animY = null;
      this.animYEndFrom = null;
    }
  }

  onAnimEvent(st) {
    if (this.destroyed || this.data.empty) return;
    if (!st || st.key !== this.key || !this.isMapActive()) return;

    if (st.phase === 'prepare') {
      this.cancelFade();
      if (this.customSeg || this.zoomSegIdx >= 0 || this.morphP > 0) this.snapUnzoom(false);
      if (_hlOwner === this || _lastHlKey === this.key) resetHighlightCache();
      if (_scrubOwner === this || _lastScrubKey === this.key) resetScrubCache();
      this.hoverX = null;
      this.hoverSegIdx = -1;
      this.animActive = true;
      this.revealX = 0;
      this.headFade = 1;
      this.lastStepSpans = null;
      this.initAnimY(0);
      this.drawNow();
      return;
    }

    if (st.phase === 'start') {
      this.cancelFade();
      this.animActive = true;
      this.lastStepSpans = st.stepSpans && st.stepSpans.length ? st.stepSpans : null;
      this.revealX = this.computeAnimRevealX(st);
      this.headFade = 1;
      this.initAnimY(this.revealX);
      this.drawNow();
      return;
    }

    if (st.phase === 'frame') {
      // If user manually intervened, don't overwrite manual inspection
      if (this.hoverX !== null || this.zoomSegIdx >= 0 || this.customSeg) return;
      this.animActive = true;
      if (st.stepSpans && st.stepSpans.length) this.lastStepSpans = st.stepSpans;
      const nx = this.computeAnimRevealX(st);
      this.revealX = Math.max(this.revealX, nx);
      this.headFade = 1;
      this.stepAnimY(this.revealX);
      this.drawNow();
      return;
    }

    if (st.phase === 'end') {
      const wasAnim = this.animActive;
      this.animActive = false;
      this.revealX = 1;
      if (wasAnim && !RM() && this.hoverX === null && this.zoomSegIdx < 0 && !this.customSeg) {
        if (this.animY) this.stepAnimY(1);
        const settleFrom = this.animY
          ? { lo: this.animY.lo, hi: this.animY.hi, peak: this.animY.peak }
          : null;
        this.startHeadFade(settleFrom);
      } else {
        this.cancelFade();
        this.headFade = 0;
        this.animY = null;
        this.animYEndFrom = null;
        this.scheduleDraw();
      }
      return;
    }

    if (st.phase === 'cancel') {
      this.cancelFade();
      this.animActive = false;
      this.revealX = 1;
      this.headFade = 0;
      this.animY = null;
      this.animYEndFrom = null;
      this.scheduleDraw();
    }
  }

  computeAnimRevealX(st) {
    if (!st) return 1;
    if (st.progress >= 1) return 1;
    if (st.phase === 'start' && st.progress <= 0) return 0;

    const segs = this.data.segs;
    if (!segs.length) return clamp(st.progress || 0, 0, 1);

    const stepIdx = st.stepIdx;
    const stepFrac = clamp(st.stepFrac || 0, 0, 1);
    const spans = (st.stepSpans && st.stepSpans.length ? st.stepSpans : this.lastStepSpans) || [];

    if (stepIdx >= 0 && !(spans.length === 1 && segs.length > 1)) {
      let seg = null;
      for (let i = 0; i < segs.length; i++) {
        const ti = segs[i].ti;
        if (ti && stepIdx >= ti[0] && stepIdx <= ti[1]) {
          seg = segs[i];
          break;
        }
      }
      if (seg && seg.ti) {
        const [a, b] = seg.ti;
        const cnt = Math.max(1, b - a + 1);
        const k = clamp(stepIdx - a, 0, cnt - 1);
        let localFrac;
        if (seg.stepCum && seg.stepCum.length === cnt + 1) {
          localFrac = clamp(lerp(seg.stepCum[k], seg.stepCum[k + 1], stepFrac), 0, 1);
        } else {
          let segT0 = Infinity;
          let segT1 = -Infinity;
          let curT0 = Infinity;
          let curT1 = -Infinity;
          for (let j = 0; j < spans.length; j++) {
            const sp = spans[j];
            if (sp.stepIdx >= a && sp.stepIdx <= b) {
              if (sp.t0 < segT0) segT0 = sp.t0;
              if (sp.t1 > segT1) segT1 = sp.t1;
            }
            if (sp.stepIdx === stepIdx) {
              if (sp.t0 < curT0) curT0 = sp.t0;
              if (sp.t1 > curT1) curT1 = sp.t1;
            }
          }
          if (segT1 > segT0 + 1e-6 && curT1 >= curT0 && Number.isFinite(curT0)) {
            const curT = lerp(curT0, curT1, stepFrac);
            localFrac = clamp((curT - segT0) / (segT1 - segT0), 0, 1);
          } else {
            localFrac = clamp((k + stepFrac) / cnt, 0, 1);
          }
        }
        return clamp(lerp(seg.x0, seg.x1, localFrac), 0, 1);
      }
    }

    return clamp(st.progress || 0, 0, 1);
  }

  cancelFade() {
    if (this.headFadeRaf) {
      cancelAnimationFrame(this.headFadeRaf);
      this.headFadeRaf = 0;
    }
    this.animYEndFrom = null;
  }

  startHeadFade(settleFrom = this.animYEndFrom) {
    this.cancelFade();
    this.animYEndFrom = settleFrom || null;
    this.headFade = 1;
    this.headFadeStart = 0;
    const tick = now => {
      this.headFadeRaf = 0;
      if (this.destroyed) return;
      if (!this.headFadeStart) this.headFadeStart = now;
      const t = clamp((now - this.headFadeStart) / HEAD_FADE_MS, 0, 1);
      this.headFade = 1 - t;
      if (this.animYEndFrom) {
        if (t < 1) {
          const e = easeMorph(t);
          this.animY = {
            lo: lerp(this.animYEndFrom.lo, this.data.dayYDomain[0], e),
            hi: lerp(this.animYEndFrom.hi, this.data.dayYDomain[1], e),
            peak: lerp(this.animYEndFrom.peak, this.data.dayMax, e),
            ts: now
          };
        } else {
          this.animY = null;
          this.animYEndFrom = null;
        }
      } else if (t >= 1) {
        this.animY = null;
      }
      this.drawNow();
      if (t < 1) {
        this.headFadeRaf = requestAnimationFrame(tick);
      }
    };
    this.headFadeRaf = requestAnimationFrame(tick);
  }

  cancelMorph() {
    if (this.morphRaf) {
      cancelAnimationFrame(this.morphRaf);
      this.morphRaf = 0;
    }
  }

  getViewport() {
    const p = this.morphP;
    if (this.morphSegIdx >= 0 && p > 0) {
      const z = this.data.segs[this.morphSegIdx];
      if (z) {
        const base = this.fromVp || {
          x0: 0,
          x1: 1,
          yMin: this.data.dayYDomain[0],
          yMax: this.data.dayYDomain[1]
        };
        const x0 = lerp(base.x0, z.x0, p);
        const x1 = lerp(base.x1, z.x1, p);
        const yMin = lerp(base.yMin, z.yDomain[0], p);
        const yMax = lerp(base.yMax, z.yDomain[1], p);
        return { x0, x1, w: Math.max(1e-4, x1 - x0), yMin, yMax };
      }
    }
    if (this.fromVp && this.zoomSegIdx >= 0) {
      const base = this.fromVp;
      return {
        x0: base.x0,
        x1: base.x1,
        w: Math.max(1e-4, base.x1 - base.x0),
        yMin: base.yMin,
        yMax: base.yMax
      };
    }
    if (this.animY && this.morphP === 0 && this.zoomSegIdx < 0 && !this.customSeg && this.hoverX === null) {
      return {
        x0: 0,
        x1: 1,
        w: 1,
        yMin: this.animY.lo,
        yMax: this.animY.hi
      };
    }
    return {
      x0: 0,
      x1: 1,
      w: 1,
      yMin: this.data.dayYDomain[0],
      yMax: this.data.dayYDomain[1]
    };
  }

  sampleAtU(u, forceSegIdx = -1) {
    const segs = this.data.segs;
    if (!segs.length) return null;
    const uu = clamp(u, 0, 1);
    let idx = forceSegIdx;
    if (idx < 0 || idx >= segs.length) {
      idx = segs.length - 1;
      for (let i = 0; i < segs.length; i++) {
        if (uu <= segs[i].x1 + 1e-6) {
          idx = i;
          break;
        }
      }
    }
    const seg = segs[idx];
    const span = Math.max(1e-6, seg.x1 - seg.x0);
    const lf = clamp((uu - seg.x0) / span, 0, 1);
    const h = seg.h;
    const pos = lf * (h.length - 1);
    const i0 = Math.floor(pos);
    const i1 = Math.min(h.length - 1, i0 + 1);
    const t = pos - i0;
    const elev = h[i0] + (h[i1] - h[i0]) * t;
    return {
      segIdx: idx,
      seg,
      lf,
      elev,
      kmAt: lf * seg.km,
      color: modeColor(seg.m, seg.cc, this.data.fallbackCc)
    };
  }

  sampleAtCanvasFrac(frac) {
    if (this.customSeg) {
      const seg = this.customSeg;
      const lf = clamp(frac, 0, 1);
      const h = seg.h;
      const pos = lf * (h.length - 1);
      const i0 = Math.floor(pos);
      const i1 = Math.min(h.length - 1, i0 + 1);
      const t = pos - i0;
      const elev = h[i0] + (h[i1] - h[i0]) * t;
      return {
        segIdx: -1,
        seg,
        lf,
        elev,
        kmAt: lf * seg.km,
        color: modeColor(seg.m, seg.cc, this.data.fallbackCc)
      };
    }
    const vp = this.getViewport();
    const u = vp.x0 + clamp(frac, 0, 1) * vp.w;
    const lockIdx = this.zoomSegIdx >= 0 && this.morphP > 0.5 ? this.zoomSegIdx : -1;
    return this.sampleAtU(u, lockIdx);
  }

  updateHoverFromClientX(clientX) {
    if (!this.elcEl || (this.data.empty && !this.customSeg)) return;
    const rect = this.elcEl.getBoundingClientRect();
    if (!rect.width) return;
    const plotW = Math.max(1, rect.width - PAD_X * 2);
    const frac = clamp((clientX - rect.left - PAD_X) / plotW, 0, 1);

    // Interrupt playback reveal cleanly if user hovers mid-animation
    if (this.animActive || this.revealX < 1 || this.headFade > 0 || this.animY || this.animYEndFrom) {
      this.cancelFade();
      this.animActive = false;
      this.revealX = 1;
      this.headFade = 0;
      this.animY = null;
      this.animYEndFrom = null;
    }

    this.hoverX = frac;
    const hit = this.sampleAtCanvasFrac(frac);
    if (hit) {
      this.hoverSegIdx = hit.segIdx;
    }
    this.scheduleDraw();
  }

  handleTap(clientX) {
    if ((this.data.empty && !this.customSeg) || !this.elcEl) return;

    // On single-base trips (Istanbul), tapping an inactive day card's chart activates that day first
    if (isSingleBase() && this.key !== S.DAY) {
      if (S.actions && typeof S.actions.selectDay === 'function') {
        S.actions.selectDay(this.key, true);
      }
      return;
    }

    const rect = this.elcEl.getBoundingClientRect();
    if (!rect.width) return;
    const plotW = Math.max(1, rect.width - PAD_X * 2);
    const frac = clamp((clientX - rect.left - PAD_X) / plotW, 0, 1);

    if (this.zoomSegIdx < 0 && !this.customSeg) {
      const hit = this.sampleAtCanvasFrac(frac);
      if (hit) {
        this.zoomInto(hit.segIdx);
      }
    } else {
      // In zoomed view, tap inspects altitude + GPS location at tapped position
      this.hoverX = frac;
      this.scheduleDraw();
    }
  }

  zoomIntoCustom(rawSeg) {
    const seg = normalizeCustomSeg(rawSeg, this.data.fallbackCc);
    if (!seg) return;

    if (
      this.customSeg &&
      this.customSeg.n === seg.n &&
      this.customSeg.ti &&
      seg.ti &&
      this.customSeg.ti[0] === seg.ti[0] &&
      this.customSeg.ti[1] === seg.ti[1]
    ) {
      syncRouteScrub(this, null, null, -1, 0);
      if (seg.ti) {
        syncMapHighlight(this, this.key, seg.ti);
        if (this.isMapActive()) focusTimelineRange(this.key, seg.ti);
      }
      return;
    }

    if (_activeZoomChart && _activeZoomChart !== this) {
      _activeZoomChart.snapUnzoom(true);
    }

    this.cancelFade();
    this.cancelMorph();
    this.animActive = false;
    this.revealX = 1;
    this.headFade = 0;
    this.animY = null;
    this.animYEndFrom = null;

    this.customSeg = seg;
    this.zoomSegIdx = -1;
    this.morphSegIdx = -1;
    this.fromVp = null;
    this.morphP = 1;
    this.hoverX = null;
    this.hoverSegIdx = -1;
    _activeZoomChart = this;

    this.root.classList.add('is-zoomed');
    if (this.backBtn) this.backBtn.hidden = false;
    if (this.zmetaEl) this.zmetaEl.hidden = false;
    if (this.tipEl) this.tipEl.hidden = true;

    syncRouteScrub(this, null, null, -1, 0);
    if (seg.ti) {
      syncMapHighlight(this, this.key, seg.ti);
      if (this.isMapActive()) focusTimelineRange(this.key, seg.ti);
    }

    this.drawNow();
  }

  zoomInto(segIdx) {
    const seg = this.data.segs[segIdx];
    if (!seg) return;

    if (this.zoomSegIdx === segIdx && !this.customSeg) {
      syncRouteScrub(this, null, null, -1, 0);
      if (seg.ti) {
        syncMapHighlight(this, this.key, seg.ti);
        if (this.isMapActive()) focusTimelineRange(this.key, seg.ti);
      }
      return;
    }

    if (_activeZoomChart && _activeZoomChart !== this) {
      _activeZoomChart.snapUnzoom(true);
    }

    const switching = (this.zoomSegIdx >= 0 && this.zoomSegIdx !== segIdx) || Boolean(this.customSeg);
    this.fromVp = switching && !this.customSeg ? this.getViewport() : null;
    this.customSeg = null;

    this.cancelFade();
    this.animActive = false;
    this.revealX = 1;
    this.headFade = 0;
    this.animY = null;
    this.animYEndFrom = null;

    this.zoomSegIdx = segIdx;
    this.morphSegIdx = segIdx;
    if (switching) this.morphP = 0;
    this.hoverX = null;
    this.hoverSegIdx = segIdx;
    _activeZoomChart = this;

    this.root.classList.add('is-zoomed');
    if (this.backBtn) this.backBtn.hidden = false;
    if (this.zmetaEl) this.zmetaEl.hidden = false;
    if (this.tipEl) this.tipEl.hidden = true;

    syncRouteScrub(this, null, null, -1, 0);
    if (seg.ti) {
      syncMapHighlight(this, this.key, seg.ti);
      if (this.isMapActive()) focusTimelineRange(this.key, seg.ti);
    }

    this.animateMorphTo(1);
  }

  collapseZoom({ restoreBounds = true } = {}) {
    if (!this.customSeg && this.zoomSegIdx < 0 && this.morphP <= 0) return;
    const wasCustom = Boolean(this.customSeg);
    this.customSeg = null;
    this.fromVp = null;
    this.zoomSegIdx = -1;
    this.hoverX = null;
    this.hoverSegIdx = -1;
    if (_activeZoomChart === this) _activeZoomChart = null;

    this.root.classList.remove('is-zoomed');
    if (this.backBtn) this.backBtn.hidden = true;
    if (this.zmetaEl) this.zmetaEl.hidden = true;
    if (this.tipEl) this.tipEl.hidden = false;

    syncRouteScrub(this, null, null, -1, 0);
    syncMapHighlight(this, this.key, null);
    if (restoreBounds && this.isMapActive()) {
      restoreViewBounds(this.key);
    }
    if (wasCustom) {
      this.morphSegIdx = -1;
      this.morphP = 0;
      this.drawNow();
    } else {
      this.animateMorphTo(0);
    }
  }

  snapUnzoom(clearHl = true) {
    this.cancelMorph();
    this.customSeg = null;
    this.fromVp = null;
    this.zoomSegIdx = -1;
    this.morphSegIdx = -1;
    this.morphP = 0;
    this.hoverX = null;
    this.hoverSegIdx = -1;
    if (_activeZoomChart === this) _activeZoomChart = null;
    this.root.classList.remove('is-zoomed');
    if (this.backBtn) this.backBtn.hidden = true;
    if (this.zmetaEl) this.zmetaEl.hidden = true;
    if (this.tipEl) this.tipEl.hidden = false;
    if (clearHl) {
      syncRouteScrub(this, null, null, -1, 0);
      syncMapHighlight(this, this.key, null);
    }
    this.scheduleDraw();
  }

  animateMorphTo(target) {
    this.cancelMorph();
    if (RM()) {
      this.morphP = target;
      this.fromVp = null;
      if (target === 0) this.morphSegIdx = -1;
      this.drawNow();
      return;
    }
    this.morphFrom = this.morphP;
    this.morphTo = target;
    const delta = Math.abs(target - this.morphFrom);
    if (delta < 1e-4) {
      this.morphP = target;
      this.fromVp = null;
      if (target === 0) this.morphSegIdx = -1;
      this.drawNow();
      return;
    }
    this.morphDur = Math.max(90, Math.round(MORPH_MS * delta));
    this.morphStart = 0;
    const step = now => {
      this.morphRaf = 0;
      if (this.destroyed) return;
      if (!this.morphStart) this.morphStart = now;
      const t = clamp((now - this.morphStart) / this.morphDur, 0, 1);
      this.morphP = lerp(this.morphFrom, this.morphTo, easeMorph(t));
      this.drawNow();
      if (t < 1) {
        this.morphRaf = requestAnimationFrame(step);
      } else {
        this.morphP = this.morphTo;
        this.fromVp = null;
        if (this.morphP === 0) this.morphSegIdx = -1;
        this.drawNow();
      }
    };
    this.morphRaf = requestAnimationFrame(step);
  }

  measure() {
    if (!this.elcEl || !this.canvas) return false;
    const w = this.elcEl.clientWidth;
    const h = this.elcEl.clientHeight;
    if (w <= 0 || h <= 0) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w !== this.cssW || h !== this.cssH || dpr !== this.dpr) {
      this.cssW = w;
      this.cssH = h;
      this.dpr = dpr;
      this.canvas.width = Math.max(1, Math.round(w * dpr));
      this.canvas.height = Math.max(1, Math.round(h * dpr));
      this.lastTipTx = null;
    }
    return true;
  }

  scheduleDraw() {
    if (this.drawRaf || this.destroyed) return;
    this.drawRaf = requestAnimationFrame(() => {
      this.drawRaf = 0;
      if (!this.destroyed) this.drawNow();
    });
  }

  renderModeLegend() {
    if (!this.modesEl) return;
    if (this.data.empty || !this.data.segs.length) {
      if (this.lastModesKey !== '') {
        this.lastModesKey = '';
        this.modesW = 0;
        this.modesEl.innerHTML = '';
      }
      return;
    }
    const seen = new Set();
    const items = [];
    for (let i = 0; i < this.data.segs.length; i++) {
      const seg = this.data.segs[i];
      const col = modeColor(seg.m, seg.cc, this.data.fallbackCc);
      const icoK = MODE_ICO_KEY[seg.m] || 'car';
      const dedup = `${icoK}|${col}`;
      if (seen.has(dedup)) continue;
      seen.add(dedup);
      items.push({ m: seg.m, col, dedup });
    }
    const key = items.map(x => x.dedup).join(',');
    if (key === this.lastModesKey) return;
    this.lastModesKey = key;
    this.modesW = items.length * 18;
    this.modesEl.innerHTML = items
      .map(
        it =>
          `<span class="elv-mode" style="color:${escAttr(it.col)}" title="${escAttr(MODE_LABEL[it.m] || '')}">${modeSvgMarkup(it.m)}</span>`
      )
      .join('');
  }

  setModesHidden(hidden) {
    if (!this.modesEl) return;
    const h = !!hidden;
    if (h === this.lastModesHidden) return;
    this.lastModesHidden = h;
    this.modesEl.style.opacity = h ? '0' : '1';
  }

  setTip(mode, color, boldTxt, labelTxt, anchorCx, isResting = false) {
    if (!this.tipEl) return;
    const key = mode || color || boldTxt || labelTxt ? `${mode || ''}|${color || ''}|${boldTxt || ''}|${labelTxt || ''}` : '';
    if (!key) {
      if (this.lastTipKey !== '') {
        this.lastTipKey = '';
        this.lastTipW = 0;
        this.lastTipTx = null;
        const { ico, val, lbl } = this.tipNodes;
        if (ico) ico.style.display = 'none';
        if (val) {
          val.hidden = true;
          val.textContent = '';
        }
        if (lbl) {
          lbl.hidden = true;
          lbl.textContent = '';
        }
      }
      this.setModesHidden(false);
      return;
    }
    if (key !== this.lastTipKey) {
      this.lastTipKey = key;
      const nodes = this.tipNodes;
      const { ico, val, lbl } = nodes;
      if (ico) {
        if (mode && color) {
          if (nodes.lastMode !== mode) {
            ico.innerHTML = modeSvgMarkup(mode);
            nodes.lastMode = mode;
          }
          ico.style.color = color;
          ico.style.display = 'inline-flex';
        } else {
          ico.style.display = 'none';
        }
      }
      if (val) {
        val.hidden = !boldTxt;
        val.textContent = boldTxt || '';
      }
      if (lbl) {
        lbl.hidden = !labelTxt;
        lbl.textContent = labelTxt || '';
      }
      this.lastTipW = measureTipWidth(this.ctx, !!(mode && color), boldTxt || '', labelTxt || '');
    }
    const hdW = this.cssW;
    const tipW = Math.min(hdW, this.lastTipW);
    const maxTx = Math.max(0, hdW - tipW);
    const minTx = isResting && this.modesW > 0 ? Math.min(maxTx, this.modesW + 6) : 0;
    const tx = Math.round(clamp(anchorCx - tipW * 0.5, minTx, maxTx));
    if (tx !== this.lastTipTx) {
      this.lastTipTx = tx;
      this.tipEl.style.transform = `translate3d(${tx}px,0,0)`;
    }
    this.setModesHidden(!isResting && this.modesW > 0 && tx < this.modesW + 6);
  }

  setZMeta(mode, color, boldTxt, labelTxt) {
    if (!this.zmetaEl) return;
    const key = `${mode || ''}|${color || ''}|${boldTxt || ''}|${labelTxt || ''}`;
    if (key === this.lastZMetaKey) return;
    this.lastZMetaKey = key;
    const nodes = this.zmetaNodes;
    const { ico, val, lbl } = nodes;
    if (ico) {
      if (mode && color) {
        if (nodes.lastMode !== mode) {
          ico.innerHTML = modeSvgMarkup(mode);
          nodes.lastMode = mode;
        }
        ico.style.color = color;
        ico.style.display = 'inline-flex';
      } else {
        ico.style.display = 'none';
      }
    }
    if (val) {
      val.hidden = !boldTxt;
      val.textContent = boldTxt || '';
    }
    if (lbl) {
      lbl.hidden = !labelTxt;
      lbl.textContent = labelTxt || '';
    }
  }

  setFooter(html) {
    if (!this.etEl || html === this.lastFooterHtml) return;
    this.lastFooterHtml = html;
    this.etEl.innerHTML = html;
  }

  drawNow() {
    if (this.destroyed || !this.ctx) return;
    if (!this.cssW || !this.cssH) {
      if (!this.measure()) return;
    }

    const ctx = this.ctx;
    const W = this.cssW;
    const H = this.cssH;
    const pw = this.canvas.width;
    const ph = this.canvas.height;
    const dark = DARK();
    const cas = CAS();
    this.renderModeLegend();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    ctx.setTransform(pw / W, 0, 0, ph / H, 0, 0);

    const baseY = H - PAD_BOT;
    const plotW = Math.max(1, W - PAD_X * 2);
    const plotH = Math.max(1, baseY - PAD_TOP);

    if (this.customSeg) {
      const z = this.customSeg;
      const col = modeColor(z.m, z.cc, this.data.fallbackCc);
      const yMin = z.yDomain[0];
      const ySpanC = Math.max(1e-4, z.yDomain[1] - yMin);
      const toXC = f => PAD_X + f * plotW;
      const toYC = v => baseY - ((v - yMin) / ySpanC) * plotH;
      const h = z.h;
      const m = h.length;
      const yPeakC = clamp(toYC(z.maxH), PAD_TOP, baseY - 2);
      const grad = ctx.createLinearGradient(0, yPeakC, 0, baseY);
      grad.addColorStop(0, rgba(col, 1));
      grad.addColorStop(1, rgba(col, 0));

      ctx.beginPath();
      ctx.moveTo(PAD_X, baseY);
      for (let j = 0; j < m; j++) ctx.lineTo(toXC(j / (m - 1)), toYC(h[j]));
      ctx.lineTo(PAD_X + plotW, baseY);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.35;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let j = 0; j < m; j++) {
        const px = toXC(j / (m - 1));
        const py = toYC(h[j]);
        if (j === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();

      const epPts = [
        [toXC(0), toYC(h[0])],
        [toXC(1), toYC(h[m - 1])]
      ];
      for (let k = 0; k < epPts.length; k++) {
        ctx.fillStyle = cas;
        ctx.beginPath();
        ctx.arc(epPts[k][0], epPts[k][1], 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(epPts[k][0], epPts[k][1], 2.1, 0, Math.PI * 2);
        ctx.fill();
      }

      if (this.hoverX !== null) {
        const hit = this.sampleAtCanvasFrac(this.hoverX);
        if (hit) {
          const cx = toXC(this.hoverX);
          const cy = toYC(hit.elev);
          ctx.save();
          ctx.strokeStyle = rgba(col, dark ? 0.55 : 0.45);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(Math.round(cx) + 0.5, 0);
          ctx.lineTo(Math.round(cx) + 0.5, baseY);
          ctx.stroke();
          ctx.restore();
          this.drawActiveBadge(ctx, cx, cy, z.m, col, cas, 1, W, H);
          if (this.isMapActive()) {
            const stepPos = mapSegFracToStep(z, hit.lf);
            if (stepPos) syncRouteScrub(this, this.key, z.ti, stepPos.stepIdx, stepPos.stepFrac);
          }
          const kmTxt = z.km > 0 ? `· ${fmtKm(hit.kmAt)}` : '';
          this.setZMeta(z.m, col, `${fmtM(hit.elev)} м`, kmTxt);
          this.updateZoomFooter(z);
        }
        return;
      }

      this.setZMeta(z.m, col, '', z.n);
      this.updateZoomFooter(z);
      if (z.maxH - z.minH >= 15 && z.peakIdx > 0 && z.peakIdx < m - 1) {
        this.drawPeakDot(ctx, toXC(z.peakIdx / (m - 1)), toYC(z.maxH), col, cas);
      }
      return;
    }

    if (this.data.empty) {
      const col = CC(this.data.fallbackCc);
      const yFlat = PAD_TOP + plotH * 0.68;
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(PAD_X, yFlat);
      ctx.lineTo(W - PAD_X, yFlat);
      ctx.stroke();
      ctx.restore();
      this.setTip('', '', '', '', 0);
      this.setFooter(`<span>${escH(this.data.flatLabel)}</span>`);
      return;
    }

    const segs = this.data.segs;
    const vp = this.getViewport();
    const ySpan = Math.max(1e-4, vp.yMax - vp.yMin);
    const toX = u => PAD_X + ((u - vp.x0) / vp.w) * plotW;
    const toY = v => baseY - ((v - vp.yMin) / ySpan) * plotH;

    const isZooming = this.morphSegIdx >= 0 && this.morphP > 0;
    const isZoomed = this.zoomSegIdx >= 0;
    const hoveringFull = !isZoomed && this.hoverX !== null && this.hoverSegIdx >= 0;
    const clipActive = this.revealX < 0.9999;

    ctx.save();
    if (clipActive) {
      const clipX = clamp(toX(this.revealX), 0, W);
      ctx.beginPath();
      ctx.rect(0, 0, clipX, H);
      ctx.clip();
    }

    // 1. Highlighted segment backdrop wash when hovering in multi-segment full-day mode
    if (hoveringFull && segs.length > 1 && this.morphP === 0) {
      const hs = segs[this.hoverSegIdx];
      if (hs) {
        const hx0 = toX(hs.x0);
        const hx1 = toX(hs.x1);
        const hCol = modeColor(hs.m, hs.cc, this.data.fallbackCc);
        ctx.save();
        ctx.fillStyle = rgba(hCol, dark ? 0.14 : 0.1);
        ctx.beginPath();
        const rx = Math.max(PAD_X, hx0);
        const rw = Math.max(2, Math.min(W - PAD_X, hx1) - rx);
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(rx, 1, rw, baseY - 1, 5);
        } else {
          ctx.rect(rx, 1, rw, baseY - 1);
        }
        ctx.fill();
        ctx.restore();
      }
    }

    // 2. Segment gradient area fills (height-proportional: 100% saturated at visible peak, 0% at bottom)
    const morphSeg = isZooming ? segs[this.morphSegIdx] : null;
    let visMaxElev = this.data.dayMax;
    if (morphSeg) {
      visMaxElev = lerp(this.data.dayMax, morphSeg.maxH, this.morphP);
    } else if (isZoomed && segs[this.zoomSegIdx]) {
      visMaxElev = segs[this.zoomSegIdx].maxH;
    } else if (this.animY && !isZooming && !isZoomed && this.hoverX === null) {
      visMaxElev = this.animY.peak;
    }
    const yPeak = clamp(toY(visMaxElev), PAD_TOP, baseY - 2);

    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (seg.x1 < vp.x0 - 0.05 || seg.x0 > vp.x1 + 0.05) continue;

      let alphaMul = 1;
      if (isZooming && i !== this.morphSegIdx) {
        alphaMul = Math.max(0, 1 - this.morphP * 1.45);
      } else if (hoveringFull && segs.length > 1 && i !== this.hoverSegIdx) {
        alphaMul = 0.3;
      }
      if (alphaMul <= 0.01) continue;

      const col = modeColor(seg.m, seg.cc, this.data.fallbackCc);
      const grad = ctx.createLinearGradient(0, yPeak, 0, baseY);
      grad.addColorStop(0, rgba(col, 1 * alphaMul));
      grad.addColorStop(1, rgba(col, 0));

      const h = seg.h;
      const m = h.length;
      const sx0 = toX(seg.x0);
      const sx1 = toX(seg.x1);
      // Tiny 0.4px overlap between adjacent fills prevents sub-pixel seam hairlines
      const fillRight = i < segs.length - 1 ? sx1 + 0.4 : sx1;

      ctx.beginPath();
      ctx.moveTo(sx0, baseY);
      for (let j = 0; j < m; j++) {
        const px = j === m - 1 ? fillRight : lerp(sx0, sx1, j / (m - 1));
        ctx.lineTo(px, toY(h[j]));
      }
      ctx.lineTo(fillRight, baseY);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // 3. Subtle vertical dividers between adjacent segments (fade out cleanly on zoom)
    const divAlpha = isZooming ? Math.max(0, 1 - this.morphP * 2.2) : 1;
    if (segs.length > 1 && divAlpha > 0.02) {
      ctx.save();
      ctx.strokeStyle = dark
        ? `rgba(255,255,255,${(0.15 * divAlpha).toFixed(3)})`
        : `rgba(46,32,26,${(0.13 * divAlpha).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2.5]);
      for (let i = 0; i < segs.length - 1; i++) {
        const bx = Math.round(toX(segs[i].x1)) + 0.5;
        if (bx < PAD_X || bx > W - PAD_X) continue;
        const h0 = segs[i].h;
        const h1 = segs[i + 1].h;
        const hBound = Math.min(h0[h0.length - 1], h1[0]);
        const byTop = Math.max(PAD_TOP, Math.min(baseY, toY(hBound) + 1.5));
        if (baseY - byTop < 2) continue;
        ctx.beginPath();
        ctx.moveTo(bx, byTop);
        ctx.lineTo(bx, baseY);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Segment elevation curves (mode-colored)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (seg.x1 < vp.x0 - 0.05 || seg.x0 > vp.x1 + 0.05) continue;

      let strokeAlpha = 1;
      if (isZooming && i !== this.morphSegIdx) {
        strokeAlpha = Math.max(0, 1 - this.morphP * 1.4);
      } else if (hoveringFull && segs.length > 1 && i !== this.hoverSegIdx) {
        strokeAlpha = 0.34;
      }
      if (strokeAlpha <= 0.01) continue;

      const col = modeColor(seg.m, seg.cc, this.data.fallbackCc);
      const isFocused = (hoveringFull && i === this.hoverSegIdx) || (isZooming && i === this.morphSegIdx);
      const h = seg.h;
      const m = h.length;
      const sx0 = toX(seg.x0);
      const sx1 = toX(seg.x1);

      ctx.save();
      ctx.strokeStyle = col;
      ctx.globalAlpha = strokeAlpha;
      ctx.lineWidth = isFocused ? 2.35 : 1.85;
      ctx.beginPath();
      for (let j = 0; j < m; j++) {
        const px = lerp(sx0, sx1, j / (m - 1));
        const py = toY(h[j]);
        if (j === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore(); // end reveal clip

    // 5. Zoomed-in subtle start & finish anchor dots
    if (this.morphSegIdx >= 0 && this.morphP > 0.65) {
      const z = segs[this.morphSegIdx];
      if (z) {
        const epA = clamp((this.morphP - 0.65) / 0.35, 0, 1);
        const col = modeColor(z.m, z.cc, this.data.fallbackCc);
        const pts = [
          [toX(z.x0), toY(z.h[0])],
          [toX(z.x1), toY(z.h[z.h.length - 1])]
        ];
        ctx.save();
        ctx.globalAlpha = epA;
        for (let k = 0; k < pts.length; k++) {
          ctx.fillStyle = cas;
          ctx.beginPath();
          ctx.arc(pts[k][0], pts[k][1], 3.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(pts[k][0], pts[k][1], 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 6. Active overlay: Manual scrub > Playback playhead > Resting peak marker
    if (this.hoverX !== null) {
      const hit = this.sampleAtCanvasFrac(this.hoverX);
      if (hit) {
        const cx = PAD_X + this.hoverX * plotW;
        const cy = toY(hit.elev);

        // Crisp vertical scrub hairline
        ctx.save();
        ctx.strokeStyle = rgba(hit.color, dark ? 0.55 : 0.45);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(cx) + 0.5, 0);
        ctx.lineTo(Math.round(cx) + 0.5, baseY);
        ctx.stroke();
        ctx.restore();

        this.drawActiveBadge(ctx, cx, cy, hit.seg.m, hit.color, cas, 1, W, H);

        // GPS-locked live route scrub on the map (synced 1:1 with cursor altitude)
        if (this.isMapActive()) {
          const stepPos = mapSegFracToStep(hit.seg, hit.lf);
          if (stepPos) {
            const scopeTi = isZoomed && segs[this.zoomSegIdx] ? segs[this.zoomSegIdx].ti : null;
            syncRouteScrub(this, this.key, scopeTi, stepPos.stepIdx, stepPos.stepFrac);
          }
        }

        if (isZoomed) {
          const kmTxt = hit.seg.km > 0 ? `· ${fmtKm(hit.kmAt)}` : '';
          this.setZMeta(hit.seg.m, hit.color, `${fmtM(hit.elev)} м`, kmTxt);
          this.updateZoomFooter(segs[this.zoomSegIdx]);
        } else {
          const nameTxt = segs.length > 1 ? `· ${hit.seg.n}` : '';
          this.setTip(hit.seg.m, hit.color, `${fmtM(hit.elev)} м`, nameTxt, cx);
          this.updateHoverFooter(hit.seg);
        }
      }
      return;
    }

    if (this.animActive || this.headFade > 0.01) {
      const a = this.animActive ? 1 : this.headFade;
      if (this.revealX > 0.002) {
        const hit = this.sampleAtU(this.revealX);
        if (hit) {
          const cx = toX(this.revealX);
          const cy = toY(hit.elev);
          this.drawActiveBadge(ctx, cx, cy, hit.seg.m, hit.color, cas, a, W, H);
          if (this.animActive) {
            const nameTxt = segs.length > 1 ? `· ${hit.seg.n}` : '';
            this.setTip(hit.seg.m, hit.color, `${fmtM(hit.elev)} м`, nameTxt, cx);
          } else {
            this.updateRestingTip(toX);
          }
        }
      } else {
        this.setTip('', '', '', '', 0);
      }
      this.updateDefaultFooter();
      return;
    }

    if (isZoomed) {
      const z = segs[this.zoomSegIdx];
      if (z) {
        const col = modeColor(z.m, z.cc, this.data.fallbackCc);
        this.setZMeta(z.m, col, '', z.n);
        this.updateZoomFooter(z);
        // Subtle peak dot inside zoomed segment if non-flat
        if (z.maxH - z.minH >= 15 && z.peakIdx > 0 && z.peakIdx < z.h.length - 1) {
          const pFrac = z.peakIdx / (z.h.length - 1);
          const px = toX(lerp(z.x0, z.x1, pFrac));
          const py = toY(z.maxH);
          this.drawPeakDot(ctx, px, py, col, cas);
        }
      }
      return;
    }

    // Resting full-day state: peak dot + peak altitude readout + default footer
    const dh = this.data.dayMax - this.data.dayMin;
    if (dh >= 15) {
      const peakSeg = segs[this.data.peakSegIdx];
      const pCol = modeColor(peakSeg.m, peakSeg.cc, this.data.fallbackCc);
      const px = toX(this.data.peakU);
      const py = toY(this.data.peakH);
      this.drawPeakDot(ctx, px, py, pCol, cas);
    }
    this.updateRestingTip(toX);
    this.updateDefaultFooter();
  }

  drawActiveBadge(ctx, x, y, mode, col, cas, alpha, W, H) {
    if (alpha <= 0.01) return;
    const pad = BADGE_R + 3;
    const bx = clamp(x, pad, Math.max(pad, W - pad));
    const by = clamp(y, pad, Math.max(pad, H - pad));
    drawModeBadge(ctx, bx, by, mode, col, cas, BADGE_R, alpha);
  }

  drawPeakDot(ctx, x, y, col, cas) {
    ctx.save();
    ctx.fillStyle = cas;
    ctx.beginPath();
    ctx.arc(x, y, 4.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x, y, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  updateRestingTip(toX) {
    const dh = this.data.dayMax - this.data.dayMin;
    if (dh < 15) {
      this.setTip('', '', '', '', 0, true);
      return;
    }
    const px = toX(this.data.peakU);
    this.setTip('', '', `${fmtM(this.data.peakH)} м`, '', px, true);
  }

  updateDefaultFooter() {
    const { dayMin, dayMax, dayUp } = this.data;
    this.setFooter(
      `<span>мин ${fmtM(dayMin)} м</span><span>набор ${fmtM(dayUp)} м</span><span>макс ${fmtM(dayMax)} м</span>`
    );
  }

  updateHoverFooter(seg) {
    const upDn =
      seg.up >= 10 && seg.dn >= 10
        ? `↑${fmtM(seg.up)} ↓${fmtM(seg.dn)} м`
        : seg.up >= 10
          ? `↑${fmtM(seg.up)} м`
          : seg.dn >= 10
            ? `↓${fmtM(seg.dn)} м`
            : `перепад ${fmtM(seg.maxH - seg.minH)} м`;
    const rng = seg.minH === seg.maxH ? `${fmtM(seg.maxH)} м` : `${fmtM(seg.minH)}–${fmtM(seg.maxH)} м`;
    this.setFooter(`<span>${fmtKm(seg.km)}</span><span>${upDn}</span><span>${rng}</span>`);
  }

  updateZoomFooter(seg) {
    if (!seg) return;
    const dist = seg.km > 0 ? fmtKm(seg.km) : `${fmtM(seg.h[0])} → ${fmtM(seg.h[seg.h.length - 1])} м`;
    const upDn =
      seg.up >= 10 && seg.dn >= 10
        ? `↑${fmtM(seg.up)} ↓${fmtM(seg.dn)} м`
        : seg.up >= 10
          ? `набор ${fmtM(seg.up)} м`
          : seg.dn >= 10
            ? `спуск ${fmtM(seg.dn)} м`
            : `ровно`;
    const rng = seg.minH === seg.maxH ? `${fmtM(seg.maxH)} м` : `${fmtM(seg.minH)}–${fmtM(seg.maxH)} м`;
    this.setFooter(`<span>${dist}</span><span>${upDn}</span><span>${rng}</span>`);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.ac.abort();
    this.cancelFade();
    this.cancelMorph();
    this.animY = null;
    this.animYEndFrom = null;
    if (this.drawRaf) {
      cancelAnimationFrame(this.drawRaf);
      this.drawRaf = 0;
    }
    if (_resizeObs && this.elcEl) {
      try {
        _resizeObs.unobserve(this.elcEl);
      } catch (e) {}
    }
    if (_activeZoomChart === this) _activeZoomChart = null;
    if (_scrubOwner === this) syncRouteScrub(this, null, null, -1, 0);
    if (_hlOwner === this) syncMapHighlight(this, this.key, null);
    _charts.delete(this);
  }
}

function ensureGlobals() {
  if (_globalsBound) return;
  _globalsBound = true;

  if (typeof ResizeObserver === 'function') {
    _resizeObs = new ResizeObserver(entries => {
      for (let i = 0; i < entries.length; i++) {
        const el = entries[i].target;
        for (const ch of _charts) {
          if (ch.elcEl === el) {
            if (ch.measure()) ch.scheduleDraw();
            break;
          }
        }
      }
    });
  }

  onRouteAnimProgress(st => {
    for (const ch of _charts) {
      if (!ch.root.isConnected) continue;
      ch.onAnimEvent(st);
    }
  });

  addEventListener('themechange', () => {
    for (const ch of _charts) {
      if (ch.root.isConnected && !ch.destroyed) ch.drawNow();
    }
  });

  // Open / switch zoomed elevation segment when clicking a route pill on the map
  addEventListener('eurotour:elev-zoom', e => {
    const detail = e && e.detail;
    if (!detail) return;
    const key = detail.key != null ? String(detail.key) : '';
    const customSeg = detail.customSeg && Array.isArray(detail.customSeg.h) ? detail.customSeg : null;
    const segIdx = customSeg ? -1 : Math.trunc(Number(detail.segIdx));
    if (!customSeg && (!Number.isFinite(segIdx) || segIdx < 0)) return;
    let target = null;
    for (const ch of _charts) {
      if (!ch.root.isConnected || (!customSeg && ch.data.empty)) continue;
      if (key && ch.key === key && ch.isMapActive()) {
        target = ch;
        break;
      }
      if (!key && ch.isMapActive()) {
        target = ch;
      }
    }
    if (!target && key) {
      for (const ch of _charts) {
        if (ch.root.isConnected && (customSeg || !ch.data.empty) && ch.key === key) {
          target = ch;
          break;
        }
      }
    }
    if (!target) return;
    if (customSeg) {
      target.zoomIntoCustom(customSeg);
      return;
    }
    if (segIdx >= target.data.segs.length) return;
    target.zoomInto(segIdx);
  });

  // Track real pointer drags so panning the map never collapses a zoomed elevation chart
  document.addEventListener(
    'pointerdown',
    e => {
      _docDownX = e.clientX;
      _docDownY = e.clientY;
      _docDownTs = performance.now();
      _docDownActive = true;
      _docWasDrag = false;
    },
    true
  );
  document.addEventListener(
    'pointermove',
    e => {
      if (!_docDownActive || _docWasDrag) return;
      if (Math.hypot(e.clientX - _docDownX, e.clientY - _docDownY) >= TAP_SLOP_PX) {
        _docWasDrag = true;
      }
    },
    true
  );
  document.addEventListener(
    'pointerup',
    () => {
      _docDownActive = false;
    },
    true
  );
  document.addEventListener(
    'pointercancel',
    () => {
      _docDownActive = false;
      _docWasDrag = false;
    },
    true
  );

  // Capture-phase outside click collapses zoomed elevation chart cleanly (ignoring route pills, zoom controls & drags)
  document.addEventListener(
    'click',
    e => {
      const wasDrag = _docWasDrag && performance.now() - _docDownTs < 1500;
      _docWasDrag = false;
      _docDownActive = false;
      if (!_activeZoomChart) return;
      if (!_activeZoomChart.root.isConnected) {
        _activeZoomChart = null;
        return;
      }
      if (_activeZoomChart.root.contains(e.target)) return;
      if (wasDrag) return;
      if (e.target && e.target.closest && e.target.closest(OUTSIDE_IGNORE_SEL)) return;
      const skipRestore = !!(e.target && e.target.closest && e.target.closest(NO_RESTORE_SEL));
      _activeZoomChart.collapseZoom({ restoreBounds: !skipRestore });
    },
    true
  );

  // Capture-phase Escape collapses zoomed chart before main.js eurotourBack() exits the day
  document.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Escape' || !_activeZoomChart) return;
      if (!_activeZoomChart.root.isConnected) {
        _activeZoomChart = null;
        return;
      }
      const sheet = document.getElementById('sheet');
      const pop = document.getElementById('pop');
      if ((sheet && sheet.classList.contains('on')) || (pop && pop.classList.contains('on'))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      _activeZoomChart.collapseZoom({ restoreBounds: true });
    },
    true
  );
}

export function elevMarkup(key, walk = false) {
  return `<div class="elv" data-elv="${escAttr(key)}"${walk ? ' data-walk="1"' : ''}><div class="elv-hd"><button type="button" class="elv-back" hidden aria-label="Вернуться ко всему дню">← Весь день</button><div class="elv-modes" aria-hidden="true"></div><div class="elv-tip"></div><div class="elv-zmeta" hidden></div></div><div class="elc"><canvas class="elv-cv" aria-label="Профиль высот"></canvas></div><div class="et"></div></div>`;
}

export function cleanupElevCharts(container = null) {
  for (const ch of [..._charts]) {
    if (!container || !ch.root.isConnected || container.contains(ch.root)) {
      ch.destroy();
    }
  }
  if (!container) {
    clearAllRouteScrubs();
    clearAllMapHighlights();
  }
}

export function syncElevActiveView(activeKey = null) {
  for (const ch of [..._charts]) {
    if (!ch.root.isConnected) {
      ch.destroy();
      continue;
    }
    if (ch.customSeg || ch.zoomSegIdx >= 0 || ch.morphP > 0) {
      ch.snapUnzoom(true);
    }
    ch.hoverX = null;
    ch.hoverSegIdx = -1;
    if (!activeKey || ch.key !== activeKey) {
      ch.cancelFade();
      ch.animActive = false;
      ch.revealX = 1;
      ch.headFade = 0;
      ch.animY = null;
      ch.animYEndFrom = null;
      ch.scheduleDraw();
    }
  }
  if (!activeKey || (_lastScrubKey && _lastScrubKey !== activeKey)) {
    clearAllRouteScrubs();
  }
  if (!activeKey || (_lastHlKey && _lastHlKey !== activeKey)) {
    clearAllMapHighlights();
  }
}

export function mountElevCharts(container = document) {
  ensureGlobals();
  const root = container || document;

  // Prune stale/disconnected charts or any previously mounted inside this container
  for (const ch of [..._charts]) {
    if (!ch.root.isConnected || (root !== document && root.contains(ch.root))) {
      ch.destroy();
    }
  }

  const nodes = root.querySelectorAll ? root.querySelectorAll('.elv[data-elv]') : [];
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    let existing = false;
    for (const ch of _charts) {
      if (ch.root === el) {
        existing = true;
        break;
      }
    }
    if (existing) continue;
    _charts.add(new ElevChart(el));
  }
}
