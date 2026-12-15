# Báo Cáo Nghiệm Thu Nâng Cấp Chuẩn Video POV 40 Phút & Chế Độ Kết Hợp Sa Bàn 3D + POV

- **Tiêu chuẩn áp dụng:** `.agent/skills/cham-su-storytime-pov-video/SKILL.md` (**v3.0 — 40-Minute Full-Bleed Cinema POV & 3D Hybrid Companion**), đồng bộ với `docs/SPEC_CORE.md` §1.3.
- **Phạm vi hoàn thành:** **31/31 bài học (100%)** — gồm **12 bài kết hợp `Sa bàn 3D + Video POV (40p)`** và **19 bài thuần `Video POV (40p)`**.
- **Tổng số phân cảnh 40 phút:** **471 phân cảnh** (5–6 Chương × 3 Nhịp: *Nguyên nhân → Diễn biến → Hậu quả*), độ dài lời kể ngôi thứ nhất 140–210 từ/cảnh, 100% ảnh `.webp` thực tồn tại trên đĩa (**0 ảnh 404**), **0 Red Flags** qua `fact-check.mjs`, **0 `backdrop-blur`**, giữ nguyên 100% chủ quyền **Quần đảo Hoàng Sa (TP. Đà Nẵng)** và **Quần đảo Trường Sa (Tỉnh Khánh Hòa)**.
- **An toàn E2E 3D:** Toàn bộ 12 bài 3D mặc định luôn khởi mở tab **`Sa bàn 3D`**; tab **`Video Kể chuyện POV (40p)`** tải lười bằng `React.lazy()` và tự giải phóng vòng render 3D khi chuyển sang POV, có nút liên kết nhảy thẳng về đúng pha trên Sa bàn 3D (`linked3DPhaseIndex`).

## Bảng Tổng Hợp 31 Bài Học Đã Nâng Cấp Chuẩn 40 Phút

