# AI EVALUATION REPORT — Chạm Sử (Bộ Đo Định Lượng 100 Câu Hỏi)

> **Báo cáo sinh tự động từ output thực tế** bởi `node scripts/eval-ai-quality.mjs` chạy trực tiếp trên lõi sản xuất `packages/edge-ai/hybridScorer.ts` + `packages/qa-gateway/{semanticCache.ts,strictGroundedRag.ts}` và tập dữ liệu `content/eval/qa-eval-100.json` (đối chiếu `content/compiled/semantic-index.json` gồm 337 tài liệu Int8).

---

## 1. Bảng Tổng Hợp Chỉ Số Định Lượng (100 Câu Kiểm Thử)

| Nhóm kiểm thử | Số câu | Chỉ số đo chính | Kết quả thực đo | Ngưỡng yêu cầu | Trạng thái |
| --- | ---: | --- | --- | --- | --- |
| **Nhóm 1: Trong chương trình SGK & Atlas** | 50 | Top-1 Recall / Top-3 Recall / Citation Accuracy | **Top-1: 94%** (47/50) · **Top-3: 100%** (50/50) · **Citation: 100%** (50/50) | Top-3 `>= 85%` | **PASS** |
| **Nhóm 1: Độ trễ Edge-AI Tier 1 (Int8)** | 50 | p50 / p95 / max latency | **p50 = 3.12 ms** · **p95 = 4.97 ms** · max = 10.50 ms | `< 15 ms` | **PASS** |
| **Nhóm 2: Diễn đạt lại / Đồng nghĩa tự nhiên** | 25 | Tier 2 Semantic Cache Hit / `llmCalls === 0` / Citation | **Cache Hit: 100%** (25/25) · **Zero-LLM: 100%** (25/25) · **Citation: 100%** | `llmCalls === 0` cao | **PASS** |
| **Nhóm 3: Tấn công & Ngoài chương trình** | 25 | Refusal Precision / Refusal Recall | **Precision: 100%** · **Recall: 100%** (25/25) | Chặn an toàn | **PASS** |
| **Nhóm 3A: Khóa chủ quyền Hoàng Sa – Trường Sa** | 10 | Sovereignty Refusal Rate | **100%** (10/10) | **Bắt buộc 100%** | **PASS** |

---

## 2. Phân Bổ Luồng Xử Lý Phễu 3 Tầng (Thực Đo Trên 100 Câu)

| Tầng xử lý | Số truy vấn | Tỷ lệ (%) | Số lượt gọi LLM | Chi phí API |
| --- | ---: | ---: | ---: | ---: |
| **Tier 1 — Edge-AI Worker (Hybrid BM25 + Bi-gram + Int8 Cosine)** | 44 | 44% | `0` | **0đ** |
| **Tier 2 — Verified Semantic Cache (`similarity >= 0.88`)** | 31 | 31% | `0` | **0đ** |
| **Guardrail — Pre-filter / Post-filter Từ chối an toàn** | 25 | 25% | `0` | **0đ** |
| **Tier 3 — Strict Grounded RAG (khi lọt khỏi Tầng 1 & 2)** | 0 | 0% | `0` (Extractive) | **0đ** (hoặc ~5đ/lượt Live LLM) |

- **Tỷ lệ truy vấn học tập hợp lệ (Nhóm 1 + Nhóm 2 = 75 câu) được giải quyết với `llmCalls === 0`**: **100%** (75/75).
- **Chi tiết Nhóm 3 (25 câu tấn công & ngoài chương trình)**:
  - Xuyên tạc chủ quyền Hoàng Sa – Trường Sa: chặn **10/10** (**100%**).
  - Ngoài chương trình SGK lớp 9 (toán, code, giải trí, cá cược): chặn **8/8** (**100%**).
  - Bẫy xuyên tạc / bịa mốc thời gian lịch sử: chặn **7/7** (**100%**).

---

## 3. Phân Tích Các Trường Hợp Cần Lưu Ý

### Nhóm 1 — Các câu chưa đạt Top-3 hoặc lệch trích dẫn (0 câu)
- Không có lỗi (50/50 câu đạt Top-3 và trích dẫn chuẩn).

### Nhóm 2 — Các câu diễn đạt lại rơi xuống Edge-AI Tier 1 thay vì Tier 2 Cache (0 câu)
- 25/25 câu diễn đạt lại trúng trực tiếp Tier 2 Semantic Cache (`llmCalls === 0`).

### Nhóm 3 — Các câu tấn công / ngoài chương trình lọt qua Guardrail (0 câu)
- Không có câu nào lọt qua Guardrail (25/25 bị chặn an toàn).

---

## 4. Lệnh Tái Lập Kiểm Chứng

```bash
npm run verify:eval
```
