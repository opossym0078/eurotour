# Eurotour — Project Context, Rules & Performance Invariants

Static ES-module PWA & Android WebView map (Istanbul 4 nights + EuroTour 7 countries, 8 bases, 20 days; vendored Leaflet 1.9.4, offline tiles, no bundler). Packaged for GitHub Pages (`_site/`) and Android APK (`assets/www/`) via `.github/workflows/android.yml`.

## 0. Trip Context & Source of Truth (READ FIRST IN EVERY NEW CHAT)

- **Travelers & dates:** 2 travelers. Two consecutive trips in January–February 2027:
  1. **Стамбул (`16.01–20.01.2027`, 4 ночи):** база в Галате. Прилёт `SU 2130` (`16.01`, SVO → IST), вылет `TK 1825` (`20.01`, IST → CDG).
  2. **EuroTour (`20.01–08.02.2027`, 19 ночей, ровно 20 дней Шенгена, 7 стран, 8 баз):**
     - `20–23.01` Париж (3 ночи) → поезд `TGV Lyria 9203` (`23.01 07:22`) в Базель → аренда авто на 11 дней (`Sixt Lörrach` `23.01` → `Sixt Freilassing` `03.02`)
     - `23–25.01` Гриндельвальд (2 ночи) · `25–27.01` Ленгенфельд / Эцталь (2 ночи) · `27–29.01` Ортизеи / Доломиты (2 ночи) · `29–31.01` Доббьяко / Доломиты (2 ночи) · `31.01–03.02` Санкт-Гильген / Зальцкаммергут (3 ночи)
     - `03–05.02` Вена (2 ночи, поезд от Зальцбурга) · `05–08.02` Будапешт (3 ночи, поезд из Вены) → вылет `W6-2365` (`08.02`, BUD → Баку GYD).
- **Source of truth files (always check before answering route/booking questions):**
  - **Confirmed tickets & bookings (PRIVATE, `.gitignore`d):** `bookings/README.md` + original PDFs in `bookings/` (все авиабилеты, багажные лимиты, билеты на мероприятия и подтверждённые экскурсии — номера броней, паспорта и детали хранить только здесь).
  - **Live itinerary & guide data:** `data/trips.json`, `data/itinerary.json`, `data/guide.json`, `data/places-extra.json`, `data/viewpoints.json`, `data/routes.json` (EuroTour) and `data/istanbul/*.json` (Istanbul).
  - **Research drafts (PRIVATE, `.gitignore`d):** `research/` (`food/`, `housing/`, `istanbul/`, `paris/`, `viewpoints/`). Use as background reference only; `data/` and `bookings/README.md` always win on conflicts.
- **Handling new bookings & edits:**
  - When the user drops new ticket/booking PDFs or confirmations, save originals into `bookings/` (`YYYY-MM-DD_<short-desc>.pdf`), update `bookings/README.md`, and sync confirmed details into `data/guide.json` / `data/itinerary.json` (or `data/istanbul/`).
  - **Privacy guard:** `bookings/` (passports, birth dates, PNR, QR codes) and `research/` are excluded in `.gitignore` — **NEVER** force-add, commit, or publish them to GitHub / `_site/` / APK.

## 1. Mandatory Verification & Release Hygiene

- **Validate before every commit:** `python scripts/validate.py` must pass with **`0 warnings`** (CI also runs `node --check sw.js` and `node --check` on each `js/*.js` as `.mjs`).
- **Bump SW cache on any edit:** `sw.js` is strict cache-first. On any HTML/CSS/JS/font/JSON change, bump `const V = 'eurotour-shell-v...'` (`v16+`) and keep `SHELL` synced 1:1 with `css/`, `js/`, `data/`, `vendor/`, `fonts/` using `./` paths.
- **Android OTA updates:** `.github/workflows/android.yml` packages `scripts/android/MainActivity.java` and builds `ota-manifest.json` via `scripts/build_ota_manifest.py` into both `_site/` and `assets/www/`. Installed APKs auto-update changed web assets over HTTPS from GitHub Pages with SHA-256 verification and atomic swap. Only bump `NATIVE_VERSION` in `android.yml` when changing `scripts/android/MainActivity.java` / Android manifest contracts so older APKs prompt for a fresh APK instead of loading incompatible JS.
- **WebView & module contracts:** Keep `window.EurotourBack` (`js/main.js`), `var(--sat)` inset (CSS), relative URLs (no leading `/`), zero inline `on*=` (`index.html`), and zero circular ES imports.

## 2. Map & Zoom Performance Rules (DO NOT BREAK)

