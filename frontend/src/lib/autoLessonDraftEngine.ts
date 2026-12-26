/**
 * Offline-First Teacher Auto-Draft Engine, Client-Side Material Reader (.pdf / .docx / .doc)
 * & Deterministic Zero-Hallucination / Sovereignty Verification Gate.
 *
 * - 100% Offline-First / $0 API LLM default: pulls authentic curriculum facts strictly from
 *   `content/compiled/` (`lessons/*.json`, `knowledge-graph.json`, `atlas.json`) and
 *   `content/raw-sgk/master-glossary.json`.
 * - Includes an optional `AutoDraftLlmAdapter` hook for future school-configured LLM endpoints.
 * - Never fabricates historical years, events, figures, or statistics.
 * - Enforces Sovereignty Lock for Quần đảo Hoàng Sa (TP. Đà Nẵng) & Quần đảo Trường Sa (Tỉnh Khánh Hòa).
 */
import type { CompiledAtlas, CompiledLesson, KnowledgeGraph } from '@schemas/index';
import {
  getBundledLessonIds,
  loadCompiledAtlas,
  loadCompiledKnowledgeGraph,
  loadCompiledLesson
} from '../data/contentLoader';
import { blankLesson } from './intake';
import {
  isTimelineMode,
  validateLesson,
  type Baseline,
  type Question,
  type Scene,
  type Section,
  type Simulation,
  type Variable
} from './lesson-schema';
import { DEFAULT_SCENE, newId, type AppLesson } from './storage';
import { fold, nfc, today } from './text';
import { UNREAD_QUOTE_NOTE, verificationFindings } from './verification';

export const MISSING_SOURCE_PLACEHOLDER = '[Cần bổ sung nguồn tư liệu]';

const DEFAULT_PLACEHOLDER_SNIPPETS = [
  'Bài giảng Lịch sử mới',
  'Lời dẫn thuyết minh bối cảnh mở đầu.',
  'Nội dung ghi chú cốt lõi thứ nhất.',
  'Câu hỏi trọng tâm của bài học là gì?'
] as const;

export interface MasterGlossaryLessonEntry {
  id: string;
  title: string;
  grade?: string;
  sourceCitation?: string;
  years?: string[];
  dates?: string[];
  figuresAndProperNouns?: string[];
  timelineEvents?: Array<{ year: string; event: string }>;
}

export interface MasterGlossary {
  schemaVersion?: string;
  sovereignty?: {
    hoangSa?: { id: string; name: string; provinceId: string; provinceName: string; coords: [number, number] };
    truongSa?: { id: string; name: string; provinceId: string; provinceName: string; coords: [number, number] };
  };
  sgkGrade9Lessons?: MasterGlossaryLessonEntry[];
}

export interface AutoDraftKnowledgeSources {
  compiledLessons: CompiledLesson[];
  graph?: KnowledgeGraph | null;
  atlas?: CompiledAtlas | null;
  glossary?: MasterGlossary | null;
}

export type AutoDraftMode = 'from_sgk' | 'from_material' | 'from_brief';
export type VisualPreference = 'auto' | 'diorama_3d' | 'storytime_pov';
export type RegenerableSection = 'overview' | 'stages' | 'questions' | 'variables' | 'diorama' | 'notes';

export interface BaseAutoDraftMeta {
  teacherName: string;
  className: string;
  grade: string;
  teachDate: string;
}

export type AutoLessonDraftInput =
  | (BaseAutoDraftMeta & {
      mode: 'from_sgk';
      lessonId: string;
      teacherFocus?: string;
    })
  | (BaseAutoDraftMeta & {
      mode: 'from_material';
      rawText: string;
      fileName?: string;
      titleHint?: string;
      sourceTitle?: string;
      sourcePublisher?: string;
      sourceUrl?: string;
      visualPreference?: VisualPreference;
    })
  | (BaseAutoDraftMeta & {
      mode: 'from_brief';
      topic: string;
      keyTakeaways: string;
      visualPreference?: VisualPreference;
    });

export interface AutoDraftLlmAdapter {
  name: string;
  enhanceDraft?: (draft: AppLesson, input: AutoLessonDraftInput) => Promise<AppLesson>;
}

export interface AutoDraftResult {
  draft: AppLesson;
  matchedLessonId: string | null;
  matchedLessonTitle: string | null;
  inferredMode: 'diorama_3d' | 'storytime_pov';
  verification: DraftVerificationReport;
}

export type VerificationLevel = 'pass' | 'warning' | 'blocker';
export type VerificationTargetCard = 'overview' | 'stages' | 'questions' | 'diorama' | 'notes';

export interface VerificationCheck {
  id: string;
  title: string;
  level: VerificationLevel;
  message: string;
  targetCard: VerificationTargetCard;
  stageIndex?: number;
  questionIndex?: number;
}

export interface DraftVerificationReport {
  canPublish: boolean;
  score: number;
  totalChecks: number;
  blockers: VerificationCheck[];
  warnings: VerificationCheck[];
  passes: VerificationCheck[];
  checks: VerificationCheck[];
}

export interface ParsedMaterialFile {
  fileName: string;
  kind: 'pdf' | 'docx' | 'doc';
  text: string;
}

export type ReadableFileLike = {
  name: string;
  size?: number;
  text?: () => Promise<string>;
  arrayBuffer: () => Promise<ArrayBuffer>;
};

const MAX_MATERIAL_FILE_BYTES = 5 * 1024 * 1024;
let cachedGlossary: MasterGlossary | null = null;
let cachedSourcesPromise: Promise<AutoDraftKnowledgeSources> | null = null;

/** Lazily load master-glossary.json so it never leaks into initial JS bundles. */
export async function loadMasterGlossary(): Promise<MasterGlossary> {
  if (cachedGlossary) return cachedGlossary;
  const mod = await import('@content/raw-sgk/master-glossary.json');
  cachedGlossary = (mod.default ?? mod) as unknown as MasterGlossary;
  return cachedGlossary;
}

/** Lazily load all offline knowledge sources (31 compiled lessons, graph, atlas, glossary). */
export async function loadAutoDraftKnowledgeSources(): Promise<AutoDraftKnowledgeSources> {
  if (!cachedSourcesPromise) {
    cachedSourcesPromise = (async () => {
      const ids = getBundledLessonIds();
      const [compiledLessons, graph, atlas, glossary] = await Promise.all([
        Promise.all(ids.map((id) => loadCompiledLesson(id))),
        loadCompiledKnowledgeGraph().catch(() => null),
        loadCompiledAtlas().catch(() => null),
        loadMasterGlossary().catch(() => null)
      ]);
      return { compiledLessons, graph, atlas, glossary };
    })();
  }
  return cachedSourcesPromise;
}

// ============================================================================
// 1. CLIENT-SIDE MATERIAL READER (.pdf / .docx / .doc — Zero Heavy Libraries)
// ============================================================================

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractTextFromWordXml(xml: string): string {
  const withBreaks = xml
    .replace(/<w:tab\b[^>]*\/>/gi, '\t')
    .replace(/<w:br\b[^>]*\/>/gi, '\n')
    .replace(/<\/w:p>/gi, '\n')
    .replace(/<\/w:tr>/gi, '\n')
    .replace(/<\/w:tc>/gi, '  ');
  const stripped = withBreaks.replace(/<[^>]+>/g, '');
  return decodeXmlEntities(stripped)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .normalize('NFC');
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Trình duyệt hiện tại chưa hỗ trợ giải nén tệp .docx trực tiếp.');
  }
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(new Uint8Array(compressed)).then(() => writer.close());
  const chunks: Uint8Array[] = [];
  const reader = stream.readable.getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    await writePromise;
  } finally {
    reader.releaseLock();
  }
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Lightweight client-side `.docx` (OOXML ZIP) reader extracting `word/document.xml`.
 * Supports stored (method 0) and deflate-raw (method 8) ZIP entries with zero third-party deps.
 */
export async function parseDocxArrayBuffer(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (bytes.length < 30 || view.getUint32(0, true) !== 0x04034b50) {
    throw new Error('Tệp .docx không đúng định dạng Word (OOXML/ZIP) hoặc đã bị hỏng.');
  }

  const decoder = new TextDecoder('utf-8');

  // Prefer locating `word/document.xml` via Central Directory (handles data-descriptor entries safely)
  let eocdOffset = -1;
  const searchStart = Math.max(0, bytes.length - 65558);
  for (let i = bytes.length - 22; i >= searchStart; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  const readEntryAtLocalHeader = async (
    localOffset: number,
    methodOverride?: number,
    compSizeOverride?: number
  ): Promise<Uint8Array> => {
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error('Cấu trúc tệp .docx bị lỗi ở phần tiêu đề nội dung.');
    }
    const method = methodOverride ?? view.getUint16(localOffset + 8, true);
    const compSize = compSizeOverride ?? view.getUint32(localOffset + 18, true);
    const nameLen = view.getUint16(localOffset + 26, true);
    const extraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > bytes.length || compSize === 0) {
      throw new Error('Dữ liệu văn bản trong tệp .docx bị thiếu hoặc hỏng.');
    }
    const rawSlice = bytes.subarray(dataStart, dataEnd);
    if (method === 0) return rawSlice;
    if (method === 8) return inflateRawBytes(rawSlice);
    throw new Error(`Tệp .docx dùng chuẩn nén chưa hỗ trợ (method=${method}). Hãy xuất lại tệp .pdf hoặc .docx chuẩn.`);
  };

  if (eocdOffset >= 0) {
    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    let pos = cdOffset;
    const cdEnd = Math.min(bytes.length, cdOffset + cdSize);
    while (pos + 46 <= cdEnd && view.getUint32(pos, true) === 0x02014b50) {
      const method = view.getUint16(pos + 10, true);
      const compSize = view.getUint32(pos + 20, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const localOffset = view.getUint32(pos + 42, true);
      const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
      if (name === 'word/document.xml') {
        const xmlBytes = await readEntryAtLocalHeader(localOffset, method, compSize);
        const text = extractTextFromWordXml(decoder.decode(xmlBytes));
        if (!text) throw new Error('Tệp .docx không có nội dung văn bản để bóc tách.');
        return text;
      }
      pos += 46 + nameLen + extraLen + commentLen;
    }
  }

  // Fallback linear scan of local file headers
  let offset = 0;
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
    const dataStart = offset + 30 + nameLen + extraLen;
    if (name === 'word/document.xml') {
      const xmlBytes = await readEntryAtLocalHeader(offset, method, compSize);
      const text = extractTextFromWordXml(decoder.decode(xmlBytes));
      if (!text) throw new Error('Tệp .docx không có nội dung văn bản để bóc tách.');
      return text;
    }
    if (compSize === 0 && method !== 0) break;
    offset = dataStart + compSize;
  }

  throw new Error('Không tìm thấy nội dung word/document.xml trong tệp .docx.');
}

