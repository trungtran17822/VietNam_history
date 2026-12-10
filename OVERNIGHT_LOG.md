# OVERNIGHT LOG — Chạm Sử Scale Architecture (Chặng 1/5: Phase 0–3)

- **Nhánh thực thi**: `feat/scale-architecture-v1` (local-only, không push)
- **Thời điểm bắt đầu**: 2026-12-10 23:07 (+07:00)

---

## Phase 0 — Audit & Baseline

### 1. Kiến trúc thực tế của Repository
- **Monorepo / Root Package**: 1 `package.json` duy nhất tại root (`su-viet`), Node `>=20.19`, Vite `8.3.6`, React `19.3.1`, TypeScript `5.9.3`, Tailwind CSS `v4.3.5`, Zod `4.6.7`.
- **Frontend (`frontend/`)**:
  - Bundler: `frontend/vite.config.mts` (Vitest + Vite, 2 entrypoints `index.html` landing & `classroom.html` ứng dụng lớp học, output `frontend/dist/`, triển khai Vercel qua `vercel.json` với `buildCommand: "npm run build"`, `outputDirectory: "frontend/dist"`).
  - Router: `@tanstack/react-router` (`1.170.46`) + `@tanstack/router-plugin` với file-based routes trong `frontend/src/routes/` và `frontend/src/routeTree.gen.ts` (hash history).
  - 3D Diorama (Three.js `0.187.0`): `frontend/src/scene/` (`silk-map.ts`, `kit.ts`, `look.ts`, `terrain.ts`, `plan.ts`, `artwork.ts`, `normal.ts`, `era.ts`, `counts.ts`, `labels.ts`), tách lazy chunk riêng (`silk-map`).
  - Timeline / Storytime POV Player: `frontend/src/components/TimelinePlayer.tsx` (khung 16:9 Ken Burns + phụ đề đồng bộ + điều khiển tốc độ, không tải Three.js cho bài học timeline-mode).
  - Atlas Lịch sử Việt Nam: `frontend/src/features/atlas/` (`IllustrationAtlas.tsx`, `AtlasParts.tsx`, `places.ts`, `illustration.ts`, `search.ts`; chế độ 3D `AtlasView.tsx` & `scene.ts` đang giữ trên đĩa). Gồm 34 đơn vị hành chính cấp tỉnh, 2 quần đảo chủ quyền (**Quần đảo Hoàng Sa** trực thuộc Đà Nẵng `[16.575, 111.731]` và **Quần đảo Trường Sa** trực thuộc Khánh Hòa `[10.167, 114.038]`), và **127 địa danh** lịch sử kèm ảnh WebP cục bộ (`frontend/public/atlas/photos/`).
  - Design tokens: `frontend/src/styles.css` & `DESIGN.md` (xanh sơn mài/rừng sâu `#163A2C`/`#102B20`/`#0A2920`, nền giấy lụa/trắng ngà, đỏ son `#9E2A22`, đồng thau `#C59B47`).
- **Backend (`backend/`)**: Cloudflare Worker + D1 (`backend/src/handlers.js`), phục vụ phiên lớp học ẩn danh (Zero-PII), kèm `backend/dev-server.js` để test cục bộ.
- **Thư mục giữ nguyên**: `item_datas/` (untracked, không sửa, không xóa, không stage).

### 2. Danh sách File Dữ liệu đã Kiểm kê
- **4 Bài Lịch sử lớp 9 (SGK Lịch sử & Địa lí 9 — Chân trời sáng tạo)**:
  1. `frontend/src/content/lessons/bai-1-lien-xo.json` (25.48 KB) — nguồn đối chiếu `history_data/bai-1-nuoc-nga-va-lien-xo.md` (10.54 KB)
  2. `frontend/src/content/lessons/bai-2-chau-au-my.json` (30.33 KB) — nguồn đối chiếu `history_data/bai-2-chau-au-va-nuoc-my.md` (13.04 KB)
  3. `frontend/src/content/lessons/bai-3-chau-a.json` (32.86 KB) — nguồn đối chiếu `history_data/bai-3-chau-a.md` (11.99 KB)
  4. `frontend/src/content/lessons/bai-4-chien-tranh-the-gioi-2.json` (41.96 KB) — nguồn đối chiếu `history_data/bai-4-chien-tranh-the-gioi-thu-hai.md` (15.58 KB)
