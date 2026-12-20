// Eurotour · Live weather (Open-Meteo batched primary + MET Norway fallback, per-trip TZ)

import { S, $, iso, TODAY, lsGet, lsSet } from './state.js';
import { svgI } from './icons.js';
import { D, getTripSeq, getTripCore } from './data.js';

const _wxByTrip = new Map();
const _wxBgLoading = new Set();

export const SRC = {
  'Франция': ['Météo-France', 'https://meteofrance.com/'],
  'Германия': ['DWD Wetter', 'https://www.dwd.de/'],
  'Швейцария': ['MeteoSwiss', 'https://www.meteoswiss.admin.ch/'],
  'Австрия': ['GeoSphere Austria', 'https://www.geosphere.at/'],
  'Австрия · Тироль': ['GeoSphere Austria', 'https://www.geosphere.at/'],
  'Австрия · Зальцкаммергут': ['GeoSphere Austria', 'https://www.geosphere.at/'],
  'Италия': ['Meteo Alto Adige', 'https://meteo.provincia.bz.it/'],
  'Венгрия': ['HungaroMet (OMSZ)', 'https://www.met.hu/'],
  'Турция': ['MGM Türkiye', 'https://www.mgm.gov.tr/']
};

export const CAM = {
  '1': ['Веб-камеры Jungfrau / First', 'https://www.jungfrau.ch/en-gb/live/webcams/'],
  '3': ['Перевалы Юж. Тироля', 'https://traffic.provincia.bz.it/'],
  '4': ['Перевалы Венето (Giau)', 'https://www.venetostrade.it/']
};

export const MT = {
  '1': { n: 'Гриндельвальд · First', ll: [46.6606, 8.0536], el: 2168 },
  '2': { n: 'Зёльден · Gaislachkogl', ll: [46.9425, 10.9675], el: 3048 },
  '3': { n: 'Сечеда · Одле', ll: [46.6001, 11.7243], el: 2519 },
  '4': { n: 'Тре Чиме · Auronzo', ll: [46.6122, 12.2939], el: 2320 },
  '5': { n: 'Дахштайн · Five Fingers', ll: [47.5286, 13.692], el: 2100 }
};

export const WC = c =>
  c == 0
    ? 'ясно'
    : c <= 2
      ? 'малооблачно'
      : c == 3
        ? 'пасмурно'
        : c <= 48
          ? 'туман'
          : c <= 57
            ? 'морось'
            : c <= 67
              ? 'дождь'
              : c <= 77
                ? 'снег'
                : c <= 82
                  ? 'ливни'
                  : c <= 86
                    ? 'снегопад'
                    : 'гроза';

export const WIP = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  cs: '<path d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41M15.947 12.65a4 4 0 0 0-5.925-4.128"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"/>',
  cl: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  fg: '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 17H7M17 21H9"/>',
  rn: '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 14v6M8 14v6M12 16v6"/>',
  sn: '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M8 15h.01M8 19h.01M12 17h.01M12 21h.01M16 15h.01M16 19h.01"/>',
  th: '<path d="M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973"/><path d="m13 12-3 5h4l-3 5"/>'
};

