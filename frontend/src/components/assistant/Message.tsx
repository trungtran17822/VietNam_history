import {
  ArrowUpRight, BookOpen, Check, ChevronRight, Copy, Square, ThumbsDown, ThumbsUp, Volume2,
} from 'lucide-react';
import { memo, useEffect, useEffectEvent, useRef, useState } from 'react';
import { closeOpenMarkup, parseBlocks, plainText, type ChatTurn, type Inline } from '../../lib/assistant-chat';
import type { AgentAction, AnswerMode } from '../../lib/copilot-agent';
import { MIN_THINKING_MS, pacedLength, safeCut } from '../../lib/stream-pacer';
import { TEACHER_HELP_TOPICS } from '../../lib/teacher-help';

const pageLabels: Record<string, string> = {
  '/teacher': 'Quản lý bài giảng', '/guide': 'Hướng dẫn', '/atlas': 'Atlas Việt Nam',
  '/copilot': 'Trợ lý soạn bài & ra đề', '/review': 'Tổng hợp & Luyện đề', '/practice': 'Luyện đề',
  '/lesson/$id': 'Bài giảng', '/lesson/$id/edit': 'Soạn bài', '/lesson/$id/preview': 'Xem trước bài giảng',
  '/lesson/$id/interactive': 'Tiến trình trên lớp',
};

export function pageTitle(route: string) {
  return pageLabels[route.replace(/^\/lesson\/[^/]+/, '/lesson/$id')] ?? 'Chạm Sử';
}

/** The assistant's picture is the app's own round seal, not a robot. */
export function BotAvatar({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={`assistant-avatar assistant-avatar--${size}`} aria-hidden="true">
      <img src="./logo-icon.png" alt="" draggable={false} />
    </span>
  );
}

function inline(runs: Inline[]) {
  return runs.map(({ kind, value }, index) => {
    if (kind === 'bold') return <strong key={index}>{value}</strong>;
    if (kind === 'code') return <code key={index}>{value}</code>;
    return value;
  });
}

const Answer = memo(function Answer({ text, titled = false }: { text: string; titled?: boolean }) {
  return <div className={titled ? 'assistant-answer assistant-answer--titled' : 'assistant-answer'}>
    {parseBlocks(text).map((block, i) => {
      if (block.kind === 'p') return <p key={i}>{inline(block.inline)}</p>;
      const List = block.kind;
      return <List key={i}>{block.items.map((line, j) => <li key={j}>{inline(line)}</li>)}</List>;
    })}
  </div>;
});

function ActionCard({ action, onAction }: { action: AgentAction; onAction: (action: AgentAction) => void }) {
  const guide = action.kind === 'guide';
  const Icon = guide ? BookOpen : ArrowUpRight;
  const topic = guide && TEACHER_HELP_TOPICS.find((item) => item.id === action.topicId);
  const destination = !guide ? pageTitle(action.to)
    : topic && topic.title !== action.label ? topic.title : 'Hướng dẫn sử dụng';
  return (
    <button type="button" className="assistant-action" aria-label={action.label} onClick={() => onAction(action)}>
      <Icon size={20} aria-hidden="true" />
      <span>{action.label}<small>{destination}</small></span>
      <ChevronRight size={17} aria-hidden="true" />
    </button>
  );
}

const MODE_LABEL: Record<AnswerMode, { short: string; hint: string }> = {
  ai: { short: 'AI', hint: 'Trả lời bởi trợ lý AI, dựa trên các bài học' },
  lookup: { short: 'Tra cứu bài học (ngoại tuyến)', hint: 'Em tra cứu trong các bài học trên máy, không dùng AI' },
  basic: { short: 'Hướng dẫn trên máy (ngoại tuyến)', hint: 'Câu trả lời từ bộ hướng dẫn trên máy, không dùng AI' },
};

/** Which engine wrote the answer, so a teacher can tell why two answers differ. */
export function ModeBadge({ mode }: { mode?: AnswerMode }) {
  if (!mode) return null;
  const { short, hint } = MODE_LABEL[mode];
  return <span className="assistant-mode" data-mode={mode} title={hint}><span className="sr-only">Nguồn trả lời: </span>{short}</span>;
}

const clock = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });

function UserBubble({ text, at }: { text: string; at?: number }) {
  return (
    <div className="assistant-row assistant-row--user">
      <div className="assistant-question">
        <p>{text}</p>
        {at !== undefined && <time>{clock.format(at)}</time>}
      </div>
    </div>
  );
}

// ---------- the answer that is being written right now ----------

type LiveProps = {
  question: string;
  /** Everything received so far. The view reveals it at an even pace, so a burst never looks like a jump. */
  text: string;
  /** The stream has ended (or was stopped): once everything is revealed, the answer settles into the history. */
  done: boolean;
  onStop: () => void;
  onSettled: (restoreFocus: boolean) => void;
};

