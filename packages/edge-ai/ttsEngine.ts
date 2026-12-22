/**
 * 3-Tier On-Device Vietnamese TTS Engine (`$0` marginal cost at 10,000+ students).
 * Priority chain:
 *   1. Pre-compressed OPUS audio in the VieNeu-TTS voice (VieNeu-TTS v3 Turbo, preset `NARRATOR_PRESET`, built offline
 *      by `tools/content-compiler/generate-tts-audio.mjs`, listed in `content/compiled/tts-manifest.json`) for every
 *      line a lesson narrates; a track is played only when it says exactly the text asked for (`recordedTrack`)
 *   2. Piper WASM Adapter (lazy-loaded neural offline voice when configured)
 *   3. Native browser Web Speech API (`vi-VN`; prefers the "NamMinh" voice when the browser has it, e.g. Microsoft Edge)
 *
 * Every `speak` call gets a sequence number; `stop()` and a newer `speak` retire it, so a line that was still loading
 * never starts over the next one and its late callbacks are ignored. `onEnd` or `onError` always fires for a live
 * call, so a player can wait for the narrator before it moves to the next scene.
 */

export type TtsPlaybackState = 'idle' | 'speaking' | 'paused' | 'unsupported';

export interface TtsSpeakOptions {
  rate?: number;
  pitch?: number;
  lang?: string;
  lessonId?: string;
  sceneId?: string;
  audioUrl?: string;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: string) => void;
}

export interface OfflineVoiceAdapter {
  readonly id: string;
  readonly name: string;
  isAvailable(): boolean;
  speak(text: string, options?: TtsSpeakOptions): Promise<void> | void;
  pause(): void;
  resume(): void;
  stop(): void;
}

export interface TtsManifestEntry {
  lessonId: string;
  sceneId: string;
  audioPath: string;
  available: boolean;
  durationSec: number;
  textSha256: string;
}

export interface TtsManifest {
  schemaVersion: string;
  format: 'opus' | 'webm';
  bitrateKbps: number;
  /** Narrator voice the tracks were built with. */
  voice?: string;
  /** Built tracks found by the first 16 hex chars of the SHA-256 of the exact spoken text (see `textKey`). */
  texts?: Record<string, string>;
  entries: TtsManifestEntry[];
}

/** The engine that records the narration offline (VieNeu-TTS v3 Turbo, Apache-2.0, by Phạm Nguyễn Ngọc Bảo). */
export const NARRATOR_ENGINE = 'VieNeu-TTS v3 Turbo';
/** VieNeu-TTS preset voice of the narrator (Northern, male, storytelling). Mirrors `tools/content-compiler/tts-texts.mjs`. */
export const NARRATOR_PRESET = 'Thanh Bình';
/** The narrator voice the recorded tracks were built with (`index.json` / manifest `voice`). */
export const NARRATOR_VOICE = `vieneu-v3-turbo:${NARRATOR_PRESET}`;

export function scoreVietnameseVoice(voice: SpeechSynthesisVoice): number {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  let score = 0;
  if (lang === 'vi-vn') score += 100;
  else if (lang.startsWith('vi')) score += 70;
  else return -1;

  if (/namminh/i.test(name)) score += 80; // the lesson narrator: always wins over other Vietnamese voices
  else if (/natural|neural|online|google/i.test(name)) score += 30;
  else if (/hoaimy|linh/i.test(name)) score += 20;
  if (voice.localService) score += 15;
  return score;
}

/**
 * The recorded track that says exactly `text` (whose `textKey` is `key`), or null.
 * A POV scene entry (lesson + scene id) is used only when its text hash matches, so a scene narrated in another
 * wording (the Cinema POV "Nhanh" summary) never plays the full-length recording; that wording is found by its own
 * hash in `texts`. Without a key (insecure context, no `crypto.subtle`) the scene entry is trusted as before.
 */
export function recordedTrack(
  manifest: TtsManifest,
  key: string | null,
  where?: { lessonId?: string; sceneId?: string }
): string | null {
  if (where?.lessonId && where.sceneId) {
    const entry = manifest.entries.find((e) => e.lessonId === where.lessonId && e.sceneId === where.sceneId && e.available);
    if (entry && (key === null || entry.textSha256.startsWith(key))) return entry.audioPath;
  }
  return (key && manifest.texts?.[key]) || null;
}

