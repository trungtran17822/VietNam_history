// The assistant's decision logic when the AI service is off or unreachable (UI-free, Vitest-tested).
//
// A teacher asks two kinds of things: "how do I use this button?" (answered by the help rules in `copilot-agent.ts`)
// and "what happened at Ngọc Hồi, and when?" (answered from the lessons' own on-device index, with citations).
// This module tells them apart, composes the lesson answer and says honestly when the lessons do not cover a question.
// The index search itself lives in `assistant-lookup.ts` (lazy: it pulls in the Edge-AI worker client); it is injected
// here so the logic stays pure. The same hits also ground the online AI (`groundingFromHits`).
import type { AgentLessonRef } from './agent-client';
import { askAgent, fold, relatedSuggestions, UI_WORDS, type AgentAction, type AgentContext, type AgentReply } from './copilot-agent';
import { TEACHER_HELP_TOPICS, type HelpTopic } from './teacher-help';

// ---------- what the lookup returns ----------

export interface LookupHit {
  id: string;
  kind: 'graph_node' | 'checkpoint';
  nodeType: string;
  title: string;
  /** The index's short excerpt (cut at ~120 characters). */
  snippet: string;
  score: number;
  target: { type: 'lesson' | 'atlas'; id: string; sceneId?: string };
}

export interface LookupResult {
  /** The guardrail refused the question (off-curriculum or a distortion of history/sovereignty): show this text as is. */
  refusal?: string;
  /** A verified FAQ answer (Tier 2 cache): shown as is. */
  verified?: { answer: string; citations: { label: string; target: LookupHit['target'] }[] };
  hits: LookupHit[];
}

export type Lookup = (question: string) => Promise<LookupResult>;

// ---------- app help or history? ----------

const ASKING = /\b(ai|nam nao|nam bao nhieu|vao nam|khi nao|luc nao|o dau|tai sao|vi sao|nguyen nhan|y nghia|dien bien|ket qua|dien ra|xay ra|la gi|la ai|thuoc (nuoc|ve)|nhu the nao|ra sao|bao nhieu|do ai|vai tro|boi canh|tom tat|noi dung|dien ra the nao)\b/;

const HISTORY_ENTITY = /\b(tran|chien dich|chien tranh|khoi nghia|khang chien|hiep dinh|hiep uoc|cach mang|trieu|vua|hoang de|tuong|nhan vat|quan (thanh|minh|nguyen|mong|tay son|phap|my|nhat|xiem|han)|doc lap|chu quyen|hoang sa|truong sa|lich su|su kien|nha (tran|le|nguyen|ly|ho|tay son|ngo|dinh|han|minh|thanh)|quang trung|nguyen hue|le loi|tran hung dao|ngo quyen|ho chi minh|dien bien phu|bach dang|chi lang|ngoc hoi|ha hoi|rach gam|xo viet|lien xo|chien tranh lanh|phat xit|dong minh|the ky|thang tam|thang loi)\b|\b(1[0-9]{3}|20[0-2][0-9])\b/;

/** A question about what happened, who did it, when or why (as opposed to how to use the app). */
export const isContentQuestion = (question: string) => {
  const q = fold(question);
  return HISTORY_ENTITY.test(q) && (ASKING.test(q) || /\b(1[0-9]{3})\b/.test(q) || !UI_WORDS.test(q));
};

export type QuestionKind = 'app' | 'content' | 'unclear';

/** Cheap first look: a UI word and no history question → app help; a history question → content; anything else → unclear (try the lessons first). */
export function classifyQuestion(question: string): QuestionKind {
  const q = fold(question);
  if (!q) return 'app';
  const content = isContentQuestion(question);
  if (UI_WORDS.test(q) && !content) return 'app';
  return content ? 'content' : 'unclear';
}

// ---------- is the lesson hit really about the question? ----------

