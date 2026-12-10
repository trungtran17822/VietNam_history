/**
 * On-Device Vietnamese TTS Engine (`$0` marginal cost at 10,000+ students).
 * - Prioritizes native browser Web Speech API (`vi-VN`), selecting the most natural Vietnamese voice.
 * - Supports play/pause/resume/stop & playback rate (0.75x..1.75x) synced to Procedural POV scenes.
 * - Exposes `OfflineVoiceAdapter` so developers can plug in Piper WASM or compressed OPUS audio later.
 */

export type TtsPlaybackState = 'idle' | 'speaking' | 'paused' | 'unsupported';

export interface TtsSpeakOptions {
  rate?: number;
  pitch?: number;
  lang?: string;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: string) => void;
}

/**
 * Pluggable interface for future offline neural voices (e.g. Piper WASM or pre-generated OPUS audio).
 */
export interface OfflineVoiceAdapter {
  readonly id: string;
  readonly name: string;
  isAvailable(): boolean;
  speak(text: string, options?: TtsSpeakOptions): Promise<void> | void;
  pause(): void;
  resume(): void;
  stop(): void;
}

function scoreVietnameseVoice(voice: SpeechSynthesisVoice): number {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  let score = 0;
  if (lang === 'vi-vn') score += 100;
  else if (lang.startsWith('vi')) score += 70;
  else return -1;

  if (/natural|neural|online|hoaimy|namminh|linh|google/i.test(name)) score += 30;
  if (voice.localService) score += 15; // Prefer 100% on-device offline voice
  return score;
}

class WebSpeechVietnameseAdapter implements OfflineVoiceAdapter {
  readonly id = 'web-speech-vi';
  readonly name = 'Web Speech API (vi-VN On-Device)';

  isAvailable(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  pickBestVoice(): SpeechSynthesisVoice | null {
    if (!this.isAvailable()) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;
    let best: SpeechSynthesisVoice | null = null;
    let bestScore = -1;
    for (const v of voices) {
      const s = scoreVietnameseVoice(v);
      if (s > bestScore) {
        bestScore = s;
        best = v;
      }
    }
    return best;
  }

  speak(text: string, options?: TtsSpeakOptions): void {
    if (!this.isAvailable()) {
      options?.onError?.('Trình duyệt không hỗ trợ đọc giọng nói cục bộ');
      return;
    }
    const clean = text.trim();
    if (!clean) return;
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = options?.lang ?? 'vi-VN';
    utterance.rate = Math.max(0.5, Math.min(2.0, options?.rate ?? 1.0));
    utterance.pitch = options?.pitch ?? 1.0;

    const voice = this.pickBestVoice();
    if (voice) utterance.voice = voice;

    utterance.onstart = () => options?.onStart?.();
    utterance.onend = () => options?.onEnd?.();
    utterance.onerror = (ev) => options?.onError?.(ev.error || 'tts_error');

    window.speechSynthesis.speak(utterance);
  }

  pause(): void {
    if (this.isAvailable()) window.speechSynthesis.pause();
  }

  resume(): void {
    if (this.isAvailable()) window.speechSynthesis.resume();
  }

  stop(): void {
    if (this.isAvailable()) window.speechSynthesis.cancel();
  }
}

export class OnDeviceTtsEngine {
  private adapter: OfflineVoiceAdapter;
  private state: TtsPlaybackState;
  private rate = 1.0;
  private listeners = new Set<(state: TtsPlaybackState) => void>();

  constructor(initialAdapter?: OfflineVoiceAdapter) {
    this.adapter = initialAdapter ?? new WebSpeechVietnameseAdapter();
    this.state = this.adapter.isAvailable() ? 'idle' : 'unsupported';
  }

  /** Plug in a custom OfflineVoiceAdapter (e.g. Piper WASM or OPUS track player). */
  registerVoiceAdapter(adapter: OfflineVoiceAdapter): void {
    this.stop();
    this.adapter = adapter;
    this.setState(adapter.isAvailable() ? 'idle' : 'unsupported');
  }

  getActiveAdapterName(): string {
    return this.adapter.name;
  }

  getState(): TtsPlaybackState {
    return this.state;
  }

  getRate(): number {
    return this.rate;
  }

  setRate(rate: number): void {
    this.rate = Math.max(0.75, Math.min(1.75, rate));
  }

  subscribe(cb: (state: TtsPlaybackState) => void): () => void {
    this.listeners.add(cb);
    cb(this.state);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private setState(next: TtsPlaybackState): void {
    if (this.state === next) return;
    this.state = next;
    for (const cb of this.listeners) cb(next);
  }

  speak(text: string, options?: TtsSpeakOptions): void {
    if (!this.adapter.isAvailable()) {
      this.setState('unsupported');
      return;
    }
    this.setState('speaking');
    this.adapter.speak(text, {
      ...options,
      rate: options?.rate ?? this.rate,
      onStart: () => {
        this.setState('speaking');
        options?.onStart?.();
      },
      onEnd: () => {
        this.setState('idle');
        options?.onEnd?.();
      },
      onError: (err) => {
        this.setState('idle');
        options?.onError?.(err);
      }
    });
  }

  pause(): void {
    if (this.state !== 'speaking') return;
    this.adapter.pause();
    this.setState('paused');
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.adapter.resume();
    this.setState('speaking');
  }

  stop(): void {
    if (this.adapter.isAvailable()) {
      this.adapter.stop();
    }
    if (this.state !== 'unsupported') {
      this.setState('idle');
    }
  }
}

export const ttsEngine = new OnDeviceTtsEngine();
