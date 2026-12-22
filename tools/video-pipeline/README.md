# Chạm Sử — Pipeline Xuất Video POV `.mp4` Tự Động

Công cụ CLI giúp chuyển trực tiếp kịch bản góc nhìn thứ nhất (`runtimeV2.povConfig`) trong `content/compiled/lessons/<lesson-id>.json` thành file video `.mp4` chuẩn web (`H.264`, `YUV420p`, `-movflags +faststart`) đặt tại `frontend/public/assets/videos/<lesson-id>.mp4`.

## Chạy nhanh bằng 1 dòng lệnh

```bash
node tools/video-pipeline/render-pov-video.mjs --lesson bai-1-lien-xo
```

### Tùy chọn hữu ích
- `--voice "Thanh Bình"` (mặc định, giọng kể của mọi bài học) hoặc tên một giọng mẫu VieNeu-TTS khác.
- `--attach-url`: Tự động gắn `videoUrl: "./assets/videos/<lesson-id>.mp4"` vào bài học để trình phát web (`TimelinePlayer`) ưu tiên phát file `.mp4` thật.
- `--dry-run`: Xuất nhanh `voice-manifest.json` và `subtitles.srt` mà không cần chạy FFmpeg.

## Yêu cầu máy render
- **Node.js >= 20** (có sẵn trong repo).
- **FFmpeg** trong `PATH` (để chạy Ken Burns `zoompan` + ghép video `.mp4`).
- *(Tuỳ chọn)* **VieNeu-TTS** v3 Turbo (cài như CLAUDE.md, mục "Narration voice"; chỉ đường dẫn Python bằng `VIENEU_PYTHON`) để tổng hợp giọng kể tiếng Việt từng cảnh. Thiếu VieNeu thì video được dựng không có tiếng.
