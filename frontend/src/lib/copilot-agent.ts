// Teacher Copilot agent core: a deterministic, offline "chat agent" ($0 per turn, no personal data leaves the device).
// It reads a question, decides an intent, and answers with text plus ACTIONS the UI can run (open a page, open a guide topic).
// The UI (popup) only renders `AgentReply`; all decisions live here so they are unit-tested.
import { findTopics, TEACHER_HELP_TOPICS, type HelpTopic } from './teacher-help';

export type AgentAction =
  | { kind: 'navigate'; to: string; label: string }
  | { kind: 'guide'; topicId: string; label: string };

export interface AgentContext {
  /** Current hash route without `#`, e.g. `/teacher` or `/lesson/ngoc-hoi-ha-hoi-1789`. */
  route: string;
  /** Bundled/stored lessons the teacher can open (id + title). */
  lessons: readonly { id: string; title: string }[];
}

export interface AgentReply {
  intent: 'ai' | 'greet' | 'open-lesson' | 'open-atlas' | 'make-exam' | 'make-deck' | 'explain' | 'where-am-i' | 'fallback';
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

export function askAgent(question: string, ctx: AgentContext, topics: readonly HelpTopic[] = TEACHER_HELP_TOPICS): AgentReply {
  const q = fold(question);
  if (!q) return { intent: 'greet', text: 'Chào thầy/cô! Em là trợ lý của Chạm Sử, rất vui được đồng hành cùng thầy/cô hôm nay. Thầy/cô muốn em chỉ cách dùng một nút nào, hay mở giúp một trang ạ?', actions: [], suggestions: STARTER_SUGGESTIONS };

  if (/^(xin chao|chao|hello|hi)\b/.test(q)) return { intent: 'greet', text: 'Chào thầy/cô! Hôm nay em có thể giúp gì cho thầy/cô ạ?', actions: [], suggestions: STARTER_SUGGESTIONS };

  if (/(dang o dau|o trang nao|dang o trang|dang o man hinh)/.test(q)) {
    const hit = topics.find((t) => t.route && ctx.route.startsWith(t.route));
    return hit
      ? { intent: 'where-am-i', text: `Dạ, thầy/cô đang ở mục **${hit.title}** ạ.\n${stepsText(hit)}`, actions: [{ kind: 'guide', topicId: hit.id, label: 'Xem hướng dẫn đầy đủ' }], suggestions: STARTER_SUGGESTIONS }
      : { intent: 'where-am-i', text: `Thầy/cô đang ở trang ${ctx.route || '/'} ạ. Thầy/cô cứ hỏi em về một nút hay khu vực bất kỳ nhé.`, actions: [], suggestions: STARTER_SUGGESTIONS };
  }

  if (/(atlas|ban do)/.test(q) && /(mo|vao|xem|di den|chuyen)/.test(q)) {
    return { intent: 'open-atlas', text: 'Dạ, em mở Atlas Việt Nam giúp thầy/cô ngay đây nhé.', actions: [{ kind: 'navigate', to: '/atlas', label: 'Mở Atlas' }], suggestions: STARTER_SUGGESTIONS };
  }

  if (/\b(ra de|tao de|soan de|lam de|tao bai kiem tra|ra bai kiem tra|de thi|de kiem tra)\b/.test(q)) {
    return { intent: 'make-exam', text: 'Trang Trợ lý có công cụ tạo đề theo số câu và mức độ nhận thức, lại xuất được nhiều mã đề nữa ạ. Em mở trang đó giúp thầy/cô nhé.', actions: [{ kind: 'navigate', to: '/copilot', label: 'Mở công cụ tạo đề' }], suggestions: STARTER_SUGGESTIONS };
  }

  if (/(bai giang|deck|trinh chieu|trinh bay)/.test(q) && /(tao|ghep|soan|lam)/.test(q)) {
    return { intent: 'make-deck', text: 'Thầy/cô có thể ghép 2–4 sa bàn hoặc địa danh Atlas thành một bài trình chiếu ở trang Trợ lý đó ạ.', actions: [{ kind: 'navigate', to: '/copilot', label: 'Mở trang Trợ lý' }], suggestions: STARTER_SUGGESTIONS };
  }

  if (/\b(mo|vao|xem|day)\b/.test(q)) {
    const l = lessonMatch(q, ctx.lessons);
    if (l) return { intent: 'open-lesson', text: `Dạ, em mở bài "${l.title}" giúp thầy/cô ngay đây ạ.`, actions: [{ kind: 'navigate', to: `/lesson/${l.id}`, label: `Mở: ${l.title}` }], suggestions: STARTER_SUGGESTIONS };
  }

  const found = findTopics(question, topics, 3);
  if (found.length) {
    const [top, ...rest] = found;
    return {
      intent: 'explain',
      text: `${top!.title}\n${stepsText(top!)}`,
      actions: [{ kind: 'guide', topicId: top!.id, label: 'Xem trong Hướng dẫn' }, ...rest.map((t) => ({ kind: 'guide' as const, topicId: t.id, label: t.title }))],
      suggestions: STARTER_SUGGESTIONS,
    };
  }

  return {
    intent: 'fallback',
    text: 'Em chưa nắm rõ ý thầy/cô lắm, thầy/cô nói lại giúp em nhé. Thầy/cô có thể hỏi kiểu "nút … dùng để làm gì", "mở bài …", "tạo đề kiểm tra", hoặc mở trang Hướng dẫn để xem từng nút ạ.',
    actions: [{ kind: 'navigate', to: '/guide', label: 'Mở Hướng dẫn sử dụng' }],
    suggestions: STARTER_SUGGESTIONS,
  };
}