- **6 Bài Lịch sử Việt Nam khác (3D Diorama)**:
  - `ngoc-hoi-ha-hoi-1789.json` (37.67 KB), `rach-gam-xoai-mut-1785.json` (27.25 KB), `chi-lang-xuong-giang-1427.json` (34.02 KB), `khang-chien-mong-nguyen-vuon-khong.json` (30.01 KB), `dien-bien-phu-1954.json` (35.72 KB), `chien-dich-ho-chi-minh-1975.json` (32.00 KB)
- **Dữ liệu Atlas**:
  - `frontend/src/content/atlas/landmarks.json` (156.77 KB — 127 địa danh)
  - `frontend/src/content/atlas/provinces.topo.json` (146.76 KB — 34 tỉnh/thành + 2 quần đảo Hoàng Sa & Trường Sa)
  - `frontend/src/content/atlas/photos.json` (64.30 KB)
  - `frontend/src/content/atlas/illustration-v2.json` (2.38 KB)
  - `frontend/src/content/atlas/SOURCES.md` (5.45 KB)
  - Chi tiết quần đảo Hoàng Sa & Trường Sa đang hardcode trong `frontend/src/features/atlas/places.ts` (`ARCHIPELAGO_DETAILS`).

### 3. Baseline Build & Kiểm thử
- **Build command**: `npm run build` (`vite build --config frontend/vite.config.mts`) — thành công trong `1.54s`
- **Tổng dung lượng `frontend/dist/`**: **27,160.79 KB** (365 files, bao gồm ảnh WebP Atlas/bài học trong `public/`)
- **Tổng dung lượng `frontend/dist/assets/`**: **9,049.37 KB**
- **Initial JS gzip (ngân sách 200 KB)**:
  - `index.html`: **121.1 KB gzip** (PASS)
  - `classroom.html`: **111.0 KB gzip** (PASS)
- **Các chunk lazy lớn nhất**:
  - `silk-map-*.js` (Three.js): `634.16 KB` (`168.61 KB` gzip)
  - `atlas-*.js`: `234.35 KB` (`60.95 KB` gzip)
  - `landmarks-*.js`: `125.90 KB` (`24.76 KB` gzip)
- **Kiểm thử baseline**: `tsc` PASS, Vitest `153/153` PASS, Backend `21/21` PASS, Atlas `30/30` PASS, Bundle Budget PASS.

---

## Phase 1 — Multi-Agent Specs & Feature Flags

- Đã khởi tạo `docs/SPEC_CORE.md` xác lập 4 ranh giới bất biến (0% sai lệch tri thức + khóa chủ quyền Hoàng Sa/Trường Sa; gói bài học <= 5MB & Knowledge Graph <= 500KB; mượt >= 30 FPS / 2D Fallback với Demand Rendering & Web Worker offloading; chi phí biên AI/TTS gần bằng 0 & Zero-PII), quy ước Contract-First (`schemas/`) và phân vùng sở hữu giữa Product/Antigravity và Dev/Claude & Codex.
- Đã cập nhật `CLAUDE.md` và tạo mới `AGENTS.md`, `.antigravity/rules.md` cùng trỏ về `docs/SPEC_CORE.md` với thống nhất quy tắc: cấm hardcode tri thức, cấm push `main`/`Process`, giữ nguyên `item_datas/`, chạy `verify:all` trước khi commit, cấm tác vụ AI nặng trên Main Thread.
- Đã tạo `frontend/src/config/featureFlags.ts` (kèm unit test `frontend/src/config/featureFlags.test.ts` 3/3 pass) hỗ trợ độ ưu tiên `default -> localStorage -> URL query ?ff_<key>=1|0` cho đúng 9 cờ (mặc định `true`).
- Xác minh: `tsc` PASS, `vitest` PASS, `npm run build` PASS.

---

## Phase 2 — Contract-First Zod Schemas & Gỡ Hardcode PoC

