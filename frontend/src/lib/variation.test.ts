// variationOf: the stage 4 table follows the student's choices (deterministic, pure, schema-valid).
import { describe, expect, test } from 'vitest';
import type { Choices } from './engine';
import { originalChoices } from './engine';
import { isTimelineMode, validateLesson, type Lesson } from './lesson-schema';
import { choicesKey, NO_VISIBLE_CHANGE_NOTE, truncatePolyline, variationOf, type VariationLesson } from './variation';

const lessonFiles = import.meta.glob('../content/lessons/*.json', { eager: true, import: 'default' });
const all = Object.values(lessonFiles) as Lesson[];
const full = all.filter((l) => !isTimelineMode(l) && l.simulation && (l.question?.variables?.length ?? 0) >= 3);

// A small controllable lesson: one variable, options with chosen deltas.
function synthetic(deltas: { timeDelta?: number; casualtyDelta?: number; positionScoreDelta?: number }, counts: Record<string, number> = { taySonInfantry: 48, aSpecial: 6, qingInfantry: 54, bArtillery: 6 }) {
  const option = (id: string, isOriginal: boolean, d = {}) => ({ id, name: id, desc: '', isOriginal, assumptions: '', timeDelta: 0, casualtyDelta: 0, positionScoreDelta: 0, ...d });
  const lesson = {
    baseline: { durationHours: 36, casualties: 1800, positionScore: 95, ratingText: 'x' },
    factions: { a: { name: 'Quân A', color: '#a8412f' }, b: { name: 'Quân B', color: '#3e5c76' } },
    question: { variables: [{ id: 'v', title: 'v', description: '', options: [option('orig', true), option('alt', false, deltas)] }] },
    simulation: {
      unitCounts: counts,
      scene: {
        terrain: 'plain' as const,
        labels: [],
        features: [],
        routes: [
          { faction: 'a' as const, points: [[0, 80], [0, 40], [0, 0]] as [number, number][], from: 0.1, to: 0.6 },
          { faction: 'b' as const, points: [[40, 0], [10, 0]] as [number, number][], from: 0.5, to: 0.9 }
        ],
        formations: { a: { from: [0, 50] as [number, number], to: [0, 0] as [number, number] }, b: { from: [0, -20] as [number, number], to: [0, -50] as [number, number] } }
      }
    }
  } as unknown as VariationLesson;
  return lesson;
}
const ALT: Choices = { v: 'alt' };
const ORIG: Choices = { v: 'orig' };

