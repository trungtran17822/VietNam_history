import type {
  CompiledAtlas,
  CompiledLesson,
  CurriculumMap,
  KnowledgeGraph,
  PracticeBank,
  RubricBank,
  RubricItem
} from '@schemas/index';

// Lightweight metadata-only map (~400 B) so getBundledLessonIds/Revision remain synchronous.
const compiledLessonRevisions = import.meta.glob<number | undefined>(
  '../../../content/compiled/lessons/*.json',
  { import: 'revision', eager: true }
);

// SHA-256 of every compiled file (`scripts/generate-checksums.mjs`, part of `verify:content`): a few KB, read eagerly so
// storage can tell when a bundled lesson changed even if nobody bumped its `revision`.
const compiledChecksums = Object.values(
  import.meta.glob<Record<string, { sha256: string }>>('../../../content/compiled/manifest-checksums.json', { import: 'files', eager: true })
)[0] ?? {};

const idFromPath = (filePath: string): string =>
  filePath.split('/').pop()!.replace(/\.json$/, '');

const pathForId = (id: string): string | undefined =>
  Object.keys(compiledLessonRevisions).find((p) => idFromPath(p) === id);

// Dev/Vitest lazy module loaders; dead-code-eliminated by Vite in production builds
// where `frontend/dist/compiled/*.json` is the single canonical payload (no duplicate JS chunks).
const devLessonLoaders = !import.meta.env.PROD
  ? import.meta.glob<CompiledLesson>('../../../content/compiled/lessons/*.json', { import: 'default' })
  : null;

const compiledLessonCache = new Map<string, CompiledLesson>();
let atlasCache: CompiledAtlas | null = null;
let rubricsCache: RubricBank | null = null;
let graphCache: KnowledgeGraph | null = null;
let practiceBankCache: PracticeBank | null = null;
let curriculumCache: CurriculumMap | null = null;

async function fetchCompiledJson<T>(relPath: string): Promise<T> {
  const base = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
  const url = `${base}compiled/${relPath}`;
  try {
    const res = await fetch(url);
    if (res.ok) {
      return (await res.json()) as T;
    }
  } catch {
    // Offline or flaky LAN Wi-Fi: try verified LAN Offline (IndexedDB) cache
  }
  const { getCachedOfflineJson } = await import('@packages/offline-store/index');
  const cached = await getCachedOfflineJson<T>(relPath);
  if (cached) return cached;
  throw new Error(`Không thể tải học liệu đã biên dịch: "${relPath}"`);
}

/** Natural Grade-9 curriculum order: bai-1..bai-24 -> chu-de-* -> Vietnam heritage battles. */
export function compareLessonIds(a: string, b: string): number {
  const rank = (id: string): [number, number, string] => {
    const bai = /^bai-(\d+)-/.exec(id);
    if (bai) return [0, Number(bai[1]), id];
    const cd = /^chu-de-(\d+)-/.exec(id);
    if (cd) return [1, Number(cd[1]), id];
    return [2, 0, id];
  };
  const ra = rank(a);
  const rb = rank(b);
  if (ra[0] !== rb[0]) return ra[0] - rb[0];
  if (ra[1] !== rb[1]) return ra[1] - rb[1];
  return ra[2].localeCompare(rb[2]);
}

/** List all compiled lesson IDs available in `content/compiled/lessons/` in Grade-9 textbook order. */
export function getBundledLessonIds(): string[] {
  return Object.keys(compiledLessonRevisions).map(idFromPath).sort(compareLessonIds);
}

/** Read a compiled lesson's revision eagerly (lightweight metadata for storage migration). */
export function getBundledLessonRevision(id: string): number {
  const match = pathForId(id);
  if (!match) return 1;
  return compiledLessonRevisions[match] ?? 1;
}

/** SHA-256 of a compiled lesson file, or null when the checksum list does not know it. */
export function getBundledLessonChecksum(id: string): string | null {
  return compiledChecksums[`lessons/${id}.json`]?.sha256 ?? null;
}

