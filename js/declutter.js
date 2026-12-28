// Eurotour · Map label, pill decluttering & .xf non-occlusion engine

import { S, WIDE } from './state.js';

let _dcRaf = 0;
let _dcTimer = null;

// Zoom-level & mid-zoom crowd culling thresholds (base pins .bm stay visible at all zooms)
const FAR_ZOOM_DESK = 9.5;
const FAR_ZOOM_MOB = 10.0;
const FAR_ZOOM_BASE = 8.0;
const CROWD_ZOOM_DESK = 12.2;
const CROWD_ZOOM_MOB = 12.8;
const BASE_CLEAR_DESK = 26;
const BASE_CLEAR_MOB = 32;
const PAIR_CLEAR_DESK = 22;
const PAIR_CLEAR_MOB = 28;
const HUB_CLEAR_DESK = 20;
const HUB_CLEAR_MOB = 24;

// Screen-space non-occlusion thresholds for .dn / .pk / .sm near 24px .xf icon badges & mutual icon clusters
const XF_ICON_SZ = 24;
const XF_MIN_DIST = XF_ICON_SZ + 4;
const XF_TRIGGER_DIST = XF_ICON_SZ + 6;
const XF_PUSH_RADII = [28, 32, 36, 40];
const XF_HALO_PAD = 4;
const VP_HALO_PAD = 2;
const ICON_MIN_DIST = 20;
const ICON_MAX_DIST = 28;
const MAX_ICON_DISP = 42;
const BASE_GAP_X = 6;
const BASE_GAP_Y = 4;
const ANGLE_STEPS = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180].map(a => (a * Math.PI) / 180);

function iconMinDist(szA, szB) {
  return Math.max(ICON_MIN_DIST, Math.min(ICON_MAX_DIST, Math.round((szA + szB) * 0.48)));
}

// Zoom-proportional screen-length culling & smart corridor-overlap constants (Web Mercator px/m)
const EARTH_CIRCUM_M = 40075016.686;
const DEG_TO_RAD = Math.PI / 180;
const MIN_COS_LAT = 0.15;
const SPAN_DIAG_MULT = 1.45;
const SPAN_PATH_FRAC = 0.45;
const XFER_W_MULT = 1.05;
const XFER_MIN_PX = 110;
const SEG_W_MULT = 0.8;
const SEG_MIN_PX = 72;
const SHARED_CORRIDOR_PX = 22;
const SHARED_CORRIDOR_SQ = SHARED_CORRIDOR_PX * SHARED_CORRIDOR_PX;
const PILL_HALO_PAD = 8;
const NORMAL_OFFSETS = [0, 14, -14, 24, -24, 32, -32];
const MOVE_THRESHOLD_PX = 4;

// Candidate pill offsets (px) covering N/S/E/W and diagonals at 18 / 30 / 44 / 56 px
const PILL_SHIFTS = [
  [0, 0],
  [0, -18], [0, 18], [-18, 0], [18, 0],
  [-18, -18], [18, -18], [-18, 18], [18, 18],
  [0, -30], [0, 30], [-30, 0], [30, 0],
  [-30, -30], [30, -30], [-30, 30], [30, 30],
  [0, -44], [0, 44], [-44, 0], [44, 0],
  [-44, -30], [44, -30], [-44, 30], [44, 30],
  [-44, -44], [44, -44], [-44, 44], [44, 44],
  [0, -56], [0, 56], [-56, 0], [56, 0]
];

export function cancelDeclutter() {
  if (_dcTimer) {
    clearTimeout(_dcTimer);
    _dcTimer = null;
  }
  if (_dcRaf) {
    cancelAnimationFrame(_dcRaf);
    _dcRaf = 0;
  }
}

export function schedDeclutter(delay = 0) {
  if (delay > 0) {
    cancelDeclutter();
    _dcTimer = setTimeout(() => {
      _dcTimer = null;
      schedDeclutter(0);
    }, delay);
    return;
  }
  if (_dcTimer) {
    clearTimeout(_dcTimer);
    _dcTimer = null;
  }
  if (_dcRaf) return;
  _dcRaf = requestAnimationFrame(() => {
    _dcRaf = 0;
    declutter();
  });
}

export function runDeclutterNow() {
  cancelDeclutter();
  if (S.map) declutter();
}

function setDir(t, d) {
  const tt = t.m.getTooltip();
  if (!tt || tt.options.direction === d) return;
  tt.options.direction = d;
  tt.options.offset =
    d === 'left'
      ? [-t.w / 2 - BASE_GAP_X, 0]
      : d === 'right'
        ? [t.w / 2 + BASE_GAP_X, 0]
        : d === 'top'
          ? [0, -t.hh / 2 - BASE_GAP_Y]
          : [0, t.hh / 2 + BASE_GAP_Y];
  if (typeof tt._updatePosition === 'function' && tt._map) tt._updatePosition();
  else tt.update();
}

function baseBox(cx, cy, w, hh, tw, th, d) {
  if (d === 'right') return { left: cx + w / 2 + BASE_GAP_X, top: cy - th / 2, right: cx + w / 2 + BASE_GAP_X + tw, bottom: cy + th / 2, width: tw, height: th };
  if (d === 'left') return { left: cx - w / 2 - BASE_GAP_X - tw, top: cy - th / 2, right: cx - w / 2 - BASE_GAP_X, bottom: cy + th / 2, width: tw, height: th };
  if (d === 'top') return { left: cx - tw / 2, top: cy - hh / 2 - BASE_GAP_Y - th, right: cx + tw / 2, bottom: cy - hh / 2 - BASE_GAP_Y, width: tw, height: th };
  return { left: cx - tw / 2, top: cy + hh / 2 + BASE_GAP_Y, right: cx + tw / 2, bottom: cy + hh / 2 + BASE_GAP_Y + th, width: tw, height: th };
}

function overlapArea(r, p) {
  const ox = Math.min(r.right, p.right) - Math.max(r.left, p.left);
  if (ox <= 0) return 0;
  const oy = Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top);
  if (oy <= 0) return 0;
  return ox * oy;
}

function padRect(r, pad) {
  return {
    left: r.left - pad,
    top: r.top - pad,
    right: r.right + pad,
    bottom: r.bottom + pad,
    width: r.width + pad * 2,
    height: r.height + pad * 2
  };
}

function unshiftRect(r, ox, oy) {
  if (!ox && !oy) return r;
  return {
    left: r.left - ox,
    right: r.right - ox,
    top: r.top - oy,
    bottom: r.bottom - oy,
    width: r.width,
    height: r.height
  };
}

function passesZoomSpan(meta, zoom, pillW) {
  if (!meta || zoom == null || !(meta.pathM > 0)) return true;
  const cosLat = Math.max(MIN_COS_LAT, Math.cos((meta.lat || 0) * DEG_TO_RAD));
  const pxPerM = (256 * Math.pow(2, zoom)) / (EARTH_CIRCUM_M * cosLat);
  const visualSpanM = Math.min(meta.pathM, Math.max(meta.diagM * SPAN_DIAG_MULT, meta.pathM * SPAN_PATH_FRAC));
  const visualPx = visualSpanM * pxPerM;
  const minPx =
    meta.kind === 'xfer'
      ? Math.max(pillW * XFER_W_MULT, XFER_MIN_PX)
      : Math.max(pillW * SEG_W_MULT, SEG_MIN_PX);
  return visualPx >= minPx;
}

