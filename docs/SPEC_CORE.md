# SPEC_CORE — Nguồn Chân Lý Kiến Trúc Đa Agent (Chạm Sử)

> Tài liệu chuẩn chung cho **Antigravity**, **Claude Code**, và **Codex** khi thiết kế, lập trình, kiểm thử và vận hành nền tảng giáo dục phi lợi nhuận **Chạm Sử** (Lịch sử & Địa lí lớp 9 — bộ *Chân trời sáng tạo*).

---

## 1. Bốn Ranh Giới Bất Biến (Four Invariant Guardrails)

### 1.1. 0% Sai Lệch Tri Thức & Khóa Cứng Chủ Quyền Biển Đảo
- **Zero-Hallucination**: Tuyệt đối không bịa mốc năm, nhân vật, sự kiện, trích dẫn hoặc số liệu thống kê. Mọi dữ liệu lịch sử phải trích xuất và đối chiếu từ nguồn SGK thật trong repo (`history_data/`, `content/raw-sgk/master-glossary.json`, `frontend/src/content/`).
- Các trường mở rộng chưa có nguồn xác thực bắt buộc gắn `"status": "draft_needs_hitl"` và `"verifiedByHitl": false` để chờ kiểm duyệt Human-in-the-Loop (HITL).
- **Khóa cứng chủ quyền (Sovereignty Lock)**: **Quần đảo Hoàng Sa** (trực thuộc TP. Đà Nẵng, tọa độ nhãn chuẩn `[16.575, 111.731]`) và **Quần đảo Trường Sa** (trực thuộc tỉnh Khánh Hòa, tọa độ nhãn chuẩn `[10.167, 114.038]`) **PHẢI** tồn tại đầy đủ, đúng chính tả NFC tiếng Việt và đúng tọa độ chuẩn trong mọi Schema (`schemas/atlas.schema.ts`), dữ liệu Atlas (`content/compiled/atlas.json`, `frontend/src/content/atlas/provinces.topo.json`), bảng thuật ngữ (`content/raw-sgk/master-glossary.json`) và bài test CI (`scripts/validate-content.mjs`, `tests/atlas/`).
- Bảo toàn các nhãn miễn trừ bắt buộc ("Nội dung minh họa, chưa được chuyên gia duyệt", thông báo mô phỏng, ghi công `© OpenStreetMap contributors`).

### 1.2. Ngân Sách Dung Lượng (Payload & Bundle Budget)
- **Gói bài học (Lesson Pack)**: Cảnh báo khi `> 3 MB`, **FAIL CI khi `> 5 MB`** (tính cả JSON biên dịch và tài nguyên đi kèm).
- **Knowledge Graph (`knowledge-graph.json`)**: **FAIL CI khi `> 500 KB`**.
- **Initial JS Budget**: Trang chủ (`index.html`) và lớp học (`classroom.html`) phải giữ `initial JS <= 200 KB gzip`; Three.js (`silk-map`) và dữ liệu Atlas bắt buộc tách thành lazy chunks.

### 1.3. Hiệu Năng Mượt `>= 30 FPS` & Main-Thread Safety
- Mọi trải nghiệm 3D Diorama (Three.js) phải duy trì **`>= 30 FPS`** trên thiết bị học sinh cấu hình thấp, hoặc tự động hạ cấp sang **2D Fallback** mượt mà thông qua Adaptive Rendering (`enableAdaptiveRender`) và Demand Rendering (chỉ render khi khung hình/tương tác thay đổi).
- **Chuẩn Video Storytime POV 40 phút & Chế độ Kết hợp 3D + POV (Skill v3.0):** Mọi bài học đều sở hữu kịch bản kể chuyện góc nhìn thứ nhất 15–18 phân cảnh (5–6 Chương × 3 Nhịp + Điểm dừng thảo luận chuẩn tiết học 40 phút) hiển thị trên sân khấu **Full-Bleed Cinema 16:9** (dải tiến trình 3.5px sát mép trên, menu viên nang góc trên phải, không thanh nav đáy, 0 `backdrop-blur`, 100% ảnh minh họa thật). Đối với bài có Sa bàn 3D, tab mặc định luôn là **Sa bàn 3D** và hỗ trợ chuyển mượt sang **Video Kể chuyện POV (40p)** qua `React.lazy()` (xem chi tiết tại `.agent/skills/cham-su-storytime-pov-video/SKILL.md`).
- **Cấm đặt tác vụ AI/chấm điểm/xử lý đồ thị nặng trên Main Thread**: Toàn bộ suy luận Edge AI, đánh giá Micro-Rubric, tổng hợp giọng nói On-Device TTS và tìm kiếm/truy vấn nặng phải offload sang **Web Worker** (`enableEdgeAiWorker`, `enableOnDeviceTts`).

