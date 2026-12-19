import { useNavigate, useRouterState } from '@tanstack/react-router';
import {
  ArrowUpRight, BookOpenText, MapPin, Maximize2, MessageCircleMore, Minimize2,
  ShieldCheck, Sparkle, Trash2, X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import { askAgent, STARTER_SUGGESTIONS, type AgentAction } from '../lib/copilot-agent';
import {
  clearChat, contextSuggestions, loadChat, MAX_TURNS, newTurn, saveChat, type ChatTurn, type SlashCommand,
} from '../lib/assistant-chat';
import { TEACHER_HELP_TOPICS } from '../lib/teacher-help';
import { getAllLessons } from '../lib/storage';
import { Composer } from './assistant/Composer';
import { Message, pageTitle } from './assistant/Message';
import { useVoice } from './assistant/useVoice';
import './assistant/assistant.css';

export default function TeacherAssistant() {
  const launcher = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      const key = 'cham_su_assistant_pulse';
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        launcher.current?.classList.add('assistant-pulse');
      }
    } catch { /* Skip the pulse when the session cannot be remembered. */ }

    function shortcut(event: KeyboardEvent) {
      if (event.key !== '/' || !(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return;
      const target = event.target;
      if (target instanceof HTMLElement && !dialog.current?.contains(target) &&
          (target.matches('input, textarea, select') || target.isContentEditable)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (dialog.current?.open) dialog.current.close();
      else setOpen(true);
    }
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  }, []);

  return (
    <>
      <button type="button" ref={launcher} className="teacher-assistant no-print" aria-label="Mở trợ lý giảng dạy"
        title="Trợ lý giảng dạy (Ctrl+/ hoặc Cmd+/)" aria-keyshortcuts="Control+/ Meta+/"
        aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <MessageCircleMore size={26} aria-hidden="true" />
        <Sparkle className="assistant-spark" size={15} fill="currentColor" aria-hidden="true" />
        <kbd aria-hidden="true">Ctrl+/</kbd>
      </button>
      {open && <ChatPanel dialog={dialog} onClose={() => {
        setOpen(false);
        launcher.current?.focus({ preventScroll: true });
      }} />}
    </>
  );
}

