// Eurotour · Leaflet map, lazy offline basemap, route rendering, viewpoints & popovers

import { S, $, DARK, CAS, CC, WIDE, RM, esc, escH, escAttr, lsSet, isPast, showToast } from './state.js';
import { svgI } from './icons.js';
import { hv, rtSegs, daySegs, dayPts, segCountrySlices, trimEnds, sliceTrim } from './geo.js';
import {
  isVaultUnlocked,
  getVaultMatchForPlace,
  hasVaultTicketHint,
  renderMiniQrHtml,
  mountMiniQr,
  openTicketViewer,
  openUnlockModal
} from './vault.js';
import {
  D,
  isSingleBase,
  getTripSeq,
  ensureBasemap,
  ensurePlacesExtra,
  ctB,
  ctP,
  ctOfPlace,
  ccForCoord,
  nm,
  shortN,
  stopsOf,
  ownB,
  liftLabel,
  gm,
  siteHost,
  gSearchU,
  shortBadge,
  parkShortPrice,
  getParkData,
  vpMapUrl,
  vpParkObj,
  baseStayKind
} from './data.js';
import { schedDeclutter, cancelDeclutter } from './declutter.js';
import {
  animateRoutePlan,
  cancelRouteAnim,
  finishRouteAnim,
  buildDayTimeline,
  buildSegsTimeline,
  renderRouteScrub,
  clearRouteScrubCanvas,
  startRouteWave,
  stopRouteWave
} from './route-anim.js';

const DIR_MAP = { l: 'left', r: 'right', t: 'top', b: 'bottom' };
const ZI = 12;
const PARK_DEDUP_KM = 0.12;
const XFER_HUB_KM = 0.06;
const BASE_GAP_X = 6;
const BASE_GAP_Y = 4;
const ANIM_DUR = 0.36;
const HUB_ICONS = new Set(['trn', 'car', 'bus', 'pln', 'cbl', 'boat', 'shp']);
const HERO_ICONS = new Set([
  'eiffel',
  'louvre',
  'arc',
  'notre',
  'mosque',
  'galata',
  'cistern',
  'stephan',
  'basilica',
  'parl',
  'palace',
  'bridge',
  'trecime',
  'spa',
  'skate',
  'wfall',
  'cas'
]);
const FOOD_ICONS = new Set(['fod', 'cof']);

function buildSightMarkerIcon(baseCls, ic, cc, dataIdx = null) {
  const isFood = FOOD_ICONS.has(ic);
  const isVf = ic === 'cam';
  const isHero = !isFood && !isVf && HERO_ICONS.has(ic);
  const tierCls = isFood ? 'mk-food' : isVf ? 'mk-vf' : isHero ? 'mk-hero' : 'mk-std';
  const isSm = baseCls === 'sm';
  const sz = isFood ? (isSm ? 22 : 19) : isVf ? (isSm ? 26 : 22) : isHero ? (isSm ? 28 : 22) : isSm ? 24 : 20;
  const idxAttr = dataIdx != null ? ` data-i="${dataIdx}"` : '';
  const inner = isVf
    ? `${svgI('vf', 'vfh')}${svgI('vf', 'vfi')}${svgI('cam', 'dnh')}${svgI('cam', 'dni')}`
    : `${svgI(ic, 'dnh')}${svgI(ic, 'dni')}`;
  return {
    icon: L.divIcon({
      className: '',
      html: `<div class="${baseCls} ${tierCls}"${idxAttr} data-ic="${ic}" style="--cc:var(--c-${cc})">${inner}</div>`,
      iconSize: [sz, sz],
      iconAnchor: [sz / 2, sz / 2]
    }),
    isFood,
    isHero,
    isVf,
    tipOffset: isFood ? [10, 0] : isHero ? [12, 0] : isVf ? [11, 0] : [10, 0]
  };
}

function classifyXferText(txt) {
  if (!txt) return '';
  if (/(?:аэропорт|\bist\b|\bbud\b)/i.test(txt) || (/\bcdg\b/i.test(txt) && !/(?:cdg\s*[–-]\s*étoile|cdgval|\brer\b)/i.test(txt))) return 'pln';
  if (/(?:sixt|выдача авто|сдача авто|автопрокат|авто\s+de)/i.test(txt)) return 'car';
  if (/(?:причал|паром|adalar|şehir hatları|sehir hatlari|кораблик)/i.test(txt)) return 'boat';
  if (/(?:канатка|гондол|firstbahn|männlichenbahn|gondelbahn|mittelstation|furnes|schönbergalm|фуникулёр|f2\s*tünel)/i.test(txt)) return 'cbl';
  if (/(?:авт\.|автобус|ски-бас|\b100e\b)/i.test(txt)) return 'bus';
  if (/(?:метро|трамвай|\bm\d+\b|\bu\d+\b|\bt[135]\b|\brer\b|cdgval|marmaray|châtelet|stalingrad|étoile|clemenceau|südtiroler)/i.test(txt)) return 'metro';
  if (/(?:tgv|rjx|railjet|sbb|hbf|gare|bahnhof|вокзал|s-bahn|\bs[36]\b|\bwab\b|\bbob\b|kelenföld|stetten|zweilütschinen|поезд|электрич)/i.test(txt)) return 'trn';
  return '';
}

function xferIcon(x, hub) {
  if (x && x.ic) return x.ic;
  if (hub && hub.s && hub.s[3]) return hub.s[3];
  return classifyXferText(x && x.n) || classifyXferText(`${(x && x.d) || ''} ${(x && x.ds) || ''}`) || 'xf';
}

let _popSeq = 0;
let _dotClickSeq = 0;
let _popW = 0;
let _popH = 0;
let _lastPopX = null;
let _lastPopY = null;
let _popInitRawX = 0;
let _popInitRawY = 0;
let _popEdgeArmed = false;
let _mcRect = null;
let _placePopRaf = 0;
let _popAnimRaf = 0;
let _popZoomAnim = false;
let _popBlooming = false;
let _popAnimEndTimer = null;
let _popSwapRaf = 0;
let _popSwapTimer = null;
let _popMoreTimer = null;
let _popMoreRaf = 0;
let _popMoreRaf2 = 0;
let _popCloseAnim = null;
let _popCloseTimer = null;
let _lastPopHVar = null;
let _popHiddenTipEl = null;
let _suppressFlyForPop = false;
let _pendingPrev = null;
let _lastTrimZoom = null;
let _lastTopH = null;
let _lastCardsH = null;
let _lastEqKey = '';

// Active route context, elevation-synced highlight/scrub state, bounds & route pill metadata registry
let _activeRouteCtx = null;
let _hlGrp = null;
let _hlTrims = [];
let _hlState = null;
let _scrubState = null;
let _dimMode = 'none';
let _routePills = [];
let _revealCleanup = null;
let _schState = null;
let _schPreviewDay = null;
let _schBaseSavedView = null;
let _rangeMkState = null;
const _viewBoundsByKey = new Map();

// Persistent background route canvas group for Day & End-Leg views
let _bgRouteGrp = null;
let _bgRouteLines = null;
let _bgRouteColor = null;
let _bgRouteOp = 0.7;

// Active tile layer & single-flight 2-stage inter-trip zoom state
let _tileLayer = null;
let _tripFlightSeq = 0;
let _tripFlightCleanup = null;

// Lazy offline vector basemap state
let _baseGrp = null;
let _baseLayers = null;
let _baseLoading = false;
let _baseWantVis = false;

function patchLeaflet() {
  if (!window.L || L.Tooltip.prototype._etPatched) return;
  L.Tooltip.prototype._etPatched = true;

  const origUpdateContent = L.Tooltip.prototype._updateContent;
  L.Tooltip.prototype._updateContent = function () {
    this._w = 0;
    this._h = 0;
    return origUpdateContent.call(this);
  };

  L.Tooltip.prototype._setPosition = function (pos) {
    const map = this._map;
    const container = this._container;
    if (!map || !container) return;
    let dir = this.options.direction;
    let w = this._w;
    let h = this._h;
    if (!w || !h) {
      w = container.offsetWidth;
      h = container.offsetHeight;
      if (w > 0 && h > 0) {
        this._w = w;
        this._h = h;
      }
    }
    const offset = L.point(this.options.offset);
    const anchor = this._getAnchor();
    let subX;
    let subY;
    if (dir === 'top') {
      subX = w / 2;
      subY = h;
    } else if (dir === 'bottom') {
      subX = w / 2;
      subY = 0;
    } else {
      subY = h / 2;
      if (dir === 'center') {
        subX = w / 2;
      } else if (dir === 'right') {
        subX = 0;
      } else if (dir === 'left') {
        subX = w;
      } else {
        const centerPoint = map.latLngToContainerPoint(map.getCenter());
        const tooltipPoint = map.layerPointToContainerPoint(pos);
        if (tooltipPoint.x < centerPoint.x) {
          dir = 'right';
          subX = 0;
        } else {
          dir = 'left';
          subX = w + 2 * (offset.x + anchor.x);
        }
      }
    }
    const nextPos = pos.subtract(L.point(subX, subY, true)).add(offset).add(anchor);
    if (this._dir !== dir) {
      if (this._dir) container.classList.remove('leaflet-tooltip-' + this._dir);
      container.classList.add('leaflet-tooltip-' + dir);
      this._dir = dir;
    }
    L.DomUtil.setPosition(container, nextPos);
  };

  const origOnZoomEnd = L.Map.prototype._onZoomTransitionEnd;
  L.Map.prototype._animateZoom = function (center, zoom, startAnim, noUpdate) {
    if (this._mapPane) {
      if (startAnim) {
        this._animatingZoom = true;
        this._animateToCenter = center;
        this._animateToZoom = zoom;
        L.DomUtil.addClass(this._mapPane, 'leaflet-zoom-anim');
      }
      this.fire('zoomanim', { center, zoom, noUpdate });
      if (!this._tempFireZoomEvent) {
        this._tempFireZoomEvent = this._zoom !== this._animateToZoom;
      }
      this._move(this._animateToCenter, this._animateToZoom, undefined, true);
      clearTimeout(this._zoomEndTimer);
      this._zoomEndTimer = setTimeout(
        L.Util.bind(this._onZoomTransitionEnd, this),
        RM() ? 40 : (this._zoomDurMs || 420)
      );
    }
  };
  L.Map.prototype._onZoomTransitionEnd = function () {
    clearTimeout(this._zoomEndTimer);
    this._zoomEndTimer = null;
    return origOnZoomEnd.call(this);
  };
}

export function cancelTripFlight() {
  _tripFlightSeq++;
  if (_tripFlightCleanup) {
    const fn = _tripFlightCleanup;
    _tripFlightCleanup = null;
    fn();
  }
  const map = S.map;
  if (map) {
    map._zoomDurMs = 0;
    const c = map.getContainer && map.getContainer();
    if (c) c.classList.remove('trip-zoom-anim');
    if (map._tripFlightActive) {
      map._tripFlightActive = false;
      try {
        if (_tileLayer && typeof _tileLayer._setView === 'function') {
          _tileLayer._setView(map.getCenter(), map.getZoom(), false, false);
        }
      } catch (e) {}
      try {
        if (typeof map._moveEnd === 'function') map._moveEnd(true);
      } catch (e) {}
      map.fire('flightend');
    }
  }
}

function stopMapAnim(map) {
  cancelTripFlight();
  if (!map) return;
  if (typeof map._stop === 'function') map._stop();
  else map.stop();
  if (map._animatingZoom && typeof map._onZoomTransitionEnd === 'function') {
    map._onZoomTransitionEnd();
  }
}

function showBgRoutes(map) {
  if (!map || !S.rdStatic) return;
  if (!_bgRouteGrp) {
    _bgRouteGrp = L.layerGroup();
    _bgRouteLines = [];
    D.B.forEach(b =>
      rtSegs(b.route).forEach(sg => {
        const pl = L.polyline(sg.p, {
          renderer: S.rdStatic,
          color: S.GREY4,
          weight: 2.5,
          opacity: 0.7,
          interactive: false
        }).addTo(_bgRouteGrp);
        _bgRouteLines.push(pl);
      })
    );
    _bgRouteColor = S.GREY4;
    _bgRouteOp = 0.7;
  } else if (_bgRouteColor !== S.GREY4 || _bgRouteOp !== 0.7) {
    _bgRouteColor = S.GREY4;
    _bgRouteOp = 0.7;
    _bgRouteLines.forEach(pl => pl.setStyle({ color: S.GREY4, opacity: 0.7 }));
  }
  if (!map.hasLayer(_bgRouteGrp)) _bgRouteGrp.addTo(map);
}

function hideBgRoutes(map) {
  if (_bgRouteGrp && map && map.hasLayer(_bgRouteGrp)) {
    map.removeLayer(_bgRouteGrp);
  }
}

export function resetMapForTrip() {
  closeBookingPopover();
  S.OV_CTRY = null;
  clearScheduleHighlight({ reason: 'trip-reset' });
  stopRouteWave();
  clearProgressiveReveal();
  clearRouteScrubCanvas();
  _scrubState = null;
  clearRouteHighlightState();
  cancelRouteAnim();
  cancelTripFlight();
  stopMapAnim(S.map);
  cancelDeclutter();
  hidePop({ instant: true });
  document.body.classList.remove('pop-open');
  hideBgRoutes(S.map);
  _bgRouteGrp = null;
  _bgRouteLines = null;
  _bgRouteColor = null;
  _activeRouteCtx = null;
  _routePills = [];
  _viewBoundsByKey.clear();
  if (S.lyrRoute) S.lyrRoute.clearLayers();
  if (S.lyrSights) S.lyrSights.clearLayers();
  if (S.lyrBases) S.lyrBases.clearLayers();
  if (S.lyrView) S.lyrView.clearLayers();
  S.BT = [];
  S.TRIMS = [];
  _lastTrimZoom = null;
  _lastEqKey = '';
}

export function trimSegGroup(t) {
  const map = S.map;
  if (!map) return;
  const raw = t.raw;
  const tr = trimEnds(map, raw, map.getZoom(), t.ts || 0, t.te || 0);
  const a0 = t.a0 != null ? t.a0 : 0;
  const b0 = t.b0 != null ? t.b0 : raw.length - 1;
  const cp = sliceTrim(raw, a0, b0, tr);
  const isFull = a0 === 0 && b0 === raw.length - 1;
  const u = cp.length >= 2 ? cp : isFull ? raw : [];
  if (t.cas) t.cas.setLatLngs(u);
  if (t.subs) {
    t.subs.forEach(s => {
      const sp = sliceTrim(raw, s.a, s.b, tr);
      s.pl.setLatLngs(sp.length >= 2 ? sp : isFull && s.a === 0 && s.b === raw.length - 1 ? raw : []);
    });
  }
  if (t.ov) t.ov.setLatLngs(u);
  if (t.pls) t.pls.forEach(pl => pl.setLatLngs(u));
}

export function retrimRoutes(force = false) {
  const map = S.map;
  if (!map || (!S.TRIMS.length && !_hlTrims.length)) return;
  const z = map.getZoom();
  if (!force && _lastTrimZoom === z) return;
  _lastTrimZoom = z;
  S.TRIMS.forEach(trimSegGroup);
  _hlTrims.forEach(trimSegGroup);
}

// Legacy compatibility export; route animation is handled by Canvas engine in route-anim.js
export function DRAW() {
  cancelRouteAnim();
}

export function flushStaticCanvas() {
  const rd = S.rdStatic;
  if (rd && rd._map && rd._redrawRequest && typeof rd._redraw === 'function') {
    try {
      L.Util.cancelAnimFrame(rd._redrawRequest);
      rd._redraw();
    } catch (e) {}
  }
}

function stageRouteGroup(casL, fgL, ovL, extraL = []) {
  const grp = L.layerGroup();
  const layers = [];
  const origOp = [];
  const push = l => {
    if (!l) return;
    l.addTo(grp);
    layers.push(l);
    origOp.push(l.options && l.options.opacity != null ? l.options.opacity : 1);
  };
  extraL.forEach(push);
  casL.forEach(push);
  fgL.forEach(push);
  ovL.forEach(push);
  grp._routeLayers = layers;
  grp._routeOrigOp = origOp;
  return grp;
}

function modeGrpOf(kind, mode = '') {
  const m = String(mode || kind || '').toLowerCase();
  if (m === 'walk' || m === 'xfer') return 'walk';
  if (m === 'lift' || m === 'boat' || m === 'snow') return 'lift';
  if (m === 'rail' || m === 'metro' || m === 'bus' || m === 'trn' || m === 'transit') return 'transit';
  return 'car';
}

function computeSegMeta(pts, kind, refType, refIdx, extra = null) {
  const subPolys =
    extra && Array.isArray(extra.subPolys) && extra.subPolys.length
      ? extra.subPolys
      : Array.isArray(pts) && pts.length >= 2
        ? [pts]
        : null;
  const cleanPts =
    Array.isArray(pts) && pts.length >= 2
      ? pts
      : subPolys
        ? subPolys.length === 1
          ? subPolys[0]
          : subPolys.flat()
        : null;
  const modeGrp = (extra && extra.modeGrp) || modeGrpOf(kind, extra && extra.pillMode);
  if (!cleanPts || cleanPts.length < 2) {
    return {
      pts: null,
      subPolys: null,
      pathM: 0,
      diagM: 0,
      lat: 47,
      kind,
      refType,
      refIdx,
      homeLl: null,
      chrono: 0,
      modeGrp,
      elevSegIdx: -1,
      elevSegCandidates: null,
      stepRange: null,
      subRanges: null,
      ...(extra || {})
    };
  }
  let pathKm = 0;
  let minLat = cleanPts[0][0];
  let maxLat = cleanPts[0][0];
  let minLng = cleanPts[0][1];
  let maxLng = cleanPts[0][1];
  const polysForLen = subPolys || [cleanPts];
  for (let pi = 0; pi < polysForLen.length; pi++) {
    const poly = polysForLen[pi];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      if (i > 0) pathKm += hv(poly[i - 1], p);
      if (p[0] < minLat) minLat = p[0];
      if (p[0] > maxLat) maxLat = p[0];
      if (p[1] < minLng) minLng = p[1];
      if (p[1] > maxLng) maxLng = p[1];
    }
  }
  const diagKm = hv([minLat, minLng], [maxLat, maxLng]);
  return {
    pts: cleanPts,
    subPolys: subPolys || [cleanPts],
    pathM: pathKm * 1000,
    diagM: diagKm * 1000,
    lat: (minLat + maxLat) * 0.5,
    kind,
    refType,
    refIdx,
    homeLl: null,
    chrono: 0,
    modeGrp,
    elevSegIdx: -1,
    elevSegCandidates: null,
    stepRange: null,
    subRanges: null,
    ...(extra || {})
  };
}

function extractPolysFromSteps(steps) {
  const subPolys = [];
  if (!Array.isArray(steps) || !steps.length) return { subPolys: null, pts: null };
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (!s || !Array.isArray(s.raw) || s.hi <= s.lo) continue;
    const lo = Math.max(0, Math.min(s.raw.length - 1, s.lo));
    const hi = Math.max(lo, Math.min(s.raw.length - 1, s.hi));
    if (hi <= lo) continue;
    const slice = s.raw.slice(lo, hi + 1);
    if (s.rev) slice.reverse();
    if (subPolys.length) {
      const prev = subPolys[subPolys.length - 1];
      const dJoin = hv(prev[prev.length - 1], slice[0]);
      if (dJoin <= 0.12) {
        for (let k = dJoin <= 0.001 ? 1 : 0; k < slice.length; k++) prev.push(slice[k]);
        continue;
      }
    }
    subPolys.push(slice);
  }
  if (!subPolys.length) return { subPolys: null, pts: null };
  const pts = subPolys.length === 1 ? subPolys[0] : subPolys.flat();
  return { subPolys, pts };
}

function resolveElevCandidatesForRef(elevKey, planSteps, refType, refIdx) {
  const E = elevKey && D.ELEV && D.ELEV[elevKey];
  const evSegs = E && Array.isArray(E.segs) ? E.segs : null;
  if (!evSegs || !evSegs.length || !Array.isArray(planSteps) || !planSteps.length) return [];
  const out = [];
  for (let si = 0; si < evSegs.length; si++) {
    const seg = evSegs[si];
    const ti = seg && Array.isArray(seg.ti) && seg.ti.length >= 2 ? seg.ti : null;
    if (!ti) continue;
    const a = Math.min(ti[0], ti[1]);
    const b = Math.max(ti[0], ti[1]);
    for (let k = 0; k < planSteps.length; k++) {
      const s = planSteps[k];
      if (s.stepIdx < a || s.stepIdx > b) continue;
      if (s.refType === refType && s.refIdx === refIdx) {
        out.push(si);
        break;
      }
    }
  }
  return out;
}

function bindLeglPillMeta(
  l,
  li,
  { activeKey, elevKey, subSteps, activePlanSteps, segs, claimedElev, claimedSteps, forcedElevIdx = null }
) {
  const pillMode = pillModeOf(l);
  const pillKm = parseNonSpeedKm(l.t);
  const pillCodes = extractSchCodes(normSch(l.t));
  const fallbackRefIdx = matchLeglSegIdx(l, segs);
  const sSteps = Array.isArray(subSteps) ? subSteps.filter(s => s && s.refType === 's') : [];
  const E = elevKey && D.ELEV && D.ELEV[elevKey];
  const evSegs = E && Array.isArray(E.segs) ? E.segs : null;

  let matchedSteps = [];
  let matchedElevIdx = -1;
  let matchedStepRange = null;

  if (evSegs && evSegs.length && sSteps.length) {
    const cands = [];
    for (let esi = 0; esi < evSegs.length; esi++) {
      const seg = evSegs[esi];
      const ti = seg && Array.isArray(seg.ti) && seg.ti.length >= 2 ? seg.ti : null;
      if (!ti) continue;
      const a = Math.min(ti[0], ti[1]);
      const b = Math.max(ti[0], ti[1]);
      const segSteps = sSteps.filter(s => s.stepIdx >= a && s.stepIdx <= b);
      if (!segSteps.length) continue;
      let bestD = Infinity;
      for (let k = 0; k < segSteps.length; k++) {
        const s = segSteps[k];
        if (!Array.isArray(s.raw) || s.hi <= s.lo) continue;
        const d = ptToPolyKm(l.ll, s.raw.slice(s.lo, s.hi + 1));
        if (d < bestD) bestD = d;
      }
      cands.push({
        esi,
        a,
        b,
        d: bestD,
        m: seg.m || '',
        km: Number(seg.km) || 0,
        n: seg.n || '',
        steps: segSteps
      });
    }

    if (cands.length) {
      let pool = cands;
      let minAnyD = Infinity;
      for (let i = 0; i < cands.length; i++) if (cands[i].d < minAnyD) minAnyD = cands[i].d;
      const compatNear = cands.filter(c => isModeCompatible(c.m, pillMode) && c.d <= minAnyD + 0.15);
      if (compatNear.length) pool = compatNear;

      let minD = Infinity;
      for (let i = 0; i < pool.length; i++) if (pool[i].d < minD) minD = pool[i].d;
      let tied = Number.isFinite(minD) ? pool.filter(c => Math.abs(c.d - minD) <= 0.05) : pool.slice();
      if (!tied.length) tied = pool.slice();

      if (tied.length > 1 && pillMode) {
        const exactM = tied.filter(c => c.m === pillMode);
        const compatM = exactM.length ? exactM : tied.filter(c => isModeCompatible(c.m, pillMode));
        if (compatM.length) tied = compatM;
      }

      if (tied.length > 1 && pillKm != null && pillKm > 0) {
        const withKm = tied.filter(c => c.km > 0);
        if (withKm.length) {
          let minRel = Infinity;
          for (let i = 0; i < withKm.length; i++) {
            const rel = Math.abs(withKm[i].km - pillKm) / Math.max(pillKm, 1);
            if (rel < minRel) minRel = rel;
          }
          const nearBest = withKm.filter(
            c => Math.abs(Math.abs(c.km - pillKm) / Math.max(pillKm, 1) - minRel) <= 0.05
          );
          if (nearBest.length) tied = nearBest;
        }
      }

      if (tied.length > 1 && pillCodes.length) {
        let bestCodeScore = -Infinity;
        const scored = tied.map(c => {
          const cCodes = extractSchCodes(normSch(c.n));
          let sc = 0;
          for (let i = 0; i < pillCodes.length; i++) {
            if (cCodes.includes(pillCodes[i])) sc += 2;
            else sc -= 1;
          }
          for (let i = 0; i < cCodes.length; i++) {
            if (!pillCodes.includes(cCodes[i])) sc -= 1;
          }
          if (sc > bestCodeScore) bestCodeScore = sc;
          return { c, sc };
        });
        const bestCodes = scored.filter(x => x.sc === bestCodeScore).map(x => x.c);
        if (bestCodes.length) tied = bestCodes;
      }

      if (tied.length > 1) {
        const STOP_W = new Set(['мин', 'час', 'часа', 'ост', 'авт', 'трамвай', 'метро', 'поезд', 'пешком', 'авто', 'такси', 'трансфер']);
        const pillWords = normSch(l.t)
          .split(' ')
          .filter(w => w.length >= 4 && !STOP_W.has(w) && !/^\d+$/.test(w));
        if (pillWords.length) {
          let bestW = 0;
          const wScored = tied.map(c => {
            const cn = normSch(c.n);
            let sc = 0;
            for (let i = 0; i < pillWords.length; i++) {
              if (cn.includes(pillWords[i])) sc++;
            }
            if (sc > bestW) bestW = sc;
            return { c, sc };
          });
          if (bestW > 0) tied = wScored.filter(x => x.sc === bestW).map(x => x.c);
        }
      }

      if (tied.length > 1) {
        const pillMin = parsePillMin(l.t);
        if (pillMin > 0) {
          const dp = elevKey && D.DAYPLAN && D.DAYPLAN[elevKey];
          const dayObj = dp && D.B && D.B[dp.b] && D.B[dp.b].days && D.B[dp.b].days.find(dy => dy.d === elevKey);
          const dayRows = (dayObj && dayObj.r) || [];
          const minRe = new RegExp(`\\(\\s*(?:~|≈)?${pillMin}\\s*мин\\s*\\)`, 'i');
          const rowMatched = dayRows.length
            ? tied.filter(c =>
                dayRows.some(r => {
                  const rti = Array.isArray(r[3]) && r[3].length >= 2 ? r[3] : null;
                  if (!rti) return false;
                  const ra = Math.min(rti[0], rti[1]);
                  const rb = Math.max(rti[0], rti[1]);
                  return !(c.b < ra || c.a > rb) && minRe.test(String(r[1] || ''));
                })
              )
            : [];
          if (rowMatched.length) {
            tied = rowMatched;
          } else {
            const expSpeed = m => (m === 'metro' ? 0.52 : m === 'bus' ? 0.35 : m === 'rail' ? 0.85 : 0.8);
            const withKm = tied.filter(c => c.km > 0);
            if (withKm.length) {
              let bestErr = Infinity;
              for (let i = 0; i < withKm.length; i++) {
                const expKm = pillMin * expSpeed(withKm[i].m);
                const err = Math.abs(withKm[i].km - expKm) / Math.max(expKm, 1);
                if (err < bestErr) bestErr = err;
              }
              const bestDur = withKm.filter(c => {
                const expKm = pillMin * expSpeed(c.m);
                const err = Math.abs(c.km - expKm) / Math.max(expKm, 1);
                return err <= bestErr + 0.12;
              });
              if (bestDur.length) tied = bestDur;
            }
          }
        }
      }

      if (tied.length > 1 && claimedElev) {
        const unclaimed = tied.filter(c => !claimedElev.has(c.esi));
        if (unclaimed.length) tied = unclaimed;
      }

      const pick = tied[0];
      if (pick) {
        matchedSteps = pick.steps;
        matchedElevIdx = pick.esi;
        matchedStepRange = [pick.a, pick.b];
        if (claimedElev) claimedElev.add(pick.esi);
      }
    }
  }

  // Fallback directly to subSteps when ELEV is absent or had no matching segment
  if (!matchedSteps.length && sSteps.length) {
    let bestD = Infinity;
    const cands = sSteps
      .filter(s => Array.isArray(s.raw) && s.hi > s.lo)
      .map(s => {
        const d = ptToPolyKm(l.ll, s.raw.slice(s.lo, s.hi + 1));
        if (d < bestD) bestD = d;
        const mode = (s.style && s.style.mode) || 'car';
        let km = 0;
        for (let k = s.lo + 1; k <= s.hi; k++) km += hv(s.raw[k - 1], s.raw[k]);
        return { s, d, mode, km };
      });
    let tied = cands.filter(c => Math.abs(c.d - bestD) <= 0.05);
    if (!tied.length) tied = cands;
    if (tied.length > 1 && pillMode) {
      const compat = tied.filter(c => isModeCompatible(c.mode, pillMode));
      if (compat.length) tied = compat;
    }
    if (tied.length > 1 && pillKm != null && pillKm > 0) {
      let minRel = Infinity;
      for (let i = 0; i < tied.length; i++) {
        const rel = Math.abs(tied[i].km - pillKm) / Math.max(pillKm, 1);
        if (rel < minRel) minRel = rel;
      }
      tied = tied.filter(c => Math.abs(Math.abs(c.km - pillKm) / Math.max(pillKm, 1) - minRel) <= 0.08);
    }
    if (tied.length > 1 && claimedSteps) {
      const unclaimed = tied.filter(c => !claimedSteps.has(c.s.stepIdx));
      if (unclaimed.length) tied = unclaimed;
    }
    if (tied[0]) {
      matchedSteps = [tied[0].s];
      matchedStepRange = [tied[0].s.stepIdx, tied[0].s.stepIdx];
      if (claimedSteps) claimedSteps.add(tied[0].s.stepIdx);
    }
  }

  const refIdx = matchedSteps.length ? matchedSteps[0].refIdx : fallbackRefIdx;
  const extracted = extractPolysFromSteps(matchedSteps);
  const fallbackPts = refIdx >= 0 && segs[refIdx] ? segs[refIdx].p : null;
  const pts = extracted.pts || fallbackPts;
  const subPolys = extracted.subPolys || (fallbackPts ? [fallbackPts] : null);
  const subRanges = matchedSteps.length
    ? matchedSteps.map(s => ({
        refType: s.refType,
        refIdx: s.refIdx,
        lo: s.lo,
        hi: s.hi,
        stepIdx: s.stepIdx
      }))
    : refIdx >= 0 && fallbackPts && fallbackPts.length >= 2
      ? [{ refType: 's', refIdx, lo: 0, hi: fallbackPts.length - 1, stepIdx: li }]
      : null;
  const chrono = matchedSteps.length ? matchedSteps[0].stepIdx : li;

  // Bind elevSegIdx & stepRange to the ACTIVE view's elevation chart & timeline
  let activeElevIdx = forcedElevIdx != null ? forcedElevIdx : activeKey === elevKey ? matchedElevIdx : -1;
  let activeStepRange = activeKey === elevKey ? matchedStepRange : null;
  if (activeKey && activeKey !== elevKey && forcedElevIdx == null) {
    const activeCands = resolveElevCandidatesForRef(activeKey, activePlanSteps, 's', refIdx);
    if (activeCands.length) {
      activeElevIdx = activeCands[0];
      const activeEv = D.ELEV && D.ELEV[activeKey] && D.ELEV[activeKey].segs && D.ELEV[activeKey].segs[activeElevIdx];
      if (activeEv && Array.isArray(activeEv.ti) && activeEv.ti.length >= 2) {
        activeStepRange = [Math.min(activeEv.ti[0], activeEv.ti[1]), Math.max(activeEv.ti[0], activeEv.ti[1])];
      }
    }
  } else if (forcedElevIdx != null && Array.isArray(activePlanSteps) && activePlanSteps.length) {
    activeStepRange = [0, activePlanSteps.length - 1];
  }

  const pillMeta = computeSegMeta(pts, 'leg', 's', refIdx, {
    subPolys,
    homeLl: l.ll,
    chrono,
    modeGrp: modeGrpOf('leg', pillMode),
    elevSegIdx: activeElevIdx,
    elevSegCandidates: activeElevIdx >= 0 ? [activeElevIdx] : null,
    elevKey: activeKey || elevKey || null,
    stepRange: activeStepRange,
    subRanges,
    isShort: !!l.sh
  });
  return pillMeta;
}

function ptToPolyKm(ll, pts) {
  if (!ll || !Array.isArray(pts) || !pts.length) return Infinity;
  if (pts.length === 1) return hv(ll, pts[0]);
  const cos0 = Math.cos((ll[0] * Math.PI) / 180);
  const kmPerDeg = 111.195;
  const px = ll[1] * cos0 * kmPerDeg;
  const py = ll[0] * kmPerDeg;
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const ax = a[1] * cos0 * kmPerDeg;
    const ay = a[0] * kmPerDeg;
    const bx = b[1] * cos0 * kmPerDeg;
    const by = b[0] * kmPerDeg;
    const dx = bx - ax;
    const dy = by - ay;
    const den = dx * dx + dy * dy;
    const t = den > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / den)) : 0;
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d < best) best = d;
  }
  return best;
}

