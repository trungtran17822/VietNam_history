# OVERNIGHT_LS9_LOG — Nhật Ký Tự Hành Biên Dịch Full SGK Lịch Sử Lớp 9 (Chân Trời Sáng Tạo)

- **Nhánh làm việc:** `feat/full-ls9-textbook` (tạo từ `feat/scale-architecture-v1`, local-only — không push).
- **Thời điểm bắt đầu:** `2026-12-12T00:44:41+07:00`
- **Tệp nguồn trong `docs/sources/`:**
  - `docs/sources/SGK Lịch sử và Địa lí 9 Chân trời sáng tạo.pdf` (88.68 MB, 252 trang bản in quét, NXB Giáo dục Việt Nam — theo QĐ 1551/QĐ-BGDĐT ngày 05/06/2023).
- **Phân tích mục lục SGK (trang 4–5 bản in):**
  - **Phần Lịch sử:** 7 chương, 24 bài (trang 8–126) + **Chủ đề 3:** Bảo vệ chủ quyền, các quyền và lợi ích hợp pháp của Việt Nam ở Biển Đông (trang 239–244).
  - **Tổng số bài mục tiêu:** 25 bài lớp 9 (gồm 4 bài đã tồn tại & bảo toàn nguyên vẹn: Bài 1–4 + 21 bài mới cần sinh: Bài 5–24 và Chủ đề 3 Biển Đông).
  - **Bài Lịch sử Việt Nam sẵn có được bảo toàn nguyên vẹn:** 6 bài 3D (`chi-lang-xuong-giang-1427`, `chien-dich-ho-chi-minh-1975`, `dien-bien-phu-1954`, `khang-chien-mong-nguyen-vuon-khong`, `ngoc-hoi-ha-hoi-1789`, `rach-gam-xoai-mut-1785`).
  - **Kế hoạch phân lô (Batch Plan — 3 bài/lô × 7 lô = 21 bài):**
    - Lô 1: Bài 5, Bài 6, Bài 7 (`storytime_pov`)
    - Lô 2: Bài 8 (`diorama_3d_plus_pov`), Bài 9, Bài 10 (`storytime_pov`)
    - Lô 3: Bài 11, Bài 12, Bài 13 (`storytime_pov`)
    - Lô 4: Bài 14 (`storytime_pov`), Bài 15, Bài 16 (`diorama_3d_plus_pov`)
    - Lô 5: Bài 17, Bài 18 (`diorama_3d_plus_pov`), Bài 19 (`storytime_pov`)
    - Lô 6: Bài 20, Bài 21, Bài 22 (`storytime_pov`)
    - Lô 7: Bài 23, Bài 24, Chủ đề 3 Biển Đông (`storytime_pov`)

---

## Nhật ký theo chặng

### Phase 0 — Khảo sát, trích xuất SGK gốc & khởi tạo trạng thái
- Đã render 109 trang ảnh chất lượng cao từ `docs/sources/SGK Lịch sử và Địa lí 9 Chân trời sáng tạo.pdf` (trang 26–128 và 239–244) bằng PyMuPDF và trích xuất trọn vẹn 21/21 bài học vào `content/raw-sgk/ls9/*.md` (100% chuẩn UTF-8 NFC, đủ dấu phân trang `<!-- Trang XX -->`, không bỏ sót bảng số liệu, hình/lược đồ, tư liệu và mốc niên đại).
- Đã hợp nhất danh mục 21 bài trích xuất (năm, phiên âm tên riêng, số trang) vào `content/raw-sgk/master-glossary.json` (`sgkGrade9ExtractedCatalog`) đồng thời giữ nguyên 100% khóa chủ quyền Hoàng Sa – Trường Sa và 10 bài sẵn có.
- Đã khởi tạo `LS9_GENERATION_STATE.json` và chạy `npm run verify:content`.
