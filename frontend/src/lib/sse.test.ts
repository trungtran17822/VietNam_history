import { describe, expect, it } from 'vitest';
import { SseParser } from './sse';

describe('SseParser', () => {
  it('parses complete events with JSON data', () => {
    const p = new SseParser();
    expect(p.push('event: delta\ndata: {"t":"Chào"}\n\nevent: done\ndata: {}\n\n')).toEqual([
      { event: 'delta', data: { t: 'Chào' } },
      { event: 'done', data: {} }
    ]);
  });

  it('waits for the blank line and joins events split anywhere, even inside a character', () => {
    const p = new SseParser();
    const wire = 'event: delta\ndata: {"t":"Việt Nam"}\n\n';
    const seen = [];
    for (const piece of [wire.slice(0, 9), wire.slice(9, 27), wire.slice(27, 31), wire.slice(31)]) seen.push(...p.push(piece));
    expect(seen).toEqual([{ event: 'delta', data: { t: 'Việt Nam' } }]);
  });

  it('accepts CRLF and ignores comments and keep-alives', () => {
    const p = new SseParser();
    expect(p.push(': keep-alive\r\n\r\nevent: delta\r\ndata: {"t":"a"}\r\n\r\n')).toEqual([{ event: 'delta', data: { t: 'a' } }]);
  });

  it('keeps non-JSON data as text and defaults the event name', () => {
    expect(new SseParser().push('data: hello\n\n')).toEqual([{ event: 'message', data: 'hello' }]);
  });

  it('joins multi-line data', () => {
    expect(new SseParser().push('data: a\ndata: b\n\n')).toEqual([{ event: 'message', data: 'a\nb' }]);
  });
});
