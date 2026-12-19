/**
 * Interactive UI Spotlight Walkthrough scripts for Teachers across 5 screens.
 * Pure data + deterministic helpers (no React dependency) reusing Staging's `teacher-help.ts` topic IDs.
 */
import { TEACHER_HELP_TOPICS } from './teacher-help';

export type WalkthroughArea = 'dashboard' | 'intake' | 'review' | 'lesson' | 'atlas';

export interface WalkthroughStep {
  id: string;
  area: WalkthroughArea;
  /** Ordered fallback CSS selectors — the first matching visible element in DOM is highlighted. */
  selectors: readonly string[];
  /** Button or region label shown to the teacher. */
  title: string;
  /** 1 concise sentence: what this button/region does. */
  purpose: string;
  /** 1 concise sentence: how to use it. */
  howTo: string;
  /** Matching topic id in Staging `teacher-help.ts` for optional deep-link to `#/guide#<id>`. */
  guideTopicId?: string;
}

export const WALKTHROUGH_AREA_LABELS: Record<WalkthroughArea, string> = {
  dashboard: 'Quản lý bài giảng',
  intake: 'Bước 1 · Tạo bài giảng',
  review: 'Bước 2 · Duyệt & Xuất bản',
  lesson: 'Sa bàn 3D & Bài học',
  atlas: 'Atlas Việt Nam'
};

export const TEACHER_WALKTHROUGH_SEEN_KEY = 'cham_su_teacher_walkthrough_seen_v1'; // gitleaks:allow (localStorage key name, not a secret)

const VALID_GUIDE_IDS = new Set(TEACHER_HELP_TOPICS.map((t) => t.id));

function topicRef(id: string): string | undefined {
  return VALID_GUIDE_IDS.has(id) ? id : undefined;
}

