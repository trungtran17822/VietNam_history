#!/usr/bin/env node
/**
 * Builds the curriculum map: the Ministry's history programmes and the textbook
 * tables of contents. Writes content/compiled/curriculum.json,
 * content/raw-sgk/curriculum/*.md and the "curr-" entries of frontend/data/sources.json.
 * Never stores textbook lesson text. Downloads are cached in .raw/ (git-ignored).
 * Needs `pdftotext` (poppler-utils).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cached } from './fetch.mjs';
import { parseTable, pdfPages, pdfWordPages, prose, slice, sliceLines, tableMarkdown } from './program.mjs';
import { ACCESSED, HOC10_API, HOC10_BOOKS, NXBGD_READER, PROGRAM_FILES, SECONDARY_BOOKS } from './sources.mjs';
import { crossCheck, fromHoc10, fromLoigiaihay, fromThi247, fromVietjack } from './toc.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const read = (file) => fs.readFileSync(file, 'utf8');
const readJson = (file) => JSON.parse(read(file));
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text.normalize('NFC'));
  console.log(`  wrote ${path.relative(ROOT, file)}`);
};

const SERIES = { kntt: 'Kết nối tri thức với cuộc sống', ctst: 'Chân trời sáng tạo', cd: 'Cánh diều' };
const NXBGD = 'Nhà xuất bản Giáo dục Việt Nam';
const DHSP = 'Nhà xuất bản Đại học Sư phạm';
const NOTICE =
  'Đây chỉ là danh mục (bộ sách, lớp, chương, bài) và chương trình môn học. Văn bản chương trình là của Bộ Giáo dục và Đào tạo; nội dung bài học trong sách giáo khoa thuộc bản quyền của các nhà xuất bản và không được lưu ở đây.';

const PROGRAMS = [
  {
    id: 'ct-lsdl-thcs',
    title: 'Chương trình giáo dục phổ thông môn Lịch sử và Địa lí (cấp trung học cơ sở), phần Lịch sử',
    subject: 'Lịch sử và Địa lí',
    levels: ['THCS'],
    issuedBy: 'Bộ Giáo dục và Đào tạo',
    legalBasis: 'Thông tư 32/2018/TT-BGDĐT ngày 26/12/2018, được sửa đổi, bổ sung bởi Thông tư 17/2025/TT-BGDĐT ngày 12/9/2025',
    url: 'https://congbao.chinhphu.vn/van-ban/thong-tu-so-17-2025-tt-bgddt-46255.htm',
    textSources: [PROGRAM_FILES.thcs2018[1], PROGRAM_FILES.tt17[1]],
    accessedDate: ACCESSED
  },
  {
    id: 'ct-ls-thpt',
    title: 'Chương trình giáo dục phổ thông môn Lịch sử (cấp trung học phổ thông)',
    subject: 'Lịch sử',
    levels: ['THPT'],
    issuedBy: 'Bộ Giáo dục và Đào tạo',
    legalBasis:
      'Thông tư 32/2018/TT-BGDĐT ngày 26/12/2018; chương trình môn Lịch sử ban hành lại kèm Thông tư 13/2022/TT-BGDĐT ngày 03/8/2022, được sửa đổi, bổ sung (lớp 10) bởi Thông tư 17/2025/TT-BGDĐT ngày 12/9/2025',
    url: 'https://congbao.chinhphu.vn/van-ban/thong-tu-so-13-2022-tt-bgddt-37687.htm',
    textSources: [PROGRAM_FILES.tt13[1], PROGRAM_FILES.tt17[1]],
    accessedDate: ACCESSED
  }
];

const slug = (s) =>
  s
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const fold = (s) =>
  s.normalize('NFC').toLowerCase().replace(/oá/g, 'óa').replace(/oà/g, 'òa').replace(/uỷ/g, 'ủy').replace(/\s+/g, ' ').trim();

const clean = (s) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

/* ---------- programme ---------- */

