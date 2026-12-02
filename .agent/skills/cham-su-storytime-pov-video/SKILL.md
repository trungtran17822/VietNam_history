---
name: cham-su-storytime-pov-video
description: Tự động chuyển đổi các bài học lịch sử dạng khái quát, kinh tế, chính trị, xã hội (không dùng sa bàn 3D) trong dự án Chạm Sử (SGK Lịch sử & Địa lí 9 - Chân trời sáng tạo) thành trình mô phỏng hoạt hình kể chuyện góc nhìn thứ nhất (Storytime POV) tương tác tràn viền.
---

# SKILL: TỰ ĐỘNG DỰNG MÔ PHỎNG VIDEO STORYTIME POV (CHẠM SỬ)

## 1. Điều kiện kích hoạt (Trigger Rule)
- **KÍCH HOẠT SKILL NÀY** khi bài học được yêu cầu thuộc nhóm **phi sa bàn** (không phải diễn biến trận đánh/chiến dịch quân sự trên địa hình 3D), bao gồm: lịch sử thế giới, khủng hoảng kinh tế, cải cách chính trị, phong trào cách mạng, công cuộc xây dựng đất nước, văn hóa – xã hội.
- **KHÔNG DÙNG** cho các bài trận đánh lịch sử cần sa bàn 3D (như Khởi nghĩa Lam Sơn, Điện Biên Phủ, Chiến dịch Hồ Chí Minh).

## 2. Nguyên tắc nội dung & Sư phạm (Bám sát SGK Chân trời sáng tạo)
1. **Độ chính xác tuyệt đối:** Mọi mốc thời gian, nhân vật, sự kiện, số liệu và thuật ngữ phải bám sát **SGK Lịch sử và Địa lí 9 – Bộ Chân trời sáng tạo**. Tuyệt đối không bịa đặt số liệu lịch sử.
2. **Kể chuyện góc nhìn thứ nhất (First-Person POV):**
   - Xây dựng một nhân vật dẫn chuyện xuyên suốt bài học (ví dụ: một phóng viên trẻ, nhà sử học trẻ hoặc nhân chứng cùng thời) xưng **"tôi"** hoặc **"chúng ta"**, kể lại lịch sử bằng ngôn ngữ tự nhiên, gần gũi, dễ hiểu như các video *Storytime Animation* trên YouTube.
3. **Cấu trúc phân tích 3 nhịp chuẩn cho mỗi Chương (3-Beat Analytical Flow):**
   - Chia toàn bài thành **5–6 Chương** bao quát trọn vẹn bài học.
   - Mỗi Chương bắt buộc chia thành **3 nhịp chuyển tiếp (Beats)**:
     - **Nhịp 1 – Nguyên nhân / Bối cảnh:** Giải thích vì sao sự kiện xảy ra.
     - **Nhịp 2 – Diễn biến chính:** Tóm tắt bước ngoặt, hành động cốt lõi.
     - **Nhịp 3 – Hậu quả / Ý nghĩa:** Tác động trực tiếp đến thế giới/Việt Nam và bài học lịch sử.

## 3. Kiến trúc UI/UX Chuẩn Senior (Full-Bleed Cinema Stage)
Tuyệt đối tuân thủ bố cục **Sân khấu tràn viền (Full-Bleed)**, loại bỏ hoàn toàn thanh taskbar cồng kềnh ở đáy màn hình:

1. **Thanh tiến trình Stories siêu mảnh (Top Edge):**
   - Đặt sát mép trên cùng (`height: 3px`), chia đều thành tổng số nhịp (`Số chương × 3 nhịp`) để người học biết mình đang ở đoạn nào của bài giảng.
2. **Huy hiệu Chương & Nhịp (Top-Left Badge):**
   - Một thẻ nhỏ bán trong suốt ở góc trên bên trái hiển thị: `[Chương X • Mốc năm]` và nhãn trạng thái hiện tại (`Nguyên nhân` / `Diễn biến` / `Hậu quả`).
