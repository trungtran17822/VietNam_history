# MORNING LS9 REPORT — Báo Cáo Hoàn Tất Biên Dịch Full SGK Lịch Sử Lớp 9 (Chân Trời Sáng Tạo)

> **Phiên tự hành xuyên đêm (Local-Only Lock — Chưa Push Git)**  
> **Nhánh:** `feat/full-ls9-textbook` (tạo từ `feat/scale-architecture-v1`)  
> **Nguồn chân lý:** `docs/sources/SGK Lịch sử và Địa lí 9 Chân trời sáng tạo.pdf` (252 trang, NXB Giáo dục Việt Nam — QĐ 1551/QĐ-BGDĐT ngày 05/06/2023)

---

## 1. Tổng Quan Thực Thi

| Chỉ tiêu | Kết quả thực đo |
| --- | --- |
| **Thời gian phiên chạy** | `2026-12-12 00:44` → `06:03` (+07:00) |
| **Tổng số bài Phần Lịch sử 9 + Chủ đề Biển Đông trong SGK** | **25 bài** (Bài 1–24 thuộc 7 chương + Chủ đề 3 Biển Đông, trang 8–126 & 239–244) |
| **Bài SGK sẵn có bảo toàn nguyên vẹn (`existing_preserved`)** | **4 bài** (Bài 1, Bài 2, Bài 3, Bài 4) + **6 bài Lịch sử Việt Nam 3D** |
| **Bài mới biên dịch thành công (`done`)** | **21 / 21 bài (100%)** chia đều 7 lô (3 bài/lô) |
| **Bài bị cách ly (`quarantined`)** | **0 bài** (0 Red Flags từ `fact-check.mjs`, 100% pass Zod `LessonSchema` + `runtimeV2`) |
| **Chế độ kiểm duyệt HITL** | 100% bài mới gắn `verifiedByHitl: false`, 100% Micro-Rubrics mới gắn `status: "draft_needs_hitl"` |
| **Khóa cứng chủ quyền Biển Đông** | **100% nguyên vẹn** (`Quần đảo Hoàng Sa` — TP. Đà Nẵng & `Quần đảo Trường Sa` — tỉnh Khánh Hòa; Sovereignty Refusal = `100%`) |

---

## 2. Bảng Kiểm Kê Chi Tiết 25 Bài Lịch Sử 9 + Chủ Đề Biển Đông

