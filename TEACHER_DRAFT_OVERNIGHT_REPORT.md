# Báo Cáo Phiên Chạy Qua Đêm — Hợp Nhất Tạo Bài Giảng & Tự Động Hóa 3 Bước (HITL Review)

- **Nhánh:** `feat/full-ls9-textbook` (chế độ Local-Only, chưa `git push`, không đụng `main`/`Process`/`item_datas/`)
- **Thời gian hoàn tất:** 2026-12-16
- **Trạng thái:** 4/4 Phase HOÀN TẤT — 100% Vitest & `npm run verify:all` PASS (`exit code 0`)

---

## 1. Tóm Tắt Tệp Đã Tạo / Chỉnh Sửa

### Engine ngoại tuyến & Kiểm định (Phase 2)
- `frontend/src/lib/autoLessonDraftEngine.ts`:
  - Bộ đọc tệp giáo án ngay trên trình duyệt cho `.txt`, `.md` và `.docx` thật (tự giải nén `word/document.xml` bằng ZIP parser gọn + `DecompressionStream('deflate-raw')`, 0 thư viện ngoài).
  - 3 chế độ tự sinh bản nháp 100% Offline / 0đ API (`from_sgk`, `from_material`, `from_brief`) kèm interface mở rộng `AutoDraftLlmAdapter`.
  - Tái tạo chọn lọc từng khối (`regenerateDraftSection`) & sinh thêm câu hỏi chuẩn SGK (`generateAdditionalSgkQuestion`).
  - Cổng kiểm duyệt tất định (`runDraftVerificationGate`) quét khóa chủ quyền Hoàng Sa (TP. Đà Nẵng) – Trường Sa (Tỉnh Khánh Hòa), mâu thuẫn niên đại với `master-glossary.json`, nguồn tư liệu từng giai đoạn, bộ câu hỏi học sinh, cấu trúc Zod và độ hoàn thiện sư phạm.

### Giao diện 3 Bước & Hợp nhất nút (Phase 3)
- `frontend/src/routes/teacher.tsx`: Gỡ hoàn toàn cụm dropdown trùng lặp `Tạo từ tư liệu` (`Tạo bài nháp từ tư liệu` + `+ Bài giảng trống`) và `IntakeModal`; giữ duy nhất 1 nút chính **`+ Tạo bài giảng mới`** (`#btn-create-lesson`) mở thẳng Bước 1 (`/lesson/new/edit`).
- `frontend/src/routes/lesson/$id/edit.tsx`: Tải lười bằng `React.lazy()` cho Bước 1 (`AutoDraftIntakeStep`) và Bước 1.5 (`DraftProcessingView`); bài đã lưu mở thẳng Bước 2 (`DraftReviewWorkspace`).
- `frontend/src/components/teacher-draft/AutoDraftIntakeStep.tsx`: 3 thẻ chọn nguồn (`Từ bài SGK lớp 9 có sẵn`, `Từ tư liệu / giáo án có sẵn`, `Nhập nhanh 3 dòng`), hàng thông tin Lớp/Khối/Ngày dạy tự nhớ lần nhập gần nhất, 1 CTA **`Tự động tạo bản nháp`** và liên kết kín đáo **`Hoặc tạo từ bản nháp trống (nhập thủ công 5 tab)`**.
- `frontend/src/components/teacher-draft/DraftProcessingView.tsx`: Hiển thị 4 chặng xử lý (~700ms, bỏ qua delay khi `prefers-reduced-motion`).
- `frontend/src/components/teacher-draft/VerificationGatePanel.tsx`: Cột trái (~34% Desktop, thẻ thu gọn trên Mobile) hiển thị điểm sẵn sàng, danh sách cờ xanh/vàng/đỏ, nút **`Sửa nhanh`** nhảy đúng thẻ lỗi, thông tin tiết dạy và mục lục 5 khối.
- `frontend/src/components/teacher-draft/DraftReviewWorkspace.tsx`: 5 thẻ bản nháp sửa trực tiếp tại chỗ (Tổng quan, Mạch diễn biến & Nguồn, Bộ câu hỏi + `+ Sinh thêm câu hỏi chuẩn SGK`, Sa bàn 3D & Biến số + `Mở tùy chỉnh Sa bàn 3D chi tiết`, Ghi chú) kèm nút `Tạo lại mục này` cho từng khối.
- `frontend/src/components/Editor.tsx`: Giữ nguyên toàn bộ thanh công cụ cũ (`Hoàn tác`, `Làm lại`, `Xem như học sinh`, `Word`, `PDF`, `Lưu nháp`, `Lên lịch`, `Phát hành`), bổ sung nút gạt **`Chỉnh sửa nâng cao (5 tab)`** đồng bộ 2 chiều cùng 1 state lịch sử `useHistory`, và khóa cứng `disabled` nút **`Phát hành`** khi còn bất kỳ `blocker` nào.

