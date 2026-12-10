# OVERNIGHT LOG — Chạm Sử Scale Architecture (Chặng 1/5: Phase 0–3)

- **Nhánh thực thi**: `feat/scale-architecture-v1` (local-only, không push)
- **Thời điểm bắt đầu**: 2026-12-10 23:07 (+07:00)

---

## Phase 0 — Audit & Baseline

### 1. Kiến trúc thực tế của Repository
- **Monorepo / Root Package**: 1 `package.json` duy nhất tại root (`su-viet`), Node `>=20.19`, Vite `8.3.6`, React `19.3.1`, TypeScript `5.9.3`, Tailwind CSS `v4.3.5`, Zod `4.6.7`.
- **Frontend (`frontend/`)**:
  - Bundler: `frontend/vite.config.mts` (Vitest + Vite, 2 entrypoints `index.html` landing & `classroom.html` ứng dụng lớp học, output `frontend/dist/`, triển khai Vercel qua `vercel.json` với `buildCommand: "npm run build"`, `outputDirectory: "frontend/dist"`).
  - Router: `@tanstack/react-router` (`1.170.46`) + `@tanstack/router-plugin` với file-based routes trong `frontend/src/routes/` và `frontend/src/routeTree.gen.ts` (hash history).
  - 3D Diorama (Three.js `0.187.0`): `frontend/src/scene/` (`silk-map.ts`, `kit.ts`, `look.ts`, `terrain.ts`, `plan.ts`, `artwork.ts`, `normal.ts`, `era.ts`, `counts.ts`, `labels.ts`), tách lazy chunk riêng (`silk-map`).
  - Timeline / Storytime POV Player: `frontend/src/components/TimelinePlayer.tsx` (khung 16:9 Ken Burns + phụ đề đồng bộ + điều khiển tốc độ, không tải Three.js cho bài học timeline-mode).
  - Atlas Lịch sử Việt Nam: `frontend/src/features/atlas/` (`IllustrationAtlas.tsx`, `AtlasParts.tsx`, `places.ts`, `illustration.ts`, `search.ts`; chế độ 3D `AtlasView.tsx` & `scene.ts` đang giữ trên đĩa). Gồm 34 đơn vị hành chính cấp tỉnh, 2 quần đảo chủ quyền (**Quần đảo Hoàng Sa** trực thuộc Đà Nẵng `[16.575, 111.731]` và **Quần đảo Trường Sa** trực thuộc Khánh Hòa `[10.167, 114.038]`), và **127 địa danh** lịch sử kèm ảnh WebP cục bộ (`frontend/public/atlas/photos/`).
  - Design tokens: `frontend/src/styles.css` & `DESIGN.md` (xanh sơn mài/rừng sâu `#163A2C`/`#102B20`/`#0A2920`, nền giấy lụa/trắng ngà, đỏ son `#9E2A22`, đồng thau `#C59B47`).
- **Backend (`backend/`)**: Cloudflare Worker + D1 (`backend/src/handlers.js`), phục vụ phiên lớp học ẩn danh (Zero-PII), kèm `backend/dev-server.js` để test cục bộ.
- **Thư mục giữ nguyên**: `item_datas/` (untracked, không sửa, không xóa, không stage).

### 2. Danh sách File Dữ liệu đã Kiểm kê
- **4 Bài Lịch sử lớp 9 (SGK Lịch sử & Địa lí 9 — Chân trời sáng tạo)**:
  1. `frontend/src/content/lessons/bai-1-lien-xo.json` (25.48 KB) — nguồn đối chiếu `history_data/bai-1-nuoc-nga-va-lien-xo.md` (10.54 KB)
  2. `frontend/src/content/lessons/bai-2-chau-au-my.json` (30.33 KB) — nguồn đối chiếu `history_data/bai-2-chau-au-va-nuoc-my.md` (13.04 KB)
  3. `frontend/src/content/lessons/bai-3-chau-a.json` (32.86 KB) — nguồn đối chiếu `history_data/bai-3-chau-a.md` (11.99 KB)
  4. `frontend/src/content/lessons/bai-4-chien-tranh-the-gioi-2.json` (41.96 KB) — nguồn đối chiếu `history_data/bai-4-chien-tranh-the-gioi-thu-hai.md` (15.58 KB)
