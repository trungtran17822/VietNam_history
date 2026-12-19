// A fake OpenAI Chat Completions endpoint for the assistant's tests and offline harness runs: same wire format
// (server-sent events with `choices[0].delta.content`, a final usage chunk, `[DONE]`), no network, no key.
//   const fake = fakeOpenAi({ text: 'Dạ, chào thầy/cô', status?, errorMessage?, breakAfter?, delayMs? });
//   agentChat(request, { apiKey: 'k', fetchImpl: fake.fetch });   fake.calls[0].body / .headers / .aborted()

const encoder = new TextEncoder();
const sseLine = (obj) => encoder.encode(`data: ${JSON.stringify(obj)}\n\n`);
const pieces = (text) => text.split(/(?<=\s)/); // word by word, like the real stream

export function fakeOpenAi({ text = '', status = 200, errorMessage = '', breakAfter = Infinity, delayMs = 0, usage = { prompt_tokens: 100, completion_tokens: 20 } } = {}) {
  const calls = [];
  const fetchImpl = async (_url, init) => {
    let aborted = false;
    init.signal?.addEventListener('abort', () => { aborted = true; });
    calls.push({ body: JSON.parse(init.body), headers: init.headers, aborted: () => aborted });
    if (status !== 200) {
      return new Response(JSON.stringify({ error: { message: errorMessage || 'error' } }), { status, headers: { 'Content-Type': 'application/json' } });
    }
    const parts = pieces(text);
    let i = 0;
    const body = new ReadableStream({
      async pull(controller) {
        if (aborted) return controller.close();
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
        if (i >= breakAfter) return controller.error(new Error('connection reset'));
        if (i < parts.length) {
          controller.enqueue(sseLine({ choices: [{ index: 0, delta: i === 0 ? { role: 'assistant', content: parts[i] } : { content: parts[i] } }] }));
          i += 1;
          return;
        }
        controller.enqueue(sseLine({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
        controller.enqueue(sseLine({ choices: [], usage }));
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      }
    });
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };
  return { fetch: fetchImpl, calls };
}

/** Reads a whole text/event-stream Response into [{ event, data }]. */
export async function readSse(response) {
  const text = await response.text();
  return text.split('\n\n').filter(Boolean).map((block) => {
    const event = /^event: (.*)$/m.exec(block)?.[1];
    const data = /^data: (.*)$/m.exec(block)?.[1];
    return { event, data: data ? JSON.parse(data) : null };
  });
}