| Số bài | Tên bài | Định dạng | Nhân vật POV / Sa bàn chiến dịch | Số cảnh POV | Câu hỏi / Rubric | Kích thước JSON | Trạng thái |
| ---: | --- | --- | --- | ---: | ---: | ---: | --- |
| 1 | Bài 1. Nước Nga và Liên Xô từ năm 1918 đến năm 1945 | Storytime POV | Tư liệu SGK gốc (mẫu chuẩn) | 2 | 9 / 3 | 44.5 KB | `existing_preserved` |
| 2 | Bài 2. Châu Âu và nước Mỹ từ năm 1918 đến năm 1945 | Storytime POV | Tư liệu SGK gốc (mẫu chuẩn) | 4 | 10 / 3 | 54.0 KB | `existing_preserved` |
| 3 | Bài 3. Châu Á từ năm 1918 đến năm 1945 | Storytime POV | Tư liệu SGK gốc (mẫu chuẩn) | 4 | 12 / 3 | 58.8 KB | `existing_preserved` |
| 4 | Bài 4. Chiến tranh thế giới thứ hai (1939–1945) | Diorama 3D + POV | Sa bàn Xta-lin-grát (`ww2`) | 5 | 13 / 4 | 72.8 KB | `existing_preserved` |
| 5 | Bài 5. Phong trào dân tộc dân chủ những năm 1918 – 1930 | Storytime POV | Trần Văn Minh — Thợ máy xưởng Ba Son | 12 | 8 / 2 | 74.6 KB | `done` |
| 6 | Bài 6. Hoạt động của Nguyễn Ái Quốc và sự thành lập Đảng Cộng sản Việt Nam | Storytime POV | Lê Hữu An — Hội viên Hội VNCM Thanh niên | 15 | 8 / 2 | 83.6 KB | `done` |
| 7 | Bài 7. Phong trào cách mạng Việt Nam thời kì 1930 – 1939 | Storytime POV | Nguyễn Thị Lan — Thợ in & phóng viên báo công khai | 12 | 8 / 2 | 76.8 KB | `done` |
| 8 | Bài 8. Cách mạng tháng Tám năm 1945 | **Diorama 3D + POV** | Sa bàn Tân Trào – Hà Nội (`indochina`) · Nguyễn Minh Khôi | 15 | 8 / 2 | 96.6 KB | `done` |
| 9 | Bài 9. Chiến tranh lạnh (1947 – 1989) | Storytime POV | Phạm Quang Hải — Phóng viên thời sự quốc tế | 12 | 8 / 2 | 76.0 KB | `done` |
| 10 | Bài 10. Liên Xô và các nước Đông Âu từ năm 1945 đến năm 1991 | Storytime POV | Trần Minh Đức — Du học sinh ĐH Lô-mô-nô-xốp | 15 | 8 / 2 | 93.0 KB | `done` |
| 11 | Bài 11. Nước Mỹ và các nước Tây Âu từ năm 1945 đến năm 1991 | Storytime POV | Nguyễn Quốc Bảo — Phóng viên kinh tế tại Niu Oóc & Bon | 12 | 8 / 2 | 81.5 KB | `done` |
| 12 | Bài 12. Mỹ La-tinh từ năm 1945 đến năm 1991 | Storytime POV | Trần Hoàng Minh — Nhà báo tác nghiệp tại Ha-va-na | 12 | 8 / 2 | 78.7 KB | `done` |
| 13 | Bài 13. Một số nước ở châu Á từ năm 1945 đến năm 1991 | Storytime POV | Lê Thanh Hằng — Phóng viên khu vực châu Á | 15 | 8 / 2 | 97.7 KB | `done` |
| 14 | Bài 14. Xây dựng và bảo vệ chính quyền nước VNDCCH (9/1945 – 12/1946) | Storytime POV | Nguyễn Minh Khôi — Phóng viên báo Cứu Quốc | 12 | 8 / 2 | 75.2 KB | `done` |
| 15 | Bài 15. Những năm đầu Việt Nam kháng chiến chống thực dân Pháp (1946 – 1950) | **Diorama 3D + POV** | Sa bàn Việt Bắc 1947 & Biên giới 1950 (`indochina`) · Trần Văn Nam | 12 | 8 / 2 | 82.0 KB | `done` |
| 16 | Bài 16. Cuộc kháng chiến chống thực dân Pháp kết thúc thắng lợi (1951 – 1954) | **Diorama 3D + POV** | Sa bàn Điện Biên Phủ 1954 (`indochina`) · Lê Hoàng Minh | 15 | 8 / 2 | 90.7 KB | `done` |
| 17 | Bài 17. Việt Nam từ năm 1954 đến năm 1965 | **Diorama 3D + POV** | Sa bàn Đồng khởi – Ấp Bắc – Trường Sơn (`vietnam`) · Nguyễn Minh Hải | 12 | 8 / 2 | 88.0 KB | `done` |
| 18 | Bài 18. Việt Nam từ năm 1965 đến năm 1975 | **Diorama 3D + POV** | Sa bàn Xuân 1968 – Quảng Trị – Xuân 1975 (`vietnam`) · Trần Quang Dũng | 15 | 8 / 2 | 98.1 KB | `done` |
| 19 | Bài 19. Việt Nam từ năm 1976 đến năm 1991 | Storytime POV | Lê Thu Hà — Phóng viên thời sự biên giới – biển đảo & Đổi mới | 15 | 8 / 2 | 94.4 KB | `done` |
| 20 | Bài 20. Trật tự thế giới mới từ năm 1991 đến nay | Storytime POV | Lê Minh Khôi — Phóng viên quốc tế tại Giơ-ne-vơ | 12 | 8 / 2 | 76.8 KB | `done` |
| 21 | Bài 21. Liên bang Nga và nước Mỹ từ năm 1991 đến nay | Storytime POV | Trần Quốc Dũng — Chuyên viên phân tích tại Mát-xcơ-va & Niu Oóc | 12 | 8 / 2 | 80.2 KB | `done` |
| 22 | Bài 22. Châu Á từ năm 1991 đến nay | Storytime POV | Nguyễn Hải Yến — Biên tập viên kinh tế châu Á – TBD | 15 | 8 / 2 | 89.4 KB | `done` |
| 23 | Bài 23. Công cuộc Đổi mới từ năm 1991 đến nay | Storytime POV | Trần Minh Quang — Phóng viên kinh tế Đổi mới | 12 | 8 / 2 | 75.9 KB | `done` |
| 24 | Bài 24. Cách mạng khoa học, kĩ thuật và xu thế toàn cầu hoá | Storytime POV | Lê Thảo Nguyên — Kĩ sư công nghệ trẻ nghiên cứu 4.0 | 12 | 8 / 2 | 75.2 KB | `done` |
| CĐ3 | Chủ đề 3. Bảo vệ chủ quyền, các quyền và lợi ích hợp pháp của Việt Nam ở Biển Đông | Storytime POV | Nguyễn Hải Đăng — Nhà nghiên cứu lưu trữ biển đảo | 15 | 8 / 2 | 95.1 KB | `done` |