export const WI = c =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:17px;height:17px;vertical-align:-3px;margin-left:4px;color:var(--color-accent-600)">${
    WIP[
      c == 0
        ? 'sun'
        : c <= 2
          ? 'cs'
          : c == 3
            ? 'cl'
            : c <= 48
              ? 'fg'
              : c <= 67 || (c >= 80 && c <= 82)
                ? 'rn'
                : c <= 86 && c >= 71
                  ? 'sn'
                  : c >= 95
                    ? 'th'
                    : 'cl'
    ]
  }</svg>`;

export const WIc = c => WI(c).replace(/style="[^"]*"/, 'class="ic"');

export function normWxCode(wn) {
  const s = String(wn || '').toLowerCase();
  if (/гроз/.test(s)) return 95;
  if (/снег|сугроб|метел/.test(s)) return 71;
  if (/дожд|морос|сыро|ливн/.test(s)) return 61;
  if (/туман|дымк/.test(s)) return 45;
  if (/много солнца|ясно/.test(s)) return 0;
  if (/солн[ечц]/.test(s)) return 1;
  if (/облач|пасмур/.test(s)) return 3;
  return 2;
}

const SYM = s =>
  /thunder/.test(s)
    ? 95
    : /snow/.test(s)
      ? 71
      : /sleet/.test(s)
        ? 67
        : /showers/.test(s)
          ? 80
          : /rain/.test(s)
            ? 61
            : /fog/.test(s)
              ? 45
              : /partly/.test(s)
                ? 2
                : /cloudy/.test(s)
                  ? 3
                  : /fair/.test(s)
                    ? 1
                    : 0;

export function fmtD(x, k) {
  if (!x || !x.daily) return null;
  const j = x.daily.time.indexOf(k);
  if (j < 0) return null;
  const dl = x.daily;
  const pp = dl.precipitation_probability_max ? dl.precipitation_probability_max[j] : null;
  const mm = dl.precip_mm ? dl.precip_mm[j] : null;
  return {
    mx: Math.round(dl.temperature_2m_max[j]),
    mn: Math.round(dl.temperature_2m_min[j]),
    p: pp != null ? pp + '%' : mm != null ? (mm < 0.2 ? '0 мм' : Math.round(mm * 10) / 10 + ' мм') : null,
    c: WC(dl.weather_code[j]),
    w: dl.weather_code[j]
  };
}

function metDaily(j, tzOffset = 1) {
  const g = {};
  const off = Number.isFinite(tzOffset) ? tzOffset : 1;
  j.properties.timeseries.forEach(t => {
    const d = new Date(Date.parse(t.time) + off * 36e5);
    const k = d.toISOString().slice(0, 10);
    const h = d.getUTCHours();
    const o = g[k] || (g[k] = { mx: -99, mn: 99, mm: 0, c: [] });
    const T = t.data.instant.details.air_temperature;
    o.mx = Math.max(o.mx, T);
    o.mn = Math.min(o.mn, T);
    const n1 = t.data.next_1_hours;
    const n6 = t.data.next_6_hours;
    if (n1) {
      o.mm += n1.details.precipitation_amount || 0;
      o.h1 = 1;
    } else if (n6 && !o.h1) {
      o.mm += n6.details.precipitation_amount || 0;
    }
    const s = (n1 || n6 || {}).summary;
    if (s && h >= 8 && h <= 20) o.c.push(SYM(s.symbol_code));
  });
  const ks = Object.keys(g).filter(k => g[k].c.length);
  return {
    daily: {
      time: ks,
      temperature_2m_max: ks.map(k => g[k].mx),
      temperature_2m_min: ks.map(k => g[k].mn),
      precip_mm: ks.map(k => g[k].mm),
      weather_code: ks.map(k => {
        const c = g[k].c.sort((a, b) => a - b);
        return c[Math.floor(c.length * 0.6)];
      })
    }
  };
}

export function dayWx(i, d) {
  if (!S.WX || !S.WX.b) return '';
  const isEuro = !S.TRIP || S.TRIP.id === 'eurotour';
  const f = fmtD(S.WX.b[i], iso(d));
  const m = isEuro && MT[i] && S.WX.m && fmtD(S.WX.m[i], iso(d));
  if (!f) return '';
  return `<div class="sdw">${WIc(f.w)}<span><b>${f.mx}° / ${f.mn}°</b> ${f.c}${f.p != null ? ` · осадки ${f.p}` : ''}${m ? `<br><small>${MT[i].n} (${MT[i].el} м): ${m.mx}° / ${m.mn}°, ${m.c}</small>` : ''}</span></div>`;
}

export function srcLinks(i) {
  const b = D.B[i];
  if (!b) return '';
  const isEuro = !S.TRIP || S.TRIP.id === 'eurotour';
  const cKey = String(b.c || '');
  const s = SRC[cKey] || SRC[cKey.split(' · ')[0]] || ['Open-Meteo', 'https://open-meteo.com/'];
  const l = [`<a href="${s[1]}" target="_blank" rel="noopener">${s[0]}</a>`];
  if (isEuro && CAM[i]) l.push(`<a href="${CAM[i][1]}" target="_blank" rel="noopener">${CAM[i][0]}</a>`);
  if (isEuro && MT[i]) {
    const [a, o] = MT[i].ll;
    l.push(
      `<a href="https://www.meteoblue.com/ru/weather/week/${a.toFixed(3)}N${o.toFixed(3)}E" target="_blank" rel="noopener">Meteoblue · ${MT[i].n}</a>`
    );
  }
  return `<div class="src"><b>${isEuro ? 'Официальный прогноз и камеры' : 'Официальный прогноз'}</b>${l.join('')}<small>${
    S.WX
      ? `Прогноз в карточках: ${S.WX.src || 'Open-Meteo'}, обновлено ${new Date(S.WX.t).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
      : 'Живой прогноз появится за 16 дней до даты'
  }</small></div>`;
}