- Đã cấu hình path aliases `@schemas/*`, `@packages/*`, `@content/*` trong `tsconfig.json`, `frontend/tsconfig.json` và `frontend/vite.config.mts` (tương thích build Vercel).
- Đã tạo 6 tệp Contract-First Zod Schemas tại `schemas/`:
  - `schemas/lesson.schema.ts` (`LessonSchema`, hỗ trợ `timeline[]`, `scenes3D[]`, `fallback2D`, `proceduralPov`, `checkpoints[]` kèm `bloomLevel: "remember" | "understand" | "apply"`, `textbookSource`, `verifiedByHitl`, `runtimeV2`)
  - `schemas/atlas.schema.ts` (`AtlasSchema`, `landmarks[]` có `priority` & `clusterGroup`, `geoLayers`, `metricsTables[]`, và `sovereigntyLock` bắt buộc cho **Quần đảo Hoàng Sa** & **Quần đảo Trường Sa**)
  - `schemas/graph.schema.ts` (`KnowledgeGraphSchema` với `nodes[]`, `deepLink`, `edges[]` và kiểm định toàn vẹn tham chiếu)
  - `schemas/rubric.schema.ts` (`RubricBankSchema` với `rubricNodes[]`, `requiredKeywords[]`, `synonyms[]`, `weight`, `contradictionTriggers[]`)
  - `schemas/telemetry.schema.ts` (`ClassAttemptTelemetrySchema` `.strict()` Zero-PII)
  - `schemas/index.ts` (barrel exports)
- Đã viết `scripts/compile-content.mjs` (zero-hallucination, chỉ bóc tách từ dữ liệu gốc trong repo) để sinh:
  - `content/raw-sgk/master-glossary.json` (tổng hợp mốc năm, nhân vật, sự kiện, địa danh và toạ độ chủ quyền Hoàng Sa/Trường Sa)
  - `content/compiled/lessons/*.json` (toàn bộ 10 bài học gồm 4 bài SGK Lịch sử lớp 9 + 6 bài Lịch sử Việt Nam, pass 100% `LessonSchema`)
  - `content/compiled/atlas.json` (34 tỉnh/thành, 127 địa danh, `sovereigntyLock` Hoàng Sa & Trường Sa kèm toàn bộ chi tiết trước đây hardcode trong `places.ts`, pass 100% `AtlasSchema`)
  - `content/compiled/rubrics.json` (19 rubric trích từ câu hỏi thảo luận mở thật của các bài học, gắn `verifiedByHitl: false`, `status: "draft_needs_hitl"`, pass 100% `RubricBankSchema`)
- Đã tạo `frontend/src/data/contentLoader.ts` (kèm `frontend/src/data/atlasSnapshot.ts` giữ lazy chunk Atlas) và refactor `frontend/src/lib/storage.ts` cùng `frontend/src/features/atlas/places.ts` đọc dữ liệu qua loader này.
- Xác minh: `tsc` PASS, Vitest `161/161` PASS, Backend `21/21` PASS, Atlas `30/30` PASS, `npm run build` PASS (`1.70s`), Bundle Budget PASS (`index.html: 121.1 KB gzip`, `classroom.html: 111.1 KB gzip`).

---

## Phase 3 — CI/CD Guardrails & Load Simulation (350–500 CCU)

- Đã tạo `scripts/validate-content.mjs` (Node.js thuần, 0 dependency ngoài, exit code `1` khi fail):
  - **Check 1**: Kiểm định toàn bộ `content/compiled/` (`lessons/*.json`, `atlas.json`, `rubrics.json`, và `knowledge-graph.json` khi có) khớp cấu trúc `schemas/` và chuẩn NFC.
  - **Check 2**: Đối chiếu `content/raw-sgk/master-glossary.json`, khóa cứng bắt buộc **Quần đảo Hoàng Sa** (`hoang-sa`, `da-nang`, `[16.575, 111.731]`) và **Quần đảo Trường Sa** (`truong-sa`, `khanh-hoa`, `[10.167, 114.038]`) trong `content/compiled/atlas.json`.
  - **Check 3**: Cảnh báo gói bài học `> 3 MB`, fail `> 5 MB`; fail `knowledge-graph.json > 500 KB` (khi có); in bảng dung lượng bundle `frontend/dist/` sau build.
