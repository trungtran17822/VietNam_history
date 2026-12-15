# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Multi-Agent Source of Truth & Mandatory Guardrails

> **Nguồn chân lý bắt buộc**: Đọc [docs/SPEC_CORE.md](./docs/SPEC_CORE.md) trước khi thực hiện mọi thay đổi.

- **Cấm hardcode tri thức**: Dữ liệu bài học, Atlas và Rubric phải tuân thủ Contract-First tại `schemas/`, lưu tại `content/compiled/` và đọc qua `frontend/src/data/contentLoader.ts`. Bảo vệ khóa chủ quyền **Quần đảo Hoàng Sa** & **Quần đảo Trường Sa**.
- **Cấm push `main` / `Process`**: Không checkout, sửa hoặc push trực tiếp lên `main` hay `Process`.
- **Giữ nguyên `item_datas/`**: Tuyệt đối không xóa, sửa hoặc `git add item_datas/`.
- **Chạy `npm run verify:all` trước khi commit**: Bắt buộc pass `verify:content`, `tsc`, và `vite build` cho `frontend/`.
- **Cấm đặt tác vụ AI nặng trên Main Thread**: Offload Edge AI, Micro-Rubric và On-Device TTS sang Web Worker; duy trì `>= 30 FPS` hoặc 2D Fallback, gói bài học `<= 5 MB`, Knowledge Graph `<= 500 KB`.
- **Phân vùng sở hữu**: Product/Antigravity (`frontend/`, `content/raw-sgk/`, `content/compiled/`) · Dev/Claude & Codex (`packages/`, `tools/`, `scripts/`, `.github/`) · Chốt chung (`schemas/`).

## Project

