// Eurotour · Map label, pill decluttering & .xf non-occlusion engine

import { S } from './state.js';

let _dcRaf = 0;
let _dcTimer = null;

// Screen-space non-occlusion thresholds for .dn / .pk / .sm near 24px .xf icon badges & mutual icon clusters
const XF_ICON_SZ = 24;
const XF_MIN_DIST = XF_ICON_SZ + 4;
const XF_TRIGGER_DIST = XF_ICON_SZ + 6;
const XF_PUSH_RADII = [28, 32, 36, 40];
const XF_HALO_PAD = 4;
const VP_HALO_PAD = 2;
const ICON_MIN_DIST = 20;
const ICON_MAX_DIST = 27;
const MAX_ICON_DISP = 42;
const BASE_GAP_X = 6;
const BASE_GAP_Y = 4;
const ANGLE_STEPS = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180].map(a => (a * Math.PI) / 180);

function iconMinDist(szA, szB) {
  return Math.max(ICON_MIN_DIST, Math.min(ICON_MAX_DIST, Math.round((szA + szB) * 0.48)));
}

// Zoom-proportional screen-length culling constants (Web Mercator px/m)
const EARTH_CIRCUM_M = 40075016.686;
const DEG_TO_RAD = Math.PI / 180;
const MIN_COS_LAT = 0.15;
const SPAN_DIAG_MULT = 1.45;
const SPAN_PATH_FRAC = 0.45;
const XFER_W_MULT = 1.05;
const XFER_MIN_PX = 110;
const SEG_W_MULT = 0.8;
const SEG_MIN_PX = 72;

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
  const rawIcons = [...document.querySelectorAll('.dn,.zi .pk,.sm')];
  const rawEls = [...document.querySelectorAll('.leaflet-tooltip.lb')];

  const xfItems = [...document.querySelectorAll('.xf')]
    .map(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      return {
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

  const stItems = [...document.querySelectorAll('.st-dot')]
    .map(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      return {
        cx: (r.left + r.right) / 2,
        cy: (r.top + r.bottom) / 2,
        sz: Math.max(r.width, r.height),
        r
      };
    })
    .filter(Boolean);
  const stRects = stItems.map(s => s.r);

  const vpRects = [...document.querySelectorAll('.vp')]
    .map(e => e.getBoundingClientRect())
    .filter(r => r.width > 0 && r.height > 0)
    .map(r => padRect(r, VP_HALO_PAD));

  const isZi = zoom != null && zoom >= 12;
  const iconItems = rawIcons
    .map((el, idx) => {
      const rawR = el.getBoundingClientRect();
      if (!rawR.width || !rawR.height) return null;
      const ox = el._dcOx || 0;
      const oy = el._dcOy || 0;
      const r = unshiftRect(rawR, ox, oy);
      const isPk = el.classList.contains('pk');
      const isSm = el.classList.contains('sm');
      const ic = el.dataset.ic || '';
      const isSec = isPk || ic === 'cof' || ic === 'fod' || ic === 'shp';
      const par = el.parentElement && el.parentElement.classList.contains('leaflet-marker-icon') ? el.parentElement : null;
      return {
        el,
        par,
        idx,
        ox,
        oy,
        r,
        sz: isSm ? 28 : isPk ? 24 : isZi ? 26 : 20,
        rank: isPk ? 1 : isSec ? 2 : 3,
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

  const pri = e => {
    if (e.classList.contains('sel')) return 5;
    if (e.classList.contains('lbase')) return 4;
    if (e.classList.contains('llift')) return e.classList.contains('sh') ? 3.4 : 3.8;
    if (e.classList.contains('lleg') && e.classList.contains('trn') && !e.classList.contains('sh')) return 3.7;
    if (e.classList.contains('lxfer')) return 3.65;
    if (e.classList.contains('lwk')) return 3.55;
    if (e.classList.contains('lleg')) return 3;
    if (e.classList.contains('mid-lb')) return 1.8;
    return 2;
  };

  const pillLayerByEl = new Map();
  if (S.lyrSights && typeof S.lyrSights.eachLayer === 'function') {
    S.lyrSights.eachLayer(layer => {
      if (!layer) return;
      const tt = typeof layer.getTooltip === 'function' ? layer.getTooltip() : null;
      const src =
        layer._segMeta || layer._segForceShow !== undefined
          ? layer
          : tt && (tt._segMeta || tt._segForceShow !== undefined)
            ? tt
            : null;
      const el =
        (tt && (tt._container || (typeof tt.getElement === 'function' && tt.getElement()))) ||
        layer._container ||
        (typeof layer.getElement === 'function' && layer.getElement());
      if (!el) return;
      const meta = (src && src._segMeta) || el._segMeta || null;
      const forceShow = src ? !!src._segForceShow : !!el._segForceShow;
      const tipLayer = tt || (layer.options && layer.options.direction ? layer : null);
      if (meta || forceShow || tipLayer) {
        pillLayerByEl.set(el, { tt: tipLayer, meta, forceShow });
      }
    });
  }

  const els = rawEls
    .filter(e => !e.classList.contains('lbase'))
    .map(e => {
      const isLift = e.classList.contains('llift');
      const isLeg = e.classList.contains('lleg');
      const isXfer = e.classList.contains('lxfer');
      const isWk = e.classList.contains('lwk');
      const isSh = e.classList.contains('sh');
      const rawR = e.getBoundingClientRect();
      const tx = e._dcTx || 0;
      const ty = e._dcTy || 0;
      const prevW = e._dcW || 0;
      const info = pillLayerByEl.get(e);
      const tt = (info && info.tt) || null;
      const segMeta = (info && info.meta) || e._segMeta || null;
      const forceShow = info ? info.forceShow : !!e._segForceShow;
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
      return {
        e,
        tt,
        tx,
        ty,
        prevW,
        vis: e.style.visibility,
        text: e.textContent,
        pri: forceShow ? 4.5 : pri(e),
        r0,
        wInt,
        hInt,
        pillW,
        needCenterFix,
        segMeta,
        forceShow,
        sel: e.classList.contains('sel'),
        wk: isWk,
        keepVis: forceShow || (isLift && !isSh) || (isLeg && e.classList.contains('trn') && !isSh) || isXfer,
        pill: isWk || isXfer || isLeg || isLift
      };
    })
    .sort((a, b) => b.pri - a.pri);

  // Phase 2: Pure JS layout solver (zero DOM reads or writes)
  const iconWrites = [];
  const iconRects = [];
  const placedIcons = [];
  const sortedIcons = iconItems.slice().sort((a, b) => b.rank - a.rank || a.idx - b.idx);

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

  // Solve pills and sight labels
  const pillWrites = [];
  const centerFixWrites = [];
  els.forEach(
    ({ e, tt, tx, ty, prevW, vis, text, r0, wInt, hInt, pillW, needCenterFix, segMeta, forceShow, sel, wk, keepVis, pill }) => {
      if (needCenterFix) {
        centerFixWrites.push([tt, wInt, hInt]);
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
      // Zoom-proportional screen-length culling before collision placement so hidden pills never block slots
      if (pill && segMeta && !forceShow && !passesZoomSpan(segMeta, zoom, pillW)) {
        if (tx || ty || vis !== 'hidden' || (wInt > 0 && prevW !== wInt)) {
          pillWrites.push([e, 0, 0, 'hidden', pillW]);
        }
        return;
      }
      if (!r0.width || !r0.height) {
        if (tx || ty || vis) pillWrites.push([e, 0, 0, '', pillW]);
        return;
      }

      if (pill) {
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
          if (inBox(r) && !placed.some(p => hit(r, p)) && !vpRects.some(v => hit(r, v))) {
            nextDx = dx;
            nextDy = dy;
            placed.push(r);
            ok = true;
            break;
          }
        }

        if (!ok) {
          if ((keepVis || wk) && onScreen(r0)) {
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
              let vpOv = 0;
              for (const v of vpRects) vpOv += overlapArea(r, v);
              let ovSum = 0;
              for (const p of placed) ovSum += overlapArea(r, p);
              const oob =
                Math.max(0, SW + 4 - r.left) +
                Math.max(0, r.right - (W - 4)) +
                Math.max(0, topH + 2 - r.top) +
                Math.max(0, r.bottom - (H - cardsH - 2));
              const score = xfOv * 500 + vpOv * 300 + ovSum + oob * 80 + Math.hypot(dx, dy) * 0.4;
              if (score < bestScore) {
                bestScore = score;
                best = { dx, dy, r, xfOv, vpOv, oob };
              }
            }
            if (best && (keepVis || (best.xfOv === 0 && best.vpOv === 0 && best.oob === 0))) {
              nextDx = best.dx;
              nextDy = best.dy;
              placed.push(best.r);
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
  // independent CSS translate shifts pills on GPU without touching Leaflet's style.transform)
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

  centerFixWrites.forEach(([tt, w, h]) => {
    tt._w = w;
    tt._h = h;
    if (tt._map && typeof tt._updatePosition === 'function') tt._updatePosition();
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