function parseGrades(thcs, tt13) {
  const END = /^VI\. PHƯƠNG PHÁP/;
  const exact = (text) => new RegExp(`^${text}$`);
  const tables = new Map();
  for (let grade = 6; grade <= 9; grade += 1) {
    const own = sliceLines(thcs, exact(`LỚP ${grade}`), grade < 9 ? exact(`LỚP ${grade + 1}`) : END);
    tables.set(grade, parseTable(sliceLines(own, /^LỊCH SỬ$/, null)));
  }
  for (let grade = 10; grade <= 12; grade += 1) {
    const core = sliceLines(tt13, exact(`LỚP ${grade}`), exact(`CHUYÊN ĐỀ LỚP ${grade}`));
    const extra = sliceLines(tt13, exact(`CHUYÊN ĐỀ LỚP ${grade}`), grade < 12 ? exact(`LỚP ${grade + 1}`) : END);
    tables.set(grade, [...parseTable(core), ...parseTable(extra)]);
  }
  return tables;
}

function amend(tables) {
  for (const change of readJson(path.join(HERE, 'amendments.json')).changes) {
    const topic = tables.get(change.grade).find((t) => fold(t.title).startsWith(fold(change.topic)));
    if (!topic) throw new Error(`Amendment: no topic "${change.topic}" in grade ${change.grade}`);
    const field = change.field ?? 'requirements';
    const list = topic[field];
    const indexOf = (start) => {
      const i = list.findIndex((item) => fold(item).startsWith(fold(start)));
      if (i < 0) throw new Error(`Amendment: "${start}" not found (grade ${change.grade}, ${topic.title})`);
      return i;
    };
    if (change.rename) topic.title = change.rename;
    else if (change.split) {
      // A sub-heading row without its own bullet was joined to the previous requirement.
      const i = list.findIndex((item) => item.includes(change.split));
      if (i < 0) throw new Error(`Amendment: cannot split at "${change.split}"`);
      const at = list[i].indexOf(change.split);
      if (at > 0) list.splice(i, 1, list[i].slice(0, at).trim(), list[i].slice(at));
    } else if (change.append) list.push(...change.append);
    else if (change.replaceAll) topic[field] = [...change.replaceAll];
    else {
      const found = change.find.map(indexOf);
      const at = Math.min(...found);
      found.sort((a, b) => b - a).forEach((i) => list.splice(i, 1));
      list.splice(at, 0, ...change.with);
    }
  }
}

function toGrades(tables) {
  return [...tables].map(([grade, topics]) => {
    const level = grade <= 9 ? 'THCS' : 'THPT';
    const prefix = grade <= 9 ? `lsdl${grade}` : `ls${grade}`;
    return {
      grade,
      level,
      subject: level === 'THCS' ? 'Lịch sử và Địa lí' : 'Lịch sử',
      programId: PROGRAMS[level === 'THCS' ? 0 : 1].id,
      topics: topics.map((t) => {
        const chuyenDe = /^Chuyên đề \d+\.(\d)/.exec(t.title);
        return {
          id: chuyenDe ? `${prefix}-chuyen-de-${chuyenDe[1]}` : `${prefix}-${slug(t.title).slice(0, 60).replace(/-$/, '')}`,
          title: t.title,
          contents: t.contents,
          requirements: t.requirements
        };
      })
    };
  });
}

function programMarkdown(program, intro, tables, grades, outro) {
  const header = [
    `# ${program.title}`,
    '',
    `- Cơ quan ban hành: ${program.issuedBy}.`,
    `- Căn cứ: ${program.legalBasis}.`,
    `- Trang văn bản: ${program.url}`,
    ...program.textSources.map((url) => `- Tệp đã đọc: ${url}`),
    `- Ngày truy cập: ${program.accessedDate}.`,
    '- Được tạo bởi `npm run curriculum:build` (không sửa tay). Văn bản quy phạm pháp luật không thuộc đối tượng bảo hộ quyền tác giả (Điều 15 Luật Sở hữu trí tuệ).'
  ];
  const parts = grades.map((grade) => `## Lớp ${grade}: nội dung cụ thể và yêu cầu cần đạt\n\n${tableMarkdown(tables.get(grade))}`);
  return [header.join('\n'), ...intro, ...parts, ...outro].join('\n\n') + '\n';
}

/* ---------- textbooks ---------- */

