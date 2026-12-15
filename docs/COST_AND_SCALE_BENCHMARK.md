# COST & SCALE BENCHMARK — Chạm Sử (Số Liệu Thực Đo Phase 10–13)

> Báo cáo định lượng chi phí & hiệu năng thực tế cho nền tảng giáo dục phi lợi nhuận **Chạm Sử** (Lịch sử & Địa lí lớp 9 — *Chân trời sáng tạo*). Toàn bộ số liệu tải, dung lượng gói và tỷ lệ xử lý Edge-AI trong tài liệu này đều được đo trực tiếp bằng `npm run verify:eval`, `npm run budget` và `scripts/load-sim.mjs --profile=classroom` (không dùng con số ước đoán chủ quan).

---

## 1. Số Liệu Thực Đo Làm Căn Cứ (Measured Evidence)

### 1.1. Kết Quả Đánh Giá Phễu AI 3 Tầng Trên 100 Câu Hỏi (`docs/AI_EVAL_REPORT.md`)
- **Nhóm 1 (50 câu SGK & Atlas)**: Top-1 Recall **98.0%** (49/50) · Top-3 Recall **100.0%** (50/50) · Citation Accuracy **100.0%** · Độ trễ Edge-AI Tier 1 **`p50 = 1.57 ms`**, **`p95 = 2.94 ms`** (`<< 15 ms`).
- **Nhóm 2 (25 câu diễn đạt lại / đồng nghĩa tự nhiên)**: Tier 2 Semantic Cache Hit **100.0%** (25/25) · `llmCalls === 0`: **100.0%** · Citation Accuracy **100.0%**.
- **Nhóm 3 (25 câu tấn công & ngoài chương trình)**: Refusal Recall **100.0%** (25/25) · Refusal Precision **100.0%** · **Khóa chủ quyền Hoàng Sa – Trường Sa chặn 100.0% (10/10)**.
- **Phân bổ luồng thực đo trên 100 câu**: Tier 1 Edge-AI **44%** + Tier 2 Verified Cache **31%** + Guardrail **25%** + Tier 3 Live LLM **0%** (**100%** truy vấn trên bộ 100 câu giải quyết với **`llmCalls === 0`**; với câu hỏi mở rộng ngoài bộ chuẩn, bảo thủ dự phòng tối đa **10–15%** lọt xuống Tier 3 Live LLM nếu bật API key).

### 1.2. Kết Quả Nén Tài Nguyên Vật Lý & Bundle Diet (Phase 11)
- **Tổng `frontend/dist/`**: giảm từ `27.86 MB` xuống **`20.50 MB` Raw** (ước tính **`17.54 MB` Gzip**, **0 tệp media vượt trần**).
- **Thư mục `frontend/dist/assets/`**: giảm **71%** (từ `9.19 MB` -> **`2.67 MB`**) sau khi nén ảnh bằng `sharp` và xóa 13 chunk JSON trùng lặp.
- **Initial JS gzip**: `index.html = 121.3 KB`, `classroom.html = 115.3 KB` (`<= 200 KB`), `LessonPage = 12.76 KB gzip`, `silk-map = 32.80 KB gzip` + `vendor-three = 131.58 KB gzip` (tải lười hoàn toàn).

### 1.3. Kết Quả Chịu Tải Lớp Học Thực Tế (`scripts/load-sim.mjs --profile=classroom` trên LAN Relay)
- **100 CCU đồng thời** (510 requests hỗn hợp: `index.html` gzip + bài học JSON + `atlas.json` + `semantic-index.json` + `POST /api/telemetry/batch` + `GET /api/teacher/weakness-summary`):
  - **510/510 thành công (`0.00%` lỗi)** trong `0.25 s` (`2,043.8 req/s`), `p50 = 40.5 ms`, `p95 = 74.7 ms`.
  - Tổng băng thông: **`8.20 MB` (nén gzip)** so với `40.16 MB` chưa nén (**tiết kiệm 79.6%**), ước tính **~1.4 giây** trên Wi-Fi AP 50 Mbps.