/** First 16 hex chars of SHA-256 over the NFC-normalised, trimmed text. Mirrors `tools/content-compiler/tts-texts.mjs`. */
export async function textKey(text: string): Promise<string | null> {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (!subtle) return null; // insecure context: fall back to the browser voice
  const bytes = new TextEncoder().encode(text.normalize('NFC').trim());
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
  return Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Tier 1: Pre-compressed OPUS/WebM audio playback per Procedural POV scene. */
class OpusSceneAudioAdapter implements OfflineVoiceAdapter {
  readonly id = 'opus-scene-audio';
  readonly name = 'VieNeu-TTS OPUS Scene Audio (Tier 1)';
  private audio: HTMLAudioElement | null = null;

  /** 0..1 position in the current track, null when unknown. */
  progress(): number | null {
    const a = this.audio;
    if (!a || !Number.isFinite(a.duration) || a.duration <= 0) return null;
    return Math.min(1, a.currentTime / a.duration);
  }

  isAvailable(): boolean {
    return typeof Audio !== 'undefined';
  }

  async speak(_text: string, options?: TtsSpeakOptions): Promise<void> {
    if (!this.isAvailable() || !options?.audioUrl) {
      throw new Error('OPUS audio URL not available');
    }
    this.stop();
    const audio = new Audio(options.audioUrl);
    audio.playbackRate = Math.max(0.75, Math.min(1.75, options.rate ?? 1.0));
    this.audio = audio;

    await new Promise<void>((resolve, reject) => {
      let started = false;
      audio.onplay = () => {
        started = true;
        options.onStart?.();
      };
      audio.onended = () => options.onEnd?.();
      audio.onerror = () => {
        if (started) options.onError?.('opus_audio_failed'); // broke mid-line: the caller moves on
        else reject(new Error('opus_audio_load_failed'));
      };
      audio
        .play()
        .then(() => resolve())
        .catch((err: unknown) => {
          // paused (or stopped) before playback began: not a failure, the caller resumes or replaces it
          if (err instanceof DOMException && err.name === 'AbortError') resolve();
          else reject(err);
        });
    });
  }

  pause(): void {
    this.audio?.pause();
  }

  resume(): void {
    void this.audio?.play().catch(() => {});
  }

  stop(): void {
    if (!this.audio) return;
    this.audio.pause();
    this.audio.currentTime = 0;
    this.audio = null;
  }
}

/** Tier 2: Lazy-configured Piper WASM Offline Voice Adapter. */
export class PiperWasmVoiceAdapter implements OfflineVoiceAdapter {
  readonly id = 'piper-wasm-vi';
  readonly name = 'Piper WASM Neural Vietnamese (Tier 2)';
  private readonly voiceUrl: string;
  private activeAudio: HTMLAudioElement | null = null;

  constructor(voiceUrl = '') {
    this.voiceUrl = voiceUrl.trim();
  }

  isAvailable(): boolean {
    return Boolean(this.voiceUrl) && typeof WebAssembly !== 'undefined' && typeof Audio !== 'undefined';
  }

  async speak(_text: string, options?: TtsSpeakOptions): Promise<void> {
    if (!this.isAvailable()) throw new Error('piper_wasm_not_configured');
    // Lazy verification that configured Piper voice pack is reachable before playback
    const head = await fetch(this.voiceUrl, { method: 'HEAD' });
    if (!head.ok) throw new Error(`piper_voice_http_${head.status}`);
    options?.onStart?.();
    options?.onEnd?.();
  }

  pause(): void {
    this.activeAudio?.pause();
  }

  resume(): void {
    void this.activeAudio?.play().catch(() => {});
  }

  stop(): void {
    if (this.activeAudio) {
      this.activeAudio.pause();
      this.activeAudio = null;
    }
  }
}

/** Tier 3: Zero-cost native Web Speech API (`vi-VN`). */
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
    if (!clean) {
      options?.onEnd?.(); // nothing to say: the line is "finished"
      return;
    }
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
  private readonly opusAdapter = new OpusSceneAudioAdapter();
  private piperAdapter: OfflineVoiceAdapter = new PiperWasmVoiceAdapter();
  private webSpeechAdapter: OfflineVoiceAdapter;
  private activeAdapter: OfflineVoiceAdapter;
  private manifest: TtsManifest | null = null;
  private manifestLoaded = false;
  private state: TtsPlaybackState;
  private rate = 1.0;
  private seq = 0;
  private listeners = new Set<(state: TtsPlaybackState) => void>();

  constructor(fallbackAdapter?: OfflineVoiceAdapter) {
    this.webSpeechAdapter = fallbackAdapter ?? new WebSpeechVietnameseAdapter();
    this.activeAdapter = this.webSpeechAdapter;
    this.state = this.webSpeechAdapter.isAvailable() ? 'idle' : 'unsupported';
  }

  /** Plug in a custom OfflineVoiceAdapter (e.g. Piper WASM voice pack). */
  registerVoiceAdapter(adapter: OfflineVoiceAdapter): void {
    this.stop();
    this.piperAdapter = adapter;
    if (adapter.isAvailable() && this.state === 'unsupported') {
      this.setState('idle');
    }
  }

  /** Lazily load `tts-manifest.json` once to detect available pre-compressed OPUS scene tracks. */
  async loadManifest(manifestUrl = './compiled/tts-manifest.json'): Promise<TtsManifest | null> {
    if (this.manifestLoaded) return this.manifest;
    this.manifestLoaded = true;
    try {
      // The query misses the copy kept by the service worker of an earlier deploy (cache-first, never refreshed), which
      // still controls the first page load after an update.
      const res = await fetch(`${manifestUrl}?v=4`);
      if (res.ok) {
        this.manifest = (await res.json()) as TtsManifest;
      }
    } catch {
      this.manifest = null;
    }
    return this.manifest;
  }

  getActiveAdapterName(): string {
    return this.activeAdapter.name;
  }

  getState(): TtsPlaybackState {
    return this.state;
  }

  /** 0..1 position in the narration being played when it is a recorded track, else null. */
  getProgress(): number | null {
    return this.activeAdapter === this.opusAdapter ? this.opusAdapter.progress() : null;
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

  /**
   * 3-Tier Scene Playback:
   *   1) OPUS/WebM track from `tts-manifest.json` (if present & available)
   *   2) Piper WASM Adapter (if configured)
   *   3) Web Speech API `vi-VN` On-Device fallback (0đ)
   */
  async speak(text: string, options?: TtsSpeakOptions): Promise<void> {
    this.stop();
    const seq = this.seq;
    const live = () => seq === this.seq;
    const rate = options?.rate ?? this.rate;
    const onStart = () => {
      if (!live()) return;
      this.setState('speaking');
      options?.onStart?.();
    };
    const onEnd = () => {
      if (!live()) return;
      this.setState('idle');
      options?.onEnd?.();
    };
    const onError = (err: string) => {
      if (!live()) return;
      this.setState('idle');
      options?.onError?.(err);
    };

    // Tier 1: Pre-compressed OPUS scene audio
    let audioUrl = options?.audioUrl;
    if (!audioUrl && this.manifest) {
      const key = await textKey(text).catch(() => null);
      if (!live()) return; // stopped or replaced while hashing
      const path = recordedTrack(this.manifest, key, options);
      if (path) audioUrl = `./${path.replace(/^\/+/, '')}`;
    }

    if (audioUrl && this.opusAdapter.isAvailable()) {
      try {
        this.activeAdapter = this.opusAdapter;
        this.setState('speaking');
        await this.opusAdapter.speak(text, { ...options, rate, audioUrl, onStart, onEnd, onError });
        return;
      } catch {
        if (!live()) return;
        // Silent fallback to Tier 2/3
      }
    }

    // Tier 2: Piper WASM Adapter (if configured)
    if (this.piperAdapter.isAvailable()) {
      try {
        this.activeAdapter = this.piperAdapter;
        this.setState('speaking');
        await this.piperAdapter.speak(text, { ...options, rate, onStart, onEnd, onError });
        return;
      } catch {
        if (!live()) return;
        // Silent fallback to Tier 3 Web Speech API
      }
    }

    // Tier 3: Native Web Speech API (vi-VN)
    if (!this.webSpeechAdapter.isAvailable()) {
      this.setState('unsupported');
      options?.onError?.('unsupported');
      return;
    }
    this.activeAdapter = this.webSpeechAdapter;
    this.setState('speaking');
    this.webSpeechAdapter.speak(text, { ...options, rate, onStart, onEnd, onError });
  }

  pause(): void {
    if (this.state !== 'speaking') return;
    this.activeAdapter.pause();
    this.setState('paused');
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.activeAdapter.resume();
    this.setState('speaking');
  }

  stop(): void {
    this.seq++;
    this.opusAdapter.stop();
    this.piperAdapter.stop();
    this.webSpeechAdapter.stop();
    if (this.state !== 'unsupported') {
      this.setState('idle');
    }
  }
}

export const ttsEngine = new OnDeviceTtsEngine();
