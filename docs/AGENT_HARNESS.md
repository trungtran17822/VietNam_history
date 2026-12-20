# Agent harness: trợ lý giảng dạy (Chạm Sử Bot)

Trợ lý trả lời bằng **streaming thật** từ OpenAI, qua Worker của dự án. Khi dịch vụ AI tắt hoặc lỗi, giao diện tự rơi về bộ luật chạy trên máy (`frontend/src/lib/copilot-agent.ts`), nên bài học không bao giờ phụ thuộc vào AI.

## Luồng

```
trình duyệt ── POST /api/agent/chat ──► Worker (backend/src/agent.js) ──► OpenAI Chat Completions (stream)
   ▲  SSE: delta / action / done / error          │ giữ khóa, lời nhắc hệ thống, giới hạn, danh sách hành động hợp lệ
   └──────────────────────────────────────────────┘
```

- **Khóa OpenAI chỉ ở máy chủ** (Worker secret `OPENAI_API_KEY`). Không có trong bundle frontend, git, tài liệu hay log.
- Model mặc định `gpt-4.1-mini` (rẻ, không "suy luận" nên chữ đầu về sau ~1 s, tiếng Việt tốt). Đổi bằng biến `OPENAI_MODEL`.
- Trình duyệt chỉ thấy bốn loại sự kiện: `delta {t}`, `action {kind, to|lessonId|topicId, label}`, `done {model, promptVersion, usage}`, `error {message}`. Lỗi trước khi stream là JSON + mã HTTP (503 `agent_unavailable`, 429 `agent_busy`/`rate_limited`, 413, 400, 502). Lời lỗi của nhà cung cấp không bao giờ được chuyển tiếp.
- **Hành động** (mở trang, mở bài, mở mục hướng dẫn) là dòng `[[trang|/atlas|Mở Atlas]]` ở cuối câu trả lời. Worker lọc chúng khỏi dòng chữ và chỉ chấp nhận đích có trong ngữ cảnh trình duyệt gửi lên (trang trong danh sách trắng, id bài và id mục hướng dẫn có thật), tối đa 2.
- Chống chèn lệnh: ngữ cảnh nằm trong `<ngu_canh>…</ngu_canh>` như dữ liệu, thẻ giả bị loại; `store:false`; thân yêu cầu ≤ 16 KB, ≤ 10 tin × 600 ký tự, đầu ra ≤ 600 token; giới hạn 20 yêu cầu/phút và 400/ngày cho mỗi địa chỉ (trong bộ nhớ Worker, đặt lại khi deploy).
- Trải nghiệm phía giao diện: `lib/sse.ts` (đọc SSE), `lib/stream-pacer.ts` (bong bóng "Em đang soạn câu trả lời…" hiện ít nhất 0,7 s, rồi chữ hiện như đang gõ ~45 ký tự/giây, ngừng nhẹ sau dấu câu; chỉ tăng tốc vừa phải khi chữ dồn quá ~4 s đọc; nút **Hiện hết** để xem ngay; giảm chuyển động thì hiện ngay), `lib/agent-client.ts` (gọi, hủy, thời gian chờ, nhớ trạng thái tắt 10 phút), nút **Dừng**, `GET /api/agent/health` để tiêu đề nói đúng chế độ đang chạy.

## Trả lời câu hỏi lịch sử (có nguồn từ bài học)

Có hai đường, và popup ghi nhãn nhỏ dưới mỗi câu trả lời cho biết đường nào đã trả lời (**AI**, **Tra cứu bài học (ngoại tuyến)** hoặc **Hướng dẫn trên máy (ngoại tuyến)**):