const bookId = (series, grade, kind) => `${series}-${kind === 'chuyen-de' ? 'chuyende' : grade <= 9 ? 'lsdl' : 'ls'}-${grade}`;
const bookTitle = (grade, kind) =>
  kind === 'chuyen-de' ? `Chuyên đề học tập Lịch sử ${grade}` : grade <= 9 ? `Lịch sử và Địa lí ${grade}` : `Lịch sử ${grade}`;

async function textbooks(manual) {
  const books = [];
  for (const [grade, hocId, slugName, kind] of HOC10_BOOKS) {
    const api = `${HOC10_API}${hocId}`;
    const file = await cached(`hoc10-${hocId}.json`, api);
    books.push({
      series: 'cd', grade, kind, verifiedBy: 'official',
      url: `https://www.hoc10.vn/doc-sach/${slugName}/1/${hocId}/0/`,
      tocSources: [api],
      lessons: fromHoc10(readJson(file).data, grade, kind)
    });
  }
  const fix = (text) => {
    const fixed = manual.titleFixes.list.reduce((s, [from, to]) => s.replaceAll(from, to), text);
    return manual.titleFixes.exact[fixed] ?? fixed;
  };
  const manualIds = new Set(manual.books.map((b) => bookId(b.series, b.grade, b.kind)));
  for (const source of SECONDARY_BOOKS) {
    const { series, grade, kind } = source;
    const id = bookId(series, grade, kind);
    if (manualIds.has(id)) continue;
    const vj = read(await cached(`vj-${id}.html`, source.vj));
    const lg = read(await cached(`lg-${id}.html`, source.lg));
    const th = source.th ? fromThi247(read(await cached(`th-${id}.html`, source.th))) : undefined;
    const read1 = fromVietjack(vj, grade, kind).map((l) => ({ ...l, title: fix(l.title), chapter: fix(l.chapter ?? '') }));
    const checked = crossCheck(read1, fromLoigiaihay(lg), th);
    books.push({
      series, grade, kind, verifiedBy: 'secondary', url: NXBGD_READER,
      tocSources: [source.vj, source.lg, ...(source.th ? [source.th] : [])],
      note: [manual.notes[id], checked.note].filter(Boolean).join(' '),
      lessons: checked.lessons.map((l) => ({ ...l, title: fix(l.title) }))
    });
  }
  for (const book of manual.books) {
    books.push({ ...book, note: manual.notes[bookId(book.series, book.grade, book.kind)] });
  }
  return books;
}

/** Chapter/title keywords → the programme topic they belong to (start of its title). */
const TOPIC_RULES = {
  6: [[/tại sao|vì sao/, 'tại sao'], [/nguyên th/, 'thời nguyên'], [/xã hội cổ đại/, 'xã hội cổ'], [/đông nam á/, 'đông nam á'], [/việt nam từ|văn lang|bắc thuộc|chăm-pa/, 'việt nam từ khoảng']],
  7: [[/tây âu/, 'tây âu'], [/trung quốc/, 'trung quốc'], [/ấn độ/, 'ấn độ'], [/đông nam á|vương quốc lào|cam-pu-chia/, 'đông nam á'], [/việt nam|đất nước|đại việt|đại cồ|lam sơn|vùng đất phía nam/, 'việt nam'], [/phát kiến địa lí/, 'các cuộc đại'], [/đô thị/, 'đô thị']],
  8: [[/châu âu và bắc mỹ/, 'châu âu và bắc'], [/đông nam á từ nửa sau thế kỉ xvi/, 'đông nam á'], [/việt nam từ đầu thế kỉ xvi/, 'việt nam từ đầu'], [/châu âu và nước mỹ/, 'châu âu và nước'], [/khoa học/, 'sự phát triển'], [/châu á từ nửa sau/, 'châu á'], [/việt nam từ thế kỉ xix/, 'việt nam từ thế kỉ xix'], [/châu thổ/, 'văn minh châu thổ'], [/biển đông/, 'bảo vệ']],
  9: [[/thế giới từ năm 1918/, 'thế giới từ năm 1918'], [/việt nam từ năm 1918/, 'việt nam từ năm 1918'], [/thế giới từ năm 1945/, 'thế giới từ năm 1945'], [/việt nam từ năm (1976|1991)/, 'việt nam từ năm 1976'], [/việt nam từ năm 1945/, 'việt nam từ năm 1945'], [/thế giới từ năm 1991/, 'thế giới từ năm 1991'], [/cách mạng khoa học/, 'cách mạng khoa'], [/đô thị/, 'đô thị'], [/châu thổ/, 'văn minh châu thổ'], [/biển đông/, 'bảo vệ']],
  10: [[/hiện thực lịch sử|tri thức lịch sử|: lịch sử và sử học$/, 'lịch sử và sử'], [/vai trò của sử học$|sử học với/, 'vai trò'], [/văn minh thế giới/, 'một số nền văn minh thế giới'], [/công nghiệp/, 'các cuộc cách mạng'], [/đông nam á/, 'văn minh đông nam'], [/trên đ[ấắ]t nước việt nam/, 'một số nền văn minh trên'], [/cộng đồng/, 'cộng đồng']],
  11: [[/cách mạng tư sản/, 'cách mạng tư'], [/chủ nghĩa xã hội/, 'chủ nghĩa xã'], [/giành độc lập/, 'quá trình'], [/chiến tranh bảo vệ/, 'chiến tranh bảo'], [/cải cách/, 'một số cuộc'], [/biển đông/, 'lịch sử bảo vệ']],
  12: [[/chiến tranh lạnh/, 'thế giới trong'], [/asean/, 'asean'], [/cách mạng tháng tám/, 'cách mạng tháng'], [/đổi mới/, 'công cuộc'], [/đối ngoại/, 'lịch sử đối'], [/hồ chí minh/, 'hồ chí minh']]
};