export const TEACHER_WALKTHROUGH_STEPS: readonly WalkthroughStep[] = [
  // 1. Quản lý bài giảng (/teacher)
  {
    id: 'dash-create',
    area: 'dashboard',
    selectors: ['#btn-create-lesson'],
    title: 'Tạo bài giảng mới',
    purpose: 'Khởi tạo bài học mới từ bài SGK lớp 9, tệp PDF/Word, đường dẫn tư liệu hoặc bản nháp 3 dòng.',
    howTo: 'Bấm nút "+ Tạo bài giảng mới" để mở quy trình soạn bài 3 bước có kiểm định nội dung.',
    guideTopicId: topicRef('dashboard-create')
  },
  {
    id: 'dash-library',
    area: 'dashboard',
    selectors: ['#input-search-lessons', '.classroom-library-tools'],
    title: 'Tìm kiếm & Lọc thư viện bài giảng',
    purpose: 'Lọc nhanh bài giảng theo tên bài, trạng thái phát hành, sa bàn 3D/video hoặc chương SGK.',
    howTo: 'Nhập từ khóa vào ô tìm kiếm hoặc bấm các thẻ lọc trạng thái, loại hình ngay bên dưới.',
    guideTopicId: topicRef('dashboard-library')
  },
  {
    id: 'dash-atlas',
    area: 'dashboard',
    selectors: ['.atlas-card', '#main-header a[href*="atlas"]'],
    title: 'Atlas Việt Nam',
    purpose: 'Mở bản đồ địa hình Việt Nam offline tích hợp 34 tỉnh thành, địa danh lịch sử và Hoàng Sa – Trường Sa.',
    howTo: 'Bấm vào thẻ Atlas hoặc mục "Atlas Việt Nam" trên thanh chính để tra cứu và chiếu lên lớp.',
    guideTopicId: topicRef('atlas-open')
  },
  {
    id: 'dash-review',
    area: 'dashboard',
    selectors: ['#main-header a[href*="review"]'],
    title: 'Tổng hợp & Luyện đề',
    purpose: 'Truy cập sổ tay kiến thức, bài ôn nhanh 5 phút và bộ đề mẫu chuẩn cấu trúc Lịch sử & Địa lí 9.',
    howTo: 'Chọn "Tổng hợp & Luyện đề" trên thanh điều hướng để xem trước nội dung ôn tập của học sinh.'
  },
  {
    id: 'dash-copilot',
    area: 'dashboard',
    selectors: ['#view-teacher-dashboard a[href*="copilot"]', '#main-header a[href*="copilot"]'],
    title: 'Trợ lý soạn bài (Teacher Co-Pilot)',
    purpose: 'Hỗ trợ soạn nhanh câu hỏi, phiếu học tập và đề kiểm tra hoàn toàn offline không tốn chi phí API.',
    howTo: 'Bấm "Trợ lý soạn bài" để mở công cụ tạo đề kiểm tra hoặc câu hỏi gợi ý theo bài học.'
  },
  {
    id: 'dash-account',
    area: 'dashboard',
    selectors: ['.classroom-user'],
    title: 'Tài khoản & Chuyển vai trò Giáo viên / Học sinh',
    purpose: 'Xem tài khoản đang đăng nhập hoặc đăng xuất để chuyển sang giao diện Học sinh kiểm tra hiển thị.',
    howTo: 'Bấm vào nút "Giáo viên" góc trên phải để mở bảng tài khoản và chọn "Đăng xuất" khi cần đổi vai trò.'
  },

  // 2. Bước 1 Tạo bài giảng (#view-auto-draft-intake)
  {
    id: 'intake-modes',
    area: 'intake',
    selectors: ['#view-auto-draft-intake fieldset', '[data-intake-mode="from_sgk"]'],
    title: '3 nguồn tạo bài giảng',
    purpose: 'Chọn khởi tạo từ 31 bài SGK lớp 9 có sẵn, tải tệp PDF/Word hoặc dán link, hay nhập nhanh 3 dòng.',
    howTo: 'Bấm chọn 1 trong 3 thẻ nguồn phía trên để hiển thị biểu mẫu nhập liệu tương ứng.'
  },
  {
    id: 'intake-input',
    area: 'intake',
    selectors: [
      '#tab-material-file',
      '#btn-select-material-file',
      '#intake-material-link-url',
      '#intake-sgk-search',
      '#intake-brief-topic'
    ],
    title: 'Vùng chọn bài SGK / Tải tệp hoặc Dán link',
    purpose: 'Cung cấp nguồn tri thức chuẩn làm đầu vào cho bản nháp bài giảng.',
    howTo: 'Tìm chọn bài SGK hoặc tải lên tệp PDF/Word (.docx/.doc) / dán đường dẫn tư liệu hợp lệ.'
  },
  {
    id: 'intake-verify',
    area: 'intake',
    selectors: ['#btn-verify-pre-creation'],
    title: 'Kiểm tra & Xác thực nội dung',
    purpose: 'Đối chiếu dữ liệu với kho sử liệu SGK và rào chắn chủ quyền trước khi cho phép dựng bài.',
    howTo: 'Bấm nút "Kiểm tra & Xác thực nội dung" và đợi trạng thái đạt xanh để mở khóa nút Tạo bài giảng.'
  },
  {
    id: 'intake-generate',
    area: 'intake',
    selectors: ['#btn-auto-generate-draft'],
    title: 'Tạo bài giảng',
    purpose: 'Tự động sinh bản nháp đầy đủ giai đoạn, câu hỏi và trực quan sau khi nội dung đã qua xác thực.',
    howTo: 'Bấm "Tạo bài giảng" để chuyển thẳng sang Bước 2 Duyệt bản nháp & Xuất bản.'
  },

  // 3. Bước 2 Duyệt bản nháp & Xuất bản (#view-teacher-editor)
  {
    id: 'review-gate',
    area: 'review',
    selectors: ['#draft-review-workspace > div:first-child', '#verification-gate'],
    title: 'Cổng kiểm duyệt nội dung',
    purpose: 'Hiển thị danh sách mục đạt chuẩn và các cảnh báo cần đối chiếu nguồn trước khi phát hành.',
    howTo: 'Kiểm tra các mục màu vàng/đỏ và bấm "Sửa nhanh" để nhảy thẳng tới phần cần hoàn thiện.'
  },
  {
    id: 'review-cards',
    area: 'review',
    selectors: ['#review-card-overview', '#view-teacher-editor [data-editor-tab="content"]'],
    title: 'Thẻ duyệt & Sửa tại chỗ',
    purpose: 'Cho phép giáo viên đọc lại từng khối mục tiêu, diễn biến, câu hỏi và chỉnh sửa trực tiếp ngay trên trang.',
    howTo: 'Bấm nút "Sửa" trên từng thẻ nội dung để cập nhật chữ hoặc bổ sung câu hỏi SGK.'
  },
  {
    id: 'review-advanced',
    area: 'review',
    selectors: ['#btn-toggle-advanced-editor'],
    title: 'Chỉnh sửa nâng cao (5 tab)',
    purpose: 'Mở đầy đủ 5 tab biên tập chuyên sâu: Nội dung, Câu hỏi, Biến số mô phỏng, Sa bàn 3D và Ghi chú.',
    howTo: 'Bấm nút này khi thầy cô muốn tùy chỉnh chi tiết quân số, biến số mô phỏng hoặc cấu trúc bài.'
  },
  {
    id: 'review-preview',
    area: 'review',
    selectors: ['#btn-editor-preview-student'],
    title: 'Xem như học sinh',
    purpose: 'Mở góc nhìn của học sinh (ẩn ghi chú giảng dạy và công cụ soạn thảo) để kiểm tra trước tiết học.',
    howTo: 'Bấm "Xem như học sinh" rồi chọn "Thoát xem trước" trên thanh đầu trang để quay lại biên tập.'
  },
  {
    id: 'review-export',
    area: 'review',
    selectors: ['#btn-editor-export-docx', '#btn-editor-export-pdf'],
    title: 'Xuất giáo án Word / PDF',
    purpose: 'Tải bài giảng thành tệp Word (.docx) hoặc mở hộp thoại in lưu PDF để nộp giáo án và phát lớp.',
    howTo: 'Bấm nút "Word" hoặc "PDF" trên thanh công cụ phía trên để xuất ngay cả nội dung vừa chỉnh sửa.'
  },
  {
    id: 'review-publish',
    area: 'review',
    selectors: ['#btn-editor-publish'],
    title: 'Phát hành bài giảng',
    purpose: 'Công bố bài giảng đã đạt kiểm duyệt để học sinh có thể nhìn thấy và vào học theo lịch.',
    howTo: 'Sau khi cổng kiểm duyệt đạt xanh, bấm "Phát hành" và xác nhận để mở bài cho cả lớp.'
  },

  // 4. Sa bàn 3D / Bài học (vai trò Giáo viên)
  {
    id: 'lesson-mode-switch',
    area: 'lesson',
    selectors: ['[role="tablist"][aria-label*="Sa bàn 3D"]', '[data-stage-mode="3d"]'],
    title: 'Chuyển Sa bàn 3D / Video Kể chuyện',
    purpose: 'Chuyển đổi linh hoạt giữa sa bàn chiến dịch 3D tương tác và trình phát video kể chuyện chuẩn 40 phút.',
    howTo: 'Bấm tab "Sa bàn 3D" hoặc "Video Kể chuyện POV (40p)" ngay phía trên sân khấu hiển thị.'
  },
  {
    id: 'lesson-rotate',
    area: 'lesson',
    selectors: ['[data-sandtable-action="toggle-rotate"]', '#btn-orbit-lesson'],
    title: 'Xoay sa bàn 360°',
    purpose: 'Tự động xoay nhẹ sa bàn quanh tâm để cả lớp quan sát toàn diện địa hình và thế trận.',
    howTo: 'Bấm "Xoay sa bàn" để bật/tắt; chạm hoặc kéo chuột thủ công sẽ tự động dừng xoay ngay lập tức.',
    guideTopicId: topicRef('scene-orbit')
  },
  {
    id: 'lesson-reset-view',
    area: 'lesson',
    selectors: ['[data-sandtable-action="reset-view"]', '#btn-reset-view-lesson'],
    title: 'Về góc nhìn ban đầu',
    purpose: 'Đưa camera bay mượt về đúng góc nhìn tiêu chuẩn ban đầu sau khi phóng to hoặc xoay sa bàn.',
    howTo: 'Bấm nút "Góc nhìn ban đầu" ở góc trên phải sa bàn để đặt lại toàn cảnh ngay lập tức.'
  },
  {
    id: 'lesson-chapters',
    area: 'lesson',
    selectors: ['#lesson-chapter-list', '.lesson-sticky-nav'],
    title: 'Thanh chương & Các giai đoạn',
    purpose: 'Nhảy nhanh tới từng giai đoạn lịch sử, niên biểu, địa danh Atlas hoặc mục luyện tập trong bài.',
    howTo: 'Bấm trực tiếp vào tên từng giai đoạn ở cột bên phải hoặc thanh mục lục ghim phía trên.'
  },
  {
    id: 'lesson-fullscreen',
    area: 'lesson',
    selectors: ['#btn-fullscreen-lesson'],
    title: 'Toàn màn hình sa bàn',
    purpose: 'Phóng rộng sa bàn 3D kín màn hình máy chiếu giúp học sinh ngồi cuối lớp vẫn quan sát rõ nét.',
    howTo: 'Bấm biểu tượng toàn màn hình ở góc trên phải sa bàn (hoặc nhấn phím F; nhấn Esc để thoát).'
  },

  // 5. Atlas Việt Nam (/atlas)
  {
    id: 'atlas-search',
    area: 'atlas',
    selectors: ['#atlas-q'],
    title: 'Ô tìm kiếm địa danh offline',
    purpose: 'Tìm tức thì tỉnh thành, chiến trường, di sản UNESCO và hai quần đảo ngay cả khi mất mạng.',
    howTo: 'Nhập tên có dấu hoặc không dấu vào ô tìm kiếm rồi nhấn Enter để mở thẻ tư liệu chi tiết.'
  },
  {
    id: 'atlas-filters',
    area: 'atlas',
    selectors: ['.aw-filters', '[aria-label="Lọc theo vùng địa lý"]'],
    title: 'Bộ lọc vùng & Loại địa danh',
    purpose: 'Thu gọn danh sách theo vùng địa lí (Bắc, Trung, Nam, Biển đảo) và loại hình di tích.',
    howTo: 'Chọn vùng địa lí hoặc mở danh mục loại hình để làm nổi bật nhóm địa danh cần giảng dạy.'
  },
  {
    id: 'atlas-borders',
    area: 'atlas',
    selectors: ['[aria-label="Ranh giới tỉnh"]'],
    title: 'Bật / Tắt Ranh giới tỉnh',
    purpose: 'Ẩn hoặc hiện lớp đường ranh giới hành chính các tỉnh, thành phố trực thuộc Trung ương trên nền địa hình.',
    howTo: 'Bấm nút "Ranh giới tỉnh" ở góc dưới bên phải bản đồ để chuyển đổi chế độ hiển thị.'
  },
  {
    id: 'atlas-metrics',
    area: 'atlas',
    selectors: ['.aw-stage nav button:first-child', 'button[aria-expanded][class*="btn-cam-pill"]'],
    title: 'Số liệu Địa lí 9',
    purpose: 'Mở bảng biểu đồ số liệu Địa lí lớp 9 trực quan liên kết trực tiếp tới từng vùng và địa danh.',
    howTo: 'Bấm "Số liệu Địa lí 9" ở góc trên phải bản đồ để xem biểu đồ và lọc nhanh theo vùng.'
  },
  {
    id: 'atlas-zoom',
    area: 'atlas',
    selectors: ['.aw-tools', '[aria-label="Phóng to bản đồ"]'],
    title: 'Cụm thu phóng & Về toàn cảnh',
    purpose: 'Phóng to chi tiết từng khu vực địa hình hoặc đưa bản đồ về góc nhìn toàn lãnh thổ Việt Nam.',
    howTo: 'Bấm nút +, − để thu phóng, hoặc bấm biểu tượng toàn cảnh để nhìn trọn đất liền cùng Hoàng Sa, Trường Sa.'
  }
];

