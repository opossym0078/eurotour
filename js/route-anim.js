// Eurotour · Continuous base-to-base Canvas route drawing animation engine

import { S, DARK, CAS, CC, RM } from './state.js';
import { trimEnds, sliceTrim } from './geo.js';
import { D } from './data.js';

const MIN_TOTAL_MS = 1350;
const MAX_TOTAL_MS = 3300;
const DOT_FADE_MS = 120;
const MIN_FWD_STEP_MS = 68;
const MIN_RET_STEP_MS = 45;
const MIN_WEIGHT_PX = 14;
const RETURN_WEIGHT_SCALE = 0.5;
const WEIGHT_EXP = 0.72;
const WAVE_SPEED_PX_S = 105;
const WAVE_PAUSE_PX = 56;
const WAVE_TRAIN_GAP_PX = 480;

// 24x24 Lucide-aligned Path2D vector icon definitions for transport-mode badges
// (shared by map route playback, live map scrub beacon, and elevation chart cursor)
const MODE_ICON_DEFS = {
  car: {
    d: 'M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2M9 17h6M9 17a2 2 0 1 1-4 0a2 2 0 1 1 4 0M19 17a2 2 0 1 1-4 0a2 2 0 1 1 4 0',
    cx: 12,
    cy: 13
  },
  rail: {
    d: 'M6 3h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM4 11h16M12 3v8M8 19l-2 3M18 22l-2-3M8 15h.01M16 15h.01',
    cx: 12,
    cy: 12.3
  },
  metro: {
    d: 'M8 3h8a4 4 0 0 1 4 4v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a4 4 0 0 1 4-4ZM4 11.5h16M8.5 15.5h.01M15.5 15.5h.01M8 19l-2 3M16 19l2 3',
    cx: 12,
    cy: 12.3
  },
  bus: {
    d: 'M8 6v6M15 6v6M2 12h19.6M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3M9 18h5M9 18a2 2 0 1 1-4 0a2 2 0 1 1 4 0M18 18a2 2 0 1 1-4 0a2 2 0 1 1 4 0',
    cx: 12,
    cy: 13
  },
  walk: {
    d: 'M15 4a2 2 0 1 1-4 0a2 2 0 1 1 4 0M7 21l3-6 2 2 1 4M14 14l-2-4-4 2-2-2M14 10l3 2 2-1',
    cx: 12.3,
    cy: 11.6
  },
  lift: {
    d: 'M2 7L22 3M12 5v6M6.5 11h11a2.5 2.5 0 0 1 2.5 2.5v5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-5A2.5 2.5 0 0 1 6.5 11ZM4 16h16M12 11v5',
    cx: 12,
    cy: 12.2
  },
  boat: {
    d: 'M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1 .6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1M19.38 20A11.6 11.6 0 0 0 21 14l-9-4-9 4c0 2.9.94 5.34 2.81 7.76M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6M12 10v4M12 2v3',
    cx: 12,
    cy: 12.2
  },
  snow: {
    d: 'M2 12h20M12 2v20M20 16l-4-4 4-4M4 8l4 4-4 4M16 4l-4 4-4-4M8 20l4-4 4 4',
    cx: 12,
    cy: 12
  }
};

const MODE_ICON_CACHE = new Map();

function normalizeBadgeMode(mode) {
  const m = String(mode || 'car').toLowerCase();
  if (m === 'xfer' || m === 'wlk') return 'walk';
  if (m === 'trn' || m === 'train') return 'rail';
  if (m === 'cbl' || m === 'cable') return 'lift';
  if (m === 'shp' || m === 'ferry') return 'boat';
  return MODE_ICON_DEFS[m] ? m : 'car';
}

function getModeIconSpec(mode) {
  const key = normalizeBadgeMode(mode);
  let hit = MODE_ICON_CACHE.get(key);
  if (hit !== undefined) return hit;
  const def = MODE_ICON_DEFS[key];
  if (!def || typeof Path2D === 'undefined') {
    hit = null;
  } else {
    try {
      hit = { path: new Path2D(def.d), cx: def.cx, cy: def.cy };
    } catch (e) {
      hit = null;
    }
  }
  MODE_ICON_CACHE.set(key, hit);
  return hit;
}

let _animId = 0;
let _active = null;
const _listeners = new Set();
let _lastState = {
  key: null,
  phase: 'idle',
  progress: 0,
  stepIdx: -1,
  stepFrac: 0,
  stepSpans: []
};

function emitAnimState(next) {
  _lastState = next;
  if (!_listeners.size) return;
  for (const fn of _listeners) {
    try {
      fn(next);
    } catch (e) {}
  }
}

export function onRouteAnimProgress(fn) {
  if (typeof fn !== 'function') return () => {};
  _listeners.add(fn);
  return () => {
    _listeners.delete(fn);
  };
}

export function getRouteAnimState() {
  return _lastState;
}

function easeJourney(t, singleStep) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (singleStep) {
    // Smooth ease-in-out cubic for single-segment legs
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
  // Gentle S-curve blend so departure/arrival feel organic while keeping mid-day legible
  const sine = 0.5 - 0.5 * Math.cos(Math.PI * t);
  return 0.65 * t + 0.35 * sine;
}

function edgeCcForSeg(sg, edgeIdx, fallbackCc) {
  const cs = sg && sg.cs;
  if (Array.isArray(cs) && cs.length) {
    for (let i = 0; i < cs.length; i++) {
      const [c, a, b] = cs[i];
      if (edgeIdx >= a && edgeIdx < b) return c || fallbackCc;
    }
    for (let i = 0; i < cs.length; i++) {
      const [c, a, b] = cs[i];
      if (edgeIdx >= a && edgeIdx <= b) return c || fallbackCc;
    }
  }
  return fallbackCc;
}

function styleForSeg(sg, fallbackCc, past) {
  const kind = (sg && sg.kind) || 'car';
  const grey = past ? S.GREY : null;
  if (kind === 'xfer') {
    return {
      mode: 'xfer',
      casW: 6.5,
      casOp: 0.9,
      fgW: 3,
      fgOp: past ? 0.65 : 1,
      dash: [3, 6],
      ov: null,
      dot: null,
      colorForEdge: edgeIdx => grey || CC(edgeCcForSeg(sg, edgeIdx, fallbackCc))
    };
  }
  const isRail = kind === 'rail';
  const isMetro = kind === 'metro';
  const isBus = kind === 'bus';
  return {
    mode: kind,
    casW: isRail ? 10.5 : isMetro || isBus ? 9.5 : 10,
    casOp: 1,
    fgW: isRail ? 5.8 : isMetro ? 4.6 : isBus ? 4.8 : 5.5,
    fgOp: past ? 0.6 : 1,
    dash: isBus ? [12, 4] : null,
    ov: isRail
      ? {
          color: () => (DARK() ? '#1c1917' : '#fff'),
          w: 3.0,
          op: 0.92,
          dash: [8, 8],
          cap: 'butt'
        }
      : isMetro
        ? {
            color: () => (DARK() ? '#1c1917' : '#fff'),
            w: 1.5,
            op: 0.75,
            dash: [4, 5],
            cap: 'round'
          }
        : null,
    dot: null,
    colorForEdge: edgeIdx => grey || CC(edgeCcForSeg(sg, edgeIdx, fallbackCc))
  };
}

function styleForWalk(w, fallbackCc) {
  const isXfer = w && w.kind === 'xfer';
  const cc = (w && w.cc) || fallbackCc;
  return {
    mode: isXfer ? 'xfer' : 'walk',
    casW: isXfer ? 6.5 : 6,
    casOp: isXfer ? 0.9 : 0.72,
    fgW: isXfer ? 3 : 3.2,
    fgOp: 1,
    dash: isXfer ? [3, 6] : [0.5, 7],
    ov: null,
    dot: null,
    colorForEdge: () => CC(cc)
  };
}

function styleForLift(lf, fallbackCc) {
  const kind = (lf && lf.kind) || 'lift';
  const isBoat = kind === 'boat';
  const isSnow = kind === 'snow';
  const cc = (lf && lf.cc) || fallbackCc;
  if (isBoat) {
    return {
      mode: 'boat',
      casW: 6.5,
      casOp: 0.88,
      fgW: 3.2,
      fgOp: 0.95,
      dash: [6, 5, 2, 5],
      ov: null,
      dot: null,
      colorForEdge: () => CC(cc)
    };
  }
  if (isSnow) {
    return {
      mode: 'snow',
      casW: 6.5,
      casOp: 0.84,
      fgW: 3.4,
      fgOp: 0.95,
      dash: [8, 6],
      ov: null,
      dot: null,
      colorForEdge: () => CC(cc)
    };
  }
  return {
    mode: 'lift',
    casW: 6.5,
    casOp: 0.84,
    fgW: 2.2,
    fgOp: 0.95,
    dash: null,
    ov: null,
    dot: {
      color: () => CC(cc),
      w: 5.4,
      op: 0.95,
      dash: [0.1, 14]
    },
    colorForEdge: () => CC(cc)
  };
}