- **AI bật**: trình duyệt tra chỉ mục ngữ nghĩa trên máy (`content/compiled/semantic-index.json`, qua `lib/assistant-lookup.ts`, nạp lười) và gửi kèm tối đa 4 đoạn trích (≤ 300 ký tự, có id bài/địa danh) trong `context.grounding`. Worker kiểm tra, cắt, loại thẻ giả (`defang`) và đặt chúng trong khối `<ngu_canh>` dưới mục "TƯ LIỆU TRONG BÀI HỌC". Lời nhắc buộc trả lời đúng câu hỏi, dựa vào tư liệu, nêu tên bài, và nói thật khi bài học không có.
- **AI tắt hoặc lỗi**: `lib/assistant-router.ts` (`answerOffline`) phân loại câu hỏi. Câu hỏi dùng ứng dụng giữ bộ luật `copilot-agent.ts`; câu hỏi lịch sử đi qua rào chắn của `packages/qa-gateway` (chủ quyền, ngoài chương trình), bộ nhớ đệm FAQ đã duyệt rồi chỉ mục. Kết quả chỉ được dùng khi các từ khóa của câu hỏi (tên người, địa danh, năm) thật sự có trong đoạn trích; nếu không, trợ lý nói rõ là chưa thấy trong các bài học và gợi ý bài liên quan thay vì trả lời lạc đề.

## Cài đặt

Máy phát triển: tạo `backend/.dev.vars` (đã nằm trong `.gitignore`):

```
OPENAI_API_KEY=sk-...
# OPENAI_MODEL=gpt-4.1-mini
```

`npm run dev:backend` in "teacher assistant ON/OFF". Đặt `OPENAI_API_KEY=` (rỗng) trong môi trường để tắt (E2E làm vậy để luôn chạy offline).

Triển khai (cần `wrangler login` bằng tài khoản Cloudflare của dự án):

```bash
cd backend
npx wrangler@3 secret put OPENAI_API_KEY --env staging
npx wrangler@3 secret put OPENAI_API_KEY --env production
```

Chi phí: nên đặt **giới hạn chi tiêu hằng tháng** cho project OpenAI này (Settings → Limits). Worker chỉ chặn theo địa chỉ, không phải ngân sách tổng.

## Harness kiểm thử

`tests/agent/cases.mjs` là bộ ca vàng (chủ quyền Hoàng Sa/Trường Sa, hành động đúng, không bịa đích, chống chèn lệnh, ngoài phạm vi, giọng điệu). `scripts/agent/eval.mjs` chạy chúng qua đúng mã backend:

| Lệnh | Việc |
| --- | --- |
| `npm run agent:eval` | Offline, model giả (`tests/agent/fake-openai.mjs`). Kiểm tra lời nhắc, bộ lọc dấu hiệu, danh sách hành động, SSE. Nằm trong `npm run test:unit` nên chạy ở CI. |
| `npm run agent:eval:live` | Gọi OpenAI thật bằng khóa trong `backend/.dev.vars`, in câu trả lời, đo thời gian tới chữ đầu tiên (ngưỡng 4 s) và token đã dùng. Chạy tay trước khi đổi model hoặc lời nhắc. |

Ca có `request.context.grounding` kiểm tra thêm phần tư liệu trong lời nhắc (`promptMustInclude`, `promptMustExclude`, `promptMaxContextTags`). Thêm ca mới vào `cases.mjs` khi gặp một câu trả lời sai ngoài thực tế. Mỗi lần sửa lời nhắc (`buildSystemPrompt`) hãy tăng `AGENT.promptVersion` trong `backend/src/agent.js`; phiên bản đi kèm sự kiện `done`.

Kiểm thử đơn vị: `backend/test/agent.test.js` (proxy, lọc dấu hiệu, giới hạn, lỗi), `frontend/src/lib/{sse,stream-pacer,agent-client}.test.ts`; E2E `tests/e2e/teacher-ui.spec.js`, `tests/e2e/assistant-streaming.spec.js`.

## Quy tắc giữ nguyên

- Không đưa khóa vào mã nguồn, ví dụ, log hay PR. Không đưa thông tin cá nhân của học sinh vào câu hỏi (giao diện đã nhắc).
- Lời nhắc phải luôn nêu đúng "Quần đảo Hoàng Sa (TP. Đà Nẵng)" và "Quần đảo Trường Sa (Tỉnh Khánh Hòa)" là của Việt Nam (harness kiểm tra).
- Nhãn "Nội dung minh họa, chưa được chuyên gia duyệt" giữ nguyên; trợ lý nhắc đối chiếu sách giáo khoa khi nêu kiến thức lịch sử.