function isoForTrip(d, trip) {
  const [dd, mm] = String(d || '').split('.');
  const yr = (trip && trip.startIso && trip.startIso.slice(0, 4)) || '2027';
  return `${yr}-${String(mm || '01').padStart(2, '0')}-${String(dd || '01').padStart(2, '0')}`;
}

function paintTripWx(trip, wxObj) {
  if (!trip || !wxObj || !Array.isArray(wxObj.b)) return;
  const isActive = !!(S.TRIP && S.TRIP.id === trip.id);
  const core = getTripCore(trip.id) || (isActive ? D : null);
  const bases = (core && core.B) || [];
  if (!bases.length) return;
  const tripToday =
    isActive
      ? TODAY
      : S.ACTIVE_TODAY_TRIP && S.ACTIVE_TODAY_TRIP.id === trip.id
        ? S.ACTIVE_TODAY_KEY
        : null;

  bases.forEach((b, i) => {
    const ks = (b.days || []).map(d => isoForTrip(d.d, trip));
    if (!ks.length) return;
    const isTodayBase = !!(tripToday && b.days.some(d => d.d === tripToday));
    const k = isTodayBase ? isoForTrip(tripToday, trip) : ks[0];
    const f = fmtD(wxObj.b[i], k);
    if (!f) return;
    const all = ks.map(x => fmtD(wxObj.b[i], x)).filter(Boolean);
    const mx = Math.max(...all.map(x => x.mx));
    const mn = Math.min(...all.map(x => x.mn));
    const html =
      isTodayBase
        ? `<b class="v">сегодня ${f.mx}° / ${f.mn}°</b><small>${f.c}</small>`
        : `<b class="v">${mn === mx ? mx : `${mn}…${mx}`}°</b><small>${f.c}</small>`;

    const updateTile = el => {
      if (!el) return;
      el.innerHTML = html;
      const prev = el.previousElementSibling;
      if (prev && (prev.tagName === 'svg' || prev.tagName === 'SVG' || prev.hasAttribute('data-wx-ic'))) {
        prev.outerHTML = WIc(f.w);
      }
    };
    const scoped = document.querySelector(`[data-wx-trip="${trip.id}"][data-wx-b="${i}"]`);
    updateTile(scoped);
    if (isActive) {
      const legacy = $('#wx' + i);
      if (legacy && legacy !== scoped) updateTile(legacy);
    }
  });
}