/** General fallback steps when teacher opens walkthrough on auxiliary routes (e.g. /copilot, /review, /guide). */
export const FALLBACK_HEADER_STEPS: readonly WalkthroughStep[] = [
  {
    id: 'nav-teacher',
    area: 'dashboard',
    selectors: ['#main-header a[href*="teacher"]'],
    title: 'Quản lý bài giảng',
    purpose: 'Quay về bảng điều khiển trung tâm để tạo, lọc và phát hành bài giảng cho lớp.',
    howTo: 'Bấm "Quản lý bài giảng" trên thanh điều hướng chính.'
  },
  {
    id: 'nav-atlas',
    area: 'dashboard',
    selectors: ['#main-header a[href*="atlas"]'],
    title: 'Atlas Việt Nam',
    purpose: 'Mở bản đồ địa hình Việt Nam offline với đầy đủ địa danh lịch sử và biển đảo.',
    howTo: 'Bấm "Atlas Việt Nam" để tra cứu nhanh địa danh khi đang soạn hoặc giảng bài.'
  },
  {
    id: 'nav-tools',
    area: 'dashboard',
    selectors: ['#main-header button[aria-label="Tuỳ chọn"]'],
    title: 'Tuỳ chọn trình chiếu & Đồ họa',
    purpose: 'Bật/tắt âm thanh sa bàn, hạ mức đồ họa cho máy yếu hoặc bật chế độ Chiếu lên lớp.',
    howTo: 'Bấm "Tuỳ chọn" góc trên phải để điều chỉnh nhanh theo thiết bị phòng học.'
  },
  {
    id: 'nav-account',
    area: 'dashboard',
    selectors: ['.classroom-user'],
    title: 'Tài khoản Giáo viên',
    purpose: 'Kiểm tra thông tin tài khoản hoặc đăng xuất để chuyển sang chế độ Học sinh.',
    howTo: 'Bấm nút "Giáo viên" góc trên phải để mở bảng tài khoản.'
  }
];