/** Words and phrases that make a question a question, not a topic: they never show that a hit is relevant. */
const GENERIC = new Set([
  'the', 'nao', 'nay', 'kia', 'cua', 'cho', 'toi', 'em', 'thay', 'co', 'giup', 'hay', 'khong', 'duoc', 'lam', 'sao', 'gi', 'la', 'va', 'voi', 'mot', 'cac', 'nhung', 'trong', 'khi', 'nhu', 'can', 'muon', 'biet', 'xin',
  'ai', 'tai', 'vi', 'nam', 'luc', 'o', 'dau', 'bao', 'nhieu', 'ra', 'xay', 'vao', 'do', 'bi', 'tu', 'den', 'ta', 'chon', 'sau', 'truoc', 'vai', 'tro', 'boi', 'canh', 'thuoc', 've', 'nuoc'
]);
const GENERIC_PHRASES = /\b(nguyen nhan|y nghia|nam nao|tai sao|vi sao|nhu the nao|la ai|la gi|o dau|bao nhieu|dien ra|xay ra|ket qua|thuoc nuoc nao|tom tat|vai tro|boi canh|noi dung|thanh lap|len ngoi|ra doi|bat dau|ket thuc|xay dung|cai cach|bi danh|danh bai)\b/g;

const words = (s: string) => fold(s).split(' ').filter(Boolean);

/** The words that carry the topic of the question: names, places, years, events (in order). */
export function salientWords(question: string): string[] {
  const kept = fold(question).replace(GENERIC_PHRASES, ' ').split(' ').filter((w) => w.length >= 2 && !GENERIC.has(w));
  return kept.filter((w, i) => kept.indexOf(w) === i);
}

export type Relevance = 'good' | 'weak' | 'none';

/** Two neighbouring topic words of the question (a name such as "ngoc hoi") that also sit side by side in the text. */
function sharesPhrase(wanted: readonly string[], text: readonly string[]) {
  const pairs = new Set<string>();
  for (let i = 0; i + 1 < text.length; i++) pairs.add(`${text[i]} ${text[i + 1]}`);
  return wanted.some((w, i) => i + 1 < wanted.length && pairs.has(`${w} ${wanted[i + 1]}`));
}

/** How much of the question the best hits actually mention. The index always returns something; this says whether it is on topic. */
export function assessHits(question: string, hits: readonly LookupHit[]): { level: Relevance; coverage: number } {
  const wanted = salientWords(question);
  const nodes = hits.filter((h) => h.kind === 'graph_node').slice(0, 3);
  const use = nodes.length ? nodes : hits.slice(0, 3);
  if (!wanted.length || !use.length) return { level: 'none', coverage: 0 };
  const pooled = use.flatMap((h) => words(`${h.title} ${h.snippet}`));
  const topWords = words(`${use[0]!.title} ${use[0]!.snippet}`);
  const share = (text: readonly string[]) => wanted.filter((w) => text.includes(w)).length / wanted.length;
  const coverage = share(pooled);
  const topCovered = share(topWords);
  // A name ("ngoc hoi") must appear side by side in the best hit; loose single words match almost any lesson.
  const topHasName = wanted.length <= 1 ? topCovered > 0 : sharesPhrase(wanted, topWords);
  const poolHasName = wanted.length <= 1 ? coverage > 0 : sharesPhrase(wanted, pooled);
  const top = use[0]!.score;
  if (coverage >= 0.6 && topCovered >= 0.34 && top >= 0.3 && topHasName) return { level: 'good', coverage };
  if (coverage >= 0.5 && top >= 0.25 && poolHasName) return { level: 'weak', coverage };
  return { level: 'none', coverage };
}

// ---------- text from the lessons ----------

const SENTENCE_END = /[.!?…)”"]$/;

/** At most `max` characters, cut at a sentence end if there is one, else at a word with "…" (the index excerpts stop mid-word). */
export function tidyExcerpt(text: string, max = 320): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= max && SENTENCE_END.test(clean)) return clean;
  const slice = clean.slice(0, max);
  const stop = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (clean.length > max && stop > max * 0.4) return slice.slice(0, stop + 1);
  if (clean.length <= max) {
    // An index excerpt is cut at ~120 characters, often inside a word: drop that last piece.
    const whole = clean.length >= 100 ? clean.slice(0, Math.max(clean.lastIndexOf(' '), 1)) : clean;
    return `${whole.replace(/[,;:\s]+$/, '')}…`;
  }
  return `${slice.slice(0, Math.max(slice.lastIndexOf(' '), 1)).replace(/[,;:\s]+$/, '')}…`;
}

