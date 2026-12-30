// Eurotour · офлайн-режим (atomic shell v172 + strict cache-first tiles)
const V = 'eurotour-shell-v172';
const PRE = 'tiles-pre';
const RT = 'tiles-rt';
const MAX_RT = 1500;
const NAV_TIMEOUT_MS = 1500;

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon.ico',
  './icon-32.png',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  './vendor/leaflet.min.js',
  './vendor/leaflet.min.css',
  './fonts/onest-cyrillic.woff2',
  './fonts/onest-latin-ext.woff2',
  './fonts/onest-latin.woff2',
  './css/tokens.css',
  './css/layout.css',
  './css/components.css',
  './css/map.css',
  './css/vault.css',
  './js/main.js',
  './js/state.js',
  './js/data.js',
  './js/geo.js',
  './js/icons.js',
  './js/route-anim.js',
  './js/map.js',
  './js/declutter.js',
  './js/elev-chart.js',
  './js/ui-cards.js',
  './js/ui-sheet.js',
  './js/weather.js',
  './js/gps.js',
  './js/offline.js',
  './js/vault.js',
  './js/sync.js',
  './data/trips.json',
  './data/itinerary.json',
  './data/routes.json',
  './data/places-extra.json',
  './data/viewpoints.json',
  './data/guide.json',
  './data/basemap.json',
  './data/istanbul/itinerary.json',
  './data/istanbul/routes.json',
  './data/istanbul/places-extra.json',
  './data/istanbul/viewpoints.json',
  './data/istanbul/guide.json',
  './data/vault/a_15147d41dad2.enc',
  './data/vault/a_1e5a568736af.enc',
  './data/vault/a_20282ed477a6.enc',
  './data/vault/a_203b33008b22.enc',
  './data/vault/a_221525deb8db.enc',
  './data/vault/a_22a4ccc144d2.enc',
  './data/vault/a_315e544e078f.enc',
  './data/vault/a_3655715b18be.enc',
  './data/vault/a_428afaa578d0.enc',
  './data/vault/a_4766374a6910.enc',
  './data/vault/a_52a32bbed29c.enc',
  './data/vault/a_6176009bb311.enc',
  './data/vault/a_62141ad8d15b.enc',
  './data/vault/a_665ac840c805.enc',
  './data/vault/a_6eba2c4ab4f3.enc',
  './data/vault/a_725532c7da63.enc',
  './data/vault/a_73ab536fd80c.enc',
  './data/vault/a_7a33d0d02766.enc',
  './data/vault/a_7baf3fd9bf2b.enc',
  './data/vault/a_7bffec05b824.enc',
  './data/vault/a_7d42491caa77.enc',
  './data/vault/a_847521861689.enc',
  './data/vault/a_908c25278774.enc',
  './data/vault/a_91b3656301e0.enc',
  './data/vault/a_9ac387bf100f.enc',
  './data/vault/a_a704da63cbf1.enc',
  './data/vault/a_a9e5c337aeea.enc',
  './data/vault/a_af07c8e7a093.enc',
  './data/vault/a_bddc0647f7e1.enc',
  './data/vault/a_c5705242e6cf.enc',
  './data/vault/a_d280a711f830.enc',
  './data/vault/a_d3e811e1022e.enc',
  './data/vault/a_df06f5b82d2f.enc',
  './data/vault/a_df08beedee0e.enc',
  './data/vault/a_e72f31687eab.enc',
  './data/vault/a_f0c29068f510.enc',
  './data/vault/index.enc',
];

const SHELL_URLS = new Set(SHELL.map(p => new URL(p, self.location.href).href));

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(V);
    await Promise.all(SHELL.map(async p => {
      const req = new Request(p, { cache: 'reload' });
      const res = await fetch(req);
      if (!res.ok) throw new Error(`Precache failed (${res.status}): ${p}`);
      const clean = res.redirected
        ? new Response(await res.blob(), {
            status: res.status,
            statusText: res.statusText,
            headers: res.headers,
          })
        : res;
      await c.put(p, clean);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(k => (k.startsWith('eurotour-shell') || k.startsWith('alps-')) && k !== V)
        .map(k => caches.delete(k))
    );
    await self.clients.claim();
    const cl = await self.clients.matchAll({ type: 'window' });
    cl.forEach(w => {
      try { w.postMessage({ type: 'SW_ACTIVATED', version: V }); } catch (_) {}
    });
  })());
});

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