3. **Menu Viên Nang Kính Mờ Góc Trên Phải (Top-Right Floating Glass Pill):**
   - Gom toàn bộ điều khiển vào **1 cụm nút kính mờ (`backdrop-filter: blur`) nhỏ gọn duy nhất** ở góc trên bên phải, gồm 4 nút:
     - `Phát / Tạm dừng` (Play/Pause)
     - `Giọng kể tiếng Việt` (Bật/Tắt Web Speech API `vi-VN`)
     - `Mục lục Chương` (Mở ngăn kéo nổi bán trong suốt để nhảy nhanh tới bất kỳ chương nào)
     - `Phóng to / Toàn màn hình (F)` (Icon SVG phóng to/thu nhỏ dùng `document.documentElement.requestFullscreen()` / `document.exitFullscreen()`, lắng nghe `fullscreenchange` để đổi icon và gọi lại `resizeCanvas()`)
4. **Sân khấu Hoạt họa Đa lớp Biến đổi Động (100% Full-Bleed Canvas):**
   - **Đổi phông nền & ánh sáng theo từng nhịp:** Mỗi chương có một đại cảnh minh họa 2D/2.5D riêng biệt; khi chuyển từ *Nguyên nhân → Diễn biến → Hậu quả*, bầu khí quyển, bảng màu ánh sáng, hiệu ứng thời tiết và **Đồ họa thông tin động (Motion Infographics)** ngay trên nền (biểu đồ tăng/giảm, bản đồ chia khối, mũi tên đối đầu, bộ đếm số liệu) phải thay đổi ngay lập tức cho khớp với lời thoại.
   - **Nhân vật POV biểu cảm (Bottom-Left):** Đặt gọn ở góc trái dưới, có chuyển động tự nhiên (nhịp thở, chớp mắt, nhép miệng khi phát lời thoại, chỉ tay về phía đồ họa nền) và thay đổi sắc thái khuôn mặt (`hào hứng`, `lo âu`, `nghiêm túc`, `hy vọng`) theo từng biến cố.
5. **Khung Phụ đề Nổi & Thẻ Thuật ngữ SGK (Bottom-Center Floating Card):**
   - Đặt nổi nhẹ ở cạnh dưới với 2 nút mũi tên `Lùi / Tiến` tích hợp gọn ở hai bên (hỗ trợ cả phím mũi tên `ArrowLeft` / `ArrowRight`).
   - Đi kèm 1 nút nhỏ `[Kiến thức SGK]` cho phép bật/tắt hộp tóm tắt định nghĩa chuẩn sách giáo khoa ngay phía trên khung thoại mà không che mất nhân vật.

## 4. Quy tắc Kỹ thuật & Chống Lỗi Bắt Buộc (Anti-Bug Guardrails)
1. **Chống tràn chữ tuyệt đối (Zero Text Overflow):**
   - Mọi văn bản tiếng Việt có dấu trong bong bóng thoại, thẻ đồ họa trên nền và khung phụ đề **bắt buộc** phải dùng hàm đo chiều rộng thực tế (`ctx.measureText` hoặc CSS flex/grid tự giãn) để tự động ngắt dòng (`word-wrap`).
   - Chiều cao của bong bóng thoại và khung phụ đề phải tự động tính toán theo số dòng chữ thực tế (`lineCount * lineHeight + padding`). Không bao giờ cố định chiều cao cứng gây cắt chữ hoặc tràn chữ ra ngoài viền box.
2. **Chống kẹt hiệu ứng chuyển cảnh (State-Safe Transitions):**
   - Không dùng biến `alpha` giảm về `0` làm ẩn toàn bộ canvas khi người dùng bấm chuyển cảnh nhanh. Luôn đảm bảo lớp nền mới được vẽ đầy đủ ngay khi `chapterIdx` hoặc `beatIdx` thay đổi.
3. **Đồng bộ Giọng đọc & Tự động chuyển cảnh:**
   - Khi bật chế độ `Phát` và `Giọng kể`, hệ thống đọc hết lời thoại `narration` của nhịp hiện tại rồi mới tự động chuyển sang nhịp tiếp theo (có bộ đếm thời gian dự phòng tính theo độ dài văn bản nếu trình duyệt không hỗ trợ TTS `vi-VN`).