const NON_SPEED_KM_RE = /(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*км(?![/\w])/gi;

function parseNonSpeedKm(str) {
  if (!str) return null;
  let last = null;
  for (const m of String(str).matchAll(NON_SPEED_KM_RE)) {
    const v = parseFloat(m[1].replace(',', '.'));
    if (Number.isFinite(v) && v > 0) last = v;
  }
  return last;
}

function pillModeOf(l) {
  if (!l) return 'car';
  if (l.ico === 'bus') return 'bus';
  if (l.ico === 'metro') return 'metro';
  if (l.trn || l.ico === 'trn') return 'rail';
  return 'car';
}

function isModeCompatible(segMode, wantMode) {
  if (!wantMode || !segMode) return true;
  if (segMode === wantMode) return true;
  if ((wantMode === 'rail' || wantMode === 'metro') && (segMode === 'rail' || segMode === 'metro')) return true;
  return false;
}

function matchLeglSegIdx(l, segs) {
  if (!Array.isArray(segs) || !segs.length) return -1;
  if (segs.length === 1) return 0;
  const wantMode = pillModeOf(l);
  let bestCompatIdx = -1;
  let bestCompatD = Infinity;
  let bestAnyIdx = -1;
  let bestAnyD = Infinity;
  for (let i = 0; i < segs.length; i++) {
    const sg = segs[i];
    if (!sg || !Array.isArray(sg.p) || sg.p.length < 2) continue;
    const d = ptToPolyKm(l.ll, sg.p);
    const k = sg.kind || 'car';
    if (d < bestAnyD) {
      bestAnyD = d;
      bestAnyIdx = i;
    }
    if (isModeCompatible(k, wantMode) && d < bestCompatD) {
      bestCompatD = d;
      bestCompatIdx = i;
    }
  }
  return bestCompatIdx >= 0 ? bestCompatIdx : bestAnyIdx;
}

function resolveElevSegForPill(activeKey, meta, pillLl) {
  if (!activeKey || !meta) return -1;
  // End-Leg 8.02 card scopes its elevation chart to the single 100E bus segment (index 0)
  if (activeKey === '8.02' && !S.DAY && S.LEGM === D.B.length) return 0;

  const E = D.ELEV && D.ELEV[activeKey];
  const segs = E && Array.isArray(E.segs) ? E.segs : null;
  if (!segs || !segs.length) return -1;
  if (segs.length === 1) return 0;

  // Prefer pre-resolved elevation segment index/candidates so dynamically repositioned pills zoom the exact segment
  if ((!meta.elevKey || meta.elevKey === activeKey) && Array.isArray(meta.elevSegCandidates) && meta.elevSegCandidates.length) {
    const valid = meta.elevSegCandidates.filter(si => si >= 0 && si < segs.length);
    if (valid.length === 1) return valid[0];
    if (valid.length > 1) {
      if (_hlState && _hlState.key === activeKey) {
        const curPos = valid.findIndex(si => {
          const ti = segs[si] && segs[si].ti;
          return Array.isArray(ti) && ti.length >= 2 && Math.min(ti[0], ti[1]) === _hlState.range[0] && Math.max(ti[0], ti[1]) === _hlState.range[1];
        });
        if (curPos >= 0) return valid[(curPos + 1) % valid.length];
      }
      return valid[0];
    }
  }
  if ((!meta.elevKey || meta.elevKey === activeKey) && Number.isInteger(meta.elevSegIdx) && meta.elevSegIdx >= 0 && meta.elevSegIdx < segs.length) {
    return meta.elevSegIdx;
  }

  const anchorLl = meta.homeLl || pillLl;
  const planSteps = (_activeRouteCtx && _activeRouteCtx.plan && _activeRouteCtx.plan.steps) || [];
  const candidates = [];

  for (let si = 0; si < segs.length; si++) {
    const seg = segs[si];
    const ti = seg && Array.isArray(seg.ti) && seg.ti.length >= 2 ? seg.ti : null;
    if (!ti) continue;
    const a = Math.min(ti[0], ti[1]);
    const b = Math.max(ti[0], ti[1]);
    let matched = false;
    let bestD = Infinity;
    for (let k = 0; k < planSteps.length; k++) {
      const s = planSteps[k];
      if (s.stepIdx < a || s.stepIdx > b) continue;
      if (s.refType === meta.refType && s.refIdx === meta.refIdx) {
        matched = true;
        if (anchorLl && Array.isArray(s.raw) && s.hi > s.lo) {
          const d = ptToPolyKm(anchorLl, s.raw.slice(s.lo, s.hi + 1));
          if (d < bestD) bestD = d;
        }
      }
    }
    if (matched) candidates.push({ si, ti: [a, b], d: bestD, m: seg.m || '', km: Number(seg.km) || 0 });
  }

  if (candidates.length === 1) return candidates[0].si;

  if (candidates.length > 1) {
    let minD = Infinity;
    for (let i = 0; i < candidates.length; i++) {
      if (candidates[i].d < minD) minD = candidates[i].d;
    }
    let tied = Number.isFinite(minD)
      ? candidates.filter(c => Math.abs(c.d - minD) <= 0.05)
      : candidates.slice();
    if (!tied.length) tied = candidates.slice();

    if (tied.length > 1 && meta.pillMode) {
      const exactMode = tied.filter(c => c.m === meta.pillMode);
      const compatMode = exactMode.length ? exactMode : tied.filter(c => isModeCompatible(c.m, meta.pillMode));
      if (compatMode.length) tied = compatMode;
    }

    if (tied.length > 1 && meta.pillKm != null && meta.pillKm > 0) {
      const withKm = tied.filter(c => c.km > 0);
      if (withKm.length) {
        let minRel = Infinity;
        for (let i = 0; i < withKm.length; i++) {
          const rel = Math.abs(withKm[i].km - meta.pillKm) / Math.max(meta.pillKm, 1);
          if (rel < minRel) minRel = rel;
        }
        const nearBest = withKm.filter(
          c => Math.abs(Math.abs(c.km - meta.pillKm) / Math.max(meta.pillKm, 1) - minRel) <= 0.05
        );
        if (nearBest.length) tied = nearBest;
      }
    }

    if (tied.length > 1 && _hlState && _hlState.key === activeKey) {
      const curPos = tied.findIndex(
        c => c.ti[0] === _hlState.range[0] && c.ti[1] === _hlState.range[1]
      );
      if (curPos >= 0) return tied[(curPos + 1) % tied.length].si;
    }
    return tied[0].si;
  }

  // Geographic fallback when pill has no direct ref match
  if (anchorLl && planSteps.length) {
    let bestCompatSi = -1;
    let bestCompatD = Infinity;
    let bestSi = 0;
    let bestD = Infinity;
    for (let si = 0; si < segs.length; si++) {
      const seg = segs[si];
      const ti = seg && seg.ti;
      if (!Array.isArray(ti) || ti.length < 2) continue;
      const a = Math.min(ti[0], ti[1]);
      const b = Math.max(ti[0], ti[1]);
      for (let k = 0; k < planSteps.length; k++) {
        const s = planSteps[k];
        if (s.stepIdx < a || s.stepIdx > b || !Array.isArray(s.raw) || s.hi <= s.lo) continue;
        const d = ptToPolyKm(anchorLl, s.raw.slice(s.lo, s.hi + 1));
        if (d < bestD) {
          bestD = d;
          bestSi = si;
        }
        if (meta.pillMode && isModeCompatible(seg.m, meta.pillMode) && d < bestCompatD) {
          bestCompatD = d;
          bestCompatSi = si;
        }
      }
    }
    return bestCompatSi >= 0 ? bestCompatSi : bestSi;
  }

  return 0;
}

function registerRoutePill(tt, meta, pillLl = null) {
  if (!tt || !meta) return tt;
  if (!meta.homeLl && pillLl) meta.homeLl = pillLl;
  tt._segMeta = meta;
  tt._segForceShow = false;
  tt._segForceHide = false;
  const el = tt.getElement && tt.getElement();
  if (el) {
    el._segMeta = meta;
    el._segForceShow = false;
    el._segForceHide = false;
    const stopProp = e => L.DomEvent.stopPropagation(e);
    el.addEventListener('mousedown', stopProp);
    el.addEventListener('pointerdown', stopProp);
    el.addEventListener('touchstart', stopProp, { passive: true });
    el.addEventListener('dblclick', stopProp);
    el.addEventListener('click', e => {
      L.DomEvent.stop(e);
      const activeKey = _activeRouteCtx && _activeRouteCtx.key;
      if (!activeKey) return;
      if (Array.isArray(meta.customElevCands) && meta.customElevCands.length && (!meta.elevKey || meta.elevKey === activeKey)) {
        let pick = meta.customElevCands[0];
        if (meta.customElevCands.length > 1 && _hlState && _hlState.key === activeKey) {
          const curIdx = meta.customElevCands.findIndex(
            c => c.ti && c.ti[0] === _hlState.range[0] && c.ti[1] === _hlState.range[1]
          );
          if (curIdx >= 0) pick = meta.customElevCands[(curIdx + 1) % meta.customElevCands.length];
        }
        hidePop();
        window.dispatchEvent(new CustomEvent('eurotour:elev-zoom', { detail: { key: activeKey, customSeg: pick } }));
        return;
      }
      const segIdx = resolveElevSegForPill(
        activeKey,
        meta,
        meta.homeLl || pillLl || (tt.getLatLng && [tt.getLatLng().lat, tt.getLatLng().lng])
      );
      if (segIdx < 0) return;
      hidePop();
      window.dispatchEvent(new CustomEvent('eurotour:elev-zoom', { detail: { key: activeKey, segIdx } }));
    });
  }
  _routePills.push(tt);
  return tt;
}

// Progressive route-synchronized marker & pill reveal (GPU-only .mk-wait / .mk-pop)
function clearProgressiveReveal() {
  if (typeof _revealCleanup === 'function') {
    const fn = _revealCleanup;
    _revealCleanup = null;
    fn();
  }
}

function projectPointToStep(ll, step) {
  if (!ll || !step || !Array.isArray(step.raw) || step.hi <= step.lo) return null;
  const { raw, lo, hi, rev } = step;
  const cos0 = Math.cos((ll[0] * Math.PI) / 180);
  const kmPerDeg = 111.195;
  const px = ll[1] * cos0 * kmPerDeg;
  const py = ll[0] * kmPerDeg;

  const count = hi - lo + 1;
  let totalKm = 0;
  let bestD = Infinity;
  let bestCum = 0;
  let earlyD = Infinity;
  let earlyCum = -1;

  const pt0 = raw[rev ? hi : lo];
  let ax = pt0[1] * cos0 * kmPerDeg;
  let ay = pt0[0] * kmPerDeg;

  for (let k = 1; k < count; k++) {
    const cur = raw[rev ? hi - k : lo + k];
    const bx = cur[1] * cos0 * kmPerDeg;
    const by = cur[0] * kmPerDeg;
    const dx = bx - ax;
    const dy = by - ay;
    const segLen = Math.hypot(dx, dy);
    const den = dx * dx + dy * dy;
    const t = den > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / den)) : 0;
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    const cumHere = totalKm + t * segLen;

    if (d < bestD) {
      bestD = d;
      bestCum = cumHere;
    }
    if (d <= 0.12) {
      if (earlyCum < 0 || (cumHere - earlyCum <= 0.4 && d < earlyD)) {
        earlyD = d;
        earlyCum = cumHere;
      }
    }

    totalKm += segLen;
    ax = bx;
    ay = by;
  }

  const useEarly = earlyCum >= 0;
  const chosenD = useEarly ? earlyD : bestD;
  const chosenCum = useEarly ? earlyCum : bestCum;
  const frac = totalKm > 1e-6 ? Math.max(0, Math.min(1, chosenCum / totalKm)) : 0;
  return { dKm: chosenD, frac };
}

function computeRevealT(item, planSteps, spanByIdx) {
  if (item.isOrigin) return 0;
  if (item.isDest) return 0.98;

  // Route pills reveal cleanly as their owning chronological step completes
  if (item.pillMeta) {
    const meta = item.pillMeta;
    if (Array.isArray(meta.stepRange) && meta.stepRange.length >= 2) {
      let maxT1 = -1;
      for (let idx = meta.stepRange[0]; idx <= meta.stepRange[1]; idx++) {
        const sp = spanByIdx.get(idx);
        if (sp && sp.t1 > maxT1) maxT1 = sp.t1;
      }
      if (maxT1 >= 0) return Math.min(0.98, Math.max(0.02, maxT1));
    }
    let bestSpan = null;
    let bestD = Infinity;
    for (let i = 0; i < planSteps.length; i++) {
      const s = planSteps[i];
      if (s.refType !== meta.refType || s.refIdx !== meta.refIdx) continue;
      const sp = spanByIdx.get(s.stepIdx);
      if (!sp) continue;
      if (!item.ll) {
        bestSpan = sp;
        break;
      }
      const proj = projectPointToStep(item.ll, s);
      const d = proj ? proj.dKm : Infinity;
      if (!bestSpan || d + 0.05 < bestD) {
        bestD = d;
        bestSpan = sp;
      }
    }
    if (bestSpan) {
      return Math.min(0.98, Math.max(0.02, bestSpan.t1));
    }
  }

  if (!item.ll || !planSteps.length) return 0.02;

  let tier1 = null;
  let tier2 = null;
  let fallback = null;

  for (let i = 0; i < planSteps.length; i++) {
    const s = planSteps[i];
    const sp = spanByIdx.get(s.stepIdx);
    if (!sp) continue;
    const proj = projectPointToStep(item.ll, s);
    if (!proj) continue;
    if (!tier1 && proj.dKm <= 0.12) {
      tier1 = { sp, frac: proj.frac };
      break;
    }
    if (!tier2 && proj.dKm <= 0.35) {
      tier2 = { sp, frac: proj.frac };
    }
    if (!fallback || proj.dKm < fallback.dKm) {
      fallback = { sp, frac: proj.frac, dKm: proj.dKm };
    }
  }

  const pick = tier1 || tier2 || fallback;
  if (!pick) return 0.02;
  const t = pick.sp.t0 + (pick.sp.t1 - pick.sp.t0) * pick.frac;
  return Math.max(0.015, Math.min(0.985, t));
}

function collectItemEls(item) {
  const out = [];
  const layer = item && item.layer;
  if (!layer) return out;
  const el = typeof layer.getElement === 'function' ? layer.getElement() : null;
  if (el) out.push(el);
  const tt = typeof layer.getTooltip === 'function' ? layer.getTooltip() : null;
  const tel = tt && typeof tt.getElement === 'function' ? tt.getElement() : null;
  if (tel && tel !== el) out.push(tel);
  return out;
}

function setupProgressiveReveal(items, plan) {
  clearProgressiveReveal();
  const planSteps = (plan && Array.isArray(plan.steps) && plan.steps) || [];
  if (!items.length || !planSteps.length) return null;

  const hiddenEls = new Set();
  let sorted = [];
  let cursor = 0;

  const revealItem = (item, pop) => {
    if (!item || item._revealed) return;
    item._revealed = true;
    const els = collectItemEls(item);
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      el.classList.remove('mk-wait');
      hiddenEls.delete(el);
      if (pop && !RM()) el.classList.add('mk-pop');
    }
  };

  const revealAll = () => {
    for (let i = 0; i < items.length; i++) revealItem(items[i], false);
    hiddenEls.forEach(el => el.classList.remove('mk-wait'));
    hiddenEls.clear();
    sorted = [];
    cursor = 0;
  };

  const cleanup = () => {
    revealAll();
  };
  _revealCleanup = cleanup;

  return st => {
    if (!st) return;
    if (st.phase === 'prepare') {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.isOrigin) continue;
        const els = collectItemEls(it);
        for (let j = 0; j < els.length; j++) {
          const el = els[j];
          el.classList.remove('mk-pop');
          el.classList.add('mk-wait');
          hiddenEls.add(el);
        }
      }
      return;
    }
    if (st.phase === 'start') {
      const spans = Array.isArray(st.stepSpans) ? st.stepSpans : [];
      const spanByIdx = new Map();
      for (let i = 0; i < spans.length; i++) spanByIdx.set(spans[i].stepIdx, spans[i]);
      sorted = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.isOrigin || it._revealed) continue;
        it._tReveal = computeRevealT(it, planSteps, spanByIdx);
        sorted.push(it);
      }
      sorted.sort((a, b) => a._tReveal - b._tReveal);
      cursor = 0;
      while (cursor < sorted.length && sorted[cursor]._tReveal <= 0) {
        revealItem(sorted[cursor], false);
        cursor++;
      }
      return;
    }
    if (st.phase === 'frame') {
      const p = st.progress;
      while (cursor < sorted.length && p >= sorted[cursor]._tReveal) {
        revealItem(sorted[cursor], true);
        cursor++;
      }
      return;
    }
    if (st.phase === 'end' || st.phase === 'cancel') {
      if (_revealCleanup === cleanup) _revealCleanup = null;
      revealAll();
    }
  };
}

// Interactive schedule scroll-sync: emphasize active time-slot markers & optional leg segment on the map
function normSch(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'()[\]·•—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tagMarkerNames(m, names) {
  if (!m || !Array.isArray(names)) return m;
  const out = [];
  for (let i = 0; i < names.length; i++) {
    const n = normSch(names[i]);
    if (n && !out.includes(n)) out.push(n);
  }
  m._schNames = out;
  return m;
}

function markerSearchNames(m) {
  if (Array.isArray(m._schNames) && m._schNames.length) return m._schNames;
  const tt = typeof m.getTooltip === 'function' ? m.getTooltip() : null;
  const raw = tt && typeof tt.getContent === 'function' ? tt.getContent() : '';
  if (typeof raw === 'string' && raw) {
    const plain = normSch(raw.replace(/<[^>]*>/g, ' '));
    if (plain) return [plain];
  }
  return [];
}

function detectScheduleMode(str) {
  if (!str) return null;
  if (/(?:паром|корабл|катер|теплоход|\bboat\b|\bferry\b|şehir hatları|dentur|turyol)/i.test(str)) return 'boat';
  if (/(?:метро|\bmetro\b|\b[um]\d+\b|\bcdgval\b)/i.test(str)) return 'metro';
  if (/(?:автобус|ски-?бас|\bавт\.|\bbus\b|\b100e\b|шаттл|havaist)/i.test(str)) return 'bus';
  if (/(?:поезд|электрич|трамвай|\btgv\b|\brailjet\b|\brjx?\b|\brer\b|\bwab\b|\bbob\b|\bs-bahn\b|\bwestbahn\b|\bmarmaray\b|\bt[135]\b|\bs[1-9]\b)/i.test(str)) return 'rail';
  if (/(?:^|[^а-яё])(?:переезд|выезд|подъезд|возврат)\w*/i.test(str)) return 'car';
  if (/(?:канат|гондол|фуникул|кресельн|снегоход|санк(?:и|ах|ами|ам)(?=$|[^а-яё])|\blift\b|\bcable\b)/i.test(str)) return 'lift';
  if (/(?:авто|машин|рул|транзит|трасс|перевал|тоннел|такси)/i.test(str)) return 'car';
  if (/(?:пешк|прогулк|тропа|\bwalk\b)/i.test(str)) return 'walk';
  return null;
}

const SCH_CODE_RE = /\b(tgv|railjet|rjx?|ice|rer\s*[a-e]|s[1-9]|u\d+|m\d+|t[135]|f[12]|100e|wab|bob)\b/gi;

function extractSchCodes(normStr) {
  if (!normStr) return [];
  const expanded = String(normStr).replace(/\b([umtfs])(\d+)\s*[/↔→-]\s*(\d+)\b/gi, '$1$2 $1$3');
  const out = [];
  for (const m of expanded.matchAll(SCH_CODE_RE)) {
    const c = m[1].replace(/\s+/g, '');
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

function parsePillMin(str) {
  const s = String(str || '');
  const hm = /(\d+)\s*ч(?:\s*(\d+))?/i.exec(s);
  if (hm) return Number(hm[1]) * 60 + (hm[2] ? Number(hm[2]) : 0);
  const mm = /(\d+)\s*мин/i.exec(s);
  return mm ? Number(mm[1]) : 0;
}

function resolveScheduleRowText(dayKey, rowIdx, legText) {
  const parts = [];
  if (legText) parts.push(legText);
  if (dayKey && rowIdx >= 0 && D.DAYPLAN && D.DAYPLAN[dayKey] && D.B) {
    const b = D.B[D.DAYPLAN[dayKey].b];
    const dy = b && Array.isArray(b.days) ? b.days.find(d => d.d === dayKey) : null;
    if (dy && Array.isArray(dy.r) && dy.r[rowIdx] && dy.r[rowIdx][1]) {
      parts.push(String(dy.r[rowIdx][1]));
    }
  }
  return parts.join(' ');
}

function matchScheduleLegTi(dayKey, legText, rowIdx = -1, rowTotal = 0, legMode = '', legKm = null) {
  if (!dayKey || !legText || !D.ELEV || !D.ELEV[dayKey]) return null;
  const segs = D.ELEV[dayKey].segs;
  if (!Array.isArray(segs) || !segs.length) return null;

  if (segs.length === 1 && Array.isArray(segs[0].ti) && segs[0].ti.length >= 2) {
    return [segs[0].ti[0], segs[0].ti[1]];
  }

  const rawLines = String(legText).split('\n');
  const headStr = rawLines[0] || '';
  const noteStr = rawLines.slice(1).join(' ');
  const normHead = normSch(headStr);
  const normTxt = normSch(legText);
  if (!normTxt) return null;

  const wantKm =
    Number.isFinite(legKm) && legKm > 0
      ? legKm
      : parseNonSpeedKm(legText);
  const headCodes = extractSchCodes(normHead);
  const noteCodes = headCodes.length ? [] : extractSchCodes(normSch(noteStr));
  const wantMode = legMode || detectScheduleMode(headStr) || detectScheduleMode(noteStr);
  const rowFrac = rowIdx >= 0 && rowTotal > 1 ? rowIdx / (rowTotal - 1) : null;

  let bestTi = null;
  let bestScore = -Infinity;

  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (!seg || !Array.isArray(seg.ti) || seg.ti.length < 2) continue;
    let score = 0;
    const sn = normSch(seg.n || '');
    if (sn && (sn.includes(normTxt) || normTxt.includes(sn))) {
      score += 8;
    } else if (sn) {
      const words = sn.split(' ').filter(w => w.length >= 4);
      let headHits = 0;
      let noteHits = 0;
      for (let w = 0; w < words.length; w++) {
        if (normHead.includes(words[w])) headHits++;
        else if (normTxt.includes(words[w])) noteHits++;
      }
      if (headHits || noteHits) score += Math.min(6, headHits * 2.5 + noteHits * 1.25);
    }
    if ((headCodes.length || noteCodes.length) && sn) {
      const snTokens = new Set(sn.split(/[^a-zа-я0-9]+/i).filter(Boolean));
      const snJoined = sn.replace(/\s+/g, '');
      const hasCode = c => snTokens.has(c) || (c.length >= 3 && snJoined.includes(c));
      for (let c = 0; c < headCodes.length; c++) {
        if (hasCode(headCodes[c])) score += 7;
      }
      for (let c = 0; c < noteCodes.length; c++) {
        if (hasCode(noteCodes[c])) score += 4;
      }
    }
    const modeMatch =
      !wantMode ||
      seg.m === wantMode ||
      (wantMode === 'lift' && seg.m === 'snow') ||
      (wantMode === 'metro' && seg.m === 'rail') ||
      (wantMode === 'rail' && seg.m === 'metro');
    if (wantMode) {
      if (seg.m === wantMode || (wantMode === 'lift' && seg.m === 'snow')) score += 3;
      else if (!modeMatch) score -= 4;
    }
    const segKm = Number(seg.km);
    if (wantKm != null && segKm > 0 && modeMatch) {
      const rel = Math.abs(segKm - wantKm) / Math.max(wantKm, 1);
      if (rel <= 0.12) score += 6;
      else if (rel <= 0.22) score += 3.5;
    }
    if (rowFrac != null && segs.length > 1 && score > 0) {
      const segFrac = i / (segs.length - 1);
      score += (1 - Math.abs(segFrac - rowFrac)) * 1.0;
    }
    if (score > bestScore) {
      bestScore = score;
      bestTi = [seg.ti[0], seg.ti[1]];
    }
  }

  return bestScore >= 4.5 ? bestTi : null;
}

function panToScheduleTargets(matched, legTi) {
  const map = S.map;
  if (!map) return;
  const pts = [];
  let legPathKm = 0;
  let hasWalkStep = false;
  let hasFastStep = false;

  if (
    Array.isArray(legTi) &&
    legTi.length >= 2 &&
    _activeRouteCtx &&
    _activeRouteCtx.plan &&
    _activeRouteCtx.plan.steps
  ) {
    const sa = Math.min(legTi[0], legTi[1]);
    const sb = Math.max(legTi[0], legTi[1]);
    const steps = _activeRouteCtx.plan.steps;
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if (s.stepIdx < sa || s.stepIdx > sb || !Array.isArray(s.raw)) continue;
      const mode = (s.style && s.style.mode) || '';
      if (s.refType === 'w' || mode === 'walk' || mode === 'xfer') hasWalkStep = true;
      else hasFastStep = true;
      for (let k = s.lo; k <= s.hi && k < s.raw.length; k++) {
        pts.push(s.raw[k]);
        if (k > s.lo) legPathKm += hv(s.raw[k - 1], s.raw[k]);
      }
    }
  }
  for (let i = 0; i < matched.length; i++) {
    const ll = matched[i].getLatLng && matched[i].getLatLng();
    if (ll) pts.push([ll.lat, ll.lng]);
  }
  if (!pts.length) return;

  let bb = L.latLngBounds(pts);
  if (!bb.isValid()) return;
  const sw = bb.getSouthWest();
  const ne = bb.getNorthEast();
  const diagKm = hv([sw.lat, sw.lng], [ne.lat, ne.lng]);
  const isWalkOnly = hasWalkStep && !hasFastStep;
  const isShortWalk = isWalkOnly && (legPathKm < 0.8 || diagKm < 0.5);
  if (pts.length === 1 || diagKm < 0.2) {
    const c = bb.getCenter();
    const dLat = isShortWalk ? 0.002 : 0.003;
    const dLng = dLat / Math.max(0.25, Math.cos((c.lat * Math.PI) / 180));
    bb = L.latLngBounds([c.lat - dLat, c.lng - dLng], [c.lat + dLat, c.lng + dLng]);
  }

  layout();
  const isWide = WIDE();
  const maxZoom = isShortWalk ? 16 : isWide ? (isWalkOnly || pts.length === 1 ? 15.5 : 15) : 15;
  const topEl = !isWide ? $('#top') : null;
  const mobTopBottom = topEl ? Math.ceil(topEl.getBoundingClientRect().bottom) : 0;
  const o = isWide
    ? {
        paddingTopLeft: [(S.SW || 400) + 40, (S.topH || 90) + 32],
        paddingBottomRight: [40, 40],
        maxZoom
      }
    : {
        paddingTopLeft: [28, (mobTopBottom > 0 ? mobTopBottom : S.topH || 90) + 56],
        paddingBottomRight: [28, (S.cardsH || 180) + 28],
        maxZoom
      };
  glideMap(map, { bb, o, maxZoom }, { anim: true });
}

export function hasActiveScheduleHighlight() {
  return Boolean(_schState);
}

export function clearScheduleHighlight(opts = {}) {
  const silent = !!(opts && opts.silent);
  const reason = (opts && opts.reason) || 'clear';
  const keepPreview = !!(opts && opts.keepPreview);
  const restoreBaseView = opts && opts.restoreBaseView !== undefined ? !!opts.restoreBaseView : true;
  if (!_schState) {
    stopRouteWave();
    if (!keepPreview && _schPreviewDay && !S.DAY) {
      const savedBase = _schBaseSavedView;
      _schPreviewDay = null;
      _schBaseSavedView = null;
      render(false, { fromPreviewRestore: true });
      if (restoreBaseView && savedBase && S.map) {
        const curC = S.map.getCenter();
        const curZ = S.map.getZoom();
        const moved =
          hv([curC.lat, curC.lng], [savedBase.center.lat, savedBase.center.lng]) > 0.01 ||
          Math.abs(curZ - savedBase.zoom) > 0.05;
        if (moved) glideMap(S.map, { center: savedBase.center, zoom: savedBase.zoom }, { anim: !RM() });
      }
    }
    return;
  }
  const st = _schState;
  _schState = null;

  st.origZ.forEach((origZ, m) => {
    if (m && typeof m.setZIndexOffset === 'function') {
      try {
        m.setZIndexOffset(origZ);
      } catch (e) {}
    }
  });
  st.touchedEls.forEach(el => {
    if (el && el.classList) {
      el.classList.remove('mk-sch-hi', 'mk-sch-dim');
    }
  });
  st.forcedTips.forEach((prevForce, tt) => {
    if (!tt) return;
    tt._segForceShow = prevForce;
    const el = tt.getElement && tt.getElement();
    if (el) el._segForceShow = prevForce;
  });
  stopRouteWave();
  if (st.routeHl) {
    highlightTimelineRange(null, null);
  } else {
    let needFlush = false;
    if (st.routeDimmed && !_scrubState) {
      applyRouteDim('none', true);
      needFlush = true;
    }
    if (st.pillsStrictHidden && !_scrubState) {
      setForcedRoutePills(null, null, null);
    }
    if (needFlush) flushStaticCanvas();
  }
  if (!keepPreview && _schPreviewDay && !S.DAY) {
    const savedBase = _schBaseSavedView;
    _schPreviewDay = null;
    _schBaseSavedView = null;
    render(false, { fromPreviewRestore: true });
    if (restoreBaseView && savedBase && S.map) {
      const curC = S.map.getCenter();
      const curZ = S.map.getZoom();
      const moved =
        hv([curC.lat, curC.lng], [savedBase.center.lat, savedBase.center.lng]) > 0.01 ||
        Math.abs(curZ - savedBase.zoom) > 0.05;
      if (moved) glideMap(S.map, { center: savedBase.center, zoom: savedBase.zoom }, { anim: !RM() });
    }
  } else {
    schedDeclutter(0);
  }
  if (!silent) {
    window.dispatchEvent(new CustomEvent('eurotour:schedule-cleared', { detail: { reason, key: st.key } }));
  }
}

function ensureSchedulePreviewDay(dayKey) {
  if (!dayKey || !S.map || !D.DAYPLAN || !D.DAYPLAN[dayKey]) return false;
  if (_activeRouteCtx && _activeRouteCtx.key === dayKey) return true;
  if (!S.DAY && !_schBaseSavedView) {
    try {
      _schBaseSavedView = { center: S.map.getCenter(), zoom: S.map.getZoom() };
    } catch (e) {}
  }
  renderDay(false, { dayKey });
  return Boolean(_activeRouteCtx && _activeRouteCtx.key === dayKey);
}

export function highlightScheduleTargets(dayKey, opts = {}) {
  if (!S.map) return false;
  const places = Array.isArray(opts.places) ? opts.places : [];
  const legText = typeof opts.legText === 'string' ? opts.legText.trim() : '';
  const explicitTi =
    Array.isArray(opts.legTi) &&
    opts.legTi.length === 2 &&
    Number.isFinite(Number(opts.legTi[0])) &&
    Number.isFinite(Number(opts.legTi[1]))
      ? [Math.trunc(Number(opts.legTi[0])), Math.trunc(Number(opts.legTi[1]))]
      : null;
  const legMode = typeof opts.legMode === 'string' ? opts.legMode.trim() : '';
  const legKm = Number.isFinite(opts.legKm) && opts.legKm > 0 ? opts.legKm : null;
  const rowIdx = Number.isFinite(opts.rowIdx) ? opts.rowIdx : -1;
  const rowTotal = Number.isFinite(opts.rowTotal) ? opts.rowTotal : 0;
  const wantPan = !!opts.pan;
  const wantWave = opts.wave !== false;
  if (wantPan && WIDE() && S.POPLL) hidePop();

  const wantBases = new Set();
  const wantPlaces = [];
  for (let i = 0; i < places.length; i++) {
    const rawP = String(places[i] || '').trim();
    const bm = /^@(\d+)$/.exec(rawP);
    if (bm) {
      wantBases.add(Number(bm[1]));
      continue;
    }
    const n = normSch(rawP);
    if (n.length >= 2 && !wantPlaces.includes(n)) wantPlaces.push(n);
  }

  const sig = `${dayKey || ''}|${[...wantBases].sort().join(',')}|${wantPlaces.join(',')}|${explicitTi ? explicitTi.join(',') : ''}|${legMode}|${legKm ?? ''}|${legText}|${wantWave ? 1 : 0}`;
  if (_schState && _schState.sig === sig && !wantPan) return true;

  // Finish any in-flight route entry animation so all markers are revealed before emphasis
  finishRouteAnim();

  // When Base Schedule (S.DAY === null) highlights/clicks a row or walk pill of `dayKey`,
  // seamlessly render that day's route & markers so segments, transfers, and waves work identically to Day view
  if (dayKey && D.DAYPLAN && D.DAYPLAN[dayKey] && (!_activeRouteCtx || _activeRouteCtx.key !== dayKey)) {
    ensureSchedulePreviewDay(dayKey);
  }

  const allMarkers = [];
  const collect = grp => {
    if (!grp || typeof grp.eachLayer !== 'function') return;
    grp.eachLayer(l => {
      if (!l || typeof l.getLatLng !== 'function' || typeof l.getElement !== 'function') return;
      if (l instanceof L.Tooltip) return;
      const el = l.getElement();
      if (!el || !el.classList || !el.classList.contains('leaflet-marker-icon')) return;
      allMarkers.push(l);
    });
  };
  collect(S.lyrSights);
  collect(S.lyrBases);
  collect(S.lyrView);

  let legTi = null;
  if (dayKey && _activeRouteCtx && _activeRouteCtx.key === dayKey) {
    if (explicitTi) {
      const steps = (_activeRouteCtx.plan && _activeRouteCtx.plan.steps) || [];
      if (steps.length) {
        const maxStep = steps.length - 1;
        const a = Math.max(0, Math.min(maxStep, explicitTi[0]));
        const b = Math.max(0, Math.min(maxStep, explicitTi[1]));
        legTi = [Math.min(a, b), Math.max(a, b)];
      }
    } else if (legText) {
      legTi = matchScheduleLegTi(dayKey, legText, rowIdx, rowTotal, legMode, legKm);
    }
  }

  const matched = [];
  const matchedSetInit = new Set();
  const textMatchedXfers = new Set();
  const addHit = m => {
    if (legTi && m._isXfer) {
      textMatchedXfers.add(m);
      return;
    }
    if (!matchedSetInit.has(m)) {
      matchedSetInit.add(m);
      matched.push(m);
    }
  };

  if (wantBases.size) {
    for (let i = 0; i < allMarkers.length; i++) {
      const m = allMarkers[i];
      if (m._isBase && wantBases.has(m._baseIdx)) addHit(m);
    }
  }

  if (wantPlaces.length) {
    const nonBaseMarkers = [];
    for (let i = 0; i < allMarkers.length; i++) {
      const m = allMarkers[i];
      if (m._isBase) continue;
      const names = markerSearchNames(m);
      if (names.length) nonBaseMarkers.push({ m, names });
    }
    // Pass 1: exact normalized name hits (prevents city-name / partial substring pollution)
    const unmatchedPlaces = [];
    for (let a = 0; a < wantPlaces.length; a++) {
      const w = wantPlaces[a];
      let gotExact = false;
      for (let i = 0; i < nonBaseMarkers.length; i++) {
        if (nonBaseMarkers[i].names.includes(w)) {
          addHit(nonBaseMarkers[i].m);
          gotExact = true;
        }
      }
      if (!gotExact && w.length >= 4) unmatchedPlaces.push(w);
    }
    // Pass 2: substring fallback ONLY for place tokens that had zero exact matches
    if (unmatchedPlaces.length) {
      for (let a = 0; a < unmatchedPlaces.length; a++) {
        const w = unmatchedPlaces[a];
        for (let i = 0; i < nonBaseMarkers.length; i++) {
          const { m, names } = nonBaseMarkers[i];
          for (let b = 0; b < names.length; b++) {
            const mn = names[b];
            if (Math.min(mn.length, w.length) >= 4 && (mn.includes(w) || w.includes(mn))) {
              addHit(m);
              break;
            }
          }
        }
      }
    }
  }

  if (!matched.length && !legTi) {
    clearScheduleHighlight();
    return false;
  }

  // Reset previous schedule highlight cleanly before applying new target set
  clearRangeMarkerEmphasis();
  const hadRouteHl = !!(_schState && _schState.routeHl) || Boolean(_hlState);
  if (_schState) {
    const prev = _schState;
    _schState = null;
    prev.origZ.forEach((origZ, m) => {
      if (m && typeof m.setZIndexOffset === 'function') {
        try {
          m.setZIndexOffset(origZ);
        } catch (e) {}
      }
    });
    prev.touchedEls.forEach(el => {
      if (el && el.classList) el.classList.remove('mk-sch-hi', 'mk-sch-dim');
    });
    prev.forcedTips.forEach((prevForce, tt) => {
      if (!tt) return;
      tt._segForceShow = prevForce;
      const el = tt.getElement && tt.getElement();
      if (el) el._segForceShow = prevForce;
    });
  }

  const matchedSet = new Set(matched);
  const liftKeepSet = new Set();
  const liftEndKeepSet = new Set();
  const pkKeepSet = new Set();
  if (legTi && _activeRouteCtx && _activeRouteCtx.plan && Array.isArray(_activeRouteCtx.plan.steps)) {
    const sa = Math.min(legTi[0], legTi[1]);
    const sb = Math.max(legTi[0], legTi[1]);
    const activeLiftIdxs = new Set();
    const activeLiftEps = [];
    const activeStepEps = [];
    const activeSteps = [];
    const planSteps = _activeRouteCtx.plan.steps;
    for (let i = 0; i < planSteps.length; i++) {
      const st = planSteps[i];
      if (st.stepIdx < sa || st.stepIdx > sb) continue;
      activeSteps.push(st);
      let epA = null;
      let epB = null;
      if (Array.isArray(st.raw) && st.raw.length >= 2) {
        const lo = Math.max(0, Math.min(st.raw.length - 1, st.lo));
        const hi = Math.max(0, Math.min(st.raw.length - 1, st.hi));
        epA = st.raw[lo];
        epB = st.raw[hi];
        activeStepEps.push(epA, epB);
      }
      if (st.refType === 'l') {
        activeLiftIdxs.add(st.refIdx);
        if (epA && epB) activeLiftEps.push(epA, epB);
      }
    }
    activeSteps.sort((a, b) => a.stepIdx - b.stepIdx);

    const stepDirEps = st => {
      if (!Array.isArray(st.raw) || st.raw.length < 2) return { start: null, end: null };
      const lo = Math.max(0, Math.min(st.raw.length - 1, st.lo));
      const hi = Math.max(0, Math.min(st.raw.length - 1, st.hi));
      return st.rev ? { start: st.raw[hi], end: st.raw[lo] } : { start: st.raw[lo], end: st.raw[hi] };
    };
    const stepNormMode = st => {
      const rawM = (st.style && st.style.mode) || (st.refType === 'w' ? 'walk' : st.refType === 'l' ? 'lift' : 'car');
      return rawM === 'xfer' ? 'walk' : rawM;
    };

    // Collect true boarding/alighting/mode-change transfer points AND same-mode line-change junctions
    const mustXferPts = [];
    const walkEndXferPts = [];
    const sameModeXferPts = [];
    if (activeSteps.length) {
      const firstSt = activeSteps[0];
      const lastSt = activeSteps[activeSteps.length - 1];
      const firstM = stepNormMode(firstSt);
      const lastM = stepNormMode(lastSt);
      const firstEps = stepDirEps(firstSt);
      const lastEps = stepDirEps(lastSt);
      if (firstM !== 'walk' && firstEps.start) mustXferPts.push(firstEps.start);
      else if (firstM === 'walk' && firstEps.start) walkEndXferPts.push(firstEps.start);
      if (lastM !== 'walk' && lastEps.end) mustXferPts.push(lastEps.end);
      else if (lastM === 'walk' && lastEps.end) walkEndXferPts.push(lastEps.end);

      for (let i = 0; i < activeSteps.length - 1; i++) {
        const curSt = activeSteps[i];
        const nxtSt = activeSteps[i + 1];
        const curM = stepNormMode(curSt);
        const nxtM = stepNormMode(nxtSt);
        const curEps = stepDirEps(curSt);
        const nxtEps = stepDirEps(nxtSt);
        if (curM !== nxtM) {
          if (curEps.end) mustXferPts.push(curEps.end);
          if (nxtEps.start) mustXferPts.push(nxtEps.start);
        } else if (curM !== 'walk' && curM !== 'car') {
          if (curEps.end) sameModeXferPts.push(curEps.end);
          if (nxtEps.start) sameModeXferPts.push(nxtEps.start);
        }
      }
    }

    const xferMarkers = [];
    for (let i = 0; i < allMarkers.length; i++) {
      const m = allMarkers[i];
      if (!m._isXfer || typeof m.getLatLng !== 'function') continue;
      const mll = m.getLatLng();
      if (mll) xferMarkers.push({ m, pt: [mll.lat, mll.lng] });
    }

    const addClosestXferAt = (pt, maxKm = 0.085, allowSet = null) => {
      let bestD = Infinity;
      for (let i = 0; i < xferMarkers.length; i++) {
        if (allowSet && !allowSet.has(xferMarkers[i].m)) continue;
        const d = hv(xferMarkers[i].pt, pt);
        if (d < bestD) bestD = d;
      }
      if (bestD > maxKm) return;
      for (let i = 0; i < xferMarkers.length; i++) {
        if (allowSet && !allowSet.has(xferMarkers[i].m)) continue;
        const d = hv(xferMarkers[i].pt, pt);
        if (d <= bestD + 0.008 && d <= maxKm) {
          const m = xferMarkers[i].m;
          if (!matchedSet.has(m)) {
            matchedSet.add(m);
            matched.push(m);
          }
        }
      }
    };

    for (let i = 0; i < mustXferPts.length; i++) {
      addClosestXferAt(mustXferPts[i], 0.085);
    }
    if (textMatchedXfers.size && walkEndXferPts.length) {
      for (let i = 0; i < walkEndXferPts.length; i++) {
        addClosestXferAt(walkEndXferPts[i], 0.085, textMatchedXfers);
      }
    }

    if (sameModeXferPts.length && xferMarkers.length) {
      const rowNorm = normSch(resolveScheduleRowText(dayKey, rowIdx, legText));
      const rowCodes = extractSchCodes(rowNorm);
      for (let pi = 0; pi < sameModeXferPts.length; pi++) {
        const pt = sameModeXferPts[pi];
        let bestD = Infinity;
        for (let i = 0; i < xferMarkers.length; i++) {
          const d = hv(xferMarkers[i].pt, pt);
          if (d < bestD) bestD = d;
        }
        if (bestD > 0.085) continue;
        for (let i = 0; i < xferMarkers.length; i++) {
          const d = hv(xferMarkers[i].pt, pt);
          if (d > bestD + 0.008 || d > 0.085) continue;
          const m = xferMarkers[i].m;
          if (matchedSet.has(m)) continue;
          const rawXf = String(m._xfRawName || '');
          const xfCodes = extractSchCodes(normSch(rawXf));
          let isRealSameModeXfer = false;
          if (xfCodes.length >= 2) {
            // Dual-line transfer hub (e.g. M14→M12, M9→M1, M1/13, M8→M14, M4↔M3, T1↔T5):
            // highlight ONLY when the selected schedule row actually transfers between BOTH lines!
            let codeHits = 0;
            for (let ci = 0; ci < xfCodes.length; ci++) {
              if (rowCodes.includes(xfCodes[ci])) codeHits++;
            }
            isRealSameModeXfer = codeHits >= 2;
          } else if (xfCodes.length === 0) {
            // Single-label rail/transit junction (e.g. Zweilütschinen, Айрылык Чешмеси):
            // highlight ONLY when explicitly named in the selected schedule row
            const coreToken = normSch(rawXf.split(/[·(]/)[0]).split(' ')[0] || '';
            isRealSameModeXfer = coreToken.length >= 5 && rowNorm.includes(coreToken);
          }
          if (isRealSameModeXfer) {
            matchedSet.add(m);
            matched.push(m);
          }
        }
      }
    }

    if (activeLiftIdxs.size || activeStepEps.length) {
      for (let i = 0; i < allMarkers.length; i++) {
        const m = allMarkers[i];
        if (matchedSet.has(m)) continue;
        if (activeLiftIdxs.size && m._liftIdx != null && activeLiftIdxs.has(m._liftIdx)) {
          liftKeepSet.add(m);
          if (m._isLiftEnd) liftEndKeepSet.add(m);
        } else if (activeLiftIdxs.size && m._isXfer && activeLiftEps.length && typeof m.getLatLng === 'function') {
          const mll = m.getLatLng();
          if (mll) {
            const pt = [mll.lat, mll.lng];
            for (let j = 0; j < activeLiftEps.length; j++) {
              if (hv(pt, activeLiftEps[j]) <= 0.085) {
                matchedSet.add(m);
                matched.push(m);
                break;
              }
            }
          }
        } else if (m._isPk && activeStepEps.length && typeof m.getLatLng === 'function') {
          const mll = m.getLatLng();
          if (mll) {
            const pt = [mll.lat, mll.lng];
            for (let j = 0; j < activeStepEps.length; j++) {
              if (hv(pt, activeStepEps[j]) <= 0.08) {
                pkKeepSet.add(m);
                break;
              }
            }
          }
        }
      }
    }
  }

  const origZ = new Map();
  const touchedEls = new Set();
  const forcedTips = new Map();

  if (matched.length) {
    for (let i = 0; i < allMarkers.length; i++) {
      const m = allMarkers[i];
      const el = m.getElement();
      if (!el) continue;
      const tt = typeof m.getTooltip === 'function' ? m.getTooltip() : null;
      const tel = tt && typeof tt.getElement === 'function' ? tt.getElement() : null;

      if (matchedSet.has(m)) {
        const baseZ = (m.options && m.options.zIndexOffset) || 0;
        origZ.set(m, baseZ);
        if (typeof m.setZIndexOffset === 'function') m.setZIndexOffset(baseZ + 1000);
        el.classList.remove('mk-wait', 'mk-pop', 'mk-sch-dim', 'dc-zh');
        el.classList.add('mk-sch-hi');
        touchedEls.add(el);
        if (tt && tel) {
          forcedTips.set(tt, !!tt._segForceShow);
          tt._segForceShow = true;
          tel._segForceShow = true;
          tel.classList.remove('mk-wait', 'mk-pop', 'mk-sch-dim', 'dc-zh');
          tel.classList.add('mk-sch-hi');
          touchedEls.add(tel);
        }
      } else if (liftKeepSet.has(m) || pkKeepSet.has(m)) {
        el.classList.remove('mk-wait', 'mk-pop', 'mk-sch-hi', 'mk-sch-dim', 'dc-zh');
        touchedEls.add(el);
        if (tel) {
          tel.classList.remove('mk-wait', 'mk-pop', 'mk-sch-hi', 'mk-sch-dim', 'dc-zh');
          if (tt && liftEndKeepSet.has(m)) {
            forcedTips.set(tt, !!tt._segForceShow);
            tt._segForceShow = true;
            tel._segForceShow = true;
            tel.classList.add('mk-sch-hi');
          }
          touchedEls.add(tel);
        }
      } else {
        el.classList.remove('mk-sch-hi');
        el.classList.add('mk-sch-dim');
        touchedEls.add(el);
        if (tel) {
          tel.classList.remove('mk-sch-hi');
          tel.classList.add('mk-sch-dim');
          touchedEls.add(tel);
        }
      }
    }
  }

  let routeHl = false;
  let routeDimmed = false;
  let pillsStrictHidden = false;
  if (legTi) {
    highlightTimelineRange(dayKey, legTi, { wave: wantWave, strictHide: true, fromSchedule: true });
    routeHl = true;
    routeDimmed = true;
    pillsStrictHidden = true;
  } else {
    const hasDayRouteCtx = Boolean(_activeRouteCtx && _activeRouteCtx.key === dayKey && S.lyrRoute);
    if (hadRouteHl) {
      highlightTimelineRange(null, null, {
        keepHiddenPills: true,
        keepDim: hasDayRouteCtx,
        fromSchedule: true
      });
    }
    if (hasDayRouteCtx) {
      if (!S.lyrRoute.hasLayer(_activeRouteCtx.routeGrp)) {
        _activeRouteCtx.routeGrp.addTo(S.lyrRoute);
        retrimRoutes(true);
      }
      applyRouteDim('hl', true);
      flushStaticCanvas();
      routeDimmed = true;
    }
    setForcedRoutePills(null, null, null, { strictHide: true });
    pillsStrictHidden = true;
  }

  _schState = {
    sig,
    key: dayKey || null,
    origZ,
    touchedEls,
    forcedTips,
    routeHl,
    routeDimmed,
    pillsStrictHidden,
    legTi,
    wave: wantWave,
    lastReq: {
      places,
      legText,
      legTi: explicitTi,
      legMode,
      legKm,
      rowIdx,
      rowTotal,
      wave: wantWave,
      mobile: !!opts.mobile
    }
  };
  schedDeclutter(0);

  if (wantPan && (matched.length || legTi)) {
    panToScheduleTargets(matched, legTi);
  }
  return true;
}

function classifyRangePillRefs(steps, startIdx, endIdx) {
  const hlRefs = new Set();
  const hideRefs = new Set();
  const covByRef = new Map();

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.stepIdx < startIdx || s.stepIdx > endIdx) continue;
    if (!s.refType || !(s.refIdx >= 0)) continue;
    const refKey = `${s.refType}:${s.refIdx}`;
    const totalEdges = Array.isArray(s.raw) && s.raw.length >= 2 ? s.raw.length - 1 : 0;
    if (totalEdges <= 0) {
      hlRefs.add(refKey);
      continue;
    }
    let arr = covByRef.get(refKey);
    if (!arr || arr.length !== totalEdges) {
      arr = new Uint8Array(totalEdges);
      covByRef.set(refKey, arr);
    }
    const lo = Math.max(0, Math.min(totalEdges, s.lo));
    const hi = Math.max(lo, Math.min(totalEdges, s.hi));
    for (let e = lo; e < hi; e++) arr[e] = 1;
  }

  covByRef.forEach((arr, refKey) => {
    let covered = 0;
    for (let e = 0; e < arr.length; e++) {
      if (arr[e]) covered++;
    }
    if (covered / arr.length >= 0.7) hlRefs.add(refKey);
    else hideRefs.add(refKey);
  });

  return { hlRefs, hideRefs, covByRef, startIdx, endIdx };
}