/** Lazily load a compiled lesson contract from `compiled/lessons/<id>.json`. */
export async function loadCompiledLesson(id: string): Promise<CompiledLesson> {
  const cached = compiledLessonCache.get(id);
  if (cached) return structuredClone(cached);

  const match = pathForId(id);
  if (!match) {
    throw new Error(`Không tìm thấy bài học đã biên dịch: "${id}"`);
  }

  let lesson: CompiledLesson;
  if (import.meta.env.PROD) {
    lesson = await fetchCompiledJson<CompiledLesson>(`lessons/${id}.json`);
  } else {
    lesson = await devLessonLoaders![match]();
  }
  compiledLessonCache.set(id, lesson);
  return structuredClone(lesson);
}

/** Lazily load the runtime v2 lesson payload consumed by Classroom / 3D / Timeline UI. */
export async function loadRuntimeLesson<T = Record<string, unknown>>(id: string): Promise<T> {
  const compiled = await loadCompiledLesson(id);
  return structuredClone(compiled.runtimeV2) as T;
}

/** Lazily load the compiled Atlas (127+ landmarks, 34 provinces, Hoàng Sa & Trường Sa sovereignty lock). */
export async function loadCompiledAtlas(): Promise<CompiledAtlas> {
  if (atlasCache) return atlasCache;
  if (import.meta.env.PROD) {
    atlasCache = await fetchCompiledJson<CompiledAtlas>('atlas.json');
  } else {
    const mod = await import('@content/compiled/atlas.json');
    atlasCache = mod.default as unknown as CompiledAtlas;
  }
  return atlasCache;
}

/** Lazily load the compiled Rubric Bank for Micro-Rubric / open-discussion evaluation. */
export async function loadCompiledRubrics(): Promise<RubricBank> {
  if (rubricsCache) return rubricsCache;
  if (import.meta.env.PROD) {
    rubricsCache = await fetchCompiledJson<RubricBank>('rubrics.json');
  } else {
    const mod = await import('@content/compiled/rubrics.json');
    rubricsCache = mod.default as unknown as RubricBank;
  }
  return rubricsCache;
}

/** Lazily load rubrics belonging to a specific lesson. */
export async function loadLessonRubrics(lessonId: string): Promise<RubricItem[]> {
  const bank = await loadCompiledRubrics();
  return bank.rubrics.filter((r) => r.lessonId === lessonId);
}

/** Lazily load the compiled Mini Knowledge Graph (< 500 KB) with lesson/atlas deep links. */
export async function loadCompiledKnowledgeGraph(): Promise<KnowledgeGraph> {
  if (graphCache) return graphCache;
  if (import.meta.env.PROD) {
    graphCache = await fetchCompiledJson<KnowledgeGraph>('knowledge-graph.json');
  } else {
    const mod = await import('@content/compiled/knowledge-graph.json');
    graphCache = mod.default as unknown as KnowledgeGraph;
  }
  return graphCache;
}

/** Lazily load the compiled Practice Bank (lesson summaries + curated exam questions). */
export async function loadCompiledPracticeBank(): Promise<PracticeBank> {
  if (practiceBankCache) return practiceBankCache;
  if (import.meta.env.PROD) {
    practiceBankCache = await fetchCompiledJson<PracticeBank>('practice-bank.json');
  } else {
    const mod = await import('@content/compiled/practice-bank.json');
    practiceBankCache = mod.default as unknown as PracticeBank;
  }
  return practiceBankCache;
}

/** Lazily load the curriculum map (Ministry programmes + textbook tables of contents, no lesson text). */
export async function loadCompiledCurriculum(): Promise<CurriculumMap> {
  if (curriculumCache) return curriculumCache;
  if (import.meta.env.PROD) {
    curriculumCache = await fetchCompiledJson<CurriculumMap>('curriculum.json');
  } else {
    const mod = await import('@content/compiled/curriculum.json');
    curriculumCache = mod.default as unknown as CurriculumMap;
  }
  return curriculumCache;
}