### 1.4. Chi Phí Biên AI/TTS Gần Bằng 0 & Zero-PII
- Ưu tiên kiến trúc tĩnh (Static Edge CDN trên Vercel), chấm điểm deterministic + Micro-Rubric cục bộ, Edge AI Worker nhẹ trên thiết bị và Web Speech / On-Device TTS để chi phí biên mỗi lượt học sinh gần bằng `$0`, chịu tải ổn định 350–500 CCU đồng thời trong tiết học.
- **Zero-PII tuyệt đối**: Không thu thập, lưu trữ hay truyền họ tên, email, số điện thoại, địa chỉ IP hoặc định danh cá nhân học sinh trong Telemetry (`schemas/telemetry.schema.ts`) hay Backend D1.

---

## 2. Quy Ước Contract-First (`schemas/`)

- Thư mục `schemas/` tại root là **Single Source of Truth** cho toàn bộ kiểu dữ liệu và bộ kiểm định Zod giữa Frontend, Content Pipeline, Packages và CI:
  - `schemas/lesson.schema.ts` — Hợp đồng bài học (`LessonSchema`), hỗ trợ 3D Diorama, 2D Fallback, Procedural POV Storytime và Checkpoints theo thang Bloom (`remember | understand | apply`).
  - `schemas/atlas.schema.ts` — Hợp đồng Atlas (`AtlasSchema`) kèm `sovereigntyLock` bắt buộc cho Hoàng Sa & Trường Sa.
  - `schemas/graph.schema.ts` — Hợp đồng Knowledge Graph (`KnowledgeGraphSchema`) với Deep Links.
  - `schemas/rubric.schema.ts` — Hợp đồng ngân hàng Rubric (`RubricBankSchema`) hỗ trợ chấm tự luận ngắn không tốn API.
  - `schemas/telemetry.schema.ts` — Hợp đồng Telemetry Zero-PII (`ClassAttemptTelemetrySchema`).
  - `schemas/index.ts` — Barrel export toàn bộ schemas và TypeScript types.
- **Cấm hardcode tri thức lịch sử/địa lí trong code UI**: Toàn bộ bài học, Atlas và Rubric phải đi qua `content/compiled/*.json` đã qua kiểm định Zod và được UI nạp qua `frontend/src/data/contentLoader.ts`.

---

## 3. Phân Vùng Sở Hữu Đa Agent (Ownership Boundaries)

| Miền (Paths) | Chủ sở hữu (Owner) | Trách nhiệm chính |
| --- | --- | --- |
| `schemas/` | **Chốt chung (Contract-First)** | Mọi thay đổi schema phải giữ tương thích ngược và pass `npm run verify:all`. |
| `frontend/`, `content/raw-sgk/`, `content/compiled/` | **Product / Antigravity** | Trải nghiệm lớp học, UI/UX hệ màu `#0A2920` & trắng/giấy lụa, TanStack Router, Storytime POV, dữ liệu bài học SGK & Atlas. |
| `packages/`, `tools/`, `scripts/`, `.github/` | **Dev / Claude & Codex** | Engine dùng chung, Web Worker runtime, công cụ biên dịch nội dung, CI/CD guardrails, load simulation & kiểm thử tự động. |
| `item_datas/` | **Bất khả xâm phạm (Read-Only / Untracked)** | **CẤM** xóa, sửa đổi hoặc `git add item_datas/`. |

---

## 4. Luật Bắt Buộc Khi Làm Việc Trên Repo

1. **Cấm hardcode tri thức** trong component React/TS; dữ liệu chuẩn nằm trong `content/raw-sgk/` và `content/compiled/`, truy cập qua `frontend/src/data/contentLoader.ts`.
2. **Cấm push trực tiếp lên `main` hoặc `Process`**: Làm việc trên nhánh feature được chỉ định (ví dụ `feat/scale-architecture-v1`), không chạy `git push --force`, `git reset --hard`, `rm -rf`.
3. **Giữ nguyên `item_datas/`**: Không sửa, không xóa, không stage `item_datas/` vào bất kỳ commit nào.
4. **Chạy `npm run verify:all` trước khi commit**: Bắt buộc pass kiểm định nội dung (`verify:content`), kiểm tra kiểu TypeScript (`tsc`) và build production `frontend/`.
5. **Cấm đặt tác vụ AI nặng trên Main Thread**: Mọi suy luận/embedding/TTS/rubric nặng phải chạy trong Web Worker và có feature flag tắt/bật an toàn (`frontend/src/config/featureFlags.ts`).
6. **Không viết stub / `// TODO`**: Mọi hàm được khai báo phải có cài đặt đầy đủ, rõ ràng, có xử lý lỗi và văn bản tiếng Việt chuẩn NFC.