- Đã tạo `scripts/load-sim.mjs` (Node `fetch` thuần, 0 dependency ngoài) nhận `--url` và `--ccu=350` (hỗ trợ 350–500 CCU), in `p50`/`p95`/`max` latency, `error rate` và tổng MB truyền tải.
- Đã thêm các scripts vào `package.json`: `verify:content`, `verify:all`, `bench:load`.
- Đã tạo `.github/workflows/ci-guardrails.yml` chạy `npm run verify:all` (+ unit & atlas tests) cho PR vào `develop`, `Process`, `main`.
- Xác minh: `npm run verify:all` PASS 100% (exit code `0`), `frontend/dist/` `27,284.58 KB` (`364` files), initial JS gzip `121.1 KB` (`index.html`) / `111.1 KB` (`classroom.html`) <= `200 KB`.

---

## Phase 4 — Hardware Probe, Motion Engine, SHA-256 Offline PWA & Zero-PII LAN Relay (Chặng 2/5)

- **Hardware Probe (`packages/hardware-probe/index.ts`)**:
  - Triển khai `probeHardware()` (< 300ms): đo WebGL2, `MAX_TEXTURE_SIZE`, WebGPU (`navigator.gpu`), `deviceMemory`, `hardwareConcurrency`, `connection.effectiveType`, `prefers-reduced-motion`, và mẫu FPS khởi tạo.
  - Phân hạng tự động `tier: 1 | 2 | 3` kèm `reasons[]`; hỗ trợ `getTierOverride()` / `setTierOverride(tier | null)` lưu `localStorage` và phát sự kiện chuyển tier tức thì.
- **Motion Engine & 3-Tier Adaptive Rendering (`packages/motion-engine/index.ts` & `frontend/`)**:
  - `DemandRenderController`: chỉ chạy `requestAnimationFrame` khi có tương tác/hoạt cảnh, tự ngắt rAF về trạng thái `IDLE 0% GPU` khi tĩnh; khóa `dt <= 0.05s`, trần đều 30 FPS ở Tier 2, tự tạm dừng khi `document.hidden` hoặc ra khỏi viewport (`IntersectionObserver`).
  - `frontend/src/scene/silk-map.ts`: tích hợp Demand Rendering, khóa Tier 2 (`pixelRatio <= 1.0`, tắt antialias/shadow, 30 FPS cap) và dọn dẹp triệt để VRAM (InstancedMesh, Geometry, Material, Texture, Environment, `renderLists` & `WEBGL_lose_context`) trong `destroy()`.
  - `frontend/src/components/Fallback2DScene.tsx` (Tier 3): lược đồ 2D Vector tương tác (SVG) không dùng WebGL/Three.js, giữ đầy đủ diễn biến, mốc nhãn tương tác và thanh điều khiển.
  - `frontend/src/components/ProceduralPovPlayer.tsx`: trình phát Procedural POV (JSON-to-Media) đọc `proceduralPov` từ `content/compiled/lessons/*.json`, chỉ dùng CSS GPU-composited (`transform`, `opacity`), tôn trọng `prefers-reduced-motion`.
  - `frontend/src/features/atlas/IllustrationAtlas.tsx`: tích hợp `clusterViewportMarkers` (viewport culling + gom cụm điểm mốc theo mức zoom cho Mobile/iPad).
  - **CSS Audit**: loại bỏ 100% (8/8 vị trí) `backdrop-blur*` / `backdrop-filter: blur` trên panel/modal phủ lên canvas 3D/Atlas/Timeline, thay bằng nền sạch tông `#0A2920` & trắng/giấy lụa.
  - `frontend/src/components/DevDebugHud.tsx` (lazy-load, chỉ kích hoạt khi có `?debug=1`): chuyển nhanh Tier 1/2/3/Auto, hiển thị FPS thực, trạng thái `ACTIVE` / `IDLE 0% GPU`, JS Heap, trạng thái Offline Cache và slot Edge-AI Worker.
