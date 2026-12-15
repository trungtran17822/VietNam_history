# Đóng Gói Chạm Sử LAN Relay Thành 1 File `.exe` Độc Lập (Node.js SEA)

Hướng dẫn ngắn gọn cho đội Dev đóng gói `tools/lan-relay/server.mjs` thành 1 tệp thực thi Windows duy nhất (`Cham-Su-LAN-Relay.exe`) bằng **Node.js Single Executable Application (SEA)** (Node `>= 20.19`, không cần cài Node.js trên máy giáo viên).

---

## 1. Điều kiện tiên quyết

- Node.js `>= 20.19` (khuyến nghị Node 22 LTS trên Windows x64).
- Đã build sẵn gói tĩnh học liệu:
  ```powershell
  npm run build
  ```
- Cài công cụ nhúng blob (`postject`) khi đóng gói:
  ```powershell
  npm install --no-save postject esbuild
  ```

---

## 2. Gom `server.mjs` + `qr.mjs` + `api/qa-rag.mjs` thành 1 tệp CJS duy nhất

Node SEA yêu cầu điểm vào dạng CommonJS đơn tệp:

```powershell
npx esbuild tools/lan-relay/server.mjs `
  --bundle `
  --platform=node `
  --format=cjs `
  --target=node20 `
  --outfile=tools/lan-relay/dist-sea/relay-bundle.cjs
```

*(Lưu ý: khi phân phối, đặt thư mục `frontend/dist/` và `content/compiled/` cạnh `Cham-Su-LAN-Relay.exe`, hoặc nhúng dạng `assets` trong `sea-config.json` nếu muốn 1 file duy nhất).*

---

## 3. Tạo cấu hình `tools/lan-relay/dist-sea/sea-config.json`

```json
{
  "main": "tools/lan-relay/dist-sea/relay-bundle.cjs",
  "output": "tools/lan-relay/dist-sea/sea-prep.blob",
  "disableExperimentalSEAWarning": true,
  "useSnapshot": false,
  "useCodeCache": true
}
```

Sinh blob SEA:

```powershell
node --experimental-sea-config tools/lan-relay/dist-sea/sea-config.json
```

---

## 4. Sao chép binary `node.exe`, gỡ chữ ký gốc & nhúng blob bằng `postject`

```powershell
# 1. Sao chép node.exe hiện tại làm khung thực thi
node -e "require('node:fs').copyFileSync(process.execPath, 'tools/lan-relay/dist-sea/Cham-Su-LAN-Relay.exe')"

# 2. (Tùy chọn nếu bật Windows SmartScreen / signtool) Gỡ chữ ký cũ của node.exe
# signtool remove /s tools\lan-relay\dist-sea\Cham-Su-LAN-Relay.exe

# 3. Nhúng sea-prep.blob vào file .exe
npx postject tools/lan-relay/dist-sea/Cham-Su-LAN-Relay.exe NODE_SEA_BLOB tools/lan-relay/dist-sea/sea-prep.blob `
  --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2
```

---

## 5. Kiểm thử nhanh gói `.exe`

```powershell
.\tools\lan-relay\dist-sea\Cham-Su-LAN-Relay.exe --port=4173
```

Mở trình duyệt tới:
- `http://localhost:4173/teacher-qr` — chiếu mã QR lên bảng để học sinh quét.
- `http://localhost:4173/classroom.html` — giao diện lớp học & Teacher Co-Pilot.

*(Để dùng chế độ HTTPS LAN hỗ trợ đầy đủ Service Worker PWA trên iOS/Android, cấp chứng chỉ `mkcert` rồi chạy: `Cham-Su-LAN-Relay.exe --port=4173 --https --cert=lan-cert.pem --key=lan-key.pem`.)*
