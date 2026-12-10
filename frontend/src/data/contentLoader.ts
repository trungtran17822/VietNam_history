import type {
  CompiledAtlas,
  CompiledLesson,
  KnowledgeGraph,
  RubricBank,
  RubricItem
} from '@schemas/index';

const compiledLessonLoaders = import.meta.glob<CompiledLesson>(
  '../../../content/compiled/lessons/*.json',
  { import: 'default' }
);

const compiledLessonRevisions = import.meta.glob<number | undefined>(
  '../../../content/compiled/lessons/*.json',
  { import: 'revision', eager: true }
);

const idFromPath = (filePath: string): string =>
  filePath.split('/').pop()!.replace(/\.json$/, '');

const pathForId = (id: string): string | undefined =>
  Object.keys(compiledLessonLoaders).find((p) => idFromPath(p) === id);

const compiledLessonCache = new Map<string, CompiledLesson>();
let atlasCache: CompiledAtlas | null = null;
let rubricsCache: RubricBank | null = null;
let graphCache: KnowledgeGraph | null = null;

/** List all compiled lesson IDs available in `content/compiled/lessons/`. */
export function getBundledLessonIds(): string[] {
  return Object.keys(compiledLessonLoaders).map(idFromPath).sort();
}

/** Read a compiled lesson's revision eagerly (lightweight metadata for storage migration). */
export function getBundledLessonRevision(id: string): number {
  const match = pathForId(id);
  if (!match) return 1;
  return compiledLessonRevisions[match] ?? 1;
}

/** Lazily load a compiled lesson contract from `content/compiled/lessons/<id>.json`. */
export async function loadCompiledLesson(id: string): Promise<CompiledLesson> {
  const cached = compiledLessonCache.get(id);
  if (cached) return structuredClone(cached);

  const match = pathForId(id);
  if (!match) {
    throw new Error(`Không tìm thấy bài học đã biên dịch: "${id}"`);
  }
  const lesson = await compiledLessonLoaders[match]();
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
  const mod = await import('@content/compiled/atlas.json');
  atlasCache = mod.default as unknown as CompiledAtlas;
  return atlasCache;
}

/** Lazily load the compiled Rubric Bank for Micro-Rubric / open-discussion evaluation. */
export async function loadCompiledRubrics(): Promise<RubricBank> {
  if (rubricsCache) return rubricsCache;
  const mod = await import('@content/compiled/rubrics.json');
  rubricsCache = mod.default as unknown as RubricBank;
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
  const mod = await import('@content/compiled/knowledge-graph.json');
  graphCache = mod.default as unknown as KnowledgeGraph;
  return graphCache;
}
