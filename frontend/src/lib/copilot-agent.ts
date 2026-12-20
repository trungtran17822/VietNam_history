// Teacher Copilot agent core: a deterministic, offline "chat agent" ($0 per turn, no personal data leaves the device).
// It reads a question, decides an intent, and answers with text plus ACTIONS the UI can run (open a page, open a guide topic).
// The UI (popup) only renders `AgentReply`; all decisions live here so they are unit-tested.
import { TEACHER_HELP_TOPICS, type HelpTopic } from './teacher-help';

export type AgentAction =
  | { kind: 'navigate'; to: string; label: string }
  | { kind: 'guide'; topicId: string; label: string };

export type AnswerMode = 'ai' | 'lookup' | 'basic';

export interface AgentContext {
  /** Current hash route without `#`, e.g. `/teacher` or `/lesson/ngoc-hoi-ha-hoi-1789`. */
  route: string;
  /** Bundled/stored lessons the teacher can open (id + title). */
  lessons: readonly { id: string; title: string }[];
}

export interface AgentReply {
  intent: 'ai' | 'greet' | 'open-lesson' | 'open-atlas' | 'make-exam' | 'make-deck' | 'explain' | 'where-am-i' | 'fallback' | 'lookup' | 'lookup-miss';
  /** Who wrote the answer: the AI service, the on-device lesson lookup, or the basic app-help rules. */
  mode?: AnswerMode;
  text: string;
  actions: AgentAction[];
  /** Quick replies the popup shows as chips. */
  suggestions: string[];
}

export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

export const STARTER_SUGGESTIONS = [
  'Tôi bắt đầu từ đâu?',
  'Xoay sa bàn thế nào?',
  'Tạo đề kiểm tra',
  'Mở Atlas',
];

const stepsText = (t: HelpTopic) => `${t.purpose}\n${t.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`;

function lessonMatch(q: string, lessons: AgentContext['lessons']) {
  const words = q.split(' ').filter((w) => w.length > 2);
  let best: { id: string; title: string; hits: number } | null = null;
  for (const l of lessons) {
    const t = fold(l.title);
    const hits = words.filter((w) => t.includes(w)).length + (q.includes(fold(l.id)) ? 3 : 0);
    if (hits > 0 && (!best || hits > best.hits)) best = { ...l, hits };
  }
  return best && best.hits >= 2 ? best : null;
}

/** "Mở …", "xem …", "cho em xem …": the teacher asks to go somewhere, as opposed to asking a question that mentions a word like "vào". */
export const isOpenRequest = (q: string) =>
  /^(xin |vui long |lam on |hay |giup |nho |em oi |co oi |thay oi )*(em |toi |thay |co )?(giup |cho )?(mo|vao (bai|trang|atlas|ban do)|xem|day|chuyen (den|toi|sang)|di (den|toi)|dan (toi|den)|cho (em|toi|thay|co) xem)\b/.test(q)
  || /\b(mo|vao) (giup|cho|ho) /.test(q);

/** An action verb next to "đề": "tạo đề", "ra đề thi". A bare "đề thi năm 2024 hỏi gì" is a content question, not a request. */
const wantsExam = (q: string) =>
  /\b(ra|tao|soan|xuat|sinh|chuan bi) (\w+ ){0,1}(de|de thi|de kiem tra|bai kiem tra)\b/.test(q) // "de" is also "để": only right after a making verb
  || /\b(lam|in) (\w+ ){0,1}(de thi|de kiem tra|bai kiem tra)\b/.test(q)
  || /^(de thi|de kiem tra|ra de|tao de)$/.test(q);

const wantsDeck = (q: string) =>
  /\b(tao|ghep|soan|xuat|chuan bi) (\w+ ){0,2}(bai giang|bai trinh chieu|trinh chieu|deck)\b/.test(q)
  || /^(bai giang trinh chieu|trinh chieu)$/.test(q);