/** The fullest text we have for a hit: the lesson's own narration for that section when the lesson is on this device. */
export function hitText(hit: LookupHit, lessons: readonly AgentLessonRef[], max = 320): string {
  if (hit.target.type === 'lesson' && hit.target.sceneId) {
    const section = lessons.find((l) => l.id === hit.target.id)?.sections?.find((s) => s.id === hit.target.sceneId);
    if (section?.narration && section.narration.trim().length > hit.snippet.length) return tidyExcerpt(section.narration, max);
  }
  return tidyExcerpt(hit.snippet, max);
}

const SOVEREIGNTY_LINE = 'Quần đảo Hoàng Sa (thuộc TP. Đà Nẵng) và Quần đảo Trường Sa (thuộc tỉnh Khánh Hòa) là của Việt Nam.';
const asksSovereignty = (q: string) => /\b(hoang sa|truong sa)\b/.test(q);

const LABEL_MAX = 40;
const cut = (s: string, max = LABEL_MAX) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

function actionFor(target: LookupHit['target'], title: string, lessons: AgentContext['lessons']): AgentAction | null {
  if (target.type === 'atlas') return { kind: 'navigate', to: `/atlas?place=${encodeURIComponent(target.id)}`, label: cut(`Xem trên Atlas: ${title}`) };
  const lesson = lessons.find((l) => l.id === target.id);
  return lesson ? { kind: 'navigate', to: `/lesson/${lesson.id}`, label: cut(`Mở bài: ${lesson.title}`) } : null;
}

function uniqueActions(list: (AgentAction | null)[], max = 3): AgentAction[] {
  const seen = new Set<string>();
  const out: AgentAction[] = [];
  for (const a of list) {
    if (!a) continue;
    const key = a.kind === 'navigate' ? a.to : a.topicId;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out.slice(0, max);
}

const SOURCE_NOTE = 'Trích từ các bài học trong ứng dụng (nội dung minh họa, chưa được chuyên gia duyệt). Thầy/cô nên đối chiếu sách giáo khoa.';

export function missReply(question: string, ctx: Pick<AgentContext, 'lessons'>, topics: readonly HelpTopic[] = TEACHER_HELP_TOPICS): AgentReply {
  const wanted = salientWords(question);
  const related = ctx.lessons
    // Short words alone ("hồ", "lý") match too many titles: the shared words must add up to a real name.
    .map((l) => ({ l, hits: wanted.filter((w) => words(l.title).includes(w)).reduce((n, w) => n + w.length, 0) }))
    .filter((x) => x.hits >= 6)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 2);
  const actions: AgentAction[] = related.map(({ l }) => ({ kind: 'navigate', to: `/lesson/${l.id}`, label: cut(`Mở bài: ${l.title}`) }));
  actions.push({ kind: 'navigate', to: `/atlas?q=${encodeURIComponent(question.trim().slice(0, 60))}`, label: 'Tìm trong Atlas' });
  return {
    intent: 'lookup-miss',
    mode: 'lookup',
    text: `Em tìm trong các bài học hiện có nhưng chưa thấy nội dung khớp với câu hỏi này, nên em không dám trả lời bừa ạ. Thầy/cô thử hỏi cụ thể hơn theo tên sự kiện, nhân vật, địa danh hoặc mốc năm${related.length ? ', hoặc mở bài liên quan bên dưới' : ''}. Nếu muốn em trả lời rộng hơn thì cần bật trợ lý AI.`,
    actions: actions.slice(0, 3),
    suggestions: relatedSuggestions(question, ctx, topics),
  };
}