Vietnamese-language classroom app that simulates a history lesson (Trận Ngọc Hồi - Hạ Hồi, 1789) on an interactive 2.5D "silk painting" tabletop map. All UI text and lesson content are in Vietnamese. It is a prototype: content is marked "Nội dung minh họa, chưa được chuyên gia duyệt" (illustrative content, not expert-reviewed) in a header strip and a footer, and the comparison screen carries a mandatory simulation notice. All of that labeling must be preserved. A small optional backend adds class sessions (teacher sees the class's choices; anonymous trial data); the lesson itself never depends on it.

## Repository layout

- `frontend/` - the web app (Vite + React 19 + TypeScript), built to `frontend/dist/` and deployed to Vercel: `index.html` (Vite entry), `src/`, `public/` (fonts, logo, static art copied as-is), `data/` (`sources.json`), `vite.config.mts`, `tsconfig.json`.
- `backend/` - class session API: Cloudflare Worker + D1 (`src/`, `migrations/`, `wrangler.toml`), a Node dev server, and its unit tests. See `backend/README.md`.
- `specs/001-classroom-sim-demo/` - Spec Kit feature spec (v1): `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/api.md`, `tasks.md`, `reviews.md`. `specs/002-v2-tanstack-atlas/` - the v2 plan (`plan.md`, lesson contract in §4.1) and per-session notes in `notes/`. `.specify/` holds Spec Kit templates and the constitution.
- `history_data/` - textbook extracts (SGK Bài 1 to 4) that ground Trung's four lessons.
- `docs/` - `prd/` (PRD and 12-week plan, .docx), `spec/` (`SPEC.md` / `SPEC.vi.md`: requirements, status, as-built contract), `srs/SRS.md` (Vietnamese SRS), `architecture/SYSTEM_DESIGN.md`, `design/UI_REVIEW.md`, `devops/DEPLOY.md` (Vercel + Cloudflare runbook), `research/`, `brand/` (original logo files), `sources/` (textbook PDF).
- `PRODUCT.md` (who it is for, principles) and `DESIGN.md` (design tokens and rules, "The Lacquered Lesson Plan") at the root.
- `tests/e2e/` - Playwright (`atlas.spec.js` covers the atlas, `lesson-timeline.spec.js` the timeline player). Frontend unit tests live next to the code (`frontend/src/lib/*.test.ts`, Vitest); atlas data tests in `tests/atlas/` (`node:test`); backend unit tests in `backend/test/`.
- `.claude/` - `settings.json`, `launch.json` (preview servers), `rules/` (content labeling, scene rendering, frontend modules), `commands/` (`/serve`, `/check`), `skills/` (devops, `speckit-*`).
- `scripts/check.sh` - static checks, run by `/check` and by CI. `scripts/bundle-budget.mjs` - bundle budget after the build. `scripts/atlas/` - atlas data build and render harness.
- `.github/workflows/ci-cd.yml` + `vercel.json` - CI on every push, Node 24 (check, unit, atlas tests, build, bundle budget, E2E), then from `Staging` (preview/staging) and `main` (production): frontend → Vercel, backend → Cloudflare. Branches: `<name>/feature/<topic>` → `Staging` → `main`.

## Running

Node >= 20.19 (Vite 8); CI tests on Node 24. If `node -v` reports a version older than 20.19 (on Đạt's machine it was v18), put a newer one first on PATH, e.g. `export PATH=$HOME/.nvm/versions/node/v26.13.0/bin:$PATH` (`ls ~/.nvm/versions/node` lists the installed versions). One root `package.json` holds every dependency; run `npm ci` once.

```bash
npm run dev:frontend   # Vite dev server → http://localhost:8080
npm run dev:backend    # node backend/dev-server.js 8787 (in-memory store; optional)
npm run build          # → frontend/dist (what Vercel serves); npm run preview serves it on :8080
npm run budget         # after build: initial JS ≤ 200 KB gzip, three.js and the atlas only in lazy chunks
```

On `localhost` the frontend calls the API at `http://localhost:8787`; deployed, it uses `DEPLOYED_API_BASE` in `frontend/src/lib/class-session.ts` (`VITE_API_BASE` overrides both; an empty value turns class features off).

Verify changes:

```bash
npm run check       # scripts/check.sh: tsc (strict), zod check of every lesson JSON, mandatory labels, NFC, backend syntax
npm run test:unit   # Vitest (engine: 256 combos, grading words, visibility, lesson contract, storage migration) + backend node:test
npm run atlas:test  # node:test on the atlas data: 34 units, archipelagos, landmarks in their provinces, search, lesson ↔ place ids
npm run test:e2e    # Playwright, desktop 1280×720 + phone 360×800; builds + previews the app and starts the API itself (reuses running servers locally)
npm test            # check + unit + atlas + E2E
npm run deploy      # manual production deploy (needs vercel + wrangler@3 logins); npm run smoke = API smoke test only
```

First E2E run: `npm ci && npx playwright install chromium`. The E2E class-session test is slow (three browsers rendering WebGL in software).

`#/fonttest` is a built-in route for checking Vietnamese glyph rendering. `#/atlas?place=<id>&kind=<kinds>&q=<text>` is the atlas of Viet Nam (34 province-level units from 2025-07-01, Hoàng Sa and Trường Sa, 127 landmarks), linked both ways with lessons. Since S6 the page shows one AI illustration (`public/atlas/illustration-v2.webp`) with hotspots on the 17 places it shows; the 3D map is on hold (`scene.ts`, `AtlasView.tsx`, `public/atlas/terrain.png` stay on disk, unrouted). Any atlas id opens its detail modal (`AtlasDetailModal`), including places the picture does not show.

Atlas data is generated, not hand-edited (except `landmarks.json` summaries): `npm run atlas:build` rebuilds `provinces.topo.json`, `public/atlas/terrain.png` and landmark coordinates from OpenStreetMap, Natural Earth, Wikidata and AWS Terrain Tiles (raw downloads go to the git-ignored `scripts/atlas/.raw/`); `npm run atlas:harness` / `atlas:shoot` run the standalone render harness. `node scripts/atlas/add-landmarks.mjs` (CS-06B) adds the curated landmarks (127 total, every province-level unit covered) from Wikidata and the atlas topo; `node scripts/atlas/photos.mjs` fetches their local WebP photos. Sources and licences: `frontend/src/content/atlas/SOURCES.md`. The borders are an ODbL derivative of OpenStreetMap, so the atlas must keep showing "© OpenStreetMap contributors" (`scripts/check.sh` checks that the text is in the source; today the page shows it only after the (i) button, which is an open issue).

Demo login (hard-coded in `src/lib/auth.ts`): username `admin`, password `123`, for both the teacher and student roles.

## Architecture

Paths in this section are relative to `frontend/src/`.

- `main.tsx` - waits for `initStorage()`, then mounts TanStack Router (hash history, so `#/teacher`, `#/student`, `#/lesson/<id>[/edit|/preview|/interactive]`, `#/fonttest`, `#/atlas` work as in v1; old `#lesson/<id>` links are rewritten) and a TanStack Query client (used only for class-session polling).
- `routes/` - file-based routes (`routeTree.gen.ts` is generated by the Vite plugin; never edit it). Route files are thin: `beforeLoad: requireUser(role)` (`lib/guards.ts`, keeps requested lesson and atlas links through login), a loader that reads the lesson, and a screen from `components/`. `__root.tsx` holds the prototype strip, the header (nav, options menu: sound, quality, projector mode; user menu), the footer and the post-login curtain.
- `components/` - `LessonPage` (lesson page and the teacher's student preview; chips under the title link the lesson's `atlasPlaceIds` to `#/atlas?place=`), `StageLoop` (the 6-stage loop), `ClassPanel` (stage 3 teacher panel / student join card, stage 6 survey), `Editor` (tabs: content, questions, `VariablesEditor` "Biến số & hệ số" with a live quick-try panel, 3D scene, notes; undo/redo; zod validation before every save), `Player` (dispatches: `ScenePlayer` = `SceneView` + camera pills + timeline for 3D lessons, `TimelinePlayer` for timeline-mode lessons; both share the element ids), `Thumbnail`, `ui.tsx` (SVG icons, modal, status chip, `AtlasCard` on both dashboards, the two mandatory notice strings plus the comparison note "* Chỉ số là giả định sư phạm minh hoạ…"). On narrow frames (container < 42rem) `Player` puts the camera pills in a strip under the table instead of over it.
- `lib/` - UI-free domain modules with Vitest tests: `lesson-schema.ts` (zod contract, `validateLesson`, `playabilityIssues`, `isTimelineMode`, `MODE_LABELS`), `timeline.ts` (timeline steps, section ↔ progress), `comparison.ts` (comparison rows; `comparisonMetrics` relabel them), `engine.ts` (deterministic calculator: baseline + coefficient deltas; tweak coefficients in lesson data, not here), `storage.ts` (localStorage key `history_sim_lessons_db_v2`, seeding from bundled lessons, v1 migration, revision updates that keep the teacher's plan fields, the student visibility rule `status === 'Đã dạy' && date <= today`), `class-session.ts` (API client; every failure is a Vietnamese message), `intake.ts` (blank lesson, draft-from-source with link recognition), `verification.ts` (CS-02: the Verification Gate — `verificationFindings`/`canPublish`; every stage needs a cited source, an HTTPS link, a quote that says when it is unread, years grounded in the lesson's own sources, and the sovereignty names written exactly; blocks publishing on an error), `auth.ts`, `audio.ts`, `text.ts` (NFC at storage/import boundaries), `prefs.ts`, `transition.ts`, `guards.ts`.
- `content/lessons/<id>.json` - one file per lesson (schema v2, plan §4.1). Loaded lazily with `import.meta.glob`; only `revision` is read eagerly. Bump `revision` when you change a bundled lesson so browsers with stored data pick it up (plan fields stay).
- `scene/` - the 3D sand table, whose three.js code (`silk-map.ts`, `kit.ts`, `look.ts`, `labels.ts`: HTML labels, legend, popover) loads as one lazy chunk. Pure modules (no three.js, Vitest-tested): `era.ts` (`eraKit(lesson)`: `premodern`, `ww2`, `indochina` or `vietnam`, from `scene.kit` or the lesson year), `terrain.ts` (`makeTerrain`: elevation of the table), `plan.ts` (`buildPlan`: every prop and unit slot, seeded by the lesson id; `PROP_SWITCHES` map the editor switches to groups; `bridgesOf` finds where a route crosses a river, `BRIDGE_DECK` is the deck height), `counts.ts`, `artwork.ts` (paints the map, routes and bump on canvas; also used for thumbnails), `normal.ts` (CS-05: `sobelNormals`/`sampleHeight`, the terrain normal map from the height field). three.js: `kit.ts` (`buildModel(kind)`: one merged geometry per colour tone, faces -Z, stands on y = 0; `grass` is a three-blade tuft), `look.ts` (lights, image-based environment (`buildEnvironment`: RoomEnvironment + PMREM), table, terrain (Sobel normal map), bridges (`buildBridges`: a deck where a route crosses a river), water, route arrows, mist and smoke, sky), `silk-map.ts` (`SilkMapScene`: one `InstancedMesh` per model part, camera presets and input, HTML labels, legend; no lesson content of its own). API: `updateTimeline`, `seek`/`play`/`pause`/`setSpeed`, `setCameraPreset` (a manual pick sticks until play() restarts from the end or `seek(0)`), `activePreset`, `toggleCinematicOrbit`, `applyPropConfig`, `updateFactionColors`, `updateUnitCounts` (merges; v1 `taySon*`/`qing*` keys are aliases of `aInfantry`, `aSpecial`, `bInfantry`, `bArtillery`; `counts.ts`), `setQuality`, `setProfile` (the device profile: quality, model density, pixel ratio, shadows), `destroy`. The canvas carries `data-models`, `data-draw-calls` and `data-quality` for tests. `scene/sprites/` is no longer read. `lib/device.ts` (pure, Vitest-tested) classifies the GPU (`classifyRenderer`, `profileFor`, `withChoice`, `degrade`): a software rasteriser or a weak GPU starts low, and `silk-map.ts` lowers the render budget further when it cannot hold 30 FPS.
- `features/atlas/` - the atlas (route `routes/atlas.tsx`, its own lazy chunk, no three.js): `IllustrationAtlas.tsx` (the AI picture with hotspots; hotspots that would overlap on screen are drawn as one group marker with a count, their own buttons stay in the DOM; a floating panel with a search combobox, kind chips and the province list; a "Toàn đồ" lightbox; an (i) popover with the OSM credit; URL state; dragging writes a GPU transform, not a React render per move), `AtlasParts.tsx` (shared: `AtlasDetailModal`, the scrollable place modal with local photos (`localPhotos`, `preloadPhotos`; `content/atlas/photos.json`, built by `scripts/atlas/photos.mjs` into `public/atlas/photos/`, WebP ≤ 80 KB with author and licence; nothing is fetched from Wikimedia at runtime) and "Mở bài giảng" links, `KindMark`, `Attribution`, `ProvinceList`; `PlaceCard` is the side-card version, used only by the on-hold `AtlasView.tsx`), `places.ts` (the 127 landmarks, 34 units and 2 archipelagos from the atlas JSON, `placeOf`; no map code), `illustration.ts` (pure: spots of `content/atlas/illustration-v2.json`, `spotAt`, `cropStyle`, `coverStyle`), `search.ts` (pure: diacritic folding, GeoGnos-style scoring + Levenshtein ≤ 2, URL state codec). ON HOLD, not imported by any route: `scene.ts` (`VietnamAtlasScene`: relief from `public/atlas/terrain.png`, province borders as line segments draped on it, `InstancedMesh` markers, HTML labels; `focusPlace`, `setFilter`, `setQuality`, `setViewInsets`, `destroy`) and `AtlasView.tsx` (the 3D view). Data in `content/atlas/` (`provinces.topo.json`, `landmarks.json`, `SOURCES.md`). Province, archipelago and landmark ids share one id space and are never renamed (lessons point at them).
- `styles.css` - Tailwind v4 (`@theme` tokens from DESIGN.md), local Noto fonts, the scene pigment variables the renderer reads, and the component classes (several keep v1 names that the E2E suite and docs use). `public/sw.js` (registered in `main.tsx` in production builds only) caches the app shell: cache-first for hashed assets (a miss goes to the network, a 404 is never cached), network-first for navigations and the HTML is never cached (a new deploy is seen at once; the old version cached HTML and served a deleted chunk, which broke lazy routes), never the class API; a new worker deletes every old cache. `main.tsx` also reloads once on a stale-chunk error (`vite:preloadError` / `Failed to fetch dynamically imported module`), guarded by a session flag so a real outage never loops.
- `backend/src/handlers.js` exports `handle(request, ctx)`, which runs unchanged on Workers (`src/index.js`, `D1Store`) and Node (`dev-server.js`, `MemoryStore`). Contract: `specs/001-classroom-sim-demo/contracts/api.md`.

## Gotchas

- `data/sources.json` is not loaded by the app. It catalogues the sources (the Lịch sử và Địa lí 9 textbook, now also for Bài 16 and Bài 18; *Việt Nam sử lược* on Wikisource, tier B; a Wikipedia pointer, tier C; plus three unrelated entries). None supports the Ngọc Hồi lesson. Lessons cite sources inline in each section's `source {book, chapter, quote, note, url}`; a quote nobody has read stays `""` with the note "Cần bổ sung trích dẫn nguyên văn" (a Vitest check enforces it).
- Bundled lesson changes reach a browser that already has data only through a higher `revision` (or by clearing `history_sim_lessons_db_v2`). A bundled lesson the teacher deleted stays deleted (`history_sim_seed_ids`).
- Ten bundled lessons. Six (the pilot plus five) run all 6 stages (≥ 4 sourced chapters, 3–4 variables × 3 options (the pilot Ngọc Hồi has 4 × 4), outcomes, full scene): Ngọc Hồi (pilot), Rạch Gầm, Chi Lăng, Mông – Nguyên (sourced from *Việt Nam sử lược*), Điện Biên Phủ and Chiến dịch Hồ Chí Minh (SGK *Lịch sử và Địa lí 9 – Chân trời sáng tạo*, Bài 16 and 18). Every baseline and delta is an illustrative placeholder, stated in each option's `assumptions`. The Ngọc Hồi quotes predate v2 and were not checked against a source. Every lesson has `atlasPlaceIds`; `npm run atlas:test` fails if one does not resolve to an atlas place. Notes: `specs/002-v2-tanstack-atlas/notes/s2.md`.
- The other four are Trung's SGK lessons (ported from `origin/Process`, notes `s5-trung-sgk.md`): `bai-1-lien-xo` (`ussr_charts`), `bai-2-chau-au-my` (`depression_charts`), `bai-3-chau-a` (`asia_map`) and `bai-4-chien-tranh-the-gioi-2` (`stalingrad_3d`). They keep 1 variable × 2 options in the data (advisory `playabilityIssues` stay), but Bài 1-3 (timeline mode) do not play it: `usesOpinionSummary(lesson)` sends them through stage 3 questions → stage 5 opinion summary (`QuizQuestions`, `OpinionSummary`; stages 4 and 6 closed, their `comparisonMetrics` unused in the loop). They also have `reviewFlags`, `sourceCitation`, `timeline`, `comparisonMetrics` and no `atlasPlaceIds` (world history; the atlas test exempts lessons without the field). `explorationMode` absent or ending `_3d` means the 3D sand table; any other value means timeline mode: `simulation` and `factions` are optional, `Player` renders `TimelinePlayer` (no three.js) and the editor's "Trục thời gian" tab edits `timeline`. Their text is audited against `history_data/*.md` by `scripts/check-lesson-grounding.mjs` (part of `npm run check`; `npm run audit:quotes` / `audit:mc` are extras). Do not set `isPilot` on them: E2E depends on the Ngọc Hồi pilot.
- Many element ids and classes in the React views keep their v1 names (`#btn-play-original`, `.variable-option`, `[data-class-code]`…) because `tests/e2e` and the docs use them. Rename both together.
- `frontend/README.md` describes the 6-stage classroom flow and the authoring form in detail.
- `docs/` and `specs/` are reference material, not code. `docs/spec/SPEC.md` is the checked record of what is built versus required; update it, `SPEC.vi.md` and (for requirement changes) `docs/srs/SRS.md` when behavior changes.
- Đạt is the main deployer. The repo is bound to his accounts:
  - Vercel project `vietnam-history`; the ids are in `ci-cd.yml`.
  - Cloudflare `suviet.workers.dev`; `account_id` and D1 ids are in `wrangler.toml`.
  - Live: frontend https://vietnam-history-eight.vercel.app, API https://sv-class-api.suviet.workers.dev.
- CI needs only the repo secrets `VERCEL_TOKEN` and `CLOUDFLARE_API_TOKEN`. Without them the deploy jobs skip with a notice, not fail.
- Manual deploy: `npm run deploy` (check, unit, D1 migrate, Worker deploy, smoke, Vercel prod).
- Details: `docs/devops/DEPLOY.md` "Live now".
- Backend scale rules:
  - `overBudget` in `handlers.js` allows 1200 requests a minute per client address (a whole class behind one school NAT) and answers 429 with a Vietnamese message; it lives in the Worker isolate's memory, never in D1.
  - `saveAnswer` is one atomic SQL statement that also enforces the 60-device cap; don't split it into read-then-write.
  - The summary's ETag comes from `sessions.version`, bumped by triggers in migration 0002, so a poll where nothing changed is a 304.
  - Compare ETags weakly: Cloudflare adds `W/` when it compresses.
  - After a backend change, run `node backend/scripts/smoke.mjs <worker-url> <site-origin>` against the deployed Worker.
- Class sessions store no names or IPs (Worker logs are off). Keep it that way: no identity fields in `backend/` or in the CSV.
- The post-login curtain (`#cinematic-transition`) covers the dashboard for 2 s (250 ms with reduced motion); E2E `login()` clicks "Bỏ qua" and waits for the route.
- `README.md` at the root is a short index; details are in `frontend/README.md` and `backend/README.md`.