function resolveTupleSlice(tuple, n) {
  if (n < 2) return null;
  if (tuple.length >= 4) {
    const a = Math.max(0, Math.min(n - 1, Math.trunc(Number(tuple[2]))));
    const b = Math.max(0, Math.min(n - 1, Math.trunc(Number(tuple[3]))));
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return null;
    return { a, b };
  }
  if (tuple.length === 3 && Number(tuple[2]) === -1) {
    return { a: n - 1, b: 0 };
  }
  return { a: 0, b: n - 1 };
}

function markEdgeCoverage(edgeMap, key, n, lo, hi) {
  const edgeCount = n - 1;
  if (edgeCount <= 0 || hi <= lo) return false;
  let arr = edgeMap.get(key);
  if (!arr) {
    arr = new Uint8Array(edgeCount);
    edgeMap.set(key, arr);
  }
  const span = hi - lo;
  let covered = 0;
  for (let e = lo; e < hi; e++) {
    if (arr[e]) covered++;
  }
  const isReturn = covered === span;
  for (let e = lo; e < hi; e++) arr[e] = 1;
  return isReturn;
}

export function buildDayTimeline(dayKey, { segs = [], walks = [], walkTrims = [], lifts = [], baseCc = 'fr' } = {}) {
  const rawSeq = D.TIMELINE && Array.isArray(D.TIMELINE[dayKey]) && D.TIMELINE[dayKey].length ? D.TIMELINE[dayKey] : null;
  const tuples = rawSeq
    ? rawSeq
    : [
        ...segs.map((_, i) => ['s', i]),
        ...walks.map((_, i) => ['w', i]),
        ...lifts.map((_, i) => ['l', i])
      ];

  const steps = [];
  const edgeMap = new Map();

  for (let i = 0; i < tuples.length; i++) {
    const t = tuples[i];
    if (!Array.isArray(t) || t.length < 2) continue;
    const kind = t[0];
    const idx = Math.trunc(Number(t[1]));
    if (!Number.isFinite(idx) || idx < 0) continue;

    let raw = null;
    let tsPx = 0;
    let tePx = 0;
    let style = null;

    if (kind === 's') {
      const sg = segs[idx];
      if (!sg || !Array.isArray(sg.p) || sg.p.length < 2) continue;
      raw = sg.p;
      tsPx = sg.ts ? 11 : 0;
      tePx = sg.te ? 11 : 0;
      style = styleForSeg(sg, baseCc, false);
    } else if (kind === 'w') {
      const w = walks[idx];
      if (!w || !Array.isArray(w.c) || w.c.length < 2) continue;
      raw = w.c;
      const tr = walkTrims[idx];
      tsPx = tr ? tr.tsPx || 0 : 0;
      tePx = tr ? tr.tePx || 0 : 0;
      style = styleForWalk(w, baseCc);
    } else if (kind === 'l') {
      const lf = lifts[idx];
      if (!lf || !Array.isArray(lf.c) || lf.c.length < 2) continue;
      raw = lf.c;
      tsPx = lf.ts ? 10 : 0;
      tePx = lf.te ? 10 : 0;
      style = styleForLift(lf, baseCc);
    } else {
      continue;
    }

    const slice = resolveTupleSlice(t, raw.length);
    if (!slice) continue;
    const lo = Math.min(slice.a, slice.b);
    const hi = Math.max(slice.a, slice.b);
    const rev = slice.a > slice.b;
    const isReturn = markEdgeCoverage(edgeMap, `${kind}:${idx}`, raw.length, lo, hi);

    steps.push({
      stepIdx: i,
      refType: kind,
      refIdx: idx,
      raw,
      lo,
      hi,
      rev,
      tsPx,
      tePx,
      style,
      isReturn
    });
  }

  return { key: dayKey, steps };
}

export function buildSegsTimeline(segs = [], { key = null, fallbackCc = 'fr', past = false } = {}) {
  const steps = [];
  for (let i = 0; i < segs.length; i++) {
    const sg = segs[i];
    if (!sg || !Array.isArray(sg.p) || sg.p.length < 2) continue;
    steps.push({
      stepIdx: i,
      refType: 's',
      refIdx: i,
      raw: sg.p,
      lo: 0,
      hi: sg.p.length - 1,
      rev: false,
      tsPx: sg.ts ? 11 : 0,
      tePx: sg.te ? 11 : 0,
      style: styleForSeg(sg, fallbackCc, past),
      isReturn: false
    });
  }
  return { key, steps };
}

function buildProjectedStep(map, zoom, step) {
  const { raw, lo, hi, rev, tsPx, tePx, style } = step;
  if (!Array.isArray(raw) || hi <= lo) return null;
  const isFull = lo === 0 && hi === raw.length - 1;
  const effTs = lo === 0 ? tsPx : 0;
  const effTe = hi === raw.length - 1 ? tePx : 0;
  const subRaw = isFull ? raw : raw.slice(lo, hi + 1);
  const tr = trimEnds(map, subRaw, zoom, effTs, effTe);
  let pts = sliceTrim(subRaw, 0, subRaw.length - 1, tr);
  let loEff = lo + tr.i0;
  if (pts.length < 2) {
    pts = subRaw.slice();
    loEff = lo;
  }
  if (pts.length < 2) return null;

  // Map each forward edge of `pts` back to its raw edge index for exact country coloring
  const fwdEdgeCount = pts.length - 1;
  const maxRawEdge = Math.min(hi - 1, raw.length - 2);
  const edgeColors = new Array(fwdEdgeCount);
  for (let e = 0; e < fwdEdgeCount; e++) {
    const rawEdge = Math.max(0, Math.min(maxRawEdge, loEff + e));
    edgeColors[e] = style.colorForEdge(rawEdge);
  }

  if (rev) {
    pts = pts.slice().reverse();
    edgeColors.reverse();
  }

  const m = pts.length;
  const xy = new Float32Array(m * 2);
  const cum = new Float32Array(m);
  let prevX = 0;
  let prevY = 0;
  for (let i = 0; i < m; i++) {
    const pt = map.latLngToContainerPoint(pts[i]);
    xy[i * 2] = pt.x;
    xy[i * 2 + 1] = pt.y;
    if (i === 0) {
      cum[0] = 0;
    } else {
      cum[i] = cum[i - 1] + Math.hypot(pt.x - prevX, pt.y - prevY);
    }
    prevX = pt.x;
    prevY = pt.y;
  }

  const pxLen = cum[m - 1];
  const runs = [];
  let rColor = edgeColors[0];
  let rStart = 0;
  for (let e = 1; e < fwdEdgeCount; e++) {
    if (edgeColors[e] !== rColor) {
      runs.push({ color: rColor, i0: rStart, i1: e });
      rColor = edgeColors[e];
      rStart = e;
    }
  }
  runs.push({ color: rColor, i0: rStart, i1: fwdEdgeCount });

  return {
    stepIdx: step.stepIdx != null ? step.stepIdx : 0,
    refType: step.refType || 's',
    refIdx: step.refIdx != null ? step.refIdx : -1,
    rawLen: raw.length,
    lo,
    hi,
    xy,
    cum,
    m,
    pxLen,
    runs,
    edgeColors,
    style,
    isReturn: step.isReturn
  };
}

function dashPeriod(dash) {
  if (!dash || !dash.length) return 0;
  let s = 0;
  for (let i = 0; i < dash.length; i++) s += dash[i];
  return dash.length % 2 === 1 ? s * 2 : s;
}

function traceSubPath(ctx, xy, cum, m, d0, d1) {
  if (d1 <= d0 + 1e-4 || m < 2) return false;
  const maxD = cum[m - 1];
  const sD = Math.max(0, Math.min(maxD, d0));
  const eD = Math.max(sD, Math.min(maxD, d1));
  if (eD <= sD + 1e-4) return false;

  // Locate first segment containing sD
  let i = 0;
  while (i < m - 2 && cum[i + 1] < sD) i++;
  const seg0 = cum[i + 1] - cum[i];
  const t0 = seg0 > 1e-6 ? Math.max(0, Math.min(1, (sD - cum[i]) / seg0)) : 0;
  const sx = xy[i * 2] + t0 * (xy[(i + 1) * 2] - xy[i * 2]);
  const sy = xy[i * 2 + 1] + t0 * (xy[(i + 1) * 2 + 1] - xy[i * 2 + 1]);

  ctx.beginPath();
  ctx.moveTo(sx, sy);

  let k = i + 1;
  while (k < m && cum[k] < eD) {
    ctx.lineTo(xy[k * 2], xy[k * 2 + 1]);
    k++;
  }

  if (k >= m) {
    ctx.lineTo(xy[(m - 1) * 2], xy[(m - 1) * 2 + 1]);
  } else {
    const seg1 = cum[k] - cum[k - 1];
    const t1 = seg1 > 1e-6 ? Math.max(0, Math.min(1, (eD - cum[k - 1]) / seg1)) : 1;
    const ex = xy[(k - 1) * 2] + t1 * (xy[k * 2] - xy[(k - 1) * 2]);
    const ey = xy[(k - 1) * 2 + 1] + t1 * (xy[k * 2 + 1] - xy[(k - 1) * 2 + 1]);
    ctx.lineTo(ex, ey);
  }
  return true;
}