| # | Mã bài học | Loại bài | Nhân vật POV (Ngôi thứ nhất) | Số cảnh (40p) | Trung bình từ/cảnh | Thời lượng tiết học ước tính | Trạng thái |
|---:|---|---|---|---:|---:|---:|---|
| 1 | `bai-1-lien-xo` | POV 40p (Chuẩn Vàng) | A-lếch-xây *(4 chân dung & 8 tranh 16:9 riêng)* | 15 (5 Chương) | 177 | 40 phút | Hoàn thành |
| 2 | `bai-2-chau-au-my` | POV 40p | Cla-ra Mơ-lơ | 15 (5 Chương) | 183 | 40 phút | Hoàn thành |
| 3 | `bai-3-chau-a` | POV 40p | Trần Minh Hải | 15 (5 Chương) | 186 | 40 phút | Hoàn thành |
| 4 | `bai-4-chien-tranh-the-gioi-2` | **Sa bàn 3D + Video POV** | Éc-nét Vô-lơ | 15 (5 Chương) | 176 | 40 phút | Hoàn thành |
| 5 | `bai-5-phong-trao-1918-1930` | POV 40p | Nguyễn Văn Tâm | 15 (5 Chương) | 179 | 40 phút | Hoàn thành |
| 6 | `bai-6-nguyen-ai-quoc-thanh-lap-dang` | POV 40p | Lê Thanh Sơn | 15 (5 Chương) | 185 | 40 phút | Hoàn thành |
| 7 | `bai-7-phong-trao-1930-1939` | POV 40p | Hoàng Thị Mai | 15 (5 Chương) | 184 | 40 phút | Hoàn thành |
| 8 | `bai-8-cach-mang-thang-tam-1945` | **Sa bàn 3D + Video POV** | Phạm Quốc Hùng | 15 (5 Chương) | 182 | 40 phút | Hoàn thành |
| 9 | `bai-9-chien-tranh-lanh` | POV 40p | Hăng-ri Đu-pông | 15 (5 Chương) | 178 | 40 phút | Hoàn thành |
| 10 | `bai-10-lien-xo-dong-au-1945-1991` | POV 40p | I-ri-na Pê-trô-va | 15 (5 Chương) | 183 | 40 phút | Hoàn thành |
| 11 | `bai-11-my-tay-au-1945-1991` | POV 40p | Đa-vít Lô-ren | 15 (5 Chương) | 181 | 40 phút | Hoàn thành |
| 12 | `bai-12-my-la-tinh-1945-1991` | POV 40p | Cát-lốt Mên-đét | 15 (5 Chương) | 183 | 40 phút | Hoàn thành |
| 13 | `bai-13-chau-a-1945-1991` | POV 40p | Kên-ji Ta-na-ka | 15 (5 Chương) | 184 | 40 phút | Hoàn thành |
| 14 | `bai-14-xay-dung-bao-ve-chinh-quyen-1945-1946` | POV 40p | Trần Thị Lan | 15 (5 Chương) | 179 | 40 phút | Hoàn thành |
| 15 | `bai-15-khang-chien-chong-phap-1946-1950` | **Sa bàn 3D + Video POV** | Vũ Đình Khang | 15 (5 Chương) | 177 | 40 phút | Hoàn thành |
| 16 | `bai-16-khang-chien-chong-phap-1951-1954` | **Sa bàn 3D + Video POV** | Nguyễn Minh Tuấn | 15 (5 Chương) | 167 | 40 phút | Hoàn thành |
| 17 | `bai-17-viet-nam-1954-1965` | **Sa bàn 3D + Video POV** | Lê Thị Hoa | 15 (5 Chương) | 178 | 40 phút | Hoàn thành |
| 18 | `bai-18-viet-nam-1965-1975` | **Sa bàn 3D + Video POV** | Trương Quang Dũng | 15 (5 Chương) | 180 | 40 phút | Hoàn thành |
| 19 | `bai-19-viet-nam-1976-1991` | POV 40p | Đặng Văn Bình | 15 (5 Chương) | 179 | 40 phút | Hoàn thành |
| 20 | `bai-20-trat-tu-the-gioi-moi-1991-nay` | POV 40p | Nguyễn Thu Hà | 15 (5 Chương) | 178 | 40 phút | Hoàn thành |
| 21 | `bai-21-nga-my-1991-nay` | POV 40p | An-na Va-xi-li-ê-va | 15 (5 Chương) | 183 | 40 phút | Hoàn thành |
| 22 | `bai-22-chau-a-1991-nay` | POV 40p | Phạm Gia Bảo | 15 (5 Chương) | 180 | 40 phút | Hoàn thành |
| 23 | `bai-23-cong-cuoc-doi-moi-1991-nay` | POV 40p | Trần Ngọc Ánh | 15 (5 Chương) | 179 | 40 phút | Hoàn thành |
| 24 | `bai-24-cach-mang-khkt-toan-cau-hoa` | POV 40p | Lê Minh Khôi | 15 (5 Chương) | 186 | 40 phút | Hoàn thành |
| 25 | `chu-de-3-chu-quyen-bien-dong` | POV 40p *(Khóa chủ quyền)* | Nguyễn Hải Nam | 15 (5 Chương) | 186 | 40 phút | Hoàn thành |
| 26 | `dien-bien-phu-1954` | **Sa bàn 3D + Video POV** | Hoàng Văn Chiến | 15 (5 Chương) | 172 | 40 phút | Hoàn thành |
| 27 | `chien-dich-ho-chi-minh-1975` | **Sa bàn 3D + Video POV** | Nguyễn Văn Hùng | 15 (5 Chương) | 178 | 40 phút | Hoàn thành |
| 28 | `ngoc-hoi-ha-hoi-1789` | **Sa bàn 3D + Video POV** | Bùi Văn Long | 15 (5 Chương) | 173 | 40 phút | Hoàn thành |
| 29 | `rach-gam-xoai-mut-1785` | **Sa bàn 3D + Video POV** | Trần Văn Đạt | 15 (5 Chương) | 166 | 40 phút | Hoàn thành |
| 30 | `chi-lang-xuong-giang-1427` | **Sa bàn 3D + Video POV** | Lê Đình Kiên | 18 (6 Chương) | 174 | 40 phút | Hoàn thành |
| 31 | `khang-chien-mong-nguyen-vuon-khong` | **Sa bàn 3D + Video POV** | Phạm Hữu Nghĩa | 18 (6 Chương) | 169 | 40 phút | Hoàn thành |

## Phân Bổ Nhịp Tiết Học 40 Phút Chuẩn

- **Khởi động & đặt vấn đề:** ~3 phút
- **Video kể chuyện POV ngôi thứ nhất (15–18 phân cảnh):** ~18–22 phút
- **Khám phá hiện vật SGK (Interactive Hotspots):** ~5 phút
- **Điểm dừng thảo luận cuối chương (`chapterCheckpoint` × 5–6 chương):** ~6–7 phút
- **Tổng kết / Chuyển pha Sa bàn 3D / Luyện tập:** ~4–6 phút
- **Tổng cộng:** **40 phút** (hỗ trợ chuyển tức thì sang chế độ **Xem nhanh** ngay trên Menu viên nang góc trên phải).