- **6 Bài Lịch sử Việt Nam khác (3D Diorama)**:
  - `ngoc-hoi-ha-hoi-1789.json` (37.67 KB), `rach-gam-xoai-mut-1785.json` (27.25 KB), `chi-lang-xuong-giang-1427.json` (34.02 KB), `khang-chien-mong-nguyen-vuon-khong.json` (30.01 KB), `dien-bien-phu-1954.json` (35.72 KB), `chien-dich-ho-chi-minh-1975.json` (32.00 KB)
- **Dữ liệu Atlas**:
  - `frontend/src/content/atlas/landmarks.json` (156.77 KB — 127 địa danh)
  - `frontend/src/content/atlas/provinces.topo.json` (146.76 KB — 34 tỉnh/thành + 2 quần đảo Hoàng Sa & Trường Sa)
  - `frontend/src/content/atlas/photos.json` (64.30 KB)
  - `frontend/src/content/atlas/illustration-v2.json` (2.38 KB)
  - `frontend/src/content/atlas/SOURCES.md` (5.45 KB)
  - Chi tiết quần đảo Hoàng Sa & Trường Sa đang hardcode trong `frontend/src/features/atlas/places.ts` (`ARCHIPELAGO_DETAILS`).

### 3. Baseline Build & Kiểm thử
- **Build command**: `npm run build` (`vite build --config frontend/vite.config.mts`) — thành công trong `1.54s`
- **Tổng dung lượng `frontend/dist/`**: **27,160.79 KB** (365 files, bao gồm ảnh WebP Atlas/bài học trong `public/`)
- **Tổng dung lượng `frontend/dist/assets/`**: **9,049.37 KB**
- **Initial JS gzip (ngân sách 200 KB)**:
  - `index.html`: **121.1 KB gzip** (PASS)
  - `classroom.html`: **111.0 KB gzip** (PASS)
- **Các chunk lazy lớn nhất**:
  - `silk-map-*.js` (Three.js): `634.16 KB` (`168.61 KB` gzip)
  - `atlas-*.js`: `234.35 KB` (`60.95 KB` gzip)
  - `landmarks-*.js`: `125.90 KB` (`24.76 KB` gzip)
- **Kiểm thử baseline**: `tsc` PASS, Vitest `153/153` PASS, Backend `21/21` PASS, Atlas `30/30` PASS, Bundle Budget PASS.

---

## Phase 1 — Multi-Agent Specs & Feature Flags

- Đã khởi tạo `docs/SPEC_CORE.md` xác lập 4 ranh giới bất biến (0% sai lệch tri thức + khóa chủ quyền Hoàng Sa/Trường Sa; gói bài học <= 5MB & Knowledge Graph <= 500KB; mượt >= 30 FPS / 2D Fallback với Demand Rendering & Web Worker offloading; chi phí biên AI/TTS gần bằng 0 & Zero-PII), quy ước Contract-First (`schemas/`) và phân vùng sở hữu giữa Product/Antigravity và Dev/Claude & Codex.
- Đã cập nhật `CLAUDE.md` và tạo mới `AGENTS.md`, `.antigravity/rules.md` cùng trỏ về `docs/SPEC_CORE.md` với thống nhất quy tắc: cấm hardcode tri thức, cấm push `main`/`Process`, giữ nguyên `item_datas/`, chạy `verify:all` trước khi commit, cấm tác vụ AI nặng trên Main Thread.
- Đã tạo `frontend/src/config/featureFlags.ts` (kèm unit test `frontend/src/config/featureFlags.test.ts` 3/3 pass) hỗ trợ độ ưu tiên `default -> localStorage -> URL query ?ff_<key>=1|0` cho đúng 9 cờ (mặc định `true`).
- Xác minh: `tsc` PASS, `vitest` PASS, `npm run build` PASS.
