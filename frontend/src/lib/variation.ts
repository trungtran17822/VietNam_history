// Stage 4: the sand table that follows the student's choices. Pure and UI-free.
// `variationOf` takes the numbers the deterministic engine already gives (custom result versus the
// lesson baseline) and bends the scene a little: A's routes arrive later or earlier, A's pieces
// shrink or grow, A's advance stops short, B loses a little ground. Nothing here is a historical
// claim; every effect is an illustration of the lesson's own assumed coefficients.
import { calculate, type Choices } from './engine';
import { isTimelineMode, type Lesson } from './lesson-schema';
import { normalizeCounts } from '../scene/counts';

type Point = [number, number];
type VariationSimulation = NonNullable<Lesson['simulation']>;
export type VariationLesson = Pick<Lesson, 'baseline' | 'question' | 'explanations' | 'explorationMode'> & {
  simulation?: VariationSimulation;
  factions?: { a?: { name?: string }; b?: { name?: string } } | undefined;
};

export type Variation<T extends VariationLesson> = {
  /** The lesson to hand to the player: a structural clone with a modified simulation, or `lesson` itself when nothing changes. */
  lesson: T;
  /** Short Vietnamese lines saying exactly what differs on the table. Empty when nothing differs. */
  changes: string[];
  /** True when every choice is the original one. */
  identical: boolean;
  /** The original side A route polylines, only when a route was shortened (for a ghost line). Never part of lesson data. */
  ghostRoutes: Point[][];
};

export const NO_CHANGE_NOTE = 'Em giữ nguyên các phương án gốc nên sa bàn giống diễn biến gốc.';
export const NO_VISIBLE_CHANGE_NOTE = 'Với các lựa chọn này, hình dạng sa bàn không đổi; khác biệt nằm ở các chỉ số trong bảng so sánh.';
export const VARIATION_NOTE = 'Đây là minh họa theo hệ số giả định của bài, không phải kết luận lịch sử.';

// Clamps of every effect (also documented in the tests).
export const TIME_RATIO_RANGE: [number, number] = [0.6, 1.5];
export const COUNT_FACTOR_RANGE: [number, number] = [0.55, 1.2];
export const MIN_ROUTE_SHARE = 0.65;
const MIN_ROUTE_SPAN = 0.08;
const TIME_EPS = 0.03;
const SCORE_STEP = 3; // a score change smaller than this leaves the route alone
const SPECIAL_SHARE = 0.5; // special pieces react half as much as the infantry
const MAX_B_LOSS = 0.15;
const MAX_COUNT = 300; // sceneSchema limit

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round2 = (n: number) => Math.round(n * 100) / 100;
const vi1 = (n: number) => n.toFixed(1).replace('.', ',');

function lerp(a: Point, b: Point, t: number): Point {
  return [round2(a[0] + (b[0] - a[0]) * t), round2(a[1] + (b[1] - a[1]) * t)];
}

/** The first `share` (0..1) of a polyline by length; the cut point is interpolated. Always at least 2 points. */
export function truncatePolyline(points: Point[], share: number): Point[] {
  if (points.length < 2 || share >= 1) return points.map((p) => [...p] as Point);
  const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  if (total === 0) return points.map((p) => [...p] as Point);
  let target = total * clamp(share, 0, 1);
  const out: Point[] = [[...points[0]] as Point];
  for (let i = 0; i < lengths.length; i += 1) {
    if (target <= lengths[i]) {
      out.push(lerp(points[i], points[i + 1], lengths[i] === 0 ? 0 : target / lengths[i]));
      return out;
    }
    target -= lengths[i];
    out.push([...points[i + 1]] as Point);
  }
  return out;
}

/** Stretch (ratio > 1) or squeeze (< 1) a route's time window along the timeline, keeping order and a minimum span. */
function retime(from: number, to: number, ratio: number): [number, number] {
  const span = Math.min(MIN_ROUTE_SPAN, Math.max(0, to - from));
  const newFrom = clamp(from * ratio, 0, 1 - span);
  const newTo = clamp(Math.max(to * ratio, newFrom + span), 0, 1);
  return [round2(newFrom), round2(Math.max(round2(newTo), round2(newFrom)))];
}

