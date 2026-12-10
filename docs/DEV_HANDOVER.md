# DEV HANDOVER — Kiến Trúc Scale Chạm Sử (Phase 0–8)

> **Tài liệu bàn giao kỹ thuật cho Team Dev (Claude Code & Codex)**
> **Nguồn chân lý bắt buộc**: [docs/SPEC_CORE.md](./SPEC_CORE.md) · **Nhánh hiện tại**: `feat/scale-architecture-v1` (local-only, chưa push).

---

## 1. Phân Tách Trạng Thái Module: Đã Chạy Thật (A) vs Điểm Cắm Mở Rộng (B)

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

### (B) Đúng 3 Điểm Cắm Mở Rộng Dành Cho Team Dev

Không cần sửa kiến trúc lõi hay UI — chỉ cắm triển khai vào đúng 3 interface đã định nghĩa sẵn:

1. **`tools/content-compiler/extract.template.ts` — LLM Connector (`StructuredExtractorClient`)**:
   - Triển khai `completeJson({ systemPrompt, userPrompt })` gọi Gemini / OpenAI / Claude Structured Output, truyền vào `extractStructuredContent(client, req)` để tự động kiểm Zod -> chạy tiếp `fact-check.mjs` -> `hitl-diff.mjs` -> `npm run verify:all`.
2. **`packages/qa-gateway/index.ts` — Tier 2 Semantic Cache KV/Embedding & Tier 3 Strict RAG**:
   - Cắm `SemanticCacheAdapter` (Cloudflare KV / Vectorize, giữ ngưỡng `similarityThreshold = 0.88`) và `StrictGroundedRagAdapter` (`isConfigured()`, `query(question, { lessonId })`) truyền vào `askQaFunnel(question, { cacheAdapter, ragAdapter })`.
   - **Lưu ý**: Refusal Guardrail luôn chạy trước mọi adapter; không được bỏ qua bước kiểm tra chủ quyền Hoàng Sa/Trường Sa.
3. **`packages/edge-ai/` — Trọng số ONNX/WebGPU & Giọng đọc Offline Piper WASM / OPUS**:
   - `packages/edge-ai/semanticWorker.ts` (`WebGpuOnnxEmbeddingAdapter`): nạp trọng số lượng tử hóa `int8/q4` vào Cache Storage `'cham-su-edge-models-v1'` và bật qua `?ff_enableWebGpuEmbeddings=1` (chỉ chạy ở Tier 1 `supportsWebGpu` hoặc `deviceMemory >= 4`, tuyệt đối không import tĩnh ONNX vào initial bundle).
   - `packages/edge-ai/ttsEngine.ts` (`OfflineVoiceAdapter`): gọi `ttsEngine.registerVoiceAdapter(piperOrOpusAdapter)` để thay Web Speech API khi có gói giọng offline nén.

---

## 2. Danh Sách Lệnh Chạy Nhanh

```bash
# Cổng kiểm định bắt buộc trước mọi commit (Build KG/Int8 + SHA-256 + Validate + tsc + Vite Build + 200KB Budget)
npm run verify:all

# Chạy toàn bộ unit tests (Vitest + Backend) & Atlas data/sovereignty tests
npm run test:unit && npm run atlas:test

# Kiểm định bài học SGK lớp 9 đối chiếu history_data/
node scripts/check-lesson-grounding.mjs

# Khởi chạy máy chủ LAN Relay nội bộ cho phòng học 40–350 máy (Zero-PII)
node tools/lan-relay/server.mjs --port=4173

# Mô phỏng tải 350–500 CCU (0 dependency)
npm run bench:load -- --url=http://localhost:4173 --ccu=350

# Kiểm chứng sự thật (Fact-Check) & So sánh HITL Diff cho file nháp JSON
node tools/content-compiler/fact-check.mjs content/compiled/lessons/bai-1-lien-xo.json
node tools/content-compiler/hitl-diff.mjs <old.json> <draft.json>

# Quét ngân sách & xem kế hoạch nén asset (--apply tự sao lưu vào .asset-backups/)
node tools/content-compiler/compress-assets.mjs --dry-run
```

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
