/**
 * The lesson narrator: ONE voice, VieNeu-TTS v3 Turbo preset `NARRATOR_PRESET`, recorded offline to OPUS by
 * `tools/content-compiler/generate-tts-audio.mjs` and listed in `content/compiled/tts-manifest.json`. A line is played only
 * from a track that says exactly that text (`recordedTrack`). There is no other voice: a line without a track (a lesson
 * the teacher rewrote, a track that will not load) is left silent, and its subtitle and the scene clock carry on, so the
 * class never hears a second narrator (the browser's Web Speech voices sounded nothing like the recordings).
 *
 * Every `speak` call gets a sequence number; `stop()` and a newer `speak` retire it, so a line that was still loading
 * never starts over the next one and its late callbacks are ignored. `onEnd` or `onError` always fires for a live
 * call, so a player can wait for the narrator before it moves to the next scene.
 */
import { sha256 } from './sha256';

export type TtsPlaybackState = 'idle' | 'speaking' | 'paused' | 'unsupported';

export interface TtsSpeakOptions {
  rate?: number;
  lessonId?: string;
  sceneId?: string;
  audioUrl?: string;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: string) => void;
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
/** The narrator voice the recorded tracks were built with (`index.json` / manifest `voice`). Mirrors `VOICE`. */
export const NARRATOR_VOICE = `vieneu-v3-turbo:${NARRATOR_PRESET}`;

/**
 * The recorded track that says exactly `text` (whose `textKey` is `key`), or null.
 * A POV scene entry (lesson + scene id) is used only when its text hash matches, so a scene narrated in another
 * wording (the Cinema POV "Nhanh" summary) never plays the full-length recording; that wording is found by its own
 * hash in `texts`. Without a key (the text could not be hashed) the scene entry is trusted.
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
export async function textKey(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text.normalize('NFC').trim());
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  // `crypto.subtle` exists only in a secure context; a classroom on plain http (school LAN) uses the JS digest.
  const digest = subtle ? new Uint8Array(await subtle.digest('SHA-256', bytes)) : sha256(bytes);
  return Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Plays one recorded OPUS track. */
class RecordedTrackPlayer {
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

/** A failed load is tried once more after this pause (a blip on a school network). */
const RETRY_MS = 500;

export class OnDeviceTtsEngine {
  private readonly player = new RecordedTrackPlayer();
  private manifest: TtsManifest | null = null;
  private manifestRequest: Promise<TtsManifest | null> | null = null;
  private state: TtsPlaybackState;
  private rate = 1.0;
  private seq = 0;
  private readonly prefetched = new Set<string>();
  private listeners = new Set<(state: TtsPlaybackState) => void>();

  constructor() {
    this.state = this.player.isAvailable() ? 'idle' : 'unsupported';
  }

  /** Loads `tts-manifest.json` once; a failed load (offline, timeout) is tried again by the next call. */
  loadManifest(manifestUrl = './compiled/tts-manifest.json'): Promise<TtsManifest | null> {
    if (this.manifest) return Promise.resolve(this.manifest);
    this.manifestRequest ??= fetch(`${manifestUrl}?v=4`) // the query misses a copy kept by an old service worker
      .then((res) => (res.ok ? (res.json() as Promise<TtsManifest>) : null))
      .catch(() => null)
      .then((manifest) => {
        this.manifest = manifest;
        this.manifestRequest = null;
        return manifest;
      });
    return this.manifestRequest;
  }

  getState(): TtsPlaybackState {
    return this.state;
  }

  /** 0..1 position in the line being played, else null. */
  getProgress(): number | null {
    return this.player.progress();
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

  /** The URL of the recorded track that says `text`, or null (needs the manifest; see `loadManifest`). */
  async trackFor(text: string, where?: { lessonId?: string; sceneId?: string }): Promise<string | null> {
    if (!this.manifest) return null;
    const path = recordedTrack(this.manifest, await textKey(text).catch(() => null), where);
    return path ? `./${path.replace(/^\/+/, '')}` : null;
  }

  /** Warms the HTTP cache with the track of a line that is about to be said (the next scene), so it starts at once. */
  async prefetch(text: string, where?: { lessonId?: string; sceneId?: string }): Promise<void> {
    const url = await this.trackFor(text, where).catch(() => null);
    if (!url || this.prefetched.has(url) || typeof fetch === 'undefined') return;
    this.prefetched.add(url);
    void fetch(url).then((res) => res.blob()).catch(() => this.prefetched.delete(url));
  }

  /**
   * Says `text` in the narrator's voice from its recorded track. No track, or a track that will not load even on a
   * second try: `onError` fires at once and nothing is said (no other voice stands in).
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

    if (!this.player.isAvailable()) {
      this.setState('unsupported');
      options?.onError?.('unsupported');
      return;
    }
    const audioUrl = options?.audioUrl ?? (await this.trackFor(text, options).catch(() => null));
    if (!live()) return; // stopped or replaced while looking the track up
    if (!audioUrl) {
      onError('no_recorded_track');
      return;
    }

    this.setState('speaking');
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await this.player.speak(text, { ...options, rate, audioUrl, onStart, onEnd, onError });
        return;
      } catch {
        if (!live()) return;
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
        if (!live()) return;
      }
    }
    onError('recorded_track_failed');
  }

  pause(): void {
    if (this.state !== 'speaking') return;
    this.player.pause();
    this.setState('paused');
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.player.resume();
    this.setState('speaking');
  }

  stop(): void {
    this.seq++;
    this.player.stop();
    if (this.state !== 'unsupported') this.setState('idle');
  }
}

export const ttsEngine = new OnDeviceTtsEngine();