/** Words that show a question is about the app itself (a button, the sa bàn, saving…). */
export const UI_WORDS = /\b(nut|bam|click|menu|man hinh|giao dien|sa ban|xoay|phong to|thu nho|zoom|goc nhin|luu|xuat|dang nhap|dang xuat|tai khoan|ma lop|phien lop|lop hoc|may chieu|cai dat|tuy chon|soan bai|tao bai|chinh sua|bien so|he so|chay mo phong|phat hanh|ban nhap|huong dan|cach dung|su dung|trang nay)\b/;

const WEAK_WORDS = new Set(['the', 'nao', 'nay', 'kia', 'cua', 'cho', 'toi', 'em', 'thay', 'co', 'giup', 'hay', 'khong', 'duoc', 'lam', 'sao', 'gi', 'la', 'va', 'voi', 'mot', 'cac', 'nhung', 'trong', 'khi', 'nhu', 'can', 'muon', 'biet', 'xin', 'khac', 'nhieu', 'ra', 'vao', 'tren', 'duoi', 'cung', 'nay', 'de', 'den', 'tu', 'se', 'da', 'dang', 'bai', 'trang', 'muc']);

/**
 * How well a help topic answers a question. Whole words only: the old substring match let "la" or "ai" hit any text and
 * sent history questions to unrelated buttons. A keyword phrase counts most, then title words, then a few body words.
 */
export function ruleScore(topic: HelpTopic, question: string): number {
  const q = fold(question);
  if (!q) return 0;
  const padded = ` ${q} `;
  const asked = [...new Set(q.split(' ').filter((w) => w.length >= 3 && !WEAK_WORDS.has(w)))];
  let score = 0;
  for (const k of topic.keywords) {
    const fk = fold(k);
    if (fk.length >= 3 && padded.includes(` ${fk} `)) score += 8 + fk.split(' ').length;
  }
  const title = new Set(fold(topic.title).split(' '));
  const body = new Set(fold(`${topic.purpose} ${topic.steps.join(' ')}`).split(' '));
  let bodyHits = 0;
  for (const w of asked) {
    if (title.has(w)) score += 3;
    else if (body.has(w) && w.length >= 4) bodyHits += 1;
  }
  return score + Math.min(bodyHits, 3);
}

/** A keyword phrase or two title words answer a question; one title word is enough only when the question is plainly about the app. */
export const explainThreshold = (question: string) => (UI_WORDS.test(fold(question)) ? 3 : 7);
function strongTopics(question: string, topics: readonly HelpTopic[], limit: number) {
  const min = explainThreshold(question);
  return topics
    .map((t) => ({ t, s: ruleScore(t, question) }))
    .filter((x) => x.s >= min)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.t);
}

/** True when the offline rules know a help topic for this question (used by the router to tell app help from history). */
export const hasStrongTopic = (question: string, topics: readonly HelpTopic[] = TEACHER_HELP_TOPICS) => strongTopics(question, topics, 1).length > 0;

/** 2–3 chips that fit the words of the question: lessons by title, help topics by title (never a random starter list). */
export function relatedSuggestions(question: string, ctx: Pick<AgentContext, 'lessons'>, topics: readonly HelpTopic[] = TEACHER_HELP_TOPICS): string[] {
  const words = fold(question).split(' ').filter((w) => w.length > 2 && !WEAK_WORDS.has(w));
  const out: string[] = [];
  if (words.length) {
    const lessons = ctx.lessons
      .map((l) => ({ l, hits: words.filter((w) => fold(l.title).includes(w)).length }))
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 2);
    for (const { l } of lessons) out.push(`Mở bài ${l.title}`);
    const found = topics
      .map((t) => ({ t, s: words.filter((w) => fold(t.title).includes(w)).length }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 2);
    for (const { t } of found) out.push(`${t.title}?`);
  }
  for (const s of STARTER_SUGGESTIONS) if (out.length < 3 && !out.includes(s)) out.push(s);
  return out.slice(0, 3);
}

const reply = (r: Omit<AgentReply, 'mode'>): AgentReply => ({ ...r, mode: 'basic' });

