# Hướng Dẫn Tối Ưu & Nén Asset Thực Tế (PowerShell)

Kết quả kiểm tra bằng `node tools/content-compiler/compress-assets.mjs --dry-run` cho thấy máy local hiện chưa cài sẵn 3 CLI nén (`gltf-transform`, `sharp`, `ffmpeg`), và phát hiện **6/295 tệp** trong `frontend/public/` vượt ngưỡng ngân sách dung lượng.

## 1. Cách chạy nén an toàn (tự sao lưu `.asset-backups/`)

```powershell
# Bước 1: Cài sharp cục bộ (hoặc dùng npx sharp-cli)
npm install --no-save sharp

# Bước 2: Chạy áp dụng nén tự động (tự copy bản gốc sang .asset-backups/ đã gitignore)
node tools/content-compiler/compress-assets.mjs --apply
```

## 2. Lệnh PowerShell nén từng tệp vượt trần

| Tệp hiện tại | Hiện tại (KB) | Mục tiêu (KB) | Lệnh PowerShell |
| --- | ---: | ---: | --- |
| `frontend/public/assets/logo/Gemini_Generated_Image_a5qe89a5qe89a5qe.png` | 6,261.4 | 150 | `npx sharp-cli -i "frontend\public\assets\logo\Gemini_Generated_Image_a5qe89a5qe89a5qe.png" -o "frontend\public\assets\logo\Gemini_Generated_Image_a5qe89a5qe89a5qe.webp" --format webp --quality 80` |
| `frontend/public/atlas/terrain.png` | 1,056.1 | 150 | `npx sharp-cli -i "frontend\public\atlas\terrain.png" -o "frontend\public\atlas\terrain.webp" --format webp --quality 80` |
| `frontend/public/atlas/illustration-v2.webp` | 507.9 | 250 | `npx sharp-cli -i "frontend\public\atlas\illustration-v2.webp" -o "frontend\public\atlas\illustration-v2.webp" --format webp --quality 76 --resize 1600` |
| `frontend/public/logo-icon.png` | 487.0 | 150 | `npx sharp-cli -i "frontend\public\logo-icon.png" -o "frontend\public\logo-icon.webp" --format webp --quality 80` |
| `frontend/public/landing/media/hero.webp` | 264.3 | 250 | `npx sharp-cli -i "frontend\public\landing\media\hero.webp" -o "frontend\public\landing\media\hero.webp" --format webp --quality 76 --resize 1600` |
| `frontend/public/logo-full.png` | 173.7 | 150 | `npx sharp-cli -i "frontend\public\logo-full.png" -o "frontend\public\logo-full.webp" --format webp --quality 80` |

## 3. Lệnh nén Audio TTS sang OPUS 24kbps (khi bổ sung giọng đọc thu sẵn)

```powershell
# Ví dụ nén 1 phân cảnh POV sang OPUS 24kbps (~180 KB/phút)
ffmpeg -y -i "raw_bai-1-lien-xo_sec-1.wav" -c:a libopus -b:a 24k -vbr on -application voip "frontend\public\audio\tts\bai-1-lien-xo\sec-1.opus"

# Cập nhật lại manifest & SHA-256 sau khi thêm audio
npm run verify:all
```
