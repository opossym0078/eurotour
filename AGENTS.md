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

## 1. Parallel-Chat Safety, Default GitHub Publish & Post-Deploy Verification (ALWAYS ON)

Multiple chats routinely work in this repository in parallel (e.g., separate country/route chats + Site Design). Every agent MUST follow this workflow **by default** unless the user explicitly asks for pre-commit/pre-push approval of edits:

- **1. Check for parallel chats BEFORE editing AND BEFORE committing/pushing:**
  - **Antigravity chats (when `ANTIGRAVITY_LS_ADDRESS` is set):** Query `POST http://$ANTIGRAVITY_LS_ADDRESS/product.v1.ConversationService/ListConversations` (headers: `Content-Type: application/json`, `Connect-Protocol-Version: 1`, `x-antigravity-csrf-token: $ANTIGRAVITY_CSRF_TOKEN`; body: `{"pageSize":20,"projectId":"$ANTIGRAVITY_PROJECT_ID"}`) and check all other conversations (`id != $ANTIGRAVITY_CONVERSATION_ID`) for `state.runState == "RUN_STATE_RUNNING"` or a recent `updateTime`.
  - **Git & working tree (all agents):** Run `git status -sb`, `git diff --stat`, check for active git lock/merge/rebase state (`.git/index.lock`, `.git/MERGE_HEAD`, `.git/rebase-*`), and run `git fetch origin` (`HEAD..origin/main`) to detect uncommitted parallel edits or newly pushed commits.
- **2. Act carefully so nothing gets lost:**
  - **Forbidden destructive/blanket git commands:** NEVER run `git add -A`, `git add .`, `git commit -a`, `git checkout -- .`, `git restore .`, `git reset --hard`, `git clean`, or `git push --force`.
  - **Never touch unfamiliar edits:** Do not revert, overwrite, or "clean up" modified/untracked files you did not edit — assume they belong to a parallel chat or the user.
  - **Protect shared files:** Before modifying shared files (`sw.js`, `data/*.json`, `data/istanbul/*.json`, `js/*`, `css/*`, `index.html`), check whether an active parallel chat is touching them. If an overlapping edit is in flight (`RUN_STATE_RUNNING`), wait until that chat reaches `RUN_STATE_IDLE` (or coordinate); always re-read the file from disk immediately before editing and apply minimal targeted edits (never overwrite from stale context).
  - **Defer `sw.js` bump to last:** Right before staging, re-read `sw.js` and check `origin/main` so `const V` is bumped to `max(local, origin/main) + 1` without colliding on `vN` or dropping another chat's `SHELL` changes.
  - **Locks & rebase safety:** If `.git/index.lock` exists, wait for it to clear (never delete it blindly). NEVER run `git stash` or `git pull --rebase --autostash` while another chat is `RUN_STATE_RUNNING` with dirty working-tree files (can clobber in-flight writes) — wait until it settles, or commit/push only explicitly staged non-overlapping files when `origin/main` has not diverged.
  - **Explicit staging & conflict preservation:** Stage strictly by explicit file path (`git add <file1> <file2>`) and verify `git diff --cached --name-only` contains ONLY your intended files (and ZERO files from `bookings/` or `research/`). On any rebase/merge conflict, preserve **both** chats' changes (never blindly pick `--ours`/`--theirs`), keep `sw.js` `V` strictly higher than both sides, and re-validate.
- **3. Auto-publish to GitHub by default:**
  - After finishing any repository change — unless the user explicitly asked to review/approve edits first, asked for analysis/planning only, or only touched `.gitignore`d private files (`bookings/`, `research/`) — validate, commit, and push to `origin main` automatically.
  - **Pre-push gate:** Run `python scripts/validate.py` (`0 warnings` required; if a parallel chat temporarily breaks validation mid-turn in unrelated files, wait for it to finish rather than modifying its files), run JS syntax checks (`node --check` when available), and bump `sw.js` `V` for any HTML/CSS/JS/font/JSON change (docs/rules-only edits like `AGENTS.md` do not require bumping `sw.js`). Fetch `origin/main`, safely integrate remote commits (`git pull --rebase origin main`) and re-validate if needed, then commit and `git push origin main`.
- **4. Post-push & deployment verification (required before reporting done):**
  - **Verify remote git:** Confirm our commit landed on `origin/main` (`git log -n 5 --oneline origin/main`, `git show --stat <sha>`), verify no parallel/prior commits or edits were lost, and check `git status -sb` (explicitly noting any unrelated edits left by a still-running chat).
  - **Verify GitHub Actions & Pages:** Monitor/check the triggered `Android APK` workflow (`.github/workflows/android.yml`) via `gh run list --branch main --limit 3` / `gh run watch` / `gh run view` until both `build` (validator + APK + Release) and `pages` (GitHub Pages deploy) finish with `success`.
  - **Verify live site (when web assets changed):** Confirm `https://opossym0078.github.io/eurotour/ota-manifest.json` (and/or `sw.js`) reflects the pushed commit SHA / `V`. If CI or deployment fails, fix immediately or report the exact blocker — never report done while unverified or red.

## 2. Mandatory Verification & Release Hygiene

