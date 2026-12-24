/** Parses the programme PDFs (through `pdftotext -layout`) into prose blocks and two-column tables. */
import { execFileSync } from 'node:child_process';

const BULLET = /^[–\-+•]/;
const ITEM = /^([–\-+•]|[a-zđ]\)\s|\d+\.\s)/;

export function pdfPages(file) {
  const text = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return text
    .normalize('NFC')
    .split('\f')
    .map((page) =>
      page
        .split('\n')
        .map((line) => line.replace(/\s*CÔNG BÁO\/Số.*$/, '').trimEnd())
        .filter((line) => !/^\s*\d{1,3}\s*$/.test(line))
    );
}

/** Lines from the first one matching `from` up to (not including) the next one matching `to`, keeping page breaks. */
export function slice(pages, from, to) {
  const out = [];
  let on = false;
  for (const page of pages) {
    const part = [];
    for (const line of page) {
      if (!on && from && from.test(line)) on = true;
      else if (on && to && to.test(line)) {
        out.push(part);
        return out;
      }
      if (on) part.push(line);
    }
    if (part.length) out.push(part);
  }
  if (!on || to) throw new Error(`Section not found: ${from} … ${to}`);
  return out;
}

const isUpperHeading = (s) =>
  s.length > 3 &&
  !BULLET.test(s) &&
  !s.startsWith('(') &&
  !/\p{Ll}/u.test(s) &&
  (s.match(/\p{Lu}{2,}/gu)?.length ?? 0) >= 2;

const clean = (s) => s.replace(/\s+/g, ' ').trim();
const bare = (s) => clean(s.replace(/^[–\-+•]\s*/, ''));
const decode = (s) =>
  s.replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Every page as visual lines of positioned words (`pdftotext -bbox`), for the two-column tables. */
