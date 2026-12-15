# AGENTS.md — Hướng Dẫn Điều Phối Đa Agent (Chạm Sử)

> **Nguồn chân lý bắt buộc**: Đọc [docs/SPEC_CORE.md](./docs/SPEC_CORE.md) trước khi chỉnh sửa bất kỳ tệp nào.

## Quy Tắc Cốt Lõi (Áp Dụng Cho Antigravity, Claude & Codex)

1. **Nguồn chân lý & Contract-First**:
   - Mọi kiểu dữ liệu bài học, Atlas, Knowledge Graph, Rubric và Telemetry tuân theo Zod schemas trong `schemas/`.
   - **Cấm hardcode tri thức lịch sử/địa lí** trong UI; chỉ nạp từ `content/compiled/` qua `frontend/src/data/contentLoader.ts`.
   - **Zero-Hallucination**: Không bịa năm, nhân vật, sự kiện hay số liệu. Trường mở rộng chưa có nguồn gắn `"status": "draft_needs_hitl"`.
   - **Khóa cứng chủ quyền**: **Quần đảo Hoàng Sa** và **Quần đảo Trường Sa** phải tồn tại đầy đủ, đúng tên NFC và đúng tọa độ chuẩn trong mọi Schema, Atlas JSON và bài test CI.
2. **Bảo toàn nhánh & dữ liệu**:
   - **Cấm push lên `main` hoặc `Process`**, cấm checkout/chỉnh sửa trực tiếp `main` hoặc `Process`.
   - **Giữ nguyên `item_datas/`**: Không xóa, không sửa, không `git add item_datas/`.
   - Bảo toàn cấu trúc `frontend/`, TanStack Router (`frontend/src/routeTree.gen.ts`), lệnh build Vercel (`npm run build` -> `frontend/dist`) và bảng màu `#0A2920` xanh rừng sâu & trắng.
3. **Hiệu năng & Kiến trúc**:
   - **Cấm đặt tác vụ AI nặng trên Main Thread**: Offload Edge AI, Micro-Rubric, On-Device TTS sang Web Worker.
   - Giữ `>= 30 FPS` (hoặc 2D Fallback), gói bài học `<= 5 MB`, Knowledge Graph `<= 500 KB`, initial JS `<= 200 KB gzip`.
   - Mọi tính năng mới đi qua Feature Flags tại `frontend/src/config/featureFlags.ts`.
4. **Phân vùng sở hữu**:
   - **Product / Antigravity**: `frontend/`, `content/raw-sgk/`, `content/compiled/`.
   - **Dev / Claude & Codex**: `packages/`, `tools/`, `scripts/`, `.github/`.
   - **Chốt chung**: `schemas/`.
5. **Cổng kiểm định trước khi commit**:
   - Luôn chạy `npm run verify:all` (validate-content + typecheck + build `frontend/`) và đảm bảo exit code `0` trước khi commit.