function pillCoverageAgainstRange(meta, rangeInfo) {
  if (!meta || !rangeInfo || !rangeInfo.covByRef) return null;
  const covByRef = rangeInfo.covByRef;
  const ranges =
    Array.isArray(meta.subRanges) && meta.subRanges.length
      ? meta.subRanges
      : meta.refType && meta.refIdx >= 0
        ? [{ refType: meta.refType, refIdx: meta.refIdx, lo: 0, hi: -1 }]
        : [];
  if (!ranges.length) return null;

  let sharesActiveRef = false;
  let totalEdges = 0;
  let coveredEdges = 0;
  for (let i = 0; i < ranges.length; i++) {
    const sr = ranges[i];
    const rk = `${sr.refType}:${sr.refIdx}`;
    const arr = covByRef.get(rk);
    const len = sr.hi >= 0 ? Math.max(0, sr.hi - sr.lo) : arr ? arr.length : 0;
    totalEdges += len;
    if (!arr) continue;
    sharesActiveRef = true;
    const lo = Math.max(0, Math.min(arr.length, sr.lo));
    const hi = sr.hi >= 0 ? Math.max(lo, Math.min(arr.length, sr.hi)) : arr.length;
    for (let e = lo; e < hi; e++) {
      if (arr[e]) coveredEdges++;
    }
  }
  if (!sharesActiveRef) return null;
  const covRatio = totalEdges > 0 ? coveredEdges / totalEdges : 1;
  const stepIntersects =
    meta.kind === 'leg' && Array.isArray(meta.stepRange) && meta.stepRange.length >= 2 && rangeInfo.startIdx != null
      ? !(rangeInfo.endIdx < meta.stepRange[0] || rangeInfo.startIdx > meta.stepRange[1])
      : true;
  const force = stepIntersects && covRatio >= 0.7;
  return { force, hide: !force };
}

function setForcedRoutePills(hlRefs, hideRefs = null, rangeInfo = null, opts = null) {
  let changed = false;
  const strictHide = !!(opts && opts.strictHide);
  const hasRange = Boolean(rangeInfo && rangeInfo.covByRef && rangeInfo.covByRef.size > 0);
  for (let i = 0; i < _routePills.length; i++) {
    const tt = _routePills[i];
    const meta = tt._segMeta;
    let force = false;
    let hide = false;
    if (hasRange && meta) {
      const res = pillCoverageAgainstRange(meta, rangeInfo);
      if (res) {
        force = res.force;
        hide = res.hide;
      } else if (strictHide) {
        force = false;
        hide = true;
      } else {
        const refKey = `${meta.refType}:${meta.refIdx}`;
        hide = !!(refKey && hideRefs && hideRefs.has(refKey));
        force = !hide && !!(refKey && hlRefs && hlRefs.has(refKey));
      }
    } else if (strictHide) {
      force = false;
      hide = true;
    } else if (meta && (hlRefs || hideRefs)) {
      const refKey = `${meta.refType}:${meta.refIdx}`;
      hide = !!(refKey && hideRefs && hideRefs.has(refKey));
      force = !hide && !!(refKey && hlRefs && hlRefs.has(refKey));
    }
    if (!!tt._segForceShow !== force || !!tt._segForceHide !== hide) {
      tt._segForceShow = force;
      tt._segForceHide = hide;
      const el = tt.getElement && tt.getElement();
      if (el) {
        el._segForceShow = force;
        el._segForceHide = hide;
        el.style.display = hide ? 'none' : force ? 'flex' : '';
      }
      changed = true;
    }
  }
  return changed;
}

function applyRouteDim(mode, force = false) {
  if (_dimMode === mode && !force) return false;
  _dimMode = mode;
  const baseScale = mode === 'hl' ? 0.24 : mode === 'scrub-full' ? 0.22 : mode === 'scrub-zoom' ? 0.16 : 1;
  const hlScale = mode === 'scrub-zoom' ? 0.38 : mode === 'scrub-full' ? 0 : 1;
  const bgOp = mode === 'none' ? 0.7 : 0.22;

  if (_activeRouteCtx) {
    const { layers, origOp } = _activeRouteCtx;
    for (let i = 0; i < layers.length; i++) {
      layers[i].setStyle({ opacity: origOp[i] * baseScale });
    }
  }
  if (_bgRouteLines && _bgRouteOp !== bgOp) {
    _bgRouteOp = bgOp;
    for (let i = 0; i < _bgRouteLines.length; i++) {
      _bgRouteLines[i].setStyle({ opacity: bgOp });
    }
  }
  if (_hlGrp && _hlGrp._routeLayers) {
    const hLayers = _hlGrp._routeLayers;
    const hOrig = _hlGrp._routeOrigOp;
    for (let i = 0; i < hLayers.length; i++) {
      hLayers[i].setStyle({ opacity: hOrig[i] * hlScale });
    }
  }
  return true;
}

function clearRangeMarkerEmphasis() {
  if (!_rangeMkState) return false;
  const st = _rangeMkState;
  _rangeMkState = null;
  st.origZ.forEach((origZ, m) => {
    if (m && typeof m.setZIndexOffset === 'function') {
      try {
        m.setZIndexOffset(origZ);
      } catch (e) {}
    }
  });
  st.touchedEls.forEach(el => {
    if (el && el.classList) el.classList.remove('mk-sch-hi', 'mk-sch-dim');
  });
  st.forcedTips.forEach((prevForce, tt) => {
    if (!tt) return;
    tt._segForceShow = prevForce;
    const el = tt.getElement && tt.getElement();
    if (el) el._segForceShow = prevForce;
  });
  return true;
}

function applyRangeMarkerEmphasis(steps, startIdx, endIdx) {
  clearRangeMarkerEmphasis();
  if (!Array.isArray(steps) || !steps.length) return false;

  const allMarkers = [];
  const collect = grp => {
    if (!grp || typeof grp.eachLayer !== 'function') return;
    grp.eachLayer(l => {
      if (!l || typeof l.getLatLng !== 'function' || typeof l.getElement !== 'function') return;
      if (l instanceof L.Tooltip) return;
      const el = l.getElement();
      if (!el || !el.classList || !el.classList.contains('leaflet-marker-icon')) return;
      allMarkers.push(l);
    });
  };
  collect(S.lyrSights);
  collect(S.lyrBases);
  collect(S.lyrView);
  if (!allMarkers.length) return false;

  const activeSteps = [];
  const activeLiftIdxs = new Set();
  const activeLiftEps = [];
  const activeStepEps = [];
  const activeWalkPolys = [];
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    if (st.stepIdx < startIdx || st.stepIdx > endIdx) continue;
    activeSteps.push(st);
    if (Array.isArray(st.raw) && st.raw.length >= 2) {
      const lo = Math.max(0, Math.min(st.raw.length - 1, st.lo));
      const hi = Math.max(0, Math.min(st.raw.length - 1, st.hi));
      const epA = st.raw[lo];
      const epB = st.raw[hi];
      activeStepEps.push(epA, epB);
      if (st.refType === 'l') {
        activeLiftIdxs.add(st.refIdx);
        activeLiftEps.push(epA, epB);
      } else if (st.refType === 'w' && hi > lo) {
        activeWalkPolys.push(st.raw.slice(lo, hi + 1));
      }
    }
  }
  if (!activeSteps.length) return false;
  activeSteps.sort((a, b) => a.stepIdx - b.stepIdx);

  const stepDirEps = st => {
    if (!Array.isArray(st.raw) || st.raw.length < 2) return { start: null, end: null };
    const lo = Math.max(0, Math.min(st.raw.length - 1, st.lo));
    const hi = Math.max(0, Math.min(st.raw.length - 1, st.hi));
    return st.rev ? { start: st.raw[hi], end: st.raw[lo] } : { start: st.raw[lo], end: st.raw[hi] };
  };
  const stepNormMode = st => {
    const rawM = (st.style && st.style.mode) || (st.refType === 'w' ? 'walk' : st.refType === 'l' ? 'lift' : 'car');
    return rawM === 'xfer' ? 'walk' : rawM;
  };

  const endPts = [];
  const xferPts = [];
  const sameModePts = [];
  const firstEps = stepDirEps(activeSteps[0]);
  const lastEps = stepDirEps(activeSteps[activeSteps.length - 1]);
  if (firstEps.start) {
    endPts.push(firstEps.start);
    xferPts.push(firstEps.start);
  }
  if (lastEps.end) {
    endPts.push(lastEps.end);
    xferPts.push(lastEps.end);
  }
  for (let i = 0; i < activeSteps.length - 1; i++) {
    const curSt = activeSteps[i];
    const nxtSt = activeSteps[i + 1];
    const curM = stepNormMode(curSt);
    const nxtM = stepNormMode(nxtSt);
    const curEps = stepDirEps(curSt);
    const nxtEps = stepDirEps(nxtSt);
    if (curM !== nxtM) {
      if (curEps.end) {
        xferPts.push(curEps.end);
        endPts.push(curEps.end);
      }
      if (nxtEps.start) {
        xferPts.push(nxtEps.start);
        endPts.push(nxtEps.start);
      }
    } else if (curM !== 'walk' && curM !== 'car' && curSt.refIdx !== nxtSt.refIdx) {
      if (curEps.end) sameModePts.push(curEps.end);
      if (nxtEps.start) sameModePts.push(nxtEps.start);
    }
  }

  const hiSet = new Set();
  const xferMarkers = [];
  const markerPts = new Map();
  for (let i = 0; i < allMarkers.length; i++) {
    const m = allMarkers[i];
    const mll = m.getLatLng();
    if (!mll) continue;
    const pt = [mll.lat, mll.lng];
    markerPts.set(m, pt);
    if (m._isXfer) xferMarkers.push({ m, pt });
  }

  const addClosestXferAt = (pt, maxKm = 0.085) => {
    let bestD = Infinity;
    for (let i = 0; i < xferMarkers.length; i++) {
      const d = hv(xferMarkers[i].pt, pt);
      if (d < bestD) bestD = d;
    }
    if (bestD > maxKm) return;
    for (let i = 0; i < xferMarkers.length; i++) {
      const d = hv(xferMarkers[i].pt, pt);
      if (d <= bestD + 0.008 && d <= maxKm) hiSet.add(xferMarkers[i].m);
    }
  };

  for (let i = 0; i < xferPts.length; i++) addClosestXferAt(xferPts[i], 0.085);
  for (let i = 0; i < activeLiftEps.length; i++) addClosestXferAt(activeLiftEps[i], 0.085);

  for (let pi = 0; pi < sameModePts.length; pi++) {
    const pt = sameModePts[pi];
    let bestD = Infinity;
    for (let i = 0; i < xferMarkers.length; i++) {
      const d = hv(xferMarkers[i].pt, pt);
      if (d < bestD) bestD = d;
    }
    if (bestD > 0.085) continue;
    for (let i = 0; i < xferMarkers.length; i++) {
      const d = hv(xferMarkers[i].pt, pt);
      if (d > bestD + 0.008 || d > 0.085) continue;
      const m = xferMarkers[i].m;
      const xfCodes = extractSchCodes(normSch(String(m._xfRawName || '')));
      if (xfCodes.length >= 2 || xfCodes.length === 0) hiSet.add(m);
    }
  }

  for (let i = 0; i < allMarkers.length; i++) {
    const m = allMarkers[i];
    if (m._isXfer || hiSet.has(m)) continue;
    const pt = markerPts.get(m);
    if (!pt) continue;
    if (activeLiftIdxs.size && m._liftIdx != null && activeLiftIdxs.has(m._liftIdx)) {
      hiSet.add(m);
      continue;
    }
    if (m._isPk) {
      for (let j = 0; j < activeStepEps.length; j++) {
        if (hv(pt, activeStepEps[j]) <= 0.09) {
          hiSet.add(m);
          break;
        }
      }
      continue;
    }
    let hitEnd = false;
    for (let j = 0; j < endPts.length; j++) {
      if (hv(pt, endPts[j]) <= 0.12) {
        hitEnd = true;
        break;
      }
    }
    if (hitEnd) {
      hiSet.add(m);
      continue;
    }
    if (activeWalkPolys.length) {
      for (let j = 0; j < activeWalkPolys.length; j++) {
        if (ptToPolyKm(pt, activeWalkPolys[j]) <= 0.085) {
          hiSet.add(m);
          break;
        }
      }
    }
  }

  const origZ = new Map();
  const touchedEls = new Set();
  const forcedTips = new Map();
  for (let i = 0; i < allMarkers.length; i++) {
    const m = allMarkers[i];
    const el = m.getElement();
    if (!el) continue;
    const tt = typeof m.getTooltip === 'function' ? m.getTooltip() : null;
    const tel = tt && typeof tt.getElement === 'function' ? tt.getElement() : null;
    if (hiSet.has(m)) {
      const baseZ = (m.options && m.options.zIndexOffset) || 0;
      origZ.set(m, baseZ);
      if (typeof m.setZIndexOffset === 'function') m.setZIndexOffset(baseZ + 1000);
      el.classList.remove('mk-wait', 'mk-pop', 'mk-sch-dim', 'dc-zh');
      el.classList.add('mk-sch-hi');
      touchedEls.add(el);
      if (tt && tel) {
        forcedTips.set(tt, !!tt._segForceShow);
        tt._segForceShow = true;
        tel._segForceShow = true;
        tel.classList.remove('mk-wait', 'mk-pop', 'mk-sch-dim', 'dc-zh');
        tel.classList.add('mk-sch-hi');
        touchedEls.add(tel);
      }
    } else {
      el.classList.remove('mk-sch-hi');
      el.classList.add('mk-sch-dim');
      touchedEls.add(el);
      if (tel) {
        tel.classList.remove('mk-sch-hi');
        tel.classList.add('mk-sch-dim');
        touchedEls.add(tel);
      }
    }
  }

  _rangeMkState = { origZ, touchedEls, forcedTips };
  return true;
}

function clearRouteHighlightState() {
  stopRouteWave();
  clearRangeMarkerEmphasis();
  if (_hlGrp && S.lyrRoute && S.lyrRoute.hasLayer(_hlGrp)) {
    S.lyrRoute.removeLayer(_hlGrp);
  }
  _hlGrp = null;
  _hlTrims = [];
  _hlState = null;
  _dimMode = 'none';
}

function buildHighlightPolylines(step, zoom, rOpt, hlCas, hlFg, hlOv, hlTrims) {
  const { raw, lo, hi, tsPx, tePx, style } = step;
  if (!Array.isArray(raw) || hi <= lo || !S.map) return;
  const isFull = lo === 0 && hi === raw.length - 1;
  const effTs = lo === 0 ? tsPx : 0;
  const effTe = hi === raw.length - 1 ? tePx : 0;
  const subRaw = isFull ? raw : raw.slice(lo, hi + 1);
  const tr = trimEnds(S.map, subRaw, zoom, effTs, effTe);
  const cp = sliceTrim(subRaw, 0, subRaw.length - 1, tr);
  const u = cp.length >= 2 ? cp : subRaw;
  if (u.length < 2) return;

  const cas = L.polyline(u, {
    ...rOpt,
    color: CAS(),
    weight: style.casW + 2,
    opacity: Math.min(1, style.casOp + 0.12),
    interactive: false,
    lineJoin: 'round',
    lineCap: 'round'
  });
  hlCas.push(cas);

  const dashStr = style.dash ? style.dash.join(' ') : null;
  const subs = [];
  const pushRun = (rA, rB, rCol) => {
    const subA = rA - lo;
    const subB = rB - lo;
    const sp = sliceTrim(subRaw, subA, subB, tr);
    const pts = sp.length >= 2 ? sp : subA === 0 && subB === subRaw.length - 1 ? subRaw : [];
    if (pts.length < 2) return;
    const pl = L.polyline(pts, {
      ...rOpt,
      color: rCol,
      weight: style.fgW + 1.2,
      opacity: 1,
      dashArray: dashStr,
      interactive: false,
      lineJoin: 'round',
      lineCap: 'round'
    });
    hlFg.push(pl);
    subs.push({ a: subA, b: subB, pl });
  };

  let rCol = style.colorForEdge(lo);
  let rA = lo;
  for (let e = lo + 1; e < hi; e++) {
    const c = style.colorForEdge(e);
    if (c !== rCol) {
      pushRun(rA, e, rCol);
      rCol = c;
      rA = e;
    }
  }
  pushRun(rA, hi, rCol);

  let ov = null;
  if (style.ov) {
    ov = L.polyline(u, {
      ...rOpt,
      color: style.ov.color(),
      weight: style.ov.w + 0.2,
      opacity: style.ov.op || 0.85,
      dashArray: style.ov.dash ? style.ov.dash.join(' ') : null,
      interactive: false,
      lineJoin: 'round',
      lineCap: style.ov.cap || 'round'
    });
    hlOv.push(ov);
  } else if (style.dot) {
    ov = L.polyline(u, {
      ...rOpt,
      color: style.dot.color(),
      weight: style.dot.w + 1,
      opacity: 1,
      dashArray: style.dot.dash ? style.dot.dash.join(' ') : null,
      interactive: false,
      lineJoin: 'round',
      lineCap: 'round'
    });
    hlOv.push(ov);
  }

  if (effTs || effTe) {
    hlTrims.push({ raw: subRaw, a0: 0, b0: subRaw.length - 1, cas, subs, ov, ts: effTs, te: effTe });
  }
}

export function highlightTimelineRange(key, tiRange, opts = {}) {
  const wantWave = !!(opts && opts.wave);
  const strictHide = opts && opts.strictHide !== undefined ? !!opts.strictHide : true;
  const keepHiddenPills = !!(opts && opts.keepHiddenPills);
  const keepDim = !!(opts && opts.keepDim);
  const fromSchedule = !!(opts && opts.fromSchedule);
  const clearReq = !Array.isArray(tiRange) || tiRange.length < 2;
  if (clearReq) {
    if (key != null && _hlState && _hlState.key !== key) return;
    stopRouteWave();
    const mkCleared = !fromSchedule ? clearRangeMarkerEmphasis() : false;
    const hadHl = !!(_hlGrp || _hlState || _dimMode !== 'none');
    if (_hlGrp && S.lyrRoute && S.lyrRoute.hasLayer(_hlGrp)) {
      S.lyrRoute.removeLayer(_hlGrp);
    }
    _hlGrp = null;
    _hlTrims = [];
    _hlState = null;
    if (!_scrubState && !keepDim) {
      applyRouteDim('none', true);
    }
    const pillsChanged = !_scrubState && !keepHiddenPills ? setForcedRoutePills(null, null, null) : false;
    if (hadHl && !keepDim) flushStaticCanvas();
    if (pillsChanged || mkCleared) schedDeclutter(0);
    return;
  }

  if (!_activeRouteCtx || !S.map || !S.lyrRoute || !S.rdStatic) return;
  if (key != null && _activeRouteCtx.key !== key) return;

  if (!fromSchedule && _schState) {
    clearScheduleHighlight({ silent: true });
  }

  const rawA = Math.trunc(Number(tiRange[0]));
  const rawB = Math.trunc(Number(tiRange[1]));
  if (!Number.isFinite(rawA) || !Number.isFinite(rawB)) return;
  const startIdx = Math.min(rawA, rawB);
  const endIdx = Math.max(rawA, rawB);

  if (
    _hlState &&
    _hlState.key === _activeRouteCtx.key &&
    _hlState.range[0] === startIdx &&
    _hlState.range[1] === endIdx
  ) {
    let needDc = false;
    if (wantWave && !_scrubState) {
      startRouteWave(S.map, _activeRouteCtx.plan, [startIdx, endIdx]);
      _hlState.wave = true;
    } else if (!wantWave && _hlState.wave) {
      stopRouteWave();
      _hlState.wave = false;
    }
    if (strictHide && !_hlState.strictHide) {
      _hlState.strictHide = true;
      if (setForcedRoutePills(_hlState.hlRefs, _hlState.hideRefs, _hlState.rangeInfo, { strictHide: true })) {
        needDc = true;
      }
    }
    if (!fromSchedule && !_schState && !_rangeMkState) {
      const stepsNow = (_activeRouteCtx.plan && _activeRouteCtx.plan.steps) || [];
      if (applyRangeMarkerEmphasis(stepsNow, startIdx, endIdx)) needDc = true;
    }
    if (needDc) schedDeclutter(0);
    return;
  }

  // If full-day scrub (scopeTi == null) is actively painting, only surface pills without drawing _hlGrp on top
  if (_scrubState && !_scrubState.scopeTi && _scrubState.key === _activeRouteCtx.key) {
    const steps = (_activeRouteCtx.plan && _activeRouteCtx.plan.steps) || [];
    const rangeInfo = classifyRangePillRefs(steps, startIdx, endIdx);
    if (setForcedRoutePills(rangeInfo.hlRefs, rangeInfo.hideRefs, rangeInfo, { strictHide })) schedDeclutter(0);
    return;
  }

  // Finish & commit any in-flight route drawing animation before applying Canvas highlight
  finishRouteAnim();
  if (!S.lyrRoute.hasLayer(_activeRouteCtx.routeGrp)) {
    _activeRouteCtx.routeGrp.addTo(S.lyrRoute);
    retrimRoutes(true);
  }

  stopRouteWave();
  if (_hlGrp && S.lyrRoute.hasLayer(_hlGrp)) {
    S.lyrRoute.removeLayer(_hlGrp);
  }
  _hlGrp = null;
  _hlTrims = [];

  const zoom = S.map.getZoom();
  const rOpt = { renderer: S.rdStatic };
  const hlCas = [];
  const hlFg = [];
  const hlOv = [];
  const seenSpans = new Set();

  const steps = (_activeRouteCtx.plan && _activeRouteCtx.plan.steps) || [];
  const rangeInfo = classifyRangePillRefs(steps, startIdx, endIdx);
  const { hlRefs, hideRefs } = rangeInfo;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.stepIdx < startIdx || s.stepIdx > endIdx) continue;
    const spanKey = `${s.refType}:${s.refIdx}:${s.lo}:${s.hi}`;
    if (seenSpans.has(spanKey)) continue;
    seenSpans.add(spanKey);
    buildHighlightPolylines(s, zoom, rOpt, hlCas, hlFg, hlOv, _hlTrims);
  }

  _hlGrp = stageRouteGroup(hlCas, hlFg, hlOv);
  _hlGrp.addTo(S.lyrRoute);
  _hlState = { key: _activeRouteCtx.key, range: [startIdx, endIdx], hlRefs, hideRefs, rangeInfo, strictHide, wave: wantWave };

  const targetMode = _scrubState && _scrubState.scopeTi ? 'scrub-zoom' : 'hl';
  applyRouteDim(targetMode, true);
  flushStaticCanvas();
  if (wantWave && !_scrubState) {
    startRouteWave(S.map, _activeRouteCtx.plan, [startIdx, endIdx]);
  }
  let needDc = setForcedRoutePills(hlRefs, hideRefs, rangeInfo, { strictHide });
  if (!fromSchedule && !_schState) {
    if (applyRangeMarkerEmphasis(steps, startIdx, endIdx)) needDc = true;
  }
  if (needDc) schedDeclutter(0);
}

export function setRouteScrub(key, opts) {
  if (!opts || !_activeRouteCtx || !S.map || !S.lyrRoute || !S.rdStatic) return;
  if (key != null && _activeRouteCtx.key !== key) return;

  const stepIdx = Math.trunc(Number(opts.stepIdx));
  if (!Number.isFinite(stepIdx)) return;
  const stepFrac = Math.max(0, Math.min(1, Number.isFinite(opts.stepFrac) ? opts.stepFrac : 0));
  let scopeTi = null;
  if (Array.isArray(opts.scopeTi) && opts.scopeTi.length >= 2) {
    const a = Math.trunc(Number(opts.scopeTi[0]));
    const b = Math.trunc(Number(opts.scopeTi[1]));
    if (Number.isFinite(a) && Number.isFinite(b)) {
      scopeTi = [Math.min(a, b), Math.max(a, b)];
    }
  }

  // Pause wave & commit any in-flight entry animation before scrubbing
  stopRouteWave();
  finishRouteAnim();
  if (!S.lyrRoute.hasLayer(_activeRouteCtx.routeGrp)) {
    _activeRouteCtx.routeGrp.addTo(S.lyrRoute);
    retrimRoutes(true);
  }

  _scrubState = { key: _activeRouteCtx.key, scopeTi, stepIdx, stepFrac };

  let dimChanged = false;
  let pillsChanged = false;
  if (scopeTi) {
    if (
      !_hlState ||
      _hlState.key !== _activeRouteCtx.key ||
      _hlState.range[0] !== scopeTi[0] ||
      _hlState.range[1] !== scopeTi[1]
    ) {
      highlightTimelineRange(_activeRouteCtx.key, scopeTi);
    }
    dimChanged = applyRouteDim('scrub-zoom');
  } else {
    if (_hlGrp && S.lyrRoute.hasLayer(_hlGrp)) {
      S.lyrRoute.removeLayer(_hlGrp);
      _hlGrp = null;
      _hlTrims = [];
      _hlState = null;
      dimChanged = true;
    }
    if (applyRouteDim('scrub-full')) dimChanged = true;
    const steps = (_activeRouteCtx.plan && _activeRouteCtx.plan.steps) || [];
    const activeStep = steps.find(s => s.stepIdx === stepIdx);
    const activeRangeInfo = activeStep ? classifyRangePillRefs([activeStep], stepIdx, stepIdx) : null;
    pillsChanged = setForcedRoutePills(
      activeRangeInfo ? activeRangeInfo.hlRefs : null,
      activeRangeInfo ? activeRangeInfo.hideRefs : null,
      activeRangeInfo
    );
  }

  if (dimChanged) flushStaticCanvas();
  if (pillsChanged) schedDeclutter(0);

  renderRouteScrub(S.map, _activeRouteCtx.plan, { scopeTi, stepIdx, stepFrac });
}

export function clearRouteScrub() {
  clearRouteScrubCanvas();
  if (!_scrubState) return;
  _scrubState = null;

  let dimChanged = false;
  let pillsChanged = false;
  if (_hlState && _activeRouteCtx && _hlState.key === _activeRouteCtx.key && _hlGrp) {
    dimChanged = applyRouteDim('hl', true);
    pillsChanged = setForcedRoutePills(
      _hlState.hlRefs || null,
      _hlState.hideRefs || null,
      _hlState.rangeInfo || null,
      { strictHide: !!_hlState.strictHide }
    );
    const schMatchesHl = Boolean(
      _schState &&
        _schState.routeHl &&
        _schState.legTi &&
        _schState.wave &&
        _schState.key === _activeRouteCtx.key &&
        _hlState.range[0] === _schState.legTi[0] &&
        _hlState.range[1] === _schState.legTi[1]
    );
    if (schMatchesHl || _hlState.wave) {
      startRouteWave(S.map, _activeRouteCtx.plan, _hlState.range);
    }
  } else if (_schState && _schState.routeHl && _schState.legTi && _activeRouteCtx && _schState.key === _activeRouteCtx.key) {
    highlightTimelineRange(_schState.key, _schState.legTi, { wave: _schState.wave !== false, fromSchedule: true });
    return;
  } else if (_schState && _schState.routeDimmed && _activeRouteCtx && _schState.key === _activeRouteCtx.key) {
    dimChanged = applyRouteDim('hl', true);
    pillsChanged = setForcedRoutePills(null, null, null, { strictHide: !!_schState.pillsStrictHidden });
  } else {
    dimChanged = applyRouteDim('none', true);
    pillsChanged = setForcedRoutePills(null, null);
  }
  if (dimChanged) flushStaticCanvas();
  if (pillsChanged) schedDeclutter(0);
}

export function focusTimelineRange(key, tiRange) {
  if (!S.map || !_activeRouteCtx || !Array.isArray(tiRange) || tiRange.length < 2) return;
  if (key != null && _activeRouteCtx.key !== key) return;
  if (WIDE() && S.POPLL && !_suppressFlyForPop) hidePop();

  const rawA = Math.trunc(Number(tiRange[0]));
  const rawB = Math.trunc(Number(tiRange[1]));
  if (!Number.isFinite(rawA) || !Number.isFinite(rawB)) return;
  const startIdx = Math.min(rawA, rawB);
  const endIdx = Math.max(rawA, rawB);

  finishRouteAnim();

  const pts = [];
  const steps = (_activeRouteCtx.plan && _activeRouteCtx.plan.steps) || [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.stepIdx < startIdx || s.stepIdx > endIdx || !Array.isArray(s.raw)) continue;
    for (let k = s.lo; k <= s.hi && k < s.raw.length; k++) {
      pts.push(s.raw[k]);
    }
  }
  if (!pts.length) return;
  const bb = L.latLngBounds(pts);
  if (!bb.isValid()) return;

  layout();
  const o = {
    paddingTopLeft: [(S.SW ? 36 : 44) + S.SW, S.topH + 38],
    paddingBottomRight: [36, S.cardsH + 32],
    maxZoom: 16
  };
  glideMap(S.map, { bb, o, maxZoom: 16 }, { anim: true });
}

export function restoreViewBounds(key) {
  if (!S.map) return;
  if (key != null && _activeRouteCtx && _activeRouteCtx.key !== key) return;
  if (WIDE() && S.POPLL && !_suppressFlyForPop) hidePop();
  const targetKey = key != null ? key : _activeRouteCtx && _activeRouteCtx.key;
  let saved = targetKey ? _viewBoundsByKey.get(targetKey) : null;

  if (!saved && _activeRouteCtx && _activeRouteCtx.plan && _activeRouteCtx.plan.steps) {
    const pts = [];
    for (const s of _activeRouteCtx.plan.steps) {
      if (Array.isArray(s.raw)) {
        for (let k = s.lo; k <= s.hi && k < s.raw.length; k++) pts.push(s.raw[k]);
      }
    }
    if (pts.length) saved = { bb: L.latLngBounds(pts), mz: S.DAY ? 15 : 14 };
  }
  if (!saved || !saved.bb || !saved.bb.isValid()) return;

  layout();
  const o = {
    paddingTopLeft: [(S.SW ? 28 : 44) + S.SW, S.topH + 30],
    paddingBottomRight: [28, S.cardsH + 20],
    maxZoom: saved.mz
  };
  glideMap(S.map, { bb: saved.bb, o, maxZoom: saved.mz }, { anim: true });
}

