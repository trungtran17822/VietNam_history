import { useNavigate, useRouterState } from '@tanstack/react-router';
import { MessageCircleQuestion, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { askAgent, type AgentAction, type AgentReply } from '../lib/copilot-agent';
import { TEACHER_HELP_TOPICS } from '../lib/teacher-help';
import { getAllLessons } from '../lib/storage';

type Turn = { question: string; reply: AgentReply };

export default function TeacherAssistant() {
  const route = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<Turn[]>(() => [
    { question: '', reply: askAgent('', { route, lessons: [] }) }
  ]);

  useEffect(() => {
    if (!open) return;
    // Native modal dialogs keep Tab within the panel and restore the opener on close.
    dialog.current?.showModal();
    input.current?.focus();
  }, [open]);

  useEffect(() => {
    const log = history.current;
    if (open && log) log.scrollTop = log.scrollHeight;
  }, [open, turns]);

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
    setTurns((previous) => [...previous, { question, reply }]);
    setQuestion('');
    input.current?.focus();
  }

  function run(action: AgentAction) {
    dialog.current?.close();
    if (action.kind === 'guide') {
      void navigate({ to: '/guide', hash: action.topicId });
    } else {
      void navigate({ to: action.to });
    }
  }

  return (
    <>
      <button type="button" className="teacher-assistant no-print fixed bottom-4 right-4 z-40 grid size-12 place-items-center rounded-full border border-[#E6C77A] bg-[#0A2920] text-white shadow-lg hover:bg-lacquer focus-visible:outline-action"
        aria-label="Mở trợ lý giảng dạy" title="Trợ lý giảng dạy" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen(true)}>
        <MessageCircleQuestion aria-hidden="true" />
      </button>
      {open && (
        <dialog ref={dialog} aria-labelledby="assistant-title" onClose={() => setOpen(false)}
          onKeyDown={(e) => {
            e.stopPropagation();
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
          }}
          className="no-print fixed inset-auto right-3 bottom-3 m-0 flex h-[min(36rem,calc(100dvh-1.5rem))] max-h-none w-[min(24rem,calc(100vw-1.5rem))] max-w-none flex-col overflow-hidden rounded-xl border border-rule bg-card text-ink shadow-xl backdrop:bg-black/25">
          <header className="flex items-center justify-between gap-2 bg-[#0A2920] px-4 py-2">
            <h2 id="assistant-title" className="text-lg font-semibold text-white">Trợ lý giảng dạy</h2>
            <button type="button" className="grid size-11 place-items-center rounded-lg text-white hover:bg-white/15 focus-visible:outline-white"
              aria-label="Đóng trợ lý" onClick={() => dialog.current?.close()}><X aria-hidden="true" /></button>
          </header>
          <div ref={history} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-sm [overflow-wrap:anywhere]">
            <div role="log" aria-live="polite" aria-label="Cuộc trò chuyện" className="space-y-4">
              {turns.map(({ question, reply }, index) => (
                <div key={index} className="space-y-2">
                  {question && <p className="ml-auto w-fit max-w-[90%] rounded-xl bg-lacquer px-3 py-2 text-white">{question}</p>}
                  <p className="whitespace-pre-line leading-relaxed">{reply.text.replace('mức Bloom', 'mức độ nhận thức')}</p>
                  {reply.actions.map((action) => (
                    <button type="button" key={action.kind === 'guide' ? action.topicId : action.to}
                      className="btn btn-secondary w-full" onClick={() => run(action)}>{action.label}</button>
                  ))}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Câu hỏi gợi ý">
              {turns[turns.length - 1].reply.suggestions.map((suggestion) => (
                <button key={suggestion} type="button" className="chip" onClick={() => submit(suggestion)}>{suggestion}</button>
              ))}
            </div>
          </div>
          <form className="flex gap-2 border-t border-rule p-3" onSubmit={(e) => { e.preventDefault(); submit(question); }}>
            <input ref={input} className="field min-w-0" aria-label="Câu hỏi cho trợ lý" placeholder="Thầy cô muốn làm gì?"
              value={question} maxLength={500} onChange={(e) => setQuestion(e.target.value)} />
            <button type="submit" className="btn btn-primary !px-3" disabled={!question.trim()} aria-label="Gửi câu hỏi"><Send size={18} aria-hidden="true" /></button>
          </form>
        </dialog>
      )}
    </>
  );
}
