import { describe, expect, it } from 'vitest';
import playerSrc from '../components/Player.tsx?raw';
import timelinePlayerSrc from '../components/TimelinePlayer.tsx?raw';
import proceduralPovSrc from '../components/ProceduralPovPlayer.tsx?raw';
import narratorAvatarSrc from '../components/PovNarratorAvatar.tsx?raw';
import { loadCompiledLesson } from '../data/contentLoader';
import { resolveLessonPovScript, type PovLessonInput } from './pov-script';
import { timelineSteps } from './timeline';

describe('Full-Bleed Cinema POV Stage, Illustrated Assets & E2E Contract', () => {
  it('loads Bài 1 Gold-Standard first-person narrator (A-lếch-xây) with 8 illustrated 16:9 WebP scenes and 4 bust portraits', async () => {
    const compiled = await loadCompiledLesson('bai-1-lien-xo');
    const runtime = compiled.runtimeV2 as unknown as PovLessonInput;
    const resolved = resolveLessonPovScript(runtime);

    expect(resolved.narrator.name).toBe('A-lếch-xây');
    expect(resolved.filmTitle).toContain('A-lếch-xây');
    expect(resolved.narrator.portraits?.worried).toBe('assets/pov/bai-1-lien-xo/alexei-worried.webp');
    expect(resolved.narrator.portraits?.determined).toBe('assets/pov/bai-1-lien-xo/alexei-determined.webp');
    expect(resolved.narrator.portraits?.passionate).toBe('assets/pov/bai-1-lien-xo/alexei-passionate.webp');
    expect(resolved.narrator.portraits?.hopeful).toBe('assets/pov/bai-1-lien-xo/alexei-hopeful.webp');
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

    for (let i = 0; i < resolved.scenes.length; i++) {
      const s = resolved.scenes[i];
      expect(s.imageUrl).toBe(`assets/pov/bai-1-lien-xo/scene-0${i + 1}.webp`);
      expect(/\b(tôi|chúng tôi)\b/i.test(s.firstPersonLine), `Scene ${s.year} must be first-person`).toBe(true);
      expect(s.loreChips.length, `Scene ${s.year} must include SGK hotspot`).toBeGreaterThanOrEqual(1);
    }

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

  it('removes bottom nav bar & crude SVG backdrops, uses Top 3.5px Stories bar + Top-Right Floating Pill, and preserves E2E selectors', () => {
    // TimelinePlayer preserves every lesson-timeline.spec.js selector
    expect(timelinePlayerSrc).toContain('id={`viewport-${prefix}-timeline`}');
    expect(timelinePlayerSrc).toContain('timeline-mode-label');
    expect(timelinePlayerSrc).toContain('timeline-year');
    expect(timelinePlayerSrc).toContain('timeline-dot');
    expect(timelinePlayerSrc).toContain('id={`timeline-slider-${prefix}`}');
    expect(timelinePlayerSrc).toContain('id={`time-readout-${prefix}`}');
    expect(timelinePlayerSrc).toContain('id={`btn-play-${prefix}`}');
    expect(timelinePlayerSrc).toContain('id={`btn-next-${prefix}`}');
    expect(timelinePlayerSrc).toContain('id={`btn-prev-${prefix}`}');
    expect(timelinePlayerSrc).toContain('id={`btn-rewind-${prefix}`}');
    expect(timelinePlayerSrc).toContain('<video');
    expect(timelinePlayerSrc).toContain('h-[3.5px]');
    expect(timelinePlayerSrc).toContain('role="toolbar"');

    // Zero crude geometric SVG scene backdrops & zero bottom control bar deck
    expect(timelinePlayerSrc).not.toContain('PovSceneBackdrop');
    expect(narratorAvatarSrc).not.toContain('PovSceneBackdrop');
    expect(timelinePlayerSrc).not.toContain('player-slider');
    expect(proceduralPovSrc).not.toContain('border-t border-white');

    // Zero backdrop-blur / backdrop-filter / <canvas> across all POV components
    const combined = `${timelinePlayerSrc}\n${proceduralPovSrc}\n${narratorAvatarSrc}`;
    expect(combined).not.toMatch(/backdrop-blur|backdrop-filter|<canvas/i);

    // Zero redundant Storytime POV / Procedural POV bars in Player.tsx while preserving TimelinePlayer TTS & ResourceArbiter
    expect(playerSrc).not.toMatch(/Trình kể chuyện Procedural POV siêu nhẹ|JSON-to-Media, không tải MP4|Mở Procedural POV|Storytime POV —|Nghe kể chuyện theo từng cảnh|Mở lời kể|bai-1-nuoc-nga-va-lien-xo/i);
    expect(timelinePlayerSrc).toContain('resourceArbiter.acquireMediaSlot');
    expect(timelinePlayerSrc).toContain('resourceArbiter.releaseMediaSlot');
    expect(timelinePlayerSrc).toContain('ttsEngine.speak');
  });
});
