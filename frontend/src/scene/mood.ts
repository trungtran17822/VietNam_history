// Time-of-day mood of the sand table, from a section's `timeLabel` ("Nửa đêm Mùng 3 Tết", "Mờ sáng Mùng 5 Tết"...).
// Pure (no three.js, no DOM): look.ts/silk-map.ts turn the numbers into lights, sky and backdrop, and ease between moods.
// Night must stay readable on a classroom projector: `nightIsReadable` in mood.test.ts holds the floor.
import { chapterAt } from '../lib/timeline';

export type Mood = 'night' | 'dawn' | 'day';

/** Everything the renderer needs, all numbers so two moods can be blended. Day is the identity. */
export type MoodParams = {
  dawn: number; // 0..1 how far the lights lean to the warm dawn tint (palette `dawnTint`)
  night: number; // 0..1 how far they lean to the cool night tint (palette `nightTint`)
  hemi: number; // multiplier of the hemisphere light
  key: number; // multiplier of the key light
  rim: number; // multiplier of the rim light
  exposure: number; // multiplier of the tone-mapping exposure
  env: number; // multiplier of the image-based light
  backdrop: number; // multiplier of the backdrop and sky brightness
  lift: number; // multiplier of the key light's height (low sun = long shadows); 1 = the day position
  west: number; // extra metres the key light moves west (-x) at dawn
};

export const MOODS: Record<Mood, MoodParams> = {
  day: { dawn: 0, night: 0, hemi: 1, key: 1, rim: 1, exposure: 1, env: 1, backdrop: 1, lift: 1, west: 0 },
  dawn: { dawn: 0.8, night: 0, hemi: 0.9, key: 0.82, rim: 1.3, exposure: 1.0, env: 0.85, backdrop: 0.8, lift: 0.45, west: 60 },
  night: { dawn: 0, night: 0.85, hemi: 0.66, key: 0.44, rim: 1.8, exposure: 1.3, env: 0.7, backdrop: 0.45, lift: 0.85, west: 0 }
};

const word = (w: string) => new RegExp(`(^|[^\\p{L}])${w}($|[^\\p{L}])`, 'u');
const DAWN = [word('mờ sáng'), word('rạng sáng'), word('sáng sớm'), word('bình minh'), word('tảng sáng'), word('hừng đông'), word('rạng đông'), word('tờ mờ sáng'), word('tinh mơ')];
const NIGHT = [word('đêm'), word('nửa đêm'), word('khuya'), word('tối'), word('ban đêm'), word('canh ba'), word('canh tư')];

/** Night: đêm, khuya, tối. Dawn: mờ sáng, rạng sáng, sáng sớm. Anything else (or no label) is day. */
export function moodOfLabel(label: string | undefined | null): Mood {
  const text = (label ?? '').normalize('NFC').toLowerCase();
  if (!text) return 'day';
  if (DAWN.some((r) => r.test(text))) return 'dawn';
  if (NIGHT.some((r) => r.test(text))) return 'night';
  return 'day';
}

/** The mood of the section on screen at `progress`, the same section Player shows (`chapterAt`). */
export function moodAt(sections: readonly { timeLabel?: string | undefined; timelineRange: number }[] | undefined, progress: number): Mood {
  if (!sections?.length) return 'day';
  return moodOfLabel(sections[chapterAt(sections as Parameters<typeof chapterAt>[0], progress)]?.timeLabel);
}

export function blendMood(a: MoodParams, b: MoodParams, t: number): MoodParams {
  const k = Math.max(0, Math.min(1, t));
  const out = {} as MoodParams;
  for (const key of Object.keys(a) as (keyof MoodParams)[]) out[key] = a[key] + (b[key] - a[key]) * k;
  return out;
}

/** One easing step of `current` towards `target` (frame-rate independent); `done` once they are equal enough. */
export function approachMood(current: MoodParams, target: MoodParams, dt: number, speed = 2.4): { mood: MoodParams; done: boolean } {
  const k = 1 - Math.exp(-Math.max(0, dt) * speed);
  const mood = blendMood(current, target, k);
  let far = 0;
  for (const key of Object.keys(target) as (keyof MoodParams)[]) far = Math.max(far, Math.abs(target[key] - mood[key]) / (key === 'west' ? 60 : 1));
  return far < 0.004 ? { mood: { ...target }, done: true } : { mood, done: false };
}

/** Rough brightness of a mood against the day (lights x exposure): the floor for projector use. */
export function brightness(m: MoodParams): number {
  return ((1.05 * m.hemi + 2.6 * m.key) * m.exposure) / (1.05 + 2.6);
}
