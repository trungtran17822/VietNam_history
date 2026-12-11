# Local Classroom LAN Relay (Zero-PII) — Chạm Sử

Máy chủ nội bộ gọn nhẹ (`Node.js` thuần, **0 dependency ngoài**) dành cho giáo viên chạy trực tiếp trên laptop tại phòng học không có Internet hoặc Wi-Fi yếu, phục vụ 40–350 máy học sinh truy cập đồng thời qua mạng LAN.

## 1. Khởi chạy 1-Click cho Giáo viên (Windows)

- Nháy đúp trực tiếp tệp `tools/lan-relay/Mo-Lop-Hoc-Cham-Su.bat`.
- Script tự kiểm tra Node.js, tự build `frontend/dist` nếu chưa có, khởi chạy LAN Relay tại cổng `4173` và tự mở trình duyệt tới:
  - Trang chiếu mã QR vào lớp: `http://localhost:4173/teacher-qr`
  - Giao diện lớp học: `http://localhost:4173/classroom.html`

## 2. Khởi chạy bằng dòng lệnh

```bash
# Bước 1: Build gói tĩnh frontend (chỉ cần chạy 1 lần trước giờ học)
npm run build

# Bước 2: Chạy LAN Relay HTTP (mặc định cổng 4173, nén Brotli/Gzip + RAM Cache)
node tools/lan-relay/server.mjs --port=4173

# Hoặc chạy HTTPS LAN (tương thích chứng chỉ mkcert để bật full PWA Service Worker trên điện thoại)
node tools/lan-relay/server.mjs --port=4173 --https --cert=./lan-cert.pem --key=./lan-key.pem
```

Học sinh trong cùng mạng Wi-Fi / LAN quét mã QR tại `/teacher-qr` hoặc truy cập địa chỉ LAN hiển thị trong terminal (ví dụ `http://192.168.1.15:4173`).

## 3. Endpoints chính

| Method & Path | Mô tả |
| --- | --- |
| `GET /teacher-qr` | Trang chiếu bảng `#0A2920` hiển thị **mã QR SVG tự sinh 100% offline** (`qr.mjs`) trỏ thẳng tới IP LAN kèm bộ đếm số máy học sinh kết nối tự cập nhật từ `/relay-status`. |
| `GET /` · `/classroom.html` · `/assets/*` | Phục vụ `frontend/dist/` với nén `br`/`gzip` tự động + RAM Cache (giảm 65–75% băng thông Wi-Fi) và `Cache-Control` tối ưu. |
| `GET /compiled/*` · `/content/compiled/*` | Phục vụ trực tiếp gói bài học, Atlas, Rubric, `semantic-index.json` và `manifest-checksums.json` để máy học sinh kiểm SHA-256 (tự động dùng Pure-JS SHA-256 + IndexedDB trên HTTP LAN). |
| `GET /relay-status` | Trả JSON thống kê ẩn danh số máy học sinh đang kết nối, trạng thái nén, danh sách mã lớp đang hoạt động và tổng lượt telemetry. |
| `POST /api/telemetry/batch` | Tiếp nhận lô dữ liệu `ClassAttemptTelemetrySchema` (**Zero-PII**: chỉ chấp nhận đúng 6 trường `classCode`, `anonymousSessionHash`, `nodeId`, `isCorrect`, `latencyMs`, `timestamp`; từ chối HTTP 400 nếu có bất kỳ trường PII nào). Lưu bộ nhớ và đồng bộ snapshot JSON an toàn vào `tools/lan-relay/.data/telemetry-snapshot.json`. |
| `GET /api/teacher/weakness-summary?classCode=9A1` | Tổng hợp realtime **Top 3 nút kiến thức** cả lớp đang hổng nhiều nhất theo tỉ lệ sai và thời gian trả lời trung bình. |
| `POST /api/qa-rag` | Cổng hỏi đáp Phễu 3 tầng (Guardrail + Verified Semantic Cache + Strict Grounded RAG) chạy nội bộ qua LAN. |

## 4. Đóng gói `.exe` độc lập

Xem hướng dẫn Node.js Single Executable Application (SEA) tại [PACKAGING_EXE.md](./PACKAGING_EXE.md).

## 5. Cam kết Zero-PII

- Không lưu tên học sinh, email, số điện thoại hay địa chỉ IP.
- Chỉ xử lý mã băm phiên ẩn danh (`anonymousSessionHash`) và mã lớp (`classCode`).