function paintBaseLayers() {
  const map = S.map;
  if (!map) return;
  const d = DARK();
  map.getContainer().style.background = d ? '#1b2024' : '#dde2e5';
  if (!_baseLayers) return;
  _baseLayers.Ld.forEach(p =>
    p.setStyle({ color: d ? '#3d3835' : '#c9c5c4', fillColor: d ? '#262220' : '#f3f2f2' })
  );
  _baseLayers.Lk.forEach(p => p.setStyle({ fillColor: d ? '#1b2024' : '#dde2e5' }));
  _baseLayers.Rv.forEach(p => p.setStyle({ color: d ? '#2a3439' : '#c3ccd2' }));
}

async function ensureBasemapBuilt() {
  if (_baseGrp || _baseLoading) return;
  _baseLoading = true;
  try {
    const BM = await ensureBasemap();
    const map = S.map;
    if (!BM || !map) return;
    if (!map.getPane('base')) {
      map.createPane('base');
      map.getPane('base').style.zIndex = 150;
    }
    const rd = L.canvas({ pane: 'base', padding: 0.1 });
    const o = { pane: 'base', renderer: rd, interactive: false };
    _baseGrp = L.layerGroup();
    const Ld = (BM.land || []).map(p => L.polygon(p, { ...o, weight: 1, fillOpacity: 1 }).addTo(_baseGrp));
    const Lk = (BM.lakes || []).map(p => L.polygon(p, { ...o, stroke: false, fillOpacity: 1 }).addTo(_baseGrp));
    const Rv = (BM.rivers || []).map(([l, r]) =>
      L.polyline(l, { ...o, weight: r <= 5 ? 2 : 1.3 }).addTo(_baseGrp)
    );
    _baseLayers = { Ld, Lk, Rv };
    paintBaseLayers();
    if (_baseWantVis && !map.hasLayer(_baseGrp)) _baseGrp.addTo(map);
  } catch (e) {
    // Offline basemap unavailable — silent fallback to container background
  } finally {
    _baseLoading = false;
  }
}

function setBaseVis(on) {
  _baseWantVis = !!on;
  const map = S.map;
  if (!map) return;
  if (on) {
    if (_baseGrp) {
      if (!map.hasLayer(_baseGrp)) _baseGrp.addTo(map);
    } else {
      ensureBasemapBuilt();
    }
  } else if (_baseGrp && map.hasLayer(_baseGrp)) {
    map.removeLayer(_baseGrp);
  }
}

export function initMap() {
  patchLeaflet();
  const map = L.map('map', {
    zoomControl: false,
    zoomSnap: 0.5,
    zoomDelta: 0.5,
    zoomAnimationThreshold: 12,
    wheelPxPerZoomLevel: 100,
    wheelDebounceTime: 60
  }).setView([47.4, 11.2], 5.5);

  S.map = map;
  S.rdStatic = L.canvas({ padding: 0.25 });
  S.paintBase = paintBaseLayers;
  S.setBaseVis = setBaseVis;
  S.actions.hidePopInstant = () => hidePop({ instant: true });

  paintBaseLayers();

  try {
    map.attributionControl && map.attributionControl.setPrefix(false);
  } catch (e) {}

  // Tile providers with automatic fallback & lazy offline vector basemap
  const P = [
    ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }, 'osm'],
    ['https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', { subdomains: 'abc', attribution: '© OSM France', maxZoom: 19 }, 'osmfr'],
    ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', { attribution: '© Esri Topo', maxZoom: 18 }, 'etopo']
  ];
  let k = 0;
  let tl = null;
  let wd = null;

  const use = i => {
    clearTimeout(wd);
    if (tl) map.removeLayer(tl);
    k = i;
    const q = P[i];
    if (!q) return;
    document.documentElement.classList.toggle('inv-tiles', DARK());
    let err = 0;
    let ok = 0;
    const curTl = L.tileLayer(q[0], {
      ...q[1],
      crossOrigin: 'anonymous',
      keepBuffer: 2,
      updateWhenIdle: true,
      updateWhenZooming: false,
      errorTileUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='
    });
    tl = curTl;
    _tileLayer = curTl;
    curTl
      .on('tileload', e => {
        if (tl !== curTl) return;
        const src = e && e.tile && (e.tile.getAttribute('src') || e.tile.src || '');
        if (/^data:/i.test(src)) return;
        ok++;
        clearTimeout(wd);
        if (ok >= 4) setBaseVis(false);
      })
      .on('load', () => {
        if (tl !== curTl) return;
        if (ok > 0) {
          setBaseVis(false);
        } else if (err > 0) {
          if (k < P.length - 1 && navigator.onLine) use(k + 1);
          else setBaseVis(true);
        }
      })
      .on('tileerror', () => {
        if (tl !== curTl) return;
        err++;
        if (err >= 3 && err > ok * 2) {
          if (k < P.length - 1 && navigator.onLine !== false) use(k + 1);
          else if (ok === 0) setBaseVis(true);
        }
      });
    curTl.addTo(map);
    wd = setTimeout(() => {
      if (tl !== curTl) return;
      if (ok === 0) {
        if (k < P.length - 1 && navigator.onLine) use(k + 1);
        else setBaseVis(true);
      }
    }, 6500);
  };

  S.setTiles = () => {
    document.documentElement.classList.toggle('inv-tiles', DARK());
    if (!tl) use(0);
  };
  S.curTile = () => {
    const q = P[k] || P[0];
    return { url: q[0], st: q[2], sd: (q[1] && q[1].subdomains) || 'abc' };
  };

  if (navigator.onLine === false) setBaseVis(true);
  S.setTiles();

  S.lyrRoute = L.layerGroup().addTo(map);
  S.lyrSights = L.layerGroup().addTo(map);
  S.lyrBases = L.layerGroup().addTo(map);
  S.lyrView = L.layerGroup();

  const zIco = () => {
    const c = map.getContainer();
    const z = map.getZoom();
    const on12 = z >= ZI;
    const on13 = z >= 13;
    const on14 = z >= 14;
    if (c.classList.contains('zi') !== on12) c.classList.toggle('zi', on12);
    if (c.classList.contains('z13') !== on13) c.classList.toggle('z13', on13);
    if (c.classList.contains('z14') !== on14) c.classList.toggle('z14', on14);
  };

  let movingTimer = null;
  const startMoving = () => {
    clearTimeout(movingTimer);
    movingTimer = null;
    cancelDeclutter();
    if (!document.body.classList.contains('map-moving')) {
      document.body.classList.add('map-moving');
    }
  };
  const endMoving = () => {
    clearTimeout(movingTimer);
    movingTimer = setTimeout(() => {
      movingTimer = null;
      if (!_popBlooming) document.body.classList.remove('map-moving');
    }, 100);
  };

  map.on('zoomstart movestart', startMoving);
  map.on('zoomstart', () => {
    if (!map._tripFlightActive && WIDE() && S.POPLL && !_popZoomAnim && !_popEdgeArmed) {
      const popEl = $('#pop');
      if (popEl && popEl.classList.contains('on') && popEl.style.visibility !== 'hidden') {
        armDesktopPopEdge();
      }
    }
  });
  map.on('zoomend moveend', endMoving);
  map.on('zoomend', () => {
    retrimRoutes();
    zIco();
    if (WIDE() && S.POPLL) schedPlacePop();
  });
  map.on('moveend', () => {
    if (_popZoomAnim && !map._tripFlightActive) {
      _popZoomAnim = false;
      if (WIDE() && S.POPLL) placePop();
    } else if (WIDE() && S.POPLL && _popEdgeArmed && !map._tripFlightActive) {
      schedPlacePop();
    }
    if (!_popBlooming) schedDeclutter(40);
  });
  map.on('move zoom', schedPlacePop);
  map.on('dragstart', () => {
    cancelTripFlight();
    if (WIDE() && S.POPLL && !_popZoomAnim && !_popEdgeArmed) {
      const popEl = $('#pop');
      if (popEl && popEl.classList.contains('on') && popEl.style.visibility !== 'hidden') {
        armDesktopPopEdge();
      }
    }
  });
  map.on('click', () => {
    const popEl = $('#pop');
    const popWasOpen = !!(popEl && popEl.classList.contains('on'));
    closePop();
    if (!popWasOpen && _schState) {
      clearScheduleHighlight({ reason: 'map-click' });
    }
  });
  const mc = map.getContainer && map.getContainer();
  if (mc) {
    const cancelOnInput = () => {
      if (map._tripFlightActive) cancelTripFlight();
    };
    mc.addEventListener('mousedown', cancelOnInput, { passive: true });
    mc.addEventListener('touchstart', cancelOnInput, { passive: true });
    mc.addEventListener('wheel', cancelOnInput, { passive: true });
  }
  zIco();

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready
      .then(() => {
        map.eachLayer(l => {
          if (l instanceof L.Tooltip) {
            l._w = 0;
            l._h = 0;
            if (l._map) l._updatePosition();
          }
        });
        schedDeclutter(0);
      })
      .catch(() => {});
  }
  return map;
}

// Layout measurement helpers
export function eqH() {
  const c = $('#cards');
  if (!c) return;
  if (_lastEqKey || c.style.getPropertyValue('--eqH')) {
    c.style.removeProperty('--eqH');
    _lastEqKey = '';
  }
}

export function curCardH(opts = {}) {
  const c = $('#cards');
  if (!c) return 0;
  if (!WIDE() && document.body.classList.contains('pop-open')) {
    const pop = $('#pop');
    if (pop && pop.classList.contains('on')) {
      const ph = Math.round(
        (opts && opts.popH > 0 ? opts.popH : 0) || pop.getBoundingClientRect().height || _popH || 0
      );
      if (ph > 0) {
        const overhang = S.DAY || S.LEGM ? 58 : 36;
        return ph + overhang + 16;
      }
    }
  }
  try {
    const el =
      S.DAY || S.LEGM
        ? c.querySelector(':scope > .dm-day-front') || c.firstElementChild
        : c.querySelector(':scope > .card2.dm-front') ||
          c.querySelector(':scope > .card2.cur') ||
          c.firstElementChild;
    if (!el) return c.offsetHeight;
    const cs = getComputedStyle(c);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const baseGap = padY > 0 ? padY : 20;
    let tabDockH = !WIDE() && S._mobTabDockH > 0 ? S._mobTabDockH : 0;
    if (!tabDockH && !WIDE()) {
      const dock = $('#catDock');
      if (dock && !dock.hidden && getComputedStyle(dock).display !== 'none') {
        const dr = dock.getBoundingClientRect();
        if (dr.height > 0) tabDockH = Math.ceil(dr.height) + 4;
      }
    }
    const cardH =
      opts && opts.fromPopClose && S._frontCardH > 0
        ? Math.max(el.offsetHeight, S._frontCardH)
        : el.offsetHeight;
    return cardH + baseGap + tabDockH;
  } catch (e) {
    return c.offsetHeight;
  }
}

export function layout(opts = {}) {
  const w = WIDE();
  if (opts && opts.fromPopSwap && !w && _lastTopH != null && _mcRect) {
    const cardsH = curCardH(opts);
    S.cardsH = cardsH;
    if (_lastCardsH !== cardsH) {
      _lastCardsH = cardsH;
      document.documentElement.style.setProperty('--cardsH', cardsH + 'px');
    }
    return;
  }
  eqH();
  const topEl = $('#top');
  const oh = topEl ? topEl.offsetHeight : 0;
  const swPx = w
    ? (topEl && topEl.offsetWidth) ||
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sw')) ||
      400
    : 0;
  S.SW = w ? swPx + 20 : 0;
  if (!oh) return;
  const th = oh + 10;
  const cardsH = w ? 0 : curCardH(opts);
  const mcRect = S.map ? S.map.getContainer().getBoundingClientRect() : null;

  S.topH = w ? 0 : th;
  S.cardsH = cardsH;
  if (mcRect) _mcRect = mcRect;
  if (_lastTopH !== th) {
    _lastTopH = th;
    document.documentElement.style.setProperty('--topH', th + 'px');
    document.documentElement.style.setProperty('--topInnerH', oh + 'px');
  }
  if (_lastCardsH !== cardsH) {
    _lastCardsH = cardsH;
    document.documentElement.style.setProperty('--cardsH', cardsH + 'px');
  }
  if (!opts || !opts.fromStack) {
    S.actions.syncCardStack && S.actions.syncCardStack({ fromLayout: true });
  }
}

function glideMap(map, target, { anim = true, onDone = null } = {}) {
  if (!map || !target) return;
  const hasBb = !!(target.bb && target.bb.isValid && target.bb.isValid());
  if (!hasBb && !target.center) return;

  const maxZ = target.maxZoom || (target.o && target.o.maxZoom) || 14;
  const o = target.o || {
    paddingTopLeft: [(S.SW ? 28 : 44) + S.SW, S.topH + 30],
    paddingBottomRight: [28, S.cardsH + 20],
    maxZoom: maxZ
  };
  const snapTarget = () => {
    if (hasBb) map.fitBounds(target.bb, { ...o, animate: false });
    else map.setView(dstCenter, dstZoom, { animate: false });
  };

  let dstCenter;
  let dstZoom;
  if (hasBb) {
    const cz =
      typeof map._getBoundsCenterZoom === 'function'
        ? map._getBoundsCenterZoom(target.bb, o)
        : { center: target.bb.getCenter(), zoom: Math.min(maxZ, map.getBoundsZoom(target.bb, false)) };
    dstCenter = L.latLng(cz.center);
    dstZoom = Math.min(maxZ, cz.zoom);
  } else {
    dstCenter = L.latLng(target.center);
    dstZoom = target.zoom != null ? target.zoom : map.getZoom();
  }
  dstZoom = Math.max(3, Math.min(18, dstZoom));

  stopMapAnim(map);

  if (!anim || RM() || typeof map._move !== 'function' || typeof map._moveStart !== 'function') {
    snapTarget();
    if (typeof onDone === 'function') onDone();
    return;
  }

  const curCenter = map.getCenter();
  const curZoom = map.getZoom();
  const p0 = map.project(curCenter, curZoom);
  const p1 = map.project(dstCenter, curZoom);
  const dp = p1.subtract(p0);
  const u1 = p1.distanceTo(p0);
  const dz = Math.abs(dstZoom - curZoom);

  // Already at target — settle without redundant animation
  if (u1 < 0.5 && dz < 1e-4) {
    snapTarget();
    if (typeof onDone === 'function') onDone();
    return;
  }

  const ms = map.getSize();
  const visW = Math.max(240, ms.x - (S.SW || 0));
  const visH = Math.max(240, ms.y - (S.topH || 0) - (S.cardsH || 0));
  const w0 = Math.max(visW, visH);
  const w1 = w0 * Math.pow(2, curZoom - dstZoom);

  // Choose continuous curve: short linear hop vs pure vertical zoom vs Van Wijk & Nuij (2003) parabolic straight-line
  const isShortHop = u1 < 0.25 * Math.min(visW, visH) && dz < 1.5;
  let durMs = 420;
  let samplePose = null;
  let apexCenter = null;
  let apexZoom = Math.min(curZoom, dstZoom);

  if (isShortHop) {
    durMs = 420;
    samplePose = t => {
      const k = 1 - Math.pow(1 - t, 3);
      const pt = p0.add(dp.multiplyBy(k));
      return {
        c: map.unproject(pt, curZoom),
        z: Math.max(3, Math.min(18, curZoom + (dstZoom - curZoom) * k))
      };
    };
  } else if (u1 < 1e-3) {
    durMs = Math.max(680, Math.min(1100, Math.round(520 + dz * 95)));
    samplePose = t => {
      const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      return {
        c: dstCenter,
        z: Math.max(3, Math.min(18, curZoom + (dstZoom - curZoom) * k))
      };
    };
  } else {
    const rho = 1.42;
    const rho2 = rho * rho;
    const rho4 = rho2 * rho2;
    const b0 = (w1 * w1 - w0 * w0 + rho4 * u1 * u1) / (2 * w0 * rho2 * u1);
    const b1 = (w1 * w1 - w0 * w0 - rho4 * u1 * u1) / (2 * w1 * rho2 * u1);
    const r0 = -Math.asinh(b0);
    const r1 = -Math.asinh(b1);
    const Sdist = (r1 - r0) / rho;

    if (!Number.isFinite(Sdist) || Sdist <= 1e-6) {
      durMs = 680;
      samplePose = t => {
        const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const pt = p0.add(dp.multiplyBy(k));
        return {
          c: map.unproject(pt, curZoom),
          z: Math.max(3, Math.min(18, curZoom + (dstZoom - curZoom) * k))
        };
      };
    } else {
      const coshR0 = Math.cosh(r0);
      const sinhR0 = Math.sinh(r0);
      durMs = Math.max(680, Math.min(1380, Math.round(480 + Sdist * 200)));

      const sApex = Math.max(0, Math.min(Sdist, -r0 / rho));
      const wApex = (w0 * coshR0) / Math.cosh(r0 + rho * sApex);
      apexZoom = Math.max(3, Math.min(18, curZoom + Math.log2(w0 / wApex)));
      const uApex = (w0 / rho2) * (coshR0 * Math.tanh(r0 + rho * sApex) - sinhR0);
      const apexFrac = Math.max(0, Math.min(1, uApex / u1));
      apexCenter = map.unproject(p0.add(dp.multiplyBy(apexFrac)), curZoom);

      samplePose = t => {
        const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const s = k * Sdist;
        const arg = r0 + rho * s;
        const w = (w0 * coshR0) / Math.cosh(arg);
        const u = (w0 / rho2) * (coshR0 * Math.tanh(arg) - sinhR0);
        const frac = Math.max(0, Math.min(1, u / u1));
        const pt = p0.add(dp.multiplyBy(frac));
        return {
          c: map.unproject(pt, curZoom),
          z: Math.max(3, Math.min(18, curZoom + Math.log2(w0 / w)))
        };
      };
    }
  }

  const seq = ++_tripFlightSeq;
  let rafId = 0;

  _tripFlightCleanup = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  map._tripFlightActive = true;
  map._moveStart(true, false);

  // Pre-warm apex overview tile level underneath current tiles so the flight corridor never shows grey voids
  const apexTileZ = Math.round(apexZoom);
  const curTileZ = Math.round(curZoom);
  if (
    apexCenter &&
    apexTileZ < curTileZ &&
    _tileLayer &&
    typeof _tileLayer._setView === 'function' &&
    typeof _tileLayer._setZoomTransforms === 'function'
  ) {
    try {
      map._zoom = apexZoom;
      _tileLayer._setView(apexCenter, apexTileZ, true, false);
    } catch (e) {
    } finally {
      map._zoom = curZoom;
      try {
        const lv = _tileLayer._levels && _tileLayer._levels[apexTileZ];
        if (lv && lv.el) lv.el.style.zIndex = '0';
        _tileLayer._setZoomTransforms(curCenter, curZoom);
      } catch (e) {}
    }
  }

  const t0 = performance.now();
  const step = now => {
    rafId = 0;
    if (seq !== _tripFlightSeq) return;
    const elapsed = Math.max(0, now - t0);
    const t = Math.min(1, elapsed / durMs);

    if (t < 1) {
      const pose = samplePose(t);
      map._move(pose.c, pose.z, { pinch: true });
      rafId = requestAnimationFrame(step);
      return;
    }

    _tripFlightCleanup = null;
    map._move(dstCenter, dstZoom, { pinch: true });
    try {
      if (_tileLayer && typeof _tileLayer._setView === 'function') {
        _tileLayer._setView(dstCenter, dstZoom, false, false);
      }
    } catch (e) {}
    map._tripFlightActive = false;
    map._moveEnd(true);
    map.fire('flightend');
    if (typeof onDone === 'function') onDone();
    if (!_popBlooming) schedDeclutter(40);
  };

  rafId = requestAnimationFrame(step);
}

export function fly(bb, mz, anim) {
  const map = S.map;
  if (!map || !bb || !bb.isValid()) return;
  if (WIDE() && S.POPLL && !_suppressFlyForPop) hidePop();
  if (!_suppressFlyForPop && _activeRouteCtx && _activeRouteCtx.key) {
    _viewBoundsByKey.set(_activeRouteCtx.key, {
      bb: L.latLngBounds(bb.getSouthWest(), bb.getNorthEast()),
      mz
    });
  }
  layout();
  const maxZ = mz || 14;
  const o = {
    paddingTopLeft: [(S.SW ? 28 : 44) + S.SW, S.topH + 30],
    paddingBottomRight: [28, S.cardsH + 20],
    maxZoom: maxZ
  };
  if (_suppressFlyForPop) {
    const cz =
      typeof map._getBoundsCenterZoom === 'function'
        ? map._getBoundsCenterZoom(bb, o)
        : { center: bb.getCenter(), zoom: Math.min(maxZ, map.getBoundsZoom(bb, false)) };
    _pendingPrev = { c: cz.center, z: cz.zoom };
    return;
  }
  glideMap(map, { bb, o, maxZoom: maxZ }, { anim: !!anim });
}

export function flyTrip(bb, mz, anim = true) {
  if (WIDE() && S.POPLL && !_suppressFlyForPop) hidePop();
  fly(bb, mz, anim);
}

// Viewpoints layer
export function vpItemsForView() {
  const VP = D.VIEWPOINTS;
  if (!VP) return [];
  const vpDay = S.DAY || _schPreviewDay;
  if (vpDay) return (VP[vpDay] || []).map(v => ({ v, d: vpDay, ids: [v.id] }));
  if (S.cur > 0 && S.LEG) {
    const b = D.B[S.cur - 1];
    const dk = b && b.days[0] && b.days[0].d;
    return (VP[dk] || []).map(v => ({ v, d: dk, ids: [v.id] }));
  }
  const raw = [];
  if (S.cur > 0) {
    const b = D.B[S.cur - 1];
    if (b) b.days.forEach(dy => (VP[dy.d] || []).forEach(v => raw.push({ v, d: dy.d })));
  } else {
    Object.entries(VP).forEach(([d, a]) => (a || []).forEach(v => raw.push({ v, d })));
  }
  const out = [];
  raw.forEach(x => {
    const dup = out.find(o => hv(o.v.ll, x.v.ll) < 0.15);
    if (dup) {
      dup.ids.push(x.v.id);
      if (x.v.t === 'quick' && dup.v.t !== 'quick') dup.v = x.v;
    } else {
      out.push({ v: x.v, d: x.d, ids: [x.v.id] });
    }
  });
  return out;
}

export function renderViewpoints() {
  if (!S.lyrView || !S.map) return;
  S.lyrView.clearLayers();
  if (!S.VP_ON) return;
  if (!S.map.hasLayer(S.lyrView)) S.lyrView.addTo(S.map);
  const vpDay = S.DAY || _schPreviewDay;
  const isMini = !vpDay && S.cur === 0;
  const filterCtry = isMini && !isSingleBase() && S.OV_CTRY ? S.OV_CTRY : null;
  vpItemsForView().forEach(({ v, d, ids }) => {
    const cc =
      v.cc ||
      (vpDay
        ? ctB(D.DAYPLAN[vpDay].b)
        : S.cur > 0
          ? ctB(Math.min(S.cur - 1, Math.max(0, D.B.length - 1)))
          : d && D.DAYPLAN && D.DAYPLAN[d]
            ? ctB(D.DAYPLAN[d].b)
            : (S.TRIP && S.TRIP.cc) || 'it');
    if (filterCtry && cc !== filterCtry) return;
    const cls = 'vp mk-vf ' + (v.t === 'quick' ? 'quick' : 'opt') + (isMini ? ' mini' : '');
    const sz = isMini ? 22 : 26;
    const html = `<div class="${cls}" data-vp="${ids.join(',')}" style="--cc:var(--c-${cc})" title="${esc(v.n)}">${svgI('vf', 'vfh')}${svgI('vf', 'vfi')}${svgI('cam', 'dnh')}${svgI('cam', 'dni')}</div>`;
    const m = L.marker(v.ll, {
      icon: L.divIcon({ className: '', html, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] }),
      zIndexOffset: isMini ? 350 : v.t === 'quick' ? 480 : 440
    }).addTo(S.lyrView);
    tagMarkerNames(m, [v.n, v.en]);
    m.on('click', e => {
      L.DomEvent.stop(e);
      showPop({ vp: 1, v, d, ll: v.ll, n: v.n });
    });
  });
}

export function syncVpBtn(render = true) {
  const b = $('#vpBtn');
  if (b) {
    b.classList.toggle('on', S.VP_ON);
    b.setAttribute('aria-pressed', String(S.VP_ON));
    b.title = S.VP_ON ? 'Скрыть фототочки на карте' : 'Показать фототочки на карте';
  }
  if (S.VP_ON) {
    if (S.map && S.lyrView && !S.map.hasLayer(S.lyrView)) S.lyrView.addTo(S.map);
  } else {
    if (S.map && S.lyrView && S.map.hasLayer(S.lyrView)) S.map.removeLayer(S.lyrView);
    const p = $('#pop');
    if (p && p.dataset.vp === '1') hidePop();
  }
  if (render) renderViewpoints();
}

export function toggleViewpoints() {
  S.VP_ON = !S.VP_ON;
  lsSet('eurotour_vp_v2', S.VP_ON ? '1' : '0');
  syncVpBtn();
  schedDeclutter(0);
}

export function selVp(id) {
  document.querySelectorAll('.vp.sel').forEach(e => e.classList.remove('sel'));
  if (id) {
    document.querySelectorAll('.vp[data-vp]').forEach(e => {
      if ((e.dataset.vp || '').split(',').includes(id)) e.classList.add('sel');
    });
  }
}

export function selDn(k) {
  document.querySelectorAll('.dn.sel,.xf.sel,.sm.sel').forEach(e => e.classList.remove('sel'));
  selVp(null);
  if (k != null) {
    const e = document.querySelector(`.dn[data-i="${k}"],.xf[data-i="${k}"],.sm[data-i="${k}"]`);
    if (e) e.classList.add('sel');
  }
}

// Unified route segment renderer supporting car, rail, metro, bus & xfer kinds (all L.Canvas)
function addStyledSeg(sg, fallbackCc, { lyrRoute, rOpt, on, hi, past, cls = '', casL, fgL, ovL }) {
  const kind = sg.kind || '';
  const cOpt = S.rdStatic ? { renderer: S.rdStatic } : rOpt;
  if (kind === 'xfer') {
    const pw = hi
      ? L.polyline(sg.p, {
          ...cOpt,
          color: CAS(),
          weight: on ? 6.5 : 4.5,
          opacity: 0.9,
          interactive: false,
          lineJoin: 'round',
          lineCap: 'round'
        })
      : null;
    if (pw && lyrRoute) pw.addTo(lyrRoute);
    const subs =
      hi && !past
        ? segCountrySlices(sg, fallbackCc).map(s => {
            const pl = L.polyline(s.p, {
              ...cOpt,
              color: CC(s.c),
              weight: on ? 3 : 2.2,
              dashArray: '3 6',
              interactive: false,
              lineJoin: 'round',
              lineCap: 'round'
            });
            if (lyrRoute) pl.addTo(lyrRoute);
            return { a: s.a, b: s.b, pl };
          })
        : [
            (() => {
              const pl = L.polyline(sg.p, {
                ...cOpt,
                color: S.GREY,
                weight: on ? 3 : 2,
                dashArray: '3 6',
                opacity: hi ? 0.65 : 0.75,
                interactive: false,
                lineJoin: 'round',
                lineCap: 'round'
              });
              if (lyrRoute) pl.addTo(lyrRoute);
              return { a: 0, b: sg.p.length - 1, pl };
            })()
          ];
    if (pw && casL) casL.push(pw);
    if (fgL) fgL.push(...subs.map(s => s.pl));
    if (on && (sg.ts || sg.te)) {
      S.TRIMS.push({ raw: sg.p, cas: pw, subs, ts: sg.ts ? 11 : 0, te: sg.te ? 11 : 0 });
    }
    return;
  }

  const isRail = kind === 'rail';
  const isMetro = kind === 'metro';
  const isBus = kind === 'bus';
  const casW = on ? (isRail ? 10.5 : isMetro || isBus ? 9.5 : 10) : isRail ? 7.5 : 7;
  const fgW = on ? (isRail ? 5.8 : isMetro ? 4.6 : isBus ? 4.8 : 5.5) : hi ? (isRail ? 4.0 : 3.5) : isRail ? 3.2 : 3;
  const dash = on && isBus ? '12 4' : null;

  const pw = hi
    ? L.polyline(sg.p, {
        ...cOpt,
        color: CAS(),
        weight: casW,
        interactive: false,
        lineJoin: 'round',
        className: cls
      })
    : null;
  if (pw && lyrRoute) pw.addTo(lyrRoute);

  let subs;
  let prs;
  if (hi && !past) {
    subs = segCountrySlices(sg, fallbackCc).map(s => {
      const pl = L.polyline(s.p, {
        ...cOpt,
        color: CC(s.c),
        weight: fgW,
        dashArray: dash,
        interactive: false,
        lineJoin: 'round',
        className: cls
      });
      if (lyrRoute) pl.addTo(lyrRoute);
      return { a: s.a, b: s.b, pl };
    });
    prs = subs.map(s => s.pl);
  } else {
    const pl = L.polyline(sg.p, {
      ...cOpt,
      color: S.GREY,
      weight: fgW,
      dashArray: dash,
      opacity: hi ? 0.6 : 0.75,
      interactive: false,
      lineJoin: 'round',
      className: cls
    });
    if (lyrRoute) pl.addTo(lyrRoute);
    prs = [pl];
    subs = [{ a: 0, b: sg.p.length - 1, pl }];
  }

  let ov = null;
  if (isRail && (on || (hi && !past))) {
    ov = L.polyline(sg.p, {
      ...cOpt,
      color: DARK() ? '#1c1917' : '#fff',
      weight: on ? 3.0 : hi ? 2.0 : 1.5,
      opacity: on ? 0.92 : 0.85,
      dashArray: on ? '8 8' : '6 6',
      interactive: false,
      lineJoin: 'round',
      lineCap: 'butt',
      className: cls
    });
    if (lyrRoute) ov.addTo(lyrRoute);
  } else if (on && isMetro) {
    ov = L.polyline(sg.p, {
      ...cOpt,
      color: DARK() ? '#1c1917' : '#fff',
      weight: 1.5,
      opacity: 0.75,
      dashArray: '4 5',
      interactive: false,
      lineJoin: 'round',
      className: cls
    });
    if (lyrRoute) ov.addTo(lyrRoute);
  }

  if (pw && casL) casL.push(pw);
  if (fgL) fgL.push(...prs);
  if (ov && ovL) ovL.push(ov);
  if (on && (sg.ts || sg.te)) {
    S.TRIMS.push({ raw: sg.p, cas: pw, subs, ov, ts: sg.ts ? 11 : 0, te: sg.te ? 11 : 0 });
  }
}

