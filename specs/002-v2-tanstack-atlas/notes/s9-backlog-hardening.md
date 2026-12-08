# S9: hoàn thiện backlog — bug, kiểm duyệt, sa bàn, dữ liệu Atlas, nút tạo bài (CS-00, CS-02, CS-05, CS-06B, CS-10)

Nhánh `Dat/feature/backlog-hardening`, dựa trên `Dat/feature/perf-atlas-cache` (S8).

## CS-00 — lỗi runtime `origX` và các điểm null khác
- `IllustrationAtlas.tsx`: `onPointerMove` đọc `dragRef.current` **một lần** vào biến cục bộ (`const drag = dragRef.current`), không còn `dragRef.current!` hai lần — một `pointermove` đến sau `pointerup`/`pointercancel` (hoặc sau khi mở địa danh) không còn đọc `origX` trên `null`.
- `AtlasView.tsx` (3D, đang tạm dừng): không dựng scene trên mount `null`; observer insets kiểm tra đủ ba phần tử trước khi quan sát.
- `timeline.ts`: `sceneDuration(sections)` — bài không có giai đoạn (bài trống, hoặc xoá hết giai đoạn) dùng 12 giây thay vì 36 giây trên sa bàn rỗng; `silk-map.ts` chia cho `Math.max(1, durationSeconds)`.
- Đã quét: mọi vòng `requestAnimationFrame`/`setTimeout` trong `src/` đều có cleanup (`silk-map.ts`, `atlas/scene.ts`, `landing/journey.tsx`, `IllustrationAtlas.tsx`).

## CS-02 — Verification Gate
- `frontend/src/lib/verification.ts` (thuần, test `verification.test.ts`): `verificationFindings(lesson, { requireSources, strictYears })`, `canPublish`.
  - Mỗi giai đoạn phải có nguồn (`source.book`); liên kết nguồn phải HTTPS.
  - Trích dẫn để trống phải ghi chú "Cần bổ sung trích dẫn nguyên văn" (không để trống im lặng).
  - Năm/ngày trong nội dung phải có trong chính nguồn của bài (`ungroundedYears`; dải "1918–1945" và ngày "13-3-1954" kiểm tra cả nguyên cụm lẫn từng phần). Bài nháp từ tư liệu kiểm tra **chặt** (chặn phát hành); bài có sẵn chỉ **cảnh báo** (trích dẫn ngắn không chứa hết năm mà lời dẫn diễn giải).
  - Tên chủ quyền Hoàng Sa, Trường Sa phải viết đúng (khớp theo ranh giới từ, "thị trường sau" không bị bắt nhầm).
- `Editor.tsx`: bảng "Kiểm duyệt nội dung" (`#verification-gate`) liệt kê lỗi/cảnh báo; `requestPublish` và nút xác nhận phát hành bị chặn khi còn lỗi.
- `intake.ts`: nội dung giáo viên cung cấp được lưu vào `source.note` để cổng kiểm duyệt đối chiếu đủ năm.

## CS-05 — sa bàn 3D
- `scene/normal.ts` (thuần, test `normal.test.ts`): `sobelNormals`, `sampleHeight` — normal map từ chính trường cao độ (thay bump nhiễu ngẫu nhiên).
- `look.ts`: `buildNormalMap` (canvas 256×198, Sobel) thay `bumpMap`; `buildEnvironment` (RoomEnvironment + PMREM, `scene.environmentIntensity = 0.55`) cho kim loại/đồng/sơn mài có phản xạ mềm; `buildBridges` (ván gỗ + hai lan can, nằm ngang mặt cầu).
- `plan.ts`: `bridgesOf(scene)` tìm điểm tuyến cắt sông (bỏ trùng trong 10 đơn vị), `BRIDGE_DECK = 0.55`; `grass` thêm vào `ModelKind`, rải 120 khóm trên bàn premodern/vietnam (không trên tuyến, không dưới nước, không dưới nhà).
- `kit.ts`: mô hình `grass` (ba lá tỏa từ một gốc).
- `silk-map.ts`: `deck(x, z)` — đơn vị trên cầu đi ngang mặt cầu thay vì lún xuống lòng sông đã đào; `grass` lớn theo khoảng cách camera.
- `Player.tsx`: toàn màn hình sa bàn (phím F hoặc nút `#btn-fullscreen-<prefix>`), `.player-frame.is-fullscreen` trong `styles.css`.
- Test: `plan.test.ts` thêm "grass chỉ trên bàn premodern/vietnam, ngoài tuyến và nước" và "cầu nằm trong lòng sông, Rạch Gầm/Mông Nguyên có cầu".

## CS-06B — Atlas ~120 địa danh
- `scripts/atlas/add-landmarks.mjs`: thêm 56 địa danh viết tay (tên, loại, thời kỳ, mô tả) → **127 địa danh, phủ đủ 34 đơn vị tỉnh/thành**. Toạ độ từ Wikidata P625 (hoặc Nominatim cho nơi Wikidata thiếu), `provinceId` từ topo, nguồn Wikidata + Wikipedia tiếng Việt, `verifiedImage: false` (ảnh chưa được người duyệt).
- Mỗi mô tả đã đối chiếu Wikipedia tiếng Việt (sửa các điểm sai: Chùa Keo nay thuộc Hưng Yên, Chùa Hương Tích thờ Quan Âm, Đèo Ôn Quý Hồ ở Lào Cai–Lai Châu, Văn Thánh Miếu Vĩnh Long là một trong ba văn miếu Nam Bộ…).
- `tests/atlas/data.test.mjs`: ≥ 120 địa danh, mọi đơn vị có ít nhất một địa danh; `places.test.ts` cập nhật số lượng.
- `scripts/atlas/photos.mjs` chạy lại để tải ảnh cho các địa danh mới (ảnh cục bộ WebP, cùng chuẩn S8).

## CS-10 — nút tạo bài giảng
- `routes/teacher.tsx`: một nút chính "Tạo bài giảng mới" (`#btn-create-lesson`); các cách khác ("Tạo bài nháp từ tư liệu", "Bài giảng trống") gom vào menu `CreateMenu` sau nút `#btn-open-content-intake` (`aria-haspopup="menu"`).
- `tests/e2e/offline-intake.spec.js` mở menu rồi chọn mục; `frontend/README.md` cập nhật nhãn.

## Kiểm tra
- `npm run check` OK; `npm run test:unit` 153 test; `npm run atlas:test` 30 test; `npm run build` OK; `npm run budget` 110,8 KB gzip (ngân sách 200 KB).
- E2E: atlas, authoring, intake, sand-table, lesson-flow, lesson-dbp, lesson-timeline, layout, landing, class-session — desktop + điện thoại 360.