function ChatPanel({ dialog, onClose }: {
  dialog: RefObject<HTMLDialogElement | null>;
  onClose: () => void;
}) {
  const route = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [turns, setTurns] = useState(() => loadChat());
  const [streaming, setStreaming] = useState<string>();
  const [question, setQuestion] = useState('');
  const [notice, setNotice] = useState('');
  const ttsEnabled = isFeatureEnabled('enableOnDeviceTts');
  const voice = useVoice(setNotice, (text) => {
    setQuestion((value) => (value.trimEnd() + ' ' + text).trim().normalize('NFC').slice(0, 500));
    input.current?.focus();
  });
  const last = turns.at(-1);
  const greeting = useMemo(() => {
    if (last) return null;
    const reply = askAgent('', { route, lessons: [] });
    const contextual = contextSuggestions(route, STARTER_SUGGESTIONS);
    // Keep the dashboard's original shortcuts alongside the screen-specific questions.
    reply.suggestions = route === '/teacher' ? [...new Set([...contextual, ...STARTER_SUGGESTIONS])] : contextual;
    return reply;
  }, [route, last]);

  useLayoutEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    input.current?.focus();
    // Some phone keyboards only resize the visual viewport, leaving 100dvh unchanged.
    const view = window.visualViewport;
    if (!view) return;
    const fit = () => {
      if (view.scale !== 1) return;
      panel.style.setProperty('--visible-height', view.height + 'px');
      panel.style.setProperty('--keyboard', Math.max(0, innerHeight - view.height - view.offsetTop) + 'px');
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
    };
  }, [dialog]);

  // Follow the newest answer until the teacher scrolls up to read an earlier one.
  useLayoutEffect(() => {
    const viewport = history.current!;
    let follow = true;
    const scroll = () => {
      if (!follow) return;
      const answer = viewport.querySelector('.assistant-turn:last-child .assistant-bubble');
      if (!answer) return;
      // Don't let a long list of action cards push the entire answer out of sight.
      const top = answer.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      viewport.scrollTop += top - 36;
    };
    const track = () => { follow = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop < 24; };
    const observer = new ResizeObserver(scroll);
    observer.observe(viewport.firstElementChild!);
    observer.observe(viewport);
    viewport.addEventListener('scroll', track);
    scroll();
    return () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', track);
    };
  }, [last?.id]);

  function persist(next: ChatTurn[]) {
    setTurns(next);
    saveChat(next);
  }

  function submit(value: string) {
    const question = value.trim().normalize('NFC');
    if (!question) return;
    // Resolve lesson route templates before the agent matches the current screen by prefix.
    const lessonId = route.match(/^\/lesson\/([^/]+)/)?.[1];
    const current = lessonId && TEACHER_HELP_TOPICS.find((topic) =>
      topic.route?.replace('$id', () => lessonId) === route
    );
    const topics = current
      ? [{ ...current, route }, ...TEACHER_HELP_TOPICS.filter((topic) => topic !== current)]
      : TEACHER_HELP_TOPICS;
    const reply = askAgent(question, { route, lessons: getAllLessons() }, topics);
    const turn = newTurn(question, reply);
    voice.stop();
    setNotice('');
    persist([...turns, turn].slice(-MAX_TURNS));
    setStreaming(matchMedia('(prefers-reduced-motion: reduce)').matches ? undefined : turn.id);
    setQuestion('');
    input.current?.focus();
  }

  function clear() {
    voice.stop();
    clearChat();
    setTurns([]);
    setStreaming(undefined);
    setQuestion('');
    setNotice('Đã xóa cuộc trò chuyện trên máy này.');
    input.current?.focus();
  }

  function command({ run }: SlashCommand) {
    if (run.kind === 'ask') return submit(run.question);
    if (run.kind === 'clear') return clear();
    setQuestion('');
    input.current?.focus();
    if (!ttsEnabled) return setNotice('Tính năng đọc to đang tắt.');
    if (!last) return setNotice('Chưa có câu trả lời để đọc.');
    setStreaming(undefined);
    void voice.read(last);
  }

  function run(action: AgentAction) {
    dialog.current?.close();
    if (action.kind === 'guide') {
      void navigate({ to: '/guide', hash: action.topicId });
    } else {
      void navigate({ to: action.to });
    }
  }

  const sizeLabel = expanded ? 'Thu nhỏ' : 'Mở rộng';
  const SizeIcon = expanded ? Minimize2 : Maximize2;
  return (
    <dialog ref={dialog} aria-labelledby="assistant-title" onClose={onClose}
      className="assistant-panel no-print" data-expanded={expanded}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.defaultPrevented || e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          e.currentTarget.close();
        } else if (e.key === 'Tab') {
          const controls = e.currentTarget.querySelectorAll<HTMLElement>('button:enabled, input');
          const first = controls[0], last = controls[controls.length - 1];
          if (document.activeElement === (e.shiftKey ? first : last)) {
            e.preventDefault();
            (e.shiftKey ? last : first).focus();
          }
        }
      }}>
      <header className="assistant-header">
        <div className="flex items-center">
          <span className="assistant-emblem"><BookOpenText size={21} aria-hidden="true" /></span>
          <h2 id="assistant-title">Trợ lý giảng dạy</h2>
          <button type="button" aria-label={sizeLabel} title={sizeLabel} onClick={() => setExpanded(!expanded)}>
            <SizeIcon size={18} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Xóa cuộc trò chuyện" title="Xóa cuộc trò chuyện" disabled={!last} onClick={clear}>
            <Trash2 size={18} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Đóng trợ lý" title="Đóng trợ lý (Esc)" onClick={() => dialog.current?.close()}>
            <X size={22} aria-hidden="true" />
          </button>
        </div>
        <p><ShieldCheck size={16} aria-hidden="true" />Chạy ngay trên máy · không gửi câu hỏi ra ngoài</p>
      </header>
      <div className="assistant-location"><span><MapPin size={14} aria-hidden="true" />Đang ở: {pageTitle(route)}</span></div>
      <div className="assistant-history" ref={history}>
        <div className={greeting ? 'assistant-welcome' : undefined}>
          <div role="log" aria-live="polite" aria-busy={!!streaming} aria-label="Cuộc trò chuyện">
            {greeting && <div className="assistant-intro">
              <span className="assistant-emblem"><BookOpenText size={30} aria-hidden="true" /></span>
              <p>{greeting.text}</p>
            </div>}
            {turns.map((turn) => (
              <Message key={turn.id} turn={turn} streaming={turn.id === streaming}
                onFinish={(restoreFocus) => {
                  setStreaming(undefined);
                  if (restoreFocus) input.current?.focus();
                }} onAction={run}
                reading={voice.reading === turn.id} onRead={ttsEnabled ? () => void voice.read(turn) : undefined}
                onFeedback={(feedback) => persist(turns.map((item) => item.id === turn.id ? { ...item, feedback } : item))} />
            ))}
          </div>
          {!streaming && <div className="assistant-prompts" role="group" aria-label="Câu hỏi gợi ý" key={last?.id ?? route}>
            <p>{greeting ? 'Gợi ý cho thầy/cô' : 'Hỏi tiếp'}</p>
            <div>
              {(last?.reply.suggestions ?? greeting?.suggestions)?.map((suggestion) => (
                <button key={suggestion} type="button" aria-label={suggestion} onClick={() => submit(suggestion)}>
                  {suggestion}<ArrowUpRight size={16} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>}
        </div>
      </div>
      <Composer input={input} question={question} onChange={(value) => { setQuestion(value); setNotice(''); }}
        onSubmit={submit} onCommand={command} voice={voice} notice={notice} />
    </dialog>
  );
}
