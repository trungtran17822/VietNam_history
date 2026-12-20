import { useNavigate, useRouterState } from '@tanstack/react-router';
import {
  ArrowUpRight, MapPin, Maximize2, Minimize2, ShieldCheck, Trash2, X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import { AgentStreamError, checkAgentHealth, failureMessage, leadInFor, streamAgent } from '../lib/agent-client';
import { askAgent, STARTER_SUGGESTIONS, type AgentAction, type AgentReply, type AnswerMode } from '../lib/copilot-agent';
import { answerOffline, groundingFor } from '../lib/assistant-router';
import {
  clearChat, contextSuggestions, loadChat, MAX_TURNS, newTurn, saveChat, type ChatTurn, type SlashCommand,
} from '../lib/assistant-chat';
import { TEACHER_HELP_TOPICS } from '../lib/teacher-help';
import { getAllLessons } from '../lib/storage';
import { Composer } from './assistant/Composer';
import { ChatGlyph } from './assistant/ChatGlyph';
import { BotAvatar, LiveMessage, Message, pageTitle } from './assistant/Message';
import { useVoice } from './assistant/useVoice';
import './assistant/assistant.css';

export default function TeacherAssistant() {
  const launcher = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  // ChatPanel hands its animated "close" here so the Ctrl+/ shortcut closes the same way the X button does.
  const dismissRef = useRef<() => void>(() => {});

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
      if (dialog.current?.open) dismissRef.current();
      else setOpen(true);
    }
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  }, []);

  return (
    <>
      {/* A slim rail on the right edge, halfway down: the bot lives here; more quick tools can join it later. */}
      <aside className="assistant-rail no-print" aria-label="Công cụ nhanh" data-open={open}>
        <button type="button" ref={launcher} className="teacher-assistant" aria-label="Mở trợ lý giảng dạy"
          title="Trợ lý giảng dạy (Ctrl+/ hoặc Cmd+/)" aria-keyshortcuts="Control+/ Meta+/"
          aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
          <ChatGlyph size={22} />
          <span className="assistant-tip" aria-hidden="true">Hỏi trợ lý <kbd>Ctrl+/</kbd></span>
        </button>
      </aside>
      {open && <ChatPanel dialog={dialog} dismissRef={dismissRef} onClose={() => {
        setOpen(false);
        launcher.current?.focus({ preventScroll: true });
      }} />}
    </>
  );
}