function pointAtDist(step, d) {
  const { xy, cum, m, edgeColors } = step;
  if (d <= 0) return { x: xy[0], y: xy[1], color: edgeColors[0] };
  const maxD = cum[m - 1];
  if (d >= maxD) return { x: xy[(m - 1) * 2], y: xy[(m - 1) * 2 + 1], color: edgeColors[m - 2] };
  let lo = 0;
  let hi = m - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const seg = cum[lo + 1] - cum[lo];
  const t = seg > 1e-6 ? (d - cum[lo]) / seg : 0;
  return {
    x: xy[lo * 2] + t * (xy[(lo + 1) * 2] - xy[lo * 2]),
    y: xy[lo * 2 + 1] + t * (xy[(lo + 1) * 2 + 1] - xy[lo * 2 + 1]),
    color: edgeColors[lo] || edgeColors[0]
  };
}

function strokeCasing(ctx, step, dEnd, boost = false) {
  const { xy, cum, m, style } = step;
  if (dEnd <= 1e-4) return;
  ctx.save();
  ctx.strokeStyle = CAS();
  ctx.lineWidth = boost ? style.casW + 2 : style.casW;
  ctx.globalAlpha = boost ? Math.min(1, style.casOp + 0.12) : style.casOp;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  if (traceSubPath(ctx, xy, cum, m, 0, dEnd)) ctx.stroke();
  ctx.restore();
}

function strokeForeground(ctx, step, dEnd, boost = false) {
  const { xy, cum, m, runs, style } = step;
  if (dEnd <= 1e-4) return;
  const dp = dashPeriod(style.dash);

  ctx.save();
  ctx.lineWidth = boost ? style.fgW + 1.2 : style.fgW;
  ctx.globalAlpha = boost ? 1 : style.fgOp;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(style.dash || []);

  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    const rStart = cum[run.i0];
    if (dEnd <= rStart + 1e-4) break;
    const rEnd = Math.min(dEnd, cum[run.i1]);
    if (rEnd <= rStart + 1e-4) continue;
    ctx.strokeStyle = run.color;
    ctx.lineDashOffset = dp ? rStart % dp : 0;
    if (traceSubPath(ctx, xy, cum, m, rStart, rEnd)) ctx.stroke();
  }
  ctx.restore();

  if (style.ov) {
    ctx.save();
    ctx.strokeStyle = style.ov.color();
    ctx.lineWidth = boost ? style.ov.w + 0.2 : style.ov.w;
    ctx.globalAlpha = boost ? Math.max(0.85, style.ov.op) : style.ov.op;
    ctx.lineCap = style.ov.cap || 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(style.ov.dash || []);
    ctx.lineDashOffset = 0;
    if (traceSubPath(ctx, xy, cum, m, 0, dEnd)) ctx.stroke();
    ctx.restore();
  }

  if (style.dot) {
    ctx.save();
    ctx.strokeStyle = style.dot.color();
    ctx.lineWidth = boost ? style.dot.w + 1 : style.dot.w;
    ctx.globalAlpha = boost ? 1 : style.dot.op;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(style.dot.dash || []);
    ctx.lineDashOffset = 0;
    if (traceSubPath(ctx, xy, cum, m, 0, dEnd)) ctx.stroke();
    ctx.restore();
  }
}

function strokeReturnComet(ctx, step, curDist, tipColor) {
  const { xy, cum, m, pxLen, style } = step;
  if (curDist <= 1e-4 || pxLen <= 1e-4) return;
  const tailLen = Math.min(54, Math.max(16, pxLen * 0.42));
  const d0 = Math.max(0, curDist - tailLen);

  // Outer luminous halo
  ctx.save();
  ctx.strokeStyle = CAS();
  ctx.lineWidth = Math.max(6.5, style.fgW + 3.4);
  ctx.globalAlpha = 0.62;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  if (traceSubPath(ctx, xy, cum, m, d0, curDist)) ctx.stroke();
  ctx.restore();

  // Bright core directional ribbon
  ctx.save();
  ctx.strokeStyle = tipColor;
  ctx.lineWidth = Math.max(3.4, style.fgW * 0.95);
  ctx.globalAlpha = 0.92;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  if (traceSubPath(ctx, xy, cum, m, d0, curDist)) ctx.stroke();
  ctx.restore();
}

export function drawModeBadge(ctx, x, y, mode, color, casColor, r = 11, alpha = 1) {
  if (!ctx || alpha <= 0.01 || !(r > 0)) return;
  const cas = casColor || CAS();
  const col = color || '#e04f33';
  const ringW = Math.max(1.5, Math.min(2.2, r * 0.18));
  const innerR = Math.max(2, r - ringW);

  ctx.save();
  // Soft outer glow halo
  ctx.globalAlpha = 0.22 * alpha;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.arc(x, y, r + Math.min(3.5, r * 0.28), 0, Math.PI * 2);
  ctx.fill();

  // Crisp contrast border ring
  ctx.globalAlpha = 0.98 * alpha;
  ctx.fillStyle = cas;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  // Mode/country-colored circular badge fill
  ctx.globalAlpha = alpha;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.arc(x, y, innerR, 0, Math.PI * 2);
  ctx.fill();

  // Centered crisp white vector transport silhouette
  const spec = getModeIconSpec(mode);
  if (spec && spec.path) {
    const iconPx = innerR * 1.42;
    const sc = iconPx / 24;
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    ctx.translate(-spec.cx, -spec.cy);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.35;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);
    ctx.stroke(spec.path);
  } else {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1.5, innerR * 0.35), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function computeSchedule(projSteps) {
  const n = projSteps.length;
  const weights = new Float64Array(n);
  let totalW = 0;
  let visibleCount = 0;

  for (let i = 0; i < n; i++) {
    const s = projSteps[i];
    if (s.pxLen < 0.5) {
      weights[i] = 0;
      continue;
    }
    visibleCount++;
    const base = Math.max(MIN_WEIGHT_PX, Math.pow(s.pxLen, WEIGHT_EXP));
    weights[i] = s.isReturn ? base * RETURN_WEIGHT_SCALE : base;
    totalW += weights[i];
  }

  if (totalW <= 0) {
    return { totalDur: 0, starts: new Float64Array(n), durs: new Float64Array(n), visibleCount: 0 };
  }

  const targetDur = Math.max(
    MIN_TOTAL_MS,
    Math.min(MAX_TOTAL_MS, Math.round(1050 + totalW * 5.4 + visibleCount * 57))
  );

  const durs = new Float64Array(n);
  let sumDurs = 0;
  for (let i = 0; i < n; i++) {
    if (weights[i] <= 0) {
      durs[i] = 0;
      continue;
    }
    const rawDur = (targetDur * weights[i]) / totalW;
    const floorMs = projSteps[i].isReturn ? MIN_RET_STEP_MS : MIN_FWD_STEP_MS;
    durs[i] = Math.max(floorMs, rawDur);
    sumDurs += durs[i];
  }

  // Normalize back into [MIN_TOTAL_MS, MAX_TOTAL_MS] if floor clamps pushed sum above ceiling
  const finalTotal = Math.max(MIN_TOTAL_MS, Math.min(MAX_TOTAL_MS, sumDurs));
  const scale = sumDurs > 0 ? finalTotal / sumDurs : 1;
  const starts = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    starts[i] = acc;
    durs[i] *= scale;
    acc += durs[i];
  }

  return { totalDur: acc, starts, durs, visibleCount };
}

function buildStepSpans(projSteps, sched) {
  const totalDur = sched.totalDur || 1;
  const byIdx = new Map();
  const spans = [];
  for (let i = 0; i < projSteps.length; i++) {
    const s = projSteps[i];
    const t0 = Math.max(0, Math.min(1, sched.starts[i] / totalDur));
    const t1 = Math.max(t0, Math.min(1, (sched.starts[i] + sched.durs[i]) / totalDur));
    const idx = s.stepIdx != null ? s.stepIdx : i;
    const prev = byIdx.get(idx);
    if (prev) {
      if (t0 < prev.t0) prev.t0 = t0;
      if (t1 > prev.t1) prev.t1 = t1;
    } else {
      const entry = { t0, t1, stepIdx: idx, isReturn: !!s.isReturn };
      byIdx.set(idx, entry);
      spans.push(entry);
    }
  }
  return spans;
}

function buildFallbackSpans(steps) {
  if (!Array.isArray(steps) || !steps.length) return [];
  const n = steps.length;
  const byIdx = new Map();
  const spans = [];
  for (let i = 0; i < n; i++) {
    const s = steps[i];
    const t0 = i / n;
    const t1 = (i + 1) / n;
    const idx = s && s.stepIdx != null ? s.stepIdx : i;
    const prev = byIdx.get(idx);
    if (prev) {
      if (t0 < prev.t0) prev.t0 = t0;
      if (t1 > prev.t1) prev.t1 = t1;
    } else {
      const entry = { t0, t1, stepIdx: idx, isReturn: !!(s && s.isReturn) };
      byIdx.set(idx, entry);
      spans.push(entry);
    }
  }
  return spans;
}

