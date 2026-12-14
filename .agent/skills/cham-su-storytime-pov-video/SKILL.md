---
name: cham-su-storytime-pov-video
description: Chuẩn v3.0 — Dựng trình phát Video Kể chuyện Góc nhìn thứ nhất (Full-Bleed Cinema Storytime POV) cấu trúc Tiết học 40 phút (15–18 phân cảnh, 5–6 Chương × 3 Nhịp + Điểm dừng thảo luận) cho 100% bài học Chạm Sử (cả bài thuần POV lẫn chế độ kết hợp Sa bàn 3D + Video POV).
---

# SKILL v3.0: FULL-BLEED CINEMA STORYTIME POV 40 PHÚT & HYBRID 3D COMPANION (CHẠM SỬ)

> Nguồn chuẩn thẩm mỹ & sư phạm bắt buộc cho toàn bộ bài học Lịch sử & Địa lí lớp 9 (SGK *Chân trời sáng tạo*) trong dự án **Chạm Sử**.

---

## 1. Phạm Vi Kích Hoạt Mở Rộng (100% Bài Học)
- **KÍCH HOẠT CHO MỌI BÀI HỌC TRONG `content/compiled/lessons/*.json`:**
  1. **Bài thuần POV (`full_pov_40m`):** Trình phát Video Kể chuyện POV là sân khấu chính tràn viền 16:9 của bài học.
  2. **Bài có Sa bàn 3D (`hybrid_3d_plus_pov` — Bài 4 Thế chiến II, Điện Biên Phủ, Chiến dịch Hồ Chí Minh, Ngọc Hồi – Hà Hồi, Rạch Gầm – Xoài Mút, Chi Lăng – Xương Giang, Kháng chiến Mông – Nguyên):**
     - **Tab mặc định khi vừa mở bài BẮT BUỘC là `Sa bàn 3D`** (mount `<canvas>` 3D ngay lập tức, KHÔNG mount `#viewport-lesson-timeline` để bảo toàn 100% E2E test 3D).
     - Bổ sung thanh chuyển mượt **`Sa bàn 3D` | `Video Kể chuyện POV (40p)`** (tải lười bằng `React.lazy()`, tạm dừng render loop 3D khi xem POV để giữ 60 FPS & nhẹ RAM trên iPad/Mobile).
     - Mỗi chương POV của bài 3D gắn `linked3DPhaseIndex` để hỗ trợ nút **`Mở pha này trên Sa bàn 3D`** nhảy đúng giai đoạn chiến dịch.

---

## 2. Cấu Trúc Sư Phạm Chuẩn Tiết Học 40 Phút (Zero-Hallucination)
1. **Độ chính xác tuyệt đối & Khóa chủ quyền:**
   - 100% mốc năm, nhân vật, sự kiện, số liệu và trích dẫn phải lấy trực tiếp từ `content/raw-sgk/` và `content/compiled/`. Tuyệt đối không bịa đặt dữ liệu lịch sử.
   - Bảo toàn khóa cứng chủ quyền **Quần đảo Hoàng Sa (TP. Đà Nẵng)** và **Quần đảo Trường Sa (Tỉnh Khánh Hòa)** đúng chính tả NFC tiếng Việt.
2. **Nhân vật Kể chuyện Ngôi thứ nhất (First-Person Witness):**
   - Mỗi bài có một nhân vật nhân chứng độc bản đúng thời đại & không gian (tên, nghề nghiệp/thân phận, giai đoạn lịch sử, 4 trạng thái cảm xúc `worried | determined | passionate | hopeful`), kể chuyện bằng ngôi thứ nhất (**"tôi" / "chúng tôi"**) giàu cảm quan đời thực, không đọc khô khan kiểu chép SGK.
