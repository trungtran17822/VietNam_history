# DEV HANDOVER — Kiến Trúc Scale Chạm Sử (Phase 0–9 · 100% Hoàn Thiện)

> **Tài liệu bàn giao kỹ thuật cho Team Dev (Claude Code & Codex)**
> **Nguồn chân lý bắt buộc**: [docs/SPEC_CORE.md](./SPEC_CORE.md) · **Nhánh hiện tại**: `feat/scale-architecture-v1` (local-only, chưa push).
> **Bổ sung Phase 9**: Toàn bộ 3 điểm cắm trước đây đã có triển khai chạy thật ở local/serverless — Team Dev chỉ cần sao chép `.env.example` thành `.env` và điền khóa API khi kích hoạt chế độ Live Cloud!

---

## 1. Phân Tách Trạng Thái Module: Đã Chạy Thật 100% (A) vs Cấu Hình Kích Hoạt Live Cloud (B)

### (A) Toàn bộ Module đã chạy thật 100% tại Client / Local (0đ chi phí biên)

| Nhóm | Đường dẫn | Chức năng chạy thật | Ghi chú kiểm định |
| --- | --- | --- | --- |
| **Contract Schemas** | `schemas/*.ts` | 5 Zod schemas (`LessonSchema`, `AtlasSchema` khóa chủ quyền Hoàng Sa/Trường Sa, `KnowledgeGraphSchema`, `RubricBankSchema`, `ClassAttemptTelemetrySchema` `.strict()` Zero-PII) | `tsc` + Vitest 100% |
| **Feature Flags** | `frontend/src/config/featureFlags.ts` | 9 cờ chuẩn (`default -> localStorage -> ?ff_<key>=1\|0`) | `featureFlags.test.ts` |
| **Compiled Content** | `content/compiled/` & `frontend/src/data/contentLoader.ts` | 10 bài học (4 SGK lớp 9 + 6 Sử VN), Atlas (34 tỉnh/TP, 127 địa danh, Hoàng Sa & Trường Sa), 19 rubrics, `knowledge-graph.json` (`97.15 KB`), `semantic-index.json` (`168.33 KB`), `manifest-checksums.json` (SHA-256) | `npm run verify:all` |
| **Hardware Probe & Motion** | `packages/hardware-probe/index.ts`, `packages/motion-engine/index.ts`, `resourceArbiter.ts` | Probe < 300ms phân 3 Tier; Demand Rendering (`IDLE 0% GPU`), `dt <= 0.05s`, 30 FPS cap Tier 2, auto-pause `document.hidden` & `IntersectionObserver`, VRAM & `WEBGL_lose_context` cleanup, Tier 3 SVG 2D Fallback (`Fallback2DScene.tsx`), Atlas viewport culling + clustering, 0 `backdrop-blur` | `motion-probe.test.ts` |
| **Procedural POV & TTS** | `frontend/src/components/ProceduralPovPlayer.tsx`, `packages/edge-ai/ttsEngine.ts` | JSON-to-Media chỉ dùng `transform`/`opacity` (0 MP4), tôn trọng `prefers-reduced-motion`; Web Speech API `vi-VN` (play/pause/resume/stop, 0.85×–1.5×) | Chạy offline tại thiết bị |
| **Edge-AI Worker (Anti-OOM)** | `packages/edge-ai/{hybridScorer.ts,semanticWorker.ts,workerClient.ts}` | Dedicated Web Worker (`6.04 KB`), Hybrid BM25 + Bi-gram + Int8 Cosine (`< 15ms`, 0 MB tải thêm); RAM Time-Multiplexing tự hủy Worker về `0 MB` khi 3D/POV active và sau 90s nhàn rỗi | `edge-ai-adaptive.test.ts` |
| **Offline PWA & SHA-256** | `packages/offline-store/index.ts`, `frontend/public/{sw.js,manifest.webmanifest}`, `OfflinePackControl.tsx` | IndexedDB (fallback `localStorage`), tiến độ + FSRS + `deltaSyncQueue` Zero-PII, kiểm `crypto.subtle.digest('SHA-256', ...)` tự dọn cache lỗi (`corrupted_retry_required`) | `offline-store.test.ts` |
| **FSRS & Quick Review** | `packages/adaptive-engine/index.ts`, `frontend/src/routes/review.tsx`, `TeacherWeaknessCard.tsx` | Ôn tập nhanh 5 phút (`#/review`), cập nhật FSRS, deep-link chữa lỗi về Sa bàn/Atlas, thẻ Top 3 lỗ hổng lớp trên Dashboard GV | `edge-ai-adaptive.test.ts` |
| **Teacher Co-Pilot** | `frontend/src/routes/copilot.tsx` | Interactive Lesson Deck (2–4 mốc, trình chiếu sạch) & Constraint-Based Exam Generator (5–15 phút, trộn Mã đề 101–104, biểu đồ SVG từ `atlas.json`, `@media print`) | Build lazy chunk `6.03 KB` gzip |
| **Micro-Rubric & QA 3 Tầng** | `packages/rubric-evaluator/`, `packages/qa-gateway/`, `MicroRubricBox.tsx`, `QaFunnelBox.tsx` | Chấm tự luận ngắn off-main-thread qua Worker + `contradictionTriggers`; QA Tier 1 (Int8 Worker) + Tier 2 Verified Cache (`0.88`) + Refusal Guardrail | `phase6-tools.test.ts` |
| **Local LAN Relay & CI Tools** | `tools/lan-relay/server.mjs`, `tools/content-compiler/*`, `scripts/load-sim.mjs` | LAN server 0 dependency (`GET /relay-status`, `POST /api/telemetry/batch` Zero-PII, `GET /api/teacher/weakness-summary`), `fact-check.mjs`, `hitl-diff.mjs`, `asset-budget.mjs`, `compress-assets.mjs` | `node --check` 25/25 `.mjs` pass |