describe('variationOf', () => {
  test('original choices: the very same lesson, no changes', () => {
    const l = synthetic({ timeDelta: 20 });
    const v = variationOf(l, ORIG);
    expect(v.lesson).toBe(l);
    expect(v.changes).toEqual([]);
    expect(v.identical).toBe(true);
    expect(v.ghostRoutes).toEqual([]);
  });

  test('neutral deltas on a non original option leave the simulation untouched', () => {
    const l = synthetic({});
    const v = variationOf(l, ALT);
    expect(v.lesson.simulation).toBe(l.simulation);
    expect(v.changes).toEqual([]);
    expect(v.identical).toBe(false);
    expect(NO_VISIBLE_CHANGE_NOTE).toMatch(/không đổi/);
  });

  test('deterministic and does not mutate its input', () => {
    const l = synthetic({ timeDelta: 20, casualtyDelta: 900, positionScoreDelta: -30 });
    const before = JSON.stringify(l);
    const a = variationOf(l, ALT);
    const b = variationOf(l, ALT);
    expect(JSON.stringify(l)).toBe(before);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.lesson).not.toBe(l);
    expect(a.lesson.simulation).not.toBe(l.simulation);
  });

  test('slower: side A arrives later, side B untouched', () => {
    const l = synthetic({ timeDelta: 18 }); // 54 / 36 = 1.5
    const v = variationOf(l, ALT);
    const [a, b] = v.lesson.simulation!.scene.routes;
    expect(a.from).toBeGreaterThan(0.1);
    expect(a.to).toBeGreaterThan(0.6);
    expect(a.to).toBeLessThanOrEqual(1);
    expect(b).toEqual(l.simulation!.scene.routes[1]);
    expect(v.changes).toHaveLength(1);
    expect(v.changes[0]).toContain('Quân A');
    expect(v.changes[0]).toContain('chậm hơn');
    expect(v.changes[0]).toContain('1,5');
  });

  test('faster: side A arrives earlier and the ratio is clamped to 0.6', () => {
    const l = synthetic({ timeDelta: -20 }); // 16 / 36 = 0.44 -> clamp 0.6 (min duration 12 keeps 16)
    const v = variationOf(l, ALT);
    const a = v.lesson.simulation!.scene.routes[0];
    expect(a.to).toBeCloseTo(0.36, 2);
    expect(a.from).toBeCloseTo(0.06, 2);
    expect(v.changes[0]).toContain('nhanh hơn');
    expect(v.changes[0]).toContain('0,6');
  });

  test('huge delay clamps at 1.5 and keeps order and a minimum span', () => {
    const l = synthetic({ timeDelta: 500 });
    l.simulation!.scene.routes[0].from = 0.9;
    l.simulation!.scene.routes[0].to = 0.95;
    const a = variationOf(l, ALT).lesson.simulation!.scene.routes[0];
    expect(a.to).toBeLessThanOrEqual(1);
    expect(a.from).toBeLessThan(a.to);
    expect(a.to - a.from).toBeGreaterThanOrEqual(0.05 - 1e-9);
    expect(a.from).toBeGreaterThanOrEqual(0);
  });

  test('more casualties: fewer A pieces (aliases normalised), min 1, B unchanged', () => {
    const l = synthetic({ casualtyDelta: 1800 }); // ratio 2 -> factor 0.55 (clamped)
    const v = variationOf(l, ALT);
    const counts = v.lesson.simulation!.unitCounts!;
    expect(counts.aInfantry).toBe(Math.round(48 * 0.55));
    expect(counts.aSpecial).toBe(Math.round(6 * (1 - 0.45 * 0.5)));
    expect(counts.aSpecial).toBeGreaterThan(counts.aInfantry / 12);
    expect(counts.bInfantry).toBe(54);
    expect(counts.bArtillery).toBe(6);
    expect('taySonInfantry' in counts).toBe(false);
    expect(v.changes.some((c) => c.includes('ít hơn') && c.includes('Quân A'))).toBe(true);
  });

  test('fewer casualties: more A pieces, never above the schema limit; a non zero count never reaches 0', () => {
    const l = synthetic({ casualtyDelta: -1000 }, { aInfantry: 290, aSpecial: 1, bInfantry: 5 });
    const counts = variationOf(l, ALT).lesson.simulation!.unitCounts!;
    expect(counts.aInfantry).toBeLessThanOrEqual(300);
    expect(counts.aInfantry).toBeGreaterThan(290);
    const tiny = variationOf(synthetic({ casualtyDelta: 1800 }, { aInfantry: 1, aSpecial: 0 }), ALT).lesson.simulation!.unitCounts!;
    expect(tiny.aInfantry).toBeGreaterThanOrEqual(1);
    expect(tiny.aSpecial).toBe(0);
  });

  test('lower position score: A routes and formation stop short, original kept as ghost', () => {
    const l = synthetic({ positionScoreDelta: -40 });
    const v = variationOf(l, ALT);
    const a = v.lesson.simulation!.scene.routes[0];
    const original = l.simulation!.scene.routes[0];
    expect(a.points[a.points.length - 1][1]).toBeGreaterThan(original.points[original.points.length - 1][1]);
    expect(a.points[0]).toEqual(original.points[0]);
    const formation = v.lesson.simulation!.scene.formations!.a!;
    expect(formation.to[1]).toBeLessThan(0 + 40); // moved back toward 'from' (y 50) from 0
    expect(formation.to[1]).toBeGreaterThan(0);
    expect(v.ghostRoutes).toEqual([original.points]);
    expect(v.changes.some((c) => c.includes('dừng sớm hơn') && c.includes('65%'))).toBe(true);
    // never shorter than 65% of the route: route length 80, so the end is at y <= 28
    expect(a.points[a.points.length - 1][1]).toBeLessThanOrEqual(80 - 0.65 * 80 + 0.01);
  });

  test('missing pieces are handled', () => {
    const base = synthetic({ timeDelta: 10, casualtyDelta: 600, positionScoreDelta: -30 });
    const noRoutes = structuredClone(base);
    noRoutes.simulation!.scene.routes = [];
    delete noRoutes.simulation!.scene.formations;
    delete noRoutes.simulation!.unitCounts;
    expect(variationOf(noRoutes, ALT).changes).toEqual([]);
    const noBaseline = { ...base, baseline: undefined } as VariationLesson;
    expect(variationOf(noBaseline, ALT).changes).toEqual([]);
    const noSim = { ...base, simulation: undefined } as VariationLesson;
    expect(variationOf(noSim, ALT).lesson).toBe(noSim);
    const noFactions = { ...base, factions: undefined } as VariationLesson;
    expect(variationOf(noFactions, ALT).changes[0]).toContain('Phe A');
  });

  test('higher score: B loses pieces and retreats a little further', () => {
    const l = synthetic({ positionScoreDelta: 5 }); // baseline 95 -> 100
    const v = variationOf(l, ALT);
    expect(v.lesson.simulation!.unitCounts!.bInfantry).toBeLessThan(54);
    const b = v.lesson.simulation!.scene.formations!.b!;
    expect(b.to[1]).toBeLessThan(-50);
    expect(v.changes.some((c) => c.includes('Quân B'))).toBe(true);
  });

  test('timeline-mode lessons are left alone', () => {
    const l = { ...synthetic({ timeDelta: 20 }), explorationMode: 'ussr_charts' } as VariationLesson;
    const v = variationOf(l, ALT);
    expect(v.lesson).toBe(l);
    expect(v.changes).toEqual([]);
  });

  test('truncatePolyline keeps the start, interpolates the cut and never mutates', () => {
    const pts: [number, number][] = [[0, 0], [10, 0], [10, 10]];
    const copy = JSON.stringify(pts);
    expect(truncatePolyline(pts, 0.5)).toEqual([[0, 0], [10, 0]]);
    expect(truncatePolyline(pts, 0.75)).toEqual([[0, 0], [10, 0], [10, 5]]);
    expect(truncatePolyline(pts, 1)).toEqual(pts);
    expect(JSON.stringify(pts)).toBe(copy);
  });

  test('choicesKey follows the lesson variable order', () => {
    const l = synthetic({});
    expect(choicesKey(l, { v: 'alt' })).toBe('v=alt');
    expect(choicesKey(l, { v: 'alt' })).not.toBe(choicesKey(l, { v: 'orig' }));
  });
});