function topicFor(lesson, book, grade) {
  if (book.kind === 'chuyen-de') return grade.topics.find((t) => t.id.endsWith(`-chuyen-de-${lesson.number}`))?.id;
  const match = (text) => {
    const hits = TOPIC_RULES[grade.grade].filter(([pattern]) => pattern.test(fold(text)));
    if (hits.length !== 1) return undefined;
    return grade.topics.find((t) => fold(t.title).startsWith(hits[0][1]))?.id;
  };
  // Bài 19 of grade 9 sits in a 1945–1991 chapter but belongs to the 1976 topic.
  if (grade.grade === 9 && /^việt nam từ năm 1976/.test(fold(lesson.title))) return match(lesson.title);
  return lesson.type ? match(lesson.title) : (match(lesson.chapter) ?? match(lesson.title));
}

/**
 * Kết nối tri thức is the series the app teaches from (the teacher's grade picker reads it).
 * Each app lesson sits under the KNTT lesson that covers the same events in the grade the lesson
 * declares ("Khối 9", "Khối 11"). Keys: lesson number, or `chu-de-chung-<n>` for a chủ đề chung.
 * KNTT 9 merges some CTST lessons: Bài 12 = CTST 12 + 13, Bài 18 = CTST 20 + 21, Bài 20 = CTST 19 + 23.
 */
const KNTT_APP_LESSONS = {
  'kntt-lsdl-9': {
    1: ['bai-1-lien-xo'],
    2: ['bai-2-chau-au-my'],
    3: ['bai-3-chau-a'],
    4: ['bai-4-chien-tranh-the-gioi-2'],
    5: ['bai-5-phong-trao-1918-1930'],
    6: ['bai-6-nguyen-ai-quoc-thanh-lap-dang'],
    7: ['bai-7-phong-trao-1930-1939'],
    8: ['bai-8-cach-mang-thang-tam-1945'],
    9: ['bai-9-chien-tranh-lanh'],
    10: ['bai-10-lien-xo-dong-au-1945-1991'],
    11: ['bai-11-my-tay-au-1945-1991'],
    12: ['bai-12-my-la-tinh-1945-1991', 'bai-13-chau-a-1945-1991'],
    13: ['bai-14-xay-dung-bao-ve-chinh-quyen-1945-1946'],
    14: ['bai-15-khang-chien-chong-phap-1946-1950'],
    15: ['bai-16-khang-chien-chong-phap-1951-1954', 'dien-bien-phu-1954'],
    16: ['bai-17-viet-nam-1954-1965'],
    17: ['bai-18-viet-nam-1965-1975', 'chien-dich-ho-chi-minh-1975'],
    18: ['bai-20-trat-tu-the-gioi-moi-1991-nay', 'bai-21-nga-my-1991-nay'],
    19: ['bai-22-chau-a-1991-nay'],
    20: ['bai-19-viet-nam-1976-1991', 'bai-23-cong-cuoc-doi-moi-1991-nay'],
    21: ['bai-24-cach-mang-khkt-toan-cau-hoa'],
    'chu-de-chung-3': ['chu-de-3-chu-quyen-bien-dong']
  },
  'kntt-ls-11': {
    // Bài 7 covers the wars against Song, Mông – Nguyên, Siam (Rạch Gầm – Xoài Mút) and Qing (Ngọc Hồi – Đống Đa).
    7: ['khang-chien-mong-nguyen-vuon-khong', 'rach-gam-xoai-mut-1785', 'ngoc-hoi-ha-hoi-1789'],
    // Bài 8 covers the Lam Sơn uprising, which Chi Lăng – Xương Giang ended.
    8: ['chi-lang-xuong-giang-1427']
  }
};

