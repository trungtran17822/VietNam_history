# Đánh giá Go Live dùng thử — Chạm Sử (19/12/2026)

Người đánh giá: QA/QC (Claude Code), trên nhánh `Dat/feature/ux-qa-golive` (gốc `Staging` @ 28561ea) và bản đang chạy thật.

## Kết luận

**Go có điều kiện (Conditional Go)** cho một đợt dùng thử nhỏ (1–3 lớp, có giáo viên đồng hành), **sau khi xong 4 mục P0** bên dưới. Chưa nên mở rộng (nhiều trường, công khai đường link) khi chưa xong P1.

Phần lõi bài học (sa bàn 6 bước, Atlas, soạn bài, lớp học) ổn định: kiểm tra tĩnh, 310 test đơn vị frontend + 41 test backend, test Atlas, build, ngân sách bundle và E2E đều đạt; không có lỗi JavaScript, không tràn ngang ở 360 px, axe-core sạch trên mọi màn hình sau đợt sửa này. Rủi ro còn lại nằm ở **vận hành** (phát hành, khóa AI, chi phí, giấy phép bản đồ, theo dõi lỗi), không nằm ở chức năng.

## P0 — phải xong trước khi cho dùng thử

| # | Vấn đề | Bằng chứng | Cách sửa |
| --- | --- | --- | --- |
| P0-1 | Production chạy sau `Staging`: PR #54 (Staging → main) chưa merge. | `gh pr view 54`: OPEN, CI đạt. | Merge PR #54 (và PR của đợt này) để Vercel + Cloudflare production nhận bản mới. |
| P0-2 | Trợ lý AI **tắt** trên cả staging và production: Worker chưa có secret `OPENAI_API_KEY`. Giáo viên chỉ thấy "Chế độ cơ bản". | `GET /api/agent/health` → `{"enabled":false}` ở cả hai Worker. | `cd backend && npx wrangler@3 secret put OPENAI_API_KEY --env staging` rồi `--env production`; đặt **giới hạn chi tiêu tháng** trên project OpenAI. Hoặc quyết định rõ là đợt thử chỉ dùng chế độ cơ bản. |
| P0-3 | `/api/agent/chat` là proxy LLM **không cần đăng nhập**: ai có URL đều gọi được bằng `curl` (CORS chỉ chặn trình duyệt). Giới hạn 20/phút, 400/ngày là **theo IP, trong bộ nhớ từng isolate**, reset mỗi lần deploy, không có trần tổng. | `backend/src/agent.js` `agentOverBudget`. | Trước khi bật khóa (P0-2): thêm trần tổng theo ngày (đếm trong D1) và trả 429 khi vượt; giữ spend limit phía OpenAI làm lưới an toàn. |
| P0-4 | Giấy phép ODbL: Atlas chỉ hiện "© OpenStreetMap contributors" sau khi bấm nút (i) (vấn đề đã biết). Đường biên là sản phẩm phái sinh của OSM nên phải ghi công **hiển thị**. | CLAUDE.md "open issue"; ảnh chụp Atlas desktop. | Hiện dòng ghi công cố định ở góc bản đồ (như bản điện thoại đang làm). |

## P1 — nên xong trong tuần đầu dùng thử

1. **Không có kênh theo dõi lỗi.** Worker tắt log, frontend không gửi lỗi về đâu. Đợt thử sẽ không biết ai gặp lỗi gì. Thêm một endpoint `POST /api/client-error` (không IP, không tên, chỉ thông điệp + trang + trình duyệt) hoặc Sentry với `sendDefaultPii: false`.
2. **Không có kênh góp ý.** Nút 👍/👎 của trợ lý chỉ lưu trên máy. Thêm một liên kết "Góp ý" (Google Form hoặc endpoint ẩn danh) ở chân trang và cuối bước 6.
3. **Đăng nhập mẫu dùng chung** `admin / 123` hiện ngay trên màn hình; mọi giáo viên đều là "Thầy Nguyễn Văn Hưng", mọi học sinh là "Nguyễn Quang Vinh (11A1)". Chấp nhận được cho demo; với lớp thật nên cho nhập tên hiển thị (lưu trên máy) để không gây hiểu nhầm.
4. **Nội dung**: trích dẫn của bài thí điểm Ngọc Hồi chưa được đối chiếu nguồn (CLAUDE.md); toàn bộ hệ số mô phỏng là giả định minh họa. Nhãn "Nội dung minh họa, chưa được chuyên gia duyệt" đã có ở đầu và chân mọi trang — giữ nguyên; nên nhờ một giáo viên Sử duyệt nhanh 6 bài 6-bước trước khi dạy thật.
5. **Kiến trúc thông tin trùng lặp**: `/review` ("Tổng hợp & Luyện đề", trên menu) và `/practice` ("Tổng hợp Kiến thức & Luyện Đề") gần như cùng mục đích, cùng chuỗi ngày, cùng huy hiệu. Gộp làm một hoặc đặt tên khác hẳn.
6. **Trạng thái trong trình soạn bài mâu thuẫn**: bài đã phát hành vẫn hiện chip "Sẵn sàng phát hành" và nút chính "Phát hành". Khi đã phát hành, đổi nhãn nút thành "Cập nhật bản phát hành" và bỏ chip thừa.
7. **CSP đầy đủ**: đợt này đã thêm `nosniff`, `Referrer-Policy`, chống nhúng khung (`frame-ancestors 'self'`), `Permissions-Policy`. Còn thiếu `script-src`/`connect-src` (cần thử kỹ với Vite, worker, WebGL và API trước khi bật).