/** Turns lookup results into an answer with sources. Honest about weak matches; refusals from the guardrail are shown as they are. */
export function composeLookupReply(question: string, result: LookupResult, ctx: AgentContext, lessons: readonly AgentLessonRef[] = []): AgentReply {
  const q = fold(question);
  const base = { mode: 'lookup' as const, suggestions: relatedSuggestions(question, ctx) };

  if (result.refusal) return { ...base, intent: 'lookup', text: result.refusal, actions: [] };

  if (result.verified) {
    const actions = uniqueActions(result.verified.citations.map((c) => actionFor(c.target, c.label.replace(/^(Bài học|Atlas): /, ''), ctx.lessons)));
    return { ...base, intent: 'lookup', text: `${result.verified.answer}\n\n${SOURCE_NOTE}`, actions };
  }

  const { level } = assessHits(question, result.hits);
  if (level === 'none') return missReply(question, ctx);

  const nodes = result.hits.filter((h) => h.kind === 'graph_node');
  const ranked = nodes.length ? nodes : result.hits;
  const top = ranked[0]!;
  const wanted = salientWords(question);
  const related = (h: LookupHit) => wanted.some((w) => words(`${h.title} ${h.snippet}`).includes(w));
  const more = ranked.slice(1, 3).filter((h) => h.title !== top.title && related(h));
  const lead = level === 'weak'
    ? 'Em chưa thấy mục nào khớp hoàn toàn với câu hỏi. Mục gần nhất trong các bài học là:\n'
    : asksSovereignty(q) ? `${SOVEREIGNTY_LINE}\n` : '';
  const lines = [`${lead}**${top.title}**\n${hitText(top, lessons)}`];
  if (more.length) lines.push(`Mục liên quan: ${more.map((h) => `**${h.title}**`).join('; ')}.`);
  lines.push(SOURCE_NOTE);
  const actions = uniqueActions([top, ...more].map((h) => actionFor(h.target, h.title, ctx.lessons)));
  return { ...base, intent: 'lookup', text: lines.join('\n\n'), actions };
}

/**
 * The offline answer. App-help questions keep the rules in `askAgent`; history questions go to the lessons through
 * `lookup`; anything unclear tries the lessons first. A strong help-topic match is kept when the lessons have nothing.
 */
export async function answerOffline(question: string, ctx: AgentContext, topics: readonly HelpTopic[], lookup: Lookup, lessons: readonly AgentLessonRef[] = []): Promise<AgentReply> {
  const rules = askAgent(question, ctx, topics);
  const explicit: AgentReply['intent'][] = ['greet', 'where-am-i', 'open-atlas', 'make-exam', 'make-deck', 'open-lesson'];
  if (explicit.includes(rules.intent)) return rules;

  const kind = classifyQuestion(question);
  if (rules.intent === 'explain' && kind === 'app') return rules;
  if (rules.intent === 'fallback' && kind === 'app') return rules;

  let reply: AgentReply;
  try {
    reply = composeLookupReply(question, await lookup(question), ctx, lessons);
  } catch {
    return rules; // the index could not be read: the basic answer is still better than nothing
  }
  // The lessons have nothing: keep a matching help topic, unless the question was plainly about history (then say so).
  if (reply.intent === 'lookup-miss' && rules.intent === 'explain' && kind !== 'content') return rules;
  return reply;
}

// ---------- grounding for the online AI ----------

export interface GroundingItem {
  kind: 'lesson' | 'atlas';
  id: string;
  title: string;
  snippet: string;
}

/** The top lesson excerpts to send to the AI with a history question (a few hundred characters each, at most four). */
export function groundingFromHits(hits: readonly LookupHit[], lessons: readonly AgentLessonRef[], limit = 4): GroundingItem[] {
  const out: GroundingItem[] = [];
  for (const hit of hits) {
    if (out.length >= limit) break;
    if (hit.score < 0.2) continue;
    const text = hitText(hit, lessons, 300);
    if (!text) continue;
    const lessonTitle = hit.target.type === 'lesson' ? lessons.find((l) => l.id === hit.target.id)?.title : undefined;
    const title = lessonTitle && !hit.title.includes(lessonTitle) ? `${lessonTitle} — ${hit.title}` : hit.title;
    if (out.some((o) => o.kind === hit.target.type && o.id === hit.target.id && o.snippet === text)) continue;
    out.push({ kind: hit.target.type, id: hit.target.id, title: title.slice(0, 120), snippet: text });
  }
  return out;
}

/**
 * Grounding for one question, never slower than `timeoutMs` and never an error: when the index cannot be read (offline on a
 * first visit, slow phone) the AI simply answers without lesson excerpts. App-help questions skip the search.
 */
export async function groundingFor(question: string, search: (question: string) => Promise<LookupHit[]>, lessons: readonly AgentLessonRef[], timeoutMs = 1500): Promise<GroundingItem[]> {
  if (classifyQuestion(question) === 'app') return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const hits = await Promise.race([search(question), new Promise<LookupHit[]>((resolve) => { timer = setTimeout(() => resolve([]), timeoutMs); })]);
    return groundingFromHits(hits, lessons);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
