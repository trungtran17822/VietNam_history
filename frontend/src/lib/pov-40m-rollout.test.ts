import { describe, expect, it } from 'vitest';
import lessonPageSrc from '../components/LessonPage.tsx?raw';
import timelinePlayerSrc from '../components/TimelinePlayer.tsx?raw';
import proceduralPovSrc from '../components/ProceduralPovPlayer.tsx?raw';
import { getBundledLessonIds, loadCompiledLesson } from '../data/contentLoader';
import { isTimelineMode } from './lesson-schema';
import { resolveLessonPovScript, type PovLessonInput } from './pov-script';

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

describe('40-Minute Full-Bleed Cinema POV Standard & 3D Hybrid Rollout (All 31 Lessons)', () => {
  it('supports Tiết học 40p (with chapterCheckpoint discussion stops) and Xem nhanh modes without bottom nav or heavy blur', () => {
    expect(timelinePlayerSrc).toContain('pov-pacing-toggle');
    expect(timelinePlayerSrc).toContain('pov-pacing-readout');
    expect(timelinePlayerSrc).toContain('pov-checkpoint-dialog');
    expect(timelinePlayerSrc).toContain('Điểm dừng thảo luận 40 phút');
    expect(timelinePlayerSrc).toContain('Mở pha này trên Sa bàn 3D');
    expect(proceduralPovSrc).toContain('Điểm dừng thảo luận');
    expect(`${timelinePlayerSrc}\n${proceduralPovSrc}\n${lessonPageSrc}`).not.toMatch(
      /backdrop-blur|backdrop-filter/i
    );
  });

  it('keeps 3D lessons defaulting to Sa bàn 3D without mounting timeline POV until switched', () => {
    expect(lessonPageSrc).toContain("useState<'3d' | 'pov'>('3d')");
    expect(lessonPageSrc).toContain("setVisualMode('3d')");
    expect(lessonPageSrc).toContain('Sa bàn 3D');
    expect(lessonPageSrc).toContain('Video Kể chuyện POV (40p)');
    expect(lessonPageSrc).toContain('LazyTimelinePlayer');
    expect(lessonPageSrc).toContain('initialPacingMode="class40m"');
    expect(lessonPageSrc).toContain('onJumpTo3DPhase={handleJumpTo3DPhase}');
    // Only renders LazyTimelinePlayer when user explicitly selects visualMode === 'pov'
    expect(lessonPageSrc).toContain("!timeline && visualMode === 'pov'");
  });

  it('upgrades 100% of 31 compiled lessons to 15–18 scenes, 35–45 min pacing, first-person voice, real WebP assets & 3D phase links', async () => {
    const ids = getBundledLessonIds();
    expect(ids).toHaveLength(31);

    let hybridCount = 0;
    let purePovCount = 0;
    const narratorNames = new Set<string>();

    for (const id of ids) {
      const compiled = await loadCompiledLesson(id);
      const runtime = compiled.runtimeV2 as unknown as PovLessonInput & {
        explorationMode?: string;
      };
      const resolved40m = resolveLessonPovScript(runtime, 'class40m');

      expect(resolved40m.has40mCurriculum, `${id} must have 40m curriculum`).toBe(true);
      expect(
        resolved40m.scenes.length,
        `${id} must have 15–18 scenes`
      ).toBeGreaterThanOrEqual(15);
      expect(
        resolved40m.scenes.length,
        `${id} must have 15–18 scenes`
      ).toBeLessThanOrEqual(18);
      expect(
        resolved40m.classPacingSummary.totalMin,
        `${id} pacing must sit within 35–45 min`
      ).toBeGreaterThanOrEqual(35);
      expect(
        resolved40m.classPacingSummary.totalMin,
        `${id} pacing must sit within 35–45 min`
      ).toBeLessThanOrEqual(45);

      narratorNames.add(resolved40m.narrator.name);

      const is3d = !isTimelineMode(runtime);
      if (is3d) hybridCount++;
      else purePovCount++;

      const checkpoints = resolved40m.scenes.filter((s) => Boolean(s.chapterCheckpoint));
      expect(checkpoints.length, `${id} must have 5–6 chapter checkpoints`).toBeGreaterThanOrEqual(5);

      for (const sc of resolved40m.scenes) {
        const wc = countWords(sc.firstPersonLine);
        expect(wc, `${id} scene "${sc.title}" wordCount=${wc}`).toBeGreaterThanOrEqual(140);
        expect(wc, `${id} scene "${sc.title}" wordCount=${wc}`).toBeLessThanOrEqual(210);
        expect(/\b(tôi|chúng tôi)\b/i.test(sc.firstPersonLine), `${id} must be first-person`).toBe(true);
        expect(sc.imageUrl, `${id} must map to a real .webp image`).toMatch(/\.webp$/i);
        expect(sc.loreChips.length, `${id} scene must have >= 1 hotspot`).toBeGreaterThanOrEqual(1);

        if (is3d && sc.chapterCheckpoint) {
          expect(
            sc.chapterCheckpoint.linked3DPhaseIndex,
            `${id} 3D lesson checkpoint must link to a valid 3D phase index`
          ).toBeDefined();
          expect(sc.chapterCheckpoint.linked3DPhaseIndex!).toBeGreaterThanOrEqual(0);
          expect(sc.chapterCheckpoint.linked3DPhaseIndex!).toBeLessThan(runtime.sections.length);
        }
      }

      if (id === 'chu-de-3-chu-quyen-bien-dong') {
        const blob = JSON.stringify(resolved40m);
        expect(blob).toContain('Quần đảo Hoàng Sa');
        expect(blob).toContain('Quần đảo Trường Sa');
      }
    }

    expect(hybridCount).toBe(12);
    expect(purePovCount).toBe(19);
    // Every single lesson has its own unique witness narrator
    expect(narratorNames.size).toBe(31);
  });
});