// Liang-Barsky exact 2D segment clipper in viewport pixel coordinates
function clipSegment(x0, y0, x1, y1, minX, minY, maxX, maxY) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const clip = (p, q) => {
    if (Math.abs(p) < 1e-9) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (
    !clip(-dx, x0 - minX) ||
    !clip(dx, maxX - x0) ||
    !clip(-dy, y0 - minY) ||
    !clip(dy, maxY - y0)
  ) {
    return null;
  }
  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy, t0 > 1e-6, t1 < 1 - 1e-6];
}

// Project geographic sub-polylines to viewport px, clip to padded viewport, and build corridor entries
function projectAndClipPolys(subPolys, map, mcLeft, mcTop, minX, minY, maxX, maxY) {
  const visPolys = [];
  const corridorPolys = [];
  let visiblePxLen = 0;
  const bufMinX = minX - SHARED_CORRIDOR_PX - 8;
  const bufMaxX = maxX + SHARED_CORRIDOR_PX + 8;
  const bufMinY = minY - SHARED_CORRIDOR_PX - 8;
  const bufMaxY = maxY + SHARED_CORRIDOR_PX + 8;

  for (let pi = 0; pi < subPolys.length; pi++) {
    const raw = subPolys[pi];
    if (!Array.isArray(raw) || raw.length < 2) continue;
    const n = raw.length;
    const px = new Float64Array(n);
    const py = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const pt = map.latLngToContainerPoint(raw[i]);
      px[i] = mcLeft + pt.x;
      py[i] = mcTop + pt.y;
    }

    // Build simplified viewport-buffered corridor polyline with AABB for O(1) reject
    const cPts = [];
    let cMinX = Infinity;
    let cMaxX = -Infinity;
    let cMinY = Infinity;
    let cMaxY = -Infinity;
    let lastCx = NaN;
    let lastCy = NaN;

    let curVis = null;
    for (let i = 0; i < n - 1; i++) {
      const x0 = px[i];
      const y0 = py[i];
      const x1 = px[i + 1];
      const y1 = py[i + 1];

      const bSeg = clipSegment(x0, y0, x1, y1, bufMinX, bufMinY, bufMaxX, bufMaxY);
      if (bSeg) {
        const [bx0, by0, bx1, by1, bClipStart] = bSeg;
        if (!cPts.length || bClipStart || Math.hypot(bx0 - lastCx, by0 - lastCy) > 2) {
          cPts.push([bx0, by0]);
          if (bx0 < cMinX) cMinX = bx0;
          if (bx0 > cMaxX) cMaxX = bx0;
          if (by0 < cMinY) cMinY = by0;
          if (by0 > cMaxY) cMaxY = by0;
          lastCx = bx0;
          lastCy = by0;
        }
        if (i === n - 2 || bSeg[5] || Math.hypot(bx1 - lastCx, by1 - lastCy) >= 4) {
          cPts.push([bx1, by1]);
          if (bx1 < cMinX) cMinX = bx1;
          if (bx1 > cMaxX) cMaxX = bx1;
          if (by1 < cMinY) cMinY = by1;
          if (by1 > cMaxY) cMaxY = by1;
          lastCx = bx1;
          lastCy = by1;
        }
      }

      const vSeg = clipSegment(x0, y0, x1, y1, minX, minY, maxX, maxY);
      if (!vSeg) {
        curVis = null;
        continue;
      }
      const [vx0, vy0, vx1, vy1, vClipStart, vClipEnd] = vSeg;
      const segLen = Math.hypot(vx1 - vx0, vy1 - vy0);
      if (segLen < 0.25) continue;
      visiblePxLen += segLen;
      if (!curVis || vClipStart) {
        curVis = [
          [vx0, vy0],
          [vx1, vy1]
        ];
        visPolys.push(curVis);
      } else {
        curVis.push([vx1, vy1]);
      }
      if (vClipEnd) curVis = null;
    }

    if (cPts.length >= 2) {
      corridorPolys.push({ pts: cPts, minX: cMinX, maxX: cMaxX, minY: cMinY, maxY: cMaxY });
    }
  }

  return { visPolys, corridorPolys, visiblePxLen };
}

function ptToCorridorsMinDistSq(px, py, corridors) {
  let bestSq = Infinity;
  for (let c = 0; c < corridors.length; c++) {
    const corr = corridors[c];
    if (
      px < corr.minX - SHARED_CORRIDOR_PX ||
      px > corr.maxX + SHARED_CORRIDOR_PX ||
      py < corr.minY - SHARED_CORRIDOR_PX ||
      py > corr.maxY + SHARED_CORRIDOR_PX
    ) {
      continue;
    }
    const pts = corr.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const ay = pts[i][1];
      const bx = pts[i + 1][0];
      const by = pts[i + 1][1];
      const dx = bx - ax;
      const dy = by - ay;
      const den = dx * dx + dy * dy;
      const t = den > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / den)) : 0;
      const ex = px - (ax + t * dx);
      const ey = py - (ay + t * dy);
      const dSq = ex * ex + ey * ey;
      if (dSq < bestSq) {
        bestSq = dSq;
        if (bestSq <= 4) return bestSq;
      }
    }
  }
  return bestSq;
}

function sampleVisPolys(visPolys, visiblePxLen) {
  const samples = [];
  if (!visPolys.length || !(visiblePxLen > 0)) return samples;
  const stepPx =
    visiblePxLen > 560
      ? Math.min(36, visiblePxLen / 26)
      : Math.max(16, Math.min(22, visiblePxLen / 16));

  for (let pi = 0; pi < visPolys.length; pi++) {
    const poly = visPolys[pi];
    if (!poly || poly.length < 2) continue;
    const m = poly.length;
    const cum = new Float64Array(m);
    for (let i = 1; i < m; i++) {
      cum[i] = cum[i - 1] + Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]);
    }
    const total = cum[m - 1];
    if (total < 1) continue;

    const count = Math.max(1, Math.round(total / stepPx));
    const spacing = total / count;
    let segI = 0;
    for (let k = 0; k < count; k++) {
      const targetD = (k + 0.5) * spacing;
      while (segI < m - 2 && cum[segI + 1] < targetD) segI++;
      const segLen = cum[segI + 1] - cum[segI];
      const t = segLen > 1e-6 ? Math.max(0, Math.min(1, (targetD - cum[segI]) / segLen)) : 0;
      const ax = poly[segI][0];
      const ay = poly[segI][1];
      const bx = poly[segI + 1][0];
      const by = poly[segI + 1][1];
      const x = ax + t * (bx - ax);
      const y = ay + t * (by - ay);
      const tx = segLen > 1e-6 ? (bx - ax) / segLen : 1;
      const ty = segLen > 1e-6 ? (by - ay) / segLen : 0;
      samples.push({
        x,
        y,
        nx: -ty,
        ny: tx,
        weight: spacing,
        polyIdx: pi,
        shared: false,
        stretchLen: 0,
        fracInStretch: 0.5
      });
    }
  }
  return samples;
}