export function askAgent(question: string, ctx: AgentContext, topics: readonly HelpTopic[] = TEACHER_HELP_TOPICS): AgentReply {
  const q = fold(question);
  if (!q) return reply({ intent: 'greet', text: 'Chào thầy/cô! Em là trợ lý của Chạm Sử, rất vui được đồng hành cùng thầy/cô hôm nay. Thầy/cô muốn em chỉ cách dùng một nút nào, hay mở giúp một trang ạ?', actions: [], suggestions: STARTER_SUGGESTIONS });

  if (/^(xin chao|chao|hello|hi)\b/.test(q) && q.split(' ').length <= 6) return reply({ intent: 'greet', text: 'Chào thầy/cô! Hôm nay em có thể giúp gì cho thầy/cô ạ?', actions: [], suggestions: STARTER_SUGGESTIONS });

  if (/(dang o dau|o trang nao|dang o trang|dang o man hinh)/.test(q)) {
    const hit = topics.find((t) => t.route && ctx.route.startsWith(t.route));
    return hit
      ? reply({ intent: 'where-am-i', text: `Dạ, thầy/cô đang ở mục **${hit.title}** ạ.\n${stepsText(hit)}`, actions: [{ kind: 'guide', topicId: hit.id, label: 'Xem hướng dẫn đầy đủ' }], suggestions: STARTER_SUGGESTIONS })
      : reply({ intent: 'where-am-i', text: `Thầy/cô đang ở trang ${ctx.route || '/'} ạ. Thầy/cô cứ hỏi em về một nút hay khu vực bất kỳ nhé.`, actions: [], suggestions: STARTER_SUGGESTIONS });
  }

  if (/\b(atlas|ban do)\b/.test(q) && isOpenRequest(q)) {
    return reply({ intent: 'open-atlas', text: 'Dạ, em mở Atlas Việt Nam giúp thầy/cô ngay đây nhé.', actions: [{ kind: 'navigate', to: '/atlas', label: 'Mở Atlas' }], suggestions: STARTER_SUGGESTIONS });
  }

  if (wantsExam(q)) {
    return reply({ intent: 'make-exam', text: 'Trang Trợ lý có công cụ tạo đề theo số câu và mức độ nhận thức, lại xuất được nhiều mã đề nữa ạ. Em mở trang đó giúp thầy/cô nhé.', actions: [{ kind: 'navigate', to: '/copilot', label: 'Mở công cụ tạo đề' }], suggestions: STARTER_SUGGESTIONS });
  }

  if (wantsDeck(q)) {
    return reply({ intent: 'make-deck', text: 'Thầy/cô có thể ghép 2–4 sa bàn hoặc địa danh Atlas thành một bài trình chiếu ở trang Trợ lý đó ạ.', actions: [{ kind: 'navigate', to: '/copilot', label: 'Mở trang Trợ lý' }], suggestions: STARTER_SUGGESTIONS });
  }

  if (isOpenRequest(q)) {
    const l = lessonMatch(q, ctx.lessons);
    if (l) return reply({ intent: 'open-lesson', text: `Dạ, em mở bài "${l.title}" giúp thầy/cô ngay đây ạ.`, actions: [{ kind: 'navigate', to: `/lesson/${l.id}`, label: `Mở: ${l.title}` }], suggestions: STARTER_SUGGESTIONS });
  }

  const found = strongTopics(question, topics, 3);
  if (found.length) {
    const [top, ...rest] = found;
    return reply({
      intent: 'explain',
      text: `${top!.title}\n${stepsText(top!)}`,
      actions: [{ kind: 'guide', topicId: top!.id, label: 'Xem trong Hướng dẫn' }, ...rest.map((t) => ({ kind: 'guide' as const, topicId: t.id, label: t.title }))],
      suggestions: STARTER_SUGGESTIONS,
    });
  }

  return reply({
    intent: 'fallback',
    text: 'Em chưa hiểu rõ ý thầy/cô lắm ạ. Em trả lời được hai nhóm câu hỏi: cách dùng ứng dụng (nút, trang, sa bàn, Atlas, ra đề) và kiến thức trong các bài học (sự kiện, nhân vật, địa danh, năm). Thầy/cô nói rõ hơn một chút, hoặc chọn một gợi ý bên dưới nhé.',
    actions: [{ kind: 'navigate', to: '/guide', label: 'Mở Hướng dẫn sử dụng' }],
    suggestions: relatedSuggestions(question, ctx, topics),
  });
}