// Overview / Base / Leg map renderer
export function render(anim = true, opts = null) {
  if (S.DAY) return renderDay(anim);
  const fromPreviewRestore = Boolean(opts && opts.fromPreviewRestore);
  if (!anim && !fromPreviewRestore && _schPreviewDay) {
    return renderDay(false, { dayKey: _schPreviewDay, keepPrevSch: true });
  }
  if (!fromPreviewRestore) {
    _schPreviewDay = null;
    _schBaseSavedView = null;
  }
  const prevHl = !anim ? _hlState : null;
  const prevScrub = !anim ? _scrubState : null;
  clearScheduleHighlight({ silent: fromPreviewRestore, reason: 'render', keepPreview: true });
  stopRouteWave();
  clearProgressiveReveal();
  clearRouteScrubCanvas();
  _scrubState = null;
  clearRouteHighlightState();
  cancelRouteAnim();
  const { lyrRoute, lyrSights, lyrBases, rdStatic } = S;
  hideBgRoutes(S.map);
  lyrRoute.clearLayers();
  lyrSights.clearLayers();
  lyrBases.clearLayers();
  S.BT = [];
  S.TRIMS = [];
  _routePills = [];
  _activeRouteCtx = null;
  _lastTrimZoom = null;

  if (isSingleBase() && D.B.length) {
    const b0 = D.B[0];
    const cc0 = ctB(0);
    const rOpt = { renderer: rdStatic };
    D.DKEYS.forEach(dk => {
      const segs = daySegs(D.DAYR[dk]);
      const past = isPast(dk);
      segs.forEach(sg => {
        addStyledSeg(sg, cc0, { lyrRoute, rOpt, on: false, hi: true, past, cls: '' });
      });
    });
    (D.WALK || []).forEach(w => {
      if (!w.c || w.c.length < 2) return;
      const wcc = w.cc || cc0;
      const isXfer = w.kind === 'xfer';
      const past = isPast(w.d);
      L.polyline(w.c, {
        ...rOpt,
        color: CAS(),
        weight: isXfer ? 5.5 : 5,
        opacity: isXfer ? 0.85 : 0.72,
        interactive: false,
        lineJoin: 'round',
        lineCap: 'round'
      }).addTo(lyrRoute);
      L.polyline(w.c, {
        ...rOpt,
        color: past ? S.GREY : CC(wcc),
        weight: 2.5,
        dashArray: isXfer ? '3 6' : '0.5 6',
        opacity: past ? 0.6 : 0.9,
        interactive: false,
        lineJoin: 'round',
        lineCap: 'round'
      }).addTo(lyrRoute);
    });
    (D.LIFT || []).forEach(lf => {
      const lcc = lf.cc || cc0;
      const isBoat = lf.kind === 'boat';
      const past = isPast(lf.d);
      const col = past ? S.GREY : CC(lcc);
      L.polyline(lf.c, {
        ...rOpt,
        color: CAS(),
        weight: 5.5,
        opacity: 0.82,
        interactive: false,
        lineJoin: 'round',
        lineCap: 'round'
      }).addTo(lyrRoute);
      L.polyline(lf.c, {
        ...rOpt,
        color: col,
        weight: 2.8,
        dashArray: isBoat ? '6 5 2 5' : '6 5',
        opacity: past ? 0.6 : 0.92,
        interactive: false,
        lineJoin: 'round',
        lineCap: 'round'
      }).addTo(lyrRoute);
    });
    b0.all.forEach((s, j) => {
      const ll = [s[1], s[2]];
      const m = L.circleMarker(ll, {
        renderer: rdStatic,
        radius: 5,
        color: CAS(),
        weight: 1.5,
        fillColor: CC(ctP(s, 0)),
        fillOpacity: 1
      }).addTo(lyrSights);
      m.on('click', e => {
        L.DomEvent.stop(e);
        showPop(0, j);
      });
    });
    const hh = 32;
    const mBase = L.marker(b0.ll, {
      icon: L.divIcon({
        className: '',
        html: `<div class="bm on" style="width:${hh}px;height:${hh}px;--cc:var(--c-${cc0})">${svgI('bed', '')}</div>`,
        iconSize: [hh, hh],
        iconAnchor: [hh / 2, hh / 2]
      }),
      zIndexOffset: 2000
    }).addTo(lyrBases);
    const d0 = DIR_MAP[b0.lab] || 'right';
    const o0 =
      d0 === 'left'
        ? [-hh / 2 - BASE_GAP_X, 0]
        : d0 === 'right'
          ? [hh / 2 + BASE_GAP_X, 0]
          : d0 === 'top'
            ? [0, -hh / 2 - BASE_GAP_Y]
            : [0, hh / 2 + BASE_GAP_Y];
    mBase.bindTooltip(String(b0.n).split(' · ')[0], {
      permanent: true,
      direction: d0,
      offset: o0,
      className: 'lb lbase on'
    });
    mBase._isBase = true;
    mBase._baseIdx = 0;
    tagMarkerNames(mBase, ['@0', b0.n, shortN(b0.n), b0.h && b0.h.n]);
    S.BT.push({ m: mBase, d: d0, w: hh, hh });
    mBase.on('click', e => {
      L.DomEvent.stop(e);
      S.actions.openHome && S.actions.openHome();
    });
    renderViewpoints();
    if (!anim || RM()) schedDeclutter(0);
    return;
  }

  const ovCtry = !S.LEG && S.cur === 0 && S.OV_CTRY ? S.OV_CTRY : null;
  const act = S.cur > 0 ? D.B[S.cur - 1] : null;
  const mergedEnIdx = new Set();
  let activeLegAnim = null;

  if (ovCtry) {
    const rOpt = { renderer: rdStatic };
    const legDayKeys = new Set(D.B.slice(1).map(b => b.days && b.days[0] && b.days[0].d).filter(Boolean));
    const hiItems = [];

    // Pass 1: dimmed non-selected country slices for geographic context
    D.B.forEach((b, li) => {
      rtSegs(b.route).forEach(sg => {
        segCountrySlices(sg, ctB(li)).forEach(sl => {
          if (sl.c === ovCtry) {
            hiItems.push({ p: sl.p, kind: sg.kind || '', clickLeg: li > 0 ? li : 0, clickDay: null });
          } else {
            L.polyline(sl.p, {
              ...rOpt,
              color: S.GREY,
              weight: 3,
              opacity: 0.4,
              interactive: false,
              lineJoin: 'round'
            }).addTo(lyrRoute);
          }
        });
      });
    });

    // Collect matching non-transfer day routes (excursions + 8.02)
    (D.DKEYS || []).forEach(dk => {
      if (legDayKeys.has(dk)) return;
      const dp = D.DAYPLAN[dk];
      const fallbackCc = dp ? ctB(dp.b) : ovCtry;
      daySegs(D.DAYR[dk]).forEach(sg => {
        segCountrySlices(sg, fallbackCc).forEach(sl => {
          if (sl.c === ovCtry) {
            hiItems.push({ p: sl.p, kind: sg.kind || '', clickLeg: 0, clickDay: dk });
          }
        });
      });
    });

    // Pass 2: highlighted selected-country routes on top (casing -> stroke -> rail/metro overlay -> click hit)
    const ovCas = [];
    const ovFg = [];
    const ovTie = [];
    const ovHits = [];
    const cCol = CC(ovCtry);

    hiItems.forEach(it => {
      const isRail = it.kind === 'rail';
      const isMetro = it.kind === 'metro';
      const isBus = it.kind === 'bus';
      const isXfer = it.kind === 'xfer';
      if (isXfer) {
        ovCas.push(
          L.polyline(it.p, {
            ...rOpt,
            color: CAS(),
            weight: 6.5,
            opacity: 0.9,
            interactive: false,
            lineJoin: 'round',
            lineCap: 'round'
          })
        );
        ovFg.push(
          L.polyline(it.p, {
            ...rOpt,
            color: cCol,
            weight: 3,
            dashArray: '3 6',
            interactive: false,
            lineJoin: 'round',
            lineCap: 'round'
          })
        );
      } else {
        ovCas.push(
          L.polyline(it.p, {
            ...rOpt,
            color: CAS(),
            weight: isRail ? 10.5 : 9.5,
            interactive: false,
            lineJoin: 'round'
          })
        );
        ovFg.push(
          L.polyline(it.p, {
            ...rOpt,
            color: cCol,
            weight: isRail ? 5.6 : isMetro ? 4.6 : 5.2,
            opacity: 1,
            dashArray: isBus ? '12 4' : null,
            interactive: false,
            lineJoin: 'round'
          })
        );
        if (isRail) {
          ovTie.push(
            L.polyline(it.p, {
              ...rOpt,
              color: DARK() ? '#1c1917' : '#fff',
              weight: 2.8,
              opacity: 0.92,
              dashArray: '8 8',
              interactive: false,
              lineJoin: 'round',
              lineCap: 'butt'
            })
          );
        } else if (isMetro) {
          ovTie.push(
            L.polyline(it.p, {
              ...rOpt,
              color: DARK() ? '#1c1917' : '#fff',
              weight: 1.5,
              opacity: 0.75,
              dashArray: '4 5',
              interactive: false,
              lineJoin: 'round'
            })
          );
        }
      }
      if (it.clickLeg > 0 || it.clickDay) {
        ovHits.push(
          L.polyline(it.p, {
            ...rOpt,
            color: '#000',
            opacity: 0,
            weight: 22,
            lineJoin: 'round'
          }).on('click', e => {
            L.DomEvent.stop(e);
            if (it.clickDay) S.actions.selectDay && S.actions.selectDay(it.clickDay);
            else S.actions.openLeg && S.actions.openLeg(it.clickLeg);
          })
        );
      }
    });

    // Matching lifts / boats / snow routes in selected country
    (D.LIFT || []).forEach(lf => {
      const dp = D.DAYPLAN[lf.d];
      const lcc = lf.cc || (dp ? ctB(dp.b) : '');
      if (lcc !== ovCtry || !Array.isArray(lf.c) || lf.c.length < 2) return;
      const isBoat = lf.kind === 'boat';
      const isSnow = lf.kind === 'snow';
      ovCas.push(
        L.polyline(lf.c, {
          ...rOpt,
          color: CAS(),
          weight: 6.5,
          opacity: 0.88,
          interactive: false,
          lineJoin: 'round',
          lineCap: 'round'
        })
      );
      if (isBoat || isSnow) {
        ovFg.push(
          L.polyline(lf.c, {
            ...rOpt,
            color: cCol,
            weight: 3.2,
            opacity: 0.95,
            dashArray: isBoat ? '6 5 2 5' : '8 6',
            interactive: false,
            lineJoin: 'round',
            lineCap: 'round'
          })
        );
      } else {
        ovFg.push(
          L.polyline(lf.c, {
            ...rOpt,
            color: cCol,
            weight: 2.2,
            opacity: 0.95,
            interactive: false,
            lineJoin: 'round',
            lineCap: 'round'
          })
        );
        ovTie.push(
          L.polyline(lf.c, {
            ...rOpt,
            color: cCol,
            weight: 5.4,
            opacity: 0.95,
            dashArray: '0.1 14',
            interactive: false,
            lineCap: 'round'
          })
        );
      }
      if (lf.d) {
        ovHits.push(
          L.polyline(lf.c, {
            ...rOpt,
            color: '#000',
            opacity: 0,
            weight: 18,
            lineJoin: 'round'
          }).on('click', e => {
            L.DomEvent.stop(e);
            S.actions.selectDay && S.actions.selectDay(lf.d);
          })
        );
      }
    });

    [...ovCas, ...ovFg, ...ovTie, ...ovHits].forEach(pl => pl.addTo(lyrRoute));
  } else {
    [...D.B]
      .sort((a, b) => (a === act) - (b === act))
      .forEach(b => {
        const li = D.B.indexOf(b);
        const segs = rtSegs(b.route);
        if (!segs.length) return;
        const on = act === b && S.LEG;
        const hi = !S.LEG || on;
        const past = isPast(b.days[0].d);
        const rOpt = { renderer: rdStatic };

        if (on) {
          const casL = [];
          const fgL = [];
          const ovL = [];
          segs.forEach(sg => {
            addStyledSeg(sg, ctB(li), { lyrRoute: null, rOpt, on: true, hi: true, past, cls: '', casL, fgL, ovL });
          });
          const routeGrp = stageRouteGroup(casL, fgL, ovL);
          const legKey = 'L' + li;
          const plan = buildSegsTimeline(segs, { key: legKey, fallbackCc: ctB(li), past });
          activeLegAnim = { key: legKey, routeGrp, plan };
          const xfs = (!Array.isArray(b.route) && b.route.xf) || [];
          const d0 = b.days[0] && b.days[0].d;
          const dayXfers = (d0 && D.XFER[d0]) || [];
          // Render ALL Leg View transfer rings at zIndexOffset 2200; merge duplicate station .sm hubs <= 60 m
          xfs.forEach(item => {
            const ll = Array.isArray(item) ? [item[0], item[1]] : item.ll;
            if (!ll) return;
            let matchXf = null;
            let bestXfD = 0.35;
            dayXfers.forEach(x => {
              if (!x || !x.ll) return;
              const d = hv(ll, x.ll);
              if (d < bestXfD) {
                bestXfD = d;
                matchXf = x;
              }
            });
            let hubEn = null;
            let bestEnD = XFER_HUB_KM;
            b.en.forEach((s, si) => {
              if (mergedEnIdx.has(si) || !HUB_ICONS.has(s[3] || '')) return;
              const d = hv(ll, [s[1], s[2]]);
              if (d <= bestEnD) {
                bestEnD = d;
                hubEn = { bi: li, si, s, n: s[0] };
              }
            });
            if (hubEn) mergedEnIdx.add(hubEn.si);
            const cc =
              (!Array.isArray(item) && item.cc) ||
              (matchXf && matchXf.cc) ||
              ccForCoord(ll, segs, dayXfers, ctB(li));
            const diAttr = hubEn ? ` data-i="${hubEn.bi}_${hubEn.si}"` : '';
            const xIc = xferIcon(matchXf, hubEn);
            const m = L.marker(ll, {
              icon: L.divIcon({
                className: '',
                html: `<div class="xf"${diAttr} style="--cc:var(--c-${cc})">${svgI(xIc, '')}</div>`,
                iconSize: [24, 24],
                iconAnchor: [12, 12]
              }),
              zIndexOffset: 2200,
              interactive: true
            }).addTo(lyrSights);
            if (hubEn) {
              m.bindTooltip(nm(hubEn.n), { permanent: true, direction: 'right', offset: [14, 0], className: 'lb ls' });
            }
            if (matchXf || hubEn) {
              m.on('click', e => {
                L.DomEvent.stop(e);
                showPop({
                  xf: 1,
                  ic: xIc,
                  n: (matchXf && matchXf.n) || nm(hubEn.n),
                  ll: (matchXf && matchXf.ll) || ll,
                  d: d0 || (hubEn && hubEn.s[4]) || '',
                  dr: (matchXf && matchXf.d) || (hubEn && hubEn.s[5]) || 'Транспортный узел',
                  ds: (matchXf && matchXf.ds) || '',
                  tkt: matchXf && matchXf.tkt,
                  tip: matchXf && matchXf.tip,
                  u: matchXf && matchXf.u,
                  hub: hubEn,
                  cc
                });
              });
            }
          });
          // Render clickable route pills for active Leg view (L1..L7) with chronological sub-polylines & zoom-proportional metadata
          const legSubPlan = d0 ? buildDayTimeline(d0, { segs, walks: [], walkTrims: [], lifts: [], baseCc: ctB(li) }) : plan;
          const legClaimedElev = new Set();
          const legClaimedSteps = new Set();
          (d0 && D.LEGL[d0] ? D.LEGL[d0] : []).forEach((l, lIdx) => {
            const lcc = l.cc || ctB(li);
            const isTrn = !!(l.trn || l.ico === 'trn' || l.ico === 'bus' || l.ico === 'metro');
            const pillMeta = bindLeglPillMeta(l, lIdx, {
              activeKey: legKey,
              elevKey: d0 || legKey,
              subSteps: (legSubPlan && legSubPlan.steps) || plan.steps,
              activePlanSteps: plan.steps,
              segs,
              claimedElev: legClaimedElev,
              claimedSteps: legClaimedSteps
            });
            pillMeta.pillMode = pillModeOf(l);
            pillMeta.pillKm = parseNonSpeedKm(l.t);
            const useShCls = l.sh && !(pillMeta.pts && pillMeta.pts.length >= 2);
            const tt = L.tooltip({
              permanent: true,
              direction: 'center',
              className: 'lb lleg' + (isTrn ? ' trn' : '') + (useShCls ? ' sh' : ''),
              interactive: true
            })
              .setLatLng(l.ll)
              .setContent(
                `<span class="mpill" style="--cc:var(--c-${lcc})">${svgI(l.ico || (l.trn ? 'trn' : 'car'), '')}${l.t}</span>`
              )
              .addTo(lyrSights);
            registerRoutePill(tt, pillMeta, l.ll);
          });
        } else {
          segs.forEach(sg => {
            addStyledSeg(sg, ctB(li), { lyrRoute, rOpt, on: false, hi, past, cls: '' });
          });
        }

        if (li > 0) {
          segs.forEach(sg =>
            L.polyline(sg.p, {
              renderer: rdStatic,
              color: '#000',
              opacity: 0,
              weight: 22,
              lineJoin: 'round'
            })
              .on('click', e => {
                L.DomEvent.stop(e);
                S.actions.openLeg && S.actions.openLeg(li);
              })
              .addTo(lyrRoute)
          );
        }
      });
  }

  if (activeLegAnim) {
    const { key: legKey, routeGrp, plan } = activeLegAnim;
    _activeRouteCtx = {
      key: legKey,
      routeGrp,
      plan,
      layers: routeGrp._routeLayers,
      origOp: routeGrp._routeOrigOp
    };
    animateRoutePlan(S.map, plan, {
      key: legKey,
      anim,
      onBeforeRun: () => retrimRoutes(true),
      onCommit: () => {
        if (!S.map || !S.lyrRoute) return;
        if (!S.lyrRoute.hasLayer(routeGrp)) routeGrp.addTo(S.lyrRoute);
        retrimRoutes(true);
      }
    });
    if (prevHl && prevHl.key === legKey) {
      highlightTimelineRange(prevHl.key, prevHl.range, { wave: !!prevHl.wave });
    }
    if (prevScrub && prevScrub.key === legKey) {
      setRouteScrub(prevScrub.key, prevScrub);
    }
  }

  const ovCtryHasBase = ovCtry ? D.B.some((b, bi) => ctB(bi) === ovCtry) : false;

  D.B.forEach((b, i) => {
    const on = act === b;
    b.all.forEach((s, j) => {
      if (on && S.LEG && mergedEnIdx.has(j)) return;
      const ll = [s[1], s[2]];
      const scc = ctP(s, i);
      if (ovCtry) {
        if (scc === ovCtry && !ovCtryHasBase) {
          const ic = s[3] || 'pin';
          const mk = buildSightMarkerIcon('sm', ic, ovCtry, `${i}_${j}`);
          const m = L.marker(ll, {
            icon: mk.icon,
            zIndexOffset: mk.isHero ? 560 : mk.isFood || ic === 'shp' ? 460 : 520
          }).addTo(lyrSights);
          tagMarkerNames(m, [s[0], nm(s[0])]);
          m.bindTooltip(nm(s[0]), { permanent: true, direction: 'right', offset: mk.tipOffset, className: 'lb ls' });
          m.on('click', e => {
            L.DomEvent.stop(e);
            showPop(i, j);
          });
        } else if (scc === ovCtry) {
          const m = L.circleMarker(ll, {
            renderer: rdStatic,
            radius: 5.5,
            color: CAS(),
            weight: 1.6,
            fillColor: CC(ovCtry),
            fillOpacity: 1
          }).addTo(lyrSights);
          m.on('click', e => {
            L.DomEvent.stop(e);
            showPop(i, j);
          });
        } else {
          const m = L.circleMarker(ll, {
            renderer: rdStatic,
            radius: 3.5,
            color: CAS(),
            weight: 1,
            opacity: 0.3,
            fillColor: S.GREY,
            fillOpacity: 0.35
          }).addTo(lyrSights);
          m.on('click', e => {
            L.DomEvent.stop(e);
            const tok = ++_dotClickSeq;
            const isEn = i > 0 && j < b.en.length;
            _pendingPrev = null;
            _suppressFlyForPop = true;
            try {
              S.actions.goCard && S.actions.goCard(i + 1, isEn);
            } finally {
              _suppressFlyForPop = false;
            }
            if (tok === _dotClickSeq) showPop(i, j);
          });
        }
        return;
      }
      if (on && (i === 0 || (S.LEG ? j < b.en.length : j >= b.en.length || ownB(s, i)))) {
        if ((j >= b.en.length || i === 0) && !S.LEG) {
          L.polyline([b.ll, ll], {
            renderer: rdStatic,
            color: CC(scc),
            opacity: 0.5,
            weight: 2,
            dashArray: '2 6',
            lineCap: 'round',
            interactive: false
          }).addTo(lyrSights);
        }
        const ic = s[3] || 'pin';
        const mk = buildSightMarkerIcon('sm', ic, scc, `${i}_${j}`);
        const m = L.marker(ll, {
          icon: mk.icon,
          zIndexOffset: mk.isHero ? 560 : mk.isFood || ic === 'shp' ? 460 : 520
        }).addTo(lyrSights);
        tagMarkerNames(m, [s[0], nm(s[0])]);
        m.bindTooltip(nm(s[0]), { permanent: true, direction: 'right', offset: mk.tipOffset, className: 'lb ls' });
        m.on('click', e => {
          L.DomEvent.stop(e);
          showPop(i, j);
        });
      } else {
        const m = L.circleMarker(ll, {
          renderer: rdStatic,
          radius: 4.5,
          color: CAS(),
          weight: 1.5,
          fillColor: !act ? CC(scc) : S.GREY,
          fillOpacity: 1
        }).addTo(lyrSights);
        m.on('click', e => {
          L.DomEvent.stop(e);
          const tok = ++_dotClickSeq;
          const isEn = i > 0 && j < b.en.length;
          _pendingPrev = null;
          _suppressFlyForPop = true;
          try {
            S.actions.goCard && S.actions.goCard(i + 1, isEn);
          } finally {
            _suppressFlyForPop = false;
          }
          if (tok === _dotClickSeq) showPop(i, j);
        });
      }
    });
  });

  D.B.forEach((b, i) => {
    const bcc = ctB(i);
    const on = ovCtry ? bcc === ovCtry : act === b;
    const dim = !!ovCtry && !on;
    const lab = String(i + 1);
    const hh = on ? 32 : dim ? 24 : 26;
    const w = hh;
    const m = L.marker(b.ll, {
      icon: L.divIcon({
        className: '',
        html: `<div class="bm${on ? ' on' : dim ? ' dim' : ''}" style="width:${w}px;height:${hh}px;--cc:var(--c-${bcc})">${lab}</div>`,
        iconSize: [w, hh],
        iconAnchor: [w / 2, hh / 2]
      }),
      zIndexOffset: on ? 2000 : dim ? 800 : 1000
    }).addTo(lyrBases);
    m._isBase = true;
    m._baseIdx = i;
    tagMarkerNames(m, [`@${i}`, b.n, shortN(b.n), b.h && b.h.n]);
    const d = DIR_MAP[b.lab] || 'right';
    const o =
      d === 'left'
        ? [-w / 2 - BASE_GAP_X, 0]
        : d === 'right'
          ? [w / 2 + BASE_GAP_X, 0]
          : d === 'top'
            ? [0, -hh / 2 - BASE_GAP_Y]
            : [0, hh / 2 + BASE_GAP_Y];
    m.bindTooltip(String(b.n).split(' · ')[0], {
      permanent: true,
      direction: d,
      offset: o,
      className: 'lb lbase' + (on ? ' on' : dim ? ' dim' : '')
    });
    S.BT.push({ m, d, w, hh });
    m.on('click', e => {
      L.DomEvent.stop(e);
      S.actions.goCard && S.actions.goCard(i + 1);
    });
  });

  renderViewpoints();
  if (!anim || RM()) schedDeclutter(0);
}

export function countryOverviewBounds(cc) {
  if (!cc) return L.latLngBounds(D.routeAll);
  const pts = [];
  const legDayKeys = new Set(D.B.slice(1).map(b => b.days && b.days[0] && b.days[0].d).filter(Boolean));
  D.B.forEach((b, li) => {
    if (ctB(li) === cc && b.ll) pts.push(b.ll);
    rtSegs(b.route).forEach(sg => {
      segCountrySlices(sg, ctB(li)).forEach(sl => {
        if (sl.c === cc && sl.p) pts.push(...sl.p);
      });
    });
    (b.all || []).forEach(s => {
      if (ctP(s, li) === cc) pts.push([s[1], s[2]]);
    });
  });
  (D.DKEYS || []).forEach(dk => {
    if (legDayKeys.has(dk)) return;
    const dp = D.DAYPLAN[dk];
    const fallbackCc = dp ? ctB(dp.b) : cc;
    daySegs(D.DAYR[dk]).forEach(sg => {
      segCountrySlices(sg, fallbackCc).forEach(sl => {
        if (sl.c === cc && sl.p) pts.push(...sl.p);
      });
    });
  });
  (D.LIFT || []).forEach(lf => {
    const dp = D.DAYPLAN[lf.d];
    const lcc = lf.cc || (dp ? ctB(dp.b) : '');
    if (lcc === cc && Array.isArray(lf.c)) pts.push(...lf.c);
  });
  return L.latLngBounds(pts.length ? pts : D.routeAll);
}