export function detectWalkthroughArea(
  pathname: string,
  hasElement: (selector: string) => boolean
): WalkthroughArea {
  if (hasElement('#view-auto-draft-intake')) return 'intake';
  if (hasElement('#view-teacher-editor')) return 'review';
  if (hasElement('#view-atlas') || pathname.startsWith('/atlas')) return 'atlas';
  if (hasElement('#view-lesson-workspace') || /^\/lesson\/[^/]+$/.test(pathname)) return 'lesson';
  if (pathname.includes('/edit')) return hasElement('#view-auto-draft-intake') ? 'intake' : 'review';
  return 'dashboard';
}

export function resolveWalkthroughAnchor(
  step: WalkthroughStep,
  query: (selector: string) => Element | null
): Element | null {
  for (const selector of step.selectors) {
    try {
      const el = query(selector);
      if (el) return el;
    } catch {
      /* ignore invalid selector */
    }
  }
  return null;
}

/** Filters steps for the detected screen to ONLY elements actually present in the current DOM. */
export function filterAvailableSteps(
  area: WalkthroughArea,
  hasElement: (selector: string) => boolean
): WalkthroughStep[] {
  const areaSteps = TEACHER_WALKTHROUGH_STEPS.filter(
    (step) => step.area === area && step.selectors.some((sel) => hasElement(sel))
  );
  if (areaSteps.length > 0) return areaSteps;
  return FALLBACK_HEADER_STEPS.filter((step) => step.selectors.some((sel) => hasElement(sel)));
}

export function nextStepIndex(current: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(total - 1, current + 1);
}

export function prevStepIndex(current: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, current - 1);
}

export function hasSeenTeacherWalkthrough(): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return false;
  try {
    return window.localStorage.getItem(TEACHER_WALKTHROUGH_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTeacherWalkthroughSeen(): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  try {
    window.localStorage.setItem(TEACHER_WALKTHROUGH_SEEN_KEY, '1');
  } catch {
    /* ignore restricted storage */
  }
}