### Kiểm thử & Đồng bộ E2E (Phase 4)
- `frontend/src/lib/auto-lesson-draft.test.ts`: 7 test cases phủ toàn bộ `.docx/.md/.txt` parser, 3 chế độ Auto-Draft, `runDraftVerificationGate`, `regenerateDraftSection`, xác nhận chỉ còn 1 nút tạo bài giảng, khóa `Phát hành`, `React.lazy()`, `0 backdrop-blur`, `0 emoji`, chạm `>= 44px`.
- Cập nhật đồng bộ 4 file E2E spec (đã kiểm tra `node --check` 100% pass):
  - `tests/e2e/authoring.spec.js`
  - `tests/e2e/offline-intake.spec.js`
  - `tests/e2e/lesson-flow.spec.js`
  - `tests/e2e/lesson-timeline.spec.js`

---

## 2. Hướng Dẫn Kiểm Tra Tay Nhanh (3 Luồng Chính)

1. **Trang Quản lý (`/teacher`):** Xác nhận trên tiêu đề chỉ còn duy nhất 1 nút **`+ Tạo bài giảng mới`** (không còn dropdown `Tạo từ tư liệu` / `Bài giảng trống`).
2. **Luồng Tự động 3 bước (`/lesson/new/edit`):**
   - Thử **Từ bài SGK lớp 9 có sẵn** (chọn VD *Bài 16: Điện Biên Phủ*), bấm **`Tự động tạo bản nháp`** → qua bước xử lý → vào màn hình Duyệt bản nháp 2 cột với nút **`Phát hành`** đã sẵn sàng.
   - Thử **Từ tư liệu / giáo án có sẵn** (tải file `.docx` / `.txt` hoặc dán văn bản có lỗi nguồn trống hoặc sai năm) → xác nhận nút **`Phát hành`** bị khóa, bấm **`Sửa nhanh`** ở cột trái để điền nguồn/sửa lỗi → nút **`Phát hành`** tự động mở khóa.
   - Thử **Nhập nhanh 3 dòng** với chủ đề ngoài SGK → xác nhận hệ thống không bịa sự kiện/năm và gắn cờ đỏ yêu cầu bổ sung nguồn tư liệu.
3. **Chế độ nâng cao 5 tab:** Bấm **`Chỉnh sửa nâng cao (5 tab)`** (hoặc **`Mở tùy chỉnh Sa bàn 3D chi tiết`**) để tinh chỉnh sâu và bấm **`Về duyệt nhanh`** xác nhận dữ liệu đồng bộ 2 chiều + `Hoàn tác` / `Làm lại` hoạt động xuyên suốt.

---

## 3. Bảng Kết Quả Kiểm Định Cuối Phiên

| Hạng mục kiểm định | Kết quả | Chi tiết |
| --- | --- | --- |
| `npx vitest run --config frontend/vite.config.mts` | **PASS (100%)** | 24/24 test files, **211/211 tests** PASS (5.76s) |
| `npm run verify:content` | **PASS** | 31 bài biên dịch, 127 địa danh, Hoàng Sa & Trường Sa khóa cứng, 61 rubrics |
| `npm run verify:adversarial` | **PASS** | 6/6 adversarial tests PASS |
| `npm run verify:eval` | **PASS** | Top-3=100%, Citation=100%, SovereigntyRefusal=100% (10/10) |
| `tsc` (`frontend/tsconfig.json` & `tsconfig.json`) | **PASS** | 0 errors |
| `index.html` initial JS | **122.8 KB gzip** | Đạt ngân sách `<= 200 KB` |
| `classroom.html` initial JS | **123.0 KB gzip** | Đạt ngân sách `<= 200 KB` (giảm 0.2 KB nhờ tải lười `React.lazy()`) |
| `frontend/dist/` size (`bundle-budget.mjs`) | **Est. Gzip 21.53 MB** | Raw 30.01 MB (`< 35 MB` ceiling; baseline trước phiên là 29.86 MB, chỉ +0.15 MB cho toàn bộ tính năng mới), `Media Budget: OK` |
| `npm run verify:edge-contract` | **PASS** | 0 leaks, 100% đồng bộ manifest & eval |
| `node --check tests/e2e/*.spec.js` | **PASS** | 4/4 file E2E cập nhật hợp lệ cú pháp |