/** Read a teacher material file (.pdf, .docx, .doc ONLY) directly in the browser. */
export async function readMaterialFile(file: ReadableFileLike): Promise<ParsedMaterialFile> {
  const fileName = file.name || '';
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (ext !== 'pdf' && ext !== 'docx' && ext !== 'doc') {
    throw new Error('Chỉ hỗ trợ tệp tài liệu định dạng PDF (.pdf) hoặc Word (.docx, .doc). Không chấp nhận .txt hoặc .md.');
  }
  if (typeof file.size === 'number' && file.size > MAX_MATERIAL_FILE_BYTES) {
    throw new Error('Tệp quá lớn (> 5 MB). Hãy rút gọn tệp PDF/Word dưới 5 MB.');
  }

  const buf = await file.arrayBuffer();
  if (ext === 'docx') {
    const text = await parseDocxArrayBuffer(buf);
    return { fileName, kind: 'docx', text };
  }

  const verifierMod = await import('./preCreationVerifier');
  if (ext === 'pdf') {
    const text = await verifierMod.parsePdfArrayBuffer(buf);
    return { fileName, kind: 'pdf', text };
  }
  const text = verifierMod.parseLegacyDocArrayBuffer(buf);
  return { fileName, kind: 'doc', text };
}

// ============================================================================
// 2. HELPERS: TERRAIN INFERENCE, SCENE SYNTHESIS, TEXT PARSING & MATCHING
// ============================================================================

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function inferTerrainFromText(text: string): Scene['terrain'] {
  const f = fold(text);
  if (/(bien dong|hoang sa|truong sa|hai chien|cua song|vinh|ven bien|bach dang)/.test(f)) {
    return 'coast-river';
  }
  if (/(thuy chien|song |ben song|rach gam|xoai mut|nhu nguyet|vuot song|thuyen)/.test(f)) {
    return 'river';
  }
  if (/(long chao|dien bien phu|tap doan cu diem|him lam|doi a1|muong thanh)/.test(f)) {
    return 'basin';
  }
  if (/(deo |nui |ai chi lang|thung lung|rung nui|chien khu|viet bac|pac bo|tan trao)/.test(f)) {
    return 'mountain-pass';
  }
  if (/(kinh thanh|thu do|do thi|thanh pho|ha noi|sai gon|hue|thang long|dinh doc lap)/.test(f)) {
    return 'urban';
  }
  return 'plain';
}

function inferKitFromText(text: string): Scene['kit'] {
  const years = (text.match(/(?<!\d)(1[0-9]{3}|20[0-9]{2})(?!\d)/g) ?? []).map(Number);
  const maxYear = years.length ? Math.max(...years) : 0;
  if (maxYear >= 1955) return 'vietnam';
  if (maxYear >= 1945) return 'indochina';
  if (maxYear >= 1918) return 'ww2';
  return 'premodern';
}

function inferVisualModeFromText(text: string, pref: VisualPreference = 'auto'): 'diorama_3d' | 'storytime_pov' {
  if (pref === 'diorama_3d') return 'diorama_3d';
  if (pref === 'storytime_pov') return 'storytime_pov';
  const f = fold(text);
  if (/(chien dich|tran |khang chien|quan |tien cong|phuc kich|sa ban|thuy chien|do bo|cu diem)/.test(f)) {
    return 'diorama_3d';
  }
  return 'storytime_pov';
}

function inferFactionsFromText(text: string): { a: { name: string; color: string }; b: { name: string; color: string } } {
  const f = fold(text);
  if (/tay son|quang trung|nguyen hue/.test(f)) {
    return {
      a: { name: 'Nghĩa quân Tây Sơn', color: '#a8412f' },
      b: { name: /xiem/.test(f) ? 'Quân Xiêm' : 'Quân Thanh', color: '#3e5c76' }
    };
  }
  if (/lam son|le loi|chi lang/.test(f)) {
    return {
      a: { name: 'Nghĩa quân Lam Sơn', color: '#a8412f' },
      b: { name: 'Quân Minh', color: '#3e5c76' }
    };
  }
  if (/mong nguyen|nha tran|bach dang/.test(f)) {
    return {
      a: { name: 'Quân dân Đại Việt', color: '#a8412f' },
      b: { name: 'Quân Mông – Nguyên', color: '#3e5c76' }
    };
  }
  if (/dien bien phu|thuc dan phap|viet bac|bien gioi/.test(f)) {
    return {
      a: { name: 'Quân đội nhân dân Việt Nam', color: '#a8412f' },
      b: { name: 'Quân đội Pháp', color: '#3e5c76' }
    };
  }
  if (/ho chi minh|giai phong mien nam|tet mau than|chong my/.test(f)) {
    return {
      a: { name: 'Quân Giải phóng', color: '#a8412f' },
      b: { name: 'Lực lượng đối phương', color: '#3e5c76' }
    };
  }
  return {
    a: { name: 'Lực lượng chính nghĩa', color: '#a8412f' },
    b: { name: 'Lực lượng đối phương', color: '#3e5c76' }
  };
}

function buildAutoSimulation(title: string, combinedText: string, sections: Section[]): Simulation {
  const terrain = inferTerrainFromText(`${title} ${combinedText}`);
  const kit = inferKitFromText(`${title} ${combinedText}`);
  const isWater = terrain === 'river' || terrain === 'coast-river';
  const isMountain = terrain === 'mountain-pass' || terrain === 'basin';
  const labelA = sections[0]?.title.replace(/^Giai đoạn \d+\s*[:.-]?\s*/i, '').slice(0, 28) || 'Điểm xuất phát';
  const labelMid =
    sections[Math.floor(sections.length / 2)]?.title.replace(/^Giai đoạn \d+\s*[:.-]?\s*/i, '').slice(0, 28) ||
    'Trung tâm diễn biến';
  const labelB =
    sections[sections.length - 1]?.title.replace(/^Giai đoạn \d+\s*[:.-]?\s*/i, '').slice(0, 28) ||
    'Mục tiêu trọng điểm';

  const features: Scene['features'] = isWater
    ? [
        { type: 'river', points: [[-95, -25], [-30, -8], [35, 10], [95, 22]] },
        { type: 'camp', at: [-62, 46], faction: 'a' },
        { type: 'fort', at: [58, -42], faction: 'b' }
      ]
    : isMountain
      ? [
          { type: 'hill', at: [-55, -35], size: 22 },
          { type: 'hill', at: [52, 34], size: 24 },
          { type: 'road', points: [[-90, 52], [-25, 16], [30, -14], [85, -48]] },
          { type: 'fort', at: [48, -32], faction: 'b' }
        ]
      : [
          { type: 'road', points: [[-90, 48], [-20, 12], [35, -18], [88, -46]] },
          { type: 'village', at: [-48, -28] },
          { type: 'fort', at: [54, -34], faction: 'b' }
        ];

  const scene: Scene = {
    ...structuredClone(DEFAULT_SCENE),
    terrain,
    kit,
    labels: [
      { text: labelA, at: [-62, 42] },
      { text: labelMid, at: [0, 0] },
      { text: labelB, at: [56, -38] }
    ],
    features,
    routes: [
      { faction: 'a', points: [[-72, 46], [-18, 12], [44, -26]], from: 0.1, to: 0.9 },
      { faction: 'b', points: [[64, -44], [24, -18], [-8, 2]], from: 0.2, to: 0.75 }
    ],
    formations: {
      a: { from: [-68, 44], to: [38, -22] },
      b: { from: [58, -38], to: [12, -10] }
    },
    ...(isWater ? { aSpecialKind: 'boat' as const, bSpecialKind: 'boat' as const } : {})
  };

  return {
    propsConfig: {
      palisade: true,
      tents: true,
      elephants: kit === 'premodern',
      banners: true,
      fire: true,
      village: !isWater,
      bamboo: true
    },
    unitCounts: { aInfantry: 45, bInfantry: 45 },
    keyframes: [
      { time: 0.08, preset: 'overview' },
      { time: 0.45, preset: 'follow_troops' },
      { time: 0.82, preset: 'close_up' }
    ],
    scene
  };
}

