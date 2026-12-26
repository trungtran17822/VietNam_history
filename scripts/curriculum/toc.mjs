/** Table-of-contents readers. Titles and structure only. */

const clean = (s) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—', hellip: '…' };
/** Named entities the pages use for Vietnamese letters (&agrave; …). */
const ACCENTS = { grave: '\u0300', acute: '\u0301', circ: '\u0302', tilde: '\u0303' };
export function decodeHtml(s) {
  return s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (all, name) => {
    if (name[0] === '#') return String.fromCodePoint(name[1] === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
    if (name in ENTITIES) return ENTITIES[name];
    const m = /^([a-zA-Z])(grave|acute|circ|tilde)$/.exec(name);
    return m ? (m[1] + ACCENTS[m[2]]).normalize('NFC') : all;
  });
}

const stripScripts = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '');

/** hoc10.vn book-content JSON → { lessons }. THCS books keep the history part and the common topics. */
export function fromHoc10(data, grade, kind) {
  const lessons = [];
  let part = grade >= 10 ? 'history' : 'none';
  let chapter = null;
  const walk = (node) => {
    const title = clean(node.title);
    let m;
    if (/^Phần Lịch sử$/i.test(title)) part = 'history';
    else if (/^Phần Địa lí$/i.test(title)) part = 'geography';
    else if (/^Chủ đề chung$/i.test(title)) part = 'common';
    else if (/^Bảng/i.test(title)) part = 'end';
    else if (kind === 'chuyen-de') {
      if ((m = /^Chuyên đề (\d+)\s*[.:]\s*(.+)$/i.exec(title))) {
        lessons.push({ number: Number(m[1]), title: m[2], chapter: 'Chuyên đề học tập' });
      }
      return;
    } else if (part === 'common' && (m = /^Chủ đề (\d+)\s*[.:]\s*(.+)$/i.exec(title))) {
      lessons.push({ type: 'chu-de-chung', number: Number(m[1]), title: m[2], chapter: 'Chủ đề chung' });
    } else if (part === 'history') {
      if ((m = /^B[àảa]i\s*(\d+)\s*[.:]\s*(.+)$/i.exec(title))) {
        lessons.push({ number: Number(m[1]), title: m[2], chapter });
      } else if (/^(Chương|Chủ đề)\s+\d+/i.test(title)) chapter = title;
    }
    (node.children ?? []).forEach(walk);
  };
  data.forEach(walk);
  return lessons;
}

/** vietjack.com index page: the plain-text list of chapters and lessons. */
export function fromVietjack(html, grade, kind) {
  const text = decodeHtml(stripScripts(html).replace(/<[^>]+>/g, ''));
  const lessons = [];
  let chapter = null;
  let seen = false;
  for (const raw of text.split('\n')) {
    const line = clean(raw);
    const m = /^(chủ đề chung|chủ đề|chương|bài|chuyên đề)\s*(\d+|[IVX]+\b)\s*[:.]\s*(.+)$/i.exec(line);
    if (!m) {
      if (seen && /^(Trang trước|Học .*với lời giải)/.test(line)) break;
      continue;
    }
    seen = true;
    const [, label, num, title] = m;
    const word = label.toLowerCase();
    const number = Number(num);
    if (kind === 'chuyen-de') {
      if (word === 'chuyên đề') lessons.push({ number, title, chapter: 'Chuyên đề học tập' });
    } else if (word === 'bài') lessons.push({ number, title, chapter });
    else if (word === 'chủ đề chung' || (grade === 9 && word === 'chủ đề')) {
      lessons.push({ type: 'chu-de-chung', number, title, chapter: 'Chủ đề chung' });
    } else chapter = line;
  }
  return lessons;
}

/** loigiaihay.com lesson links (cross-check only): number → titles. */
export function fromLoigiaihay(html) {
  const found = new Map();
  const links = /(?:title="|<strong>)\s*((?:Bài|BÀI|Chuyên đề)\s*(\d+)\s*[:.][^"<]*)(?:"|<\/strong>)/g;
  for (const m of stripScripts(html).matchAll(links)) {
    const title = clean(decodeHtml(m[1])).replace(/ SGK .*$/, '').replace(/^\S+(?: đề)?\s*\d+\s*[:.]\s*/, '');
    const number = Number(m[2]);
    found.set(number, [...(found.get(number) ?? []), title]);
  }
  return found;
}

const words = (s) =>
  new Set(
    s.toLowerCase().replace(/oá/g, 'óa').replace(/oà/g, 'òa').replace(/uỷ/g, 'ủy').replace(/kì/g, 'kỳ').match(/[\p{L}\p{N}]+/gu) ?? []
  );
/** Same title written differently: at least 80 % of the words are shared (Dice). */
function similar(a, b) {
  const [x, y] = [words(a), words(b)];
  const shared = [...x].filter((w) => y.has(w)).length;
  return (2 * shared) / (x.size + y.size) >= 0.8;
}

/** thi247.com book page (third source): the contents page copied from the book's PDF, history part only. number → titles. */
export function fromThi247(html) {
  const text = decodeHtml(stripScripts(html).replace(/<[^>]+>/g, '\n'));
  const found = new Map();
  let on = false;
  for (const raw of text.split('\n')) {
    const line = clean(raw);
    if (/giới thiệu đến bạn đọc|sưu tầm và giới thiệu/u.test(line)) on = true;
    else if (!on) continue;
    else if (/^Phần Địa l[ií]/iu.test(line) || /^(TÀI LIỆU CÙNG CHUYÊN MỤC|\[ads\])$/u.test(line)) break;
    const m = /^Bài\s*(\d+)\s*[.:]?\s+(.+?)\.?$/u.exec(line);
    if (m && !found.has(Number(m[1]))) found.set(Number(m[1]), [m[2]]);
  }
  return found;
}

/**
 * Check the vietjack titles against loigiaihay and, when given, thi247: two out of three.
 * A title that neither other site shares is replaced by thi247's wording when those two agree with each other.
 * Returns the lessons and a note that says what matched, what was replaced and what is still unsettled.
 */
export function crossCheck(lessons, lg, th) {
  const numbered = lessons.filter((l) => !l.type);
  const replaced = [];
  const differ = [];
  let seen = 0;
  const out = lessons.map((l) => {
    if (l.type) return l;
    const [a, b] = [lg.get(l.number) ?? [], th?.get(l.number) ?? []];
    if (!a.length && !b.length) return l;
    seen++;
    if ([...a, ...b].some((t) => similar(t, l.title))) return l;
    if (b.length && a.some((t) => similar(t, b[0]))) {
      replaced.push(l.number);
      return { ...l, title: b[0] };
    }
    differ.push(l.number);
    return l;
  });
  if (!seen) return { lessons, note: 'Chưa đối chiếu được tên bài với nguồn tham khảo khác.' };
  const ok = seen - replaced.length - differ.length;
  const head = th
    ? `Đối chiếu ba nguồn (vietjack.com, loigiaihay.com, thi247.com): ${ok}/${numbered.length} tên bài khớp ít nhất một nguồn khác.`
    : `Đối chiếu nguồn thứ hai (loigiaihay.com): khớp ${ok}/${numbered.length} tên bài.`;
  const swap = replaced.length ? ` Tên bài ${replaced.join(', ')} lấy theo loigiaihay.com và thi247.com (hai nguồn trùng nhau).` : '';
  const rest = differ.length ? ` ${th ? 'Chưa thống nhất' : 'Khác cách ghi'} ở bài: ${differ.join(', ')}.` : '';
  return { lessons: out, note: head + swap + rest };
}
