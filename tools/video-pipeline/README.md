# Chạm Sử — Pipeline Xuất Video POV `.mp4` Tự Động

Công cụ CLI giúp chuyển trực tiếp kịch bản góc nhìn thứ nhất (`runtimeV2.povConfig`) trong `content/compiled/lessons/<lesson-id>.json` thành file video `.mp4` chuẩn web (`H.264`, `YUV420p`, `-movflags +faststart`) đặt tại `frontend/public/assets/videos/<lesson-id>.mp4`.

## Chạy nhanh bằng 1 dòng lệnh

```bash
node tools/video-pipeline/render-pov-video.mjs --lesson bai-1-lien-xo
```

### Tùy chọn hữu ích
- `--voice vi-VN-NamMinhNeural` (mặc định) hoặc `--voice vi-VN-HoaiMyNeural` (nếu đã cài `pip install edge-tts`).
- `--attach-url`: Tự động gắn `videoUrl: "./assets/videos/<lesson-id>.mp4"` vào bài học để trình phát web (`TimelinePlayer`) ưu tiên phát file `.mp4` thật.
- `--dry-run`: Xuất nhanh `voice-manifest.json` (dùng cho `edge-tts` / Vbee / FPT.AI) và `subtitles.srt` mà không cần chạy FFmpeg.

## Yêu cầu máy render
- **Node.js >= 20** (có sẵn trong repo).
- **FFmpeg** trong `PATH` (để chạy Ken Burns `zoompan` + ghép video `.mp4`).
- *(Tuỳ chọn)* **edge-tts** (`pip install edge-tts`) để tổng hợp giọng kể tiếng Việt tự động từng cảnh.