- **Offline-First PWA & SHA-256 Integrity**:
  - Tạo `scripts/generate-checksums.mjs` sinh `content/compiled/manifest-checksums.json` (12 tệp, 715.60 KB) và gắn kiểm định SHA-256 tự động vào `verify:content` / `verify:all`; cấu hình Vite copy `content/compiled/` vào `frontend/dist/compiled/`.
  - Tạo `packages/offline-store/index.ts`: IndexedDB (fallback `localStorage`) lưu tiến độ, trạng thái FSRS, hàng đợi `deltaSyncQueue` chuẩn `ClassAttemptTelemetrySchema` Zero-PII tự flush khi `online`, và xác thực `crypto.subtle.digest('SHA-256', ...)` kèm tự dọn cache lỗi + báo `corrupted_retry_required`.
  - Thêm `frontend/public/manifest.webmanifest`, nâng cấp `frontend/public/sw.js` (`v3`), gắn `OfflinePackControl.tsx` ("Tải học ngoại tuyến" / "Sẵn sàng offline") vào `LessonPage.tsx`.
- **Local Classroom Relay Zero-PII (`tools/lan-relay/`)**:
  - Tạo `tools/lan-relay/server.mjs` (Node thuần, 0 dependency) & `tools/lan-relay/README.md`: phục vụ `frontend/dist/` & `content/compiled/` với `Cache-Control`, `GET /relay-status`, `POST /api/telemetry/batch` (kiểm Zero-PII nghiêm ngặt + snapshot JSON atomic) và `GET /api/teacher/weakness-summary?classCode=...` (Top 3 nút kiến thức hổng nhiều nhất realtime).
- **Xác minh**: `npm run verify:all` PASS (exit 0), `node --check tools/lan-relay/server.mjs` PASS, Vitest (166 tests) + Backend (21 tests) + Atlas (30 tests) + LAN Relay Zero-PII/Top-3 Weakness PASS, 0 `backdrop-blur` còn lại.

---

## Phase 5 — Edge-AI Worker, RAM Time-Multiplexing, Int8 Semantic Index, On-Device TTS & FSRS Review (Chặng 3/5)

- **Mini Knowledge Graph & Pre-Computed Int8 Semantic Index**:
  - Tạo `scripts/build-knowledge-graph.mjs` sinh `content/compiled/knowledge-graph.json` (**109 nodes, 201 edges, 97.15 KB** < 500 KB) từ 4 bài SGK Lịch sử lớp 9 và Atlas (kèm Hoàng Sa, Trường Sa & các địa danh trọng điểm), nối đủ 4 trục Thời gian – Không gian – Thực thể – Nhân quả với `deepLink` chuẩn `KnowledgeGraphSchema`.
  - Tạo `scripts/build-semantic-index.mjs` sinh `content/compiled/semantic-index.json` (**176 docs, 699 từ IDF, vector Int8 64 chiều, 168.33 KB** <= 300 KB), gắn vào `npm run verify:content` & `verify:all`, cập nhật `scripts/validate-content.mjs` kiểm trần `<= 300 KB` và chạy lại `generate-checksums.mjs` (14 tệp, SHA-256 100%).
- **Edge-AI Worker + RAM Time-Multiplexing chống OOM**:
  - `packages/edge-ai/hybridScorer.ts` & `packages/edge-ai/semanticWorker.ts`: Dedicated Web Worker tách khỏi Main Thread (`semanticWorker-*.js` chỉ 4.62 KB), chạy Hybrid scoring (BM25 + Bi-gram tiếng Việt + Int8 Cosine < 15ms, 0 MB tải thêm, 100% offline), kèm khung lazy `WebGpuOnnxEmbeddingAdapter` (Cache Storage, chỉ kích hoạt ở Tier 1 khi bật `enableWebGpuEmbeddings`, tự fallback mượt về Hybrid Int8).
  - `packages/motion-engine/resourceArbiter.ts` & `packages/edge-ai/workerClient.ts`: Time-Multiplexing RAM — khi Sa bàn 3D (`silk-map.ts`) hoặc Storytime POV (`ProceduralPovPlayer.tsx`) active -> lập tức gọi `workerClient.suspendAndTerminate()` đưa RAM Worker về `0 MB`; tự hủy sau 90 giây nhàn rỗi; Dev Debug HUD (`?debug=1`) hiển thị `Worker RAM: TERMINATED (0MB) | ACTIVE`.