function ChatPanel({ dialog, dismissRef, onClose }: {
  dialog: RefObject<HTMLDialogElement | null>;
  dismissRef: RefObject<() => void>;
  onClose: () => void;
}) {
  const route = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [turns, setTurns] = useState(() => loadChat());
  // The answer being written right now: `text` is all that has arrived, the bubble reveals it at an even pace.
  const [live, setLive] = useState<{ id: string; question: string; text: string; done: boolean; actions: AgentAction[]; intent: AgentReply['intent']; answerMode: AnswerMode }>();
  const [mode, setMode] = useState<'ai' | 'basic'>('basic');
  const [question, setQuestion] = useState('');
  const turnsRef = useRef(turns);
  const liveRef = useRef(live);
  const stopRef = useRef<AbortController>(undefined);
  turnsRef.current = turns;
  liveRef.current = live;
  const streaming = live?.id;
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

  useEffect(() => {
    let alive = true;
    void checkAgentHealth().then((on) => { if (alive) setMode(on ? 'ai' : 'basic'); });
    return () => {
      alive = false;
      // Closing the panel mid-answer: stop paying for tokens and keep what had arrived.
      stopRef.current?.abort();
      const pending = liveRef.current;
      if (pending?.text.trim()) saveChat([...turnsRef.current, newTurn(pending.question, { intent: pending.intent, mode: pending.answerMode, text: pending.text, actions: pending.actions, suggestions: [] })].slice(-MAX_TURNS));
    };
  }, []);

  /** Plays the closing animation, then really closes the dialog (at once with reduced motion). */
  function dismiss() {
    const panel = dialog.current;
    if (!panel?.open || panel.dataset.closing) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return panel.close();
    panel.dataset.closing = 'true';
    const finish = () => panel.close();
    panel.addEventListener('animationend', (e) => { if (e.target === panel) finish(); });
    setTimeout(finish, 320); // safety net when no animation event arrives
  }
  dismissRef.current = dismiss;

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
      const box = answer.getBoundingClientRect();
      const frame = viewport.getBoundingClientRect();
      // A short answer sits at the top; one taller than the window keeps its newest line in view while it is written.
      if (box.height + 52 <= frame.height) viewport.scrollTop += box.top - frame.top - 36;
      else viewport.scrollTop += Math.max(0, box.bottom - frame.bottom + 20);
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
  }, [last?.id, streaming]);

  function persist(next: ChatTurn[]) {
    setTurns(next);
    saveChat(next);
  }

  async function submit(value: string) {
    const asked = value.trim().normalize('NFC');
    if (!asked) return;
    if (liveRef.current) return setNotice('Em đang trả lời dở, thầy/cô chờ một chút hoặc bấm “Dừng” nhé.');
    // Resolve lesson route templates before the agent matches the current screen by prefix.
    const lessonId = route.match(/^\/lesson\/([^/]+)/)?.[1];
    const current = lessonId && TEACHER_HELP_TOPICS.find((topic) =>
      topic.route?.replace('$id', () => lessonId) === route
    );
    const topics = current
      ? [{ ...current, route }, ...TEACHER_HELP_TOPICS.filter((topic) => topic !== current)]
      : TEACHER_HELP_TOPICS;
    const lessons = getAllLessons();
    voice.stop();
    setNotice('');
    setQuestion('');
    input.current?.focus();

    const id = `live-${Date.now().toString(36)}`;
    const controller = new AbortController();
    stopRef.current = controller;
    setLive({ id, question: asked, text: '', done: false, actions: [], intent: 'ai', answerMode: 'ai' });
    const update = (change: (item: NonNullable<typeof live>) => NonNullable<typeof live>) =>
      setLive((item) => (item && item.id === id ? change(item) : item));
    try {
      // Lesson excerpts that match the question travel with it, so the AI answers from the lessons (local search, ≤ 1.5 s).
      const grounding = await groundingFor(asked, async (q) => (await import('../lib/assistant-lookup')).searchLessons(q), lessons);
      if (controller.signal.aborted) throw new AgentStreamError('aborted', failureMessage('aborted'));
      const result = await streamAgent(
        { question: asked, history: turnsRef.current.slice(-4), route, lessons, topics, grounding },
        { onText: (piece) => update((item) => ({ ...item, text: item.text + piece })), onAction: (action) => update((item) => ({ ...item, actions: [...item.actions, action] })) },
        { signal: controller.signal },
      );
      setMode('ai');
      // The model sometimes only points the way: give that answer a friendly lead-in.
      update((item) => ({ ...item, text: item.text.trim() ? item.text : leadInFor(result.actions), done: true }));
    } catch (error) {
      const reason = error instanceof AgentStreamError ? error.reason : 'error';
      if (reason === 'aborted') {
        // The teacher pressed Stop: keep what has been written (drop the answer when nothing was).
        update((item) => ({ ...item, text: item.text.trim() ? item.text : 'Dạ, em đã dừng lại rồi ạ. Thầy/cô cứ hỏi tiếp khi cần nhé.', done: true }));
        return;
      }
      // The AI is off or unreachable: history questions are answered from the lessons on this device, app questions by
      // the help rules; the answer says which one wrote it, and the teacher is told once, kindly.
      setMode('basic');
      const context = { route, lessons };
      const reply = await answerOffline(asked, context, topics, async (q) => (await import('../lib/assistant-lookup')).lookupLessons(q), lessons)
        .catch(() => askAgent(asked, context, topics));
      if (controller.signal.aborted) return update((item) => ({ ...item, text: item.text.trim() ? item.text : 'Dạ, em đã dừng lại rồi ạ. Thầy/cô cứ hỏi tiếp khi cần nhé.', done: true }));
      update((item) => ({ ...item, text: item.text.trim() ? item.text : reply.text, actions: item.text.trim() ? item.actions : reply.actions, intent: reply.intent, answerMode: item.text.trim() ? 'ai' : reply.mode ?? 'basic', done: true }));
      setNotice(failureMessage(reason));
    }
  }

  /** The answer is fully revealed: it becomes a normal turn in the history. */
  function settle(restoreFocus: boolean) {
    const item = liveRef.current;
    if (!item) return;
    setLive(undefined);
    stopRef.current = undefined;
    if (item.text.trim()) {
      const reply: AgentReply = { intent: item.intent, mode: item.answerMode, text: item.text.trim(), actions: item.actions, suggestions: contextSuggestions(route, STARTER_SUGGESTIONS) };
      persist([...turnsRef.current, newTurn(item.question, reply)].slice(-MAX_TURNS));
    }
    if (restoreFocus) input.current?.focus();
  }

  function clear() {
    voice.stop();
    stopRef.current?.abort();
    stopRef.current = undefined;
    setLive(undefined);
    clearChat();
    setTurns([]);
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
    void voice.read(last);
  }

  function run(action: AgentAction) {
    dismiss();
    if (action.kind === 'guide') {
      void navigate({ to: '/guide', hash: action.topicId });
    } else {
      // Some actions carry a query string (`/atlas?place=…`): hand it to the router as search params.
      const [path, query] = action.to.split('?');
      void navigate(query ? { to: path, search: Object.fromEntries(new URLSearchParams(query)) } : { to: action.to });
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
          dismiss();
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
          <BotAvatar size="md" />
          <div className="assistant-title">
            <h2 id="assistant-title">Trợ lý giảng dạy</h2>
            <span className="assistant-status-line">{mode === 'ai' ? 'Trợ lý AI · sẵn sàng trả lời' : 'Tra cứu bài học (ngoại tuyến) · chạy trên máy'}</span>
          </div>
          <button type="button" aria-label={sizeLabel} title={sizeLabel} onClick={() => setExpanded(!expanded)}>
            <SizeIcon size={18} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Xóa cuộc trò chuyện" title="Xóa cuộc trò chuyện" disabled={!last} onClick={clear}>
            <Trash2 size={18} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Đóng trợ lý" title="Đóng trợ lý (Esc)" onClick={dismiss}>
            <X size={22} aria-hidden="true" />
          </button>
        </div>
        <p><ShieldCheck size={16} aria-hidden="true" />{mode === 'ai'
          ? 'Câu hỏi được gửi tới dịch vụ AI để trả lời. Thầy/cô đừng nhập thông tin cá nhân của học sinh nhé.'
          : 'Trợ lý AI đang tắt: em tra cứu trong các bài học ngay trên máy, không gửi câu hỏi ra ngoài.'}</p>
      </header>
      <div className="assistant-location"><span><MapPin size={14} aria-hidden="true" />Đang ở: {pageTitle(route)}</span></div>
      <div className="assistant-history" ref={history}>
        <div className={greeting && !live ? 'assistant-welcome' : undefined}>
          <div role="log" aria-live="polite" aria-busy={!!live} aria-label="Cuộc trò chuyện">
            {greeting && !live && <div className="assistant-intro">
              <BotAvatar size="lg" />
              <p>{greeting.text}</p>
            </div>}
            {turns.map((turn) => (
              <Message key={turn.id} turn={turn} onAction={run}
                reading={voice.reading === turn.id} onRead={ttsEnabled ? () => void voice.read(turn) : undefined}
                onFeedback={(feedback) => persist(turns.map((item) => item.id === turn.id ? { ...item, feedback } : item))} />
            ))}
            {live && <LiveMessage key={live.id} question={live.question} text={live.text} done={live.done}
              onStop={() => { stopRef.current?.abort(); }} onSettled={settle} />}
          </div>
          {!streaming && <div className="assistant-prompts" role="group" aria-label="Câu hỏi gợi ý" key={last?.id ?? route}>
            <p>{greeting ? 'Thầy/cô có thể hỏi em' : 'Hỏi tiếp'}</p>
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