export function paintWx() {
  if (S.TRIP) {
    if (S.WX && S.WX._tripId === S.TRIP.id) {
      _wxByTrip.set(S.TRIP.id, S.WX);
    } else {
      S.WX = _wxByTrip.get(S.TRIP.id) || null;
    }
  }
  const trips = Array.isArray(S.TRIPS) && S.TRIPS.length ? S.TRIPS : S.TRIP ? [S.TRIP] : [];
  for (let i = 0; i < trips.length; i++) {
    const t = trips[i];
    const wxObj = _wxByTrip.get(t.id) || (S.TRIP && S.TRIP.id === t.id && S.WX && (!S.WX._tripId || S.WX._tripId === t.id) ? S.WX : null);
    if (wxObj) paintTripWx(t, wxObj);
  }
  if (S.actions.refreshDayCard) S.actions.refreshDayCard();
  const sheet = $('#sheet');
  if (sheet && sheet.classList.contains('on') && !S.SGUIDE && S.actions.renderTab) {
    S.actions.renderTab();
  }
}

async function fetchTripWx(trip, bases) {
  const isEuro = !trip || trip.id === 'eurotour';
  const tzName = (trip && trip.tz) || 'Europe/Berlin';
  const tzOffset = trip && Number.isFinite(trip.tzOffset) ? trip.tzOffset : 1;
  const tzParam = encodeURIComponent(tzName);
  const q = (pts, el) =>
    `https://api.open-meteo.com/v1/forecast?latitude=${pts.map(p => p[0]).join(',')}&longitude=${pts.map(p => p[1]).join(',')}${el ? '&elevation=' + el.join(',') : ''}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&timezone=${tzParam}&forecast_days=16`;
  const mk = isEuro ? Object.keys(MT) : [];

  // Primary: Open-Meteo (batched requests, 6s AbortController timeout)
  const om = async () => {
    const ac = new AbortController();
    const to = setTimeout(() => ac.abort(), 6000);
    try {
      const baseReq = fetch(q(bases), { signal: ac.signal }).then(r => {
        if (!r.ok) throw new Error('OM HTTP ' + r.status);
        return r.json();
      });
      const mtReq = mk.length
        ? fetch(
            q(
              mk.map(k => MT[k].ll),
              mk.map(k => MT[k].el)
            ),
            { signal: ac.signal }
          )
            .then(r => (r.ok ? r.json() : []))
            .catch(() => [])
        : Promise.resolve([]);
      const [rb, rm] = await Promise.all([baseReq, mtReq]);
      const bArr = Array.isArray(rb) ? rb : rb && rb.daily ? [rb] : null;
      if (!bArr || bArr.length !== bases.length) throw new Error('OM unexpected payload');
      const m = {};
      if (mk.length) {
        (Array.isArray(rm) ? rm : rm && rm.daily ? [rm] : []).forEach((x, j) => {
          if (mk[j]) m[mk[j]] = x;
        });
      }
      return { b: bArr, m, src: 'Open-Meteo' };
    } finally {
      clearTimeout(to);
    }
  };

  // Fallback: MET Norway (shared 5s AbortController timeout)
  const met = async () => {
    const ac = new AbortController();
    const to = setTimeout(() => ac.abort(), 5000);
    try {
      const one = (ll, el) =>
        fetch(
          `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${ll[0].toFixed(3)}&lon=${ll[1].toFixed(3)}${el ? '&altitude=' + el : ''}`,
          { signal: ac.signal }
        )
          .then(r => {
            if (!r.ok) throw new Error('MET HTTP ' + r.status);
            return r.json();
          })
          .then(j => metDaily(j, tzOffset));
      const bRes = await Promise.allSettled(bases.map(ll => one(ll)));
      const b = bRes.map(r => (r.status === 'fulfilled' ? r.value : null));
      if (!b.some(Boolean)) throw new Error('MET all bases failed');
      const m = {};
      if (mk.length) {
        const mRes = await Promise.allSettled(mk.map(k => one(MT[k].ll, MT[k].el)));
        mRes.forEach((r, j) => {
          m[mk[j]] = r.status === 'fulfilled' ? r.value : null;
        });
      }
      return { b, m, src: 'MET Norway (yr.no)' };
    } finally {
      clearTimeout(to);
    }
  };

  let r;
  try {
    r = await om();
  } catch (e) {
    r = await met();
  }
  return { t: Date.now(), ...r };
}

