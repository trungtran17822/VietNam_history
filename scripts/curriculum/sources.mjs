/** Every address the builder reads. All were opened on ACCESSED. */
export const ACCESSED = '2026-12-24';
export const UA = 'cham-su-curriculum-crawler/1.0';

const CONGBAO = 'https://congbaocdn.chinhphu.vn/CongBaoCP/VanBan';
/** key → [file name in .raw/, url] */
export const PROGRAM_FILES = {
  // Copy of the Ministry's 2018 PDF (moet.gov.vn did not answer); its page numbers match the ones TT 17/2025 cites.
  thcs2018: ['ct-lich-su-dia-li-thcs-2018.pdf', 'https://storage-edu.vnpt.vn/edu-vtu/4803/2023/Thongtu32/5.-chuong-trinh-mon-lich-su-dia-ly.pdf'],
  tt13: ['tt13-2022.pdf', `${CONGBAO}/2022/8/37687/41535-1-2022693-69413-2022-tt-bgddt.pdf`],
  tt17: ['tt17-2025.pdf', `${CONGBAO}/2025/9/46255/59050-1-20251409-141017-2025-tt-bgddt.pdf`]
};

export const HOC10_API = 'https://apieks.hoc10.vn/api/get-book-content?book_id=';
/** Cánh diều current editions on hoc10.vn: [grade, hoc10 book id, slug, kind] */
export const HOC10_BOOKS = [
  [6, 26, 'lich-su-va-dia-li-6', 'sgk'],
  [7, 144, 'lich-su-va-dia-li-7', 'sgk'],
  [8, 429, 'lich-su-va-dia-li-8', 'sgk'],
  [9, 707, 'lich-su-va-dia-li-9', 'sgk'],
  [10, 578, 'lich-su-10', 'sgk'],
  [11, 454, 'lich-su-11', 'sgk'],
  [12, 729, 'lich-su-12', 'sgk'],
  [10, 643, 'chuyen-de-lich-su-10', 'chuyen-de'],
  [11, 397, 'cd-lich-su-11', 'chuyen-de'],
  [12, 742, 'chuyen-de-hoc-tap-lich-su-12', 'chuyen-de']
];

/** NXB Giáo dục Việt Nam's e-book platform; its catalogue API needs a sign-in, so no per-book link is known. */
export const NXBGD_READER = 'https://hanhtrangso.nxbgd.vn/';

const VJ = 'https://vietjack.com';
const LG = 'https://loigiaihay.com';
// thi247.com pages were opened on 2026-12-25, a day after ACCESSED.
const TH = 'https://thi247.com';
const sgk = (grade, series, vj, lg, th) => ({
  grade,
  series,
  kind: 'sgk',
  vj: `${VJ}/${vj}/index.jsp`,
  lg: `${LG}${lg}`,
  ...(th && { th: `${TH}/${th}/` })
});
const cd = (grade, series, lg) => ({
  grade,
  series,
  kind: 'chuyen-de',
  vj: `${VJ}/chuyen-de-lich-su-${grade}/giai-chuyen-de-hoc-tap-lich-su-${grade}-${series === 'kntt' ? 'ket-noi' : 'chan-troi'}.jsp`,
  lg: `${LG}${lg}`
});

/**
 * Kết nối tri thức and Chân trời sáng tạo: table of contents from two study sites (cross-check),
 * plus a third (thi247.com, which copies the contents page of the book's PDF) where it has the current edition.
 * Its Lịch sử 10 (KNTT) is the 14-lesson print and its THCS KNTT 7–9 pages are gone, so those books have no third source.
 */
export const SECONDARY_BOOKS = [
  sgk(6, 'kntt', 'lich-su-6-ket-noi', '/lich-su-va-dia-li-lop-6-ket-noi-tri-thuc-c618.html', 'sach-giao-khoa-lich-su-va-dia-li-6-ket-noi-tri-thuc-voi-cuoc-song'),
  sgk(7, 'kntt', 'lich-su-7-kn', '/sgk-lich-su-va-dia-li-lop-7-ket-noi-tri-thuc-c829.html'),
  sgk(8, 'kntt', 'lich-su-8-kn', '/sgk-lich-su-va-dia-li-lop-8-ket-noi-tri-thuc-c1604.html'),
  sgk(9, 'kntt', 'lich-su-9-kn', '/sgk-lich-su-va-dia-li-9-ket-noi-tri-thuc-c1827.html'),
  sgk(10, 'kntt', 'lich-su-10-kn', '/sgk-lich-su-10-ket-noi-tri-thuc-voi-cuoc-song-c824.html'),
  sgk(11, 'kntt', 'lich-su-11-kn', '/sgk-lich-su-11-ket-noi-tri-thuc-c1425.html', 'sach-giao-khoa-lich-su-11-ket-noi-tri-thuc-voi-cuoc-song'),
  sgk(12, 'kntt', 'lich-su-12-kn', '/sgk-lich-su-12-ket-noi-tri-thuc-c1824.html', 'sach-giao-khoa-lich-su-12-ket-noi-tri-thuc-voi-cuoc-song'),
  sgk(6, 'ctst', 'lich-su-6-ct', '/lich-su-va-dia-li-lop-6-chan-troi-sang-tao-c617.html', 'sach-giao-khoa-lich-su-va-dia-li-6-chan-troi-sang-tao'),
  sgk(7, 'ctst', 'lich-su-7-ct', '/sgk-lich-su-va-dia-li-lop-7-chan-troi-sang-tao-c825.html', 'sach-giao-khoa-lich-su-va-dia-li-7-chan-troi-sang-tao'),
  sgk(8, 'ctst', 'lich-su-8-ct', '/sgk-lich-su-va-dia-li-lop-8-chan-troi-sang-tao-c1615.html', 'sach-giao-khoa-lich-su-va-dia-li-8-chan-troi-sang-tao'),
  // Lịch sử và Địa lí 9 (CTST) comes from the book itself: manual-toc.json.
  sgk(10, 'ctst', 'lich-su-10-ct', '/sgk-lich-su-10-chan-troi-sang-tao-c869.html', 'sach-giao-khoa-lich-su-10-chan-troi-sang-tao'),
  sgk(11, 'ctst', 'lich-su-11-ct', '/sgk-lich-su-11-chan-troi-sang-tao-c1426.html', 'sach-giao-khoa-lich-su-11-chan-troi-sang-tao'),
  sgk(12, 'ctst', 'lich-su-12-ct', '/sgk-lich-su-12-chan-troi-sang-tao-c1826.html', 'sach-giao-khoa-lich-su-12-chan-troi-sang-tao'),
  cd(10, 'kntt', '/chuyen-de-hoc-tap-lich-su-10-ket-noi-tri-thuc-c1177.html'),
  cd(11, 'kntt', '/chuyen-de-hoc-tap-lich-su-11-ket-noi-tri-thuc-c2460.html'),
  cd(12, 'kntt', '/chuyen-de-hoc-tap-lich-su-12-ket-noi-tri-thuc-c2452.html'),
  cd(10, 'ctst', '/chuyen-de-hoc-tap-lich-su-10-chan-troi-sang-tao-c2468.html'),
  cd(11, 'ctst', '/chuyen-de-hoc-tap-lich-su-11-chan-troi-sang-tao-c2461.html'),
  cd(12, 'ctst', '/chuyen-de-hoc-tap-lich-su-12-chan-troi-sang-tao-c2458.html')
];