export function LiveMessage({ question, text, done, onStop, onSettled }: LiveProps) {
  // Whole characters on screen; the frame loop keeps the exact (fractional) position in `progress`.
  const [shown, setShown] = useState(0);
  const [warming, setWarming] = useState(true);
  const latest = useRef({ text, done });
  latest.current = { text, done };
  const progress = useRef(0);
  const stop = useRef<HTMLButtonElement>(null);
  const settle = useEffectEvent(() => onSettled(document.activeElement === stop.current));

  // Reveal the text frame by frame, after a short "thinking" beat so the reply is seen coming, never popping in.
  // Reduced motion: show it as it arrives, with no typing effect and no wait.
  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    let frame = 0;
    let last = start;
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      const { text: target } = latest.current;
      if (reduced) {
        progress.current = target.length;
      } else if (now - start >= MIN_THINKING_MS) {
        const previous = target[Math.floor(progress.current) - 1] ?? '';
        progress.current = pacedLength(progress.current, target.length, dt, previous);
      }
      if (progress.current > 0) setWarming(false);
      const whole = Math.min(target.length, safeCut(target, Math.floor(progress.current)));
      setShown((n) => (n === whole ? n : whole));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  function showAll() {
    progress.current = text.length;
    setShown(text.length);
  }

  const finished = done && shown >= text.length;
  useEffect(() => { if (finished) settle(); }, [finished]);

  const visible = closeOpenMarkup(text.slice(0, shown));
  const thinking = (warming || !text) && !finished;
  return (
    <article className="assistant-turn">
      <UserBubble text={question} />
      <div className="assistant-row assistant-row--bot">
        <BotAvatar size="sm" />
        <div className="assistant-botcol">
          <div className="assistant-bubble" data-live="true">
            <span className="sr-only" role="status">Trợ lý đang soạn câu trả lời</span>
            {thinking
              ? <div className="assistant-thinking" aria-hidden="true"><i /><i /><i /><span>Em đang soạn câu trả lời…</span></div>
              : <div aria-hidden="true"><Answer text={visible} />{!finished && <span className="assistant-caret" />}</div>}
            {!done && (
              <div className="assistant-live-tools">
                <button ref={stop} type="button" aria-label="Dừng trả lời" title="Dừng trả lời" onClick={onStop}>
                  <Square size={14} aria-hidden="true" />Dừng
                </button>
              </div>
            )}
            {done && !finished && !thinking && (
              <div className="assistant-live-tools">
                <button ref={stop} type="button" aria-label="Hiện hết" title="Hiện ngay cả câu trả lời" onClick={showAll}>Hiện hết</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

// ---------- a finished turn ----------

type MessageProps = {
  turn: ChatTurn;
  onAction: (action: AgentAction) => void;
  reading: boolean;
  onRead?: () => void;
  onFeedback: (feedback: ChatTurn['feedback']) => void;
};

export function Message({ turn, onAction, reading, onRead, onFeedback }: MessageProps) {
  const { at, question, reply, feedback } = turn;
  const [copyStatus, setCopyStatus] = useState('');
  useEffect(() => {
    if (!copyStatus) return;
    const timer = window.setTimeout(() => setCopyStatus(''), 2400);
    return () => clearTimeout(timer);
  }, [copyStatus]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(plainText(reply.text));
      setCopyStatus('Đã chép');
    } catch {
      setCopyStatus('Không thể sao chép. Thầy/cô vui lòng kiểm tra quyền truy cập bộ nhớ tạm.');
    }
  }

  const copied = copyStatus === 'Đã chép';
  const ReadIcon = reading ? Square : Volume2;
  const readLabel = reading ? 'Dừng' : 'Đọc to';
  return (
    <article className="assistant-turn">
      {question && <UserBubble text={question} at={at} />}
      <div className="assistant-row assistant-row--bot">
        <BotAvatar size="sm" />
        <div className="assistant-botcol">
          <div className="assistant-bubble">
            <Answer text={reply.text} titled={reply.intent !== 'ai'} />
            {reply.actions.map((action) => (
              <ActionCard key={action.kind === 'guide' ? action.topicId : action.to} action={action} onAction={onAction} />
            ))}
            <div className="assistant-tools">
              <button type="button" aria-label={copied ? copyStatus : 'Sao chép'} title="Sao chép" onClick={copy}>
                {copied ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}
                {copied ? copyStatus : 'Sao chép'}
              </button>
              {onRead && <button type="button" aria-label={readLabel} title={readLabel} onClick={onRead}>
                <ReadIcon size={17} aria-hidden="true" />{readLabel}
              </button>}
              <button type="button" className="ml-auto" aria-label="Hữu ích" title="Hữu ích" aria-pressed={feedback === 'up'}
                onClick={() => onFeedback(feedback === 'up' ? undefined : 'up')}>
                <ThumbsUp size={17} aria-hidden="true" />
              </button>
              <button type="button" aria-label="Chưa đúng" title="Chưa đúng" aria-pressed={feedback === 'down'}
                onClick={() => onFeedback(feedback === 'down' ? undefined : 'down')}>
                <ThumbsDown size={17} aria-hidden="true" />
              </button>
            </div>
            <span className={copied ? 'sr-only' : 'assistant-error'}>{copyStatus}</span>
          </div>
          <div className="assistant-meta"><ModeBadge mode={reply.mode} /><time>{clock.format(at)}</time></div>
        </div>
      </div>
    </article>
  );
}
