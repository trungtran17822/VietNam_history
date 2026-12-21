// Teacher assistant chat core (UI-free, Vitest-tested): slash commands, route-aware suggestions, a tiny safe
// markdown parser for the agent's answers, word chunks for the typing effect and the on-device chat history.
// Everything is deterministic and offline: no text leaves the device (the history stays in this browser).
import { fold, type AgentAction, type AgentReply } from './copilot-agent';

// ---------- slash commands ----------

export interface SlashCommand {
  /** Typed form, e.g. `/de`. */
  cmd: string;
  label: string;
  hint: string;
  /** `ask` sends `question` to the agent; `clear` empties the chat; `read-last` reads the last answer aloud. */
  run: { kind: 'ask'; question: string } | { kind: 'clear' } | { kind: 'read-last' };
}

export const SLASH_COMMANDS: readonly SlashCommand[] = [
  { cmd: '/vitri', label: 'Tôi đang ở đâu?', hint: 'Giải thích trang hiện tại', run: { kind: 'ask', question: 'Tôi đang ở đâu?' } },
  { cmd: '/de', label: 'Tạo đề kiểm tra', hint: 'Mở công cụ ra đề theo mức nhận thức', run: { kind: 'ask', question: 'Tạo đề kiểm tra' } },
  { cmd: '/baigiang', label: 'Tạo bài trình chiếu', hint: 'Ghép sa bàn hoặc địa danh thành bài giảng', run: { kind: 'ask', question: 'Tạo bài giảng trình chiếu' } },
  { cmd: '/atlas', label: 'Mở Atlas', hint: 'Bản đồ Việt Nam và địa danh', run: { kind: 'ask', question: 'Mở Atlas' } },
  { cmd: '/saban', label: 'Xoay sa bàn', hint: 'Cách xoay, zoom và về góc nhìn gốc', run: { kind: 'ask', question: 'Xoay sa bàn thế nào?' } },
  { cmd: '/huongdan', label: 'Hướng dẫn từng nút', hint: 'Mở trang hướng dẫn đầy đủ', run: { kind: 'ask', question: 'Tôi bắt đầu từ đâu?' } },
  { cmd: '/doc', label: 'Đọc câu trả lời', hint: 'Đọc to câu trả lời gần nhất', run: { kind: 'read-last' } },
  { cmd: '/xoa', label: 'Xóa cuộc trò chuyện', hint: 'Xóa lịch sử trên thiết bị này', run: { kind: 'clear' } },
];

/** Commands whose name starts with what the teacher typed (`/` alone lists all). Empty unless the input starts with `/`. */
export function matchCommands(input: string): SlashCommand[] {
  const text = input.trimStart();
  if (!text.startsWith('/') || /\s/.test(text.trim())) return [];
  const typed = fold(text.slice(1));
  return SLASH_COMMANDS.filter((c) => fold(c.cmd.slice(1)).startsWith(typed));
}

/** The command the input names exactly (`/de`), or null. */
export const resolveCommand = (input: string) => SLASH_COMMANDS.find((c) => c.cmd === input.trim().toLowerCase()) ?? null;

// ---------- route-aware suggestions ----------

const BY_ROUTE: readonly { test: RegExp; items: readonly string[] }[] = [
  { test: /^\/lesson\/[^/]+\/edit/, items: ['Nút nào lưu bài?', 'Sửa biến số và hệ số ở đâu?', 'Xoay sa bàn thế nào?'] },
  { test: /^\/lesson\//, items: ['Xoay sa bàn thế nào?', 'Chạy mô phỏng thế nào?', 'Chiếu lên máy chiếu ra sao?'] },
  { test: /^\/atlas/, items: ['Tìm địa danh thế nào?', 'Mở bài giảng từ địa danh', 'Tôi đang ở đâu?'] },
  { test: /^\/copilot/, items: ['Tạo đề kiểm tra', 'Tạo bài giảng trình chiếu', 'Xuất nhiều mã đề thế nào?'] },
  { test: /^\/guide/, items: ['Tôi bắt đầu từ đâu?', 'Tạo đề kiểm tra', 'Mở Atlas'] },
  { test: /^\/teacher/, items: ['Tạo bài mới thế nào?', 'Mở lớp học thế nào?', 'Tạo đề kiểm tra'] },
];

/** Quick replies for the screen the teacher is on (falls back to the agent's starters). */
export function contextSuggestions(route: string, fallback: readonly string[]): string[] {
  return [...(BY_ROUTE.find((r) => r.test.test(route))?.items ?? fallback)];
}

// ---------- safe markdown ----------

export type Inline = { kind: 'text' | 'bold' | 'code'; value: string };
export type Block =
  | { kind: 'p'; inline: Inline[] }
  | { kind: 'ol' | 'ul'; items: Inline[][] };

/** Splits `**bold**` and `` `code` `` into runs. Everything else is plain text: the UI never injects HTML. */
export function parseInline(line: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > last) out.push({ kind: 'text', value: line.slice(last, m.index) });
    out.push(m[1] !== undefined ? { kind: 'bold', value: m[1] } : { kind: 'code', value: m[2]! });
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push({ kind: 'text', value: line.slice(last) });
  return out;
}