export function cancelRouteAnim() {
  ++_animId;
  if (_active) {
    _active.destroy(false);
    _active = null;
  }
}

export function finishRouteAnim() {
  ++_animId;
  if (_active) {
    _active.destroy(true);
    _active = null;
  }
}

export function animateRoutePlan(
  map,
  plan,
  { key = null, anim = true, onCommit = null, onBeforeRun = null, onProgress = null } = {}
) {
  cancelRouteAnim();
  const id = _animId;
  const animKey = key != null ? key : (plan && plan.key) || null;
  const steps = plan && Array.isArray(plan.steps) ? plan.steps : [];

  const commit = () => {
    if (typeof onCommit === 'function') onCommit();
  };

  const notify = next => {
    if (typeof onProgress === 'function') {
      try {
        onProgress(next);
      } catch (e) {}
    }
    emitAnimState(next);
  };

  if (!map || !anim || !S.FLY_ANIM || RM() || !steps.length) {
    commit();
    const fbSpans = buildFallbackSpans(steps);
    const lastIdx = fbSpans.length ? fbSpans[fbSpans.length - 1].stepIdx : -1;
    notify({
      key: animKey,
      phase: 'end',
      progress: 1,
      stepIdx: lastIdx,
      stepFrac: 1,
      stepSpans: fbSpans
    });
    return;
  }

  let committed = false;
  let destroyed = false;
  let running = false;
  let movedBeforeTm1 = false;
  let settledBeforeTm1 = false;
  let initRaf = 0;
  let tm1 = null;
  let tm2 = null;
  let rafId = 0;
  let canvas = null;
  let curSpans = [];
  let curProgress = 0;
  let curStepIdx = steps[0].stepIdx != null ? steps[0].stepIdx : 0;
  let curStepFrac = 0;
  let emittedEndFrame = false;

  const commitOnce = () => {
    if (committed) return;
    committed = true;
    commit();
    // Flush L.Canvas synchronously before removing overlay canvas to prevent 1-frame flash
    const rd = S.rdStatic;
    if (rd && rd._map && rd._redrawRequest && typeof rd._redraw === 'function') {
      try {
        L.Util.cancelAnimFrame(rd._redrawRequest);
        rd._redraw();
      } catch (e) {}
    }
  };

  const onEarlyMove = () => {
    movedBeforeTm1 = true;
    settledBeforeTm1 = false;
  };
  const onEarlyMoveEnd = () => {
    if (movedBeforeTm1) settledBeforeTm1 = true;
  };
  const onMoveEnd = () => {
    map.off('flightend', onMoveEnd);
    run();
  };
  const onUserInterrupt = () => {
    if (_active === ctrl) {
      ++_animId;
      _active = null;
    }
    destroy(true);
  };

  const destroy = shouldCommit => {
    if (destroyed) return;
    destroyed = true;
    if (initRaf) {
      cancelAnimationFrame(initRaf);
      initRaf = 0;
    }
    clearTimeout(tm1);
    clearTimeout(tm2);
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    map.off('movestart', onEarlyMove);
    map.off('zoomstart', onEarlyMove);
    map.off('moveend', onEarlyMoveEnd);
    map.off('moveend', onMoveEnd);
    map.off('zoomend', onMoveEnd);
    map.off('flightend', onMoveEnd);
    map.off('zoomstart', onUserInterrupt);
    map.off('movestart', onUserInterrupt);
    map.off('move', onUserInterrupt);
    map.off('zoom', onUserInterrupt);
    map.off('resize', onUserInterrupt);
    if (shouldCommit) {
      commitOnce();
      const spansOut = curSpans.length ? curSpans : buildFallbackSpans(steps);
      const endIdx = spansOut.length ? spansOut[spansOut.length - 1].stepIdx : -1;
      notify({
        key: animKey,
        phase: 'end',
        progress: 1,
        stepIdx: endIdx,
        stepFrac: 1,
        stepSpans: spansOut
      });
    } else {
      notify({
        key: animKey,
        phase: 'cancel',
        progress: curProgress,
        stepIdx: curStepIdx,
        stepFrac: curStepFrac,
        stepSpans: curSpans
      });
    }
    if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
    canvas = null;
  };

  const run = () => {
    if (destroyed || running || id !== _animId) return;
    if (map.dragging && typeof map.dragging.moving === 'function' && map.dragging.moving()) {
      if (_active === ctrl) _active = null;
      destroy(true);
      return;
    }
    if (map._tripFlightActive) {
      map.off('flightend', onMoveEnd);
      map.once('flightend', onMoveEnd);
      return;
    }
    if (map._animatingZoom) {
      map.off('zoomend', onMoveEnd);
      map.once('zoomend', onMoveEnd);
      return;
    }
    if (map._panAnim && map._panAnim._inProgress) {
      map.off('moveend', onMoveEnd);
      map.once('moveend', onMoveEnd);
      return;
    }
    running = true;
    if (initRaf) {
      cancelAnimationFrame(initRaf);
      initRaf = 0;
    }
    clearTimeout(tm1);
    clearTimeout(tm2);
    map.off('movestart', onEarlyMove);
    map.off('zoomstart', onEarlyMove);
    map.off('moveend', onEarlyMoveEnd);
    map.off('moveend', onMoveEnd);
    map.off('zoomend', onMoveEnd);
    map.off('flightend', onMoveEnd);

    if (typeof onBeforeRun === 'function') onBeforeRun();

    const zoom = map.getZoom();
    const size = map.getSize();
    if (!size || size.x <= 0 || size.y <= 0) {
      if (_active === ctrl) _active = null;
      destroy(true);
      return;
    }

    const projSteps = [];
    for (let i = 0; i < steps.length; i++) {
      const ps = buildProjectedStep(map, zoom, steps[i]);
      if (ps) projSteps.push(ps);
    }

    const sched = computeSchedule(projSteps);
    if (!projSteps.length || sched.totalDur <= 0 || sched.visibleCount === 0) {
      if (_active === ctrl) _active = null;
      destroy(true);
      return;
    }

    const pane = map.getPane('overlayPane');
    if (!pane) {
      if (_active === ctrl) _active = null;
      destroy(true);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.round(size.x * dpr));
    const ph = Math.max(1, Math.round(size.y * dpr));
    const scaleX = pw / size.x;
    const scaleY = ph / size.y;
    const topLeft = map.containerPointToLayerPoint([0, 0]);

    canvas = document.createElement('canvas');
    canvas.width = pw;
    canvas.height = ph;
    canvas.style.width = size.x + 'px';
    canvas.style.height = size.y + 'px';
    canvas.style.pointerEvents = 'none';
    canvas.className = 'leaflet-zoom-hide';
    L.DomUtil.setPosition(canvas, topLeft);
    pane.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      if (_active === ctrl) _active = null;
      destroy(true);
      return;
    }

    // Two offscreen caches keep completed casings strictly below all foreground strokes
    const casCanvas = document.createElement('canvas');
    casCanvas.width = pw;
    casCanvas.height = ph;
    const casCtx = casCanvas.getContext('2d');

    const fgCanvas = document.createElement('canvas');
    fgCanvas.width = pw;
    fgCanvas.height = ph;
    const fgCtx = fgCanvas.getContext('2d');

    if (!casCtx || !fgCtx) {
      if (_active === ctrl) _active = null;
      destroy(true);
      return;
    }

    casCtx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    fgCtx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

    // Abort & commit instantly on user pan, zoom, move, or viewport resize so canvas never drifts
    map.once('zoomstart', onUserInterrupt);
    map.once('movestart', onUserInterrupt);
    map.once('move', onUserInterrupt);
    map.once('zoom', onUserInterrupt);
    map.once('resize', onUserInterrupt);

    const singleStep = sched.visibleCount === 1;
    const totalDur = sched.totalDur;
    curSpans = buildStepSpans(projSteps, sched);
    const spanByIdx = new Map();
    for (let i = 0; i < curSpans.length; i++) spanByIdx.set(curSpans[i].stepIdx, curSpans[i]);

    curProgress = 0;
    curStepIdx = curSpans.length ? curSpans[0].stepIdx : -1;
    curStepFrac = 0;
    notify({
      key: animKey,
      phase: 'start',
      progress: 0,
      stepIdx: curStepIdx,
      stepFrac: 0,
      stepSpans: curSpans
    });

    let committedStepIdx = 0;
    let startTs = 0;
    let lastTip = null;
    let lastTipIsReturn = false;
    let lastTipMode = (projSteps[0] && projSteps[0].style && projSteps[0].style.mode) || 'car';

    const stampStep = step => {
      if (step.pxLen > 0) {
        lastTip = pointAtDist(step, step.pxLen);
        lastTipIsReturn = !!step.isReturn;
        lastTipMode = (step.style && step.style.mode) || 'car';
        if (!step.isReturn) {
          strokeCasing(casCtx, step, step.pxLen);
          strokeForeground(fgCtx, step, step.pxLen);
        }
      }
    };

    const frame = now => {
      if (destroyed || id !== _animId) return;
      if (!startTs) startTs = now;
      const elapsed = now - startTs;

      if (elapsed >= totalDur + DOT_FADE_MS) {
        if (_active === ctrl) _active = null;
        destroy(true);
        return;
      }

      const rawFrac = Math.min(1, elapsed / totalDur);
      const easedFrac = easeJourney(rawFrac, singleStep);
      const easedTime = easedFrac * totalDur;

      // Advance completed steps once into offscreen casing/fg caches
      while (committedStepIdx < projSteps.length) {
        const sEnd = sched.starts[committedStepIdx] + sched.durs[committedStepIdx];
        if (easedTime >= sEnd - 1e-3 || rawFrac >= 1) {
          stampStep(projSteps[committedStepIdx]);
          committedStepIdx++;
        } else {
          break;
        }
      }

      // Composite frame: 1:1 blit casings -> active casing -> 1:1 blit fg -> active fg / return comet -> head dot
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pw, ph);
      ctx.drawImage(casCanvas, 0, 0);

      let activeStep = null;
      let activeDist = 0;
      let activeFrac = 1;
      if (committedStepIdx < projSteps.length && rawFrac < 1) {
        activeStep = projSteps[committedStepIdx];
        const sStart = sched.starts[committedStepIdx];
        const sDur = sched.durs[committedStepIdx];
        activeFrac = sDur > 0 ? Math.max(0, Math.min(1, (easedTime - sStart) / sDur)) : 1;
        activeDist = activeFrac * activeStep.pxLen;
        if (!activeStep.isReturn) {
          ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
          strokeCasing(ctx, activeStep, activeDist);
        }
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(fgCanvas, 0, 0);
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

      if (activeStep) {
        const tip = pointAtDist(activeStep, activeDist);
        const activeMode = (activeStep.style && activeStep.style.mode) || 'car';
        lastTip = tip;
        lastTipIsReturn = !!activeStep.isReturn;
        lastTipMode = activeMode;
        if (activeStep.isReturn) {
          strokeReturnComet(ctx, activeStep, activeDist, tip.color);
        } else {
          strokeForeground(ctx, activeStep, activeDist);
        }
        drawModeBadge(ctx, tip.x, tip.y, activeMode, tip.color, CAS(), activeStep.isReturn ? 12 : 11.5, 1);

        const aggSpan = spanByIdx.get(activeStep.stepIdx);
        const spanLen = aggSpan ? aggSpan.t1 - aggSpan.t0 : 0;
        curProgress = Math.max(0, Math.min(1, easedFrac));
        curStepIdx = activeStep.stepIdx;
        curStepFrac = spanLen > 1e-6 ? Math.max(0, Math.min(1, (curProgress - aggSpan.t0) / spanLen)) : activeFrac;
        notify({
          key: animKey,
          phase: 'frame',
          progress: curProgress,
          stepIdx: curStepIdx,
          stepFrac: curStepFrac,
          stepSpans: curSpans
        });
      } else if (lastTip) {
        const fadeFrac = Math.max(0, Math.min(1, 1 - (elapsed - totalDur) / DOT_FADE_MS));
        drawModeBadge(ctx, lastTip.x, lastTip.y, lastTipMode, lastTip.color, CAS(), lastTipIsReturn ? 12 : 11.5, fadeFrac);
        if (!emittedEndFrame) {
          emittedEndFrame = true;
          curProgress = 1;
          curStepIdx = curSpans.length ? curSpans[curSpans.length - 1].stepIdx : -1;
          curStepFrac = 1;
          notify({
            key: animKey,
            phase: 'frame',
            progress: 1,
            stepIdx: curStepIdx,
            stepFrac: 1,
            stepSpans: curSpans
          });
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
  };

  const ctrl = { destroy };
  _active = ctrl;

  // Notify subscribers immediately before fly() so elevation chart resets to 0% with zero flash
  notify({
    key: animKey,
    phase: 'prepare',
    progress: 0,
    stepIdx: curStepIdx,
    stepFrac: 0,
    stepSpans: []
  });

  // Detect whether fly() (called synchronously right after renderDay/render) starts a pan/zoom.
  // Defer checkAfterFly until after Frame 1's rAF drains so Leaflet's _tryAnimatedZoom rAF
  // always fires zoomstart / sets _animatingZoom before we decide whether to wait for moveend.
  map.on('movestart', onEarlyMove);
  map.on('zoomstart', onEarlyMove);
  map.on('moveend', onEarlyMoveEnd);

  const checkAfterFly = () => {
    if (destroyed || id !== _animId) return;
    map.off('movestart', onEarlyMove);
    map.off('zoomstart', onEarlyMove);
    map.off('moveend', onEarlyMoveEnd);
    if (map._tripFlightActive) {
      map.once('flightend', onMoveEnd);
      tm2 = setTimeout(run, 1900);
      return;
    }
    const flyActive = !!(map._animatingZoom || (map._panAnim && map._panAnim._inProgress));
    if ((!movedBeforeTm1 || settledBeforeTm1) && !flyActive) {
      run();
      return;
    }
    map.once('moveend', onMoveEnd);
    tm2 = setTimeout(run, 650);
  };

  if (document.hidden) {
    tm1 = setTimeout(checkAfterFly, 40);
  } else {
    initRaf = requestAnimationFrame(() => {
      initRaf = 0;
      tm1 = setTimeout(checkAfterFly, 0);
    });
  }
}

// Live 60fps GPS-locked route scrubbing Canvas overlay (zero Leaflet layer churn, zero DOM reflows)
let _scrub = null;

function buildScopeLocalReturns(projSteps, sa, sb) {
  const map = new Map();
  const ret = new Uint8Array(projSteps.length);
  for (let i = 0; i < projSteps.length; i++) {
    const s = projSteps[i];
    if (s.stepIdx < sa || s.stepIdx > sb) continue;
    ret[i] = markEdgeCoverage(map, `${s.refType}:${s.refIdx}`, s.rawLen, s.lo, s.hi) ? 1 : 0;
  }
  return ret;
}

function paintScrubNow(st) {
  const { map, plan, req } = st;
  if (!map || !plan || !req) return;
  if (map._animatingZoom || (map._panAnim && map._panAnim._inProgress)) {
    if (st.canvas) st.canvas.style.visibility = 'hidden';
    st.dirty = true;
    return;
  }

  const size = map.getSize();
  if (!size || size.x <= 0 || size.y <= 0) return;
  const zoom = map.getZoom();
  const topLeft = map.containerPointToLayerPoint([0, 0]);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pw = Math.max(1, Math.round(size.x * dpr));
  const ph = Math.max(1, Math.round(size.y * dpr));
  const dark = DARK();

  const needsReproj =
    st.dirty ||
    st.zoom !== zoom ||
    st.topLeftX !== topLeft.x ||
    st.topLeftY !== topLeft.y ||
    st.sizeX !== size.x ||
    st.sizeY !== size.y ||
    st.pw !== pw ||
    st.ph !== ph ||
    st.dark !== dark;

  if (needsReproj) {
    const pane = map.getPane('overlayPane');
    if (!pane) return;
    if (!st.canvas) {
      st.canvas = document.createElement('canvas');
      st.canvas.style.pointerEvents = 'none';
      st.canvas.className = 'leaflet-zoom-hide';
      pane.appendChild(st.canvas);
      st.ctx = st.canvas.getContext('2d');
      st.casCanvas = document.createElement('canvas');
      st.casCtx = st.casCanvas.getContext('2d');
      st.fgCanvas = document.createElement('canvas');
      st.fgCtx = st.fgCanvas.getContext('2d');
    }
    if (!st.ctx || !st.casCtx || !st.fgCtx) return;

    if (st.canvas.width !== pw || st.canvas.height !== ph) {
      st.canvas.width = pw;
      st.canvas.height = ph;
      st.casCanvas.width = pw;
      st.casCanvas.height = ph;
      st.fgCanvas.width = pw;
      st.fgCanvas.height = ph;
    }
    st.canvas.style.width = size.x + 'px';
    st.canvas.style.height = size.y + 'px';
    L.DomUtil.setPosition(st.canvas, topLeft);

    st.zoom = zoom;
    st.topLeftX = topLeft.x;
    st.topLeftY = topLeft.y;
    st.sizeX = size.x;
    st.sizeY = size.y;
    st.pw = pw;
    st.ph = ph;
    st.scaleX = pw / size.x;
    st.scaleY = ph / size.y;
    st.dark = dark;
    st.dirty = false;
    st.cacheKey = '';

    const steps = (plan && plan.steps) || [];
    const projSteps = [];
    for (let i = 0; i < steps.length; i++) {
      const ps = buildProjectedStep(map, zoom, steps[i]);
      if (ps) projSteps.push(ps);
    }
    st.projSteps = projSteps;
    st.scopeRetCache = new Map();
  }

  const projSteps = st.projSteps;
  if (!st.canvas || !st.ctx || !projSteps || !projSteps.length) return;
  st.canvas.style.visibility = '';

  const hasScope = Array.isArray(req.scopeTi) && req.scopeTi.length >= 2;
  const sa = hasScope ? Math.min(req.scopeTi[0], req.scopeTi[1]) : -Infinity;
  const sb = hasScope ? Math.max(req.scopeTi[0], req.scopeTi[1]) : Infinity;
  const boost = hasScope;

  let localRet = null;
  const scopeKey = hasScope ? `${sa}:${sb}` : 'full';
  if (hasScope) {
    localRet = st.scopeRetCache.get(scopeKey);
    if (!localRet) {
      localRet = buildScopeLocalReturns(projSteps, sa, sb);
      st.scopeRetCache.set(scopeKey, localRet);
    }
  }

  // Locate target projected step index inside active scope
  const targetStepIdx = Math.trunc(Number(req.stepIdx));
  const rawFrac = Math.max(0, Math.min(1, Number.isFinite(req.stepFrac) ? req.stepFrac : 0));
  let firstInScope = -1;
  let exactIdx = -1;
  let beforeIdx = -1;
  let afterIdx = -1;

  for (let i = 0; i < projSteps.length; i++) {
    const si = projSteps[i].stepIdx;
    if (si < sa || si > sb) continue;
    if (firstInScope < 0) firstInScope = i;
    if (si === targetStepIdx) {
      exactIdx = i;
    } else if (si < targetStepIdx) {
      beforeIdx = i;
    } else if (afterIdx < 0) {
      afterIdx = i;
    }
  }

  if (firstInScope < 0) {
    st.ctx.setTransform(1, 0, 0, 1, 0, 0);
    st.ctx.clearRect(0, 0, pw, ph);
    return;
  }

  let activeIdx = exactIdx;
  let activeFrac = rawFrac;
  if (activeIdx < 0) {
    if (beforeIdx >= 0) {
      activeIdx = beforeIdx;
      activeFrac = 1;
    } else {
      activeIdx = afterIdx >= 0 ? afterIdx : firstInScope;
      activeFrac = 0;
    }
  }

  // Rebuild offscreen prefix cache only when scope or active step index changes
  const nextCacheKey = `${scopeKey}|${activeIdx}`;
  if (st.cacheKey !== nextCacheKey) {
    st.cacheKey = nextCacheKey;
    st.casCtx.setTransform(1, 0, 0, 1, 0, 0);
    st.casCtx.clearRect(0, 0, pw, ph);
    st.fgCtx.setTransform(1, 0, 0, 1, 0, 0);
    st.fgCtx.clearRect(0, 0, pw, ph);
    st.casCtx.setTransform(st.scaleX, 0, 0, st.scaleY, 0, 0);
    st.fgCtx.setTransform(st.scaleX, 0, 0, st.scaleY, 0, 0);

    for (let i = firstInScope; i < activeIdx; i++) {
      const s = projSteps[i];
      if (s.stepIdx < sa || s.stepIdx > sb) continue;
      const isRet = hasScope ? !!localRet[i] : !!s.isReturn;
      if (!isRet && s.pxLen > 0) {
        strokeCasing(st.casCtx, s, s.pxLen, boost);
        strokeForeground(st.fgCtx, s, s.pxLen, boost);
      }
    }
  }

  const activeStep = projSteps[activeIdx];
  const activeIsRet = hasScope ? !!localRet[activeIdx] : !!activeStep.isReturn;
  const activeDist = activeFrac * activeStep.pxLen;
  const tip = pointAtDist(activeStep, activeDist);

  // Composite: blitted casings -> active casing -> blitted fg -> active fg / return comet -> GPS beacon
  const ctx = st.ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pw, ph);
  ctx.drawImage(st.casCanvas, 0, 0);

  if (!activeIsRet && activeDist > 1e-4) {
    ctx.setTransform(st.scaleX, 0, 0, st.scaleY, 0, 0);
    strokeCasing(ctx, activeStep, activeDist, boost);
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(st.fgCanvas, 0, 0);
  ctx.setTransform(st.scaleX, 0, 0, st.scaleY, 0, 0);

  if (activeDist > 1e-4) {
    if (activeIsRet) {
      strokeReturnComet(ctx, activeStep, activeDist, tip.color);
    } else {
      strokeForeground(ctx, activeStep, activeDist, boost);
    }
  }

  const activeMode = (activeStep.style && activeStep.style.mode) || 'car';
  drawModeBadge(ctx, tip.x, tip.y, activeMode, tip.color, CAS(), activeIsRet ? 12.5 : 12, 1);
}

export function clearRouteScrubCanvas() {
  if (!_scrub) return;
  const st = _scrub;
  _scrub = null;
  if (st.map) {
    st.map.off('movestart', st.onMoveStart);
    st.map.off('zoomstart', st.onMoveStart);
    st.map.off('resize', st.onMoveStart);
    st.map.off('moveend', st.onMoveEnd);
    st.map.off('zoomend', st.onMoveEnd);
  }
  if (st.canvas && st.canvas.parentNode) {
    st.canvas.parentNode.removeChild(st.canvas);
  }
}

export function renderRouteScrub(map, plan, { scopeTi = null, stepIdx = 0, stepFrac = 0 } = {}) {
  if (!map || !plan || !Array.isArray(plan.steps) || !plan.steps.length) {
    clearRouteScrubCanvas();
    return;
  }
  if (!_scrub || _scrub.map !== map || _scrub.plan !== plan) {
    clearRouteScrubCanvas();
    const st = {
      map,
      plan,
      req: null,
      dirty: true,
      zoom: null,
      topLeftX: null,
      topLeftY: null,
      sizeX: 0,
      sizeY: 0,
      pw: 0,
      ph: 0,
      scaleX: 1,
      scaleY: 1,
      dark: null,
      canvas: null,
      ctx: null,
      casCanvas: null,
      casCtx: null,
      fgCanvas: null,
      fgCtx: null,
      projSteps: null,
      scopeRetCache: null,
      cacheKey: '',
      onMoveStart: () => {
        if (_scrub !== st) return;
        st.dirty = true;
        if (st.canvas) st.canvas.style.visibility = 'hidden';
      },
      onMoveEnd: () => {
        if (_scrub !== st || !st.req) return;
        paintScrubNow(st);
      }
    };
    map.on('movestart', st.onMoveStart);
    map.on('zoomstart', st.onMoveStart);
    map.on('resize', st.onMoveStart);
    map.on('moveend', st.onMoveEnd);
    map.on('zoomend', st.onMoveEnd);
    _scrub = st;
  }

  _scrub.req = { scopeTi, stepIdx, stepFrac };
  paintScrubNow(_scrub);
}

// Continuous Silk Pulse luminous flow overlay for selected schedule segments
// Renders on top of the static highlighted Canvas route without erasing/redrawing it.
let _wave = null;
const _glowColorCache = new Map();

function isMapBusyForWave(map) {
  return !!(
    !map ||
    map._animatingZoom ||
    map._tripFlightActive ||
    (map._panAnim && map._panAnim._inProgress)
  );
}

function waveCoreW(step) {
  const fg = (step && step.style && step.style.fgW) || 4;
  return Math.max(3.8, fg + 1.2);
}

function glowColorFor(color, isDark) {
  const key = `${color || ''}|${isDark ? 1 : 0}`;
  const hit = _glowColorCache.get(key);
  if (hit) return hit;
  if (typeof color !== 'string' || color[0] !== '#') {
    const fb = color || '#38bdf8';
    _glowColorCache.set(key, fb);
    return fb;
  }
  let hex = color.slice(1).trim();
  if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  if (hex.length !== 6) {
    _glowColorCache.set(key, color);
    return color;
  }
  const num = parseInt(hex, 16);
  if (!Number.isFinite(num)) {
    _glowColorCache.set(key, color);
    return color;
  }
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) * 0.5;
  let h = 0;
  let s = 0;
  if (d > 1e-5) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  const nl = isDark
    ? Math.min(0.82, Math.max(l + 0.12, 0.72))
    : Math.min(0.68, Math.max(l + 0.18, 0.58));
  const ns = d > 1e-5 ? Math.min(0.95, Math.max(s * 1.15, isDark ? 0.72 : 0.68)) : 0;
  const q = nl < 0.5 ? nl * (1 + ns) : nl + ns - nl * ns;
  const p = 2 * nl - q;
  const hue2rgb = t => {
    let u = t;
    if (u < 0) u += 1;
    if (u > 1) u -= 1;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  const nr = Math.round(hue2rgb(h + 1 / 3) * 255);
  const ng = Math.round(hue2rgb(h) * 255);
  const nb = Math.round(hue2rgb(h - 1 / 3) * 255);
  const out = `rgb(${nr},${ng},${nb})`;
  _glowColorCache.set(key, out);
  return out;
}

function strokeWaveWindow(ctx, steps, stepStarts, d0, d1, getWidth, getColor, alpha) {
  if (d1 <= d0 + 1e-4 || alpha <= 0.008) return;
  ctx.globalAlpha = alpha;
  for (let k = 0; k < steps.length; k++) {
    const s = steps[k];
    const s0 = stepStarts[k];
    const s1 = s0 + s.pxLen;
    if (s1 <= d0 + 1e-4) continue;
    if (s0 >= d1 - 1e-4) break;
    const ld0 = Math.max(0, d0 - s0);
    const ld1 = Math.min(s.pxLen, d1 - s0);
    if (ld1 <= ld0 + 1e-4) continue;
    ctx.lineWidth = getWidth(s);
    ctx.strokeStyle = getColor(s, (ld0 + ld1) * 0.5);
    if (traceSubPath(ctx, s.xy, s.cum, s.m, ld0, ld1)) ctx.stroke();
  }
}

function drawWaveUnderglow(ctx, underglowSteps, isDark) {
  if (!underglowSteps || !underglowSteps.length) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  ctx.globalAlpha = isDark ? 0.22 : 0.18;
  for (let i = 0; i < underglowSteps.length; i++) {
    const s = underglowSteps[i];
    if (s.pxLen <= 1e-4) continue;
    ctx.lineWidth = waveCoreW(s) + 3.5;
    for (let r = 0; r < s.runs.length; r++) {
      const run = s.runs[r];
      const r0 = s.cum[run.i0];
      const r1 = s.cum[run.i1];
      if (r1 <= r0 + 1e-4) continue;
      ctx.strokeStyle = run.color;
      if (traceSubPath(ctx, s.xy, s.cum, s.m, r0, r1)) ctx.stroke();
    }
  }
  ctx.restore();
}

function drawShortBreathingHalo(ctx, steps, stepStarts, totalPx, env, isDark) {
  if (!steps.length || env <= 0.01) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);

  if (totalPx < 1.5) {
    const s = steps[0];
    const pt = pointAtDist(s, s.pxLen * 0.5);
    const cw = waveCoreW(s);
    ctx.fillStyle = glowColorFor(pt.color, isDark);
    ctx.globalAlpha = env * (isDark ? 0.42 : 0.34);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, cw * 0.65 + 4.5 * env, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = env * (isDark ? 0.76 : 0.68);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(1.4, cw * 0.34), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  strokeWaveWindow(
    ctx,
    steps,
    stepStarts,
    0,
    totalPx,
    s => waveCoreW(s) + 7 * env,
    (s, ld) => glowColorFor(pointAtDist(s, ld).color, isDark),
    env * (isDark ? 0.44 : 0.34)
  );
  strokeWaveWindow(
    ctx,
    steps,
    stepStarts,
    0,
    totalPx,
    s => Math.max(1.8, waveCoreW(s) * 0.56),
    () => '#ffffff',
    env * (isDark ? 0.78 : 0.70)
  );
  ctx.restore();
}

function drawSilkPulse(ctx, steps, stepStarts, totalPx, center, span, isDark) {
  if (totalPx <= 1e-4 || span <= 1e-4) return;
  const travelPx = totalPx + span;
  if (center < 0 || center > travelPx) return;
  const fadePx = Math.min(span * 0.35, totalPx * 0.35);
  let env = 1;
  if (fadePx > 1e-4) {
    if (center < fadePx) {
      const u = Math.max(0, Math.min(1, center / fadePx));
      env = u * u * (3 - 2 * u);
    } else if (travelPx - center < fadePx) {
      const u = Math.max(0, Math.min(1, (travelPx - center) / fadePx));
      env = u * u * (3 - 2 * u);
    }
  }
  if (env <= 0.008) return;
  const slices = Math.max(24, Math.min(32, Math.round(span / 4.5)));
  const bloomScale = isDark ? 0.48 : 0.38;
  const sheenScale = isDark ? 0.88 : 0.80;
  const seam = Math.min(0.45, (span / slices) * 0.14);

  ctx.save();
  ctx.setLineDash([]);

  // Pass 1: Soft outer luminous bloom in brightened route tint
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let k = 0; k < slices; k++) {
    const t0 = k / slices;
    const t1 = (k + 1.08) / slices;
    const d0 = center - span * (1 - t0);
    const d1 = center - span * (1 - t1);
    if (d1 <= 0 || d0 >= totalPx) continue;
    const tMid = Math.max(0, Math.min(1, (t0 + t1) * 0.5));
    const wave = Math.sin(Math.pow(tMid, 1.35) * Math.PI);
    if (wave <= 1e-4) continue;
    const profile = Math.pow(wave, 1.4) * env;
    const alpha = profile * bloomScale;
    if (alpha <= 0.01) continue;
    strokeWaveWindow(
      ctx,
      steps,
      stepStarts,
      d0,
      d1,
      s => waveCoreW(s) + 8 * profile,
      (s, ld) => glowColorFor(pointAtDist(s, ld).color, isDark),
      alpha
    );
  }

  // Pass 2: Seamless luminous white inner sheen
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  for (let k = 0; k < slices; k++) {
    const t0 = k / slices;
    const t1 = (k + 1) / slices;
    const d0 = center - span * (1 - t0);
    const d1 = center - span * (1 - t1) + seam;
    if (d1 <= 0 || d0 >= totalPx) continue;
    const tMid = Math.max(0, Math.min(1, (t0 + t1) * 0.5));
    const wave = Math.sin(Math.pow(tMid, 1.35) * Math.PI);
    if (wave <= 1e-4) continue;
    const profile = Math.pow(wave, 1.4) * env;
    const alpha = profile * sheenScale;
    if (alpha <= 0.01) continue;
    strokeWaveWindow(
      ctx,
      steps,
      stepStarts,
      d0,
      d1,
      s => Math.max(1.8, waveCoreW(s) * 0.56),
      () => '#ffffff',
      alpha
    );
  }

  ctx.restore();
}

function drawWaveStaticSheen(st) {
  const { ctx, pw, ph, scaleX, scaleY, projSteps, stepStarts, underglowSteps, totalPx, dark } = st;
  if (!ctx || !projSteps.length || totalPx < 0.25) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pw, ph);
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

  drawWaveUnderglow(ctx, underglowSteps, dark);

  if (totalPx < 14) {
    drawShortBreathingHalo(ctx, projSteps, stepStarts, totalPx, 0.55, dark);
    return;
  }

  const slices = Math.max(18, Math.min(36, Math.round(totalPx / 14)));
  const bloomScale = dark ? 0.34 : 0.26;
  const sheenScale = dark ? 0.58 : 0.50;
  const seam = Math.min(0.45, (totalPx / slices) * 0.14);

  ctx.save();
  ctx.setLineDash([]);

  // Pass 1: Soft directional outer glow rising gently toward destination
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let k = 0; k < slices; k++) {
    const f0 = k / slices;
    const f1 = (k + 1.06) / slices;
    const fMid = Math.min(1, (f0 + f1) * 0.5);
    const tipSoft = fMid > 0.88 ? 0.65 + 0.35 * Math.cos(((fMid - 0.88) / 0.12) * Math.PI * 0.5) : 1;
    const g = Math.pow(fMid, 1.45) * tipSoft;
    const alpha = g * bloomScale;
    if (alpha <= 0.01) continue;
    strokeWaveWindow(
      ctx,
      projSteps,
      stepStarts,
      f0 * totalPx,
      Math.min(totalPx, f1 * totalPx),
      s => waveCoreW(s) + 5.5 * g,
      (s, ld) => glowColorFor(pointAtDist(s, ld).color, dark),
      alpha
    );
  }

  // Pass 2: Subtle luminous white sheen rising softly toward destination
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  for (let k = 0; k < slices; k++) {
    const f0 = k / slices;
    const f1 = (k + 1) / slices;
    const fMid = (f0 + f1) * 0.5;
    const tipSoft = fMid > 0.88 ? 0.65 + 0.35 * Math.cos(((fMid - 0.88) / 0.12) * Math.PI * 0.5) : 1;
    const g = Math.pow(fMid, 1.45) * tipSoft;
    const alpha = g * sheenScale;
    if (alpha <= 0.01) continue;
    strokeWaveWindow(
      ctx,
      projSteps,
      stepStarts,
      f0 * totalPx,
      Math.min(totalPx, f1 * totalPx + seam),
      s => Math.max(1.6, waveCoreW(s) * 0.5),
      () => '#ffffff',
      alpha
    );
  }

  ctx.restore();
}