// End-leg (8.02 Budapest -> BUD) dedicated map renderer with Canvas route animation, segCountrySlices() & LEGL['8.02']
export function renderEndLeg(anim = true) {
  const dk = '8.02';
  const prevHl = !anim ? _hlState : null;
  const prevScrub = !anim ? _scrubState : null;
  const prevSch = !anim && _schState && _schState.key === dk ? _schState.lastReq : null;
  clearScheduleHighlight({ silent: !!prevSch, reason: 'render' });
  stopRouteWave();
  clearProgressiveReveal();
  clearRouteScrubCanvas();
  _scrubState = null;
  clearRouteHighlightState();
  cancelRouteAnim();
  const { lyrRoute, lyrSights, lyrBases, rdStatic } = S;
  const lastBi = D.B.length - 1;
  const lastBase = D.B[lastBi];
  const cc = ctB(lastBi);

  lyrRoute.clearLayers();
  lyrSights.clearLayers();
  lyrBases.clearLayers();
  S.BT = [];
  S.TRIMS = [];
  _routePills = [];
  _activeRouteCtx = null;
  _lastTrimZoom = null;

  showBgRoutes(S.map);

  const sg8 = daySegs(D.DAYR[dk]);
  const segs = sg8.length ? sg8 : [{ p: [lastBase.ll, D.AIR_OUT], cs: [[cc, 0, 1]], kind: 'bus' }];
  const casL = [];
  const fgL = [];
  const ovL = [];
  segs.forEach(sg => {
    addStyledSeg(sg, cc, {
      lyrRoute: null,
      rOpt: { renderer: rdStatic },
      on: true,
      hi: true,
      past: false,
      cls: '',
      casL,
      fgL,
      ovL
    });
  });
  const routeGrp = stageRouteGroup(casL, fgL, ovL);
  const plan = buildSegsTimeline(segs, { key: dk, fallbackCc: cc, past: false });

  const revealItems = [];

  // Budapest base marker (non-interactive in end-leg view; morning origin always visible)
  const hh = 32;
  const mBase = L.marker(lastBase.ll, {
    icon: L.divIcon({
      className: '',
      html: `<div class="bm on" style="width:${hh}px;height:${hh}px;--cc:var(--c-${cc});cursor:default">${D.B.length}</div>`,
      iconSize: [hh, hh],
      iconAnchor: [hh / 2, hh / 2]
    }),
    zIndexOffset: 2000,
    interactive: false
  }).addTo(lyrBases);
  mBase.bindTooltip(String(lastBase.n).split(' · ')[0], {
    permanent: true,
    direction: 'left',
    offset: [-hh / 2 - BASE_GAP_X, 0],
    className: 'lb lbase on'
  });
  S.BT.push({ m: mBase, d: 'left', w: hh, hh });
  mBase._isBase = true;
  mBase._baseIdx = D.B.length - 1;
  tagMarkerNames(mBase, [`@${D.B.length - 1}`, lastBase.n, shortN(lastBase.n), lastBase.h && lastBase.h.n]);
  revealItems.push({ layer: mBase, ll: lastBase.ll, isOrigin: true });

  // Airport BUD destination marker
  const budIdx = D.IDX['Аэропорт Будапешт (BUD)'];
  const budLl = budIdx ? [budIdx.s[1], budIdx.s[2]] : D.AIR_OUT;
  const budMk = buildSightMarkerIcon('sm', 'pln', cc);
  const mAir = L.marker(budLl, {
    icon: budMk.icon,
    zIndexOffset: 600
  }).addTo(lyrSights);
  tagMarkerNames(mAir, ['Аэропорт BUD', 'Аэропорт Будапешт (BUD)']);
  mAir.bindTooltip('Аэропорт BUD', {
    permanent: true,
    direction: 'right',
    offset: budMk.tipOffset,
    className: 'lb ls'
  });
  if (budIdx) {
    mAir.on('click', e => {
      L.DomEvent.stop(e);
      showPop(budIdx.bi, budIdx.si);
    });
  }
  revealItems.push({ layer: mAir, ll: budLl, isDest: true });

  (D.XFER[dk] || []).forEach(x => {
    const xcc = x.cc || cc;
    const xIc = xferIcon(x, null);
    const m = L.marker(x.ll, {
      icon: L.divIcon({
        className: '',
        html: `<div class="xf" style="--cc:var(--c-${xcc})">${svgI(xIc, '')}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      }),
      zIndexOffset: 2200
    }).addTo(lyrSights);
    tagMarkerNames(m, [x.n]);
    m.on('click', e => {
      L.DomEvent.stop(e);
      showPop({ xf: 1, ic: xIc, n: x.n, ll: x.ll, d: dk, dr: x.d, ds: x.ds, tkt: x.tkt, tip: x.tip, u: x.u, cc: xcc });
    });
    revealItems.push({ layer: m, ll: x.ll });
  });

  const endClaimedElev = new Set();
  const endClaimedSteps = new Set();
  (D.LEGL[dk] || []).forEach((l, lIdx) => {
    const lcc = l.cc || cc;
    const isTrn = !!(l.trn || l.ico === 'trn' || l.ico === 'bus' || l.ico === 'metro');
    const pillMeta = bindLeglPillMeta(l, lIdx, {
      activeKey: dk,
      elevKey: dk,
      subSteps: plan.steps,
      activePlanSteps: plan.steps,
      segs,
      claimedElev: endClaimedElev,
      claimedSteps: endClaimedSteps,
      forcedElevIdx: 0
    });
    pillMeta.pillMode = pillModeOf(l);
    pillMeta.pillKm = parseNonSpeedKm(l.t);
    const useShCls = l.sh && !(pillMeta.pts && pillMeta.pts.length >= 2);
    const tt = L.tooltip({
      permanent: true,
      direction: 'center',
      className: 'lb lleg' + (isTrn ? ' trn' : '') + (useShCls ? ' sh' : ''),
      interactive: true
    })
      .setLatLng(l.ll)
      .setContent(`<span class="mpill" style="--cc:var(--c-${lcc})">${svgI(l.ico || (l.trn ? 'trn' : 'car'), '')}${l.t}</span>`)
      .addTo(lyrSights);
    registerRoutePill(tt, pillMeta, l.ll);
    revealItems.push({ layer: tt, ll: l.ll, pillMeta });
  });

  renderViewpoints();
  _activeRouteCtx = {
    key: dk,
    routeGrp,
    plan,
    layers: routeGrp._routeLayers,
    origOp: routeGrp._routeOrigOp
  };
  const onEndLegProgress = setupProgressiveReveal(revealItems, plan);
  animateRoutePlan(S.map, plan, {
    key: dk,
    anim,
    onBeforeRun: () => retrimRoutes(true),
    onProgress: onEndLegProgress,
    onCommit: () => {
      if (!S.map || !S.lyrRoute) return;
      if (!S.lyrRoute.hasLayer(routeGrp)) routeGrp.addTo(S.lyrRoute);
      retrimRoutes(true);
    }
  });
  if (prevSch) {
    highlightScheduleTargets(dk, { ...prevSch, pan: false });
  } else if (prevHl && prevHl.key === dk) {
    highlightTimelineRange(prevHl.key, prevHl.range, { wave: !!prevHl.wave });
  }
  if (prevScrub && prevScrub.key === dk) {
    setRouteScrub(prevScrub.key, prevScrub);
  }
  if (!anim || RM()) schedDeclutter(0);
  const lls = [...segs.flatMap(sg => sg.p || []), lastBase.ll, budLl];
  fly(L.latLngBounds(lls), 13, anim);
}

function walkElevSpanM(w, wi, dayKey, segsLen) {
  if (w && Number.isFinite(w.dh) && w.dh >= 0) return Math.round(w.dh);
  const ev = dayKey && D.ELEV && D.ELEV[dayKey];
  const evSegs = ev && Array.isArray(ev.segs) ? ev.segs : null;
  if (evSegs && evSegs.length) {
    const tl = D.TIMELINE && Array.isArray(D.TIMELINE[dayKey]) && D.TIMELINE[dayKey].length ? D.TIMELINE[dayKey] : null;
    const stepIndices = [];
    if (tl) {
      for (let i = 0; i < tl.length; i++) {
        const t = tl[i];
        if (Array.isArray(t) && t[0] === 'w' && Math.trunc(Number(t[1])) === wi) stepIndices.push(i);
      }
    } else {
      stepIndices.push((segsLen || 0) + wi);
    }
    let exactSeg = null;
    let broadSeg = null;
    for (let s = 0; s < evSegs.length; s++) {
      const seg = evSegs[s];
      if (!seg || seg.m !== 'walk' || !Array.isArray(seg.ti) || seg.ti.length < 2) continue;
      if (!Array.isArray(seg.h) || seg.h.length < 2) continue;
      const a = Math.min(seg.ti[0], seg.ti[1]);
      const b = Math.max(seg.ti[0], seg.ti[1]);
      for (let k = 0; k < stepIndices.length; k++) {
        const si = stepIndices[k];
        if (si >= a && si <= b) {
          if (a === si && b === si && !exactSeg) exactSeg = seg;
          else if (!broadSeg) broadSeg = seg;
        }
      }
    }
    const pick = exactSeg || broadSeg;
    if (pick) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < pick.h.length; i++) {
        const h = pick.h[i];
        if (Number.isFinite(h)) {
          if (h < lo) lo = h;
          if (h > hi) hi = h;
        }
      }
      if (hi >= lo && Number.isFinite(hi - lo)) return Math.round(hi - lo);
    }
  }
  return Math.max(0, Math.round(Number(w && w.up) || 0));
}

function formatWalkPillLabel(w, wi, dayKey, segsLen) {
  if (!w) return '';
  const stripWalkWord = s => String(s || '').replace(/\s+пешком(?=$|\s|[.,·()–-])/gi, '').trim();
  if (w.kind === 'xfer') {
    let s = stripWalkWord(w.t);
    const mDistParen = s.match(/^(\d+\s*мин)\s*\((\d+(?:[.,]\d+)?\s*(?:м|км))\)$/i);
    if (mDistParen) return `${mDistParen[2]} · ${mDistParen[1]}`;
    s = s.replace(/\s*\(([^()]+)\)\s*$/, ' · $1');
    return s.replace(/\s{2,}/g, ' ').trim();
  }

  const rawParts = String(w.t || '')
    .split('·')
    .map(p => p.trim())
    .filter(Boolean);

  let distPart = '';
  let durPart = '';
  for (let i = 0; i < rawParts.length; i++) {
    const p = rawParts[i];
    if (!distPart && /^\d+(?:[.,]\d+)?\s*(?:км|м)$/i.test(p)) {
      distPart = p;
      continue;
    }
    if (!durPart) {
      const dm = p.match(/^(\d+\s*ч(?:\s*\d+\s*мин)?|\d+\s*мин)(?:\b|$)/i);
      if (dm) {
        durPart = dm[1].replace(/\s+/g, ' ').trim();
      }
    }
  }

  if (!distPart && Number.isFinite(w.km) && w.km > 0) {
    distPart = w.km < 0.2 ? `${Math.round(w.km * 1000)} м` : `${w.km.toFixed(1).replace('.', ',')} км`;
  }

  const parts = [];
  if (distPart) parts.push(distPart);
  if (durPart) parts.push(durPart);

  const dh = walkElevSpanM(w, wi, dayKey, segsLen);
  if (dh >= 50) parts.push(`↕${dh} м`);

  return parts.join(' · ') || stripWalkWord(w.t);
}

// Single-day map renderer (all steady-state routes on L.Canvas + continuous base-to-base Canvas animation)
export function renderDay(anim = true, opts = null) {
  const overrideDayKey = opts && typeof opts === 'object' ? opts.dayKey || null : null;
  const keepPrevSch = Boolean(opts && typeof opts === 'object' && opts.keepPrevSch);
  const dayKey = overrideDayKey || S.DAY;
  const isPreview = Boolean(overrideDayKey && overrideDayKey !== S.DAY);
  if (isPreview) anim = false;
  const prevHl = !anim && !isPreview ? _hlState : null;
  const prevScrub = !anim && !isPreview ? _scrubState : null;
  const prevSch = !anim && (!isPreview || keepPrevSch) && _schState && _schState.key === dayKey ? _schState.lastReq : null;
  clearScheduleHighlight({ silent: !!prevSch || isPreview, reason: 'render', keepPreview: true });
  _schPreviewDay = isPreview ? dayKey : null;
  if (!isPreview) _schBaseSavedView = null;
  stopRouteWave();
  clearProgressiveReveal();
  clearRouteScrubCanvas();
  _scrubState = null;
  clearRouteHighlightState();
  cancelRouteAnim();
  const { lyrRoute, lyrSights, lyrBases, rdStatic } = S;
  const dp = D.DAYPLAN[dayKey];
  if (!dp) return;
  const baseCc = ctB(dp.b);

  lyrRoute.clearLayers();
  lyrSights.clearLayers();
  lyrBases.clearLayers();
  S.BT = [];
  S.TRIMS = [];
  _routePills = [];
  _activeRouteCtx = null;
  _lastTrimZoom = null;

  if (isSingleBase()) hideBgRoutes(S.map);
  else showBgRoutes(S.map);

  const st = stopsOf(dayKey);
  const r = D.DAYR[dayKey];
  const segs = daySegs(r);
  const pts = dayPts(r);
  const dayWalks = D.WALK.filter(w => w.d === dayKey);
  const dayLifts = D.LIFT.filter(l => l.d === dayKey);
  const dayXfers = D.XFER[dayKey] || [];
  const liftStops = new Set(dayLifts.map(l => l.s));
  const pureWalk = dp.walk === 1;

  // Merge duplicate station/transport hub .dn stops within <= 60 m into their clickable .xf Hub marker
  const hubByXf = new Map();
  const suppressedStops = new Set();
  st.forEach(s => {
    if (s.base != null) return;
    const ic = (s.s && s.s[3]) || '';
    if (!HUB_ICONS.has(ic)) return;
    let bestXi = -1;
    let bestD = XFER_HUB_KM;
    dayXfers.forEach((x, xi) => {
      if (hubByXf.has(xi) || !x || !x.ll) return;
      const d = hv(s.ll, x.ll);
      if (d <= bestD) {
        bestD = d;
        bestXi = xi;
      }
    });
    if (bestXi >= 0) {
      hubByXf.set(bestXi, s);
      suppressedStops.add(s.n);
    }
  });

  const casL = [];
  const fgL = [];
  const ovL = [];
  const extraL = [];

  if (pureWalk && !dayWalks.length && !dayLifts.length && !isSingleBase()) {
    extraL.push(
      L.polyline(
        st.map(s => s.ll),
        {
          renderer: rdStatic,
          color: CC(baseCc),
          opacity: 0.5,
          weight: 2,
          dashArray: '2 6',
          lineCap: 'round',
          interactive: false
        }
      )
    );
  }

  if (segs.length) {
    const rOpt = { renderer: rdStatic };
    segs.forEach(sg => {
      addStyledSeg(sg, baseCc, { lyrRoute: null, rOpt, on: true, hi: true, past: false, cls: '', casL, fgL, ovL });
    });
  }

  const routedPts = [...pts, ...dayWalks.flatMap(w => w.c), ...dayLifts.flatMap(l => l.c)];
  if (!isSingleBase() && routedPts.length) {
    st.forEach(s => {
      if (s.base != null || s.walk || D.PARK[s.n] || liftStops.has(s.n) || suppressedStops.has(s.n)) return;
      let bd = 1e9;
      let bp = null;
      for (const p of routedPts) {
        const d = hv(p, s.ll);
        if (d < bd) {
          bd = d;
          bp = p;
        }
      }
      if (bd > 0.25 && bp) {
        extraL.push(
          L.polyline([bp, s.ll], {
            renderer: rdStatic,
            color: CC(ctOfPlace(s.n, baseCc)),
            opacity: 0.5,
            weight: 3,
            dashArray: '2 7',
            lineCap: 'round',
            interactive: false
          })
        );
      }
    });
  }

  let n = 0;
  const seen = new Set();
  const dayRevealMarkers = [];
  st.forEach(s => {
    if (s.base != null) {
      if (seen.has(s.base)) return;
      seen.add(s.base);
      const bObj = D.B[s.base];
      const stayKind = baseStayKind(bObj);
      const bcc = ctB(s.base);
      const hh = 30;
      const w = hh;
      const m = L.marker(s.ll, {
        icon: L.divIcon({
          className: '',
          html: `<div class="bm on bm-stay bm-${stayKind}" data-stay="${stayKind}" data-cc="${bcc}" style="width:${w}px;height:${hh}px;--cc:var(--c-${bcc});cursor:default">${svgI(stayKind, '')}</div>`,
          iconSize: [w, hh],
          iconAnchor: [w / 2, hh / 2]
        }),
        zIndexOffset: 2000,
        interactive: false
      }).addTo(lyrBases);
      m.bindTooltip(s.n, {
        permanent: true,
        direction: 'right',
        offset: [w / 2 + BASE_GAP_X, 0],
        className: 'lb lbase on'
      });
      S.BT.push({ m, d: 'right', w, hh });
      m._isBase = true;
      m._baseIdx = s.base;
      tagMarkerNames(m, [`@${s.base}`, s.n, bObj && bObj.n, bObj && shortN(bObj.n), bObj && bObj.h && bObj.h.n]);
      dayRevealMarkers.push({ layer: m, ll: s.ll, isBase: true, firstBase: seen.size === 1 });
      return;
    }
    if (suppressedStops.has(s.n)) return;
    n++;
    const cc = ctOfPlace(s.n, baseCc);
    const ic = s.s[3] || 'pin';
    const mk = buildSightMarkerIcon('dn', ic, cc, `${s.bi}_${s.si}`);
    const isSec = mk.isFood || ic === 'shp';
    const m = L.marker(s.ll, {
      icon: mk.icon,
      zIndexOffset: (mk.isHero ? 1040 : isSec ? 940 : 1000) - n
    }).addTo(lyrSights);
    tagMarkerNames(m, [s.n, nm(s.n)]);
    m.bindTooltip(nm(s.n), { permanent: true, direction: 'right', offset: mk.tipOffset, className: 'lb ls' });
    m.on('click', e => {
      L.DomEvent.stop(e);
      showPop(s.bi, s.si);
    });
    dayRevealMarkers.push({ layer: m, ll: s.ll, isStop: true });
  });

  const pkPts = [];
  const walkTrims = dayWalks.map(w => {
    const isXfer = w.kind === 'xfer';
    if (isXfer && Array.isArray(w.c) && w.c.length >= 2) {
      const tsXf = w.ts || dayXfers.some(x => x.ll && hv(w.c[0], x.ll) <= XFER_HUB_KM);
      const teXf = w.te || dayXfers.some(x => x.ll && hv(w.c[w.c.length - 1], x.ll) <= XFER_HUB_KM);
      return { tsPx: tsXf ? 10 : 0, tePx: teXf ? 10 : 0 };
    }
    return { tsPx: 0, tePx: 0 };
  });
  // Build day chronological timeline BEFORE registering route pills so every pill gets true sub-polylines & metadata
  const plan = buildDayTimeline(dayKey, { segs, walks: dayWalks, walkTrims, lifts: dayLifts, baseCc });
  const planSteps = (plan && plan.steps) || [];

  const stOccupiedPts = [
    ...st.filter(s => s.base != null || !suppressedStops.has(s.n)).map(s => s.ll),
    ...dayXfers.map(x => x.ll)
  ].filter(Boolean);
  const stMainPts = [
    ...st
      .filter(s => s.base != null || (!suppressedStops.has(s.n) && s.s && s.s[3] !== 'cof' && s.s[3] !== 'fod'))
      .map(s => s.ll),
    ...dayXfers.map(x => x.ll)
  ].filter(Boolean);
  const hasNearStMarker = pt =>
    stOccupiedPts.some(p => hv(p, pt) < 0.08) || stMainPts.some(p => hv(p, pt) < 0.15);
  dayWalks.forEach((w, wi) => {
    const cc = w.cc || baseCc;
    const col = CC(cc);
    const isXfer = w.kind === 'xfer';
    const pCas = L.polyline(w.c, {
      renderer: rdStatic,
      color: CAS(),
      weight: isXfer ? 6.5 : 6,
      opacity: isXfer ? 0.9 : 0.72,
      interactive: false,
      lineJoin: 'round',
      lineCap: 'round'
    });
    const pFg = L.polyline(w.c, {
      renderer: rdStatic,
      color: col,
      weight: isXfer ? 3 : 3.2,
      dashArray: isXfer ? '3 6' : '0.5 7',
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false
    });
    casL.push(pCas);
    fgL.push(pFg);
    const { tsPx, tePx } = walkTrims[wi] || { tsPx: 0, tePx: 0 };
    if (tsPx || tePx) {
      S.TRIMS.push({ raw: w.c, pls: [pCas, pFg], ts: tsPx, te: tePx });
    }
    const walkLbl = formatWalkPillLabel(w, wi, dayKey, segs.length);
    if (w.p && !pkPts.some(p => hv(p, w.p) < PARK_DEDUP_KM)) {
      pkPts.push(w.p);
      const m = L.marker(w.p, {
        icon: L.divIcon({
          className: '',
          html: `<div class="pk" style="--cc:var(--c-${cc})">${svgI('pkg', 'dnh')}${svgI('pkg', 'dni')}</div>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8]
        }),
        zIndexOffset: 900
      }).addTo(lyrSights);
      m._isPk = true;
      m.on('click', e => {
        L.DomEvent.stop(e);
        showPop({
          pk: 1,
          n: w.pn ? w.pn.split(' · ')[0] : 'Парковка',
          ll: w.p,
          d: w.d,
          dr: w.pn,
          ic: 'pkg',
          s: w.a,
          u: w.pu,
          q: w.pq,
          p: w.pp,
          paid: w.paid,
          note: w.pnote,
          cc,
          ds: `Оставляем машину здесь. Дальше пешком по пунктиру: ${walkLbl} с возвратом к машине.`
        });
      });
      dayRevealMarkers.push({ layer: m, ll: w.p });
    }
    if (w.m && walkLbl) {
      const tt = L.tooltip({
        permanent: true,
        direction: 'center',
        className: isXfer ? 'lb lxfer' : 'lb lwk' + (pureWalk ? ' always' : ''),
        interactive: true
      })
        .setLatLng(w.m)
        .setContent(
          `<span class="mpill wk${isXfer ? ' xfer' : ''}" style="--cc:var(--c-${cc})">${svgI('wlk', '')}${walkLbl}</span>`
        )
        .addTo(lyrSights);
      const wSteps = planSteps.filter(s => s.refType === 'w' && s.refIdx === wi);
      const wChrono = wSteps.length ? wSteps[0].stepIdx : 100 + wi;
      const wElevCands = resolveElevCandidatesForRef(dayKey, planSteps, 'w', wi);
      const wSubRanges =
        Array.isArray(w.c) && w.c.length >= 2 ? [{ refType: 'w', refIdx: wi, lo: 0, hi: w.c.length - 1 }] : null;
      const customElevCands =
        Array.isArray(w.eh) && w.eh.length >= 2 && wSteps.length
          ? wSteps.map(st => ({
              n: walkLbl,
              m: 'walk',
              cc,
              km: Number(w.km) || 0,
              ti: [st.stepIdx, st.stepIdx],
              h: st.rev ? w.eh.slice().reverse() : w.eh
            }))
          : null;
      const pillMeta = computeSegMeta(w.c, isXfer ? 'xfer' : 'walk', 'w', wi, {
        homeLl: w.m,
        chrono: wChrono,
        modeGrp: 'walk',
        elevSegIdx: wElevCands.length ? wElevCands[0] : -1,
        elevSegCandidates: wElevCands.length ? wElevCands : null,
        customElevCands,
        elevKey: dayKey,
        subRanges: wSubRanges
      });
      registerRoutePill(tt, pillMeta, w.m);
      dayRevealMarkers.push({ layer: tt, ll: w.m, pillMeta });
    }
  });

  dayLifts.forEach((lf, lfi) => {
    const cc = lf.cc || baseCc;
    const kind = lf.kind || 'lift';
    const isBoat = kind === 'boat';
    const isSnow = kind === 'snow';
    const col = CC(cc);
    const dotCss = `var(--c-${cc})`;
    const lt = liftLabel(lf);

    const pls = [];
    const pCas = L.polyline(lf.c, {
      renderer: rdStatic,
      color: CAS(),
      weight: 6.5,
      opacity: isBoat ? 0.88 : 0.84,
      interactive: false,
      lineCap: 'round',
      lineJoin: 'round'
    });
    casL.push(pCas);
    pls.push(pCas);

    if (isBoat) {
      const pBoat = L.polyline(lf.c, {
        renderer: rdStatic,
        color: col,
        weight: 3.2,
        opacity: 0.95,
        dashArray: '6 5 2 5',
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false
      });
      fgL.push(pBoat);
      pls.push(pBoat);
    } else if (isSnow) {
      const pSnow = L.polyline(lf.c, {
        renderer: rdStatic,
        color: col,
        weight: 3.4,
        opacity: 0.95,
        dashArray: '8 6',
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false
      });
      fgL.push(pSnow);
      pls.push(pSnow);
    } else {
      const pCab = L.polyline(lf.c, {
        renderer: rdStatic,
        color: col,
        weight: 2.2,
        opacity: 0.95,
        interactive: false,
        lineCap: 'round',
        lineJoin: 'round'
      });
      const pDot = L.polyline(lf.c, {
        renderer: rdStatic,
        color: col,
        weight: 5.4,
        opacity: 0.95,
        dashArray: '0.1 14',
        lineCap: 'round',
        interactive: false
      });
      fgL.push(pCab);
      ovL.push(pDot);
      pls.push(pCab, pDot);
    }

    if (lf.ts || lf.te) {
      S.TRIMS.push({ raw: lf.c, pls, ts: lf.ts ? 10 : 0, te: lf.te ? 10 : 0 });
    }
    const stIco = isBoat ? 'boat' : isSnow ? 'snow' : 'cbl';
    if (!lf.ts && !hasNearStMarker(lf.c[0])) {
      stOccupiedPts.push(lf.c[0]);
      const stClk = !!lf.stN;
      const mSt0 = L.marker(lf.c[0], {
        icon: L.divIcon({
          className: '',
          html: `<div class="st-dot${stClk ? ' clk' : ''}" style="--cc:${dotCss}"${stClk ? ` title="${esc(lf.stN)}"` : ''}>${svgI(stIco, '')}</div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10]
        }),
        zIndexOffset: 1500,
        interactive: stClk
      }).addTo(lyrSights);
      mSt0._liftIdx = lfi;
      mSt0._isLiftEnd = true;
      if (stClk) {
        if (lf.stLb) {
          mSt0.bindTooltip(lf.stN, { permanent: true, direction: 'right', offset: [12, 0], className: 'lb ls mid-lb' });
        }
        mSt0.on('click', e => {
          L.DomEvent.stop(e);
          showPop({
            mid: 1,
            ic: stIco,
            n: lf.stN,
            ll: lf.c[0],
            d: dayKey,
            dr: lf.stDr || lf.n,
            ds: lf.stDs || '',
            u: lf.stU || '',
            cc
          });
        });
      }
      dayRevealMarkers.push({ layer: mSt0, ll: lf.c[0] });
    }
    if (!lf.te && lf.c.length >= 2 && !hasNearStMarker(lf.c[lf.c.length - 1])) {
      const endPt = lf.c[lf.c.length - 1];
      stOccupiedPts.push(endPt);
      const endClk = !!lf.endN;
      const mSt1 = L.marker(endPt, {
        icon: L.divIcon({
          className: '',
          html: `<div class="st-dot${endClk ? ' clk' : ''}" style="--cc:${dotCss}"${endClk ? ` title="${esc(lf.endN)}"` : ''}>${svgI(stIco, '')}</div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10]
        }),
        zIndexOffset: 1500,
        interactive: endClk
      }).addTo(lyrSights);
      mSt1._liftIdx = lfi;
      mSt1._isLiftEnd = true;
      if (endClk) {
        if (lf.endLb) {
          mSt1.bindTooltip(lf.endN, { permanent: true, direction: 'right', offset: [12, 0], className: 'lb ls mid-lb' });
        }
        mSt1.on('click', e => {
          L.DomEvent.stop(e);
          showPop({
            mid: 1,
            ic: stIco,
            n: lf.endN,
            ll: endPt,
            d: dayKey,
            dr: lf.endDr || lf.n,
            ds: lf.endDs || '',
            u: lf.endU || '',
            cc
          });
        });
      }
      dayRevealMarkers.push({ layer: mSt1, ll: endPt });
    }
    if (Array.isArray(lf.mids)) {
      const midIco = isBoat ? 'boat' : 'cbl';
      lf.mids.forEach(mid => {
        const mll = Array.isArray(mid) ? [mid[0], mid[1]] : mid && mid.ll;
        const mName = Array.isArray(mid) ? mid[2] || '' : (mid && mid.n) || '';
        const mNote = Array.isArray(mid) ? mid[3] || '' : (mid && (mid.note || mid.ds)) || '';
        if (!mll) return;
        const mm = L.marker(mll, {
          icon: L.divIcon({
            className: '',
            html: `<div class="mid-dot" style="--cc:${dotCss}" title="${esc(mName)}">${svgI(midIco, '')}</div>`,
            iconSize: [18, 18],
            iconAnchor: [9, 9]
          }),
          zIndexOffset: 1400
        }).addTo(lyrSights);
        mm._liftIdx = lfi;
        mm._isLiftMid = true;
        if (mName) {
          mm.bindTooltip(mName, { permanent: true, direction: 'right', offset: [11, 0], className: 'lb ls mid-lb' });
          const cleanLiftN = String(lf.n || '').replace(isBoat ? /^Паром\s+/i : /^Гондола\s+/i, '').trim() || lf.n;
          const defaultDs = isBoat
            ? `Промежуточная остановка парома ${cleanLiftN} — сходить не требуется.`
            : `Сквозная гондола ${cleanLiftN} — выход из кабины не требуется.`;
          mm.on('click', e => {
            L.DomEvent.stop(e);
            showPop({
              mid: 1,
              ic: isBoat ? 'boat' : 'cbl',
              n: mName,
              ll: mll,
              d: dayKey,
              dr: isBoat ? `Промежуточный причал · ${lf.n}` : `Промежуточная станция · ${lf.n}`,
              ds: mNote || defaultDs,
              cc
            });
          });
        }
        dayRevealMarkers.push({ layer: mm, ll: mll });
      });
    }
    if (lf.p && !pkPts.some(p => hv(p, lf.p) < PARK_DEDUP_KM)) {
      pkPts.push(lf.p);
      const m = L.marker(lf.p, {
        icon: L.divIcon({
          className: '',
          html: `<div class="pk" style="--cc:var(--c-${cc})">${svgI('pkg', 'dnh')}${svgI('pkg', 'dni')}</div>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8]
        }),
        zIndexOffset: 900
      }).addTo(lyrSights);
      m._isPk = true;
      m.on('click', e => {
        L.DomEvent.stop(e);
        showPop({
          pk: 1,
          n: lf.pn || 'Парковка у канатки',
          ll: lf.p,
          d: lf.d,
          dr: lf.pn,
          ic: 'pkg',
          s: lf.s,
          u: lf.pu,
          q: lf.pq,
          p: lf.pp,
          paid: lf.paid,
          note: lf.pnote,
          cc,
          ds: lf.pds || `Оставляем машину у нижней станции. Дальше на канатке ${lf.n} (${lt} в одну сторону).`
        });
      });
      dayRevealMarkers.push({ layer: m, ll: lf.p });
    }
    const pillCls = 'mpill lf' + (isBoat ? ' lf-boat' : isSnow ? ' lf-snow' : '');
    const pillIco = lf.ico || (isBoat ? 'boat' : isSnow ? 'snow' : 'cbl');
    const tt = L.tooltip({
      permanent: true,
      direction: 'center',
      className: 'lb llift' + (lf.sh ? ' sh' : ''),
      interactive: true
    })
      .setLatLng(lf.m)
      .setContent(`<span class="${pillCls}" style="--cc:var(--c-${cc})">${svgI(pillIco, '')}${lt}</span>`)
      .addTo(lyrSights);
    const lSteps = planSteps.filter(s => s.refType === 'l' && s.refIdx === lfi);
    const lChrono = lSteps.length ? lSteps[0].stepIdx : 200 + lfi;
    const lElevCands = resolveElevCandidatesForRef(dayKey, planSteps, 'l', lfi);
    const lSubRanges =
      Array.isArray(lf.c) && lf.c.length >= 2 ? [{ refType: 'l', refIdx: lfi, lo: 0, hi: lf.c.length - 1 }] : null;
    const pillMeta = computeSegMeta(lf.c, 'lift', 'l', lfi, {
      homeLl: lf.m,
      chrono: lChrono,
      modeGrp: 'lift',
      elevSegIdx: lElevCands.length ? lElevCands[0] : -1,
      elevSegCandidates: lElevCands.length ? lElevCands : null,
      elevKey: dayKey,
      subRanges: lSubRanges,
      isShort: !!lf.sh
    });
    registerRoutePill(tt, pillMeta, lf.m);
    dayRevealMarkers.push({ layer: tt, ll: lf.m, pillMeta });
  });

  st.forEach(s => {
    if (s.base != null) return;
    const pk = D.PARK[s.n];
    if (!pk || pkPts.some(p => hv(p, pk) < PARK_DEDUP_KM)) return;
    pkPts.push(pk);
    const cc = ctOfPlace(s.n, baseCc);
    const nearNames = [
      ...new Set(
        st
          .filter(x => x.base == null && D.PARK[x.n] && hv(D.PARK[x.n], pk) < PARK_DEDUP_KM)
          .map(x => nm(x.n))
      )
    ];
    const info = D.PARK_INFO[s.n] || '';
    const parts = info.split(' · ');
    const title = parts[0] || 'Парковка · ' + nm(s.n);
    const sub = parts.slice(1).join(' · ') || nearNames.join(', ');
    const ds = info ? `${info}. Для: ${nearNames.join(', ')}.` : `Парковка для: ${nearNames.join(', ')}.`;
    const m = L.marker(pk, {
      icon: L.divIcon({
        className: '',
        html: `<div class="pk" style="--cc:var(--c-${cc})">${svgI('pkg', 'dnh')}${svgI('pkg', 'dni')}</div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8]
      }),
      zIndexOffset: 900
    }).addTo(lyrSights);
    m._isPk = true;
    m.on('click', e => {
      L.DomEvent.stop(e);
      showPop({
        pk: 1,
        n: title,
        ll: pk,
        d: dayKey,
        dr: sub,
        ic: 'pkg',
        s: s.n,
        near: nearNames.join(', '),
        cc,
        ds
      });
    });
    dayRevealMarkers.push({ layer: m, ll: pk });
  });

  // Transfer badges with zIndexOffset 2200 (above .bm 2000 & .dn 1000), never hidden by .sh
  dayXfers.forEach((x, xi) => {
    const cc = x.cc || baseCc;
    const hub = hubByXf.get(xi) || null;
    const diAttr = hub ? ` data-i="${hub.bi}_${hub.si}"` : '';
    const xIc = xferIcon(x, hub);
    const m = L.marker(x.ll, {
      icon: L.divIcon({
        className: '',
        html: `<div class="xf"${diAttr} style="--cc:var(--c-${cc})">${svgI(xIc, '')}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      }),
      zIndexOffset: 2200
    }).addTo(lyrSights);
    m._isXfer = true;
    m._xfRawName = x.n || '';
    m._xfIcon = xIc;
    tagMarkerNames(m, [x.n, hub && hub.n, hub && nm(hub.n)]);
    if (hub) {
      m.bindTooltip(nm(hub.n), { permanent: true, direction: 'right', offset: [14, 0], className: 'lb ls' });
    }
    m.on('click', e => {
      L.DomEvent.stop(e);
      showPop({
        xf: 1,
        ic: xIc,
        n: x.n,
        ll: x.ll,
        d: dayKey,
        dr: x.d,
        ds: x.ds,
        tkt: x.tkt,
        tip: x.tip,
        u: x.u,
        hub,
        cc
      });
    });
    dayRevealMarkers.push({ layer: m, ll: x.ll });
  });

  const dayClaimedElev = new Set();
  const dayClaimedSteps = new Set();
  (D.LEGL[dayKey] || []).forEach((l, lIdx) => {
    const cc = l.cc || baseCc;
    const isTrn = !!(l.trn || l.ico === 'trn' || l.ico === 'bus' || l.ico === 'metro');
    const pillMeta = bindLeglPillMeta(l, lIdx, {
      activeKey: dayKey,
      elevKey: dayKey,
      subSteps: planSteps,
      activePlanSteps: planSteps,
      segs,
      claimedElev: dayClaimedElev,
      claimedSteps: dayClaimedSteps
    });
    pillMeta.pillMode = pillModeOf(l);
    pillMeta.pillKm = parseNonSpeedKm(l.t);
    const useShCls = l.sh && !(pillMeta.pts && pillMeta.pts.length >= 2);
    const tt = L.tooltip({
      permanent: true,
      direction: 'center',
      className: 'lb lleg' + (isTrn ? ' trn' : '') + (useShCls ? ' sh' : ''),
      interactive: true
    })
      .setLatLng(l.ll)
      .setContent(
        `<span class="mpill" style="--cc:var(--c-${cc})">${svgI(l.ico || (l.trn ? 'trn' : 'car'), '')}${l.t}</span>`
      )
      .addTo(lyrSights);
    registerRoutePill(tt, pillMeta, l.ll);
    dayRevealMarkers.push({ layer: tt, ll: l.ll, pillMeta });
  });

  renderViewpoints();
  if (S.VP_ON && S.lyrView && typeof S.lyrView.eachLayer === 'function') {
    S.lyrView.eachLayer(m => {
      const llObj = m && typeof m.getLatLng === 'function' ? m.getLatLng() : null;
      if (llObj) dayRevealMarkers.push({ layer: m, ll: [llObj.lat, llObj.lng] });
    });
  }

  const routeGrp = stageRouteGroup(casL, fgL, ovL, extraL);

  // Tag morning origin (t=0, visible at start) and evening destination (t=0.98) geometrically from day's timeline
  const firstStep = plan.steps[0];
  const lastStep = plan.steps[plan.steps.length - 1];
  const startPt = firstStep && firstStep.raw ? firstStep.raw[firstStep.rev ? firstStep.hi : firstStep.lo] : null;
  const endPt = lastStep && lastStep.raw ? lastStep.raw[lastStep.rev ? lastStep.lo : lastStep.hi] : null;
  let hasMarkedOrigin = false;
  for (let i = 0; i < dayRevealMarkers.length; i++) {
    const it = dayRevealMarkers[i];
    if (it.isBase) {
      if (startPt && hv(it.ll, startPt) <= 0.6) {
        it.isOrigin = true;
        hasMarkedOrigin = true;
      } else if (endPt && hv(it.ll, endPt) <= 0.6) {
        it.isDest = true;
      } else if (it.firstBase && !startPt) {
        it.isOrigin = true;
        hasMarkedOrigin = true;
      }
    } else if (!it.pillMeta && it.ll) {
      if (D.AIR_IN && startPt && hv(it.ll, D.AIR_IN) <= 0.8 && hv(it.ll, startPt) <= 1.2) {
        it.isOrigin = true;
        hasMarkedOrigin = true;
      } else if (D.AIR_OUT && endPt && hv(it.ll, D.AIR_OUT) <= 0.8 && hv(it.ll, endPt) <= 1.2) {
        it.isDest = true;
      }
    }
  }
  if (!hasMarkedOrigin) {
    const fb = dayRevealMarkers.find(it => it.isBase && it.firstBase);
    if (fb && !fb.isDest) fb.isOrigin = true;
  }

  _activeRouteCtx = {
    key: dayKey,
    routeGrp,
    plan,
    layers: routeGrp._routeLayers,
    origOp: routeGrp._routeOrigOp
  };
  const onDayProgress = setupProgressiveReveal(dayRevealMarkers, plan);
  animateRoutePlan(S.map, plan, {
    key: dayKey,
    anim,
    onBeforeRun: () => retrimRoutes(true),
    onProgress: onDayProgress,
    onCommit: () => {
      if (!S.map || !S.lyrRoute) return;
      if (!S.lyrRoute.hasLayer(routeGrp)) routeGrp.addTo(S.lyrRoute);
      retrimRoutes(true);
    }
  });
  if (prevSch) {
    highlightScheduleTargets(dayKey, { ...prevSch, pan: false });
  } else if (prevHl && prevHl.key === dayKey) {
    highlightTimelineRange(prevHl.key, prevHl.range, { wave: !!prevHl.wave });
  }
  if (prevScrub && prevScrub.key === dayKey) {
    setRouteScrub(prevScrub.key, prevScrub);
  }
  if (!anim || RM()) schedDeclutter(0);
}

// Editorial #pop builders: clean hairline info rows, zero "Бесплатно" badges, zero duplicated booking text,
// clean price & pass phrasing, separate Меню/Сайт buttons, and Google Maps driving directions on parking.
function stripPopFreeBadge(str) {
  const s = String(str || '').trim();
  if (!s || /^бесплатно$/i.test(s)) return '';
  return s.replace(/<span class="pop-badge free">Бесплатно<\/span>/g, '').trim();
}

const POP_STRIP_FOR_TWO_RE =
  /\s*(?:(?:на|за)\s+двоих|\/\s*2(?=$|[\s,;·)]|\.(?!\d))(?!\s*(?:ч(?:ас|\.)?|мин|дн|сут|км|м\b|чел)))/gi;

function formatPopNote(str) {
  let s = stripPopFreeBadge(str);
  if (!s) return '';
  s = s.replace(/^В\s+пассе\s+((?:~|≈)?(?:CHF|€|₺|\d))/i, 'По пассу · $1');
  return s.replace(/\s{2,}/g, ' ').trim();
}

function formatPopPrice(str) {
  let s = formatPopNote(str);
  if (!s) return '';
  s = s.replace(POP_STRIP_FOR_TWO_RE, '').replace(/\s*\(\s*\)/g, '');
  return s.replace(/\s{2,}/g, ' ').trim();
}

function normLinkUrl(u) {
  return String(u || '')
    .trim()
    .replace(/\/+$/, '')
    .toLowerCase();
}

const POP_BOOKED_RE = /^(?:✓|✅)|заброн|бронь|куплен|оплачен/i;
const POP_HAS_CURRENCY_RE = /(?:€|CHF|₺|\b(?:EUR|Ft|HUF|TL|TRY)\b)/i;
const POP_LEAD_PRICE_RE =
  /^((?:~|≈)?(?:(?:€|CHF|₺)\s*\d[\d\s.,–-]*|\d[\d\s.,–-]*\s*(?:€|CHF|₺|Ft|HUF|TL|TRY))(?:\s*\/\s*чел\.?)?)(?:\s*(?:(?:на|за)\s+двоих|\/\s*2(?=$|[\s,;·)]|\.(?!\d))))?(?:\s*\(([^)]+)\))?(?:\s*·\s*(.*))?$/i;
const POP_INLINE_PRICE_SEG_RE =
  /^((?:~|≈)?(?:(?:€|CHF|₺)\s*\d[\d\s.,–-]*|\d[\d\s.,–-]*\s*(?:€|CHF|₺|Ft|HUF|TL|TRY))(?:\s*\/\s*чел\.?)?)(?:\s*(?:(?:на|за)\s+двоих|\/\s*2(?=$|[\s,;·)]|\.(?!\d))))?(?:\s*\(([^)]+)\))?$/i;

function stripBookedPrefix(text) {
  return String(text || '')
    .replace(/^(?:[✅✓]\s*)?забронирован[оа]?(?=$|[\s.,·:;–—)-])(?:[^·.\n]|\.(?=\d))*(?:[·.]\s*)?/i, '')
    .replace(/^(?:[✅✓]\s*)?заброн\.?(?=$|[\s.,·:;–—)-])(?:[^·.\n]|\.(?=\d))*(?:[·.]\s*)?/i, '')
    .replace(/^(?:[✅✓]\s*)?оплачен[оа]?(?=$|[\s.,·:;–—)-])(?:[^·.\n]|\.(?=\d))*(?:[·.]\s*)?/i, '')
    .replace(/^(?:[✅✓]\s*)?куплен[оаы]?(?=$|[\s.,·:;–—)-])(?:[^·.\n]|\.(?=\d))*(?:[·.]\s*)?/i, '')
    .replace(/^[✅✓]\s*/, '')
    .trim();
}

function compactBookedLabel(rawStr) {
  const s = String(rawStr || '').trim();
  if (!s) return '';
  const mTime = s.match(
    /^(?:[✅✓]\s*)?(?:забронирован[оа]?|заброн\.?|куплен[оаы]?|оплачен[оа]?)\s+(\d{1,2}:\d{2}(?:[–-]\d{1,2}:\d{2})?)$/i
  );
  if (mTime) return `✓ ${mTime[1]}`;
  const mTour = s.match(
    /^(?:[✅✓]\s*)?тур\s+(?:забронирован[оа]?|заброн\.?)\s+(\d{1,2}:\d{2}(?:[–-]\d{1,2}:\d{2})?)$/i
  );
  if (mTour) return `✓ Тур ${mTour[1]}`;
  const mPend = s.match(/^⏳\s*запрос\s+(\d{1,2}:\d{2}(?:[–-]\d{1,2}:\d{2})?)$/i);
  if (mPend) return `⏳ ${mPend[1]}`;
  return s;
}

function cleanPopSub(rawLoc, { booked = false, pill = null, pills = null } = {}) {
  let s = String(rawLoc || '').trim();
  if (!s) return '';
  if (booked) s = stripBookedPrefix(s);
  const pillList = Array.isArray(pills) ? pills.filter(Boolean) : pill ? [pill] : [];
  const pillLbls = pillList.map(p => (p && p.label ? String(p.label).trim() : '')).filter(Boolean);
  const pillLows = pillLbls.map(l => l.toLowerCase());
  const isPendingPill = pillLbls.some(l => /^⏳/.test(l));
  const hasPricePill = pillLbls.some(l => POP_HAS_CURRENCY_RE.test(l));

  const parts = s.split(/\s*·\s*/).filter(Boolean);
  const out = [];
  for (let seg of parts) {
    seg = seg.trim();
    if (!seg) continue;
    const low = seg.toLowerCase();
    if (/^бесплатно$/i.test(seg)) continue;
    if (isPendingPill && /^⏳\s*запрос/i.test(seg)) continue;
    if (pillLows.some(pl => low === pl || low === pl.replace(/^[✓✅⏳]\s*/, ''))) continue;
    if (hasPricePill) {
      seg = seg
        .replace(/\s*\((?:~|≈)?(?:(?:€|CHF|₺)\s*\d[\d.,–-]*|\d[\d\s.,–-]*\s*(?:€|CHF|₺|TL|TRY|Ft))[^)]*\)\s*$/i, '')
        .trim();
      if (
        /^(?:(?:комбо|пасс|cmn|от)\s+)?(?:~|≈)?(?:(?:€|CHF|₺)\s*\d[\d.,–-]*(?:\s*\/\s*(?:€|CHF|₺)\s*\d[\d.,–-]*)?|\d[\d\s.,–-]*\s*(?:€|CHF|₺|TL|TRY|Ft))(?:\s*(?:онлайн|зима|rt|опц\.?|комбо|лифт|внутрь|на двоих|за двоих))?$/i.test(
          seg
        )
      ) {
        continue;
      }
      seg = seg
        .replace(
          /\s+(?:~|≈)?(?:(?:€|CHF|₺)\s*\d[\d.,–-]*|\d[\d\s.,–-]*\s*(?:€|CHF|₺|TL|TRY|Ft))(?:\s*(?:rt|онлайн|зима|опц\.?))?(?=$|\s)/gi,
          ''
        )
        .trim();
      if (!seg) continue;
    }
    out.push(seg);
  }
  return out.join(' · ');
}

function makePopPill(rawStr, { ok = false } = {}) {
  let s = compactBookedLabel(formatPopPrice(rawStr));
  if (!s) return null;
  const inclM = s.match(/^[✓✅]\s*бесплатно\s*\(([^)]+)\)$/i);
  if (inclM) {
    s = `✓ Вкл. (${inclM[1].trim()})`;
    ok = true;
  }
  if (/бесплатн/i.test(s) || /^0\s*(?:€|eur|chf|huf|ft|₺|try|tl)?$/i.test(s)) return null;
  let lbl = shortBadge(s, 22);
  if (!lbl || /бесплатн/i.test(lbl)) return null;
  if (ok && !/^[✓✅]/.test(lbl) && lbl.length <= 20) lbl = `✓ ${lbl}`;
  return { label: lbl, ok: !!ok };
}

function extractPriceFromDetail(dNote, legacyPr) {
  const s = formatPopPrice(dNote);
  if (s) {
    const mLead = s.match(POP_LEAD_PRICE_RE);
    if (mLead) {
      const val = mLead[1].trim();
      const rest = [mLead[2], mLead[3]]
        .map(x => String(x || '').trim())
        .filter(Boolean)
        .join(' · ');
      return { val, rest };
    }
    const parts = s.split(/\s*·\s*/).filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      const mSeg = parts[i].match(POP_INLINE_PRICE_SEG_RE);
      if (mSeg) {
        const val = mSeg[1].trim();
        const extra = mSeg[2] ? mSeg[2].trim() : '';
        const rem = parts.slice(0, i).concat(extra ? [extra] : [], parts.slice(i + 1));
        return { val, rest: rem.join(' · ') };
      }
    }
  }
  const lp = formatPopPrice(stripBookedPrefix(legacyPr));
  if (lp) {
    const mLegacy = lp.match(POP_LEAD_PRICE_RE);
    if (mLegacy) {
      return { val: mLegacy[1].trim(), rest: s };
    }
  }
  return { val: '', rest: s };
}

function popRow({ ic, label, val = '', valOk = false, note = '', rawNote = false }) {
  const cleanVal = formatPopPrice(val);
  const noteStr = rawNote ? String(note || '').trim() : formatPopNote(note);
  if (!label && !cleanVal && !noteStr) return '';
  const valHtml = cleanVal ? `<span class="pop-rv${valOk ? ' is-ok' : ''}">${escH(cleanVal)}</span>` : '';
  const noteHtml = noteStr ? `<div class="pop-rn">${rawNote ? noteStr : escH(noteStr)}</div>` : '';
  return `<div class="pop-row"><span class="pop-ri">${svgI(ic, '')}</span><div class="pop-rm"><div class="pop-rt"><span class="pop-rl">${escH(label)}</span>${valHtml}</div>${noteHtml}</div></div>`;
}

function popBtn({ href, ic, label = '', primary = false, free = false, title = '', aria = '' }) {
  if (!href) return '';
  const tip = title || label;
  const aLbl = aria || tip;
  return `<a class="pop-btn${primary ? ' pop-btn-p' : ''}${free ? ' is-free' : ''}" href="${escAttr(href)}" target="_blank" rel="noopener" title="${escAttr(tip)}" aria-label="${escAttr(aLbl)}">${svgI(ic, '')}</a>`;
}

const POP_CHEV_DOWN =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const BK_CHEV_SVG =
  '<svg class="bk-chv" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

function dedupSubAltitude(title, sub) {
  const s = String(sub || '').trim();
  if (!s || !title) return s;
  const alts = [];
  const re = /(?:^|[^\d])(\d{3,4})\s*м(?=$|[\s.,;:)!?–—-])/gi;
  let m;
  while ((m = re.exec(String(title))) !== null) alts.push(m[1]);
  if (!alts.length) return s;
  const parts = s.split(/\s*·\s*/).filter(Boolean);
  const out = [];
  for (const raw of parts) {
    let p = raw;
    for (const a of alts) {
      p = p
        .replace(new RegExp(`^\\s*${a}\\s*м\\s*$`, 'i'), '')
        .replace(new RegExp(`\\s*\\(${a}\\s*м\\)`, 'gi'), '')
        .replace(new RegExp(`(?:^|\\s)${a}\\s*м(?=$|[\\s.,;:)–—-])`, 'gi'), '')
        .trim();
    }
    if (p) out.push(p);
  }
  return out.join(' · ');
}

function plainTextLen(str) {
  return String(str || '')
    .replace(/<[^>]+>/g, '')
    .trim().length;
}

function buildPopHtml({ icon, title, sub = '', pill = null, pills = null, desc = '', rawDesc = false, rows = [], tips = [], acts = [] }) {
  const ic = icon || 'pin';
  const cleanSub = dedupSubAltitude(title, sub);
  const subHtml = cleanSub ? `<div class="pop-sub">${escH(cleanSub)}</div>` : '';
  const validPills = (Array.isArray(pills) ? pills : pill ? [pill] : []).filter(
    p => p && p.label && !/бесплатн/i.test(p.label)
  );
  const pillHtml = validPills.length
    ? `<div class="pop-pills${validPills.length > 1 ? ' is-dual' : ''}">${validPills
        .map(p =>
          p.bkPlace
            ? `<button type="button" class="pop-pill${p.ok ? ' is-ok' : ''}${p.pending ? ' is-pend' : ''} is-bk-btn" data-bk-place="${escAttr(p.bkPlace)}" aria-haspopup="dialog" aria-expanded="false"><span>${escH(p.label)}</span>${BK_CHEV_SVG}</button>`
            : `<span class="pop-pill${p.ok ? ' is-ok' : ''}">${escH(p.label)}</span>`
        )
        .join('')}</div>`
    : '';
  const descStr = String(desc || '').trim();
  const descHtml = descStr ? `<p class="pop-desc">${rawDesc ? descStr : escH(descStr)}</p>` : '';

  const mainRows = rows.filter(Boolean);
  const cleanTips = tips.filter(t => t && (t.label || t.note));
  let moreHtml = '';
  if (cleanTips.length === 1 && mainRows.length === 0 && plainTextLen(cleanTips[0].note) <= 160) {
    const directTip = popRow(cleanTips[0]);
    if (directTip) mainRows.push(directTip);
  } else if (cleanTips.length > 0) {
    const isSingle = cleanTips.length === 1;
    const btnIc = isSingle ? cleanTips[0].ic || 'eye' : 'eye';
    const btnLbl = isSingle
      ? cleanTips[0].label || 'Подробнее'
      : cleanTips.every(t => t.label === 'Заезд' || t.label === 'Свет и зима')
        ? 'Заезд и свет'
        : 'Подробнее';
    let tipRowsHtml = '';
    if (isSingle) {
      const t = cleanTips[0];
      const noteStr = t.rawNote ? String(t.note || '').trim() : formatPopNote(t.note);
      if (noteStr) {
        tipRowsHtml = `<div class="pop-row is-tip"><div class="pop-rn">${t.rawNote ? noteStr : escH(noteStr)}</div></div>`;
      }
    } else {
      tipRowsHtml = cleanTips.map(popRow).filter(Boolean).join('');
    }
    if (tipRowsHtml) {
      moreHtml = `<div class="pop-more${isSingle ? ' is-single' : ''}"><button class="pop-more-btn" type="button" aria-expanded="false"><span class="pop-ri">${svgI(btnIc, '')}</span><span class="pop-more-l">${escH(btnLbl)}</span><span class="pop-more-ch">${POP_CHEV_DOWN}</span></button><div class="pop-more-body" hidden><div class="pop-more-clip"><div class="pop-rows">${tipRowsHtml}</div></div></div></div>`;
    }
  }

  const mainRowsHtml = mainRows.length ? `<div class="pop-rows">${mainRows.join('')}</div>` : '';
  const tblHtml = mainRowsHtml || moreHtml ? `<div class="pop-tbl">${mainRowsHtml}${moreHtml}</div>` : '';

  const cleanActs = acts.filter(Boolean);
  const actsHtml = cleanActs.length ? `<div class="pop-acts" data-n="${cleanActs.length}">${cleanActs.join('')}</div>` : '';
  const bodyInner = `${descHtml}${tblHtml}`;
  const bodyHtml = bodyInner ? `<div class="pop-body">${bodyInner}</div>` : '';
  const inlineActs = !pillHtml && cleanActs.length === 1;
  const htopHtml = `<div class="pop-htop"><div class="pic">${svgI(ic, '')}</div><div class="pop-ttl"><h3>${escH(title)}</h3>${subHtml}</div>${inlineActs ? actsHtml : ''}<button class="px" type="button" aria-label="Закрыть">${svgI('x', '')}</button></div>`;
  const hmetaHtml = !inlineActs && (pillHtml || actsHtml) ? `<div class="pop-hmeta">${pillHtml}${actsHtml}</div>` : '';

  return `<div class="pop-in"><div class="pop-hero">${htopHtml}${hmetaHtml}</div>${bodyHtml}</div>`;
}

function buildTicketRow(name, legacyPr, hasPark, icon, tktObj = null) {
  const isFood = icon === 'fod' || icon === 'cof';
  const t = tktObj || (name && D.TICKET && D.TICKET[name]) || null;
  if (t) {
    const p = formatPopPrice(t.p);
    const isPureFree = !!t.f && (!p || /^0\s*(?:€|eur|chf|huf|ft|₺|try|tl)?$/i.test(p));
    const booked = POP_BOOKED_RE.test(p);
    const isPending = /^⏳/.test(p);
    const pill = isPureFree ? null : makePopPill(p, { ok: booked });
    if (pill && name && (booked || isPending)) {
      pill.bkPlace = name;
      if (isPending) pill.pending = true;
    }
    const pills = pill ? [pill] : [];
    let dNote = booked ? stripBookedPrefix(t.d) : String(t.d || '').trim();
    const nNote = booked ? stripBookedPrefix(t.n) : String(t.n || '').trim();

    if (isPureFree) {
      const freeParts = [];
      if (dNote) freeParts.push(dNote);
      if (nNote && (!dNote || !dNote.toLowerCase().includes(nNote.toLowerCase()))) freeParts.push(nNote);
      const note = freeParts.join(' · ');
      if (!note) return { html: '', booked: false, pill: null, pills: [] };
      return { html: popRow({ ic: 'tkt', label: 'Вход', val: '', note }), booked: false, pill: null, pills: [] };
    }

    let label = isFood ? 'Чек' : t.f ? 'Вход' : t.r === 0 ? 'Билет (опц.)' : 'Билет';
    let rowIc = isFood ? icon : 'tkt';
    let rowVal = '';
    if ((booked || isPending) && !POP_HAS_CURRENCY_RE.test(p)) {
      const ext = extractPriceFromDetail(dNote, legacyPr);
      if (ext.val) {
        const pricePill = makePopPill(ext.val, { ok: false });
        if (pricePill) {
          pills.push(pricePill);
        } else {
          rowVal = ext.val;
        }
      }
      dNote = ext.rest;
      if (pills.length > 1 || booked || isPending) {
        label = isPending ? 'Запрос' : 'Бронь';
        rowIc = isPending ? 'cal' : 'chk';
      }
    } else if (p && (!pill || p.toLowerCase() !== pill.label.toLowerCase())) {
      rowVal = p;
    }

    const noteParts = [];
    if (dNote) noteParts.push(dNote);
    if (nNote && (!dNote || !dNote.toLowerCase().includes(nNote.toLowerCase()))) noteParts.push(nNote);
    const note = noteParts.join(' · ');

    if (!rowVal && !note) return { html: '', booked, pill, pills };
    return { html: popRow({ ic: rowIc, label, val: rowVal, note }), booked, pill, pills };
  }

  const pr = formatPopPrice(legacyPr);
  if (!pr) return { html: '', booked: false, pill: null, pills: [] };
  const booked = POP_BOOKED_RE.test(pr);
  if (isFood && !/^бесплатно\b/i.test(pr)) {
    const m = pr.match(
      /^((?:~|≈)?(?:(?:€|CHF|₺)\s*[\d.,–-]+|[\d.,–-]+\s*(?:₺|TL|TRY|Ft|HUF))(?:\s*\/\s*чел\.?)?)(?:\s*\(([^)]+)\))?(?:\s*(?:на двоих|за двоих))?(?:\s*\((.+)\))?$/i
    );
    if (m) {
      const val = m[1].trim();
      const subs = [];
      if (m[2]) subs.push(m[2].trim());
      if (m[3]) subs.push(m[3].trim());
      const note = subs.join(' · ');
      const pill = makePopPill(val, { ok: booked });
      const pills = pill ? [pill] : [];
      const rowVal = pill && val.toLowerCase() === pill.label.toLowerCase() ? '' : val;
      if (!rowVal && !note) return { html: '', booked, pill, pills };
      return { html: popRow({ ic: icon, label: 'Чек', val: rowVal, note }), booked, pill, pills };
    }
    const pill = makePopPill(pr, { ok: booked });
    const pills = pill ? [pill] : [];
    if (pill && pr.toLowerCase() === pill.label.toLowerCase()) return { html: '', booked, pill, pills };
    return {
      html: popRow({
        ic: icon,
        label: 'Чек',
        val: pr.length <= 28 && (!pill || pr.toLowerCase() !== pill.label.toLowerCase()) ? pr : '',
        note: pr.length > 28 ? pr : ''
      }),
      booked,
      pill,
      pills
    };
  }
  if (/^бесплатно\b/i.test(pr)) {
    let rest = pr
      .replace(/^бесплатно\s*[;,:·-]?\s*/i, '')
      .replace(/^\((.*)\)$/, '$1')
      .trim();
    if (
      hasPark &&
      /(?:парковк|гараж|parkhaus|parkplatz|congressgarage|filler|\bp[1-4]\b)/i.test(rest) &&
      !/(?:обед|кораблик|поезд|шахт|билет|турникет|башн|лифт|штамп|закрыт)/i.test(rest)
    ) {
      rest = '';
    }
    if (!rest) return { html: '', booked: false, pill: null, pills: [] };
    return { html: popRow({ ic: 'tkt', label: 'Вход', val: '', note: rest }), booked: false, pill: null, pills: [] };
  }
  const pill = makePopPill(pr, { ok: booked });
  const pills = pill ? [pill] : [];
  if (pill && pr.toLowerCase() === pill.label.toLowerCase()) return { html: '', booked, pill, pills };
  return {
    html: popRow({
      ic: 'tkt',
      label: 'Стоимость',
      val: pr.length <= 28 && (!pill || pr.toLowerCase() !== pill.label.toLowerCase()) ? pr : '',
      note: pr.length > 28 ? pr : ''
    }),
    booked,
    pill,
    pills
  };
}

function buildParkRow(pk, pki, titleOverride = '', omitVal = '') {
  if (!pk && !pki) return '';
  const pName = titleOverride || (pki && pki.n) || 'Парковка рядом';
  const paid = pki ? pki.paid : null;
  const rawPrice = pki && pki.p ? String(pki.p).trim() : '';
  const pPrice = stripPopFreeBadge(rawPrice);
  const pNote = pki && pki.note ? String(pki.note).trim() : '';
  const isFree = paid === 0 || paid === false;

  let val = '';
  const notes = [];
  if (paid === 1 || paid === true) {
    if (pPrice && pPrice.length <= 28) {
      val = pPrice;
    } else if (pPrice) {
      val = parkShortPrice(pPrice, 24) || 'Платная';
      notes.push(pPrice);
    } else {
      val = 'Платная';
    }
  } else if (isFree) {
    if (rawPrice && !/^бесплатно$/i.test(rawPrice)) {
      const cleaned = rawPrice
        .replace(/^бесплатно\s*/i, '')
        .replace(/^\((.*)\)$/, '$1')
        .trim();
      if (cleaned) notes.push(cleaned);
    }
  } else if (pPrice) {
    if (pPrice.length <= 28) {
      val = pPrice;
    } else {
      val = parkShortPrice(pPrice, 24) || '';
      notes.push(pPrice);
    }
  }
  if (pNote && !notes.some(x => x.toLowerCase() === pNote.toLowerCase())) {
    notes.push(pNote);
  }
  if (omitVal && val && val.toLowerCase() === omitVal.toLowerCase()) {
    val = '';
  }
  const note = notes.join(' · ');
  if (titleOverride && !val && !note) return '';
  if (!val && !note && pName === 'Парковка рядом') return '';
  return popRow({ ic: 'pkg', label: pName, val, note });
}

function parkDirHref({ ll, u, q } = {}) {
  if (Array.isArray(ll) && ll.length >= 2 && Number.isFinite(Number(ll[0])) && Number.isFinite(Number(ll[1]))) {
    return `https://www.google.com/maps/dir/?api=1&destination=${Number(ll[0])},${Number(ll[1])}&travelmode=driving`;
  }
  if (typeof u === 'string' && u) {
    const mAt = u.match(/@([-+]?\d+\.\d+),([-+]?\d+\.\d+)/);
    if (mAt) {
      return `https://www.google.com/maps/dir/?api=1&destination=${mAt[1]},${mAt[2]}&travelmode=driving`;
    }
    const mCoord = u.match(/[?&](?:destination|query|q)=([-+]?\d+\.\d+)(?:,|%2C)([-+]?\d+\.\d+)/i);
    if (mCoord) {
      return `https://www.google.com/maps/dir/?api=1&destination=${mCoord[1]},${mCoord[2]}&travelmode=driving`;
    }
    try {
      const parsed = new URL(u);
      const dest = parsed.searchParams.get('destination') || parsed.searchParams.get('query') || parsed.searchParams.get('q');
      if (dest && dest.trim()) {
        return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest.trim())}&travelmode=driving`;
      }
    } catch (e) {}
  }
  const destQ = String(q || 'Parking')
    .replace(/\([^)]*\d+\.\d+[^)]*\)/g, '')
    .trim();
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destQ || 'Parking')}&travelmode=driving`;
}

// Popover rendering & GPU translate3d positioning (zero per-frame layout reflows)
function clearMobilePopInline(pop) {
  if (pop.style.left) pop.style.left = '';
  if (pop.style.right) pop.style.right = '';
  if (pop.style.top) pop.style.top = '';
  if (pop.style.bottom) pop.style.bottom = '';
  if (pop.style.width) pop.style.width = '';
}

function setDesktopPopPos(pop, x, y) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  if (rx === _lastPopX && ry === _lastPopY) return;
  _lastPopX = rx;
  _lastPopY = ry;
  pop.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
}

function applyMobilePopPosition(pop) {
  const W = innerWidth;
  const cw = Math.min(460, Math.max(0, W - 32));
  const sidePx = Math.max(16, (W - cw) / 2) + 'px';
  const bottomVal = 'calc(env(safe-area-inset-bottom, 0px) + 12px)';
  if (pop.style.transform) pop.style.transform = '';
  _lastPopX = null;
  _lastPopY = null;
  if (pop.style.left !== sidePx) pop.style.left = sidePx;
  if (pop.style.right !== sidePx) pop.style.right = sidePx;
  if (pop.style.top !== 'auto') pop.style.top = 'auto';
  if (pop.style.width !== 'auto') pop.style.width = 'auto';
  if (pop.style.bottom !== bottomVal) pop.style.bottom = bottomVal;
  const pr = pop.getBoundingClientRect();
  _popW = pr.width;
  _popH = pr.height;
  const popH = Math.round(pr.height);
  if (popH > 0 && _lastPopHVar !== popH) {
    _lastPopHVar = popH;
    document.documentElement.style.setProperty('--popH', popH + 'px');
  }
  return pr;
}

function armDesktopPopEdge() {
  if (!WIDE() || !S.POPLL || !S.map) return;
  const pop = $('#pop');
  if (!pop || !pop.classList.contains('on')) return;
  if (!_mcRect) _mcRect = S.map.getContainer().getBoundingClientRect();
  if (!_popW || !_popH) {
    _popW = pop.offsetWidth;
    _popH = pop.offsetHeight;
  }
  const pt = S.map.latLngToContainerPoint(S.POPLL);
  _popInitRawX = _mcRect.left + pt.x - _popW / 2;
  _popInitRawY = _mcRect.top + pt.y + 24;
  _popEdgeArmed = true;
}

export function refreshPopMetrics() {
  const pop = $('#pop');
  if (!pop || !S.map) return;
  _mcRect = S.map.getContainer().getBoundingClientRect();
  if (!pop.classList.contains('on')) return;
  if (WIDE()) {
    clearMobilePopInline(pop);
    _popW = pop.offsetWidth;
    _popH = pop.offsetHeight;
    _lastPopX = null;
    _lastPopY = null;
    if (_popEdgeArmed && S.POPLL) {
      const pt = S.map.latLngToContainerPoint(S.POPLL);
      _popInitRawX = _mcRect.left + pt.x - _popW / 2;
      _popInitRawY = _mcRect.top + pt.y + 24;
    }
    S.actions.syncCardStack && S.actions.syncCardStack();
  } else {
    applyMobilePopPosition(pop);
    S.actions.syncCardStack && S.actions.syncCardStack();
    layout({ fromStack: true });
  }
}

function desktopPopMinLeft() {
  let minLeft = (S.SW || 0) + 12;
  const sheet = $('#sheet');
  if (sheet && sheet.classList.contains('on')) {
    const sr = sheet.getBoundingClientRect();
    if (sr.width > 0 && sr.right > 0) {
      minLeft = Math.max(minLeft, Math.ceil(sr.right) + 12);
    }
  }
  return minLeft;
}

export function placePop() {
  const pop = $('#pop');
  if (!S.POPLL || !pop || !pop.classList.contains('on') || !S.map) return;
  if (!WIDE()) return;
  if (pop.style.left || pop.style.top || pop.style.right || pop.style.bottom || pop.style.width) {
    clearMobilePopInline(pop);
    _popW = pop.offsetWidth;
    _popH = pop.offsetHeight;
    _lastPopX = null;
    _lastPopY = null;
  }
  if (!_mcRect) _mcRect = S.map.getContainer().getBoundingClientRect();
  if (!_popW || !_popH) {
    _popW = pop.offsetWidth;
    _popH = pop.offsetHeight;
  }
  const minLeft = desktopPopMinLeft();
  const maxLeft = Math.max(minLeft, innerWidth - _popW - 10);
  const minTop = S.topH + 10;
  const maxTop = Math.max(minTop, innerHeight - _popH - 10);
  const pt = S.map.latLngToContainerPoint(S.POPLL);
  const pinX = _mcRect.left + pt.x;
  const pinY = _mcRect.top + pt.y;
  const rawX = pinX - _popW / 2;
  const rawY = pinY + 24;

  if (_popEdgeArmed && !_popZoomAnim && !_popBlooming && !S.map._tripFlightActive) {
    const limMinX = Math.min(minLeft, _popInitRawX) - 2;
    const limMaxX = Math.max(maxLeft, _popInitRawX) + 2;
    const limMinY = Math.min(minTop, _popInitRawY) - 2;
    const limMaxY = Math.max(maxTop, _popInitRawY) + 2;
    const pinOut =
      pinX < minLeft - 6 ||
      pinX > innerWidth - 6 ||
      pinY < S.topH + 4 ||
      pinY > innerHeight - 6;
    if (
      pinOut ||
      rawX < limMinX ||
      rawX > limMaxX ||
      rawY < limMinY ||
      rawY > limMaxY
    ) {
      hidePop();
      return;
    }
  }

  const x = Math.max(minLeft, Math.min(maxLeft, rawX));
  const y = Math.min(maxTop, Math.max(minTop, rawY));
  setDesktopPopPos(pop, x, y);
  if (_bkPopOpen && _bkPopFromPop) repositionBookingPopover();
}

export function schedPlacePop() {
  if (_placePopRaf || _popZoomAnim || !WIDE() || !S.POPLL) return;
  _placePopRaf = requestAnimationFrame(() => {
    _placePopRaf = 0;
    if (!_popZoomAnim) placePop();
  });
}

function clearPopMoreTimers() {
  if (_popMoreTimer) {
    clearTimeout(_popMoreTimer);
    _popMoreTimer = null;
  }
  if (_popMoreRaf) {
    cancelAnimationFrame(_popMoreRaf);
    _popMoreRaf = 0;
  }
  if (_popMoreRaf2) {
    cancelAnimationFrame(_popMoreRaf2);
    _popMoreRaf2 = 0;
  }
}

function cancelPopCloseAnim() {
  if (_popCloseTimer) {
    clearTimeout(_popCloseTimer);
    _popCloseTimer = null;
  }
  const anim = _popCloseAnim;
  _popCloseAnim = null;
  if (anim) {
    try {
      anim.onfinish = null;
      anim.oncancel = null;
      anim.cancel();
    } catch (e) {}
  }
  const pop = $('#pop');
  if (pop) {
    pop.style.pointerEvents = '';
    const popIn = pop.querySelector('.pop-in');
    if (popIn) {
      popIn.style.opacity = '';
      popIn.style.scale = '';
    }
  }
}

function clearPopBloomState() {
  if (_popAnimEndTimer) {
    clearTimeout(_popAnimEndTimer);
    _popAnimEndTimer = null;
  }
  if (_popBlooming) {
    _popBlooming = false;
    if (!S.map || !S.map._tripFlightActive) {
      document.body.classList.remove('map-moving');
    }
  }
}

function clearPopSwapState() {
  if (_popSwapRaf) {
    cancelAnimationFrame(_popSwapRaf);
    _popSwapRaf = 0;
  }
  if (_popSwapTimer) {
    clearTimeout(_popSwapTimer);
    _popSwapTimer = null;
  }
  const pop = $('#pop');
  if (pop) pop.classList.remove('pop-swap');
}

function clearHiddenPopTip() {
  if (_popHiddenTipEl) {
    _popHiddenTipEl.classList.remove('pop-hide-tip');
    _popHiddenTipEl = null;
  }
}

function hidePopMarkerTip(ll) {
  clearHiddenPopTip();
  const groups = [S.lyrSights, S.lyrBases, S.lyrView];
  let selTip = null;
  let nearTip = null;
  let nearD = 0.03;
  for (const grp of groups) {
    if (!grp || typeof grp.eachLayer !== 'function') continue;
    grp.eachLayer(m => {
      if (!m || typeof m.getTooltip !== 'function') return;
      const tt = m.getTooltip();
      const tel = tt && typeof tt.getElement === 'function' ? tt.getElement() : null;
      if (!tel) return;
      const mel = typeof m.getElement === 'function' ? m.getElement() : null;
      if (!selTip && mel && mel.querySelector && mel.querySelector('.sel')) {
        selTip = tel;
        return;
      }
      if (ll && typeof m.getLatLng === 'function') {
        const mll = m.getLatLng();
        if (mll) {
          const d = hv(ll, [mll.lat, mll.lng]);
          if (d < nearD) {
            nearD = d;
            nearTip = tel;
          }
        }
      }
    });
  }
  const target = selTip || nearTip;
  if (target) {
    target.classList.add('pop-hide-tip');
    _popHiddenTipEl = target;
  }
}

export async function showPop(bi, si, opts = {}) {
  const seq = ++_popSeq;
  const tripSeq = getTripSeq();
  const savedPrev = _pendingPrev;
  _pendingPrev = null;
  const ob = typeof bi === 'object' && bi !== null;
  const keepZoom = !!(opts && opts.keepZoom) || !!(ob && bi.keepZoom);
  if (!D.placesExtraLoaded && (!ob || bi.pk || bi.hub)) {
    try {
      await ensurePlacesExtra(S.TRIP);
    } catch (e) {}
    if (seq !== _popSeq || tripSeq !== getTripSeq()) return;
  }
  if (!ob && (!D.B[bi] || !D.B[bi].all[si])) return;

  const pop = $('#pop');
  const map = S.map;
  if (!pop || !map) return;
  _popEdgeArmed = false;

  // Cancel any in-flight mobile close fade cleanly so rapid re-open starts fresh
  if (_popCloseAnim || _popCloseTimer) {
    cancelPopCloseAnim();
    pop.classList.remove('on', 'pop-anim', 'pop-swap');
  }

  // Capture open state BEFORE modifying classList so S.PREV is never overwritten when switching A -> B
  const wasOpen = pop.classList.contains('on');
  const isMobileSwap = !WIDE() && wasOpen && pop.style.visibility !== 'hidden';
  if (keepZoom) {
    S.PREV = null;
  } else if (!wasOpen) {
    S.PREV = savedPrev || { c: map.getCenter(), z: map.getZoom() };
  }

  selDn(ob ? (bi.hub ? `${bi.hub.bi}_${bi.hub.si}` : null) : `${bi}_${si}`);
  delete pop.dataset.vp;

  let ll;
  let title;
  const dayFallbackCc = S.DAY && D.DAYPLAN[S.DAY] ? ctB(D.DAYPLAN[S.DAY].b) : (S.TRIP && S.TRIP.cc) || 'fr';

  if (ob) {
    ll = bi.vp ? bi.v.ll : bi.ll;
    title = bi.vp ? bi.v.n : bi.n;
    const cc = bi.cc || (bi.vp && bi.v.cc) || (bi.s && ctOfPlace(bi.s, dayFallbackCc)) || dayFallbackCc;
    pop.dataset.ctry = cc;

    if (bi.vp) {
      const v = bi.v;
      const dk = bi.d || '';
      pop.dataset.vp = '1';
      selVp(v.id);
      const vpTag = v.t === 'quick' ? 'По пути · 5–15 мин' : 'Дольше / в запас';
      const sub = [!S.DAY && dk ? dk : '', vpTag].filter(Boolean).join(' · ');
      const pkObj = vpParkObj(v);
      const tktRes = v.tkt ? buildTicketRow(null, null, !!pkObj, 'cam', v.tkt) : { html: '', booked: false, pill: null };
      const rows = [tktRes.html, pkObj ? buildParkRow(v.pk, pkObj) : ''];
      const tips = [];
      if (v.det) tips.push({ ic: 'car', label: 'Заезд', note: v.det });
      if (v.win) tips.push({ ic: 'srise', label: 'Свет и зима', note: v.win });
      const pkDir =
        v.pku || v.pk
          ? parkDirHref({
              ll: v.pk || (pkObj && pkObj.ll),
              u: v.pku,
              q: v.pkq || (pkObj && pkObj.n) || v.pkn || v.en || v.n
            })
          : '';
      const isPkFree = !!(pkObj && (pkObj.paid === 0 || pkObj.paid === false));
      const vHost = v.site ? siteHost(v.site) : '';
      const vSiteLbl = v.sitel || 'Официальный сайт';
      const acts = [
        popBtn({ href: pkDir, ic: 'pkg', label: 'Парковка', free: isPkFree, title: isPkFree ? 'Парковка · Бесплатно' : 'Парковка' }),
        popBtn({
          href: v.site,
          ic: 'web',
          label: 'Сайт',
          title: `${vSiteLbl}${vHost ? ' · ' + vHost : ''}`
        }),
        popBtn({ href: vpMapUrl(v), ic: 'pin', label: 'Google Maps', primary: true })
      ];
      pop.innerHTML = buildPopHtml({ icon: 'cam', title: v.n, sub, pills: tktRes.pills, desc: v.cam || '', rows, tips, acts });
    } else if (bi.xf) {
      const rows = [];
      const tips = [];
      const acts = [];
      let pills = [];
      let booked = false;
      let desc = bi.ds || '';
      let rawDesc = false;
      let xMap = bi.u || gSearchU(String(bi.n || '').replace(/^Пересадка\s*·\s*/, ''));
      let pkBtnHtml = '';
      let menuBtnHtml = '';
      let siteBtnHtml = '';
      let hasHubTkt = false;
      let hasHubTip = false;
      if (bi.hub && bi.hub.s) {
        const hs = bi.hub.s;
        const hName = hs[0];
        const pk = D.PARK[hName];
        const pki = getParkData(hName, pk);
        const hd = D.DESC[hName];
        const pr = D.PRICE[hName];
        const site = (D.SITE && D.SITE[hName]) || '';
        const rawMenu = (D.MENU && D.MENU[hName]) || '';
        const menu = rawMenu && (!site || normLinkUrl(rawMenu) !== normLinkUrl(site)) ? rawMenu : '';
        const siteMeta = (D.SITE_LABEL && D.SITE_LABEL[hName]) || 'Официальный сайт';
        const tktRes = buildTicketRow(hName, pr, !!(pk || pki), hs[3]);
        if (tktRes.pills && tktRes.pills.length) pills = tktRes.pills;
        if (tktRes.booked) booked = true;
        if (tktRes.html) {
          rows.push(tktRes.html);
          hasHubTkt = true;
        } else if (tktRes.pills && tktRes.pills.length) {
          hasHubTkt = true;
        }
        const pkRowHtml = buildParkRow(pk, pki);
        if (pkRowHtml) rows.push(pkRowHtml);
        if (hd && hd[1]) {
          desc = tktRes.booked ? stripBookedPrefix(hd[1]) : hd[1];
          rawDesc = true;
        }
        if (hd && hd[2]) {
          const isImp =
            hs[3] === 'fod' || hs[3] === 'cof' || hs[3] === 'mnt' || hs[3] === 'trn' || hs[3] === 'car' || hs[3] === 'pln';
          tips.push({ ic: isImp ? 'chk' : 'eye', label: isImp ? 'Важно' : 'Интересно', note: hd[2], rawNote: true });
          hasHubTip = true;
        }
        xMap = gm(hs) || xMap;
        if (pk || (pki && (pki.ll || pki.u || pki.q || pki.n))) {
          const hPkHref = parkDirHref({
            ll: (pki && pki.ll) || pk,
            u: pki && pki.u,
            q: (pki && (pki.q || pki.n)) || 'Parking ' + hName
          });
          const isPkFree = !!(pki && (pki.paid === 0 || pki.paid === false));
          pkBtnHtml = popBtn({
            href: hPkHref,
            ic: 'pkg',
            label: 'Парковка',
            free: isPkFree,
            title: isPkFree ? 'Парковка · Бесплатно' : 'Парковка'
          });
        }
        if (menu) {
          const mHost = siteHost(menu);
          menuBtnHtml = popBtn({
            href: menu,
            ic: 'fod',
            label: 'Меню',
            title: `Меню${mHost ? ' · ' + mHost : ''}`
          });
        }
        if (site) {
          const host = siteHost(site);
          siteBtnHtml = popBtn({
            href: site,
            ic: 'web',
            label: 'Сайт',
            title: `${siteMeta}${host ? ' · ' + host : ''}`
          });
        }
      }
      if (!hasHubTkt && bi.tkt) {
        const xfTkt = buildTicketRow(null, null, false, bi.ic, bi.tkt);
        if (xfTkt.pills && xfTkt.pills.length && !pills.length) pills = xfTkt.pills;
        if (xfTkt.booked) booked = true;
        if (xfTkt.html) rows.push(xfTkt.html);
      }
      if (!hasHubTip && bi.tip) {
        tips.push({ ic: 'chk', label: 'Важно', note: bi.tip });
      }
      acts.push(
        pkBtnHtml,
        menuBtnHtml,
        siteBtnHtml,
        popBtn({ href: xMap, ic: 'pin', label: 'Google Maps', primary: true })
      );
      const sub = [!S.DAY && bi.d ? bi.d : '', cleanPopSub(bi.dr, { booked, pills })].filter(Boolean).join(' · ');
      pop.innerHTML = buildPopHtml({ icon: bi.ic || 'xf', title: bi.n, sub, pills, desc, rawDesc, rows, tips, acts });
    } else if (bi.mid) {
      const mMap = bi.u || gSearchU(bi.n);
      const sub = [!S.DAY && bi.d ? bi.d : '', bi.dr].filter(Boolean).join(' · ');
      pop.innerHTML = buildPopHtml({
        icon: bi.ic || 'cbl',
        title: bi.n,
        sub,
        desc: bi.ds || '',
        acts: [popBtn({ href: mMap, ic: 'pin', label: 'Google Maps', primary: true })]
      });
    } else {
      const pki = getParkData(bi.s, ll);
      const pkData =
        bi.p != null || bi.paid != null
          ? {
              n: (pki && pki.n) || bi.dr || bi.n,
              p: bi.p,
              paid: bi.paid,
              note: bi.note || (pki && pki.note),
              u: bi.u || (pki && pki.u),
              q: bi.q || (pki && pki.q)
            }
          : pki;
      const pkTitle = (pkData && pkData.n) || bi.n || 'Парковка';
      title = pkTitle;
      const pkQ = (pkData && pkData.q) || bi.q || pkTitle;
      const pkUrl = bi.u || (pkData && pkData.u) || gSearchU(pkQ);
      const gNav = parkDirHref({ ll: (pkData && pkData.ll) || ll, u: bi.u || (pkData && pkData.u), q: pkQ });
      const subMeta =
        bi.dr && bi.dr !== pkTitle && !pkTitle.includes(bi.dr)
          ? bi.dr
          : bi.s
            ? nm(bi.s)
            : 'Парковка';
      const sub = [!S.DAY && bi.d ? bi.d : '', subMeta].filter(Boolean).join(' · ');
      const pkIsPaid = pkData && (pkData.paid === 1 || pkData.paid === true);
      const pkRawP = pkData && pkData.p ? stripPopFreeBadge(pkData.p) : '';
      const pkPill = pkIsPaid && pkRawP ? makePopPill(parkShortPrice(pkRawP, 22)) : null;
      const pkRowHtml = pkData ? buildParkRow(ll, pkData, 'Тариф парковки', pkPill ? pkPill.label : '') : '';
      const rawDesc = bi.near && (pkRowHtml || pkPill) ? `Парковка для: ${bi.near}.` : bi.ds || '';
      const noteLow = ((pkData && pkData.note) || '').toLowerCase();
      const descDup =
        (pkRowHtml || pkPill) &&
        !bi.near &&
        rawDesc &&
        (noteLow.includes(rawDesc.toLowerCase()) ||
          (rawDesc.toLowerCase().includes(pkTitle.toLowerCase()) && (!noteLow || rawDesc.toLowerCase().includes(noteLow))));
      const descTxt = descDup ? '' : rawDesc;
      pop.innerHTML = buildPopHtml({
        icon: 'pkg',
        title: pkTitle,
        sub,
        pill: pkPill,
        desc: descTxt,
        rows: [pkRowHtml],
        acts: [
          popBtn({ href: pkUrl, ic: 'pin', label: 'На карте' }),
          popBtn({ href: gNav, ic: 'car', label: 'Маршрут', primary: true })
        ]
      });
    }
  } else {
    const b = D.B[bi];
    const s = b.all[si];
    const en = si < b.en.length;
    ll = [s[1], s[2]];
    title = nm(s[0]);
    pop.dataset.ctry = ctP(s, bi);
    const pk = D.PARK[s[0]];
    const pki = getParkData(s[0], pk);
    const isFood = s[3] === 'fod' || s[3] === 'cof';
    const site = (D.SITE && D.SITE[s[0]]) || '';
    const rawMenu = (D.MENU && D.MENU[s[0]]) || '';
    const menu = rawMenu && (!site || normLinkUrl(rawMenu) !== normLinkUrl(site)) ? rawMenu : '';
    const siteMeta = (D.SITE_LABEL && D.SITE_LABEL[s[0]]) || 'Официальный сайт';
    const d = D.DESC[s[0]];
    const pr = D.PRICE[s[0]];
    const tktRes = buildTicketRow(s[0], pr, !!(pk || pki), s[3]);
    const cleanLoc = cleanPopSub(s[5], { booked: tktRes.booked, pills: tktRes.pills });
    const fallbackLoc = en ? 'по дороге в ' + shortN(b.n) : shortN(b.n);
    const sub = [!S.DAY && s[4] ? s[4] : '', cleanLoc || fallbackLoc].filter(Boolean).join(' · ');
    const rawDescStr = d && d[1] ? (tktRes.booked ? stripBookedPrefix(d[1]) : d[1]) : '';
    const rows = [tktRes.html, buildParkRow(pk, pki)];
    const tips = [];
    if (d && d[2]) {
      const isImp = isFood || s[3] === 'mnt' || s[3] === 'trn' || s[3] === 'car' || s[3] === 'pln';
      tips.push({ ic: isImp ? 'chk' : 'eye', label: isImp ? 'Важно' : 'Интересно', note: d[2], rawNote: true });
    }
    const hasPark = !!(pk || (pki && (pki.ll || pki.u || pki.q || pki.n)));
    const pkHref = hasPark
      ? parkDirHref({
          ll: (pki && pki.ll) || pk,
          u: pki && pki.u,
          q: (pki && (pki.q || pki.n)) || 'Parking ' + s[0]
        })
      : '';
    const isPkFree = !!(pki && (pki.paid === 0 || pki.paid === false));
    const host = site ? siteHost(site) : '';
    const menuHost = menu ? siteHost(menu) : '';
    const acts = [
      popBtn({
        href: pkHref,
        ic: 'pkg',
        label: 'Парковка',
        free: isPkFree,
        title: isPkFree ? 'Парковка · Бесплатно' : 'Парковка'
      }),
      popBtn({
        href: menu,
        ic: 'fod',
        label: 'Меню',
        title: `Меню${menuHost ? ' · ' + menuHost : ''}`,
        aria: `Меню${menuHost ? ' ' + menuHost : ''}`
      }),
      popBtn({
        href: site,
        ic: 'web',
        label: 'Сайт',
        title: `${siteMeta}${host ? ' · ' + host : ''}`,
        aria: `${siteMeta}${host ? ' ' + host : ''}`
      }),
      popBtn({ href: gm(s), ic: 'pin', label: 'Google Maps', primary: true })
    ];
    pop.innerHTML = buildPopHtml({
      icon: s[3] || 'pin',
      title,
      sub,
      pills: tktRes.pills,
      desc: rawDescStr,
      rawDesc: true,
      rows,
      tips,
      acts
    });
  }

  if (S.SELT) {
    map.removeLayer(S.SELT);
    S.SELT = null;
  }
  hidePopMarkerTip(ll);

  S.POPLL = ll;
  if (WIDE() || isMobileSwap) {
    document.body.classList.add('pop-open');
  }
  if (_popAnimRaf) {
    cancelAnimationFrame(_popAnimRaf);
    _popAnimRaf = 0;
  }
  clearPopMoreTimers();
  clearPopBloomState();
  clearPopSwapState();
  pop.classList.remove('pop-anim');
  if (isMobileSwap) {
    pop.style.visibility = '';
    pop.style.pointerEvents = '';
    pop.style.transformOrigin = '';
    pop.classList.add('on');
  } else {
    pop.style.visibility = 'hidden';
    pop.style.pointerEvents = 'none';
    if (!wasOpen) pop.classList.add('on');
  }
  const closeBtn = pop.querySelector('.px, .x');
  if (closeBtn) closeBtn.onclick = closePop;
  pop.querySelectorAll('[data-bk-place]').forEach(bkBtn => {
    bkBtn.onclick = e => {
      e.preventDefault();
      e.stopPropagation();
      openBookingPopover(bkBtn.dataset.bkPlace, bkBtn);
    };
  });
  const moreBtn = pop.querySelector('.pop-more-btn');
  if (moreBtn) {
    moreBtn.onclick = e => {
      e.stopPropagation();
      const body = pop.querySelector('.pop-more-body');
      if (!body) return;
      clearPopMoreTimers();
      const next = moreBtn.getAttribute('aria-expanded') !== 'true';
      moreBtn.setAttribute('aria-expanded', next ? 'true' : 'false');

      if (next) {
        body.classList.remove('pop-more-open');
        body.hidden = false;
        let d = 35;
        body.querySelectorAll('.pop-row').forEach(row => {
          const ri = row.querySelector('.pop-ri');
          const rt = row.querySelector('.pop-rt');
          const rn = row.querySelector('.pop-rn');
          const dRow = Math.min(480, d);
          row.style.setProperty('--pop-d', dRow + 'ms');
          if (ri) ri.style.setProperty('--pop-d', dRow + 'ms');
          if (rt) rt.style.setProperty('--pop-d', dRow + 'ms');
          if (ri || rt) d += 75;
          if (rn) {
            rn.style.setProperty('--pop-d', Math.min(480, d) + 'ms');
            d += 85;
          }
        });
        if (RM()) {
          body.classList.add('pop-more-open');
          refreshPopMetrics();
          if (WIDE()) placePop();
          return;
        }
        _popMoreRaf = requestAnimationFrame(() => {
          _popMoreRaf = 0;
          if (seq !== _popSeq || !body.isConnected) return;
          _popMoreRaf2 = requestAnimationFrame(() => {
            _popMoreRaf2 = 0;
            if (seq !== _popSeq || !body.isConnected) return;
            body.classList.add('pop-more-open');
            const syncAfter = () => {
              if (seq !== _popSeq || !pop.classList.contains('on')) return;
              refreshPopMetrics();
              if (WIDE()) placePop();
            };
            const onExpandEnd = ev => {
              if (ev.target !== body || ev.propertyName !== 'grid-template-rows') return;
              body.removeEventListener('transitionend', onExpandEnd);
              if (_popMoreTimer) {
                clearTimeout(_popMoreTimer);
                _popMoreTimer = null;
              }
              syncAfter();
            };
            body.addEventListener('transitionend', onExpandEnd);
            _popMoreTimer = setTimeout(() => {
              _popMoreTimer = null;
              body.removeEventListener('transitionend', onExpandEnd);
              syncAfter();
            }, 420);
          });
        });
      } else {
        if (RM() || !body.classList.contains('pop-more-open')) {
          body.classList.remove('pop-more-open');
          body.hidden = true;
          refreshPopMetrics();
          if (WIDE()) placePop();
          return;
        }
        const onCollapseEnd = ev => {
          if (ev.target !== body || ev.propertyName !== 'grid-template-rows') return;
          finishCollapse();
        };
        const finishCollapse = () => {
          if (_popMoreTimer) {
            clearTimeout(_popMoreTimer);
            _popMoreTimer = null;
          }
          body.removeEventListener('transitionend', onCollapseEnd);
          if (seq !== _popSeq || !body.isConnected) return;
          if (moreBtn.getAttribute('aria-expanded') === 'false') {
            body.hidden = true;
            refreshPopMetrics();
            if (WIDE()) placePop();
          }
        };
        body.addEventListener('transitionend', onCollapseEnd);
        body.classList.remove('pop-more-open');
        _popMoreTimer = setTimeout(finishCollapse, 400);
      }
    };
  }

  const W = innerWidth;
  const H = innerHeight;
  let cx;
  let cy;
  let tx = 0;
  let ty = 0;
  if (!_mcRect) _mcRect = map.getContainer().getBoundingClientRect();

  if (WIDE()) {
    clearMobilePopInline(pop);
    _popW = pop.offsetWidth;
    _popH = pop.offsetHeight;
    const minLeft = desktopPopMinLeft();
    const maxLeft = Math.max(minLeft, W - _popW - 10);
    cx = (minLeft + W) / 2;
    cy = Math.max(S.topH + 40, (S.topH + H) / 2 - (_popH + 26) / 2);
    tx = Math.max(minLeft, Math.min(maxLeft, cx - _popW / 2));
    ty = Math.min(H - _popH - 10, Math.max(S.topH + 10, cy + 24));
    _lastPopX = null;
    _lastPopY = null;
    setDesktopPopPos(pop, tx, ty);
    S.actions.syncCardStack && S.actions.syncCardStack();
  } else {
    const pr = applyMobilePopPosition(pop);
    tx = pr.left;
    ty = pr.top;
    cx = W / 2;
    const overhang = S.DAY || S.LEGM ? 58 : 36;
    const topClear = S.topH + (document.body.classList.contains('sch-back-on') ? 48 : 0);
    cy = (topClear + Math.max(topClear + 40, pr.top - overhang)) / 2;
    if (isMobileSwap) {
      S.actions.syncCardStack && S.actions.syncCardStack({ fromPopSwap: true });
      layout({ fromStack: true, fromPopSwap: true, popH: pr.height });
    }
  }

  const setPopOrigin = (pinX, pinY, popL, popT, popW) => {
    const popIn = pop.querySelector('.pop-in');
    const ox = Math.max(12, Math.min(Math.max(12, popW - 12), pinX - popL));
    const oy = pinY - popT;
    pop.style.transformOrigin = '';
    if (popIn) popIn.style.transformOrigin = `${Math.round(ox)}px ${Math.round(oy)}px`;
  };

  let popRevealed = false;
  const revealPop = fromLivePin => {
    if (popRevealed || seq !== _popSeq || !pop.classList.contains('on') || !S.POPLL) return;
    popRevealed = true;
    if (fromLivePin) {
      _mcRect = map.getContainer().getBoundingClientRect();
      const pt = map.latLngToContainerPoint(S.POPLL);
      const pinX = _mcRect.left + pt.x;
      const pinY = _mcRect.top + pt.y;
      if (WIDE()) {
        placePop();
        setPopOrigin(pinX, pinY, _lastPopX != null ? _lastPopX : tx, _lastPopY != null ? _lastPopY : ty, _popW || 320);
      } else {
        const pr2 = applyMobilePopPosition(pop);
        setPopOrigin(pinX, pinY, pr2.left, pr2.top, pr2.width || 320);
      }
    } else {
      setPopOrigin(cx, cy, tx, ty, _popW || 320);
    }
    if (RM()) {
      if (!WIDE()) {
        document.body.classList.add('pop-open');
        S.actions.syncCardStack && S.actions.syncCardStack({ fromPopOpen: true });
        layout({ fromStack: true });
      }
      pop.style.visibility = '';
      pop.style.pointerEvents = '';
      return;
    }
    _popBlooming = true;
    cancelDeclutter();
    _popAnimRaf = requestAnimationFrame(() => {
      _popAnimRaf = 0;
      if (seq !== _popSeq || !pop.classList.contains('on')) return;
      cancelDeclutter();
      if (!WIDE()) {
        document.body.classList.add('pop-open');
        S.actions.syncCardStack && S.actions.syncCardStack({ fromPopOpen: true });
        layout({ fromStack: true });
      }
      pop.style.visibility = '';
      pop.style.pointerEvents = '';
      pop.classList.add('pop-anim');
      _popAnimEndTimer = setTimeout(() => {
        _popAnimEndTimer = null;
        _popBlooming = false;
        pop.classList.remove('pop-anim');
        if (!S.map || !S.map._tripFlightActive) {
          document.body.classList.remove('map-moving');
        }
        if (WIDE() && S.POPLL && seq === _popSeq && (!S.map || !S.map._tripFlightActive)) {
          if (!_popEdgeArmed) armDesktopPopEdge();
          else placePop();
        }
        schedDeclutter(0);
      }, 600);
    });
  };

  const z = Math.max(map.getZoom(), 14);
  const p = map.project(S.POPLL, z).subtract([cx - _mcRect.left - _mcRect.width / 2, cy - _mcRect.top - _mcRect.height / 2]);
  const targetCenter = map.unproject(p, z);

  if (isMobileSwap) {
    _popZoomAnim = false;
    if (!RM()) {
      _popSwapRaf = requestAnimationFrame(() => {
        _popSwapRaf = 0;
        if (seq !== _popSeq || !pop.classList.contains('on')) return;
        pop.classList.add('pop-swap');
        _popSwapTimer = setTimeout(() => {
          _popSwapTimer = null;
          pop.classList.remove('pop-swap');
        }, 300);
      });
    }
    glideMap(map, { center: targetCenter, zoom: z }, { anim: !RM() });
    if (RM()) schedDeclutter(0);
    return;
  }

  const curZoom = map.getZoom();
  const refZ = Math.min(curZoom, z);
  const pxDist = map.project(map.getCenter(), refZ).distanceTo(map.project(targetCenter, refZ));
  const ms = map.getSize();
  const visW = Math.max(240, ms.x - (S.SW || 0));
  const visH = Math.max(240, ms.y - (S.topH || 0) - (S.cardsH || 0));
  const viewSpan = Math.min(visW, visH);
  const dz = Math.abs(z - curZoom);
  const isLongFly = !RM() && (pxDist >= 0.25 * viewSpan || dz >= 0.35);

  if (RM()) {
    _popZoomAnim = false;
    glideMap(map, { center: targetCenter, zoom: z }, { anim: false });
    revealPop(true);
    if (WIDE() && seq === _popSeq) armDesktopPopEdge();
    schedDeclutter(0);
  } else if (isLongFly) {
    _popZoomAnim = true;
    const onFlightSettled = () => {
      if (seq !== _popSeq) return;
      _popZoomAnim = false;
      const needArm = !popRevealed;
      revealPop(true);
      if (needArm && WIDE() && seq === _popSeq) armDesktopPopEdge();
    };
    glideMap(
      map,
      { center: targetCenter, zoom: z },
      {
        anim: true,
        onDone: () => {
          map.off('flightend', onFlightSettled);
          onFlightSettled();
        }
      }
    );
    if (!popRevealed && map._tripFlightActive) {
      map.once('flightend', onFlightSettled);
    }
  } else {
    _popZoomAnim = false;
    revealPop(true);
    glideMap(
      map,
      { center: targetCenter, zoom: z },
      {
        anim: true,
        onDone: () => {
          if (seq !== _popSeq) return;
          if (WIDE() && S.POPLL) {
            placePop();
            armDesktopPopEdge();
          }
        }
      }
    );
  }
}

export function hidePop(opts = {}) {
  closeBookingPopover({ onlyIfFromPop: true });
  const instant = Boolean(opts && opts.instant);
  ++_popSeq;
  if (!_suppressFlyForPop) {
    ++_dotClickSeq;
    _pendingPrev = null;
  }
  _popZoomAnim = false;
  _popEdgeArmed = false;
  if (_placePopRaf) {
    cancelAnimationFrame(_placePopRaf);
    _placePopRaf = 0;
  }
  if (_popAnimRaf) {
    cancelAnimationFrame(_popAnimRaf);
    _popAnimRaf = 0;
  }
  clearPopMoreTimers();
  clearPopBloomState();
  clearPopSwapState();
  cancelPopCloseAnim();
  const pop = $('#pop');
  const popIn = pop && pop.querySelector('.pop-in');
  const wasShown = Boolean(pop && pop.classList.contains('on') && pop.style.visibility !== 'hidden');
  document.body.classList.remove('pop-open');
  clearHiddenPopTip();
  selDn(null);
  S.POPLL = null;
  S.PREV = null;
  _popW = 0;
  _popH = 0;
  _lastPopX = null;
  _lastPopY = null;
  if (S.SELT && S.map) {
    S.map.removeLayer(S.SELT);
    S.SELT = null;
    if (!_suppressFlyForPop) schedDeclutter(0);
  }
  window.dispatchEvent(new CustomEvent('eurotour:pop-closed'));
  const fromPopClose = wasShown && !WIDE() && !instant;
  S.actions.syncCardStack && S.actions.syncCardStack({ fromPopClose });
  if (!WIDE()) layout({ fromStack: true, fromPopClose });

  const finalizeHide = () => {
    if (!pop || !pop.isConnected || S.POPLL) return;
    delete pop.dataset.vp;
    pop.classList.remove('on', 'pop-anim', 'pop-swap');
    pop.style.visibility = '';
    pop.style.pointerEvents = '';
    pop.style.transformOrigin = '';
    pop.style.transform = '';
    if (popIn) {
      popIn.style.transformOrigin = '';
      popIn.style.opacity = '';
      popIn.style.scale = '';
    }
    clearMobilePopInline(pop);
  };

  if (wasShown && !instant && !WIDE() && !RM() && popIn && typeof popIn.animate === 'function') {
    pop.style.pointerEvents = 'none';
    pop.classList.remove('pop-anim');
    popIn.style.transformOrigin = '50% 50%';
    let finished = false;
    const anim = popIn.animate(
      [
        { opacity: 1, scale: '1' },
        { opacity: 0, scale: '0.94' }
      ],
      { duration: 280, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'forwards' }
    );
    const done = () => {
      if (finished) return;
      finished = true;
      if (_popCloseTimer) {
        clearTimeout(_popCloseTimer);
        _popCloseTimer = null;
      }
      if (_popCloseAnim === anim) _popCloseAnim = null;
      finalizeHide();
      try {
        anim.cancel();
      } catch (e) {}
    };
    _popCloseAnim = anim;
    anim.onfinish = done;
    anim.oncancel = () => {
      if (_popCloseAnim === anim) _popCloseAnim = null;
    };
    _popCloseTimer = setTimeout(done, 340);
    return;
  }

  if (pop) finalizeHide();
}

export function closePop() {
  hidePop();
}

S.actions.hidePopInstant = () => hidePop({ instant: true });

// ═══ Interactive Booking Popover (#bkPop: B1 + Mini-QR from B2 when Vault unlocked) ═══

let _bkPopOpen = false;
let _bkPopSeq = 0;
let _bkPopPlace = '';
let _bkPopTrigger = null;
let _bkPopFromPop = false;
let _bkPopFromSheet = false;

const BK_QR_ICO =
  '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="5" height="5" x="3" y="3" rx="1"/><rect width="5" height="5" x="16" y="3" rx="1"/><rect width="5" height="5" x="3" y="16" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3"/><path d="M21 21v.01"/><path d="M12 7v3a2 2 0 0 1-2 2H7"/><path d="M3 12h.01"/><path d="M12 3h.01"/><path d="M12 16v.01"/><path d="M16 12h1"/><path d="M21 12v.01"/><path d="M12 21v-1"/></svg>';
const BK_DOC_ICO =
  '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 13H8"/><path d="M16 17H8"/><path d="M16 13h-2"/></svg>';

function copyBkText(text, btn) {
  const val = String(text || '').trim();
  if (!val) return;
  const done = () => {
    if (btn) {
      btn.classList.add('copied');
      clearTimeout(btn._cpTimer);
      btn._cpTimer = setTimeout(() => btn.classList.remove('copied'), 1500);
    }
    showToast(`Скопировано: ${val}`, 2200);
  };
  const fallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = val;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      if (document.execCommand('copy')) done();
      ta.remove();
    } catch (e) {}
  };
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(val).then(done).catch(fallback);
  } else {
    fallback();
  }
}