describe('variationOf on the bundled lessons', () => {
  test('there are full lessons to check', () => {
    expect(full.length).toBeGreaterThanOrEqual(6);
  });

  for (const lesson of full) {
    test(`${lesson.id}: every combination stays valid and deterministic`, () => {
      const variables = lesson.question!.variables;
      const original = JSON.stringify(lesson);
      let combos: Choices[] = [{}];
      for (const v of variables) combos = combos.flatMap((c) => v.options.map((o) => ({ ...c, [v.id]: o.id })));
      expect(combos.length).toBeLessThanOrEqual(256);
      let changed = 0;
      for (const choices of combos) {
        const a = variationOf(lesson as unknown as VariationLesson, choices);
        const identical = variables.every((v) => v.options.find((o) => o.id === choices[v.id])?.isOriginal);
        if (identical) {
          expect(a.lesson).toBe(lesson);
          expect(a.changes).toEqual([]);
          continue;
        }
        if (a.changes.length) {
          changed += 1;
          expect(validateLesson(a.lesson)).toEqual([]);
          for (const line of a.changes) expect(line).toBe(line.normalize('NFC'));
          expect(a.lesson.simulation).not.toBe(lesson.simulation);
        }
        expect(JSON.stringify(variationOf(lesson as unknown as VariationLesson, choices).lesson)).toBe(JSON.stringify(a.lesson));
      }
      expect(JSON.stringify(lesson)).toBe(original);
      expect(changed).toBeGreaterThan(0);
    });
  }

  test('original choices of every lesson give no changes', () => {
    for (const lesson of all) expect(variationOf(lesson as unknown as VariationLesson, originalChoices(lesson)).changes).toEqual([]);
  });
});