- **On-Device TTS cho Storytime POV (`packages/edge-ai/ttsEngine.ts`)**:
  - Tích hợp Web Speech API (`vi-VN`, tự chọn giọng tiếng Việt tự nhiên nhất, play/pause/resume/stop, tốc độ 0,85×–1,5× khớp từng phân cảnh `ProceduralPovPlayer.tsx`) kèm interface `OfflineVoiceAdapter` sẵn sàng cắm Piper WASM / OPUS sau này (chi phí TTS = 0đ).
- **FSRS Adaptive Engine & Ôn tập nhanh 5 phút (`packages/adaptive-engine/index.ts` & `frontend/`)**:
  - Cài FSRS client-side (`reviewCard`, `computeRetrievability`, `generateQuickReviewSession`, `getClassWeaknessSummary`).
  - Tạo tuyến lazy `#/review` (`frontend/src/routes/review.tsx`) gắn trực tiếp vào thanh điều hướng chính (`__root.tsx`) và `student.tsx`: làm 5 câu ưu tiên nút kiến thức sắp quên/sai, cập nhật FSRS vào `offline-store`, đẩy telemetry Zero-PII vào `deltaSyncQueue`, hiển thị độ thành thạo theo chuyên đề và nút **Deep-link chữa lỗi** ("Xem lại trên Sa bàn / Atlas") ngay khi chọn sai.
  - Tạo `frontend/src/components/TeacherWeaknessCard.tsx` gắn vào Dashboard Giáo viên (`teacher.tsx`): lấy realtime **Top 3 điểm kiến thức lớp đang hổng** từ `/api/teacher/weakness-summary` (LAN Relay) và tự fallback sang dữ liệu cục bộ khi chạy độc lập.
- **Xác minh**: `npm run verify:all` PASS (exit 0), Vitest (170+ tests gồm `edge-ai-adaptive.test.ts`), Backend (21 tests), Atlas (30 tests) PASS 100%, initial JS gzip giữ dưới ngân sách `200 KB`.

---

## Phase 6 — Teacher Co-Pilot, Micro-Rubric, 3-Tier QA Funnel, Content Compiler & Asset Compressor (Chặng 4/5)

- **Teacher Co-Pilot (`frontend/src/routes/copilot.tsx`, bọc `enableTeacherCopilot`, lazy chunk `6.03 KB` gzip)**:
  - **Interactive Lesson Deck**: cho phép giáo viên chọn 2–4 mốc Sa bàn 3D / Địa danh Atlas (bao gồm Hoàng Sa & Trường Sa), sắp xếp thứ tự, lưu deck cục bộ (`localStorage`) và mở chế độ trình chiếu toàn màn hình sạch ngay trên lớp (hỗ trợ phím mũi tên & nhảy trực tiếp tới Sa bàn/Atlas).
  - **Constraint-Based Exam Generator (5–15 phút)**: chọn chuyên đề, số câu, ma trận tỉ lệ Nhận biết / Thông hiểu / Vận dụng, sinh nhiều mã đề trộn (`Mã 101`, `102`, `103`...) từ `content/compiled/`, tự vẽ biểu đồ cột SVG từ `metricsTables` trong `atlas.json` và nút **In đề & Đáp án** chuẩn CSS `@media print`.
- **Micro-Rubric Evaluator (`packages/rubric-evaluator/index.ts` & `frontend/src/components/MicroRubricBox.tsx`, bọc `enableMicroRubric`)**:
  - Chấm câu trả lời tự luận ngắn off-main-thread qua `workerClient.scoreRubric`: chuẩn hóa tiếng Việt có dấu/không dấu + cụm khái niệm + `synonyms`, tính độ phủ ý từng `rubricNode`, quét `contradictionTriggers` cảnh báo nhận định sai lệch lịch sử/chủ quyền, hiển thị trực quan trong tab Câu hỏi của `LessonPage.tsx` kèm trích dẫn chuẩn.