function buildAutoVariablesAndBaseline(title: string, focusHint: string): {
  baseline: Baseline;
  question: NonNullable<AppLesson['question']>;
} {
  const cleanTitle = title.trim() || 'bài học lịch sử';
  const variables: Variable[] = [
    {
      id: 'var_timing',
      title: 'Thời điểm và nhịp độ triển khai',
      description: `So sánh lựa chọn lịch sử với phương án giả định trong ${cleanTitle}.`,
      options: [
        {
          id: 'goc_dung_thoi_co',
          isOriginal: true,
          name: 'Theo đúng diễn biến lịch sử',
          shortName: 'Đúng thời cơ',
          desc: 'Giữ nguyên quyết định và nhịp độ theo tư liệu lịch sử gốc.',
          timeDelta: 0,
          casualtyDelta: 0,
          positionScoreDelta: 0,
          assumptions: 'Bám sát bối cảnh và lực lượng thực tế được ghi nhận trong tài liệu.'
        },
        {
          id: 'khac_tri_hoan',
          isOriginal: false,
          name: 'Trì hoãn chuẩn bị thêm lực lượng',
          shortName: 'Trì hoãn',
          desc: 'Kéo dài thời gian chuẩn bị, chấp nhận nguy cơ mất yếu tố bất ngờ.',
          timeDelta: 12,
          casualtyDelta: 6,
          positionScoreDelta: -10,
          assumptions: 'Giả định sư phạm: đối phương có thêm thời gian củng cố thế trận.'
        },
        {
          id: 'khac_day_som',
          isOriginal: false,
          name: 'Đẩy nhanh tiến độ trước khi đủ điều kiện',
          shortName: 'Đẩy sớm',
          desc: 'Rút ngắn thời gian nhưng tăng rủi ro về phối hợp và hậu cần.',
          timeDelta: -6,
          casualtyDelta: 10,
          positionScoreDelta: -8,
          assumptions: 'Giả định sư phạm: hậu cần và lực lượng phối hợp chưa đạt mức tối ưu.'
        }
      ]
    },
    {
      id: 'var_strategy',
      title: 'Phương thức tổ chức và trọng tâm hành động',
      description: focusHint.trim() || 'Thảo luận vai trò của yếu tố tổ chức lực lượng và phối hợp.',
      options: [
        {
          id: 'goc_phoi_hop',
          isOriginal: true,
          name: 'Kết hợp đồng bộ theo thực tiễn lịch sử',
          shortName: 'Đồng bộ gốc',
          desc: 'Tập trung đúng khâu then chốt như diễn biến đã ghi nhận.',
          timeDelta: 0,
          casualtyDelta: 0,
          positionScoreDelta: 0,
          assumptions: 'Đảm bảo sự gắn kết giữa chủ trương và điều kiện thực tế.'
        },
        {
          id: 'khac_dan_trai',
          isOriginal: false,
          name: 'Phân tán nguồn lực trên diện rộng',
          shortName: 'Dàn trải',
          desc: 'Giảm sức ép cục bộ nhưng khó tạo bước ngoặt quyết định.',
          timeDelta: 8,
          casualtyDelta: 8,
          positionScoreDelta: -12,
          assumptions: 'Giả định sư phạm: lực lượng phân tán làm giảm hiệu quả ở điểm then chốt.'
        }
      ]
    }
  ];

  return {
    baseline: {
      durationHours: 36,
      casualties: 10,
      positionScore: 86,
      ratingText: 'Phương án lịch sử đạt hiệu quả cao nhất trong bối cảnh thực tế.'
    },
    question: {
      character: {
        name: 'Nhân vật lịch sử',
        dynasty: 'Gợi mở thảo luận',
        greeting: `Cùng phân tích bối cảnh và quyết định trong bài "${cleanTitle}".`
      },
      originalLabel: 'Diễn biến lịch sử gốc',
      variables
    }
  };
}

function extractYearsFromText(text: string): string[] {
  const matches = text.match(/(?<!\d)(1[0-9]{3}|20[0-9]{2})(?!\d)/g) ?? [];
  return [...new Set(matches)];
}

function formatEraFromYears(years: string[]): string {
  if (!years.length) return '';
  const nums = years.map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (nums.length === 1 || nums[0] === nums[nums.length - 1]) return String(nums[0]);
  return `${nums[0]} – ${nums[nums.length - 1]}`;
}

const VIETNAMESE_STOPWORDS = new Set([
  'lich', 'su', 'dia', 'li', 'ly', 'bai', 'hoc', 'chu', 'de', 'phan', 'muc',
  'va', 'cua', 'cac', 'nhung', 'tu', 'den', 'nam', 'trong', 'voi', 'cho', 've',
  'la', 'tai', 'khi', 'sau', 'truoc', 'theo', 'tren', 'duoi', 'qua', 'ra', 'vao',
  'vai', 'tro', 'nguon', 'goc', 'tri', 'thuc', 'y', 'nghia', 'nguyen', 'nhan',
  'dien', 'bien', 'ket', 'qua', 'boi', 'canh', 'thoi', 'ky', 'giai', 'doan',
  'phuong', 'tay', 'dong', 'bac', 'nam', 'trung', 'dai', 'co', 'hien', 'moi'
]);

function tokenizeNfc(text: string): string[] {
  return text
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2);
}

function findBestMatchingCompiledLesson(
  queryText: string,
  compiledLessons: CompiledLesson[],
  graph?: KnowledgeGraph | null
): { lesson: CompiledLesson | null; score: number } {
  const qNfcTokens = new Set(
    tokenizeNfc(queryText).filter((t) => !VIETNAMESE_STOPWORDS.has(fold(t)))
  );
  if (qNfcTokens.size === 0 || compiledLessons.length === 0) return { lesson: null, score: 0 };

  const qFold = fold(queryText);
  let bestLesson: CompiledLesson | null = null;
  let bestScore = 0;

  for (const compiled of compiledLessons) {
    const titleFold = fold(compiled.title);
    const titleTokens = new Set(
      tokenizeNfc(compiled.title).filter((t) => !VIETNAMESE_STOPWORDS.has(fold(t)))
    );
    const metaTokens = new Set(
      tokenizeNfc(
        `${compiled.title} ${compiled.era} ${compiled.timeline.map((t) => `${t.year} ${t.event}`).join(' ')}`
      ).filter((t) => !VIETNAMESE_STOPWORDS.has(fold(t)))
    );
    let score = 0;
    let distinctHits = 0;
    if (qFold.length >= 8 && (titleFold.includes(qFold) || qFold.includes(titleFold))) {
      score += 14;
      distinctHits += 3;
    }
    for (const tok of qNfcTokens) {
      if (titleTokens.has(tok)) {
        score += tok.length >= 4 ? 4 : 3;
        distinctHits++;
      } else if (metaTokens.has(tok)) {
        score += tok.length >= 4 ? 2 : 1;
        distinctHits++;
      }
    }
    // Bonus for matching nodes in Knowledge Graph (NFC exact substring)
    if (graph) {
      const qNfcLower = queryText.normalize('NFC').toLowerCase();
      for (const node of graph.nodes) {
        if (node.deepLink.targetType === 'lesson' && node.deepLink.id === compiled.id) {
          const nLower = node.label.normalize('NFC').toLowerCase();
          if (nLower.length >= 6 && qNfcLower.includes(nLower)) {
            score += 4;
            distinctHits += 2;
          }
        }
      }
    }
    if (distinctHits >= 2 && score > bestScore) {
      bestScore = score;
      bestLesson = compiled;
    }
  }

  return { lesson: bestScore >= 7 ? bestLesson : null, score: bestScore };
}

function buildQuestionsFromSections(sections: Section[], lessonTitle: string): Question[] {
  const questions: Question[] = [];
  const validSections = sections.filter((s) => s.title.trim() && s.narration.trim());

  validSections.slice(0, 4).forEach((sec, idx) => {
    const cleanNarration = sec.narration.replace(/\s+/g, ' ').trim();
    const firstSentence = cleanNarration.split(/(?<=[.!?])\s+/)[0] || cleanNarration.slice(0, 140);
    const otherTitles = validSections
      .filter((_, j) => j !== idx)
      .map((s) => s.title.replace(/^Giai đoạn \d+\s*[:.-]?\s*/i, '').trim())
      .filter(Boolean);

    const correctText = sec.title.replace(/^Giai đoạn \d+\s*[:.-]?\s*/i, '').trim() || `Nội dung giai đoạn ${idx + 1}`;
    const distractors = [
      otherTitles[0] ?? `Bối cảnh mở rộng ngoài giai đoạn ${idx + 1}`,
      otherTitles[1] ?? `Sự kiện diễn ra ở giai đoạn kế tiếp`,
      otherTitles[2] ?? `Nội dung tổng kết ngoài phạm vi đoạn trích`
    ].filter((d) => fold(d) !== fold(correctText));

    const opts = [
      {
        id: 'a',
        text: correctText,
        isCorrect: true,
        explanation: `Theo nội dung giai đoạn ${idx + 1} (${sec.timeLabel || 'diễn biến chính'}): ${firstSentence.slice(0, 160)}`
      },
      ...distractors.slice(0, 3).map((d, di) => ({
        id: String.fromCharCode(98 + di),
        text: d,
        isCorrect: false,
        explanation: `Phương án này không khớp trọng tâm của giai đoạn ${idx + 1} trong bài "${lessonTitle}".`
      }))
    ];

    questions.push({
      id: `q-auto-${idx + 1}-${Date.now().toString(36).slice(-3)}`,
      text: `Nội dung nào phản ánh đúng trọng tâm của giai đoạn "${sec.timeLabel || `Giai đoạn ${idx + 1}`}" trong bài "${lessonTitle}"?`,
      type: 'multiple_choice',
      sectionId: sec.id,
      isExplanationReleased: true,
      options: opts
    });
  });

  if (validSections.length > 0) {
    questions.push({
      id: `q-discuss-${Date.now().toString(36).slice(-3)}`,
      text: `Từ các giai đoạn đã tìm hiểu trong bài "${lessonTitle}", em hãy nêu nguyên nhân hoặc bài học lịch sử quan trọng nhất.`,
      type: 'open_discussion',
      isExplanationReleased: false,
      guide: validSections
        .slice(0, 3)
        .map((s) => `${s.title}: ${s.caption || s.narration.slice(0, 90)}`)
        .join(' | ')
    });
  }

  return questions;
}

