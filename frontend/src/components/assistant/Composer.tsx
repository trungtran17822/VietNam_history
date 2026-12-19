import { CornerDownLeft, HardDrive, Mic, Send, Square, X } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { matchCommands, resolveCommand, type SlashCommand } from '../../lib/assistant-chat';
import type { useVoice } from './useVoice';

type Props = {
  input: RefObject<HTMLInputElement | null>;
  question: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onCommand: (command: SlashCommand) => void;
  voice: ReturnType<typeof useVoice>;
  notice: string;
};

export function Composer({ input, question, onChange, onSubmit, onCommand, voice, notice }: Props) {
  const [dismissed, setDismissed] = useState(false);
  const [index, setIndex] = useState(0);
  const menu = useRef<HTMLUListElement>(null);
  const micButton = useRef<HTMLButtonElement>(null);
  const commands = dismissed ? [] : matchCommands(question);
  const active = commands[index] ?? commands[0];
  const recording = voice.mic === 'listening' || voice.mic === 'starting';
  const micLabel = recording ? 'Dừng nghe' : voice.mic === 'confirm' ? 'Hủy nhập giọng nói' : 'Nhập bằng giọng nói';
  const MicIcon = recording ? Square : voice.mic === 'confirm' ? X : Mic;

  useEffect(() => {
    menu.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function select(command: SlashCommand) {
    setIndex(0);
    setDismissed(true);
    onCommand(command);
  }

  return (
    <form className="assistant-composer" onSubmit={(e) => {
      e.preventDefault();
      const command = active ?? resolveCommand(question);
      if (command) select(command);
      else onSubmit(question);
    }}>
      {active && (
        <ul id="assistant-commands" className="assistant-commands" role="listbox" ref={menu} aria-label="Lệnh nhanh">
          {commands.map((command) => (
            <li key={command.cmd} id={'assistant-command-' + command.cmd.slice(1)}
              role="option" aria-selected={active === command}
              onMouseDown={(e) => e.preventDefault()} onClick={() => select(command)}>
              <code>{command.cmd}</code>
              <span>{command.label}<small>{command.hint}</small></span>
              {active === command && <CornerDownLeft size={16} aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
      <div role="status" aria-live="polite" className="assistant-status">
        {voice.mic !== 'off' && <p id="assistant-mic-warning">Trình duyệt có thể gửi âm thanh tới dịch vụ nhận giọng nói của nhà cung cấp</p>}
        {voice.mic === 'starting' && <strong>Đang bật micrô…</strong>}
        {voice.mic === 'listening' && <strong>Đang nghe…</strong>}
        {notice && <p>{notice}</p>}
      </div>
      {voice.mic === 'confirm' && <button className="assistant-confirm" type="button" autoFocus
        aria-describedby="assistant-mic-warning" aria-label="Bật micrô" onClick={() => {
          micButton.current?.focus();
          voice.startMic();
        }}>Bật micrô</button>}
      <div className="assistant-field">
        <input ref={input} aria-label="Câu hỏi cho trợ lý" placeholder="Nhắn cho trợ lý hoặc gõ / để chọn lệnh" autoComplete="off"
          value={question} maxLength={500} enterKeyHint="send"
          role={active ? 'combobox' : undefined}
          aria-expanded={active ? true : undefined} aria-controls={active ? 'assistant-commands' : undefined}
          aria-autocomplete={active ? 'list' : undefined}
          aria-activedescendant={active ? 'assistant-command-' + active.cmd.slice(1) : undefined}
          onBlur={(e) => {
            if (e.relatedTarget && !e.relatedTarget.matches('button[type="submit"]')) setDismissed(true);
          }}
          onChange={(e) => { setIndex(0); setDismissed(false); onChange(e.target.value); }}
          onKeyDown={(e) => {
            if (!active || e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const delta = e.key === 'ArrowDown' ? 1 : -1;
              setIndex((index + delta + commands.length) % commands.length);
            } else if (e.key === 'Escape' || e.key === 'Tab') {
              if (e.key === 'Escape') e.preventDefault();
              setDismissed(true);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              select(active);
            }
          }} />
        {voice.supported && <button type="button" ref={micButton} className="assistant-mic" aria-label={micLabel} title={micLabel}
          aria-pressed={recording} onClick={() => { setDismissed(true); voice.toggleMic(); }}>
          <MicIcon size={19} aria-hidden="true" />
        </button>}
        <button className="assistant-send" type="submit" disabled={!question.trim()} aria-label="Gửi câu hỏi" title="Gửi câu hỏi">
          <Send size={19} aria-hidden="true" />
        </button>
      </div>
      <div className="assistant-footnote">
        <span><HardDrive size={15} aria-hidden="true" />Lưu trên máy này</span>
        <span><kbd>Ctrl+/</kbd> hoặc <kbd>Cmd+/</kbd></span>
      </div>
    </form>
  );
}
