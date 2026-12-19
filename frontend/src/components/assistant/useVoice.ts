import { useEffect, useRef, useState } from 'react';
import { plainText, type ChatTurn } from '../../lib/assistant-chat';

interface Recognition {
  lang: string;
  onstart: () => void;
  onresult: (event: { results: SpeechRecognitionResultList }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

const errors: Record<string, string> = {
  'not-allowed': 'Thầy/cô cần cho phép trình duyệt sử dụng micrô.',
  'service-not-allowed': 'Trình duyệt đã chặn dịch vụ nhận giọng nói.',
  'no-speech': 'Chưa nghe thấy giọng nói. Thầy/cô thử lại nhé.',
  'audio-capture': 'Không tìm thấy micrô. Thầy/cô kiểm tra thiết bị nhé.',
  'language-not-supported': 'Trình duyệt chưa hỗ trợ nhận giọng nói tiếng Việt.',
  network: 'Không kết nối được với dịch vụ nhận giọng nói của trình duyệt.',
};

export function useVoice(notify: (message: string) => void, transcribe: (text: string) => void) {
  const browser = window as SpeechWindow;
  const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const microphone = useRef<Recognition | null>(null);
  const [mic, setMic] = useState<'off' | 'confirm' | 'starting' | 'listening'>('off');
  const [reading, setReading] = useState<string>();
  const playback = useRef<{ cancel?: () => void } | null>(null);

  // Invalidate callbacks before cancellation, including a pending dynamic import.
  function cancel() {
    const previous = playback.current;
    const recorder = microphone.current;
    playback.current = null;
    microphone.current = null;
    previous?.cancel?.();
    recorder?.abort();
  }

  useEffect(() => cancel, []);

  function stop() {
    cancel();
    setReading(undefined);
    setMic('off');
  }

  async function read(turn: ChatTurn) {
    stop();
    notify('');
    if (reading === turn.id) return;
    const request: { cancel?: () => void } = {};
    playback.current = request;
    setReading(turn.id);
    function finish(failed = false) {
      if (playback.current !== request) return;
      playback.current = null;
      setReading(undefined);
      if (failed) notify('Không thể đọc to. Thầy/cô kiểm tra giọng đọc tiếng Việt trên thiết bị nhé.');
    }
    try {
      const { ttsEngine } = await import('@packages/edge-ai/ttsEngine');
      if (playback.current !== request) return;
      if (ttsEngine.getState() === 'unsupported') return finish(true);
      request.cancel = () => ttsEngine.stop();
      await ttsEngine.speak(plainText(turn.reply.text), {
        lang: 'vi-VN', onEnd: () => finish(), onError: () => finish(true),
      });
    } catch {
      finish(true);
    }
  }

  function toggleMic() {
    if (mic !== 'off') {
      if (mic === 'listening') microphone.current?.stop();
      else stop();
      return;
    }
    stop();
    notify('');
    setMic('confirm');
  }

  function startMic() {
    if (!Recognizer || mic !== 'confirm' || microphone.current) return;
    try {
      const recorder = new Recognizer();
      microphone.current = recorder;
      recorder.lang = 'vi-VN';
      recorder.onstart = () => {
        if (microphone.current === recorder) setMic('listening');
      };
      recorder.onresult = ({ results }) => {
        if (microphone.current !== recorder) return;
        // A long sentence can arrive as several results: join them all.
        const said = Array.from(results, (r) => r[0]?.transcript ?? '').join(' ').trim();
        if (said) transcribe(said);
      };
      recorder.onend = () => {
        if (microphone.current !== recorder) return;
        microphone.current = null;
        setMic('off');
      };
      recorder.onerror = ({ error }) => {
        if (microphone.current !== recorder) return;
        recorder.onend();
        notify(errors[error] ?? 'Chưa nhận được giọng nói. Thầy/cô vui lòng thử lại.');
      };
      setMic('starting');
      recorder.start();
    } catch {
      stop();
      notify('Không thể bật micrô. Thầy/cô kiểm tra quyền truy cập nhé.');
    }
  }

  return { reading, read, stop, supported: !!Recognizer, mic, toggleMic, startMic };
}
