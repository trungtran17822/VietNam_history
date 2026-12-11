# Hướng Dẫn Tối Ưu & Nén Asset Thực Tế (PowerShell — Phase 11)

## 1. Kết Quả Đã Nén Vật Lý Bằng `sharp` (Phase 11)

`sharp` đã được cài vào `devDependencies` ở root (không đi vào runtime bundle của `frontend/`) và chạy `node tools/content-compiler/compress-assets.mjs --apply` với bản gốc sao lưu 100% trong `.asset-backups/` (đã nằm trong `.gitignore`):

| Tệp tài nguyên | Trước (KB) | Sau (KB) | Giảm (%) | Chế độ xử lý |
| --- | ---: | ---: | ---: | --- |
| `assets/logo/Gemini_Generated_Image_a5qe89a5qe89a5qe.png` -> `.webp` | 6,261.4 | 150.0 | **-97.6%** | Chuyển sang WebP q=84/82 (max 1920px), xóa `.png` không được tham chiếu sau khi sao lưu |
| `atlas/terrain.png` | 1,056.1 | 961.1 | **-9.0%** | **Lossless PNG 100% bit-exact** (bảo toàn tuyệt đối kênh RGB độ cao/độ sâu shader) |
| `atlas/illustration-v2.webp` | 507.9 | 385.1 | **-24.2%** | Re-encode WebP q=82, giữ nguyên độ phân giải `1024×1535` sắc nét |
| `logo-icon.png` | 487.0 | 140.6 | **-71.1%** | Tối ưu PNG hợp lệ (giữ đúng đuôi `.png` theo `manifest.webmanifest`/`sw.js`) |
| `landing/media/hero.webp` | 264.3 | 189.7 | **-28.2%** | Re-encode WebP q=82 (dưới ngưỡng 250 KB) |
| `logo-full.png` | 173.7 | 50.0 | **-71.2%** | Tối ưu PNG hợp lệ (giữ đúng đuôi `.png`) |
| 5 tệp WebP nặng khác (`stakes`, `gate`, `woodblock`, `classroom-cover`, `bai-1-lien-xo`) | 906.6 | 800.2 | **-11.7%** | Re-encode WebP q=82, giữ nguyên độ phân giải gốc |

---

## 2. Chạy Lại Bộ Nén An Toàn Khi Thêm Ảnh Mới

```powershell
# Xem trước danh sách tệp vượt ngưỡng (không sửa tệp)
node tools/content-compiler/compress-assets.mjs --dry-run

# Sao lưu bản gốc sang .asset-backups/ và nén an toàn
node tools/content-compiler/compress-assets.mjs --apply
```

---

## 3. Lệnh Nén Mô Hình 3D (`.glb`/`.gltf`) & Video/Audio (Khi Bổ Sung Tài Nguyên Mới)

Hiện tại kho `frontend/public/` chưa chứa tệp `.glb`/`.gltf` hay `.mp4`/`.webm` (toàn bộ 3D dựng bằng Three.js procedural & câu chuyện POV chạy JSON-to-Media). Khi đội đồ họa bổ sung mô hình 3D hoặc âm thanh TTS thu sẵn, dùng các lệnh chuẩn sau (máy hiện chưa cài sẵn `gltf-transform` / `ffmpeg`):

```powershell
# Nén mô hình 3D GLB/GLTF với Draco + texture WebP (mục tiêu <= 1.5 MB/tệp)
npx @gltf-transform/cli optimize "frontend\public\models\ten-mo-hinh.glb" "frontend\public\models\ten-mo-hinh.glb" --compress draco --texture-compress webp

# Nén video minh họa MP4 nếu bắt buộc dùng video (mục tiêu <= 2 MB)
ffmpeg -y -i "raw_clip.mp4" -c:v libx264 -crf 28 -preset medium -movflags +faststart -an "frontend\public\media\clip.mp4"

# Nén giọng đọc TTS theo phân cảnh POV sang OPUS 24kbps (~180 KB/phút)
ffmpeg -y -i "raw_bai-1-lien-xo_sec-1.wav" -c:a libopus -b:a 24k -vbr on -application voip "frontend\public\audio\tts\bai-1-lien-xo\sec-1.opus"

# Kiểm định toàn bộ ngân sách & tái sinh SHA-256 sau khi thêm tài nguyên
npm run verify:all
```
