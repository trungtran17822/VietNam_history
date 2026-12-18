import {
  ArrowUpRight, BookOpen, BookOpenText, Check, ChevronRight, Copy, Square,
  ThumbsDown, ThumbsUp, UserRound, Volume2,
} from 'lucide-react';
import { memo, useEffect, useEffectEvent, useRef, useState } from 'react';
import { parseBlocks, plainText, revealSteps, type ChatTurn, type Inline } from '../../lib/assistant-chat';
import type { AgentAction } from '../../lib/copilot-agent';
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

function inline(runs: Inline[]) {
  return runs.map(({ kind, value }, index) => {
    if (kind === 'bold') return <strong key={index}>{value}</strong>;
    if (kind === 'code') return <code key={index}>{value}</code>;
    return value;
  });
}

const Answer = memo(function Answer({ text }: { text: string }) {
  return <div className="assistant-answer">
    {parseBlocks(text).map((block, i) => {
      if (block.kind === 'p') return <p key={i}>{inline(block.inline)}</p>;
      const List = block.kind;
      return <List key={i}>{block.items.map((line, j) => <li key={j}>{inline(line)}</li>)}</List>;
    })}
  </div>;
});

function Typing({ text, onFinish }: { text: string; onFinish: (restoreFocus: boolean) => void }) {
  const [visible, setVisible] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const finish = useEffectEvent(() => onFinish(document.activeElement === button.current));
  useEffect(() => {
    const steps = revealSteps(text, 2);
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let index = 0;
    const timer = window.setInterval(() => {
      if (++index >= steps.length) finish();
      else setVisible(steps[index - 1]);
    }, 35);
    const skip = () => { if (motion.matches) finish(); };
    motion.addEventListener('change', skip);
    return () => {
      clearInterval(timer);
      motion.removeEventListener('change', skip);
    };
  }, [text]);

  return <>
    <div aria-hidden="true"><Answer text={visible} /></div>
    <div className="assistant-typing">
      <span aria-hidden="true"><i /><i /><i /></span>Đang trả lời
      <button ref={button} type="button" aria-label="Bỏ qua" onClick={() => onFinish(true)}>Bỏ qua</button>
    </div>
  </>;
}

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

type MessageProps = {
  turn: ChatTurn;
  streaming: boolean;
  onFinish: (restoreFocus: boolean) => void;
  onAction: (action: AgentAction) => void;
  reading: boolean;
  onRead?: () => void;
  onFeedback: (feedback: ChatTurn['feedback']) => void;
};

const clock = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });

export function Message({ turn, streaming, onFinish, onAction, reading, onRead, onFeedback }: MessageProps) {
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

  const time = <time>{clock.format(at)}</time>;
  const copied = copyStatus === 'Đã chép';
  const ReadIcon = reading ? Square : Volume2;
  const readLabel = reading ? 'Dừng' : 'Đọc to';
  return (
    <article className="assistant-turn">
      <div className="assistant-question">
        <div className="assistant-meta">{time} Thầy/cô <UserRound size={16} aria-hidden="true" /></div>
        <p>{question}</p>
      </div>
      <div className="assistant-meta"><BookOpenText size={17} aria-hidden="true" />Chạm Sử {time}</div>
      <div className="assistant-bubble">
        {streaming ? <Typing text={reply.text} onFinish={onFinish} /> : <>
          <Answer text={reply.text} />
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
        </>}
      </div>
    </article>
  );
}