function drawWaveFrame(st, elapsedMs) {
  const { ctx, pw, ph, scaleX, scaleY, projSteps, stepStarts, underglowSteps, totalPx, dark } = st;
  if (!ctx || !projSteps.length || totalPx < 0.25) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pw, ph);
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

  drawWaveUnderglow(ctx, underglowSteps, dark);

  const safeElapsed = Number.isFinite(elapsedMs) && elapsedMs >= 0 ? elapsedMs : 0;

  if (totalPx < 14) {
    const raw = (safeElapsed % 3200) / 3200;
    const breath = 0.5 - 0.5 * Math.cos(raw * Math.PI * 2);
    drawShortBreathingHalo(ctx, projSteps, stepStarts, totalPx, 0.25 + 0.75 * breath, dark);
    return;
  }

  const rawSpan = Math.max(48, Math.min(180, totalPx * 0.36));
  const span = totalPx < 56 ? Math.min(rawSpan, Math.max(12, totalPx * 0.85)) : rawSpan;
  const travelPx = totalPx + span;
  const spacingPx =
    totalPx > 420
      ? Math.min(travelPx + WAVE_PAUSE_PX, WAVE_TRAIN_GAP_PX)
      : travelPx + WAVE_PAUSE_PX;
  const headDistTotal = (safeElapsed / 1000) * WAVE_SPEED_PX_S;
  const kMax = Math.floor(headDistTotal / spacingPx);
  const kMin = Math.max(0, Math.ceil((headDistTotal - travelPx) / spacingPx));

  for (let k = kMin; k <= kMax; k++) {
    const center = headDistTotal - k * spacingPx;
    if (center < 0 || center > travelPx) continue;
    drawSilkPulse(ctx, projSteps, stepStarts, totalPx, center, span, dark);
  }
}