- **Phễu Hỏi-Đáp 3 Tầng (`packages/qa-gateway/index.ts` & `frontend/src/components/QaFunnelBox.tsx`, bọc `enableQaFunnel`)**:
  - **Guardrail** chạy thật: từ chối lịch sự câu hỏi ngoài chương trình SGK lớp 9 hoặc xuyên tạc lịch sử/chủ quyền Hoàng Sa – Trường Sa.
  - **Tier 2 (`SemanticCacheAdapter`, `similarityThreshold = 0.88`)**: cache kiểm chứng cho câu hỏi trọng tâm SGK + Atlas.
  - **Tier 1 (On-Device `semanticWorker`, 0đ)**: trả lời tức thì từ `semantic-index.json` + `knowledge-graph.json` kèm trích dẫn và nút nhảy thẳng tới bài/Atlas.
  - **Tier 3 (`StrictGroundedRagAdapter`)**: interface chuẩn sẵn sàng cắm backend RAG.
  - Gắn trong `LessonPage.tsx` hiển thị rõ nhãn `Edge-AI Tier 1` / `Verified Cache` / `Guardrail`.
- **Content Compiler & Asset Compressor (`tools/content-compiler/`, tách biệt 100% khỏi `frontend/src/`)**:
  - Tạo `README.md`, `extract.template.ts`, `fact-check.mjs`, `hitl-diff.mjs`, `asset-budget.mjs`, `compress-assets.mjs` (`--dry-run` mặc định & `--apply` sao lưu vào `.asset-backups/`, đã thêm vào `.gitignore`).
  - Xác nhận `0` import `tools/` trong `frontend/src/`, `node --check` pass 4/4 file `.mjs`, `fact-check.mjs` pass 0 cờ đỏ trên `bai-1-lien-xo.json` & `atlas.json`.

### Kết quả `node tools/content-compiler/compress-assets.mjs --dry-run`

- **Công cụ phát hiện trên máy**: `gltf-transform=NO`, `sharp=NO`, `ffmpeg=NO`
- **Tổng tài nguyên đã quét**: `295` tệp · **Vượt trần ngân sách**: `6` tệp

| Tệp vượt trần | Hiện tại (KB) | Mục tiêu (KB) | Lệnh PowerShell nén gợi ý |
| --- | ---: | ---: | --- |
| `frontend/public/assets/logo/Gemini_Generated_Image_a5qe89a5qe89a5qe.png` | 6,261.4 | 150 | `npx sharp-cli -i "frontend\public\assets\logo\Gemini_Generated_Image_a5qe89a5qe89a5qe.png" -o "frontend\public\assets\logo\Gemini_Generated_Image_a5qe89a5qe89a5qe.webp" --format webp --quality 80` |
| `frontend/public/atlas/terrain.png` | 1,056.1 | 150 | `npx sharp-cli -i "frontend\public\atlas\terrain.png" -o "frontend\public\atlas\terrain.webp" --format webp --quality 80` |
| `frontend/public/atlas/illustration-v2.webp` | 507.9 | 250 | `npx sharp-cli -i "frontend\public\atlas\illustration-v2.webp" -o "frontend\public\atlas\illustration-v2.webp" --format webp --quality 76 --resize 1600` |
| `frontend/public/logo-icon.png` | 487.0 | 150 | `npx sharp-cli -i "frontend\public\logo-icon.png" -o "frontend\public\logo-icon.webp" --format webp --quality 80` |
| `frontend/public/landing/media/hero.webp` | 264.3 | 250 | `npx sharp-cli -i "frontend\public\landing\media\hero.webp" -o "frontend\public\landing\media\hero.webp" --format webp --quality 76 --resize 1600` |
| `frontend/public/logo-full.png` | 173.7 | 150 | `npx sharp-cli -i "frontend\public\logo-full.png" -o "frontend\public\logo-full.webp" --format webp --quality 80` |

- **Xác minh**: `npm run verify:all` PASS (exit 0), Vitest (gồm `phase6-tools.test.ts`), Backend (21 tests), Atlas (30 tests) PASS 100%.
