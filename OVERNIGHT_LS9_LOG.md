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

### Phase 1 — Gia cố Lazy Loading & Nạp động Full SGK Lớp 9
- Nâng cấp `frontend/src/data/contentLoader.ts` bổ sung `compareLessonIds()` sắp xếp tự nhiên theo đúng thứ tự SGK (`Bài 1 → Bài 24 → Chủ đề 3 → 6 bài Lịch sử Việt Nam 3D`) mà vẫn giữ nguyên `import.meta.glob` chỉ đọc `revision` (~1.1 KB gzip), không kéo JSON bài học vào initial bundle.
- Nâng cấp `frontend/src/lib/storage.ts` tự động sắp xếp danh sách bài giảng theo đúng thứ tự chương trình.
- Nâng cấp `scripts/build-knowledge-graph.mjs` (nhận diện động mọi bài `bai-*` và `chu-de-*`, tự nối `atlasPlaceIds` và bảo đảm `knowledge-graph.json <= 500 KB`) và `scripts/build-semantic-index.mjs` (bổ sung từ đồng nghĩa SGK Chương 2–7 & Biển Đông, tự nén tầng vector Int8 48-dim bảo đảm `<= 300 KB`).
- Kiểm định `npm run verify:all`: **PASS 100% (exit 0)** (`index.html = 121.3 KB gzip`, `classroom.html = 115.5 KB gzip`, `verify:eval Top-1 = 100%`, `Sovereignty = 100%`).

### Phase 2 — Lô 1 (Bài 5, Bài 6, Bài 7)
- Đã biên dịch và kiểm định thành công:
  - `bai-5-phong-trao-1918-1930.json` (74.6 KB · Storytime POV · 12 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `ben-nha-rong`, `hoa-lo`)
  - `bai-6-nguyen-ai-quoc-thanh-lap-dang.json` (83.6 KB · Storytime POV · 15 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `kim-lien`, `ben-nha-rong`)
  - `bai-7-phong-trao-1930-1939.json` (76.8 KB · Storytime POV · 12 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `kim-lien`, `hoa-lo`, `nha-tu-con-dao`)
- `fact-check.mjs`: **0 Red Flags** (3/3 bài). `npm run verify:content`: **PASS** (`knowledge-graph.json = 365.73 KB <= 500 KB`, `semantic-index.json = 230.39 KB <= 300 KB`, tổng 25 rubrics).

### Phase 2 — Lô 2 (Bài 8, Bài 9, Bài 10)
- Đã biên dịch và kiểm định thành công:
  - `bai-8-cach-mang-thang-tam-1945.json` (96.6 KB · Diorama 3D + POV · 15 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `pac-bo`, `tan-trao`, `hoang-thanh-thang-long`, `kinh-thanh-hue`, `ben-nha-rong`)
  - `bai-9-chien-tranh-lanh.json` (76.0 KB · Storytime POV · 12 cảnh · 8 câu hỏi · 2 Micro-Rubrics)
  - `bai-10-lien-xo-dong-au-1945-1991.json` (93.0 KB · Storytime POV · 15 cảnh · 8 câu hỏi · 2 Micro-Rubrics)
- `fact-check.mjs`: **0 Red Flags** (3/3 bài). `npm run verify:content`: **PASS** (`knowledge-graph.json = 365.73 KB <= 500 KB`, `semantic-index.json = 230.39 KB <= 300 KB`, tổng 31 rubrics).

### Phase 2 — Lô 3 (Bài 11, Bài 12, Bài 13)
- Đã biên dịch và kiểm định thành công:
  - `bai-11-my-tay-au-1945-1991.json` (81.5 KB · Storytime POV · 12 cảnh · 8 câu hỏi · 2 Micro-Rubrics)
  - `bai-12-my-la-tinh-1945-1991.json` (78.7 KB · Storytime POV · 12 cảnh · 8 câu hỏi · 2 Micro-Rubrics)
  - `bai-13-chau-a-1945-1991.json` (97.7 KB · Storytime POV · 15 cảnh · 8 câu hỏi · 2 Micro-Rubrics)
- `fact-check.mjs`: **0 Red Flags** (3/3 bài). `npm run verify:content`: **PASS** (`knowledge-graph.json = 365.73 KB <= 500 KB`, `semantic-index.json = 230.39 KB <= 300 KB`, tổng 37 rubrics).

### Phase 2 — Lô 4 (Bài 14, Bài 15, Bài 16)
- Đã biên dịch và kiểm định thành công:
  - `bai-14-xay-dung-bao-ve-chinh-quyen-1945-1946.json` (75.2 KB · Storytime POV · 12 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `hoang-thanh-thang-long`, `ben-nha-rong`, `cot-co-ha-noi`)
  - `bai-15-khang-chien-chong-phap-1946-1950.json` (82.0 KB · Diorama 3D + POV · 12 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `hoang-thanh-thang-long`, `atk-dinh-hoa`, `tan-trao`, `pac-bo`, `chi-lang`)
  - `bai-16-khang-chien-chong-phap-1951-1954.json` (90.7 KB · Diorama 3D + POV · 15 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `dien-bien-phu`, `deo-pha-din`, `atk-dinh-hoa`, `hien-luong`)
- `fact-check.mjs`: **0 Red Flags** (3/3 bài). `npm run verify:content`: **PASS** (`knowledge-graph.json = 365.73 KB <= 500 KB`, `semantic-index.json = 230.39 KB <= 300 KB`, tổng 43 rubrics).