export function declutter() {
  const W = innerWidth;
  const H = innerHeight;
  const topH = S.topH;
  const cardsH = S.cardsH;
  const SW = S.SW;
  const zoom = S.map && typeof S.map.getZoom === 'function' ? S.map.getZoom() : null;

  const hit = (r, p) => !(r.right < p.left + 1 || r.left > p.right - 1 || r.bottom < p.top + 1 || r.top > p.bottom - 1);
  const ov = (r, p) => !(r.right <= p.left + 1 || r.left >= p.right - 1 || r.bottom <= p.top + 1 || r.top >= p.bottom - 1);
  const inBox = r => r.top >= topH + 2 && r.left >= SW + 4 && r.bottom <= H - cardsH - 2 && r.right <= W - 4;
  const onScreen = r => r.right > SW && r.left < W && r.bottom > topH && r.top < H - cardsH;

  // Phase 1: Pure DOM read batch (zero preceding writes; recover natural rects via stored offsets)
  const mcRect = S.map && S.map.getContainer ? S.map.getContainer().getBoundingClientRect() : null;
  const mcLeft = mcRect ? mcRect.left : 0;
  const mcTop = mcRect ? mcRect.top : 0;
  const rawIcons = [...document.querySelectorAll('.dn,.zi .pk,.sm')];
  const rawEls = [...document.querySelectorAll('.leaflet-tooltip.lb')];

  const tipByMarkerEl = new Map();
  const pillLayerByEl = new Map();
  const indexMarkerGroup = (grp, collectPills) => {
    if (!grp || typeof grp.eachLayer !== 'function') return;
    grp.eachLayer(layer => {
      if (!layer) return;
      const mEl = typeof layer.getElement === 'function' ? layer.getElement() : null;
      const tt = typeof layer.getTooltip === 'function' ? layer.getTooltip() : null;
      const tEl = tt && (tt._container || (typeof tt.getElement === 'function' && tt.getElement()));
      if (mEl && tEl) tipByMarkerEl.set(mEl, tEl);
      if (!collectPills) return;
      const src =
        layer._segMeta || layer._segForceShow !== undefined
          ? layer
          : tt && (tt._segMeta || tt._segForceShow !== undefined)
            ? tt
            : null;
      const el = tEl || layer._container || mEl;
      if (!el) return;
      const meta = (src && src._segMeta) || el._segMeta || null;
      const forceShow = src ? !!src._segForceShow : !!el._segForceShow;
      const forceHide = src ? !!src._segForceHide : !!el._segForceHide;
      const tipLayer = tt || (layer.options && layer.options.direction ? layer : null);
      if (meta || forceShow || forceHide || tipLayer) {
        pillLayerByEl.set(el, { tt: tipLayer, meta, forceShow, forceHide });
      }
    });
  };
  indexMarkerGroup(S.lyrSights, true);
  indexMarkerGroup(S.lyrView, false);

  const markerPar = el =>
    el.parentElement && el.parentElement.classList.contains('leaflet-marker-icon') ? el.parentElement : null;
  const readZhMeta = (el, par) => {
    const tipEl = par ? tipByMarkerEl.get(par) || null : null;
    return {
      par,
      tipEl,
      prevZh: !!(par && par.classList.contains('dc-zh')),
      exempt:
        el.classList.contains('sel') ||
        !!(par && (par.classList.contains('mk-sch-hi') || par.classList.contains('sel'))),
      tipPrevZh: !!(tipEl && tipEl.classList.contains('dc-zh')),
      tipExempt: !!(tipEl && (tipEl.classList.contains('sel') || tipEl.classList.contains('mk-sch-hi')))
    };
  };

  const rawXfItems = [...document.querySelectorAll('.xf')]
    .map(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      const par = markerPar(el);
      return {
        ...readZhMeta(el, par),
        cx: (r.left + r.right) / 2,
        cy: (r.top + r.bottom) / 2,
        r,
        padded: padRect(r, XF_HALO_PAD)
      };
    })
    .filter(Boolean);

  const bmRects = [...document.querySelectorAll('.bm')]
    .map(e => e.getBoundingClientRect())
    .filter(r => r.width > 0 && r.height > 0);
  const bmCenters = bmRects.map(r => ({ cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2 }));

  const rawStItems = [...document.querySelectorAll('.st-dot')]
    .map(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      const par = markerPar(el);
      return {
        ...readZhMeta(el, par),
        cx: (r.left + r.right) / 2,
        cy: (r.top + r.bottom) / 2,
        sz: Math.max(r.width, r.height),
        r
      };
    })
    .filter(Boolean);

  const rawMidItems = [...document.querySelectorAll('.mid-dot')]
    .map(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      const par = markerPar(el);
      return {
        ...readZhMeta(el, par),
        cx: (r.left + r.right) / 2,
        cy: (r.top + r.bottom) / 2,
        r
      };
    })
    .filter(Boolean);

  const rawVpItems = [...document.querySelectorAll('.vp')]
    .map(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      const par = markerPar(el);
      return {
        ...readZhMeta(el, par),
        cx: (r.left + r.right) / 2,
        cy: (r.top + r.bottom) / 2,
        r,
        padded: padRect(r, VP_HALO_PAD)
      };
    })
    .filter(Boolean);

  const isZi = zoom != null && zoom >= 12;
  const rawIconItems = rawIcons
    .map((el, idx) => {
      const rawR = el.getBoundingClientRect();
      if (!rawR.width || !rawR.height) return null;
      const ox = el._dcOx || 0;
      const oy = el._dcOy || 0;
      const r = unshiftRect(rawR, ox, oy);
      const isPk = el.classList.contains('pk');
      const isSm = el.classList.contains('sm');
      const isHero = el.classList.contains('mk-hero');
      const isFood = el.classList.contains('mk-food');
      const isVf = el.classList.contains('mk-vf');
      const ic = el.dataset.ic || '';
      const isSec = isPk || isFood || ic === 'cof' || ic === 'fod' || ic === 'shp';
      const par = markerPar(el);
      const sz = isPk
        ? 24
        : isFood
          ? isSm || isZi
            ? 22
            : 19
          : isVf
            ? isSm || isZi
              ? 26
              : 22
            : isHero
              ? isSm || isZi
                ? 28
                : 22
              : isSm || isZi
                ? 24
                : 20;
      return {
        el,
        ...readZhMeta(el, par),
        idx,
        ox,
        oy,
        r,
        sz,
        rank: isPk ? 1 : isSec ? 2 : isHero ? 4 : 3,
        cx: (r.left + r.right) / 2,
        cy: (r.top + r.bottom) / 2
      };
    })
    .filter(Boolean);

  const baseMeta = S.BT.map(t => {
    const tt = t.m.getTooltip();
    if (!tt || !tt._container || !tt._map) return null;
    const ownEl = t.m.getElement();
    const own = ownEl && ownEl.getBoundingClientRect();
    const tr = tt._container.getBoundingClientRect();
    if (tr.width > 0 && tr.height > 0) {
      tt._w = Math.round(tr.width);
      tt._h = Math.round(tr.height);
    }
    return { t, tt, own, tr };
  }).filter(Boolean);

  const selEl = document.querySelector('.leaflet-tooltip.sel');
  const selTx = selEl && selEl.textContent;

  const pri = (e, segMeta) => {
    const isShort = e.classList.contains('sh') || !!(segMeta && segMeta.isShort);
    if (e.classList.contains('sel')) return 5;
    if (e.classList.contains('lbase')) return 4;
    if (e.classList.contains('llift')) return isShort ? 3.4 : 3.8;
    if (e.classList.contains('lleg') && e.classList.contains('trn')) return isShort ? 3.62 : 3.7;
    if (e.classList.contains('lxfer')) return 3.65;
    if (e.classList.contains('lwk')) return 3.55;
    if (e.classList.contains('lleg')) return 3;
    if (e.classList.contains('mid-lb')) return 1.8;
    return 2;
  };

  const els = rawEls
    .filter(e => {
      if (e.classList.contains('lbase')) return false;
      const info = pillLayerByEl.get(e);
      if (e._segForceHide || (info && info.forceHide)) return false;
      return true;
    })
    .map((e, idx) => {
      const isLift = e.classList.contains('llift');
      const isLeg = e.classList.contains('lleg');
      const isXfer = e.classList.contains('lxfer');
      const isWk = e.classList.contains('lwk');
      const rawR = e.getBoundingClientRect();
      const tx = e._dcTx || 0;
      const ty = e._dcTy || 0;
      const prevW = e._dcW || 0;
      const info = pillLayerByEl.get(e);
      const tt = (info && info.tt) || null;
      const segMeta = (info && info.meta) || e._segMeta || null;
      const forceShow = info ? info.forceShow : !!e._segForceShow;
      const curLl = tt && typeof tt.getLatLng === 'function' ? tt.getLatLng() : null;
      let r0 = unshiftRect(rawR, tx, ty);
      const wInt = r0.width > 0 ? Math.round(r0.width) : 0;
      const hInt = r0.height > 0 ? Math.round(r0.height) : 0;
      const needCenterFix = !!(
        tt &&
        wInt > 0 &&
        hInt > 0 &&
        (!tt._w || !tt._h) &&
        tt.options &&
        tt.options.direction === 'center'
      );
      if (needCenterFix) {
        r0 = unshiftRect(r0, Math.round(wInt / 2), Math.round(hInt / 2));
      }
      const pillW = wInt > 0 ? wInt : prevW;
      const chrono = segMeta && Number.isFinite(segMeta.chrono) ? segMeta.chrono : idx;
      return {
        e,
        tt,
        idx,
        chrono,
        curLl,
        tx,
        ty,
        prevW,
        vis: e.style.visibility,
        text: e.textContent,
        pri: forceShow ? 4.5 : pri(e, segMeta),
        r0,
        wInt,
        hInt,
        pillW,
        needCenterFix,
        segMeta,
        forceShow,
        sel: e.classList.contains('sel'),
        wk: isWk,
        keepVis: forceShow,
        pill: isWk || isXfer || isLeg || isLift
      };
    })
    .sort((a, b) => b.pri - a.pri || a.chrono - b.chrono || a.idx - b.idx);

  // Phase 2: Pure JS layout solver (zero DOM reads or writes)
  const iconWrites = [];
  const zhWrites = [];
  const zhHideTips = new Set();

  // Zoom-level floor & mid-zoom crowd culling (exempt: .sel / .mk-sch-hi; .bm base pins always visible)
  const wide = WIDE();
  const isBaseView = !!(S.cur && S.cur.t === 'base');
  const farZoom = isBaseView ? FAR_ZOOM_BASE : wide ? FAR_ZOOM_DESK : FAR_ZOOM_MOB;
  const crowdZoom = wide ? CROWD_ZOOM_DESK : CROWD_ZOOM_MOB;
  const hideAllFar = zoom != null && zoom < farZoom;
  const doCrowdCull = !hideAllFar && zoom != null && zoom < crowdZoom;
  const baseClear = wide ? BASE_CLEAR_DESK : BASE_CLEAR_MOB;
  const pairClear = wide ? PAIR_CLEAR_DESK : PAIR_CLEAR_MOB;
  const hubClear = wide ? HUB_CLEAR_DESK : HUB_CLEAR_MOB;
  const keptCrowdPts = [];

  const nearBase = (cx, cy) => {
    for (let i = 0; i < bmCenters.length; i++) {
      if (Math.hypot(cx - bmCenters[i].cx, cy - bmCenters[i].cy) < baseClear) return true;
    }
    return false;
  };
  const nearKept = (cx, cy, reqDist) => {
    for (let i = 0; i < keptCrowdPts.length; i++) {
      if (Math.hypot(cx - keptCrowdPts[i].cx, cy - keptCrowdPts[i].cy) < reqDist) return true;
    }
    return false;
  };
  const recordZh = (item, hide) => {
    if (item.par && item.prevZh !== hide) zhWrites.push([item.par, hide]);
    if (item.tipEl) {
      const hideTip = hide && !item.tipExempt;
      if (hideTip) zhHideTips.add(item.tipEl);
      if (item.tipPrevZh !== hideTip) zhWrites.push([item.tipEl, hideTip]);
    }
  };

  if (doCrowdCull) {
    const seedExempt = list => {
      for (let i = 0; i < list.length; i++) {
        if (list[i].exempt) keptCrowdPts.push({ cx: list[i].cx, cy: list[i].cy });
      }
    };
    seedExempt(rawIconItems);
    seedExempt(rawXfItems);
    seedExempt(rawStItems);
    seedExempt(rawVpItems);
    seedExempt(rawMidItems);
  }

  const allSortedIcons = rawIconItems.slice().sort((a, b) => b.rank - a.rank || a.idx - b.idx);
  const sortedIcons = [];
  const evalIcon = item => {
    let hide = false;
    if (!item.exempt) {
      if (hideAllFar) hide = true;
      else if (doCrowdCull && (nearBase(item.cx, item.cy) || nearKept(item.cx, item.cy, pairClear))) hide = true;
    }
    recordZh(item, hide);
    if (hide) {
      if (item.ox || item.oy) iconWrites.push([item.el, item.par, 0, 0]);
    } else {
      if (doCrowdCull && !item.exempt) keptCrowdPts.push({ cx: item.cx, cy: item.cy });
      sortedIcons.push(item);
    }
  };

  // Priority at mid-zoom: 1) exempt (.sel/.mk-sch-hi), 2) major landmarks (rank=3), 3) hubs (.xf/.st-dot), 4) secondary stops & viewpoints
  for (let i = 0; i < allSortedIcons.length; i++) {
    if (allSortedIcons[i].rank >= 3) evalIcon(allSortedIcons[i]);
  }

  const xfItems = [];
  for (let i = 0; i < rawXfItems.length; i++) {
    const item = rawXfItems[i];
    let hide = false;
    if (!item.exempt) {
      if (hideAllFar) hide = true;
      else if (doCrowdCull && (nearBase(item.cx, item.cy) || nearKept(item.cx, item.cy, hubClear))) hide = true;
    }
    recordZh(item, hide);
    if (!hide) {
      if (doCrowdCull && !item.exempt) keptCrowdPts.push({ cx: item.cx, cy: item.cy });
      xfItems.push(item);
    }
  }

  const stItems = [];
  for (let i = 0; i < rawStItems.length; i++) {
    const item = rawStItems[i];
    let hide = false;
    if (!item.exempt) {
      if (hideAllFar) hide = true;
      else if (doCrowdCull && (nearBase(item.cx, item.cy) || nearKept(item.cx, item.cy, hubClear))) hide = true;
    }
    recordZh(item, hide);
    if (!hide) {
      if (doCrowdCull && !item.exempt) keptCrowdPts.push({ cx: item.cx, cy: item.cy });
      stItems.push(item);
    }
  }
  const stRects = stItems.map(s => s.r);

  for (let i = 0; i < allSortedIcons.length; i++) {
    if (allSortedIcons[i].rank < 3) evalIcon(allSortedIcons[i]);
  }

  const vpRects = [];
  for (let i = 0; i < rawVpItems.length; i++) {
    const item = rawVpItems[i];
    let hide = false;
    if (!item.exempt) {
      if (hideAllFar) hide = true;
      else if (doCrowdCull && (nearBase(item.cx, item.cy) || nearKept(item.cx, item.cy, pairClear))) hide = true;
    }
    recordZh(item, hide);
    if (!hide) {
      if (doCrowdCull && !item.exempt) keptCrowdPts.push({ cx: item.cx, cy: item.cy });
      vpRects.push(item.padded);
    }
  }

  for (let i = 0; i < rawMidItems.length; i++) {
    const item = rawMidItems[i];
    let hide = false;
    if (!item.exempt) {
      if (hideAllFar) hide = true;
      else if (doCrowdCull && (nearBase(item.cx, item.cy) || nearKept(item.cx, item.cy, hubClear))) hide = true;
    }
    recordZh(item, hide);
    if (!hide && doCrowdCull && !item.exempt) keptCrowdPts.push({ cx: item.cx, cy: item.cy });
  }

  const iconRects = [];
  const placedIcons = [];

  sortedIcons.forEach(item => {
    let nearestXf = null;
    let minXfD = Infinity;
    let touchesXf = false;
    for (const x of xfItems) {
      const d = Math.hypot(item.cx - x.cx, item.cy - x.cy);
      if (d < minXfD) {
        minXfD = d;
        nearestXf = x;
      }
      if (overlapArea(item.r, x.padded) > 0) touchesXf = true;
    }

    let bestDx = 0;
    let bestDy = 0;
    let bestRect = item.r;

    if (nearestXf && (minXfD < XF_TRIGGER_DIST || touchesXf)) {
      const baseAngle = minXfD >= 2 ? Math.atan2(item.cy - nearestXf.cy, item.cx - nearestXf.cx) : -Math.PI / 4;
      let bestScore = Infinity;

      for (const rad of XF_PUSH_RADII) {
        for (const dAng of ANGLE_STEPS) {
          const ang = baseAngle + dAng;
          const tx = nearestXf.cx + rad * Math.cos(ang);
          const ty = nearestXf.cy + rad * Math.sin(ang);
          const dx = Math.round(tx - item.cx);
          const dy = Math.round(ty - item.cy);
          const candR = {
            left: item.r.left + dx,
            right: item.r.right + dx,
            top: item.r.top + dy,
            bottom: item.r.bottom + dy,
            width: item.r.width,
            height: item.r.height
          };
          const candCx = item.cx + dx;
          const candCy = item.cy + dy;
          let score = Math.abs(dAng) * 18 + (rad - XF_PUSH_RADII[0]) * 8;

          for (const x of xfItems) {
            const rawOv = overlapArea(candR, x.r);
            if (rawOv > 0) score += 50000 + rawOv * 500;
            const padOv = overlapArea(candR, x.padded);
            if (padOv > 0) score += 10000 + padOv * 200;
            const distXf = Math.hypot(candCx - x.cx, candCy - x.cy);
            if (distXf < XF_MIN_DIST) score += 10000 + (XF_MIN_DIST - distXf) * 200;
          }
          for (const s of stItems) {
            const sReq = Math.max(21, iconMinDist(item.sz, s.sz));
            const distSt = Math.hypot(candCx - s.cx, candCy - s.cy);
            if (distSt < sReq) score += 8000 + (sReq - distSt) * 200;
          }
          for (const br of bmRects) {
            const bov = overlapArea(candR, br);
            if (bov > 0) score += 800 + bov * 20;
          }
          for (const vr of vpRects) {
            const vov = overlapArea(candR, vr);
            if (vov > 0) score += 400 + vov * 12;
          }
          for (const p of placedIcons) {
            const pReq = iconMinDist(item.sz, p.sz);
            const distP = Math.hypot(candCx - p.cx, candCy - p.cy);
            if (distP < pReq) score += 4000 + (pReq - distP) * 180;
            const iov = overlapArea(candR, p.r);
            if (iov > 0) score += 400 + iov * 12;
          }
          if (candR.left < SW + 4 || candR.right > W - 4 || candR.top < topH + 2 || candR.bottom > H - cardsH - 2) {
            score += 600;
          }

          if (score < bestScore) {
            bestScore = score;
            bestDx = dx;
            bestDy = dy;
            bestRect = candR;
          }
        }
      }
    } else {
      // Mutual separation of closely-spaced icons (.dn / .sm / .pk) and .st-dot stations
      let conflict = null;
      let minRatio = Infinity;
      for (const p of placedIcons) {
        const req = iconMinDist(item.sz, p.sz);
        const d = Math.hypot(item.cx - p.cx, item.cy - p.cy);
        if (d < req && d / req < minRatio) {
          minRatio = d / req;
          conflict = { cx: p.cx, cy: p.cy, req, d };
        }
      }
      for (const s of stItems) {
        const req = Math.max(21, iconMinDist(item.sz, s.sz));
        const d = Math.hypot(item.cx - s.cx, item.cy - s.cy);
        if (d < req && d / req < minRatio) {
          minRatio = d / req;
          conflict = { cx: s.cx, cy: s.cy, req, d };
        }
      }

      if (conflict) {
        const baseAngle = conflict.d >= 2 ? Math.atan2(item.cy - conflict.cy, item.cx - conflict.cx) : Math.PI;
        const radii = [conflict.req, conflict.req + 5, conflict.req + 12];
        let bestScore = Infinity;

        for (const rad of radii) {
          for (const dAng of ANGLE_STEPS) {
            const ang = baseAngle + dAng;
            const tx = conflict.cx + rad * Math.cos(ang);
            const ty = conflict.cy + rad * Math.sin(ang);
            const dx = Math.round(tx - item.cx);
            const dy = Math.round(ty - item.cy);
            const disp = Math.hypot(dx, dy);
            if (disp > MAX_ICON_DISP) continue;
            const candR = {
              left: item.r.left + dx,
              right: item.r.right + dx,
              top: item.r.top + dy,
              bottom: item.r.bottom + dy,
              width: item.r.width,
              height: item.r.height
            };
            const candCx = item.cx + dx;
            const candCy = item.cy + dy;
            let score = disp * 3 + Math.abs(dAng) * 14;

            for (const x of xfItems) {
              const rawOv = overlapArea(candR, x.r);
              if (rawOv > 0) score += 50000 + rawOv * 500;
              const padOv = overlapArea(candR, x.padded);
              if (padOv > 0) score += 10000 + padOv * 200;
              const distXf = Math.hypot(candCx - x.cx, candCy - x.cy);
              if (distXf < XF_MIN_DIST) score += 10000 + (XF_MIN_DIST - distXf) * 200;
            }
            for (const s of stItems) {
              const sReq = Math.max(21, iconMinDist(item.sz, s.sz));
              const distSt = Math.hypot(candCx - s.cx, candCy - s.cy);
              if (distSt < sReq) score += 8000 + (sReq - distSt) * 200;
            }
            for (const p of placedIcons) {
              const pReq = iconMinDist(item.sz, p.sz);
              const distP = Math.hypot(candCx - p.cx, candCy - p.cy);
              if (distP < pReq) score += 4000 + (pReq - distP) * 200;
              if (candCx > p.cx + 6 && candCx < p.cx + 46 && Math.abs(candCy - p.cy) < 11) {
                score += 120;
              }
            }
            for (const br of bmRects) {
              const bov = overlapArea(candR, br);
              if (bov > 0) score += 1200 + bov * 30;
            }
            for (const vr of vpRects) {
              const vov = overlapArea(candR, vr);
              if (vov > 0) score += 600 + vov * 15;
            }
            if (candR.left < SW + 4 || candR.right > W - 4 || candR.top < topH + 2 || candR.bottom > H - cardsH - 2) {
              score += 2000;
            }

            if (score < bestScore) {
              bestScore = score;
              bestDx = dx;
              bestDy = dy;
              bestRect = candR;
            }
          }
        }
      }
    }

    if (bestDx !== item.ox || bestDy !== item.oy) {
      iconWrites.push([item.el, item.par, bestDx, bestDy]);
    }
    placedIcons.push({ cx: item.cx + bestDx, cy: item.cy + bestDy, sz: item.sz, r: bestRect });
    iconRects.push(bestRect);
  });

  // Assemble obstacle rects (with +4 px halo on every .xf ring and +2 px halo on .vp viewpoints)
  const xfRects = xfItems.map(x => x.padded);
  const placed = [...xfRects, ...bmRects, ...stRects, ...iconRects];

  // Solve base label directions analytically before placing pills/sight labels
  const dirWrites = [];
  baseMeta.forEach(({ t, tt, own, tr }) => {
    const cx = own ? (own.left + own.right) / 2 : tr.left;
    const cy = own ? (own.top + own.bottom) / 2 : tr.top;
    const tw = tr.width;
    const th = tr.height;
    let bestD = null;
    let bestR = null;
    for (const d of [t.d, ...['right', 'left', 'bottom', 'top'].filter(x => x !== t.d)]) {
      const r = baseBox(cx, cy, t.w, t.hh, tw, th, d);
      if (
        r.left >= SW + 6 &&
        r.right <= W - 6 &&
        r.top >= topH &&
        r.bottom <= H - cardsH &&
        !placed.some(p => (!own || p.left !== own.left || p.top !== own.top) && ov(r, p)) &&
        !vpRects.some(v => ov(r, v))
      ) {
        bestD = d;
        bestR = r;
        break;
      }
    }
    if (!bestD) {
      bestD = t.d;
      bestR = baseBox(cx, cy, t.w, t.hh, tw, th, bestD);
      if (bestR.left < SW + 6) {
        bestD = 'right';
        bestR = baseBox(cx, cy, t.w, t.hh, tw, th, 'right');
      } else if (bestR.right > W - 6) {
        bestD = 'left';
        bestR = baseBox(cx, cy, t.w, t.hh, tw, th, 'left');
      }
    }
    if (tt.options.direction !== bestD) {
      dirWrites.push([t, bestD]);
    }
    placed.push(bestR);
  });

  // Solve pills and sight labels (Unified Smart Corridor-Overlap Suppression + Dynamic Viewport-Aware Anchoring)
  const pillWrites = [];
  const pillLatLngWrites = [];
  const centerFixWrites = [];
  const placedPillHalos = [];
  const placedCorridorsByMode = new Map();
  const map = S.map;
  const clipMinX = SW + 14;
  const clipMaxX = W - 14;
  const clipMinY = topH + 12;
  const clipMaxY = H - cardsH - 12;
  const hasClipBox = clipMaxX > clipMinX + 20 && clipMaxY > clipMinY + 20;

  const isPillClean = r =>
    inBox(r) &&
    !placed.some(p => hit(r, p)) &&
    !placedPillHalos.some(h => hit(r, h)) &&
    !vpRects.some(v => hit(r, v));

  els.forEach(
    ({ e, tt, curLl, tx, ty, prevW, vis, text, r0, wInt, hInt, pillW, needCenterFix, segMeta, forceShow, sel, pill }) => {
      if (needCenterFix) {
        centerFixWrites.push([tt, wInt, hInt]);
      }
      if (zhHideTips.has(e)) {
        if (tx || ty || vis) pillWrites.push([e, 0, 0, '', pillW]);
        return;
      }
      if (sel) {
        placed.push(r0);
        if (tx || ty || vis) pillWrites.push([e, 0, 0, '', pillW]);
        return;
      }
      if (selTx && text === selTx) {
        if (tx || ty || vis !== 'hidden') pillWrites.push([e, 0, 0, 'hidden', pillW]);
        return;
      }
      if (!wInt || !hInt) {
        if (tx || ty || vis) pillWrites.push([e, 0, 0, '', pillW]);
        return;
      }

      const subPolys =
        segMeta && Array.isArray(segMeta.subPolys) && segMeta.subPolys.length
          ? segMeta.subPolys
          : segMeta && Array.isArray(segMeta.pts) && segMeta.pts.length >= 2
            ? [segMeta.pts]
            : null;

      // Dynamic viewport-aware anchoring & shared-corridor overlap suppression for polyline-backed route pills
      if (pill && subPolys && map && hasClipBox) {
        const hidePill = () => {
          if (tt && tt._dcMoved && segMeta.homeLl) {
            pillLatLngWrites.push([tt, segMeta.homeLl, false, wInt, hInt]);
          }
          if (tx || ty || vis !== 'hidden' || (wInt > 0 && prevW !== wInt)) {
            pillWrites.push([e, 0, 0, 'hidden', pillW]);
          }
        };

        if (!forceShow && !passesZoomSpan(segMeta, zoom, pillW)) {
          hidePill();
          return;
        }

        const { visPolys, corridorPolys, visiblePxLen } = projectAndClipPolys(
          subPolys,
          map,
          mcLeft,
          mcTop,
          clipMinX,
          clipMinY,
          clipMaxX,
          clipMaxY
        );
        const minVisPx = Math.max(pillW * 0.55, 52);

        if (!forceShow && visiblePxLen < minVisPx) {
          hidePill();
          return;
        }

        const samples = sampleVisPolys(visPolys, visiblePxLen);
        const modeGrp = segMeta.modeGrp || 'car';
        const corridors = placedCorridorsByMode.get(modeGrp) || [];

        if (!forceShow) {
          let uniqueVisiblePx = 0;
          for (let i = 0; i < samples.length; i++) {
            const s = samples[i];
            if (corridors.length && ptToCorridorsMinDistSq(s.x, s.y, corridors) <= SHARED_CORRIDOR_SQ) {
              s.shared = true;
            } else {
              uniqueVisiblePx += s.weight;
            }
          }
          if (uniqueVisiblePx < minVisPx || (visiblePxLen > minVisPx * 2 && uniqueVisiblePx < visiblePxLen * 0.26)) {
            hidePill();
            return;
          }
        }

        // Partition non-shared samples (or all samples if forced) into contiguous stretches
        let maxStretchLen = 0;
        let runStart = -1;
        let runLen = 0;
        const finishRun = endExclusive => {
          if (runStart < 0) return;
          if (runLen > maxStretchLen) maxStretchLen = runLen;
          let acc = 0;
          for (let k = runStart; k < endExclusive; k++) {
            samples[k].stretchLen = runLen;
            samples[k].fracInStretch = runLen > 1e-6 ? (acc + samples[k].weight * 0.5) / runLen : 0.5;
            acc += samples[k].weight;
          }
          runStart = -1;
          runLen = 0;
        };
        for (let i = 0; i < samples.length; i++) {
          const s = samples[i];
          const okSample = forceShow || !s.shared;
          if (okSample) {
            if (runStart >= 0 && samples[i - 1].polyIdx !== s.polyIdx) finishRun(i);
            if (runStart < 0) runStart = i;
            runLen += s.weight;
          } else {
            finishRun(i);
          }
        }
        finishRun(samples.length);

        const halfW = wInt * 0.5;
        const halfH = hInt * 0.5;
        const rectAt = (cx, cy) => ({
          left: cx - halfW,
          right: cx + halfW,
          top: cy - halfH,
          bottom: cy + halfH,
          width: wInt,
          height: hInt
        });

        let hx = NaN;
        let hy = NaN;
        let homeInClip = false;
        let homeShared = false;
        if (segMeta.homeLl) {
          const hPt = map.latLngToContainerPoint(segMeta.homeLl);
          hx = mcLeft + hPt.x;
          hy = mcTop + hPt.y;
          homeInClip = hx >= clipMinX && hx <= clipMaxX && hy >= clipMinY && hy <= clipMaxY;
          homeShared = !forceShow && corridors.length > 0 && ptToCorridorsMinDistSq(hx, hy, corridors) <= SHARED_CORRIDOR_SQ;
        }

        let best = null;
        let chosenIsHome = false;

        // Prefer staying at homeLl if it is visible, non-shared, and 100% unobstructed
        if (homeInClip && !homeShared) {
          const hr = rectAt(hx, hy);
          if (isPillClean(hr)) {
            best = { cx: hx, cy: hy, r: hr, score: -1 };
            chosenIsHome = true;
          }
        }

        // Otherwise search non-shared visible stretches with perpendicular normal nudges
        if (!best && samples.length) {
          let bestScore = Infinity;
          for (let i = 0; i < samples.length; i++) {
            const s = samples[i];
            if (!forceShow && s.shared) continue;
            const stretchPen = (maxStretchLen - s.stretchLen) * 0.35;
            const centerPen = Math.abs(s.fracInStretch - 0.5) * 42;
            for (let oi = 0; oi < NORMAL_OFFSETS.length; oi++) {
              const off = NORMAL_OFFSETS[oi];
              const cx = s.x + s.nx * off;
              const cy = s.y + s.ny * off;
              const r = rectAt(cx, cy);
              if (!isPillClean(r)) continue;
              const absOff = Math.abs(off);
              const offPen = absOff * (absOff > 24 ? 2.6 : 1.7);
              const homePen = homeInClip ? Math.min(80, Math.hypot(cx - hx, cy - hy) * 0.08) : 0;
              const edgeDist = Math.min(
                r.left - (SW + 4),
                W - 4 - r.right,
                r.top - (topH + 2),
                H - cardsH - 2 - r.bottom
              );
              const edgePen = edgeDist < 12 ? (12 - edgeDist) * 1.5 : 0;
              const score = stretchPen + centerPen + offPen + homePen + edgePen;
              if (score < bestScore) {
                bestScore = score;
                best = { cx, cy, r, score };
              }
            }
          }
        }

        // Forced-show fallback when a highlighted segment has zero collision-free spot
        if (!best && forceShow) {
          const fallbackPts = samples.length
            ? samples
            : Number.isFinite(hx)
              ? [{ x: hx, y: hy, nx: 0, ny: -1, stretchLen: 0, fracInStretch: 0.5 }]
              : [];
          let bestScore = Infinity;
          for (let i = 0; i < fallbackPts.length; i++) {
            const s = fallbackPts[i];
            for (let oi = 0; oi < NORMAL_OFFSETS.length; oi++) {
              const off = NORMAL_OFFSETS[oi];
              const cx = s.x + s.nx * off;
              const cy = s.y + s.ny * off;
              const r = rectAt(cx, cy);
              let xfOv = 0;
              for (let k = 0; k < xfRects.length; k++) xfOv += overlapArea(r, xfRects[k]);
              let phOv = 0;
              for (let k = 0; k < placedPillHalos.length; k++) phOv += overlapArea(r, placedPillHalos[k]);
              let vpOv = 0;
              for (let k = 0; k < vpRects.length; k++) vpOv += overlapArea(r, vpRects[k]);
              let ovSum = 0;
              for (let k = 0; k < placed.length; k++) ovSum += overlapArea(r, placed[k]);
              const oob =
                Math.max(0, SW + 4 - r.left) +
                Math.max(0, r.right - (W - 4)) +
                Math.max(0, topH + 2 - r.top) +
                Math.max(0, r.bottom - (H - cardsH - 2));
              const score = xfOv * 500 + phOv * 400 + vpOv * 300 + ovSum + oob * 80 + Math.abs(off) * 1.5;
              if (score < bestScore) {
                bestScore = score;
                best = { cx, cy, r, score };
              }
            }
          }
          if (!best && Number.isFinite(hx)) {
            best = { cx: hx, cy: hy, r: rectAt(hx, hy), score: 0 };
            chosenIsHome = true;
          }
        }

        if (!best) {
          hidePill();
          return;
        }

        placed.push(best.r);
        placedPillHalos.push(padRect(best.r, PILL_HALO_PAD));
        if (corridorPolys.length) {
          let list = placedCorridorsByMode.get(modeGrp);
          if (!list) {
            list = [];
            placedCorridorsByMode.set(modeGrp, list);
          }
          for (let i = 0; i < corridorPolys.length; i++) list.push(corridorPolys[i]);
        }

        const curPt = curLl ? map.latLngToContainerPoint(curLl) : null;
        const curCx = curPt ? mcLeft + curPt.x : (r0.left + r0.right) * 0.5;
        const curCy = curPt ? mcTop + curPt.y : (r0.top + r0.bottom) * 0.5;
        const moveDist = Math.hypot(best.cx - curCx, best.cy - curCy);
        const homeDist = Number.isFinite(hx) ? Math.hypot(best.cx - hx, best.cy - hy) : Infinity;

        let nextDx = 0;
        let nextDy = 0;
        if (tt && typeof tt.setLatLng === 'function' && (chosenIsHome || homeDist <= MOVE_THRESHOLD_PX) && segMeta.homeLl) {
          if (tt._dcMoved || moveDist > MOVE_THRESHOLD_PX) {
            pillLatLngWrites.push([tt, segMeta.homeLl, false, wInt, hInt]);
          } else {
            nextDx = Math.round(best.cx - curCx);
            nextDy = Math.round(best.cy - curCy);
          }
        } else if (tt && typeof tt.setLatLng === 'function' && moveDist > MOVE_THRESHOLD_PX) {
          const nextLl = map.containerPointToLatLng([best.cx - mcLeft, best.cy - mcTop]);
          pillLatLngWrites.push([tt, nextLl, true, wInt, hInt]);
        } else {
          nextDx = Math.round(best.cx - curCx);
          nextDy = Math.round(best.cy - curCy);
        }

        if (nextDx !== tx || nextDy !== ty || vis !== '' || (wInt > 0 && prevW !== wInt)) {
          pillWrites.push([e, nextDx, nextDy, '', pillW]);
        }
        return;
      }

      // Fallback for non-polyline pills (no segMeta.pts)
      if (pill) {
        if (segMeta && !forceShow && !passesZoomSpan(segMeta, zoom, pillW)) {
          if (tx || ty || vis !== 'hidden' || (wInt > 0 && prevW !== wInt)) {
            pillWrites.push([e, 0, 0, 'hidden', pillW]);
          }
          return;
        }
        let nextDx = 0;
        let nextDy = 0;
        let nextVis = '';
        let ok = false;
        for (const [dx, dy] of PILL_SHIFTS) {
          const r = {
            left: r0.left + dx,
            right: r0.right + dx,
            top: r0.top + dy,
            bottom: r0.bottom + dy,
            width: r0.width,
            height: r0.height
          };
          if (isPillClean(r)) {
            nextDx = dx;
            nextDy = dy;
            placed.push(r);
            placedPillHalos.push(padRect(r, PILL_HALO_PAD));
            ok = true;
            break;
          }
        }

        if (!ok) {
          if (forceShow && onScreen(r0)) {
            let best = null;
            let bestScore = Infinity;
            for (const [dx, dy] of PILL_SHIFTS) {
              const r = {
                left: r0.left + dx,
                right: r0.right + dx,
                top: r0.top + dy,
                bottom: r0.bottom + dy,
                width: r0.width,
                height: r0.height
              };
              let xfOv = 0;
              for (const x of xfRects) xfOv += overlapArea(r, x);
              let phOv = 0;
              for (const h of placedPillHalos) phOv += overlapArea(r, h);
              let vpOv = 0;
              for (const v of vpRects) vpOv += overlapArea(r, v);
              let ovSum = 0;
              for (const p of placed) ovSum += overlapArea(r, p);
              const oob =
                Math.max(0, SW + 4 - r.left) +
                Math.max(0, r.right - (W - 4)) +
                Math.max(0, topH + 2 - r.top) +
                Math.max(0, r.bottom - (H - cardsH - 2));
              const score = xfOv * 500 + phOv * 400 + vpOv * 300 + ovSum + oob * 80 + Math.hypot(dx, dy) * 0.4;
              if (score < bestScore) {
                bestScore = score;
                best = { dx, dy, r };
              }
            }
            if (best) {
              nextDx = best.dx;
              nextDy = best.dy;
              placed.push(best.r);
              placedPillHalos.push(padRect(best.r, PILL_HALO_PAD));
            } else {
              nextVis = 'hidden';
            }
          } else {
            nextVis = 'hidden';
          }
        }

        if (nextDx !== tx || nextDy !== ty || vis !== nextVis || (wInt > 0 && prevW !== wInt)) {
          pillWrites.push([e, nextDx, nextDy, nextVis, pillW]);
        }
        return;
      }

      const nextVis =
        !inBox(r0) || placed.some(p => hit(r0, p)) || vpRects.some(v => overlapArea(r0, v) > 80) ? 'hidden' : '';
      if (!nextVis) placed.push(r0);
      if (tx || ty || vis !== nextVis) {
        pillWrites.push([e, 0, 0, nextVis, pillW]);
      }
    }
  );

  // Phase 3: Pure DOM write batch (CSS custom props --ox/--oy drive transform: translate() in map.css;
  // cached tt._w/_h ensures tt.setLatLng() performs zero layout reflow; independent CSS translate shifts residual px)
  zhWrites.forEach(([node, hide]) => {
    node.classList.toggle('dc-zh', hide);
  });

  iconWrites.forEach(([el, par, dx, dy]) => {
    el._dcOx = dx;
    el._dcOy = dy;
    if (el.style.transform) el.style.transform = '';
    if (dx || dy) {
      el.style.setProperty('--ox', dx + 'px');
      el.style.setProperty('--oy', dy + 'px');
      el.style.pointerEvents = 'auto';
      if (par) par.style.pointerEvents = 'none';
    } else {
      el.style.removeProperty('--ox');
      el.style.removeProperty('--oy');
      if (el.style.pointerEvents) el.style.pointerEvents = '';
      if (par && par.style.pointerEvents) par.style.pointerEvents = '';
    }
  });

  dirWrites.forEach(([t, bestD]) => setDir(t, bestD));

  const movedTips = new Set();
  pillLatLngWrites.forEach(([tt, nextLl, moved, w, h]) => {
    if (!tt || !tt._map || typeof tt.setLatLng !== 'function') return;
    if (w > 0 && h > 0) {
      tt._w = w;
      tt._h = h;
    }
    tt._dcMoved = moved;
    movedTips.add(tt);
    tt.setLatLng(nextLl);
  });

  centerFixWrites.forEach(([tt, w, h]) => {
    tt._w = w;
    tt._h = h;
    if (!movedTips.has(tt) && tt._map && typeof tt._updatePosition === 'function') tt._updatePosition();
  });

  pillWrites.forEach(([e, dx, dy, vis, w]) => {
    e._dcTx = dx;
    e._dcTy = dy;
    if (w > 0) e._dcW = w;
    const tr = dx || dy ? `${dx}px ${dy}px` : '';
    if (e.style.translate !== tr) e.style.translate = tr;
    if (e.style.visibility !== vis) e.style.visibility = vis;
  });
}
