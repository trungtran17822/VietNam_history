# DEV HANDOVER — Hồ Sơ Kỹ Thuật Cuối Chạm Sử (Phase 0–13 · Hoàn Thiện Toàn Diện)

> **Tài liệu bàn giao kỹ thuật cho Team Dev (Claude Code & Codex) & Hồ Sơ Trình Hội Đồng (QVIC / Pilot Trường Học)**
> **Nguồn chân lý bắt buộc**: [docs/SPEC_CORE.md](./SPEC_CORE.md) · **Nhánh hiện tại**: `feat/scale-architecture-v1` (local-only, chưa push).

---

## 1. Tổng Quan Kiến Trúc Đã Chạy Thật 100% (Phase 0–13)

| Nhóm | Đường dẫn chính | Năng lực đã kiểm chứng | Bằng chứng định lượng |
| --- | --- | --- | --- |
| **Contract Schemas & Sovereignty** | `schemas/*.ts`, `content/compiled/` | 5 Zod schemas, 10 bài học (4 SGK lớp 9 + 6 Sử VN), Atlas (34 tỉnh/TP, 127 địa danh, khóa cứng **Quần đảo Hoàng Sa** & **Quần đảo Trường Sa**), 19 Micro-Rubric (`draft_needs_hitl`) | `npm run verify:all` exit 0 · 30/30 Atlas tests |
| **Bundle Diet & Physical Media** | `tools/content-compiler/compress-assets.mjs`, `frontend/vite.config.mts`, `contentLoader.ts` | Nén `sharp` an toàn (sao lưu `.asset-backups/`), xóa 13 chunk JSON trùng lặp, tách `vendor-react`/`vendor-router`/`vendor-three` (lazy), `LessonPage` giảm `-81%` | `dist/ = 20.50 MB` (`17.54 MB` Gzip), `index = 121.3 KB`, `classroom = 115.3 KB` (`<= 200 KB`), 0 media vượt trần |
| **Field-Ready HTTP LAN & Offline** | `packages/offline-store/{sha256.ts,index.ts}`, `tools/lan-relay/{server.mjs,qr.mjs,Mo-Lop-Hoc-Cham-Su.bat}` | Pure-JS FIPS 180-4 SHA-256 fallback khi không có `crypto.subtle`, chế độ `LAN Offline (IndexedDB)` khi không có Service Worker, nén `br`/`gzip` + RAM Cache, `--https` mkcert, `/teacher-qr` SVG 100% offline, 1-click `.bat` | **350 CCU** (`--profile=classroom`): `1,785/1,785` ok (0% lỗi), `p50=120.8ms`, `-79.6%` băng thông |
| **Edge-AI Worker & Phễu QA 3 Tầng** | `packages/edge-ai/*`, `packages/qa-gateway/*`, `api/qa-rag.mjs` | Dedicated Worker (`6.11 KB`), Int8 Hybrid Index (`168.40 KB`), RAM Time-Multiplexing (`TERMINATED 0MB`), Verified Semantic Cache (`>= 0.88`), Pre/Post-filter Guardrail | **100-Case Eval** (`docs/AI_EVAL_REPORT.md`): Top-3 **100%**, Citation **100%**, p95 **2.94 ms**, Cache Hit **100%**, Sovereignty Refusal **100%** (10/10) |
| **Mobile/iPad UX, HITL & Địa lý 9** | `HitlReviewPanel.tsx`, `apply-hitl-approval.mjs`, `GeographyMetricsPanel.tsx`, `geographyQuestions.ts`, `examGenerator.ts` | Touch target `>= 44×44px`, Bottom Drawer mobile cho QA & Micro-Rubric, `@media print` tách trang Đáp án, quy trình xuất/áp dụng `hitl-approval-patch.json`, biểu đồ SVG Địa lý 9 & lọc môn Lịch sử/Địa lý | **179/179 Vitest** + **21/21 Backend** + **6/6 Adversarial** · `0 backdrop-blur` |
| **Real-Device Benchmark (`?bench=1`)** | `DeviceBenchmarkPanel.tsx`, `POST /api/benchmark/submit`, `GET /api/benchmark/list`, `verify-edge-runtime-contract.mjs` | Bài đo tự động 4 pha 15 giây ngay trên điện thoại/iPad/Snapdragon không cần DevTools, tải `.json`/`.md` hoặc gửi thẳng về `docs/device-benchmarks/` qua LAN Relay | Tải lười 100% (`+0.0 KB` initial JS) · Contract Audit PASS |