/** Paragraphs plus numbered (`1.`) and bulleted (`-`, `•`) lists, from the agent's plain answers. */
export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const ol = line.match(/^\d+[.)]\s+(.*)$/);
    const ul = line.match(/^[-•]\s+(.*)$/);
    const kind = ol ? 'ol' : ul ? 'ul' : null;
    const body = (ol ?? ul)?.[1] ?? line;
    const prev = blocks[blocks.length - 1];
    if (kind) {
      if (prev && prev.kind === kind) prev.items.push(parseInline(body));
      else blocks.push({ kind, items: [parseInline(body)] });
    } else blocks.push({ kind: 'p', inline: parseInline(body) });
  }
  return blocks;
}

/** Plain text of an answer (copy to clipboard, read aloud): markdown marks removed. */
export const plainText = (text: string) => text.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim();

// ---------- partial answers ----------

/**
 * A half-streamed answer may end inside `**bold**` or `` `code` ``. The parser only recognises closed marks, so the
 * unclosed opener (and anything after it on that line is kept as plain text) is hidden until its closer arrives.
 */
export function closeOpenMarkup(text: string): string {
  let out = text;
  if ((out.match(/\*\*/g) ?? []).length % 2) out = out.slice(0, out.lastIndexOf('**')) + out.slice(out.lastIndexOf('**') + 2);
  if ((out.match(/`/g) ?? []).length % 2) out = out.slice(0, out.lastIndexOf('`')) + out.slice(out.lastIndexOf('`') + 1);
  out = out.endsWith('*') && !out.endsWith('**') ? out.slice(0, -1) : out;
  // A list marker still being typed ("2", "2.", "-") would show as a stray paragraph, then jump into the list.
  return out.replace(/(^|\n)[ \t]*(\d{1,2}\.?|[-*•])[ \t]*$/, '$1');
}

// ---------- typing effect ----------

/** Word-by-word chunks of `text` for a streaming reveal (whitespace kept). The UI shows all at once for reduced motion. */
export function revealSteps(text: string, wordsPerStep = 2): string[] {
  const words = text.split(/(\s+)/).filter(Boolean);
  const steps: string[] = [];
  let acc = '';
  let count = 0;
  for (const part of words) {
    acc += part;
    if (!/^\s+$/.test(part) && ++count % wordsPerStep === 0) steps.push(acc);
  }
  if (acc && steps[steps.length - 1] !== acc) steps.push(acc);
  return steps;
}

// ---------- chat history (this device only) ----------

export interface ChatTurn {
  id: string;
  /** Empty for the greeting. */
  question: string;
  reply: Pick<AgentReply, 'intent' | 'text' | 'actions' | 'suggestions' | 'mode'>;
  at: number;
  feedback?: 'up' | 'down';
}

const HISTORY_KEY = 'history_sim_assistant_chat_v1';
export const MAX_TURNS = 40;

const isAction = (a: unknown): a is AgentAction => {
  const x = a as Partial<Record<string, unknown>> | null;
  return !!x && typeof x.label === 'string' && ((x.kind === 'navigate' && typeof x.to === 'string') || (x.kind === 'guide' && typeof x.topicId === 'string'));
};

function isTurn(t: unknown): t is ChatTurn {
  const x = t as Partial<ChatTurn> | null;
  return (
    !!x && typeof x.id === 'string' && typeof x.question === 'string' && typeof x.at === 'number' &&
    !!x.reply && typeof x.reply.text === 'string' && typeof x.reply.intent === 'string' &&
    Array.isArray(x.reply.actions) && x.reply.actions.every(isAction) &&
    Array.isArray(x.reply.suggestions) && x.reply.suggestions.every((s) => typeof s === 'string')
  );
}

export function loadChat(storage: Pick<Storage, 'getItem'> = localStorage): ChatTurn[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(HISTORY_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isTurn).slice(-MAX_TURNS) : [];
  } catch {
    return [];
  }
}

export function saveChat(turns: readonly ChatTurn[], storage: Pick<Storage, 'setItem' | 'removeItem'> = localStorage) {
  try {
    if (turns.length) storage.setItem(HISTORY_KEY, JSON.stringify(turns.slice(-MAX_TURNS)));
    else storage.removeItem(HISTORY_KEY);
  } catch {
    /* private mode or quota: the chat still works for this visit */
  }
}

export const clearChat = () => saveChat([]);

export function newTurn(question: string, reply: AgentReply, now = Date.now()): ChatTurn {
  return { id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`, question, reply: { intent: reply.intent, text: reply.text, actions: reply.actions, suggestions: reply.suggestions, ...(reply.mode ? { mode: reply.mode } : {}) }, at: now };
}