- **No `flyTo()` / `flyToBounds()`:** Never use them in `js/map.js` (per-frame JS rAF causes tooltip reflow storms & tile churn). Use GPU-composited `map.setView(..., { animate: true })` / `map.fitBounds(..., { ...o, animate: true })` (`animate: false` under `RM()`).
- **Smooth CSS zoom:** Keep `zoomAnimationThreshold: 12`+ in `L.map('map', ...)`, call `stopMapAnim()` before consecutive zooms, and keep `css/map.css` `.leaflet-zoom-anim .leaflet-zoom-animated` (`transform .36s cubic-bezier(.22, 1, .36, 1)`, `0s` under `prefers-reduced-motion: reduce`).
- **Leaflet patch & tiles (`js/map.js`):** Keep `patchLeaflet()` (`L.Tooltip._setPosition` cached `offsetWidth`/`offsetHeight` invalidated on content/font updates + dirty-checked direction classes), `L.tileLayer({ updateWhenIdle: true, updateWhenZooming: false, keepBuffer: 2 })`, `navigator.onLine` tile-error guard, and `body.map-moving` lifecycle (`zoomstart`/`movestart` add, ~100ms debounced `zoomend`/`moveend` remove).
- **Canvas overlays:** Route static polylines (radial connectors, walks, lifts, off-route connectors, persistent grey background routes) onto `L.Canvas` (`S.rdStatic`), not `L.SVG`. Keep `.xf` at `zIndexOffset >= 2200` with `<= 60 m` hub merging.
- **3-phase `declutter.js`:** Strictly **batch reads → pure solve → batch writes** (no interleaved `tt.update()`). Shift `.leaflet-tooltip.lb` via GPU `style.translate` (never `marginLeft`/`marginTop`), offset icons via `--ox`/`--oy`, skip Frame-1 declutter before animated zooms (run once on `moveend`/`zoomend`), and cancel `_dcRaf`/`_dcTimer` via `cancelDeclutter()`/`schedDeclutter()`.

## 3. CSS, Compositing & Popup Rules (DO NOT BREAK)

- **No live `backdrop-filter` on `.card2`:** Never apply `backdrop-filter` to the 10-card rail; use frosted `--lg-card` (`css/tokens.css`, `css/layout.css`).
- **Lightweight & paused blur:** Keep `--lg-blur: blur(8px)` (no `saturate()`). On `body.map-moving`, pause `backdrop-filter: none` on `#top`, `#gps`, `#pop`, `#sheet` with `--lg-moving` fallback.
- **Desktop `#pop` GPU positioning:** Desktop (`>= 760px`) uses `left: 0; top: 0; will-change: transform` + `pop.style.transform = 'translate3d(x, y, 0)'` (no per-frame `left`/`top` writes or `void pop.offsetWidth`). `@keyframes lgpop` (`css/components.css`) animates independent `opacity` + `scale` only (never `transform`). Mobile clears `transform` for bottom-docking.
- **Fast paints & transitions:** `.leaflet-tooltip.lb` uses `-webkit-text-stroke` + `paint-order: stroke fill` (`-webkit-text-stroke: 0` on `.lb.sel` and `.lleg/.lwk/.lxfer/.llift`), never multi-layer blurred `text-shadow`. Avoid `transition: all` and `box-shadow` transitions on interactive/map elements; keep `#sheet` close transition (`#sheet, #sheet.on { transition: none }` under reduced motion).

## 4. UI & Runtime Reliability Rules

- **Single-flight transitions:** Never chain overlapping `setTimeout` map flights (use cancellation tokens & single zoom preserving `S.PREV`). Cancel `_sheetPopTimer` on `openSheet`/`openGuide`/`closeSheet`.
- **Card delegation & layout (`js/ui-cards.js`):** Exclude `[data-day],[data-sh],[data-guide]` (plus `[data-go],[data-lg],a`) in desktop card click handler; drop duplicate `layout()` before `fly()`; skip `animateCards()` stagger during map animations.
- **Resize preservation (`js/main.js`):** `onViewportChange()` must NOT reset pan/zoom on `#top` jitter/font swap — only `layout()` + `invalidateSize()` (+ `#pop` refresh); re-focus only when crossing `760px`.
- **Caching & passive listeners:** Keep `CC()`, `WIDE()`, `RM()`, `chron()`, and `chipify()` (`pidxForBase`) cached; guard `setCtry()` and `--topH`/`--cardsH`/`--eqH` writes; no `offsetWidth` in `animateEl()`; `{ passive: true }` on non-preventing touch/scroll listeners.
- **Functional invariants:** Preserve `.sm.sel`, mobile leg-sheet `.shd` drag fallback when `#tabs` is hidden, guarded `syncVpBtn()` on sheet VP click, GPS `zoomstart` unfollow (`selfZoom`-guarded), `offline.js` race/failure guards, and `weather.js` `alps_wx3` check + `Promise.allSettled`.