3. **Phân bổ Tiết học 40 phút (`5–6 Chương × 3 Nhịp = 15–18 phân cảnh`):**
   - Mỗi Chương chia đúng **3 Nhịp phân tích (Beats)**:
     - **Nhịp 1 — Nguyên nhân / Bối cảnh**
     - **Nhịp 2 — Diễn biến trọng tâm**
     - **Nhịp 3 — Hậu quả / Ý nghĩa lịch sử**
   - **Mỗi phân cảnh bắt buộc gồm đủ:**
     - `narration`: Lời kể ngôi thứ nhất đầy đủ **140–210 từ tiếng Việt** (~60–85 giây đọc/cảnh → tổng ~18–23 phút cho toàn bài).
     - `quickSummaryNarration`: Bản rút gọn **40–55 từ** cho chế độ *Xem nhanh*.
     - `narratorEmotion`: `worried | determined | passionate | hopeful`.
     - `motionPreset`: `zoom_in_slow | pan_right_slow | zoom_out_slow | pan_left_slow`.
     - `atmosphere`: lớp khí quyển tinh tế khớp bối cảnh (tuyết rơi, ánh sáng ấm, sương khói tư liệu…).
     - `imageUrl`: đường dẫn **tranh minh họa 16:9 `.webp` thật** tồn tại trên đĩa (`<= 120 KB/ảnh` nếu mới sinh, hoặc ảnh bìa/tư liệu thật của bài học) — **TUYỆT ĐỐI CẤM vẽ nền bằng hình khối hình học thô sơ**.
     - `infographicOverlay`: số liệu / mốc năm nổi đúng nhịp kể.
     - `hotspots`: 1–2 điểm chạm hiện vật mở thẻ tư liệu SGK kèm số trang (~5–6 phút khám phá).
     - `textbookSource`: Bài, Mục và Số trang chính xác.
   - **Điểm dừng thảo luận cuối mỗi chương (`chapterCheckpoint`):**
     - 1 câu hỏi tư duy/gợi thảo luận trên lớp (`prompt`), gợi ý đáp án chuẩn SGK (`discussionHint`), trích dẫn (`sgkCitation`), thời lượng dự kiến (`estimatedMinutes`), kèm `linked3DPhaseIndex` nếu là bài 3D.
     - Tổng phân bổ tiết học (`classPacingSummary`): Khởi động (~3p) + Kể chuyện POV (~18–23p) + Khám phá Hotspot (~5–6p) + Điểm dừng thảo luận cuối chương (~6–8p) + Tổng kết/Luyện tập (~4–6p) = **38–42 phút (Chuẩn 1 tiết học 40 phút)**.

---

## 3. Khóa Cứng Chuẩn UI/UX Full-Bleed Cinema (Cấm Phá Chuẩn)
1. **100% Sân khấu tràn viền 16:9 — Cấm thanh nav đáy:**
   - **CẤM** đặt thanh taskbar, thanh scrubber dày hay hàng ô số `1..N` ở dưới đáy khung video.
   - **Dải tiến trình Stories 3.5px sát mép trên cùng:** Chia theo phân cảnh với vùng chạm `20px` (đảm nhiệm luôn `.timeline-dot` hỗ trợ điều hướng bàn phím `ArrowLeft/Right/Home/End`).
   - **Huy hiệu ngữ cảnh mảnh góc trên trái:** 1 dòng gọn `[Mốc năm] • Cảnh X/Y • Nhịp`, chữ sáng có đổ bóng nhẹ dễ đọc trên mọi nền tranh.
   - **Menu viên nang duy nhất góc trên phải (Top-Right Floating Pill):** Gom gọn `Phát/Dừng`, `Chế độ 40p / Xem nhanh`, `Giọng kể`, `Tốc độ`, `Mục lục cảnh` (popover), `Tư liệu SGK` (popover), `Toàn màn hình` (kèm fallback CSS trên iPhone). Tự giảm `opacity` xuống `0.55` sau 3 giây khi đang phát.
   - **Mũi tên chuyển cảnh 2 mép trái/phải (`44×44px`)** + nút Play điện ảnh lớn ở trung tâm khi chưa phát.
2. **Nhân vật POV bán thân & Phụ đề liền mạch:**
   - Chân dung bán thân kích thước rõ nét (`w-20..w-28` / `w-32`), viền vàng đồng `#C8A96A`, nhịp thở nhẹ + sóng âm 3 cột mảnh khi đang nói.
   - Phụ đề đặt liền mạch trên dải gradient tối đáy khung hình (không đóng hộp cồng kềnh), chữ tự co giãn `clamp()` và ngắt dòng chuẩn không tràn khung trên `360px–1440px`, bôi nổi mốc năm & thuật ngữ SGK màu `#E5B869`.
3. **Ràng buộc Kỹ thuật Bắt buộc:**
   - **0 `backdrop-filter: blur()` / `backdrop-blur`** trên toàn bộ trình phát (dùng gradient tối `#0A2920` / `#0C0E12` viền `#C8A96A`).
   - **0 emoji** (dùng icon SVG nét mảnh).
   - **0 `<canvas>`** trong trình phát POV thuần (chỉ dùng `<img>` / `<video>` + GPU CSS `transform`/`opacity`).
   - Hỗ trợ chế độ lai: ưu tiên phát `<video playsInline>` nếu bài học có file `.mp4` thật (`videoUrl`), kèm pipeline CLI [render-pov-video.mjs](../../../tools/video-pipeline/render-pov-video.mjs).
   - Bảo toàn ngân sách `index.html <= 200 KB gzip`, `classroom.html <= 200 KB gzip`, không tràn ngang ở `360px`.
