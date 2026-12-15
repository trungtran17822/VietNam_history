# Antigravity Workspace Rules — Chạm Sử

> **Nguồn chân lý bắt buộc**: Tuân thủ nghiêm ngặt [docs/SPEC_CORE.md](../docs/SPEC_CORE.md).

## Luật Bắt Buộc

1. **Contract-First & Cấm Hardcode Tri Thức**:
   - Không hardcode dữ liệu bài học, mốc thời gian, câu hỏi hay tọa độ Atlas trong component React/TS.
   - Mọi nội dung biên dịch phải nằm tại `content/compiled/`, khớp 100% Zod schemas trong `schemas/` và được UI đọc qua `frontend/src/data/contentLoader.ts`.
   - Không bịa đặt tri thức lịch sử (Zero-Hallucination); dữ liệu chưa qua duyệt gán `"status": "draft_needs_hitl"`.
   - Khóa cứng chủ quyền **Quần đảo Hoàng Sa** và **Quần đảo Trường Sa** (đúng tên NFC, đúng tọa độ chuẩn) trong mọi Schema, Atlas và CI.
2. **An Toàn Git & Thư Mục**:
   - **Cấm push `main` hoặc `Process`**; cấm sửa hoặc checkout `main`/`Process`.
   - **Giữ nguyên `item_datas/`**: Tuyệt đối không xóa, sửa hay `git add item_datas/`.
   - Chỉ stage chính xác các tệp bạn tạo/sửa; không chạy `rm -rf`, `git reset --hard`, `git push --force`.
3. **Main-Thread Safety & Hiệu Năng**:
   - **Cấm đặt tác vụ AI nặng trên Main Thread** (phải chạy trên Web Worker).
   - Duy trì `>= 30 FPS` hoặc 2D Fallback; gói bài học `<= 5 MB`, Knowledge Graph `<= 500 KB`, initial JS `<= 200 KB gzip`.
   - Bảo toàn TanStack Router, cấu trúc `frontend/`, build Vercel và hệ màu `#0A2920` xanh rừng sâu & trắng.
4. **Phân Vùng Sở Hữu**:
   - Antigravity phụ trách chính `frontend/`, `content/raw-sgk/`, `content/compiled/` và phối hợp chốt chung `schemas/` với Claude/Codex (`packages/`, `tools/`, `scripts/`, `.github/`).
5. **Kiểm Định Trước Khi Commit**:
   - Chạy `npm run verify:all` (validate-content + typecheck + build `frontend/`) pass 100% trước khi commit.
   - Không để lại `// TODO` hoặc hàm stub rỗng.