export function pdfWordPages(file) {
  const xml = execFileSync('pdftotext', ['-bbox', file, '-'], { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
  return xml
    .normalize('NFC')
    .split('<page ')
    .slice(1)
    .map((page) => {
      const height = Number(/height="([\d.]+)"/.exec(page)?.[1]);
      const boxes = [...page.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(
        (m) => ({ x0: Number(m[1]), y0: Number(m[2]), x1: Number(m[3]), y1: Number(m[4]), text: decode(m[5]) })
      );
      // TT 13/2022 draws its landscape pages sideways: turn them upright before reading columns.
      const long = boxes.filter((w) => w.text.length > 3);
      const sideways = long.filter((w) => w.y1 - w.y0 > w.x1 - w.x0).length > long.length / 2;
      // On those pages the gazette's running head stays upright: drop it before turning.
      const head = boxes.find((w) => w.text === 'CÔNG' && w.x1 - w.x0 > w.y1 - w.y0);
      const upright =
        sideways && head
          ? boxes.filter((w) => !(Math.abs(w.y0 - head.y0) < 2 && /^(CÔNG|BÁO\/Số|693|694\/Ngày|21-8-2022|\+)$/.test(w.text)))
          : boxes;
      const words = upright.map((w) =>
        sideways
          ? { x: height - w.y1, y: w.x0, h: w.x1 - w.x0, text: w.text }
          : { x: w.x0, y: w.y0, h: w.y1 - w.y0, text: w.text }
      );
      words.sort((a, b) => a.y - b.y || a.x - b.x);
      const lines = [];
      for (const word of words) {
        const line = lines.at(-1);
        if (line && word.y - line.y < 5) line.words.push(word);
        else lines.push({ y: word.y, h: word.h, words: [word] });
      }
      for (const line of lines) {
        line.words.sort((a, b) => a.x - b.x);
        line.text = line.words.map((w) => w.text).join(' ');
      }
      return lines.filter((line) => !/^\d{1,3}$/.test(line.text) && !line.text.startsWith('CÔNG BÁO/Số'));
    });
}

/** Visual lines from the first match of `from` up to the next match of `to`, keeping page breaks. */
export function sliceLines(pages, from, to) {
  const out = [];
  let on = false;
  for (const page of pages) {
    const part = [];
    for (const line of page) {
      if (!on && from.test(line.text)) on = true;
      else if (on && to && to.test(line.text)) {
        out.push(part);
        return out;
      }
      if (on) part.push(line);
    }
    if (part.length) out.push(part);
  }
  if (!on || to) throw new Error(`Section not found: ${from} … ${to}`);
  return out;
}

/** Left edge of the right-hand cell: the most common position of a bullet in the right half of the table. */
function splitX(lines) {
  const count = new Map();
  for (const line of lines) {
    for (const w of line.words) {
      if (/^[–-]$/.test(w.text) && w.x > 200) count.set(Math.round(w.x), (count.get(Math.round(w.x)) ?? 0) + 1);
    }
  }
  return [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
}

const SKIP = /^(Nội dung Yêu cầu cần đạt|LỚP \d+|CHUYÊN ĐỀ LỚP \d+|LỊCH SỬ|ĐỊA LÍ|CHỦ ĐỀ CHUNG)$/;

/** Table pages → [{ title, contents[], requirements[] }] */
export function parseTable(pages) {
  const topics = [];
  let topic = null;
  let headingY = null;
  let fallback = null;
  for (const page of pages) {
    const split = splitX(page) ?? fallback;
    fallback = split;
    let previousY = null;
    for (const { text, words, y, h } of page) {
      if (SKIP.test(text)) continue;
      const blankBefore = previousY === null || y - previousY > 1.5 * h;
      previousY = y;
      const left = words.filter((w) => split === null || w.x < split - 3).map((w) => w.text).join(' ');
      const right = words.filter((w) => split !== null && w.x >= split - 3).map((w) => w.text).join(' ');
      if (/^Chuyên đề \d+\.\d ?:/.test(text) || isUpperHeading(text) || (isUpperHeading(left) && !right)) {
        const title = clean(text.replace(/\s*\(\d\)$/, ''));
        if (headingY !== null && y - headingY < 1.8 * h) topic.title += ` ${title}`;
        else topics.push((topic = { title, contents: [], requirements: [] }));
        headingY = y;
        continue;
      }
      headingY = null;
      if (!topic) continue;
      if (left) {
        const last = topic.contents.at(-1);
        const starts =
          ITEM.test(left) || !last || (/^\p{Lu}/u.test(left) && (blankBefore || !ITEM.test(last)));
        if (starts) topic.contents.push(clean(left));
        else topic.contents[topic.contents.length - 1] = clean(`${last} ${left}`);
      }
      if (right) {
        const last = topic.requirements.at(-1);
        if (BULLET.test(right) || !last) topic.requirements.push(clean(right));
        else topic.requirements[topic.requirements.length - 1] = clean(`${last} ${right}`);
      }
    }
  }
  for (const t of topics) {
    t.contents = t.contents.map(bare).filter(Boolean);
    t.requirements = t.requirements.map(bare).filter(Boolean);
  }
  return topics;
}

/** Prose → Markdown. Blocks that are laid out in columns stay as preformatted text. */
export function prose(pages) {
  const blocks = [];
  let block = [];
  const flush = () => {
    if (block.length) blocks.push(block);
    block = [];
  };
  for (const page of pages) {
    for (const line of page) {
      if (line.trim()) block.push(line);
      else flush();
    }
  }
  flush();
  const out = [];
  for (const lines of blocks) {
    if (lines.some((l) => /\S {4,}\S/.test(l.trim()))) {
      out.push(['```text', ...lines, '```'].join('\n'));
      continue;
    }
    const margin = Math.min(...lines.map((l) => l.length - l.trimStart().length));
    let para = '';
    const push = () => {
      if (para) out.push(para);
      para = '';
    };
    for (const line of lines) {
      const text = clean(line);
      const indented = line.length - line.trimStart().length >= margin + 3;
      if (/^(VIII|VII|VI|V|IV|III|II|I)\.\s/.test(text)) {
        push();
        out.push(`## ${text}`);
      } else {
        if (BULLET.test(text) || /^(\d+(\.\d+)*\.|[a-zđ]\))\s/.test(text) || indented) push();
        para = para ? `${para} ${text}` : text;
      }
    }
    push();
  }
  // A paragraph cut by a page break continues in lower case.
  const joined = [];
  for (const part of out) {
    if (joined.length && /^\p{Ll}/u.test(part) && !/^[a-zđ]\)/.test(part) && !joined.at(-1).startsWith('```')) {
      joined[joined.length - 1] += ` ${part}`;
    } else joined.push(part);
  }
  return joined.join('\n\n');
}

export function tableMarkdown(topics) {
  return topics
    .map((t) =>
      [
        `#### ${t.title}`,
        ...(t.contents.length ? ['**Nội dung**', t.contents.map((c) => `- ${c}`).join('\n')] : []),
        ...(t.requirements.length ? ['**Yêu cầu cần đạt**', t.requirements.map((c) => `- ${c}`).join('\n')] : [])
      ].join('\n\n')
    )
    .join('\n\n');
}