function buildQuestionsFromCompiled(compiled: CompiledLesson, runtime: AppLesson): Question[] {
  const existing = Array.isArray(runtime.questions) ? structuredClone(runtime.questions) : [];
  if (existing.length >= 4) return existing.slice(0, 6);

  const existingTexts = new Set(existing.map((q) => fold(q.text)));
  const out = [...existing];
  for (const cp of compiled.checkpoints ?? []) {
    if (out.length >= 6) break;
    if (existingTexts.has(fold(cp.prompt))) continue;
    if (cp.type === 'multiple_choice' && cp.options && cp.options.length >= 2) {
      out.push({
        id: cp.id || `q-sgk-${out.length + 1}`,
        text: cp.prompt,
        type: 'multiple_choice',
        isExplanationReleased: true,
        options: cp.options.map((o) => ({
          id: o.id,
          text: o.text,
          isCorrect: Boolean(o.isCorrect),
          explanation: o.explanation || ''
        }))
      });
      existingTexts.add(fold(cp.prompt));
    }
  }
  return out.length ? out : buildQuestionsFromSections(runtime.sections, runtime.title);
}

function normalizeSectionRanges(sections: Section[]): Section[] {
  const total = sections.length;
  if (total === 0) return [];
  return sections.map((sec, idx) => ({
    ...sec,
    timelineRange:
      total === 1
        ? 0.5
        : Number((0.1 + (idx / (total - 1)) * 0.85).toFixed(2))
  }));
}