/** CTST grade 9 has the app lessons written from the same book; KNTT links come from KNTT_APP_LESSONS. */
function appLessonsFor(book, lesson, appIds) {
  const kntt = KNTT_APP_LESSONS[book];
  if (kntt) {
    const ids = kntt[lesson.type ? `${lesson.type}-${lesson.number}` : lesson.number] ?? [];
    for (const id of ids) if (!appIds.includes(id)) throw new Error(`${book}: unknown app lesson ${id}`);
    return ids;
  }
  if (book !== 'ctst-lsdl-9') return undefined;
  if (lesson.type) return appIds.filter((id) => id.startsWith(`chu-de-${lesson.number}-`));
  const extra = { 16: 'dien-bien-phu-1954', 18: 'chien-dich-ho-chi-minh-1975' }[lesson.number];
  return appIds.filter((id) => id.startsWith(`bai-${lesson.number}-`) || id === extra);
}

function toBooks(raw, grades) {
  const appIds = fs.readdirSync(path.join(ROOT, 'content/compiled/lessons')).map((f) => f.replace(/\.json$/, '')).sort();
  const order = ['kntt', 'ctst', 'cd'];
  raw.sort((a, b) => order.indexOf(a.series) - order.indexOf(b.series) || (a.kind > b.kind ? -1 : a.kind < b.kind ? 1 : 0) || a.grade - b.grade);
  return raw.map((book) => {
    const id = bookId(book.series, book.grade, book.kind);
    const grade = grades.find((g) => g.grade === book.grade);
    if (!book.lessons.length) throw new Error(`Empty table of contents: ${id}`);
    return {
      id,
      series: SERIES[book.series],
      grade: book.grade,
      title: bookTitle(book.grade, book.kind),
      kind: book.kind,
      publisher: book.series === 'cd' ? DHSP : NXBGD,
      url: book.url,
      accessedDate: ACCESSED,
      verifiedBy: book.verifiedBy,
      tocSources: book.tocSources,
      ...(book.note ? { note: book.note } : {}),
      lessons: book.lessons.map((l) => {
        const kindKey = l.type ?? (book.kind === 'chuyen-de' ? 'cd' : 'bai');
        const topicId = topicFor(l, book, grade);
        const linked = appLessonsFor(id, l, appIds);
        return {
          id: `${id}-${kindKey}-${l.number}`,
          number: l.number,
          title: clean(l.title),
          chapter: clean(l.chapter),
          ...(l.pages ? { pages: l.pages } : {}),
          ...(topicId ? { topicIds: [topicId] } : {}),
          ...(linked?.length ? { appLessonIds: linked } : {})
        };
      })
    };
  });
}

/* ---------- source catalogue ---------- */