## P2 — đánh bóng

- Tiêu đề "Trận Ngọc Hồi - Hạ Hồi": dùng gạch nối "-" thay vì gạch ngang "–", và xuống dòng giữa "Hạ / Hồi" ở thẻ nổi bật (dùng `text-wrap: balance`).
- Trên điện thoại, nút trợ lý nổi ở mép phải che một phần ảnh/thẻ; cân nhắc thu nhỏ khi cuộn.
- Điểm chọn di tích trên bản đồ trang giới thiệu chỉ 15×14 px trên điện thoại (đã có danh sách nút tương đương bên cạnh nên vẫn đạt WCAG 2.5.8, nhưng khó bấm).
- Còn ~60 nút < 44 px trên trang Quản lý bài giảng ở điện thoại (đạt mức tối thiểu 24 px, chưa đạt mức khuyến nghị 44 px).
- Cảnh báo phần mềm WebGL (SwiftShader) trên máy không có GPU: đã có hạ chất lượng và 2D fallback; nên thử trên máy chiếu/PC của trường thật.

## Đã sửa trong đợt này

| Vùng | Lỗi | Sửa |
| --- | --- | --- |
| Trợ lý | Chữ "bật" ra gần như ngay lập tức (bộ điều tốc tăng tốc theo lượng chữ dồn, xả ≥ 250 ký tự/giây khi stream xong, và luôn ≥ 1 ký tự mỗi khung hình = ≥ 60 ký tự/giây). | Bong bóng "Em đang soạn câu trả lời…" ít nhất 0,7 s; chữ hiện ~45 ký tự/giây (tính cả phần lẻ mỗi khung), ngừng ngắn sau dấu câu, chỉ tăng tốc nhẹ khi dồn quá ~4 s đọc; không còn "xả hết" khi stream xong; nút "Hiện hết" chỉ hiện khi chữ đã bắt đầu chạy. |
| Trợ lý | Số thứ tự danh sách ("2") hiện lẻ như một đoạn rồi nhảy vào danh sách khi đang gõ. | Ẩn dấu đầu dòng danh sách chưa gõ xong (`closeOpenMarkup`). |
| Điều hướng | Dưới 1248 px (laptop nhỏ, tablet, điện thoại) menu chính nằm trong nút biểu tượng "thanh trượt" tên "Tuỳ chọn" — khó tìm. | Nút hiện ☰ "Menu" ở màn hình hẹp, "Tuỳ chọn" ở màn hình rộng; tên trợ năng "Menu và tuỳ chọn". |
| Tương phản | Nhãn phụ "Bước n (x′)" trong thanh 6 bước 3,19:1; mô tả huy hiệu chưa mở 4,01:1. | Bỏ độ mờ; nâng độ đậm chữ; mô tả 2 dòng thay vì cắt. |
| Trợ năng | Sa bàn `role="img"` chứa nhãn bấm được (nested-interactive); tiêu đề mục đang phát là `h3` đứng trước `h2`; dải cảnh báo nằm ngoài landmark; Atlas điện thoại không có `h1`. | `role="group"` + `aria-roledescription`; chú thích là `p`; dải cảnh báo là `aside` có nhãn; `h1` ẩn cố định cho Atlas. |
| Vùng chạm | Nhãn sa bàn cao 21 px; "Tạo lại biến số", "Sửa hệ số chi tiết" cao 16 px. | Vùng bấm vô hình mở rộng ≥ 24 px; hai nút cao 44 px. |
| Điện thoại | Bốn nút ở đầu trang bài học lệch kích thước, nút "Lưu học ngoại tuyến" khác kiểu. | Mỗi nút một hàng, cùng cỡ, cùng kiểu, có biểu tượng tải xuống. |
| Ngôn ngữ | Thuật ngữ kỹ thuật lộ ra giao diện: "0đ API · Zero-PII", "Streak", "FSRS", "Micro-Rubric", "Knowledge Graph (Dedicated Web Worker · Int8 Index)", "LAN Offline (IndexedDB)", "SHA-256 OK", "Cảnh báo Suy giảm Trí nhớ". | Viết lại bằng tiếng Việt thường ngày ("Chuỗi n ngày học", "chạy ngay trên máy", "Tự luận ngắn", "Mức độ nắm bài & nhắc ôn tập"…). |
| Bảo mật | Bản live chỉ có HSTS. | Thêm header bảo mật trong `vercel.json`. |

## Phương pháp

- Script Playwright duyệt 16 màn hình (giáo viên, học sinh, trang giới thiệu, đăng nhập, Atlas, soạn bài, 6 bước, timeline, trợ lý) ở 1280×720 và 360×800 (cảm ứng): lỗi console/mạng, tràn ngang, vùng chạm < 24 px / < 44 px, ảnh hỏng, chữ bị cắt, axe-core 4.14 (WCAG 2.1 AA + best practice); chụp ảnh và xem bằng mắt.
- `npm run check`, `npm run test:unit`, `npm run atlas:test`, `npm run build`, `npm run budget`, `npm run test:e2e`.
- Kiểm tra bản live: `GET /`, `/api/health`, `/api/agent/health`, header HTTP.
