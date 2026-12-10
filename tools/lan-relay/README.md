# Local Classroom LAN Relay (Zero-PII) — Chạm Sử

Máy chủ nội bộ gọn nhẹ (`Node.js` thuần, **0 dependency ngoài**) dành cho giáo viên chạy trực tiếp trên laptop tại phòng học không có Internet hoặc Wi-Fi yếu, phục vụ 40–350 máy học sinh truy cập đồng thời qua mạng LAN.

## 1. Khởi chạy

```bash
# Bước 1: Build gói tĩnh frontend (chỉ cần chạy 1 lần trước giờ học)
npm run build

# Bước 2: Chạy LAN Relay (mặc định cổng 4173, lắng nghe toàn mạng LAN 0.0.0.0)
node tools/lan-relay/server.mjs --port=4173
```

Học sinh trong cùng mạng Wi-Fi / LAN truy cập địa chỉ LAN hiển thị trong terminal (ví dụ `http://192.168.1.15:4173/classroom.html`).

## 2. Endpoints chính

| Method & Path | Mô tả |
| --- | --- |
| `GET /` · `/classroom.html` · `/assets/*` | Phục vụ `frontend/dist/` với `Cache-Control` tối ưu (`immutable` cho chunk băm, `no-cache` cho HTML). |
| `GET /compiled/*` · `/content/compiled/*` | Phục vụ trực tiếp gói bài học, Atlas, Rubric và `manifest-checksums.json` để máy học sinh kiểm SHA-256. |
| `GET /relay-status` | Trả JSON thống kê ẩn danh số máy học sinh đang kết nối, danh sách mã lớp đang hoạt động và tổng lượt telemetry. |
| `POST /api/telemetry/batch` | Tiếp nhận lô dữ liệu `ClassAttemptTelemetrySchema` (**Zero-PII**: chỉ chấp nhận đúng 6 trường `classCode`, `anonymousSessionHash`, `nodeId`, `isCorrect`, `latencyMs`, `timestamp`; từ chối HTTP 400 nếu có bất kỳ trường PII nào). Lưu bộ nhớ và đồng bộ snapshot JSON an toàn vào `tools/lan-relay/.data/telemetry-snapshot.json`. |
| `GET /api/teacher/weakness-summary?classCode=9A1-2026` | Tổng hợp realtime **Top 3 nút kiến thức** cả lớp đang hổng nhiều nhất theo tỉ lệ sai và thời gian trả lời trung bình. |

## 3. Cam kết Zero-PII

- Không lưu tên học sinh, email, số điện thoại hay địa chỉ IP.
- Chỉ xử lý mã băm phiên ẩn danh (`anonymousSessionHash`) và mã lớp (`classCode`).
