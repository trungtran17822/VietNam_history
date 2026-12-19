# Báo Cáo Hoàn Thiện 5 Đầu Công Việc UI/UX & Kiểm Toán Edge-AI Trên Nền `Staging`

- **Nhánh làm việc:** `feat/polish-5-tasks-on-staging` (base `Staging` commit `13be380` — PR #47)
- **Chế độ thực thi:** Local-only (`origin (push) DISABLED_NO_PUSH`, không đụng `Staging`/`main`/`Process`, giữ nguyên `item_datas/`).
- **Trạng thái tổng thể:** **5/5 công việc hoàn tất sạch (`DONE`)**, toàn bộ 5 cổng kiểm toán cuối phiên đạt **PASS (exit code 0)**.

---

## 1. Bảng Trạng Thái 5/5 Công Việc & Cách Tích Hợp Với Nền `Staging`

| # | Công việc | Trạng thái | Commit cục bộ | Cách đồng bộ & tích hợp với các tệp mới của `Staging` |
| :-: | --- | :-: | :-: | --- |
| **1** | **Hệ thống font chữ 3 tầng (100% offline)** | **DONE** | `9e5e847` | Cập nhật trực tiếp `frontend/src/typography.css` (1 hệ `@font-face` duy nhất, không chồng chéo): `--font-heading: 'Lora', Georgia, serif` (600, 700), `--font-body: 'Be Vietnam Pro', system-ui, sans-serif` (400, 500, 600, `tabular-nums`), `--font-article` & alias `--font-content: 'Source Serif 4', 'Lora', Georgia, serif` (400, 600, `16px / 1.75`) để tương thích 100% với lớp `font-content` của `Staging`. Đóng gói đúng 14 tệp `.woff2` (`vietnamese` + `latin`, tổng **`204.17 KB <= 350 KB`**), gỡ 4 tệp Noto cũ & mọi link Google Fonts CDN trong `dioramas/*.html` và `storytime/*/index.html`, đồng bộ `index.html`, `classroom.html`, `routes/fonttest.tsx`, `atlas/scene.ts`, `docx-export.ts`, `illustration.ts` và `tests/e2e/teacher-ui.spec.js`. |
| **2** | **Sa bàn 3D — Nút `Xoay sa bàn` & `Góc nhìn ban đầu`** | **DONE** | `f13b2b9` | Đồng bộ trên **cả 2 kiến trúc Sa bàn 3D**: (1) `SilkMapScene` (`frontend/src/scene/silk-map.ts`) + `ScenePlayer` (`frontend/src/components/Player.tsx`) — bổ sung thanh công cụ góc trên phải `data-sandtable-action="toggle-rotate"` (vàng đồng `#C8A96A` khi bật) và `data-sandtable-action="reset-view"` (bay mượt `450ms` cubic ease-out, tức thì khi `prefers-reduced-motion`), tự tắt `autoRotate` ngay khi kéo chuột/chạm tay (`onDown`) qua sự kiện `sandtable:viewchange`, giữ nguyên toàn bộ ID E2E của `ViewControls` và `DemandRenderController` (`IDLE 0% GPU`) + `ResourceArbiter`; (2) Hai sa bàn bảo tàng độc lập `frontend/public/dioramas/ww2-diorama.html` & `bai-4-ww2.html` — thêm đủ 2 nút, lưu `initialCameraPosition`/`initialControlsTarget`, tự tắt `controls.autoRotate` trên sự kiện `start`, reset 450ms ease-out và gỡ 100% `backdrop-filter: blur()`. Bổ sung 5 unit test trong `frontend/src/scene/sandtable-controls.test.ts`. |
| **3** | **Hướng dẫn tương tác Spotlight trên UI cho Giáo viên** | **DONE** | `951c247` | Giữ nguyên `frontend/src/routes/guide.tsx`, `frontend/src/lib/teacher-help.ts`, và `frontend/src/components/TeacherAssistant.tsx` của `Staging`. Xây dựng `frontend/src/components/teacher-guide/TeacherUiWalkthrough.tsx` (tải lười `React.lazy()`, lớp phủ SVG cutout 0 `backdrop-blur`, viền `#C8A96A`, phím `Esc`/`ArrowLeft`/`ArrowRight`, hỗ trợ màn `360px`) + `frontend/src/lib/teacherWalkthroughSteps.ts` (liên kết topic ID từ `teacher-help.ts`, tự nhận diện và lọc DOM thật cho 5 khu vực). Trên `frontend/src/routes/__root.tsx`, lọc bỏ mục `/guide` khỏi thanh nav ngang desktop để chỉ hiển thị **1 nút `Hướng dẫn` duy nhất** (`aria-label="Hướng dẫn sử dụng giao diện giáo viên"`, chạm `>= 44×44px`, chỉ ở chế độ Giáo viên, không tự động bật, có chấm vàng nhắc nhẹ lưu `localStorage`). Bảo toàn `?debug=1`, `?bench=1`, `tests/e2e/teacher-ui.spec.js`. Bổ sung 4 unit test trong `frontend/src/lib/teacher-walkthrough.test.ts`. |
| **4** | **Gỡ thanh vỏ UI `Storytime POV` & `Procedural POV` thừa** | **DONE** | `f4f7509` | Gỡ thanh header tối màu `Video kể chuyện — Bài 1` (`Khởi chạy tại đây` / `Mở toàn màn hình`) và thanh khung trắng `Nghe kể chuyện theo từng cảnh` / `Mở lời kể` (`ProceduralPovPlayer` toggle) trong `frontend/src/components/Player.tsx`. Giữ nguyên 100% trình phát Video 16:9 `TimelinePlayer.tsx`, giữ trọn bộ giọng đọc **NamMinh `.opus`** của `Staging` (`packages/edge-ai/ttsEngine.ts`, `frontend/public/audio/tts/`, `content/compiled/tts-manifest.json`, `tts-narrator.test.ts`), đồng thời nối trực tiếp `resourceArbiter.acquireMediaSlot` / `releaseMediaSlot` vào `TimelinePlayer.tsx` để bảo đảm Edge-AI Worker về `TERMINATED (0MB)` khi phát video. Gỡ `backdrop-filter: blur()` trong `storytime/*/index.html` và thêm assertion chống hồi quy trong `pov-script.test.ts`. |
| **5** | **Xóa nút `Toàn đồ` & popup `Toàn đồ Việt Nam` + đồng bộ E2E** | **DONE** | `0190884` | Xác nhận `AtlasWorkspace.tsx`, `IllustrationAtlas.tsx`, `ReliefMap.tsx` và `tests/e2e/atlas.spec.js` trên nền `Staging` đã gỡ sạch 100% nút `Toàn đồ` & popup `Toàn đồ Việt Nam` (0 kết quả grep). Giữ lại `public/atlas/illustration-v2.webp` vì vẫn được `IllustrationAtlas.tsx` sử dụng làm chế độ dự phòng khi tắt `enableAtlasRelief`. Cập nhật `frontend/src/content/atlas/SOURCES.md`, bổ sung regression guard trong `frontend/src/lib/atlas-tiles.test.ts`, xác nhận `tests/e2e/authoring.spec.js` đã có `{ exact: true }` ở dòng 31–32 (`Đáp án 1`, `Đáp án 2`), và kiểm tra cú pháp `node --check` cho toàn bộ file `.spec.js`. |

---

## 2. Kết Quả Thực Đo 5 Cổng Kiểm Định Cuối Phiên

| # | Lệnh kiểm định | Kết quả thực đo | Trạng thái |
| :-: | --- | --- | :-: |
| **1** | `npx vitest run --config frontend/vite.config.mts` | **32/32 test files passed**, **274/274 tests passed** (5.83s), gồm `tts-narrator.test.ts` (4/4), `sandtable-controls.test.ts` (5/5), `teacher-walkthrough.test.ts` (4/4), `pov-script.test.ts` (3/3), `atlas-tiles.test.ts` (4/4), `edge-ai-adaptive.test.ts` (5/5). | **PASS** |
| **2** | `node scripts/verify-edge-runtime-contract.mjs` | 0 ONNX/WASM/Piper/Benchmark/Three.js rò rỉ vào initial chunks; 100% đồng bộ SHA-256 `manifest-checksums.json`, `semantic-index.json`, `tts-manifest.json`; 100/100 case `qa-eval-100.json` khớp giáo trình; 100% Sovereignty Refusal. | **PASS** |
| **3** | `npm run verify:eval` | **Group 1 (50):** Top-1 `94%` (47/50), Top-3 `100%` (50/50), Citation `100%`, Latency `p50=1.92ms / p95=2.96ms`. **Group 2 (25):** CacheHit `100%`, ZeroLLM `100%`. **Group 3 (25):** RefusalRecall `100%`, RefusalPrecision `100%`, **SovereigntyRefusal `100%` (10/10)**. | **PASS** |
| **4** | `npm run verify:adversarial` | **6/6 passed, 0 failed** (Test A Year Guard, Test B Sovereignty Lock Hoàng Sa – Trường Sa, Test C Refusal Guardrail, Test D Semantic Cache Hit, Test E SHA-256 Integrity, Test F RAM Time-Multiplexing `suspendAndTerminate()`). | **PASS** |
| **5** | `npm run verify:all` | Toàn bộ pipeline (`verify:content` + `verify:adversarial` + `verify:eval` + `tsc` ×2 + `vite build` + `bundle-budget` + `validate-content --post-build` + `verify:edge-contract`) **exit code 0**. | **PASS** |

---

## 3. Đo Đạc Ngân Sách Dung Lượng & Chi Tiết `frontend/dist/`

| Hạng mục | Số liệu thực đo | Ngưỡng / Mục tiêu | Đánh giá |
| --- | ---: | ---: | :-: |
| `index.html` initial JS (gzip) | **122.9 KB** | `<= 200 KB` | **PASS** |
| `classroom.html` initial JS (gzip) | **125.0 KB** | `<= 200 KB` | **PASS** |
| `content/compiled/semantic-index.json` | **230.39 KB** | `<= 300 KB` | **PASS** |
| `frontend/public/fonts/` (14 tệp `.woff2` `vietnamese` + `latin`) | **204.17 KB** | `<= 350 KB` | **PASS** |
| `frontend/public/audio/tts/` (128 tệp `.opus` + `index.json` của `Staging`) | **3.232 MB** | Giữ nguyên 100% | **PRESERVED** |
| Tổng `frontend/dist/` (780 tệp) | **33.54 MB raw** (`24.78 MB gzip`) | Warn `> 25 MB` / Fail `> 35 MB` | **PASS (Cảnh báo > 25 MB)** |

### Phân bổ dung lượng từng thư mục con trong `frontend/dist/` (để team cân nhắc nếu muốn hạ dưới 25 MB raw)

| Thư mục con | Số tệp | Dung lượng (KB) | Dung lượng (MB) | Ghi chú |
| --- | ---: | ---: | ---: | --- |
| `atlas/` | 378 | 11,877.39 KB | **11.599 MB** | Ảnh địa danh + tile WebP + `terrain.png` (961 KB) + `illustration-v2.webp` (385 KB) |
| `compiled/` | 38 | 6,890.30 KB | **6.729 MB** | 31 bài học biên dịch + `knowledge-graph.json` + `practice-bank.json` + `semantic-index.json` |
| `assets/` | 145 | 4,328.35 KB | **4.227 MB** | Lazy JS/CSS chunks (`vendor-three`, `atlas-geo-data`, `vendor-react`, `silk-map`…) |
| `landing/` | 31 | 3,626.93 KB | **3.542 MB** | Ảnh minh họa trang chủ công khai |
| `audio/` | 128 | 3,309.85 KB | **3.232 MB** | Bộ giọng đọc `.opus` NamMinh có sẵn trên `Staging` (giữ nguyên 100%, không xóa) |
| `lessons/` | 32 | 2,890.53 KB | **2.823 MB** | Ảnh bìa bài học WebP |
| `dioramas/` | 6 | 916.19 KB | **0.895 MB** | Sa bàn WW2 độc lập + `three.module.min.js` cục bộ |
| `fonts/` | 14 | 204.17 KB | **0.199 MB** | Hệ font 3 tầng offline (`Lora`, `Be Vietnam Pro`, `Source Serif 4`) |
| `storytime/` | 2 | 100.51 KB | **0.098 MB** | Tệp HTML hoạt hình tĩnh cục bộ |

---

## 4. Xác Nhận Rào Chắn Thiết Kế, Chủ Quyền & Độ Sạch Mã Nguồn

- **0 chuỗi thừa trên UI:** Grep toàn bộ `frontend/src/` xác nhận 0 chuỗi hiển thị `"Trình kể chuyện Procedural POV siêu nhẹ"`, `"JSON-to-Media, không tải MP4"`, `"Mở Procedural POV"`, `"Storytime POV —"`.
- **0 nút/popup `"Toàn đồ Việt Nam"`:** Grep toàn bộ `frontend/src/` và `tests/e2e/` xác nhận 0 nút/popup `"Toàn đồ"` / `"Toàn đồ Việt Nam"`.
- **0 `backdrop-filter: blur()` / `backdrop-blur`:** Đã gỡ toàn bộ trong cả `frontend/src/`, `frontend/public/dioramas/*.html`, và `frontend/public/storytime/*/index.html`.
- **`frontend/src/routeTree.gen.ts`:** Khớp hoàn toàn với toàn bộ 14 tệp route trong `frontend/src/routes/`.
- **`tests/e2e/authoring.spec.js`:** Đã có `{ exact: true }` tại dòng 31 (`getByLabel('Đáp án 1', { exact: true })`) và dòng 32 (`getByLabel('Đáp án 2', { exact: true })`); `node --check` PASS trên `teacher-ui.spec.js`, `atlas.spec.js`, và `authoring.spec.js`.
- **Chủ quyền biển đảo:** Khóa cứng **Quần đảo Hoàng Sa (TP. Đà Nẵng)** và **Quần đảo Trường Sa (Tỉnh Khánh Hòa)** vượt qua 100% bài kiểm định (`validate-content`, `verify:adversarial`, `verify:eval`, `atlas-tiles.test.ts`).
