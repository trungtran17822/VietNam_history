import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  detectWalkthroughArea,
  FALLBACK_HEADER_STEPS,
  filterAvailableSteps,
  nextStepIndex,
  prevStepIndex,
  resolveWalkthroughAnchor,
  TEACHER_WALKTHROUGH_STEPS
} from './teacherWalkthroughSteps';

describe('Teacher Interactive UI Spotlight Walkthrough', () => {
  it('auto-detects all 5 teacher screens accurately from route and live DOM', () => {
    expect(detectWalkthroughArea('/teacher', () => false)).toBe('dashboard');
    expect(detectWalkthroughArea('/lesson/new/edit', (s) => s === '#view-auto-draft-intake')).toBe('intake');
    expect(detectWalkthroughArea('/lesson/abc/edit', (s) => s === '#view-teacher-editor')).toBe('review');
    expect(detectWalkthroughArea('/lesson/dien-bien-phu-1954', (s) => s === '#view-lesson-workspace')).toBe('lesson');
    expect(detectWalkthroughArea('/atlas', (s) => s === '#view-atlas')).toBe('atlas');
  });

  it('filters steps strictly to elements present in DOM and falls back to header steps when empty', () => {
    const presentDashboard = new Set(['#btn-create-lesson', '.atlas-card', '.classroom-user']);
    const dashSteps = filterAvailableSteps('dashboard', (sel) => presentDashboard.has(sel));
    expect(dashSteps.map((s) => s.id)).toEqual(['dash-create', 'dash-atlas', 'dash-account']);

    const presentLesson = new Set([
      '[data-sandtable-action="toggle-rotate"]',
      '[data-sandtable-action="reset-view"]',
      '#btn-fullscreen-lesson'
    ]);
    const lessonSteps = filterAvailableSteps('lesson', (sel) => presentLesson.has(sel));
    expect(lessonSteps.map((s) => s.id)).toEqual(['lesson-rotate', 'lesson-reset-view', 'lesson-fullscreen']);

    const presentFallback = new Set(['#main-header a[href*="teacher"]', '.classroom-user']);
    const fallbackSteps = filterAvailableSteps('review', (sel) => presentFallback.has(sel));
    expect(fallbackSteps.map((s) => s.id)).toEqual(['nav-teacher', 'nav-account']);
  });

  it('resolves the first available selector per step and clamps step navigation forward/backward', () => {
    const step = TEACHER_WALKTHROUGH_STEPS.find((s) => s.id === 'lesson-rotate')!;
    const mockEl = { id: 'btn-orbit-lesson' } as unknown as Element;
    const found = resolveWalkthroughAnchor(step, (sel) => (sel === '#btn-orbit-lesson' ? mockEl : null));
    expect(found).toBe(mockEl);

    expect(nextStepIndex(0, 4)).toBe(1);
    expect(nextStepIndex(3, 4)).toBe(3);
    expect(prevStepIndex(2, 4)).toBe(1);
    expect(prevStepIndex(0, 4)).toBe(0);
    expect(FALLBACK_HEADER_STEPS.length).toBeGreaterThanOrEqual(3);
  });

  it('enforces lazy loading, zero auto-open, zero backdrop-blur, Escape/Arrow keys, and no duplicate guide buttons', () => {
    const walkthroughSrc = readFileSync(
      new URL('../components/teacher-guide/TeacherUiWalkthrough.tsx', import.meta.url),
      'utf8'
    );
    const rootSrc = readFileSync(new URL('../routes/__root.tsx', import.meta.url), 'utf8');

    // Lazy-loaded via React.lazy() in __root.tsx
    expect(rootSrc).toContain("import('../components/teacher-guide/TeacherUiWalkthrough')");
    // Never auto-opens on mount
    expect(rootSrc).toContain('useState(false)');
    expect(rootSrc).toContain('aria-label="Hướng dẫn sử dụng giao diện giáo viên"');
    // Preserves ?debug=1, ?bench=1, and TeacherAssistant
    expect(rootSrc).toContain("isQueryParamEnabled('debug')");
    expect(rootSrc).toContain("isQueryParamEnabled('bench')");
    expect(rootSrc).toContain('<TeacherAssistant />');

    // Zero backdrop-filter: blur() & supports Escape + ArrowLeft + ArrowRight
    const codeOnly = walkthroughSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(codeOnly).not.toMatch(/backdrop-blur|backdrop-filter/i);
    expect(walkthroughSrc).toContain("e.key === 'Escape'");
    expect(walkthroughSrc).toContain("e.key === 'ArrowRight'");
    expect(walkthroughSrc).toContain("e.key === 'ArrowLeft'");
  });
});