function parseMaterialIntoStages(
  rawText: string,
  sourceMeta: { book: string; publisher?: string; url?: string; chapter?: string; note?: string }
): { title: string; objectives: string; sections: Section[]; keyNotes: string[] } {
  const lines = rawText
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let title = '';
  let objectives = '';
  const bodyBlocks: Array<{ heading: string; body: string[] }> = [];
  let current: { heading: string; body: string[] } | null = null;

  const isHeading = (line: string) =>
    /^#{1,3}\s+/.test(line) ||
    /^(?:[IVX]+\.|[0-9]+\.|Giai đoạn\s+\d+|Phần\s+\d+|Mục\s+\d+)\s*[:.-]?\s+/i.test(line);

  for (const line of lines) {
    if (!title && (/^#\s+/.test(line) || line.length <= 120)) {
      title = line.replace(/^#+\s*/, '').replace(/^Bài\s*:\s*/i, '').trim();
      continue;
    }
    if (!objectives && /^mục tiêu\s*[:.-]/i.test(line)) {
      objectives = line.replace(/^mục tiêu\s*[:.-]\s*/i, '').trim();
      continue;
    }
    if (isHeading(line)) {
      if (current && (current.body.length > 0 || current.heading)) {
        bodyBlocks.push(current);
      }
      current = {
        heading: line.replace(/^#+\s*/, '').trim(),
        body: []
      };
    } else {
      if (!current) {
        current = { heading: '', body: [line] };
      } else {
        current.body.push(line);
      }
    }
  }
  if (current && (current.body.length > 0 || current.heading)) {
    bodyBlocks.push(current);
  }

  // If the teacher pasted plain paragraphs without headings, group sentences/paragraphs into 3-5 stages
  const rawStages =
    bodyBlocks.length >= 2
      ? bodyBlocks.slice(0, 6)
      : (() => {
          const allText = bodyBlocks.map((b) => [b.heading, ...b.body].filter(Boolean).join(' ')).join('\n');
          const paragraphs = allText
            .split(/\n+/)
            .map((p) => p.trim())
            .filter(Boolean);
          if (paragraphs.length >= 2) {
            return paragraphs.slice(0, 6).map((p, idx) => ({
              heading: `Giai đoạn ${idx + 1}`,
              body: [p]
            }));
          }
          const sentences = allText
            .split(/(?<=[.!?])\s+/)
            .map((s) => s.trim())
            .filter(Boolean);
          const chunkCount = clamp(Math.ceil(sentences.length / 2), 1, 4);
          const chunkSize = Math.max(1, Math.ceil(sentences.length / chunkCount));
          const chunks: Array<{ heading: string; body: string[] }> = [];
          for (let i = 0; i < sentences.length; i += chunkSize) {
            chunks.push({
              heading: `Giai đoạn ${chunks.length + 1}`,
              body: [sentences.slice(i, i + chunkSize).join(' ')]
            });
          }
          return chunks.length ? chunks : [{ heading: 'Nội dung trọng tâm', body: [rawText.trim()] }];
        })();

  const sections: Section[] = normalizeSectionRanges(
    rawStages.map((st, idx) => {
      const narration = st.body.join(' ').trim() || st.heading;
      const years = extractYearsFromText(`${st.heading} ${narration}`);
      const timeLabel = years.length ? formatEraFromYears(years) : `Giai đoạn ${idx + 1}`;
      const cleanHeading = st.heading || `Giai đoạn ${idx + 1}`;
      const firstClause = narration.split(/(?<=[.!?])\s+/)[0] || narration;
      return {
        id: `sec-mat-${idx + 1}`,
        title: cleanHeading,
        narration,
        caption: firstClause.slice(0, 140),
        timelineRange: 0.1,
        timeLabel,
        source: {
          book: sourceMeta.book,
          chapter: sourceMeta.chapter ?? (years.length ? `Mốc ${formatEraFromYears(years)}` : ''),
          publisher: sourceMeta.publisher ?? '',
          url: sourceMeta.url ?? '',
          quote: firstClause.slice(0, 180),
          note: sourceMeta.note ?? 'Trích lọc từ tư liệu giáo viên cung cấp; cần đối chiếu trước khi phát hành.'
        }
      };
    })
  );

  const keyNotes = sections
    .slice(0, 5)
    .map((s) => `${s.timeLabel ? `[${s.timeLabel}] ` : ''}${s.title}: ${s.caption || s.narration.slice(0, 100)}`);

  return {
    title: title || 'Bản nháp bài giảng từ tư liệu',
    objectives:
      objectives ||
      `Trình bày được các giai đoạn chính và rút ra ý nghĩa lịch sử của bài "${title || 'tư liệu giáo án'}".`,
    sections,
    keyNotes
  };
}

// ============================================================================
// 3. AUTO-DRAFT GENERATOR (3 INPUT MODES) & SELECTIVE REGENERATION
// ============================================================================

export function generateAutoLessonDraft(
  input: AutoLessonDraftInput,
  sources: AutoDraftKnowledgeSources
): AutoDraftResult {
  const teacher = input.teacherName.trim() || 'Giáo viên';
  const className = input.className.trim() || 'Lớp 9A1';
  const grade = input.grade.trim() || 'Khối 9';
  const teachDate = /^\d{4}-\d{2}-\d{2}$/.test(input.teachDate) ? input.teachDate : today();

  let draft: AppLesson;
  let matchedLessonId: string | null = null;
  let matchedLessonTitle: string | null = null;

  if (input.mode === 'from_sgk') {
    const compiled =
      sources.compiledLessons.find((l) => l.id === input.lessonId) ?? sources.compiledLessons[0];
    if (!compiled) {
      throw new Error('Không tìm thấy bài học SGK lớp 9 đã biên dịch để dựng bản nháp.');
    }
    matchedLessonId = compiled.id;
    matchedLessonTitle = compiled.title;
    const runtime = structuredClone(compiled.runtimeV2) as unknown as AppLesson;
    const citation = compiled.textbookSource?.citation || compiled.textbook || 'SGK Lịch sử và Địa lí 9 (Chân trời sáng tạo)';
    const sections = normalizeSectionRanges(
      (runtime.sections ?? []).slice(0, 6).map((s, idx) => ({
        ...s,
        id: s.id || `sec-sgk-${idx + 1}`,
        source: s.source?.book?.trim()
          ? s.source
          : {
              book: citation,
              chapter: compiled.textbookSource?.pages ? `Trang ${compiled.textbookSource.pages}` : '',
              publisher: 'NXB Giáo dục Việt Nam',
              quote: s.caption || s.narration.slice(0, 140),
              note: 'Biên soạn tự động từ bài SGK lớp 9 đã biên dịch.'
            }
      }))
    );

    const questions = buildQuestionsFromCompiled(compiled, { ...runtime, sections });
    const hasVars = Boolean(runtime.question?.variables?.length && runtime.baseline);
    const autoVars = hasVars
      ? { baseline: runtime.baseline!, question: runtime.question! }
      : buildAutoVariablesAndBaseline(runtime.title, input.teacherFocus ?? '');

    const focusNote = input.teacherFocus?.trim();
    const isTimeline = isTimelineMode(runtime) || !runtime.simulation || !runtime.factions;
    const factions = runtime.factions ?? inferFactionsFromText(runtime.title);
    const simulation = runtime.simulation ?? buildAutoSimulation(runtime.title, runtime.objectives, sections);

    draft = nfc({
      ...runtime,
      schemaVersion: 2,
      id: newId('draft'),
      status: 'Nháp',
      teacher,
      class: className,
      grade,
      date: teachDate,
      subject: runtime.subject || 'Lịch sử',
      era: runtime.era || compiled.era || '',
      sourceCitation: runtime.sourceCitation || citation,
      objectives: focusNote
        ? `${runtime.objectives.trim()} Trọng tâm nhấn mạnh: ${focusNote}`
        : runtime.objectives || `Nắm vững diễn biến và ý nghĩa lịch sử của ${compiled.title}.`,
      focusQuestion:
        runtime.focusQuestion || `Yếu tố then chốt nào quyết định kết quả trong bài "${compiled.title}"?`,
      introSummary:
        runtime.introSummary ||
        compiled.fallback2D?.summary ||
        sections[0]?.narration ||
        `Khám phá diễn biến chính của ${compiled.title}.`,
      sections,
      questions,
      baseline: autoVars.baseline,
      question: autoVars.question,
      factions: isTimeline ? runtime.factions : factions,
      simulation: isTimeline ? runtime.simulation : simulation,
      keyNotes:
        runtime.keyNotes?.length
          ? runtime.keyNotes
          : sections.map((s) => `${s.timeLabel ? `[${s.timeLabel}] ` : ''}${s.title}`),
      privateNotes: [
        runtime.privateNotes?.trim(),
        focusNote ? `Trọng tâm giáo viên nhấn mạnh: ${focusNote}` : '',
        `Nguồn gốc bản nháp: Tự động biên soạn từ ${citation}.`
      ]
        .filter(Boolean)
        .join('\n\n')
    });
  } else if (input.mode === 'from_material') {
    const raw = input.rawText.trim().normalize('NFC');
    if (!raw) {
      throw new Error('Hãy tải tệp PDF/Word (.pdf, .docx, .doc) hoặc dán link tài liệu đã kiểm chứng trước khi tạo bản nháp.');
    }
    const match = findBestMatchingCompiledLesson(
      `${input.titleHint ?? ''} ${raw.slice(0, 800)}`,
      sources.compiledLessons,
      sources.graph
    );
    const matched = match.lesson;
    if (matched) {
      matchedLessonId = matched.id;
      matchedLessonTitle = matched.title;
    }

    const sgkCitation = matched?.textbookSource?.citation || matched?.textbook || '';
    const resolvedSourceBook =
      input.sourceTitle?.trim() ||
      sgkCitation ||
      (input.fileName?.trim() ? `Giáo án giáo viên (${input.fileName.trim()})` : MISSING_SOURCE_PLACEHOLDER);

    const parsed = parseMaterialIntoStages(raw, {
      book: resolvedSourceBook,
      publisher:
        input.sourcePublisher?.trim() ||
        (matched ? 'NXB Giáo dục Việt Nam' : ''),
      url: input.sourceUrl?.trim() || '',
      note: matched
        ? `Gợi ý đối chiếu SGK: ${sgkCitation}. Nội dung giáo án: ${raw.slice(0, 600)}`
        : `Trích lọc từ tư liệu giáo viên cung cấp. Nội dung gốc: ${raw.slice(0, 600)}`
    });

    const finalTitle = input.titleHint?.trim() || parsed.title;
    const years = extractYearsFromText(`${finalTitle} ${raw}`);
    const era = formatEraFromYears(years) || matched?.era || '';
    const modeKind = inferVisualModeFromText(`${finalTitle} ${raw}`, input.visualPreference ?? 'auto');
    const factions = inferFactionsFromText(`${finalTitle} ${raw}`);
    const simulation = buildAutoSimulation(finalTitle, raw, parsed.sections);
    const { baseline, question } = buildAutoVariablesAndBaseline(finalTitle, parsed.objectives);
    const questions = buildQuestionsFromSections(parsed.sections, finalTitle);

    const baseDraft = blankLesson(teacher);
    draft = nfc({
      ...baseDraft,
      id: newId('draft'),
      title: finalTitle,
      subtitle: matched
        ? `Bản nháp tự động từ tư liệu · đối chiếu ${matched.title}`
        : 'Bản nháp tự động từ tư liệu giáo viên',
      era,
      teacher,
      class: className,
      grade,
      date: teachDate,
      status: 'Nháp',
      objectives: parsed.objectives,
      focusQuestion: `Diễn biến và ý nghĩa lịch sử nổi bật nhất của "${finalTitle}" là gì?`,
      introSummary: parsed.sections[0]?.narration.slice(0, 220) || parsed.objectives,
      explorationMode: modeKind === 'storytime_pov' ? 'timeline_pov' : undefined,
      timeline:
        modeKind === 'storytime_pov'
          ? parsed.sections.map((s) => ({ year: s.timeLabel || era || 'Mốc chính', event: `${s.title}: ${s.caption || s.narration.slice(0, 120)}` }))
          : undefined,
      sourceCitation: resolvedSourceBook,
      factions: modeKind === 'diorama_3d' ? factions : undefined,
      simulation: modeKind === 'diorama_3d' ? simulation : undefined,
      sections: parsed.sections,
      questions,
      baseline,
      question,
      keyNotes: parsed.keyNotes,
      privateNotes: [
        input.fileName
          ? `Tệp nguồn: ${input.fileName}`
          : input.sourceUrl
            ? `Liên kết nguồn: ${input.sourceUrl}`
            : 'Tạo từ tư liệu đã qua kiểm duyệt.',
        matched ? `Bài SGK lớp 9 khớp gần nhất: ${matched.title} (${sgkCitation}).` : 'Chưa khớp bài SGK lớp 9 nào — hãy kiểm tra kỹ nguồn tư liệu trước khi phát hành.'
      ].join('\n')
    });
  } else {
    // mode === 'from_brief'
    const topic = input.topic.trim().normalize('NFC');
    const takeaways = input.keyTakeaways.trim().normalize('NFC');
    if (!topic) {
      throw new Error('Hãy nhập chủ đề bài giảng để hệ thống tự dựng bản nháp.');
    }

    const match = findBestMatchingCompiledLesson(
      `${topic} ${takeaways}`,
      sources.compiledLessons,
      sources.graph
    );

    if (match.lesson) {
      // Strong match in compiled SGK Grade 9 corpus -> synthesize full authentic draft
      const sgkRes = generateAutoLessonDraft(
        {
          mode: 'from_sgk',
          lessonId: match.lesson.id,
          teacherFocus: takeaways,
          teacherName: teacher,
          className,
          grade,
          teachDate
        },
        sources
      );
      draft = structuredClone(sgkRes.draft);
      draft.subtitle = `Chủ đề: ${topic} · Biên soạn từ ${match.lesson.title}`;
      if (input.visualPreference === 'storytime_pov') {
        draft.explorationMode = 'timeline_pov';
        draft.timeline =
          draft.timeline?.length
            ? draft.timeline
            : draft.sections.map((s) => ({ year: s.timeLabel || draft.era || 'Mốc chính', event: s.title }));
      } else if (input.visualPreference === 'diorama_3d') {
        draft.explorationMode = undefined;
        draft.factions = draft.factions ?? inferFactionsFromText(`${topic} ${draft.title}`);
        draft.simulation = draft.simulation ?? buildAutoSimulation(draft.title, draft.objectives, draft.sections);
      }
      matchedLessonId = match.lesson.id;
      matchedLessonTitle = match.lesson.title;
    } else {
      // Out-of-corpus topic -> Zero-Hallucination skeleton: NEVER fabricate years/events; flag source placeholder
      const takeawayLines = takeaways
        .split(/[\n;•]+/)
        .map((l) => l.replace(/^[-*]\s*/, '').trim())
        .filter(Boolean);
      const stageSeeds = takeawayLines.length
        ? takeawayLines.slice(0, 4)
        : [`Bối cảnh mở đầu của ${topic}`, `Nội dung trọng tâm của ${topic}`, `Ý nghĩa và bài học từ ${topic}`];

      const sections: Section[] = normalizeSectionRanges(
        stageSeeds.map((seed, idx) => ({
          id: `sec-brief-${idx + 1}`,
          title: `Giai đoạn ${idx + 1}: ${seed.slice(0, 72)}`,
          narration: `Trọng tâm cần trình bày: ${seed}. (Giáo viên bổ sung dẫn chứng cụ thể từ tài liệu chính thống.)`,
          caption: seed.slice(0, 120),
          timelineRange: 0.1,
          timeLabel: `Phần ${idx + 1}`,
          source: {
            book: MISSING_SOURCE_PLACEHOLDER,
            note: 'Chủ đề nằm ngoài kho SGK Lịch sử 9 có sẵn — hệ thống không tự bịa sự kiện hay mốc năm.'
          }
        }))
      );

      const modeKind = inferVisualModeFromText(`${topic} ${takeaways}`, input.visualPreference ?? 'auto');
      const { baseline, question } = buildAutoVariablesAndBaseline(topic, takeaways);
      const questions = buildQuestionsFromSections(sections, topic);
      const baseDraft = blankLesson(teacher);

      draft = nfc({
        ...baseDraft,
        id: newId('draft'),
        title: topic,
        subtitle: 'Khung bản nháp chuẩn · cần bổ sung nguồn tư liệu chính thống',
        era: formatEraFromYears(extractYearsFromText(`${topic} ${takeaways}`)),
        teacher,
        class: className,
        grade,
        date: teachDate,
        status: 'Nháp',
        objectives: takeaways
          ? `Giúp học sinh nắm vững các trọng tâm: ${takeaways}`
          : `Giúp học sinh tìm hiểu và thảo luận về chủ đề "${topic}".`,
        focusQuestion: `Vì sao "${topic}" có ý nghĩa quan trọng trong tiến trình lịch sử?`,
        introSummary: `Khung bài giảng về "${topic}" được dựng theo 3 dòng mô tả của giáo viên. Vui lòng bổ sung nguồn tư liệu trước khi phát hành.`,
        explorationMode: modeKind === 'storytime_pov' ? 'timeline_pov' : undefined,
        timeline:
          modeKind === 'storytime_pov'
            ? sections.map((s) => ({ year: s.timeLabel, event: s.title }))
            : undefined,
        factions: modeKind === 'diorama_3d' ? inferFactionsFromText(`${topic} ${takeaways}`) : undefined,
        simulation: modeKind === 'diorama_3d' ? buildAutoSimulation(topic, takeaways, sections) : undefined,
        sections,
        questions,
        baseline,
        question,
        keyNotes: stageSeeds,
        privateNotes: `Khung bài giảng tạo từ mô tả ngắn (chưa khớp bài SGK lớp 9). ${MISSING_SOURCE_PLACEHOLDER}`
      });
    }
  }

  const inferredMode: 'diorama_3d' | 'storytime_pov' =
    isTimelineMode(draft) || !draft.simulation || !draft.factions ? 'storytime_pov' : 'diorama_3d';
  const verification = runDraftVerificationGate(draft, sources.glossary ?? null);

  return {
    draft,
    matchedLessonId,
    matchedLessonTitle,
    inferredMode,
    verification
  };
}

/**
 * Regenerate ONLY one selected block of a draft while preserving 100% of every other block
 * that the teacher has manually reviewed or edited.
 */
export function regenerateDraftSection(
  draft: AppLesson,
  section: RegenerableSection,
  sources: AutoDraftKnowledgeSources,
  hintText = ''
): AppLesson {
  const next = structuredClone(draft);
  const match = findBestMatchingCompiledLesson(
    `${draft.title} ${draft.subtitle ?? ''} ${hintText}`,
    sources.compiledLessons,
    sources.graph
  );
  const matched = match.lesson;
  const runtime = matched ? (structuredClone(matched.runtimeV2) as unknown as AppLesson) : null;

  switch (section) {
    case 'overview': {
      const citation = matched?.textbookSource?.citation || matched?.textbook || draft.sourceCitation || '';
      next.subtitle = runtime?.subtitle || (citation ? `Biên soạn bám sát ${citation}` : draft.subtitle);
      next.objectives =
        runtime?.objectives ||
        `Phân tích được bối cảnh, diễn biến chính và ý nghĩa lịch sử của "${draft.title}".`;
      next.focusQuestion =
        runtime?.focusQuestion || `Nhân tố nào giữ vai trò quyết định trong "${draft.title}"?`;
      next.introSummary =
        runtime?.introSummary ||
        matched?.fallback2D?.summary ||
        draft.sections[0]?.narration.slice(0, 220) ||
        draft.introSummary;
      if (!next.era && (runtime?.era || matched?.era)) {
        next.era = runtime?.era || matched?.era || '';
      }
      break;
    }
    case 'stages': {
      if (runtime?.sections?.length) {
        const citation = matched?.textbookSource?.citation || matched?.textbook || 'SGK Lịch sử và Địa lí 9';
        next.sections = normalizeSectionRanges(
          runtime.sections.slice(0, 6).map((s, idx) => ({
            ...s,
            id: s.id || `sec-regen-${idx + 1}`,
            source: s.source?.book?.trim()
              ? s.source
              : { book: citation, quote: s.caption || s.narration.slice(0, 140) }
          }))
        );
      } else {
        next.sections = normalizeSectionRanges(
          draft.sections.length
            ? draft.sections.map((s, i) => ({
                ...s,
                timeLabel: s.timeLabel || `Giai đoạn ${i + 1}`,
                caption: s.caption || s.narration.slice(0, 120)
              }))
            : [
                {
                  id: `sec-regen-1`,
                  title: `Mở đầu: ${draft.title}`,
                  narration: draft.introSummary || draft.objectives,
                  caption: draft.title,
                  timelineRange: 0.15,
                  timeLabel: 'Mở đầu',
                  source: { book: draft.sourceCitation || MISSING_SOURCE_PLACEHOLDER }
                }
              ]
        );
      }
      break;
    }
    case 'questions': {
      next.questions =
        matched && runtime
          ? buildQuestionsFromCompiled(matched, runtime)
          : buildQuestionsFromSections(draft.sections, draft.title);
      break;
    }
    case 'variables': {
      if (runtime?.question?.variables?.length && runtime.baseline) {
        next.question = structuredClone(runtime.question);
        next.baseline = structuredClone(runtime.baseline);
      } else {
        const built = buildAutoVariablesAndBaseline(draft.title, draft.objectives);
        next.question = built.question;
        next.baseline = built.baseline;
      }
      break;
    }
    case 'diorama': {
      if (isTimelineMode(draft)) {
        next.timeline =
          runtime?.timeline?.length
            ? structuredClone(runtime.timeline)
            : draft.sections.map((s) => ({
                year: s.timeLabel || draft.era || 'Mốc chính',
                event: `${s.title}: ${s.caption || s.narration.slice(0, 100)}`
              }));
      } else {
        const textPool = `${draft.title} ${draft.objectives} ${draft.sections.map((s) => `${s.title} ${s.narration}`).join(' ')}`;
        next.factions = runtime?.factions ? structuredClone(runtime.factions) : inferFactionsFromText(textPool);
        next.simulation = runtime?.simulation
          ? structuredClone(runtime.simulation)
          : buildAutoSimulation(draft.title, textPool, draft.sections);
      }
      break;
    }
    case 'notes': {
      next.keyNotes =
        runtime?.keyNotes?.length
          ? structuredClone(runtime.keyNotes)
          : draft.sections.map((s) => `${s.timeLabel ? `[${s.timeLabel}] ` : ''}${s.title}`);
      next.privateNotes = [
        runtime?.privateNotes?.trim(),
        `Gợi ý nhấn mạnh trên lớp: tập trung thảo luận câu hỏi "${draft.focusQuestion || draft.title}".`
      ]
        .filter(Boolean)
        .join('\n\n');
      break;
    }
  }

  return nfc(next);
}

/** Generate one additional authentic SGK/grounded question not already present in the draft. */
export function generateAdditionalSgkQuestion(
  draft: AppLesson,
  sources: AutoDraftKnowledgeSources
): Question {
  const existingTexts = new Set(draft.questions.map((q) => fold(q.text)));
  const match = findBestMatchingCompiledLesson(
    `${draft.title} ${draft.sections.map((s) => s.title).join(' ')}`,
    sources.compiledLessons,
    sources.graph
  );
  if (match.lesson) {
    const candidates = buildQuestionsFromCompiled(
      match.lesson,
      structuredClone(match.lesson.runtimeV2) as unknown as AppLesson
    );
    const fresh = candidates.find((q) => !existingTexts.has(fold(q.text)));
    if (fresh) {
      return { ...structuredClone(fresh), id: `q-sgk-${Date.now().toString(36)}` };
    }
  }

  const sec = draft.sections[draft.questions.length % Math.max(1, draft.sections.length)];
  const fallback = buildQuestionsFromSections(sec ? [sec] : draft.sections, draft.title);
  const picked = fallback.find((q) => !existingTexts.has(fold(q.text))) ?? fallback[0];
  if (picked) return { ...picked, id: `q-add-${Date.now().toString(36)}` };

  return {
    id: `q-add-${Date.now().toString(36)}`,
    text: `Trình bày ý nghĩa lịch sử quan trọng nhất của bài "${draft.title}".`,
    type: 'open_discussion',
    isExplanationReleased: false,
    guide: draft.objectives || 'Bám sát nội dung trọng tâm các giai đoạn trong bài.'
  };
}

// ============================================================================
// 4. DETERMINISTIC VERIFICATION GATE (ZERO-HALLUCINATION & SOVEREIGNTY LOCK)
// ============================================================================

interface CanonicalEventRule {
  id: string;
  label: string;
  pattern: RegExp;
  validYears: number[];
  canonicalLabel: string;
}

const CANONICAL_CHRONOLOGY_RULES: CanonicalEventRule[] = [
  {
    id: 'cach-mang-thang-tam',
    label: 'Cách mạng tháng Tám',
    pattern: /cach mang thang tam/i,
    validYears: [1945],
    canonicalLabel: '1945'
  },
  {
    id: 'dien-bien-phu-victory',
    label: 'Chiến thắng Điện Biên Phủ',
    pattern: /chien thang dien bien phu/i,
    validYears: [1954],
    canonicalLabel: '1954'
  },
  {
    id: 'dien-bien-phu-campaign',
    label: 'Chiến dịch Điện Biên Phủ',
    pattern: /chien dich dien bien phu/i,
    validYears: [1953, 1954],
    canonicalLabel: '1953–1954'
  },
  {
    id: 'hiep-dinh-gio-ne-vo',
    label: 'Hiệp định Giơ-ne-vơ',
    pattern: /hiep dinh gio-ne-vo|hiep dinh geneva/i,
    validYears: [1954],
    canonicalLabel: '1954'
  },
  {
    id: 'hiep-dinh-pa-ri',
    label: 'Hiệp định Pa-ri',
    pattern: /hiep dinh pa-ri|hiep dinh paris/i,
    validYears: [1973],
    canonicalLabel: '1973'
  },
  {
    id: 'chien-dich-ho-chi-minh',
    label: 'Chiến dịch Hồ Chí Minh',
    pattern: /chien dich ho chi minh|giai phong hoan toan mien nam/i,
    validYears: [1975],
    canonicalLabel: '1975'
  },
  {
    id: 'ngoc-hoi-dong-da',
    label: 'Chiến thắng Ngọc Hồi – Đống Đa',
    pattern: /ngoc hoi\s*[-–]\s*dong da|ngoc hoi\s*[-–]\s*ha hoi/i,
    validYears: [1789],
    canonicalLabel: '1789'
  },
  {
    id: 'rach-gam-xoai-mut',
    label: 'Chiến thắng Rạch Gầm – Xoài Mút',
    pattern: /rach gam\s*[-–]\s*xoai mut/i,
    validYears: [1785],
    canonicalLabel: '1785'
  },
  {
    id: 'chi-lang-xuong-giang',
    label: 'Chiến thắng Chi Lăng – Xương Giang',
    pattern: /chi lang\s*[-–]\s*xuong giang/i,
    validYears: [1427],
    canonicalLabel: '1427'
  },
  {
    id: 'thanh-lap-dcsvn',
    label: 'Thành lập Đảng Cộng sản Việt Nam',
    pattern: /thanh lap dang cong san viet nam/i,
    validYears: [1930],
    canonicalLabel: '1930'
  },
  {
    id: 'lien-xo-tan-ra',
    label: 'Liên Xô tan rã',
    pattern: /lien xo tan ra|su sup do cua lien xo/i,
    validYears: [1991],
    canonicalLabel: '1991'
  },
  {
    id: 'nep-lien-xo',
    label: 'Chính sách kinh tế mới (NEP)',
    pattern: /chinh sach kinh te moi|\bnep\b/i,
    validYears: [1921, 1922, 1923, 1924, 1925],
    canonicalLabel: '1921–1925'
  },
  {
    id: 'ww2',
    label: 'Chiến tranh thế giới thứ hai',
    pattern: /chien tranh the gioi thu hai/i,
    validYears: [1939, 1940, 1941, 1942, 1943, 1944, 1945],
    canonicalLabel: '1939–1945'
  }
];

interface DraftTextSegment {
  text: string;
  targetCard: VerificationTargetCard;
  locationLabel: string;
  stageIndex?: number;
  questionIndex?: number;
}

function collectDraftSegments(draft: AppLesson): DraftTextSegment[] {
  const segs: DraftTextSegment[] = [];
  const push = (
    text: string | undefined,
    targetCard: VerificationTargetCard,
    locationLabel: string,
    extra?: { stageIndex?: number; questionIndex?: number }
  ) => {
    if (text && text.trim()) {
      segs.push({ text, targetCard, locationLabel, ...extra });
    }
  };

  push(draft.title, 'overview', 'Đề bài');
  push(draft.subtitle, 'overview', 'Phụ đề');
  push(draft.era, 'overview', 'Thời kỳ / năm');
  push(draft.objectives, 'overview', 'Mục tiêu bài học');
  push(draft.focusQuestion, 'overview', 'Câu hỏi trọng tâm');
  push(draft.introSummary, 'overview', 'Lời mở đầu');

  draft.sections.forEach((sec, idx) => {
    const label = `Giai đoạn ${idx + 1}`;
    push(`${sec.title}. ${sec.timeLabel}. ${sec.narration} ${sec.caption ?? ''}`, 'stages', label, {
      stageIndex: idx
    });
    if (sec.source) {
      push(`${sec.source.book} ${sec.source.chapter ?? ''} ${sec.source.quote ?? ''} ${sec.source.note ?? ''}`, 'stages', `${label} · nguồn`, {
        stageIndex: idx
      });
    }
  });

  draft.questions.forEach((q, idx) => {
    push(q.text, 'questions', `Câu hỏi ${idx + 1}`, { questionIndex: idx });
    for (const o of q.options ?? []) {
      push(o.text, 'questions', `Câu hỏi ${idx + 1}`, { questionIndex: idx });
      push(o.explanation, 'questions', `Câu hỏi ${idx + 1}`, { questionIndex: idx });
    }
    push(q.guide, 'questions', `Câu hỏi ${idx + 1}`, { questionIndex: idx });
  });

  if (draft.keyNotes.length) {
    push(draft.keyNotes.join(' | '), 'notes', 'Ghi chú học sinh');
  }
  push(draft.privateNotes, 'notes', 'Ghi chú giảng dạy');

  return segs;
}

function detectSovereigntyViolation(seg: DraftTextSegment): string | null {
  const raw = seg.text;
  const folded = fold(raw);

  // 1. Forbidden foreign/incorrect spellings
  const badNames: Array<{ wrong: string; correct: string }> = [
    { wrong: 'Hoang Sa', correct: 'Hoàng Sa' },
    { wrong: 'Hoàng sa', correct: 'Hoàng Sa' },
    { wrong: 'hoàng sa', correct: 'Hoàng Sa' },
    { wrong: 'Paracel', correct: 'Quần đảo Hoàng Sa' },
    { wrong: 'Tây Sa', correct: 'Quần đảo Hoàng Sa' },
    { wrong: 'Truong Sa', correct: 'Trường Sa' },
    { wrong: 'Trường sa', correct: 'Trường Sa' },
    { wrong: 'trường sa', correct: 'Trường Sa' },
    { wrong: 'Spratly', correct: 'Quần đảo Trường Sa' },
    { wrong: 'Nam Sa', correct: 'Quần đảo Trường Sa' }
  ];
  for (const item of badNames) {
    const rx = new RegExp(`(?<!\\p{L})${item.wrong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'u');
    if (rx.test(raw)) {
      return `Phát hiện cách viết sai chủ quyền "${item.wrong}" tại ${seg.locationLabel} — phải viết chuẩn là "${item.correct}".`;
    }
  }

  // 2. Sovereignty denial or wrong administrative unit attribution
  const sentences = folded.split(/[.!?\n;]+/).filter(Boolean);
  for (const s of sentences) {
    const hasHS = /\bhoang sa\b/.test(s);
    const hasTS = /\btruong sa\b/.test(s);
    if (!hasHS && !hasTS) continue;

    if (/(khong thuoc viet nam|thuoc trung quoc|cua trung quoc|thuoc philippines|thuoc malaysia|thuoc hai nam|duong luoi bo|duong chin doan)/.test(s)) {
      return `Nội dung tại ${seg.locationLabel} vi phạm chủ quyền biển đảo Việt Nam đối với Quần đảo Hoàng Sa / Trường Sa.`;
    }
    if (hasHS && !hasTS && /(thuoc(?: tinh| thanh pho| tp)?\s+(?:khanh hoa|quang ngai|quang nam|phu yen|binh dinh|ba ria))/.test(s)) {
      return `Tại ${seg.locationLabel}: Quần đảo Hoàng Sa trực thuộc TP. Đà Nẵng (không thuộc đơn vị hành chính vừa nêu).`;
    }
    if (hasTS && !hasHS && /(thuoc(?: tinh| thanh pho| tp)?\s+(?:da nang|quang ngai|quang nam|phu yen|binh dinh|ba ria))/.test(s)) {
      return `Tại ${seg.locationLabel}: Quần đảo Trường Sa trực thuộc tỉnh Khánh Hòa (không thuộc đơn vị hành chính vừa nêu).`;
    }
  }

  return null;
}

function detectChronologyConflict(
  seg: DraftTextSegment,
  glossary: MasterGlossary | null
): string | null {
  const sentences = seg.text.split(/[.!?\n;]+/).filter(Boolean);

  // Also check dynamic glossary timeline conflicts if matching lesson title/event
  const dynamicRules: CanonicalEventRule[] = [...CANONICAL_CHRONOLOGY_RULES];
  if (glossary?.sgkGrade9Lessons?.length) {
    // Anchor major glossary titles if exact title + single year is present
    for (const entry of glossary.sgkGrade9Lessons) {
      if (!entry.years?.length || entry.years.length > 3) continue;
      const numericYears = entry.years.map(Number).filter(Number.isFinite);
      if (numericYears.length !== 1) continue;
      const cleanName = entry.title.replace(/^Bài\s+\d+\.\s*/i, '').trim();
      if (cleanName.length < 14) continue;
      const escaped = fold(cleanName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      dynamicRules.push({
        id: `glossary-${entry.id}`,
        label: cleanName,
        pattern: new RegExp(escaped, 'i'),
        validYears: numericYears,
        canonicalLabel: String(numericYears[0])
      });
    }
  }

  for (const sentence of sentences) {
    const folded = fold(sentence);
    for (const rule of dynamicRules) {
      const m = rule.pattern.exec(folded);
      if (!m) continue;
      // Inspect a tight window immediately following the event phrase (e.g. "Chiến thắng Điện Biên Phủ năm 1962"
      // or "Chiến thắng Điện Biên Phủ (1962)") so unrelated background dates in the same sentence never false-trigger.
      const afterEvent = folded.slice(m.index + m[0].length, m.index + m[0].length + 40);
      const directYearMatch = /^\s*(?:\(|nam\s+|dien ra\s+(?:vao\s+)?nam\s+|thang\s+\d{1,2}\s*[-/]\s*|ngay\s+\d{1,2}\s*[-/]\s*\d{1,2}\s*[-/]\s*)?(1[0-9]{3}|20[0-9]{2})(?!\d)(?:\s*[-–—]\s*(1[0-9]{3}|20[0-9]{2})(?!\d))?/.exec(
        afterEvent
      );
      if (!directYearMatch) continue;
      const citedYear = Number(directYearMatch[1]);
      // "(1918 – 1930)" is the period a sentence is about, not the year of the event: it only has to contain that year.
      const lastYear = Number(directYearMatch[2] ?? citedYear);
      if (!rule.validYears.some((year) => year >= citedYear && year <= lastYear)) {
        const cited = lastYear === citedYear ? `năm ${citedYear}` : `giai đoạn ${citedYear}–${lastYear}`;
        return `Mâu thuẫn niên đại tại ${seg.locationLabel}: "${rule.label}" đang ghi ${cited} (mốc chuẩn SGK: ${rule.canonicalLabel}).`;
      }
    }
  }
  return null;
}

/**
 * Run the complete Deterministic Verification Gate over a teacher draft.
 * `canPublish` is `true` strictly when there are 0 `blocker` items.
 */
export function runDraftVerificationGate(
  draft: AppLesson,
  glossary: MasterGlossary | null = cachedGlossary
): DraftVerificationReport {
  const checks: VerificationCheck[] = [];
  const segments = collectDraftSegments(draft);

  // 1. Sovereignty Lock Check (Blocker)
  let sovereigntyHit: { seg: DraftTextSegment; msg: string } | null = null;
  for (const seg of segments) {
    const msg = detectSovereigntyViolation(seg);
    if (msg) {
      sovereigntyHit = { seg, msg };
      break;
    }
  }
  if (sovereigntyHit) {
    checks.push({
      id: 'sovereignty-lock',
      title: 'Khóa chủ quyền Hoàng Sa – Trường Sa',
      level: 'blocker',
      message: sovereigntyHit.msg,
      targetCard: sovereigntyHit.seg.targetCard,
      stageIndex: sovereigntyHit.seg.stageIndex,
      questionIndex: sovereigntyHit.seg.questionIndex
    });
  } else {
    checks.push({
      id: 'sovereignty-lock',
      title: 'Khóa chủ quyền Hoàng Sa – Trường Sa',
      level: 'pass',
      message: 'Bảo toàn chuẩn chủ quyền Quần đảo Hoàng Sa (TP. Đà Nẵng) và Quần đảo Trường Sa (Tỉnh Khánh Hòa).',
      targetCard: 'overview'
    });
  }

  // 2. Chronology & Master Glossary Consistency Check (Blocker)
  let chronologyHit: { seg: DraftTextSegment; msg: string } | null = null;
  for (const seg of segments) {
    const msg = detectChronologyConflict(seg, glossary);
    if (msg) {
      chronologyHit = { seg, msg };
      break;
    }
  }
  if (chronologyHit) {
    checks.push({
      id: 'chronology-glossary',
      title: 'Đối chiếu niên đại chuẩn SGK',
      level: 'blocker',
      message: chronologyHit.msg,
      targetCard: chronologyHit.seg.targetCard,
      stageIndex: chronologyHit.seg.stageIndex,
      questionIndex: chronologyHit.seg.questionIndex
    });
  } else if (draft.sourceReview?.claimStatus === 'pending') {
    checks.push({
      id: 'source-review-pending',
      title: 'Xác nhận đối chiếu nguồn tư liệu',
      level: 'blocker',
      message: 'Bài nháp đang có nguồn chờ đối chiếu. Hãy mở nguồn và xác nhận "Tôi đã đối chiếu nguồn" trước khi phát hành.',
      targetCard: 'overview'
    });
  } else {
    checks.push({
      id: 'chronology-glossary',
      title: 'Đối chiếu niên đại chuẩn SGK',
      level: 'pass',
      message: 'Không phát hiện mâu thuẫn niên đại với từ điển chuẩn SGK Lịch sử 9.',
      targetCard: 'stages'
    });
  }

  // 3. Stage Sources Check (Blocker)
  if (draft.sections.length === 0) {
    checks.push({
      id: 'stages-empty',
      title: 'Nguồn tư liệu từng giai đoạn',
      level: 'blocker',
      message: 'Bài giảng chưa có giai đoạn diễn biến nào. Hãy thêm ít nhất 1 giai đoạn kèm nguồn tư liệu.',
      targetCard: 'stages'
    });
  } else {
    const missingStages: number[] = [];
    const badUrlStages: number[] = [];
    const badQuoteStages: number[] = [];

    draft.sections.forEach((sec, idx) => {
      const book = sec.source?.book?.trim() ?? '';
      if (!book || book.includes(MISSING_SOURCE_PLACEHOLDER) || /cần bổ sung nguồn/i.test(book)) {
        missingStages.push(idx);
      }
      const url = sec.source?.url?.trim();
      if (url && !/^https:\/\//i.test(url)) {
        badUrlStages.push(idx);
      }
      if (
        sec.source &&
        sec.source.quote !== undefined &&
        !sec.source.quote.trim() &&
        !(sec.source.note ?? '').includes(UNREAD_QUOTE_NOTE)
      ) {
        badQuoteStages.push(idx);
      }
    });

    if (missingStages.length > 0) {
      checks.push({
        id: 'stage-sources-missing',
        title: 'Nguồn tư liệu từng giai đoạn',
        level: 'blocker',
        message: `Giai đoạn ${missingStages.map((i) => i + 1).join(', ')} chưa có nguồn tư liệu chính thống (hoặc còn dấu ${MISSING_SOURCE_PLACEHOLDER}).`,
        targetCard: 'stages',
        stageIndex: missingStages[0]
      });
    } else if (badUrlStages.length > 0) {
      checks.push({
        id: 'stage-sources-url',
        title: 'Liên kết nguồn tư liệu HTTPS',
        level: 'blocker',
        message: `Giai đoạn ${badUrlStages.map((i) => i + 1).join(', ')} có liên kết nguồn không bắt đầu bằng https://.`,
        targetCard: 'stages',
        stageIndex: badUrlStages[0]
      });
    } else if (badQuoteStages.length > 0) {
      checks.push({
        id: 'stage-sources-quote',
        title: 'Trích dẫn nguồn tư liệu',
        level: 'blocker',
        message: `Giai đoạn ${badQuoteStages.map((i) => i + 1).join(', ')} để trống trích dẫn mà chưa có ghi chú "${UNREAD_QUOTE_NOTE}".`,
        targetCard: 'stages',
        stageIndex: badQuoteStages[0]
      });
    } else {
      checks.push({
        id: 'stage-sources',
        title: 'Nguồn tư liệu từng giai đoạn',
        level: 'pass',
        message: `Đủ nguồn tư liệu cho cả ${draft.sections.length}/${draft.sections.length} giai đoạn.`,
        targetCard: 'stages'
      });
    }
  }

  // 4. Student Questions Check (Blocker)
  if (draft.questions.length === 0) {
    checks.push({
      id: 'questions-missing',
      title: 'Bộ câu hỏi cho học sinh',
      level: 'blocker',
      message: 'Bài giảng chưa có câu hỏi nào cho học sinh. Hãy thêm hoặc sinh ít nhất 1 câu hỏi trước khi phát hành.',
      targetCard: 'questions'
    });
  } else {
    const invalidQIndex = draft.questions.findIndex((q) => {
      if (!q.text.trim()) return true;
      if (q.type === 'multiple_choice') {
        const opts = q.options ?? [];
        const validOpts = opts.filter((o) => o.text.trim().length > 0);
        const hasCorrect = opts.some((o) => o.isCorrect && o.text.trim().length > 0);
        return validOpts.length < 2 || !hasCorrect;
      }
      return false;
    });

    if (invalidQIndex >= 0) {
      checks.push({
        id: 'questions-invalid',
        title: 'Bộ câu hỏi cho học sinh',
        level: 'blocker',
        message: `Câu hỏi ${invalidQIndex + 1} chưa đủ nội dung hoặc chưa chọn đáp án đúng hợp lệ.`,
        targetCard: 'questions',
        questionIndex: invalidQIndex
      });
    } else {
      checks.push({
        id: 'questions-valid',
        title: 'Bộ câu hỏi cho học sinh',
        level: 'pass',
        message: `Đã có ${draft.questions.length} câu hỏi hợp lệ kèm đáp án / hướng dẫn thảo luận.`,
        targetCard: 'questions'
      });
    }
  }

  // 5. Legacy CS-02 strict years check for intake drafts + Zod schema check (Blocker if error)
  const schemaIssues = validateLesson(draft);
  if (schemaIssues.length > 0) {
    checks.push({
      id: 'schema-validation',
      title: 'Cấu trúc dữ liệu bài giảng',
      level: 'blocker',
      message: `Cấu trúc bài chưa hợp lệ: ${schemaIssues[0]}`,
      targetCard: 'diorama'
    });
  } else if (draft.sourceReview) {
    const cs02Errors = verificationFindings(draft, { strictYears: true }).filter((f) => f.level === 'error');
    if (cs02Errors.length > 0 && !checks.some((c) => c.level === 'blocker')) {
      checks.push({
        id: 'cs02-strict-years',
        title: 'Đối chiếu niên đại tư liệu gốc',
        level: 'blocker',
        message: `${cs02Errors[0].where}: ${cs02Errors[0].message}`,
        targetCard: 'stages'
      });
    }
  }

  // 6. Pedagogical Completeness (Warning — does not block publishing)
  const allTextJoined = segments.map((s) => s.text).join(' ');
  const foundPlaceholder = DEFAULT_PLACEHOLDER_SNIPPETS.find((snippet) => allTextJoined.includes(snippet));
  const missingObjectives = !draft.objectives.trim();
  const missingKeyNotes = draft.keyNotes.filter((k) => k.trim()).length === 0;

  if (foundPlaceholder) {
    checks.push({
      id: 'pedagogy-placeholder',
      title: 'Độ hoàn thiện sư phạm',
      level: 'warning',
      message: `Vẫn còn nội dung mẫu mặc định ("${foundPlaceholder}"). Nên điều chỉnh cho sát tiết dạy của lớp.`,
      targetCard: foundPlaceholder.includes('ghi chú') ? 'notes' : 'overview'
    });
  } else if (missingObjectives || missingKeyNotes) {
    checks.push({
      id: 'pedagogy-completeness',
      title: 'Độ hoàn thiện sư phạm',
      level: 'warning',
      message: missingObjectives
        ? 'Nên bổ sung mục tiêu bài học rõ ràng để học sinh nắm trọng tâm.'
        : 'Nên bổ sung ít nhất 1 ghi chú cốt lõi cho học sinh ôn bài.',
      targetCard: missingObjectives ? 'overview' : 'notes'
    });
  } else {
    checks.push({
      id: 'pedagogy-completeness',
      title: 'Độ hoàn thiện sư phạm',
      level: 'pass',
      message: 'Đủ mục tiêu bài học, ghi chú cốt lõi và không còn văn bản mẫu mặc định.',
      targetCard: 'notes'
    });
  }

  const blockers = checks.filter((c) => c.level === 'blocker');
  const warnings = checks.filter((c) => c.level === 'warning');
  const passes = checks.filter((c) => c.level === 'pass');

  return {
    canPublish: blockers.length === 0,
    score: passes.length,
    totalChecks: checks.length,
    blockers,
    warnings,
    passes,
    checks
  };
}
