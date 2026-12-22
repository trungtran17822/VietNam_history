// Voice input for the teacher assistant (the browser's speech recognition). The assistant does not read its answers
// aloud: lesson narration is pre-recorded with VieNeu-TTS, and an answer cannot be recorded in advance.
import { useEffect, useRef, useState } from 'react';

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

  // Invalidate callbacks before cancellation.
  function cancel() {
    const recorder = microphone.current;
    microphone.current = null;
    recorder?.abort();
  }

  useEffect(() => cancel, []);

  function stop() {
    cancel();
    setMic('off');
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

  return { stop, supported: !!Recognizer, mic, toggleMic, startMic };
}