function updateSources(programs, books) {
  const file = path.join(ROOT, 'frontend/data/sources.json');
  const entry = (e) => ({ ...e, accessedDate: ACCESSED, disputed: false, disputedNote: '' });
  const added = [
    ...programs.map((p) =>
      entry({
        id: `curr-${p.id}`,
        title: p.title,
        authorOrPublisher: p.issuedBy,
        year: p.levels[0] === 'THCS' ? 2025 : 2022,
        url: p.url,
        type: 'van-ban-nha-nuoc',
        tier: 'A',
        tierReason: 'Văn bản quy phạm pháp luật của Bộ Giáo dục và Đào tạo.',
        whatItSupports: 'Chỉ dùng cho bản đồ chương trình (chủ đề, nội dung, yêu cầu cần đạt); không phải nguồn cho sự kiện trong bài học.',
        verification: `Đã đọc các tệp: ${p.textSources.join(' ; ')}`,
        licenseNote: 'Văn bản quy phạm pháp luật (Điều 15 Luật Sở hữu trí tuệ).'
      })
    ),
    ...books.map((b) =>
      entry({
        id: `curr-sgk-${b.id}`,
        title: `${b.title} - ${b.series}`,
        authorOrPublisher: b.publisher,
        year: null,
        url: b.url,
        type: 'sgk',
        tier: 'A',
        tierReason: 'Sách giáo khoa hiện hành.',
        whatItSupports: 'Chỉ danh mục (chương, số bài, tên bài); chưa đọc và không lưu nội dung bài học.',
        verification:
          b.verifiedBy === 'official'
            ? `Mục lục đọc từ nguồn của nhà phát hành: ${b.tocSources.join(' ; ')}`
            : `Mục lục đối chiếu từ trang tham khảo, chưa đọc từ nhà xuất bản: ${b.tocSources.join(' ; ')}`,
        licenseNote: 'Nội dung sách thuộc bản quyền của nhà xuất bản; chỉ ghi tên chương, tên bài.'
      })
    )
  ];
  const kept = readJson(file).filter((s) => !s.id.startsWith('curr-'));
  write(file, `${JSON.stringify([...kept, ...added], null, 2)}\n`);
}

/* ---------- main ---------- */

const files = {};
for (const [key, [name, url]] of Object.entries(PROGRAM_FILES)) files[key] = await cached(name, url);

const tables = parseGrades(pdfWordPages(files.thcs2018), pdfWordPages(files.tt13));
amend(tables);
const grades = toGrades(tables);
const books = toBooks(await textbooks(readJson(path.join(HERE, 'manual-toc.json'))), grades);
const map = { schemaVersion: '1.0.0', generatedAt: ACCESSED, notice: NOTICE, programs: PROGRAMS, grades, books };
write(path.join(ROOT, 'content/compiled/curriculum.json'), `${JSON.stringify(map, null, 2)}\n`);

const FIRST = /^\s*I\. ĐẶC ĐIỂM MÔN HỌC\s*$/;
const METHODS = /^\s*VI\. PHƯƠNG PHÁP GIÁO DỤC[^.]*$/;
const thcsText = pdfPages(files.thcs2018);
const thptText = pdfPages(files.tt13);
const amendedNote =
  '> Phần bảng nội dung lớp bên dưới đã áp dụng Thông tư 17/2025/TT-BGDĐT (phần Lịch sử). Phần chữ chung giữ theo bản gốc; phần Địa lí của bảng không được chép lại.';
write(
  path.join(ROOT, 'content/raw-sgk/curriculum/chuong-trinh-lich-su-va-dia-li-thcs.md'),
  programMarkdown(PROGRAMS[0], [amendedNote, prose(slice(thcsText, FIRST, /^\s*LỚP 6\s*$/))], tables, [6, 7, 8, 9], [prose(slice(thcsText, METHODS, null))])
);
write(
  path.join(ROOT, 'content/raw-sgk/curriculum/chuong-trinh-lich-su-thpt.md'),
  programMarkdown(PROGRAMS[1], [amendedNote, prose(slice(thptText, FIRST, /^\s*LỚP 10\s*$/))], tables, [10, 11, 12], [prose(slice(thptText, METHODS, null))])
);
updateSources(PROGRAMS, books);

for (const b of books) {
  const linked = b.lessons.filter((l) => l.topicIds).length;
  console.log(`${b.id.padEnd(18)} ${b.verifiedBy.padEnd(9)} lessons=${b.lessons.length} topics=${linked} app=${b.lessons.filter((l) => l.appLessonIds).length}`);
}
console.log(`topics per grade: ${grades.map((g) => `${g.grade}:${g.topics.length}`).join(' ')}`);