const tileKey = u => {
  const h = u.hostname;
  if (/arcgisonline\.com$/.test(h)) {
    const m = u.pathname.match(/\/tile\/(\d+)\/(\d+)\/(\d+)/);
    const st = /Imagery/.test(u.pathname) ? 'sat' : /Topo/.test(u.pathname) ? 'etopo' : 'esri';
    return m ? { st, z: m[1], x: m[3], y: m[2], id: `https://t.local/${st}/${m[1]}/${m[3]}/${m[2]}` } : null;
  }
  let st = null;
  if (/tile\.opentopomap\.org$/.test(h)) st = 'topo';
  else if (/tile\.openstreetmap\.fr$/.test(h)) st = 'osmfr';
  else if (/(^|\.)tile\.openstreetmap\.org$/.test(h)) st = 'osm';
  if (!st) return null;
  const m = u.pathname.match(/\/(\d+)\/(\d+)\/(\d+)(?:@2x)?\.png$/);
  return m ? { st, z: m[1], x: m[2], y: m[3], id: `https://t.local/${st}/${m[1]}/${m[2]}/${m[3]}` } : null;
};

let lastTrim = 0;
let trimming = null;

function trimRuntimeTiles() {
  const now = Date.now();
  if (trimming || now - lastTrim < 60000) return Promise.resolve();
  lastTrim = now;
  trimming = (async () => {
    try {
      const c = await caches.open(RT);
      const ks = await c.keys();
      if (ks.length > MAX_RT) {
        const excess = ks.length - MAX_RT;
        await Promise.all(ks.slice(0, excess).map(req => c.delete(req)));
      }
    } catch (_) {
      // Best-effort cache maintenance
    } finally {
      trimming = null;
    }
  })();
  return trimming;
}

async function handleTile(e, k) {
  const [pre, rt] = await Promise.all([caches.open(PRE), caches.open(RT)]);
  // Strict cache-first: return immediately with zero background refetch.
  const hit = (await pre.match(k.id)) || (await rt.match(k.id));
  if (hit) return hit;

  try {
    const res = await fetch(e.request);
    if (res && res.ok) {
      const clone = res.clone();
      e.waitUntil((async () => {
        try {
          const b = await clone.blob();
          if (b.size > 0) {
            await rt.put(k.id, new Response(b, {
              headers: {
                'content-type': b.type || 'image/png',
                'x-size': String(b.size),
              },
            }));
            if (Math.random() < 0.05 || (lastTrim === 0 && Math.random() < 0.15)) {
              await trimRuntimeTiles();
            }
          }
        } catch (_) {}
      })());
      return res;
    }
  } catch (_) {}

  // Offline / upstream error: try alternate cached tile providers before failing.
  const alt = ['osm', 'osmfr', 'etopo', 'topo', 'sat', 'esri'].filter(s => s !== k.st);
  for (const s of alt) {
    const id = `https://t.local/${s}/${k.z}/${k.x}/${k.y}`;
    const h = (await pre.match(id)) || (await rt.match(id));
    if (h) return h;
  }
  return Response.error();
}

async function fetchWithTimeout(url, ms) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tid = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  try {
    return await fetch(url, ctrl ? { signal: ctrl.signal, credentials: 'same-origin' } : { credentials: 'same-origin' });
  } finally {
    if (tid !== null) clearTimeout(tid);
  }
}

async function handleShell(e, u) {
  const c = await caches.open(V);
  const canonical = u.origin + u.pathname;

  // Precached app shell assets: strict cache-first from active versioned cache V
  // (guarantees atomic HTML/CSS/JS/JSON matching & instant offline/lie-fi startup).
  if (SHELL_URLS.has(canonical)) {
    const hit = (await c.match(canonical))
      || (await c.match(e.request, { ignoreSearch: true }))
      || (e.request.mode === 'navigate' ? ((await c.match('./index.html')) || (await c.match('./'))) : null);
    if (hit) return hit;

    try {
      const res = await fetchWithTimeout(e.request.url, NAV_TIMEOUT_MS);
      if (res && res.ok) {
        const clean = res.clone();
        e.waitUntil(c.put(canonical, clean));
        return res;
      }
    } catch (_) {}
    if (e.request.mode === 'navigate') {
      return (await c.match('./index.html')) || (await c.match('./')) || Response.error();
    }
    return Response.error();
  }

  // Non-precached navigation fallback: short 1.5s network timeout -> cached index.html.
  if (e.request.mode === 'navigate') {
    try {
      const res = await fetchWithTimeout(e.request.url, NAV_TIMEOUT_MS);
      if (res && res.ok) return res;
    } catch (_) {}
    return (await c.match('./index.html')) || (await c.match('./')) || Response.error();
  }

  const hit = await c.match(e.request, { ignoreSearch: true });
  if (hit) return hit;
  try {
    return await fetch(e.request);
  } catch (_) {
    return Response.error();
  }
}

self.addEventListener('fetch', e => {
  const q = e.request;
  if (q.method !== 'GET' || q.cache === 'no-store') return;
  const u = new URL(q.url);
  const k = tileKey(u);
  if (k) {
    e.respondWith(handleTile(e, k));
    return;
  }
  if (u.origin === self.location.origin) {
    if (u.pathname.endsWith('/sw.js')) return;
    e.respondWith(handleShell(e, u));
  }
});