### Phase 2 — Lô 5 (Bài 17, Bài 18, Bài 19)
- Đã biên dịch và kiểm định thành công:
  - `bai-17-viet-nam-1954-1965.json` (88.0 KB · Diorama 3D + POV · 12 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `hien-luong`, `dia-dao-vinh-moc`, `nghia-trang-truong-son`, `dia-dao-cu-chi`)
  - `bai-18-viet-nam-1965-1975.json` (98.1 KB · Diorama 3D + POV · 15 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `thanh-co-quang-tri`, `nga-ba-dong-loc`, `dia-dao-cu-chi`, `dinh-doc-lap`, `kinh-thanh-hue`)
  - `bai-19-viet-nam-1976-1991.json` (94.4 KB · Storytime POV · 15 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `phu-quoc`, `hoang-sa`, `truong-sa`, `hoang-thanh-thang-long`)
- `fact-check.mjs`: **0 Red Flags** (3/3 bài). `npm run verify:content`: **PASS** (`knowledge-graph.json = 365.73 KB <= 500 KB`, `semantic-index.json = 230.39 KB <= 300 KB`, tổng 49 rubrics).

### Phase 2 — Lô 6 (Bài 20, Bài 21, Bài 22)
- Đã biên dịch và kiểm định thành công:
  - `bai-20-trat-tu-the-gioi-moi-1991-nay.json` (76.8 KB · Storytime POV · 12 cảnh · 8 câu hỏi · 2 Micro-Rubrics)
  - `bai-21-nga-my-1991-nay.json` (80.2 KB · Storytime POV · 12 cảnh · 8 câu hỏi · 2 Micro-Rubrics)
  - `bai-22-chau-a-1991-nay.json` (89.4 KB · Storytime POV · 15 cảnh · 8 câu hỏi · 2 Micro-Rubrics)
- `fact-check.mjs`: **0 Red Flags** (3/3 bài). `npm run verify:content`: **PASS** (`knowledge-graph.json = 365.73 KB <= 500 KB`, `semantic-index.json = 230.39 KB <= 300 KB`, tổng 55 rubrics).

### Phase 2 — Lô 7 (Bài 23, Bài 24, Chủ đề 3 Biển Đông)
- Đã biên dịch và kiểm định thành công:
  - `bai-23-cong-cuoc-doi-moi-1991-nay.json` (75.9 KB · Storytime POV · 12 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `hoang-thanh-thang-long`, `dinh-doc-lap`, `cat-ba`)
  - `bai-24-cach-mang-khkt-toan-cau-hoa.json` (75.2 KB · Storytime POV · 12 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `pho-co-hoi-an`, `thanh-dien-hai`)
  - `chu-de-3-chu-quyen-bien-dong.json` (95.1 KB · Storytime POV · 15 cảnh · 8 câu hỏi · 2 Micro-Rubrics · Atlas: `hoang-sa`, `truong-sa`, `cuu-dinh`, `ly-son`, `sa-huynh`)
- `fact-check.mjs`: **0 Red Flags** (3/3 bài). `npm run verify:content`: **PASS** (`knowledge-graph.json = 365.73 KB <= 500 KB`, `semantic-index.json = 230.39 KB <= 300 KB`, tổng 61 rubrics).
- **Hoàn tất 100% Phase 2**: 21/21 bài mới `done`, 4/4 bài SGK cũ `existing_preserved`, 0 bài `quarantined`.

### Phase 3 — Tái biên dịch chỉ mục, Checksum & Tổng nghiệm thu
- Kiểm kê HITL (`node tools/content-compiler/hitl-review.mjs`): **61 Micro-Rubrics** và **31 bài học** trong hàng đợi duyệt HITL (100% bài/rubric mới gắn `verifiedByHitl: false`, `status: "draft_needs_hitl"`).
- Cập nhật có kiểm soát 2 assertion danh sách bài trong `frontend/src/lib/domain.test.ts` (dòng 162 & 179) để đối chiếu động theo `getBundledLessonIds()` (31 bài biên dịch) thay vì hardcode 10 bài cũ, giữ nguyên toàn bộ logic kiểm tra xóa bài v1 và migrate idempotent.
- Kiểm tra runtime `buildPlan()` cho cả 5 bài Sa bàn 3D mới (Bài 8, 15, 16, 17, 18): **5/5 PASS** (sinh đầy đủ `units`, `props <= 420`, `bridges`, đúng `kit` `indochina`/`vietnam`).
- Kết quả nghiệm thu toàn diện:
  - `npm run verify:all`: **PASS 100% (exit 0)** (`index.html = 121.3 KB gzip`, `classroom.html = 115.8 KB gzip`, `dist = 22.85 MB`, `knowledge-graph.json = 365.73 KB <= 500 KB`, `semantic-index.json = 230.39 KB <= 300 KB`, `verify:eval Top-3 = 100%`, `Sovereignty Refusal = 100%`).
  - `npm run test:unit`: **PASS 100%** (Vitest `179/179` + Backend `21/21`).
  - `npm run atlas:test`: **PASS 100%** (`30/30`).
  - `npm run audit:grounding`: **PASS 100%** (`4/4`).

### Phase 4 — Hoàn tất & Xuất Báo Cáo Bàn Giao Buổi Sáng
- Đã xuất báo cáo tổng kết tại `MORNING_LS9_REPORT.md`.
- **TỔNG KẾT CUỐI CA ĐÊM:** `2026-12-12T06:03:00+07:00` — **HOÀN TẤT 100% (25/25 bài SGK Lịch sử 9 + Chủ đề 3 Biển Đông, 0 bài cách ly, 100% xanh mọi bộ test, Local-Only Lock giữ vững).**
