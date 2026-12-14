import { describe, expect, it } from 'vitest';
import timelinePlayerSrc from '../components/TimelinePlayer.tsx?raw';
import { loadCompiledLesson } from '../data/contentLoader';
import { resolveLessonPovScript, type PovLessonInput } from './pov-script';
import { timelineSteps } from './timeline';

describe('Cinema First-Person POV Script & Player Contract', () => {
  it('loads Bài 1 Gold-Standard first-person narrator (A-lếch-xây) with 8 context-matched scenes', async () => {
    const compiled = await loadCompiledLesson('bai-1-lien-xo');
    const runtime = compiled.runtimeV2 as unknown as PovLessonInput;
    const resolved = resolveLessonPovScript(runtime);

    expect(resolved.narrator.name).toBe('A-lếch-xây');
    expect(resolved.scenes).toHaveLength(8);
    expect(resolved.scenes.map((s) => s.year)).toEqual([
      '1918',
      '1920',
      '1921',
      '1922',
      '1928',
      '1933–1937',
      '1941',
      '1945'
    ]);

    // Every scene is told in first-person ("tôi" / "chúng tôi")
    for (const s of resolved.scenes) {
      expect(/\b(tôi|chúng tôi)\b/i.test(s.firstPersonLine), `Scene ${s.year} must be first-person`).toBe(true);
      expect(s.loreChips.length, `Scene ${s.year} must include SGK lore chip`).toBeGreaterThanOrEqual(1);
    }

    // NEP 1921 uses warm market backdrop (not a military parade)
    const nepScene = resolved.scenes.find((s) => s.year === '1921')!;
    expect(nepScene.visualTheme).toBe('nep_market');
    expect(nepScene.mood).toBe('hopeful');
  });

  it('deterministically builds first-person POV lines for other Storytime lessons and supports hybrid videoUrl', async () => {
    const compiled = await loadCompiledLesson('bai-8-cach-mang-thang-tam-1945');
    const runtime = compiled.runtimeV2 as unknown as PovLessonInput;
    const steps = timelineSteps(runtime);
    const resolved = resolveLessonPovScript({
      ...runtime,
      videoUrl: './assets/videos/bai-8-cach-mang-thang-tam-1945.mp4'
    });

    expect(resolved.videoUrl).toBe('./assets/videos/bai-8-cach-mang-thang-tam-1945.mp4');
    expect(resolved.scenes).toHaveLength(steps.length);
    for (const s of resolved.scenes) {
      expect(/\b(tôi|chúng tôi)\b/i.test(s.firstPersonLine)).toBe(true);
    }
  });

  it('preserves all lesson-timeline.spec.js E2E selectors and has zero backdrop-blur or canvas', () => {
    const src = timelinePlayerSrc;

    expect(src).toContain('id={`viewport-${prefix}-timeline`}');
    expect(src).toContain('timeline-mode-label');
    expect(src).toContain('timeline-year');
    expect(src).toContain('timeline-dot');
    expect(src).toContain('id={`timeline-slider-${prefix}`}');
    expect(src).toContain('id={`time-readout-${prefix}`}');
    expect(src).toContain('id={`btn-play-${prefix}`}');
    expect(src).toContain('id={`btn-next-${prefix}`}');
    expect(src).toContain('id={`btn-rewind-${prefix}`}');
    expect(src).toContain('<video');
    expect(src).not.toMatch(/backdrop-blur|backdrop-filter|<canvas/i);
  });
});