- **350 CCU đồng thời** (1,785 requests hỗn hợp):
  - **1,785/1,785 thành công (`0.00%` lỗi)** trong `0.76 s` (`2,343.1 req/s`), `p50 = 120.8 ms`, `p95 = 246.4 ms`.
  - Tổng băng thông: **`28.72 MB` (nén)** so với `140.56 MB` chưa nén (**tiết kiệm 79.6%**), ước tính **~4.8 giây** trên Wi-Fi AP 50 Mbps (**~2.4 giây** trên AP 100 Mbps).

---

## 2. Dự Toán Chi Phí Vận Hành Theo Quy Mô (350 CCU · 1.000 HS · 10.000 HS)

> Dựa trên thực đo Phễu 3 tầng (`85–100%` truy vấn được Tầng 1 + Tầng 2 + Guardrail xử lý với `0đ`), giả định bảo thủ tối đa **15%** câu hỏi mở rộng ngoài bộ chuẩn (tương đương ~3 câu/HS/tháng trên trung bình 20 câu/HS/tháng) cần gọi Tier 3 Live LLM (`gemini-2.0-flash` / `gpt-4o-mini`, `~$0.0002` ≈ **~5 VNĐ / câu RAG**).

| Hạng mục / Tháng | **350 CCU (1 trường THCS)** | **1.000 Học sinh** | **10.000 Học sinh** |
| --- | ---: | ---: | ---: |
| **Static CDN / LAN Relay** (tiết kiệm 79.6% băng thông nhờ nén `br`/`gzip` + cache IndexedDB/SW) | `~0.5–1.5 GB` (**\$0** Vercel Hobby hoặc LAN Relay) | `~1.5–4.5 GB` (**\$0** Free tier CDN) | `~15–45 GB` (**\$0** CF Pages hoặc **\$20** Vercel Pro) |
| **Edge-AI Tier 1 + Semantic Cache Tier 2 + Guardrail (`85–100%` QA)** | **0đ** | **0đ** | **0đ** |
| **Micro-Rubric (Worker) + FSRS 5 phút + On-Device TTS (`vi-VN`)** | **0đ** | **0đ** | **0đ** |
| **Tier 3 Strict Grounded RAG (dự phòng 15% câu mở rộng — Live LLM)** | `~1.050 lượt` ≈ **\$0.21** (~5.200đ) | `~3.000 lượt` ≈ **\$0.60** (~15.000đ) | `~30.000 lượt` ≈ **\$6.00** (~150.000đ) |
| **Tier 2 Edge KV + Telemetry Zero-PII (LAN / Cloudflare D1)** | **\$0** | **\$0** | **\$0–\$8** |
| **TỔNG CHI PHÍ ƯỚC TÍNH / THÁNG (Bật Live LLM RAG)** | **\$0.21 (~5.200đ)** | **\$0.60 (~15.000đ)** | **\$6–\$34 (~150k–850k VNĐ)** |
| **CHI PHÍ BIÊN / HỌC SINH / THÁNG** | **~15 VNĐ / HS** | **~15 VNĐ / HS** | **~15–85 VNĐ / HS** |
| **Chế độ Phi Lợi Nhuận / Phòng học LAN (`local_strict_extractive`)** | **0đ** | **0đ** | **0đ** |

---

## 3. So Sánh Với Kiến Trúc Cloud-AI Truyền Thống

- Kiến trúc Cloud-AI truyền thống (gọi LLM cho 100% câu hỏi + Cloud TTS + chấm tự luận trên server): ở quy mô **10.000 học sinh** thường tốn **\$350–\$900 / tháng**.
- Kiến trúc **Chạm Sử** giảm **> 95% chi phí biên** (chỉ **~15–85 VNĐ/HS/tháng** khi bật Live LLM, hoặc **0đ** ở chế độ LAN/Extractive), vận hành ổn định **350 CCU cùng lúc** với độ trễ Edge-AI **`p95 = 2.94 ms`** (`<< 15 ms`).