*(Ngoài 25 bài lớp 9 trên, 6 bài Lịch sử Việt Nam 3D sẵn có vẫn nguyên vẹn 100%, đưa tổng kho bài học biên dịch lên **31 bài**.)*

---

## 3. Chỉ Số Hệ Thống Sau Khi Mở Rộng Full SGK

### 3.1. Kho Tri Thức, Đồ Thị & Chỉ Mục Ngoại Tuyến
- **Tổng số bài học trong `content/compiled/lessons/`:** **31 bài** (25 bài SGK Lớp 9 + 6 bài Lịch sử Việt Nam 3D; kích thước từng bài `44.5–98.1 KB << 3 MB`).
- **Tổng số Micro-Rubrics trong `content/compiled/rubrics.json`:** **61 rubrics** (19 rubrics cũ + 42 rubrics mới — 100% hiển thị trên hàng đợi duyệt HITL).
- **Knowledge Graph (`content/compiled/knowledge-graph.json`):** **375 nút, 749 cạnh — `365.73 KB / 500 KB`** (đạt ngân sách, liên kết chéo đầy đủ tới Atlas Việt Nam gồm `hoang-sa` và `truong-sa`).
- **Int8 Semantic Index (`content/compiled/semantic-index.json`):** **337 tài liệu, 915 từ điển IDF, vector Int8 24-dim — `230.39 KB / 300 KB`**.
- **TTS Manifest (`content/compiled/tts-manifest.json`):** **325 phân cảnh POV** (fallback `web-speech-vi`, chi phí 0đ).
- **SHA-256 Manifest (`content/compiled/manifest-checksums.json`):** **36 tệp (`3,381.81 KB`)** đồng bộ 100% trong `frontend/dist/compiled/`.

### 3.2. Ngân Sách Bundle (`node scripts/bundle-budget.mjs`)
- **`index.html` initial JS:** **`121.3 KB gzip`** / `200 KB` (PASS — không đổi so với trước khi thêm 21 bài!)
- **`classroom.html` initial JS:** **`115.8 KB gzip`** / `200 KB` (PASS — `contentLoader` chỉ `1.4 KB gzip`, toàn bộ JSON bài học tải lười theo nhu cầu!)
- **Tổng `frontend/dist/`:** **`22.85 MB` raw** (`< 25 MB` cảnh báo, `< 35 MB` giới hạn cứng) · **Ước tính Gzip: `17.93 MB`** · **0 tệp media vượt trần**.