function parseBookingPopoverData(placeName) {
  const t = (D.TICKET && D.TICKET[placeName]) || null;
  const idx = (D.IDX && D.IDX[placeName]) || null;
  const s = (idx && idx.s) || null;
  const bi = idx && Number.isFinite(idx.bi) ? idx.bi : 0;
  const dArr = (D.DESC && D.DESC[placeName]) || null;
  const legacyPr = (D.PRICE && D.PRICE[placeName]) || '';
  const siteUrl = (D.SITE && D.SITE[placeName]) || '';
  const isFood = Boolean(s && (s[3] === 'fod' || s[3] === 'cof'));
  const cc = s ? ctP(s, bi) : document.documentElement.dataset.ctry || (S.TRIP && S.TRIP.cc) || 'fr';

  const rawP = formatPopPrice(t ? t.p : legacyPr);
  const rawD = String((t && t.d) || '').trim();
  const rawN = String((t && t.n) || '').trim();
  const isPending = /^⏳/.test(rawP);
  const isHotelIncl = /бесплатно\s*\(отель\)|вкл\.\s*\(отель\)/i.test(rawP);
  const isPaid = /оплачен/i.test(rawP);
  const isBought = /куплен/i.test(rawP) || (POP_HAS_CURRENCY_RE.test(rawP) && /^✓/.test(rawP));

  let statusTitle = '✓ Бронь подтверждена';
  if (isPending) statusTitle = '⏳ Запрос отправлен';
  else if (isHotelIncl) statusTitle = '✓ Включено в отель';
  else if (isPaid) statusTitle = '✓ Бронь оплачена';
  else if (isBought) statusTitle = '✓ Билет куплен';

  const extraSearch = [rawD, rawN, rawP].filter(Boolean).join(' ');
  const vaultUnlocked = isVaultUnlocked();
  const vaultItem = vaultUnlocked ? getVaultMatchForPlace(placeName, extraSearch) : null;
  const vaultHint = !vaultUnlocked && hasVaultTicketHint(placeName, extraSearch);

  // Extract date (e.g. "Вт 02.02", "Пт 22.01", "Сб 06.02")
  const dateRe = /(?:^|[\s(✅✓·])((?:Пн|Вт|Ср|Чт|Пт|Сб|Вс)\s+\d{1,2}\.\d{2}|\d{1,2}\.\d{2})(?=$|[\s.,·):;–—-])/i;
  let dateStr = '';
  for (const src of [rawN, rawD, vaultItem && vaultItem.date, s && s[4]]) {
    if (!src) continue;
    const m = String(src).match(dateRe);
    if (m) {
      dateStr = m[1].trim();
      break;
    }
  }
  if (dateStr && !/^(?:Пн|Вт|Ср|Чт|Пт|Сб|Вс)\b/i.test(dateStr) && s && s[4]) {
    const dayKey = dateStr.replace(/^0(\d\.)/, '$1');
    const dp = D.DAYPLAN && D.DAYPLAN[dayKey];
    const dObj = dp && D.B[dp.b] && D.B[dp.b].days && D.B[dp.b].days.find(x => x.d === dayKey);
    if (dObj && dObj.wd) {
      const wd = dObj.wd.charAt(0).toUpperCase() + dObj.wd.slice(1);
      dateStr = `${wd} ${dateStr}`;
    }
  }

  // Extract time or time range (prefer explicit range matching booked start time)
  const pTimeM = rawP.match(/(\d{1,2}:\d{2}(?:[–-]\d{1,2}:\d{2})?)/);
  const pTime = pTimeM ? pTimeM[1] : '';
  const allTimes = `${rawD} ${rawN}`.match(/\d{1,2}:\d{2}(?:[–-]\d{1,2}:\d{2})?/g) || [];
  let timeStr = '';
  if (pTime) {
    const rangeMatch = allTimes.find(tm => tm.includes('–') || tm.includes('-') ? tm.startsWith(pTime) : false);
    timeStr = rangeMatch || pTime;
  } else {
    const dFirst = rawD.match(/(\d{1,2}:\d{2}(?:[–-]\d{1,2}:\d{2})?)/);
    timeStr = (dFirst && dFirst[1]) || (vaultItem && vaultItem.time) || (allTimes[0] || '');
  }
  const dateTimeVal = [dateStr, timeStr].filter(Boolean).join(' · ') || 'По расписанию';

  // Extract guests / tickets count
  const guestRe = /(\d+\s*(?:гост(?:ь|я|ей)|билет(?:а|ов)?))/i;
  let guestsStr = '';
  for (const src of [rawN, rawD]) {
    const m = src.match(guestRe);
    if (m) {
      guestsStr = m[1].trim();
      break;
    }
  }

  // Extract cost / check
  let costStr = '';
  if (isHotelIncl) {
    costStr = 'Вкл. (отель)';
  } else if (POP_HAS_CURRENCY_RE.test(rawP)) {
    costStr = rawP.replace(/^[✓✅⏳]\s*/, '').trim();
  } else {
    const extD = extractPriceFromDetail(rawD, legacyPr);
    if (extD.val) {
      costStr = extD.val;
    } else {
      const inlineCur = `${rawD} ${legacyPr}`.match(
        /((?:доплата\s+)?(?:~|≈)?(?:(?:€|CHF|₺)\s*\d[\d\s.,–-]*|\d[\d\s.,–-]*\s*(?:€|CHF|₺|Ft|HUF|TL|TRY))(?:\s*\/\s*чел\.?)?)/i
      );
      if (inlineCur) costStr = inlineCur[1].trim();
    }
  }

  let rightLabel = isFood ? 'ГОСТИ И ЧЕК' : 'СТОИМОСТЬ';
  let rightVal = '';
  if (guestsStr && costStr) {
    const dupGuest = /билет|гост|2\s*[×x]/i.test(costStr);
    rightVal = dupGuest ? costStr : `${guestsStr} · ${costStr}`;
  } else if (costStr) {
    rightVal = costStr;
    if (isFood) rightLabel = 'ЧЕК';
  } else if (guestsStr) {
    rightVal = guestsStr;
    rightLabel = 'ГОСТИ';
  } else if (vaultItem && vaultItem.badge) {
    rightVal = vaultItem.badge;
    rightLabel = 'СТАТУС';
  } else {
    rightLabel = 'СТАТУС';
    rightVal = isPending ? 'Ждём ответа' : 'Подтверждено';
  }

  // Extract phone number (from ticket detail/note or place description)
  const phonePool = [rawN, rawD, dArr && dArr[1], dArr && dArr[2]].filter(Boolean).join(' ');
  const phoneM = phonePool.match(/(\+\d{2}[\s-]?\d{2,4}(?:[\s-]?\d{2,4}){1,3})/);
  const phoneDisplay = phoneM ? phoneM[1].trim() : '';
  const phoneHref = phoneDisplay ? phoneDisplay.replace(/[^\d+]/g, '') : '';

  // Collect confirmation codes (Vault codes first, then public text refs like #371951, #83251, #10735)
  const codes = [];
  const seenCode = new Set();
  const pushCode = (label, value, copyVal = null) => {
    const v = String(value || '').trim();
    if (!v) return;
    const norm = v.toLowerCase().replace(/^#/, '');
    if (seenCode.has(norm)) return;
    seenCode.add(norm);
    codes.push({ label: String(label || '').trim(), value: v, copyVal: String(copyVal || v).trim() });
  };
  if (vaultItem) {
    const vCodes =
      Array.isArray(vaultItem.codes) && vaultItem.codes.length
        ? vaultItem.codes
        : vaultItem.primaryCode
          ? [vaultItem.primaryCode]
          : [];
    for (const c of vCodes) {
      if (c && c.value) pushCode(c.label || 'Код', c.value, c.value);
    }
  }
  const refRe = /(?:(Airbnb|Tripster|Zenchef|Booking|ÖBB|TGV)\s*)?#([A-Z0-9-]{4,})/gi;
  let rm;
  while ((rm = refRe.exec(`${rawD} ${rawN}`)) !== null) {
    const prov = rm[1] ? rm[1].trim() : 'Код';
    pushCode(prov, `#${rm[2]}`, rm[2]);
  }

  // Clean & deduplicate detail notes
  const cleanNoteSegments = rawStr => {
    if (!rawStr) return [];
    let sClean = stripBookedPrefix(rawStr).replace(/^✅\s*/, '').trim();
    if (phoneDisplay) {
      sClean = sClean
        .replace(new RegExp(`,?\\s*${phoneDisplay.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g'), '')
        .replace(/\(\s*\)/g, '')
        .trim();
    }
    const parts = [];
    let depth = 0;
    let buf = '';
    for (let i = 0; i < sClean.length; i++) {
      const ch = sClean[i];
      if (ch === '(') depth++;
      else if (ch === ')' && depth > 0) depth--;
      if (ch === '·' && depth === 0) {
        const seg = buf.trim();
        if (seg) parts.push(seg);
        buf = '';
      } else {
        buf += ch;
      }
    }
    if (buf.trim()) parts.push(buf.trim());
    const out = [];
    for (let seg of parts) {
      if (dateStr && seg.toLowerCase() === dateStr.toLowerCase()) continue;
      if (timeStr && seg.toLowerCase() === timeStr.toLowerCase()) continue;
      if (costStr && seg.toLowerCase() === costStr.toLowerCase()) continue;
      if (guestsStr && seg.toLowerCase() === guestsStr.toLowerCase()) continue;
      if (guestsStr && new RegExp(`^${guestsStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\(([^)]+)\\)$`, 'i').test(seg)) {
        const inner = seg.replace(new RegExp(`^${guestsStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\(([^)]+)\\)$`, 'i'), '$1').trim();
        if (inner) seg = inner;
      }
      if (costStr && seg.startsWith(costStr)) {
        const tail = seg
          .slice(costStr.length)
          .replace(POP_STRIP_FOR_TWO_RE, '')
          .replace(/^[\s·,-]+/, '')
          .trim();
        if (!tail) continue;
        seg = tail;
      }
      if (
        dateStr &&
        new RegExp(`^${dateStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i').test(seg)
      ) {
        continue;
      }
      if (/^(?:Airbnb|Tripster|Zenchef)\s*#[A-Z0-9-]+$/i.test(seg)) continue;
      if (seg) out.push(seg);
    }
    return out;
  };

  const noteList = [];
  const pushNote = txt => {
    let clean = String(txt || '')
      .replace(/,\s*\)/g, ')')
      .replace(/\(\s*,\s*/g, '(')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return;
    if (/^[а-яёa-z]/u.test(clean)) {
      clean = clean.charAt(0).toUpperCase() + clean.slice(1);
    }
    const low = clean.toLowerCase();
    if (noteList.some(x => x.toLowerCase().includes(low) || low.includes(x.toLowerCase()))) return;
    noteList.push(clean);
  };
  cleanNoteSegments(rawD).forEach(pushNote);
  cleanNoteSegments(rawN).forEach(pushNote);

  if (vaultItem && vaultItem.warn && noteList.length) {
    const normWords = s =>
      String(s || '')
        .toLowerCase()
        .replace(/ё/g, 'е')
        .match(/[a-zа-я0-9]{4,}/g) || [];
    const warnWords = new Set(normWords(vaultItem.warn));
    if (warnWords.size >= 3) {
      for (let i = noteList.length - 1; i >= 0; i--) {
        const ws = normWords(noteList[i]);
        if (ws.length >= 3) {
          let hit = 0;
          for (const w of ws) {
            if (warnWords.has(w)) hit++;
          }
          if (hit / ws.length >= 0.6) noteList.splice(i, 1);
        }
      }
    }
  }

  return {
    placeName,
    displayName: nm(placeName),
    cc,
    isPending,
    isHotelIncl,
    statusTitle,
    dateTimeVal,
    rightLabel,
    rightVal,
    phoneDisplay,
    phoneHref,
    codes,
    notes: noteList,
    siteUrl,
    vaultItem,
    vaultHint
  };
}

function positionBookingPopover(backdropEl, cardEl, triggerEl) {
  if (!cardEl) return;
  if (!WIDE()) {
    backdropEl.classList.remove('is-desk');
    cardEl.style.left = '';
    cardEl.style.top = '';
    cardEl.style.maxWidth = '';
    cardEl.style.transformOrigin = '';
    return;
  }
  backdropEl.classList.add('is-desk');
  const margin = 12;
  const gap = 10;
  const minFitW = 268;
  const vw = innerWidth;
  const vh = innerHeight;

  cardEl.style.maxWidth = '';
  let cw = cardEl.offsetWidth || 332;
  let ch = cardEl.offsetHeight || 240;

  let x = Math.round((vw - cw) / 2);
  let y = Math.round((vh - ch) / 2);
  let origX = '50%';
  let origY = 'top';

  const popHost = triggerEl && triggerEl.closest ? triggerEl.closest('#pop') : null;
  const sheetHost = !popHost && triggerEl && triggerEl.closest ? triggerEl.closest('#sheet') : null;

  if (popHost) {
    // Desktop map place card (#pop): dock cleanly BESIDE #pop so both stay fully visible!
    const hr = popHost.getBoundingClientRect();
    if (hr.width > 0 && hr.height > 0) {
      const sideMinLeft = desktopPopMinLeft();
      const rightAvail = vw - margin - (hr.right + gap);
      const leftAvailClear = hr.left - gap - sideMinLeft;
      const leftAvailVp = hr.left - gap - margin;

      if (rightAvail >= cw) {
        x = hr.right + gap;
        origX = '0%';
      } else if (leftAvailClear >= cw) {
        x = hr.left - gap - cw;
        origX = '100%';
      } else if (leftAvailVp >= cw) {
        x = hr.left - gap - cw;
        origX = '100%';
      } else if (Math.max(rightAvail, leftAvailVp) >= minFitW) {
        const goRight = rightAvail >= leftAvailVp;
        const avail = Math.floor(goRight ? rightAvail : leftAvailVp);
        cardEl.style.maxWidth = `${avail}px`;
        cw = cardEl.offsetWidth || avail;
        ch = cardEl.offsetHeight || ch;
        x = goRight ? hr.right + gap : hr.left - gap - cw;
        origX = goRight ? '0%' : '100%';
      } else {
        x = Math.max(margin, Math.min(vw - cw - margin, hr.left));
      }

      y = Math.max(margin, Math.min(vh - ch - margin, hr.top));
      const relY = ch > 0 ? Math.max(8, Math.min(92, Math.round(((hr.top + 36 - y) / ch) * 100))) : 16;
      origY = `${relY}%`;
    }
  } else if (sheetHost) {
    // Desktop Places list (#sheet): dock cleanly to the RIGHT of #sheet beside the clicked card!
    const sr = sheetHost.getBoundingClientRect();
    const plCard = triggerEl.closest('.pl') || triggerEl;
    const ar = plCard.getBoundingClientRect();
    if (sr.width > 0 && sr.height > 0) {
      const rightAvail = vw - margin - (sr.right + gap);
      if (rightAvail >= cw) {
        x = sr.right + gap;
        origX = '0%';
      } else if (rightAvail >= minFitW) {
        const avail = Math.floor(rightAvail);
        cardEl.style.maxWidth = `${avail}px`;
        cw = cardEl.offsetWidth || avail;
        ch = cardEl.offsetHeight || ch;
        x = sr.right + gap;
        origX = '0%';
      } else {
        x = Math.max(margin, Math.min(vw - cw - margin, ar.left));
      }
      const anchorTop = ar.height > 0 ? ar.top : sr.top;
      y = Math.max(margin, Math.min(vh - ch - margin, anchorTop));
      const relY = ch > 0 ? Math.max(8, Math.min(92, Math.round(((anchorTop + 24 - y) / ch) * 100))) : 16;
      origY = `${relY}%`;
    }
  } else if (triggerEl && typeof triggerEl.getBoundingClientRect === 'function') {
    const tr = triggerEl.getBoundingClientRect();
    if (tr.width > 0 && tr.height > 0) {
      const rightAvail = vw - margin - (tr.right + gap);
      if (rightAvail >= cw) {
        x = tr.right + gap;
        origX = '0%';
        y = Math.max(margin, Math.min(vh - ch - margin, tr.top));
        origY = '16%';
      } else {
        x = Math.max(margin, Math.min(vw - cw - margin, tr.left));
        const belowY = tr.bottom + 8;
        const aboveY = tr.top - ch - 8;
        if (belowY + ch <= vh - margin) {
          y = belowY;
          origY = 'top';
        } else if (aboveY >= margin) {
          y = aboveY;
          origY = 'bottom';
        } else {
          y = Math.max(margin, Math.min(vh - ch - margin, belowY));
          origY = 'top';
        }
      }
    }
  }

  cardEl.style.left = `${Math.round(x)}px`;
  cardEl.style.top = `${Math.round(y)}px`;
  cardEl.style.transformOrigin = `${origX} ${origY}`;
}

export function repositionBookingPopover() {
  if (!_bkPopOpen) return;
  const el = $('#bkPop');
  if (!el) return;
  const cardEl = el.querySelector('.bkp-card');
  if (!cardEl) return;
  const trig = _bkPopTrigger && _bkPopTrigger.isConnected ? _bkPopTrigger : null;
  positionBookingPopover(el, cardEl, trig);
}

function ensureBkPopEl() {
  let el = $('#bkPop');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'bkPop';
  el.className = 'bkp-backdrop';
  el.setAttribute('aria-hidden', 'true');
  document.body.appendChild(el);

  el.addEventListener('click', e => {
    if (e.target === el) {
      closeBookingPopover();
      return;
    }
    const closeBtn = e.target.closest('[data-bkp-close]');
    if (closeBtn) {
      e.stopPropagation();
      closeBookingPopover();
      return;
    }
    const copyBtn = e.target.closest('[data-bkp-copy]');
    if (copyBtn) {
      e.stopPropagation();
      copyBkText(copyBtn.dataset.bkpCopy, copyBtn);
      return;
    }
    const openVaultBtn = e.target.closest('[data-bkp-open-vault]');
    if (openVaultBtn) {
      e.stopPropagation();
      const itemId = openVaultBtn.dataset.bkpOpenVault;
      closeBookingPopover();
      if (itemId) openTicketViewer(itemId);
      return;
    }
    const unlockBtn = e.target.closest('[data-bkp-unlock]');
    if (unlockBtn) {
      e.stopPropagation();
      closeBookingPopover();
      openUnlockModal(unlockBtn);
    }
  });

  return el;
}

export function closeBookingPopover(opts = {}) {
  if (!_bkPopOpen) return false;
  if (opts && opts.onlyIfFromPop && !_bkPopFromPop) return false;
  if (opts && opts.onlyIfFromSheet && !_bkPopFromSheet) return false;
  _bkPopOpen = false;
  ++_bkPopSeq;
  if (_bkPopTrigger && _bkPopTrigger.isConnected) {
    _bkPopTrigger.setAttribute('aria-expanded', 'false');
  }
  _bkPopTrigger = null;
  _bkPopPlace = '';
  _bkPopFromPop = false;
  _bkPopFromSheet = false;
  document.body.classList.remove('bkp-open');
  const el = $('#bkPop');
  if (el) {
    el.classList.remove('on');
    el.setAttribute('aria-hidden', 'true');
  }
  return true;
}

export function openBookingPopover(placeName, triggerEl = null) {
  if (!placeName) return;
  if (_bkPopOpen && _bkPopPlace === placeName && triggerEl && _bkPopTrigger === triggerEl) {
    closeBookingPopover();
    return;
  }

  const seq = ++_bkPopSeq;
  if (_bkPopTrigger && _bkPopTrigger.isConnected) {
    _bkPopTrigger.setAttribute('aria-expanded', 'false');
  }

  const info = parseBookingPopoverData(placeName);
  const el = ensureBkPopEl();
  el.dataset.ctry = info.cc;

  const vItem = info.vaultItem;
  const hasQr = Boolean(vItem && Array.isArray(vItem.qrs) && vItem.qrs.length > 0);
  const hasPages = Boolean(vItem && Array.isArray(vItem.pages) && vItem.pages.length > 0);

  let qrRowHtml = '';
  if (hasQr) {
    const q0 = vItem.qrs[0];
    const qrRefCode = (q0 && q0.code) || (vItem.primaryCode && vItem.primaryCode.value) || '';
    const qrRefLbl = (q0 && q0.codeLabel) || (vItem.primaryCode && vItem.primaryCode.label) || 'Код билета';
    const qrTitle = (q0 && q0.label) || vItem.title || info.displayName;
    const qrCodeHtml = qrRefCode
      ? `<button type="button" class="bkp-code" data-bkp-copy="${escAttr(qrRefCode)}" aria-label="Скопировать код ${escAttr(qrRefCode)}"><small>${escH(qrRefLbl)}</small><code>${escH(qrRefCode)}</code><span class="bkp-cp-ic">${svgI('copy', '')}</span><span class="bkp-cp-ok">${svgI('ok', '')}</span></button>`
      : '';
    qrRowHtml =
      `<div class="bkp-qr-row">` +
      renderMiniQrHtml(vItem) +
      `<div class="bkp-qr-meta">` +
      `<div class="bkp-qr-ttl">${escH(qrTitle)}</div>` +
      (qrCodeHtml || `<div class="bkp-qr-sub">Нажмите на QR для полного экрана</div>`) +
      `</div>` +
      `</div>`;
  }

  const chipBtns = [];
  if (info.phoneDisplay) {
    chipBtns.push(
      `<a class="bkp-chip bkp-chip-tel" href="tel:${escAttr(info.phoneHref)}">${svgI('phone', '')}<span>${escH(info.phoneDisplay)}</span></a>`
    );
  }
  for (const c of info.codes) {
    if (hasQr && vItem && vItem.qrs[0] && vItem.qrs[0].code === c.value) continue;
    chipBtns.push(
      `<button type="button" class="bkp-code" data-bkp-copy="${escAttr(c.copyVal)}" aria-label="Скопировать ${escAttr(c.label || 'код')}: ${escAttr(c.value)}">` +
        (c.label ? `<small>${escH(c.label)}</small>` : '') +
        `<code>${escH(c.value)}</code>` +
        `<span class="bkp-cp-ic">${svgI('copy', '')}</span>` +
        `<span class="bkp-cp-ok">${svgI('ok', '')}</span>` +
        `</button>`
    );
  }
  const chipsHtml = chipBtns.length ? `<div class="bkp-chips">${chipBtns.join('')}</div>` : '';

  const notesHtml = info.notes.length
    ? `<div class="bkp-notes">${info.notes.map(n => `<div class="bkp-note">${escH(n)}</div>`).join('')}</div>`
    : '';

  const warnHtml =
    vItem && vItem.warn
      ? `<div class="bkp-warn${vItem.warnTone === 'warn' ? ' is-warn' : ''}">${escH(vItem.warn)}</div>`
      : '';

  const footBtns = [];
  let hasPrimary = false;
  if (vItem) {
    hasPrimary = true;
    const lbl = hasQr ? 'Открыть билет + QR' : hasPages ? 'Открыть QR / PDF' : 'Открыть бронь';
    const ico = hasQr ? BK_QR_ICO : hasPages ? BK_DOC_ICO : svgI('tkt', 'ic');
    footBtns.push(
      `<button type="button" class="btn btn-primary bkp-btn-pri" data-bkp-open-vault="${escAttr(vItem.id)}">${ico}<span>${lbl}</span></button>`
    );
  } else if (info.vaultHint) {
    hasPrimary = true;
    footBtns.push(
      `<button type="button" class="btn btn-primary bkp-btn-pri" data-bkp-unlock="1">${svgI('lock', 'ic')}<span>Открыть билет по ключу</span></button>`
    );
  }
  if (info.phoneHref) {
    footBtns.push(
      `<a class="btn ${hasPrimary ? 'btn-secondary' : 'btn-primary'} bkp-btn" href="tel:${escAttr(info.phoneHref)}">${svgI('phone', 'ic')}<span>Позвонить</span></a>`
    );
    if (!hasPrimary) hasPrimary = true;
  }
  if (info.siteUrl) {
    footBtns.push(
      `<a class="btn btn-secondary bkp-btn" href="${escAttr(info.siteUrl)}" target="_blank" rel="noopener">${svgI('web', 'ic')}<span>Сайт</span></a>`
    );
  }
  const footHtml = footBtns.length ? `<div class="bkp-foot">${footBtns.join('')}</div>` : '';

  const cardTone = info.isPending ? 'is-pend' : 'is-ok';
  el.innerHTML =
    `<div class="bkp-card ${cardTone}" role="dialog" aria-modal="true" aria-labelledby="bkpTitle">` +
    `<div class="bkp-hd">` +
    `<div class="bkp-hdt"><h3 id="bkpTitle">${escH(info.statusTitle)}</h3><p>${escH(info.displayName)}</p></div>` +
    `<button type="button" class="x" data-bkp-close="1" aria-label="Закрыть">${svgI('x', '')}</button>` +
    `</div>` +
    `<div class="bkp-bd">` +
    `<div class="bkp-grid">` +
    `<div class="bkp-cell"><span>ДАТА И ВРЕМЯ</span><b>${escH(info.dateTimeVal)}</b></div>` +
    `<div class="bkp-cell"><span>${escH(info.rightLabel)}</span><b>${escH(info.rightVal)}</b></div>` +
    `</div>` +
    qrRowHtml +
    chipsHtml +
    notesHtml +
    warnHtml +
    footHtml +
    `</div>` +
    `</div>`;

  _bkPopOpen = true;
  _bkPopPlace = placeName;
  _bkPopTrigger = triggerEl || null;
  _bkPopFromPop = Boolean(triggerEl && triggerEl.closest && triggerEl.closest('#pop'));
  _bkPopFromSheet = Boolean(triggerEl && triggerEl.closest && triggerEl.closest('#sheet'));
  if (_bkPopTrigger) _bkPopTrigger.setAttribute('aria-expanded', 'true');
  document.body.classList.add('bkp-open');
  el.setAttribute('aria-hidden', 'false');

  const cardEl = el.querySelector('.bkp-card');
  positionBookingPopover(el, cardEl, triggerEl);
  requestAnimationFrame(() => {
    if (_bkPopSeq !== seq || !_bkPopOpen) return;
    positionBookingPopover(el, cardEl, triggerEl);
    el.classList.add('on');
  });

  if (hasQr) {
    mountMiniQr(vItem, el, () => _bkPopSeq === seq && _bkPopOpen);
  }
}

export function refreshBookingPopoverIfOpen() {
  if (!_bkPopOpen || !_bkPopPlace) return;
  const place = _bkPopPlace;
  const trig = _bkPopTrigger && _bkPopTrigger.isConnected ? _bkPopTrigger : null;
  _bkPopTrigger = null;
  _bkPopPlace = '';
  openBookingPopover(place, trig);
}
