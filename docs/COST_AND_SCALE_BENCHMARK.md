# COST & SCALE BENCHMARK — Chạm Sử (350 CCU · 1.000 HS · 10.000 HS)

> Mô hình tính toán chi phí thực tế cho nền tảng giáo dục phi lợi nhuận **Chạm Sử** sau khi hoàn thiện kiến trúc Static-First + Edge-AI Int8 Worker + On-Device TTS + SHA-256 Offline PWA + Local Classroom LAN Relay (Phase 0–9).

---

## 1. Phân Tách Kiến Trúc Chi Phí = 0đ vs Chi Phí Biên (Marginal Cost)

### (A) Các lớp chạy với chi phí biên = **0đ / học sinh**
1. **Học liệu tĩnh & Ảnh Atlas (`content/compiled/` + `frontend/dist/`)**:
   - Initial JS chỉ `114.6 KB gzip` (`classroom.html`), `knowledge-graph.json = 97.15 KB`, `semantic-index.json = 168.33 KB`, gói bài học `~35–60 KB` raw (`~8–11 KB` gzip).
   - Lưu cache vĩnh viễn tại thiết bị qua **Service Worker v3 + SHA-256 Offline Packs** (tải 1 lần/học kỳ) hoặc phân phối qua **Local Classroom LAN Relay** (`0 KB` băng thông Internet).
2. **Hỏi-Đáp Tầng 1 (Edge-AI Worker Int8) + Tầng 2 (Verified Semantic Cache)**:
   - Xử lý **80–85%** tổng số câu hỏi học sinh ngay tại thiết bị (`< 15 ms`, `llmCalls = 0`).
3. **Chấm Tự Luận Ngắn (Micro-Rubric Evaluator) & Ôn Tập FSRS 5 phút**:
   - 100% client-side trong Dedicated Web Worker & IndexedDB (`0` API call).
4. **Giọng Đọc Thuyết Minh Storytime POV (On-Device TTS)**:
   - Ưu tiên OPUS 24kbps tĩnh / Piper WASM / Web Speech API `vi-VN` (`0đ` thay vì ~$15–$30/1M ký tự Cloud TTS).
5. **Telemetry Lớp Học Zero-PII**:
   - Chạy trên Cloudflare Worker + D1 Free/Base hoặc Local LAN Relay (`0đ`).

### (B) Phần duy nhất phát sinh chi phí biên (15–20% truy vấn lọt xuống Tầng 3 Strict RAG)
- Giả định mỗi học sinh đặt trung bình **20 câu hỏi/tháng**, trong đó **20% (= 4 câu/HS/tháng)** cần gọi Tầng 3 LLM (`gemini-2.0-flash` hoặc `gpt-4o-mini`, trung bình `~600` input tokens + `~180` output tokens/lượt, đơn giá tham chiếu `~$0.15 / 1M input` & `~$0.60 / 1M output` -> **~$0.0002 / truy vấn RAG**, tương đương **~5 VNĐ / câu hỏi RAG**).
- Trường hợp bật chế độ `local_strict_extractive` (không cắm API key): chi phí Tầng 3 = **0đ**.

---

## 2. Bảng Dự Toán Quy Mô: 350 CCU · 1.000 Học Sinh · 10.000 Học Sinh

| Hạng mục / Tháng | **350 CCU (1 trường THCS)** | **1.000 Học sinh** | **10.000 Học sinh** |
| --- | ---: | ---: | ---: |
| **Lượt học & Băng thông Static CDN** (lần đầu ~1.8 MB/HS, sau đó cache SW/LAN) | `~0.6–2 GB` (Vercel Hobby / Free hoặc LAN Relay `0đ`) | `~2–6 GB` (Vercel Hobby/Pro Free tier CDN) | `~20–60 GB` (Vercel Pro `$20/tháng` hoặc Cloudflare Pages `$0`) |
| **Edge-AI Tier 1 + Semantic Cache Tier 2 (80–85% QA)** | **0đ** | **0đ** | **0đ** |
| **Micro-Rubric + FSRS + On-Device TTS (100% tại máy)** | **0đ** | **0đ** | **0đ** |
| **Tier 3 Strict Grounded RAG (20% QA còn lại — Live LLM)** | `~1.400 lượt/tháng` ≈ **\$0.28** (~7.000đ) | `~4.000 lượt/tháng` ≈ **\$0.80** (~20.000đ) | `~40.000 lượt/tháng` ≈ **\$8.00** (~200.000đ) |
| **Tier 2 Edge KV (Upstash / Vercel KV)** | Free Tier (**\$0**) | Free Tier (**\$0**) | Pay-as-you-go (**\$0–\$5**) |
| **Telemetry Zero-PII (LAN Relay hoặc Cloudflare Worker + D1)** | **\$0** (LAN Relay / CF Free) | **\$0** (CF Free) | **\$0–\$5** (CF Workers Paid) |
| **TỔNG CHI PHÍ ƯỚC TÍNH / THÁNG (Có Live LLM RAG)** | **\$0.28 (~7.000đ)** | **\$0.80 (~20.000đ)** | **\$8–\$38 (~200k–950k VNĐ)** |
| **TỔNG CHI PHÍ / HỌC SINH / THÁNG** | **~20 VNĐ / HS** | **~20 VNĐ / HS** | **~20–95 VNĐ / HS** |
| **Chế độ Phi Lợi Nhuận 100% Offline / LAN (`local_strict_extractive`)** | **0đ** | **0đ** | **0đ** |

---

## 3. So Sánh Với Kiến Trúc Cloud-AI Truyền Thống

- Kiến trúc Cloud-AI truyền thống (gọi LLM trực tiếp cho 100% QA + Cloud TTS + server-side rubric + không cache tĩnh): ở mức **10.000 học sinh** thường tốn **\$350–\$900 / tháng**.
- Kiến trúc **Chạm Sử** giảm **> 95% chi phí vận hành** (còn **\$8–\$38 / tháng**, hoặc **0đ** ở chế độ LAN/Extractive), đồng thời chịu tải tức thì **350–500 CCU cùng lúc trong 1 tiết học** mà không nghẽn Wi-Fi trường học.