function reprojectWave(st) {
  const { map, plan, sa, sb } = st;
  if (!map || !plan) return false;
  const size = map.getSize();
  if (!size || size.x <= 0 || size.y <= 0) return false;
  const pane = map.getPane('overlayPane');
  if (!pane) return false;

  const zoom = map.getZoom();
  const topLeft = map.containerPointToLayerPoint([0, 0]);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pw = Math.max(1, Math.round(size.x * dpr));
  const ph = Math.max(1, Math.round(size.y * dpr));
  const dark = DARK();

  if (!st.canvas) {
    st.canvas = document.createElement('canvas');
    st.canvas.style.pointerEvents = 'none';
    st.canvas.className = 'leaflet-zoom-hide';
    pane.appendChild(st.canvas);
    st.ctx = st.canvas.getContext('2d');
  }
  if (!st.ctx) return false;

  if (st.canvas.width !== pw || st.canvas.height !== ph) {
    st.canvas.width = pw;
    st.canvas.height = ph;
  }
  st.canvas.style.width = size.x + 'px';
  st.canvas.style.height = size.y + 'px';
  L.DomUtil.setPosition(st.canvas, topLeft);

  st.zoom = zoom;
  st.topLeftX = topLeft.x;
  st.topLeftY = topLeft.y;
  st.sizeX = size.x;
  st.sizeY = size.y;
  st.pw = pw;
  st.ph = ph;
  st.scaleX = pw / size.x;
  st.scaleY = ph / size.y;
  st.dark = dark;
  st.dirty = false;

  const rawSteps = (plan && plan.steps) || [];
  const projSteps = [];
  const stepStarts = [];
  const underglowSteps = [];
  const seenUnder = new Set();
  let acc = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < rawSteps.length; i++) {
    const s = rawSteps[i];
    if (s.stepIdx < sa || s.stepIdx > sb) continue;
    const ps = buildProjectedStep(map, zoom, s);
    if (!ps || ps.pxLen < 0.1) continue;
    stepStarts.push(acc);
    projSteps.push(ps);
    acc += ps.pxLen;
    const spanKey = `${ps.refType}:${ps.refIdx}:${ps.lo}:${ps.hi}`;
    if (!seenUnder.has(spanKey)) {
      seenUnder.add(spanKey);
      underglowSteps.push(ps);
    }
    const xy = ps.xy;
    for (let j = 0; j < xy.length; j += 2) {
      const x = xy[j];
      const y = xy[j + 1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  st.projSteps = projSteps;
  st.stepStarts = stepStarts;
  st.underglowSteps = underglowSteps;
  st.totalPx = acc;
  const inView =
    projSteps.length > 0 &&
    maxX >= -28 &&
    minX <= size.x + 28 &&
    maxY >= -28 &&
    minY <= size.y + 28;
  st.inView = inView;
  return inView && acc >= 0.25;
}

function pauseWaveRaf(st) {
  if (st.rafId) {
    cancelAnimationFrame(st.rafId);
    st.rafId = 0;
  }
  if (st.resizeRaf) {
    cancelAnimationFrame(st.resizeRaf);
    st.resizeRaf = 0;
  }
  st.lastTs = 0;
}

function resumeWave(st) {
  if (_wave !== st || document.hidden || isMapBusyForWave(st.map)) return;
  const ok =
    st.dirty || !st.canvas
      ? reprojectWave(st)
      : st.inView && st.projSteps.length > 0 && st.totalPx >= 0.25;
  if (!ok) {
    pauseWaveRaf(st);
    if (st.canvas && st.ctx) {
      st.ctx.setTransform(1, 0, 0, 1, 0, 0);
      st.ctx.clearRect(0, 0, st.pw, st.ph);
      st.canvas.style.visibility = 'hidden';
    }
    return;
  }

  st.canvas.style.visibility = '';
  if (RM()) {
    pauseWaveRaf(st);
    drawWaveStaticSheen(st);
    return;
  }

  drawWaveFrame(st, st.elapsedAcc);
  if (st.rafId) return;
  st.lastTs = 0;
  const tick = now => {
    st.rafId = 0;
    if (_wave !== st || document.hidden || isMapBusyForWave(st.map)) return;
    if (RM()) {
      drawWaveStaticSheen(st);
      return;
    }
    if (st.lastTs) {
      st.elapsedAcc += Math.min(80, Math.max(0, now - st.lastTs));
    }
    st.lastTs = now;
    drawWaveFrame(st, st.elapsedAcc);
    st.rafId = requestAnimationFrame(tick);
  };
  st.rafId = requestAnimationFrame(tick);
}

export function stopRouteWave() {
  if (!_wave) return;
  const st = _wave;
  _wave = null;
  pauseWaveRaf(st);
  if (st.map) {
    st.map.off('movestart', st.onMoveStart);
    st.map.off('zoomstart', st.onMoveStart);
    st.map.off('resize', st.onResize);
    st.map.off('moveend', st.onMoveEnd);
    st.map.off('zoomend', st.onMoveEnd);
    st.map.off('flightend', st.onMoveEnd);
  }
  document.removeEventListener('visibilitychange', st.onVisChange);
  window.removeEventListener('themechange', st.onThemeChange);
  if (st.canvas && st.canvas.parentNode) {
    st.canvas.parentNode.removeChild(st.canvas);
  }
  st.canvas = null;
  st.ctx = null;
}

export function startRouteWave(map, plan, tiRange, opts = {}) {
  if (!map || !plan || !Array.isArray(plan.steps) || !plan.steps.length || !Array.isArray(tiRange) || tiRange.length < 2) {
    stopRouteWave();
    return;
  }
  const rawA = Math.trunc(Number(tiRange[0]));
  const rawB = Math.trunc(Number(tiRange[1]));
  if (!Number.isFinite(rawA) || !Number.isFinite(rawB)) {
    stopRouteWave();
    return;
  }
  const sa = Math.min(rawA, rawB);
  const sb = Math.max(rawA, rawB);

  if (_wave && _wave.map === map && _wave.plan === plan && _wave.sa === sa && _wave.sb === sb) {
    if (!isMapBusyForWave(map) && !document.hidden && (_wave.dirty || (!_wave.rafId && !RM()))) {
      resumeWave(_wave);
    }
    return;
  }

  stopRouteWave();

  const st = {
    map,
    plan,
    sa,
    sb,
    opts,
    dirty: true,
    zoom: null,
    topLeftX: null,
    topLeftY: null,
    sizeX: 0,
    sizeY: 0,
    pw: 0,
    ph: 0,
    scaleX: 1,
    scaleY: 1,
    dark: null,
    canvas: null,
    ctx: null,
    projSteps: [],
    stepStarts: [],
    underglowSteps: [],
    totalPx: 0,
    inView: false,
    rafId: 0,
    resizeRaf: 0,
    elapsedAcc: 0,
    lastTs: 0,
    onMoveStart: () => {
      if (_wave !== st) return;
      st.dirty = true;
      pauseWaveRaf(st);
      if (st.canvas) st.canvas.style.visibility = 'hidden';
    },
    onResize: () => {
      if (_wave !== st) return;
      st.dirty = true;
      pauseWaveRaf(st);
      if (st.canvas) st.canvas.style.visibility = 'hidden';
      if (!isMapBusyForWave(map) && !document.hidden) {
        st.resizeRaf = requestAnimationFrame(() => {
          st.resizeRaf = 0;
          if (_wave !== st || isMapBusyForWave(map) || document.hidden) return;
          resumeWave(st);
        });
      }
    },
    onMoveEnd: () => {
      if (_wave !== st || isMapBusyForWave(map) || document.hidden) return;
      resumeWave(st);
    },
    onVisChange: () => {
      if (_wave !== st) return;
      if (document.hidden) {
        pauseWaveRaf(st);
      } else if (!isMapBusyForWave(map)) {
        resumeWave(st);
      }
    },
    onThemeChange: () => {
      if (_wave !== st) return;
      st.dirty = true;
      if (!isMapBusyForWave(map) && !document.hidden) {
        resumeWave(st);
      }
    }
  };

  map.on('movestart', st.onMoveStart);
  map.on('zoomstart', st.onMoveStart);
  map.on('resize', st.onResize);
  map.on('moveend', st.onMoveEnd);
  map.on('zoomend', st.onMoveEnd);
  map.on('flightend', st.onMoveEnd);
  document.addEventListener('visibilitychange', st.onVisChange);
  window.addEventListener('themechange', st.onThemeChange);

  _wave = st;
  if (!isMapBusyForWave(map) && !document.hidden) {
    resumeWave(st);
  }
}