### 3.3. Kết Quả Toàn Bộ Kiểm Định (`npm run verify:all` & Test Suites)
| Bộ kiểm định | Kết quả | Chi tiết |
| --- | --- | --- |
| **`npm run verify:content`** | **PASS (exit 0)** | 31 bài, 127 địa danh, khóa chủ quyền Hoàng Sa – Trường Sa, 61 rubrics, 36 SHA-256 |
| **`npm run verify:adversarial`** | **PASS (6/6)** | Zero-Hallucination, Sovereignty Lock, Guardrail, Semantic Cache, SHA-256, RAM Arbiter |
| **`npm run verify:eval`** | **PASS (100/100)** | G1 Top-1: `94%`, Top-3: `100%`, Citation: `100%`, p50: `2.10ms`; G2 CacheHit: `100%`; G3 SovereigntyRefusal: `100% (10/10)` |
| **`tsc` (frontend + root)** | **PASS (0 lỗi)** | Typecheck sạch toàn repo |
| **`npm run build` + `budget`** | **PASS (1.34s)** | `index.html = 121.3 KB`, `classroom.html = 115.8 KB`, `dist = 22.85 MB` |
| **`verify:edge-contract`** | **PASS** | 0 rò rỉ ONNX/WASM/Piper/Benchmark/Three.js vào initial JS |
| **`npm run test:unit`** | **PASS (200/200)** | Vitest `179/179` + Backend `21/21` |
| **`npm run atlas:test`** | **PASS (30/30)** | 34 tỉnh/thành, Hoàng Sa (Đà Nẵng), Trường Sa (Khánh Hòa) |
| **3D `buildPlan()` (5 bài mới)** | **PASS (5/5)** | Bài 8 (`indochina`), Bài 15–16 (`indochina`), Bài 17–18 (`vietnam`) sinh đủ units/props/bridges |

---

## 4. Hướng Dẫn 3 Bước Kiểm Tra Buổi Sáng

1. **Xem trực tiếp toàn bộ 25 bài SGK Lịch sử 9 trên giao diện lớp học:**
   ```bash
   npm run dev:frontend
   ```
   Mở `http://localhost:5173/classroom.html`, đăng nhập mẫu (`admin / 123`) để kiểm tra danh sách bài học đã tự sắp xếp đúng thứ tự **Bài 1 → Bài 24 → Chủ đề 3 Biển Đông**, bật thử **Procedural POV** trên một bài Storytime (ví dụ Bài 6, Bài 19, Chủ đề 3) và thử **Sa bàn 3D** trên Bài 8, Bài 16 hoặc Bài 18.
2. **Duyệt học liệu HITL cho 21 bài mới & 42 Micro-Rubrics mới:**
   Vào `#/copilot` → chọn Tab **“Kiểm duyệt học liệu (HITL)”** để đối chiếu từng câu hỏi/rubric với trích dẫn `textbookSource`, đánh dấu đạt chuẩn và xuất `hitl-approval-patch.json`, sau đó áp dụng chính thức bằng:
   ```bash
   node tools/content-compiler/apply-hitl-approval.mjs --patch=hitl-approval-patch.json
   ```
3. **Rà soát lịch sử commit cục bộ trước khi quyết định merge/push:**
   ```bash
   git log --oneline -n 12
   git diff feat/scale-architecture-v1..feat/full-ls9-textbook --stat
   ```
   Toàn bộ thay đổi hiện nằm an toàn trên nhánh cục bộ `feat/full-ls9-textbook` (chưa push, không đụng `main`, `Process` hay `item_datas/`).