---

## 2. Hướng Dẫn Đo Thiết Bị Thật (Android / iPad / Snapdragon / Qualcomm AI Hub) Với `?bench=1`

Khi chuẩn bị số liệu thực tế cho hồ sơ QVIC hoặc pilot trường học:

1. **Khởi chạy LAN Relay trên laptop điều phối**:
   ```powershell
   # Hoặc nháy đúp tools\lan-relay\Mo-Lop-Hoc-Cham-Su.bat
   node tools/lan-relay/server.mjs --port=4173
   ```
2. **Mở trên điện thoại / iPad / laptop Snapdragon** (cùng mạng Wi-Fi LAN):
   - Truy cập `http://<LAN_IP>:4173/classroom.html?bench=1` (hoặc quét mã QR tại `http://localhost:4173/teacher-qr` rồi thêm `?bench=1` vào cuối URL).
   - Lưu ý: Có thể kết hợp `?bench=1&ff_enableWebGpuEmbeddings=1` trên thiết bị Snapdragon có WebGPU/NPU (hoặc Qualcomm AI Hub) để đo chế độ nhúng tăng tốc phần cứng.
3. **Bấm "Chạy bài đo chuẩn 15 giây"**:
   - Pha (a): Đo FPS trung bình, FPS thấp nhất và frame-time p50/p95 trong 5 giây.
   - Pha (b): Đo thời gian Demand Rendering hạ về `IDLE 0% GPU`.
   - Pha (c): Đo thời gian khởi chạy Edge-AI Worker và độ trễ p50/p95 trên 10 câu hỏi tiếng Việt chuẩn SGK lớp 9.
   - Pha (d): Đo thời gian `ResourceArbiter` xả Worker về `TERMINATED (0MB)` và bộ nhớ JS Heap.
4. **Thu thập báo cáo tập trung (Zero-PII)**:
   - Bấm **"Gửi về máy chủ LAN"** -> tự lưu vào `docs/device-benchmarks/<timestamp>-tier<N>.json` và xem danh sách tại `GET http://localhost:4173/api/benchmark/list`.
   - Hoặc bấm **"Tải báo cáo (.json)"** / **"Tải báo cáo (.md)"** trực tiếp trên máy test.

---

## 3. Cổng Lệnh Kiểm Định & Vận Hành Hàng Ngày

```bash
# Cổng kiểm định toàn diện (Content + 6 Adversarial + 100-Case AI Eval + tsc + Build + 200KB Budget + Edge Runtime Contract)
npm run verify:all

# Chạy riêng bộ đánh giá 100 câu AI & cập nhật docs/AI_EVAL_REPORT.md
npm run verify:eval

# Chạy riêng kiểm toán hợp đồng Edge-AI runtime sau build
npm run verify:edge-contract

# Chạy toàn bộ unit tests (179 Vitest + 21 Backend + 30 Atlas)
npm run test:unit && npm run atlas:test

# Kiểm kê và áp dụng gói duyệt HITL do giáo viên xuất ra từ Teacher Co-Pilot
node tools/content-compiler/hitl-review.mjs
node tools/content-compiler/apply-hitl-approval.mjs --patch=./hitl-approval-patch.json

# Benchmark chịu tải lớp học hỗn hợp trên LAN Relay (100 hoặc 350 CCU)
npm run bench:classroom
node scripts/load-sim.mjs --url=http://localhost:4173 --ccu=350 --profile=classroom
```

> Xem chi tiết báo cáo 100 câu AI tại [docs/AI_EVAL_REPORT.md](./AI_EVAL_REPORT.md), bài toán chi phí tại [docs/COST_AND_SCALE_BENCHMARK.md](./COST_AND_SCALE_BENCHMARK.md), và hướng dẫn đóng gói `.exe` SEA tại [tools/lan-relay/PACKAGING_EXE.md](../tools/lan-relay/PACKAGING_EXE.md).