async function loadBgTripWx(trip) {
  if (!trip || !trip.id || _wxBgLoading.has(trip.id)) return;
  const core = getTripCore(trip.id);
  const bases = core && Array.isArray(core.B) ? core.B.map(b => b.ll) : [];
  if (!bases.length) return;
  const isEuro = trip.id === 'eurotour';
  const wxKey = trip.wxKey || 'eurotour_wx3';
  const wxFallback = trip.wxFallback || (isEuro ? 'alps_wx3' : null);

  try {
    const cached = JSON.parse(lsGet(wxKey, wxFallback) || 'null');
    if (cached && Array.isArray(cached.b) && cached.b.length === bases.length) {
      cached._tripId = trip.id;
      _wxByTrip.set(trip.id, cached);
      paintTripWx(trip, cached);
      if (Date.now() - cached.t < 3 * 36e5) return;
    }
  } catch (e) {}

  if (navigator.onLine === false) return;
  _wxBgLoading.add(trip.id);
  try {
    const wxObj = await fetchTripWx(trip, bases);
    wxObj._tripId = trip.id;
    lsSet(wxKey, JSON.stringify(wxObj));
    _wxByTrip.set(trip.id, wxObj);
    paintTripWx(trip, wxObj);
  } catch (e) {
    // Silent background failure for secondary trip
  } finally {
    _wxBgLoading.delete(trip.id);
  }
}

export async function loadWx() {
  const trip = S.TRIP;
  const seq = getTripSeq();
  const isEuro = !trip || trip.id === 'eurotour';
  const wxKey = (trip && trip.wxKey) || 'eurotour_wx3';
  const wxFallback = (trip && trip.wxFallback) || (isEuro ? 'alps_wx3' : null);
  const bases = D.B.map(b => b.ll);

  S.WX = (trip && _wxByTrip.get(trip.id)) || null;
  S.WXERR = false;

  // Hydrate secondary trips in unified overview rail in parallel
  if (Array.isArray(S.TRIPS)) {
    for (let i = 0; i < S.TRIPS.length; i++) {
      const other = S.TRIPS[i];
      if (other && (!trip || other.id !== trip.id)) loadBgTripWx(other);
    }
  }

  if (!bases.length) return;

  try {
    const cached = JSON.parse(lsGet(wxKey, wxFallback) || 'null');
    if (cached && Array.isArray(cached.b) && cached.b.length === bases.length) {
      if (trip) cached._tripId = trip.id;
      S.WX = cached;
      if (trip) _wxByTrip.set(trip.id, cached);
      paintWx();
      if (Date.now() - cached.t < 3 * 36e5) return;
    }
  } catch (e) {}

  if (navigator.onLine === false) {
    S.WXERR = true;
    if (S.actions.refreshDayCard) S.actions.refreshDayCard();
    return;
  }

  try {
    const wxObj = await fetchTripWx(trip, bases);
    if (trip) wxObj._tripId = trip.id;
    lsSet(wxKey, JSON.stringify(wxObj));
    if (trip) _wxByTrip.set(trip.id, wxObj);
    if (seq !== getTripSeq()) return;
    S.WXERR = false;
    S.WX = wxObj;
    paintWx();
  } catch (e) {
    if (seq !== getTripSeq()) return;
    S.WXERR = true;
    if (S.WX) {
      paintWx();
    } else if (S.actions.refreshDayCard) {
      S.actions.refreshDayCard();
    }
  }
}

let _wxOnlineBound = false;
export function initWeather() {
  if (!_wxOnlineBound) {
    _wxOnlineBound = true;
    addEventListener('online', () => {
      S.WXERR = false;
      loadWx();
    });
  }
  loadWx();
}