export function variationOf<T extends VariationLesson>(lesson: T, choices: Choices): Variation<T> {
  const none = (identical: boolean): Variation<T> => ({ lesson, changes: [], identical, ghostRoutes: [] });
  const variables = lesson.question?.variables ?? [];
  if (!lesson.simulation || isTimelineMode(lesson) || !variables.length || !lesson.baseline) {
    const identical = variables.every((v) => {
      const picked = v.options.find((o) => o.id === choices[v.id]) ?? v.options[0];
      return !picked || picked.isOriginal;
    });
    return none(identical);
  }

  const result = calculate(lesson, choices);
  if (result.isIdenticalToOriginal) return none(true);

  const { original, student } = result;
  const nameA = lesson.factions?.a?.name || 'Phe A';
  const nameB = lesson.factions?.b?.name || 'Phe B';
  const sim: VariationSimulation = structuredClone(lesson.simulation);
  const scene = sim.scene;
  const changes: string[] = [];
  const ghostRoutes: Point[][] = [];

  // 1. Time: A's routes arrive later or earlier on the same timeline.
  const ratio = clamp(student.durationHours / original.durationHours, ...TIME_RATIO_RANGE);
  const aRoutes = scene.routes.filter((r) => r.faction === 'a');
  if (Math.abs(ratio - 1) >= TIME_EPS && aRoutes.length) {
    let moved = false;
    for (const r of aRoutes) {
      const [from, to] = retime(r.from, r.to, ratio);
      if (from !== r.from || to !== r.to) moved = true;
      r.from = from;
      r.to = to;
    }
    if (moved) changes.push(ratio > 1 ? `${nameA} tới nơi chậm hơn trên sa bàn (khoảng ${vi1(ratio)} lần thời gian gốc).` : `${nameA} tới nơi nhanh hơn trên sa bàn (khoảng ${vi1(ratio)} lần thời gian gốc).`);
  }

  // 2. Casualties: A's pieces shrink or grow with the relative casualties; B's shrink a little when A holds the field better.
  const casualtyRatio = original.casualties > 0 ? student.casualties / original.casualties : 1;
  const factorA = clamp(1 - (casualtyRatio - 1) * 0.5, ...COUNT_FACTOR_RANGE);
  const drop = original.positionScore - student.positionScore;
  const rise = student.positionScore - original.positionScore;
  const factorB = rise >= 2 ? 1 - Math.min(MAX_B_LOSS, rise * 0.03) : 1;
  let aCountsChanged = false;
  let bCountsChanged = false;
  if (sim.unitCounts) {
    const counts = normalizeCounts(sim.unitCounts);
    const next: Record<string, number> = {};
    for (const [key, value] of Object.entries(counts)) {
      let factor = 1;
      if (key.startsWith('a')) factor = /special/i.test(key) ? 1 - (1 - factorA) * SPECIAL_SHARE : factorA;
      else if (key.startsWith('b')) factor = factorB;
      let n = Math.round(value * factor);
      if (value > 0) n = Math.max(1, n);
      n = Math.min(MAX_COUNT, Math.max(0, n));
      next[key] = n;
      if (n !== value) {
        if (key.startsWith('a')) aCountsChanged = true;
        else if (key.startsWith('b')) bCountsChanged = true;
      }
    }
    if (aCountsChanged || bCountsChanged) sim.unitCounts = next;
  }
  if (aCountsChanged) changes.push(factorA < 1 ? `Số quân cờ của ${nameA} trên bàn ít hơn, theo hệ số tổn thất giả định của bài.` : `Số quân cờ của ${nameA} trên bàn nhiều hơn, theo hệ số tổn thất giả định của bài.`);

  // 3. Position score: A's advance stops short when the score drops; B gives up a little more ground when it rises.
  if (drop >= SCORE_STEP) {
    const share = clamp(1 - drop * 0.009, MIN_ROUTE_SHARE, 1);
    let cut = false;
    for (const r of aRoutes) {
      ghostRoutes.push(r.points.map((p) => [...p] as Point));
      r.points = truncatePolyline(r.points as Point[], share);
      cut = true;
    }
    const formationA = scene.formations?.a;
    if (formationA) {
      formationA.to = lerp(formationA.from as Point, formationA.to as Point, share);
      cut = true;
    }
    if (cut) changes.push(`Mũi tiến quân của ${nameA} dừng sớm hơn trên bản đồ (khoảng ${Math.round(share * 100)}% đoạn đường gốc).`);
    else ghostRoutes.length = 0;
  }
  let bPulledBack = false;
  if (rise >= 2) {
    const formationB = scene.formations?.b;
    if (formationB) {
      const extend = 1 + Math.min(MAX_B_LOSS, rise * 0.03);
      const to = lerp(formationB.from as Point, formationB.to as Point, extend);
      formationB.to = [clamp(to[0], -120, 120), clamp(to[1], -93, 93)];
      bPulledBack = true;
    }
  }
  if (bCountsChanged || bPulledBack) changes.push(`${nameB} chịu thiệt hơn trên bàn${bCountsChanged ? ': ít quân cờ hơn' : ''}${bPulledBack ? `${bCountsChanged ? ' và' : ':'} lùi xa hơn` : ''}.`);

  if (!changes.length) return none(false);
  return { lesson: { ...lesson, simulation: sim }, changes, identical: false, ghostRoutes };
}

/** A stable React key for a set of choices (variable order of the lesson, not of the object). */
export function choicesKey(lesson: Pick<Lesson, 'question'>, choices: Choices): string {
  return (lesson.question?.variables ?? []).map((v) => `${v.id}=${choices[v.id] ?? ''}`).join('|');
}
