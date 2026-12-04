# S8: hiệu năng Atlas, GPU yếu, chịu tải (CS-06A, CS-03, CS-04, CS-06C)

## CS-06A — ảnh Atlas cục bộ
- `scripts/atlas/photos.mjs` tải một lần bộ ảnh (Wikidata P18 → `realPhotos`/`gallery` → ảnh dẫn bài viết Wikipedia tiếng Việt), nén WebP cạnh dài ≤ 600 px, ≤ 80 KB, ghi `frontend/public/atlas/photos/<id>/<n>.webp` và `frontend/src/content/atlas/photos.json` `{ src, author, license, source }` (tác giả/giấy phép lấy từ extmetadata của Commons).
- `AtlasParts.tsx`: bỏ `useRealPhotos` (không còn gọi Wikimedia lúc chạy). `localPhotos(id)` đọc manifest; `preloadPhotos(id)` làm ấm cache khi hover/focus/link chia sẻ. Ảnh hiện kèm dòng ghi công "Ảnh: tác giả · giấy phép · nguồn". Địa danh chưa có ảnh hiện thông báo, không khung trắng.
- Test: `tests/atlas/data.test.mjs` kiểm tra mọi tệp là WebP ≤ 80 KB, có tác giả/giấy phép/nguồn; `tests/e2e/atlas.spec.js` mở Thành Cổ Loa khi chặn toàn bộ mạng ngoài origin.

## CS-03 — GPU yếu
- `frontend/src/lib/device.ts`: `classifyRenderer` (software/weak/ok/unknown), `profileFor`, `withChoice`, `degrade`; `probeDevice()` chạy một lần mỗi lần tải trang. Test `device.test.ts`.
- `prefs.ts`: mức đồ hoạ khởi đầu theo thiết bị (software/GPU yếu → thấp); lựa chọn của người dùng trong menu "Đồ hoạ" thắng và được nhớ; menu hiện dòng "Thiết bị: …".
- `silk-map.ts`: `setProfile` (pixelRatio, bóng, mật độ mô hình), `applyDensity` (giữ N đầu mỗi nhóm), `guardFrameRate` (dưới 30 FPS hai giây → hạ mật độ, rồi mức đồ hoạ, rồi mật độ; không đổi lựa chọn của người dùng; `data-quality` trên canvas). `destroy()` đã dọn geometry/material/texture/InstancedMesh.
- `ww2-diorama.html`, storytime: nhận diện software/GPU yếu → pixelRatio 1, tắt bóng, ~30 FPS.

## CS-04 — chịu tải
- `frontend/public/sw.js` + đăng ký trong `main.tsx` (chỉ bản production): shell cache-first cho tài nguyên có hash, network-first cho điều hướng, không cache API. Giảm băng thông khi cả lớp mở cùng bài.
- `backend/src/handlers.js`: `overBudget` giới hạn 1200 yêu cầu/phút mỗi IP (một lớp sau NAT), trả 429 với thông báo tiếng Việt; test trong `backend/test/handlers.test.js`.
- Bundle khởi tạo vẫn ≤ 200 KB gzip (`npm run budget`).

## CS-06C — Atlas UI
- Kéo bản đồ ghi transform GPU thẳng vào phần tử (không render React mỗi pointermove), commit state khi nhả tay; `.atlas-disc` trong `styles.css`.
- Marker chồng nhau (< 34 px) gom thành một marker nhóm có số đếm; bấm mở danh sách để chọn đúng địa danh. Test E2E đếm spot + nhóm = 17.