- **Validate before every commit:** `python scripts/validate.py` must pass with **`0 warnings`** (CI also runs `node --check sw.js` and `node --check` on each `js/*.js` as `.mjs`).
- **Bump SW cache on any edit:** `sw.js` is strict cache-first. On any HTML/CSS/JS/font/JSON change, bump `const V = 'eurotour-shell-v...'` (`v16+`) and keep `SHELL` synced 1:1 with `css/`, `js/`, `data/`, `vendor/`, `fonts/` using `./` paths.
- **Android OTA updates:** `.github/workflows/android.yml` packages `scripts/android/MainActivity.java` and builds `ota-manifest.json` via `scripts/build_ota_manifest.py` into both `_site/` and `assets/www/`. Installed APKs auto-update changed web assets over HTTPS from GitHub Pages with SHA-256 verification and atomic swap. Only bump `NATIVE_VERSION` in `android.yml` when changing `scripts/android/MainActivity.java` / Android manifest contracts so older APKs prompt for a fresh APK instead of loading incompatible JS.
- **WebView & module contracts:** Keep `window.EurotourBack` (`js/main.js`), `var(--sat)` inset (CSS), relative URLs (no leading `/`), zero inline `on*=` (`index.html`), and zero circular ES imports.

## 3. Map & Zoom Performance Rules (DO NOT BREAK)

- **No `flyTo()` / `flyToBounds()`:** Never use them in `js/map.js` (per-frame JS rAF causes tooltip reflow storms & tile churn). Use GPU-composited `map.setView(..., { animate: true })` / `map.fitBounds(..., { ...o, animate: true })` (`animate: false` under `RM()`).
- **Smooth CSS zoom:** Keep `zoomAnimationThreshold: 12`+ in `L.map('map', ...)`, call `stopMapAnim()` before consecutive zooms, and keep `css/map.css` `.leaflet-zoom-anim .leaflet-zoom-animated` (`transform .36s cubic-bezier(.22, 1, .36, 1)`, `0s` under `prefers-reduced-motion: reduce`).
- **Leaflet patch & tiles (`js/map.js`):** Keep `patchLeaflet()` (`L.Tooltip._setPosition` cached `offsetWidth`/`offsetHeight` invalidated on content/font updates + dirty-checked direction classes), `L.tileLayer({ updateWhenIdle: true, updateWhenZooming: false, keepBuffer: 2 })`, `navigator.onLine` tile-error guard, and `body.map-moving` lifecycle (`zoomstart`/`movestart` add, ~100ms debounced `zoomend`/`moveend` remove).
- **Canvas overlays:** Route static polylines (radial connectors, walks, lifts, off-route connectors, persistent grey background routes) onto `L.Canvas` (`S.rdStatic`), not `L.SVG`. Keep `.xf` at `zIndexOffset >= 2200` with `<= 60 m` hub merging.
- **3-phase `declutter.js`:** Strictly **batch reads → pure solve → batch writes** (no interleaved `tt.update()`). Shift `.leaflet-tooltip.lb` via GPU `style.translate` (never `marginLeft`/`marginTop`), offset icons via `--ox`/`--oy`, skip Frame-1 declutter before animated zooms (run once on `moveend`/`zoomend`), and cancel `_dcRaf`/`_dcTimer` via `cancelDeclutter()`/`schedDeclutter()`.

## 4. CSS, Compositing & Popup Rules (DO NOT BREAK)

- **No live `backdrop-filter` on `.card2`:** Never apply `backdrop-filter` to the 10-card rail; use frosted `--lg-card` (`css/tokens.css`, `css/layout.css`).
- **Lightweight & paused blur:** Keep `--lg-blur: blur(8px)` (no `saturate()`). On `body.map-moving`, pause `backdrop-filter: none` on `#top`, `#gps`, `#pop`, `#sheet` with `--lg-moving` fallback.
- **Desktop `#pop` GPU positioning:** Desktop (`>= 760px`) uses `left: 0; top: 0; will-change: transform` + `pop.style.transform = 'translate3d(x, y, 0)'` (no per-frame `left`/`top` writes or `void pop.offsetWidth`). `@keyframes lgpop` (`css/components.css`) animates independent `opacity` + `scale` only (never `transform`). Mobile clears `transform` for bottom-docking.
- **Fast paints & transitions:** `.leaflet-tooltip.lb` uses `-webkit-text-stroke` + `paint-order: stroke fill` (`-webkit-text-stroke: 0` on `.lb.sel` and `.lleg/.lwk/.lxfer/.llift`), never multi-layer blurred `text-shadow`. Avoid `transition: all` and `box-shadow` transitions on interactive/map elements; keep `#sheet` close transition (`#sheet, #sheet.on { transition: none }` under reduced motion).

## 5. UI & Runtime Reliability Rules

- **Single-flight transitions:** Never chain overlapping `setTimeout` map flights (use cancellation tokens & single zoom preserving `S.PREV`). Cancel `_sheetPopTimer` on `openSheet`/`openGuide`/`closeSheet`.
- **Card delegation & layout (`js/ui-cards.js`):** Exclude `[data-day],[data-sh],[data-guide]` (plus `[data-go],[data-lg],a`) in desktop card click handler; drop duplicate `layout()` before `fly()`; skip `animateCards()` stagger during map animations.
- **Resize preservation (`js/main.js`):** `onViewportChange()` must NOT reset pan/zoom on `#top` jitter/font swap — only `layout()` + `invalidateSize()` (+ `#pop` refresh); re-focus only when crossing `760px`.
- **Caching & passive listeners:** Keep `CC()`, `WIDE()`, `RM()`, `chron()`, and `chipify()` (`pidxForBase`) cached; guard `setCtry()` and `--topH`/`--cardsH`/`--eqH` writes; no `offsetWidth` in `animateEl()`; `{ passive: true }` on non-preventing touch/scroll listeners.
- **Functional invariants:** Preserve `.sm.sel`, mobile leg-sheet `.shd` drag fallback when `#tabs` is hidden, guarded `syncVpBtn()` on sheet VP click, GPS `zoomstart` unfollow (`selfZoom`-guarded), `offline.js` race/failure guards, and `weather.js` `alps_wx3` check + `Promise.allSettled`.
