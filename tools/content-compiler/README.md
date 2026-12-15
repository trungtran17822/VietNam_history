# Content Compiler & Asset Compressor — Chạm Sử (`tools/content-compiler/`)

> **Ranh giới bundle**: Thư mục `tools/` chỉ chạy ở build-time / CLI trên máy biên tập viên hoặc CI, **TUYỆT ĐỐI KHÔNG** import vào `frontend/src/`.

## Quy Trình Biên Tập 4 Bước (Zero-Hallucination & HITL)

```text
[1. Extract]  --->  [2. Fact-Check]  --->  [3. HITL Diff]  --->  [4. Compile & Compress]
```

### Bước 1 — Extract (`extract.template.ts`)
- Dùng prompt chuẩn và khung Structured Output trong `extract.template.ts` để bóc tách nội dung SGK thật (PDF/Markdown trong `history_data/`) sang JSON nháp khớp 100% `schemas/lesson.schema.ts`, `schemas/atlas.schema.ts`, `schemas/rubric.schema.ts`.
- Mọi trường mở rộng chưa được chuyên gia duyệt bắt buộc gắn `"verifiedByHitl": false` và `"status": "draft_needs_hitl"`.

### Bước 2 — Fact-Check (`fact-check.mjs`)
- Kiểm định file JSON nháp bằng Zod và đối chiếu `content/raw-sgk/master-glossary.json`:
```bash
node tools/content-compiler/fact-check.mjs content/compiled/lessons/bai-1-lien-xo.json
node tools/content-compiler/fact-check.mjs content/compiled/atlas.json
```
- Xuất báo cáo cờ đỏ cho mọi sai lệch mốc năm, địa danh hoặc vi phạm chủ quyền **Quần đảo Hoàng Sa** / **Quần đảo Trường Sa**.

### Bước 3 — HITL Diff (`hitl-diff.mjs`)
- So sánh bản cũ và bản nháp mới cho giáo viên / chuyên gia thẩm định nhanh trên terminal:
```bash
node tools/content-compiler/hitl-diff.mjs <old.json> <draft.json>
```

### Bước 4 — Compile, Verify & Asset Compress (`asset-budget.mjs`, `compress-assets.mjs`)
- Quét ngân sách tài nguyên 3D / ảnh / video:
```bash
node tools/content-compiler/asset-budget.mjs
```
- Xem trước kế hoạch nén và lệnh PowerShell (mặc định `--dry-run`, an toàn không ghi đè):
```bash
node tools/content-compiler/compress-assets.mjs --dry-run
```
- Thực thi nén an toàn (tự sao lưu bản gốc vào `.asset-backups/` trước khi nén):
```bash
node tools/content-compiler/compress-assets.mjs --apply
```
- Sau khi hoàn tất, luôn chạy cổng kiểm định toàn bộ repo:
```bash
npm run verify:all
```
