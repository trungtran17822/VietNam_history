import { describe, expect, it } from 'vitest';
import { askAgent, STARTER_SUGGESTIONS } from './copilot-agent';
import {
  closeOpenMarkup, contextSuggestions, loadChat, matchCommands, MAX_TURNS, newTurn, parseBlocks, parseInline, plainText,
  resolveCommand, revealSteps, saveChat, SLASH_COMMANDS,
} from './assistant-chat';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe('slash commands', () => {
  it('lists everything for "/" and filters by prefix, ignoring diacritics', () => {
    expect(matchCommands('/')).toHaveLength(SLASH_COMMANDS.length);
    expect(matchCommands('/de').map((c) => c.cmd)).toContain('/de');
    expect(matchCommands('/xo').map((c) => c.cmd)).toEqual(['/xoa']);
    expect(matchCommands('/xoa').map((c) => c.cmd)).toEqual(['/xoa']);
    expect(matchCommands('/huong').map((c) => c.cmd)).toEqual(['/huongdan']);
  });
  it('offers nothing for normal text or once a space follows the command', () => {
    expect(matchCommands('tạo đề')).toEqual([]);
    expect(matchCommands('/de them')).toEqual([]);
  });
  it('resolves an exact command and every ask command is understood by the agent', () => {
    expect(resolveCommand(' /XOA ')?.run.kind).toBe('clear');
    expect(resolveCommand('/khongco')).toBeNull();
    for (const c of SLASH_COMMANDS) {
      if (c.run.kind !== 'ask') continue;
      expect(askAgent(c.run.question, { route: '/teacher', lessons: [] }).intent).not.toBe('fallback');
    }
  });
});

describe('contextSuggestions', () => {
  it('differs per screen and falls back to the starters', () => {
    expect(contextSuggestions('/atlas', STARTER_SUGGESTIONS)).not.toEqual(STARTER_SUGGESTIONS);
    expect(contextSuggestions('/lesson/x/edit', STARTER_SUGGESTIONS)[0]).toMatch(/lưu/);
    expect(contextSuggestions('/nowhere', STARTER_SUGGESTIONS)).toEqual(STARTER_SUGGESTIONS);
  });
  it('every suggestion gets a real answer from the agent', () => {
    for (const route of ['/teacher', '/atlas', '/copilot', '/guide', '/lesson/a', '/lesson/a/edit']) {
      for (const s of contextSuggestions(route, STARTER_SUGGESTIONS)) {
        expect(askAgent(s, { route, lessons: [] }).intent, `${route}: ${s}`).not.toBe('fallback');
      }
    }
  });
});

describe('markdown', () => {
  it('parses bold and code runs and leaves HTML as plain text', () => {
    expect(parseInline('Bấm **Lưu** rồi `Ctrl+S` <b>x</b>')).toEqual([
      { kind: 'text', value: 'Bấm ' }, { kind: 'bold', value: 'Lưu' }, { kind: 'text', value: ' rồi ' },
      { kind: 'code', value: 'Ctrl+S' }, { kind: 'text', value: ' <b>x</b>' },
    ]);
  });
  it('groups numbered and bulleted lines into lists', () => {
    const blocks = parseBlocks('Mục đích\n1. Bước một\n2. Bước hai\n- ý\n• ý hai');
    expect(blocks.map((b) => b.kind)).toEqual(['p', 'ol', 'ul']);
    expect((blocks[1] as { items: unknown[] }).items).toHaveLength(2);
    expect((blocks[2] as { items: unknown[] }).items).toHaveLength(2);
  });
  it('plainText removes marks', () => expect(plainText('a **b** `c`')).toBe('a b c'));
});

describe('revealSteps', () => {
  it('grows to the full text, ends exactly on it, and never drops characters', () => {
    const text = 'Em mở Atlas Việt Nam giúp thầy cô nhé.\n1. Bước';
    const steps = revealSteps(text, 2);
    expect(steps.at(-1)).toBe(text);
    for (let i = 1; i < steps.length; i++) expect(steps[i]!.startsWith(steps[i - 1]!)).toBe(true);
    expect(revealSteps('')).toEqual([]);
  });
});

describe('chat history', () => {
  const reply = askAgent('Mở Atlas', { route: '/teacher', lessons: [] });
  it('round-trips, keeps only the last turns and survives broken data', () => {
    const s = memory();
    const turns = Array.from({ length: MAX_TURNS + 5 }, (_, i) => newTurn(`q${i}`, reply, i));
    saveChat(turns, s);
    const back = loadChat(s);
    expect(back).toHaveLength(MAX_TURNS);
    expect(back.at(-1)?.question).toBe(`q${MAX_TURNS + 4}`);
    s.setItem('history_sim_assistant_chat_v1', '{not json');
    expect(loadChat(s)).toEqual([]);
    s.setItem('history_sim_assistant_chat_v1', JSON.stringify([{ id: 1 }, back[0]]));
    expect(loadChat(s)).toHaveLength(1);
  });
  it('an empty chat removes the key', () => {
    const s = memory();
    saveChat([newTurn('a', reply)], s);
    saveChat([], s);
    expect(s.getItem('history_sim_assistant_chat_v1')).toBeNull();
  });
});

describe('closeOpenMarkup', () => {
  it('hides an unclosed bold or code opener until it closes', () => {
    expect(closeOpenMarkup('Bấm **Về góc')).toBe('Bấm Về góc');
    expect(closeOpenMarkup('Các bước:\n1. Mở Atlas\n2')).toBe('Các bước:\n1. Mở Atlas\n');
    expect(closeOpenMarkup('Các bước:\n1. Mở Atlas\n2.')).toBe('Các bước:\n1. Mở Atlas\n');
    expect(closeOpenMarkup('Năm 1789')).toBe('Năm 1789');
    expect(closeOpenMarkup('Có 2')).toBe('Có 2');
    expect(closeOpenMarkup('Bấm **Về góc** rồi')).toBe('Bấm **Về góc** rồi');
    expect(closeOpenMarkup('Gõ `/de')).toBe('Gõ /de');
    expect(closeOpenMarkup('Chữ *')).toBe('Chữ ');
    expect(closeOpenMarkup('Không có gì')).toBe('Không có gì');
  });
});