---

### (B) Cấu Hình Kích Hoạt Live Cloud (Đã Hoàn Thiện Code Trong Phase 9 — Chỉ Cần Điền `.env`)

1. **CLI Biên dịch Học liệu (`tools/content-compiler/compile-lesson.mjs`)**:
   - Đã chạy thật 4 bước (`--provider=mock` offline, `--provider=gemini` / `--provider=openai` live REST API). Chỉ cần điền `LLM_PROVIDER` + `GEMINI_API_KEY` hoặc `OPENAI_API_KEY` trong `.env`.
2. **QA Tầng 2 & Tầng 3 (`packages/qa-gateway/{semanticCache.ts,strictGroundedRag.ts}` + `api/qa-rag.mjs`)**:
   - Đã chạy thật với `LocalJsonCacheStore`, `EdgeKvCacheStore` (Upstash/Vercel KV REST API qua `KV_REST_API_URL`, `KV_REST_API_TOKEN`) và `StrictGroundedRagEngine` (Pre-filter + Post-filter + `local_strict_extractive` / Live LLM), gắn sẵn `POST /api/qa-rag` vào cả Vercel và `tools/lan-relay/server.mjs`.
3. **Edge-AI WebGPU/ONNX & Giọng Đọc OPUS/Piper (`packages/edge-ai/{onnxEmbeddingRunner.ts,ttsEngine.ts}`)**:
   - Đã hoàn thiện `prepareLazyOnnxEmbeddings()` (Cache Storage `'cham-su-edge-models-v1'`, kích hoạt qua `VITE_EDGE_MODEL_BASE_URL` + nút bật/tắt trên Dev HUD `?debug=1`) và chuỗi TTS 3 nấc (**OPUS `tts-manifest.json`** -> **Piper WASM** -> **Web Speech `vi-VN`**).

---

## 2. Danh Sách Lệnh Chạy Nhanh

```bash
# Cổng kiểm định toàn diện (Build KG/Int8/TTS + SHA-256 + Validate + 6 Adversarial Tests + tsc + Vite Build + 200KB Budget)
npm run verify:all

# Chạy riêng bộ 6 test đối kháng (Zero-Hallucination, Hoàng Sa/Trường Sa, Guardrail, Cache, SHA-256, RAM 0MB)
npm run verify:adversarial

# Biên dịch học liệu 4 bước khép kín (mock offline hoặc live gemini/openai)
node tools/content-compiler/compile-lesson.mjs --input content/raw-sgk/sample-input.txt --out /tmp/draft.json --provider=mock

# Sinh manifest giọng đọc OPUS cho toàn bộ Procedural POV
node tools/content-compiler/generate-tts-manifest.mjs

# Chạy toàn bộ unit tests (Vitest + Backend) & Atlas data/sovereignty tests
npm run test:unit && npm run atlas:test

# Khởi chạy máy chủ LAN Relay nội bộ (phục vụ frontend/dist, /compiled, /api/telemetry/batch, /api/qa-rag)
node tools/lan-relay/server.mjs --port=4173

# Mô phỏng tải 350–500 CCU (0 dependency)
npm run bench:load -- --url=http://localhost:4173 --ccu=350

# Quét ngân sách & xem hướng dẫn nén asset (chi tiết tại docs/ASSET_OPTIMIZATION_COMMANDS.md)
node tools/content-compiler/compress-assets.mjs --dry-run
```

> Xem thêm dự toán chi phí hạ tầng & token cho 350 CCU / 1.000 HS / 10.000 HS tại [docs/COST_AND_SCALE_BENCHMARK.md](./COST_AND_SCALE_BENCHMARK.md).

---

## 3. Quy Ước Phối Hợp Git & Contract-First Với Antigravity

- **Phân vùng sở hữu** (chi tiết tại [docs/SPEC_CORE.md](./SPEC_CORE.md)):
  - **Product / Antigravity**: `frontend/`, `content/raw-sgk/`, `content/compiled/`.
  - **Dev / Claude & Codex**: `packages/`, `tools/`, `scripts/`, `.github/`.
  - **Chốt chung (Contract-First)**: `schemas/` — mọi sửa đổi schema phải giữ tương thích ngược và pass `npm run verify:all`.
- **An toàn nhánh & dữ liệu**:
  - **Cấm push trực tiếp lên `main` hoặc `Process`**; mọi PR vào `develop`, `Process`, `main` đi qua `.github/workflows/ci-guardrails.yml`.
  - **Bất khả xâm phạm `item_datas/`**: không sửa, không xóa, không `git add item_datas/`.
  - **Main-Thread & Bundle Lock**: không đặt tác vụ AI nặng trên Main Thread; không import `tools/` vào `frontend/src/`; giữ initial JS `<= 200 KB gzip`, `knowledge-graph.json < 500 KB`, `semantic-index.json <= 300 KB`, lesson pack `<= 5 MB`.
