#!/usr/bin/env node
/**
 * Deterministic, zero-hallucination compiler that extracts:
 *   1. content/raw-sgk/master-glossary.json
 *   2. content/compiled/lessons/*.json
 *   3. content/compiled/atlas.json
 *   4. content/compiled/rubrics.json
 * strictly from verified files already in the repository.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lessonsSrcDir = path.join(rootDir, 'frontend', 'src', 'content', 'lessons');
const atlasSrcDir = path.join(rootDir, 'frontend', 'src', 'content', 'atlas');
const historyDataDir = path.join(rootDir, 'history_data');

const rawSgkDir = path.join(rootDir, 'content', 'raw-sgk');
const compiledDir = path.join(rootDir, 'content', 'compiled');
const compiledLessonsDir = path.join(compiledDir, 'lessons');

fs.mkdirSync(rawSgkDir, { recursive: true });
fs.mkdirSync(compiledLessonsDir, { recursive: true });

const SGK_SOURCE_MAP = {
  'bai-1-lien-xo': 'history_data/bai-1-nuoc-nga-va-lien-xo.md',
  'bai-2-chau-au-my': 'history_data/bai-2-chau-au-va-nuoc-my.md',
  'bai-3-chau-a': 'history_data/bai-3-chau-a.md',
  'bai-4-chien-tranh-the-gioi-2': 'history_data/bai-4-chien-tranh-the-gioi-thu-hai.md'
};

// Verbatim archipelago details previously hardcoded in frontend/src/features/atlas/places.ts
const ARCHIPELAGO_DETAILS = {
  'hoang-sa': {
    summary:
      'Quần đảo tiền tiêu trên Biển Đông, trực thuộc thành phố Đà Nẵng. Từ thế kỷ XVII, các chúa Nguyễn đã lập Đội Hoàng Sa ra khai thác, dựng bia và xác lập chủ quyền liên tục của Việt Nam.',
    heritageYear: 'Chủ quyền biển đảo thiêng liêng',
    realPhotos: [
      'https://commons.wikimedia.org/wiki/Special:FilePath/Crescent_Group,_Paracel_Islands,_2007-08-11_retouched.jpg?width=1280',
      'https://commons.wikimedia.org/wiki/Special:FilePath/Paracel_Islands_banner_Triton_Island.jpg?width=1280',
      'https://commons.wikimedia.org/wiki/Special:FilePath/ISS006-E-49554_-_View_of_the_Paracel_Islands.jpg?width=1280',
      'https://commons.wikimedia.org/wiki/Special:FilePath/Money_Island_(Paracel_Islands)_2023-04-04.jpg?width=1280'
    ],
    battles: [
      {
        period: 'Thế kỷ XVII – XVIII',
        name: 'Hoạt động của Đội Hoàng Sa – Bắc Hải',
        detail: 'Chúa Nguyễn cử dân binh ra đo đạc hải trình, cắm mốc, dựng bia chủ quyền và cứu hộ tàu thuyền.'
      },
      {
        period: '1816',
        name: 'Vua Gia Long chính thức cắm cờ xác lập chủ quyền',
        detail: 'Triều Nguyễn cử thủy quân ra Hoàng Sa đo vẽ bản đồ, dựng miếu và khẳng định chủ quyền nhà nước.'
      },
      {
        period: '19/01/1974',
        name: 'Hải chiến Hoàng Sa',
        detail: 'Hải quân Việt Nam Cộng hòa chiến đấu bảo vệ các đảo phía Tây trước cuộc tấn công đánh chiếm trái phép.'
      }
    ],
    sources: [
      {
        title: 'Đại Nam thực lục & Châu bản triều Nguyễn (Cục Văn thư và Lưu trữ Nhà nước)',
        url: 'https://vi.wikipedia.org/wiki/Qu%E1%BA%A7n_%C4%91%E1%BA%A3o_Ho%C3%A0ng_Sa',
        license: 'CC BY-SA 4.0'
      }
    ]
  },
  'truong-sa': {
    summary:
      'Quần đảo chiến lược ở phía Nam Biển Đông, trực thuộc tỉnh Khánh Hòa. Nhà nước Việt Nam đã quản lý, thực thi chủ quyền liên tục qua các thời kỳ lịch sử từ triều Nguyễn đến nay.',
    heritageYear: 'Chủ quyền biển đảo thiêng liêng',
    realPhotos: [
      'https://commons.wikimedia.org/wiki/Special:FilePath/Truong_Sa_lon.JPG?width=1280',
      'https://commons.wikimedia.org/wiki/Special:FilePath/Spratly_island_buddhist_pagoda.png?width=1280',
      'https://commons.wikimedia.org/wiki/Special:FilePath/Spraty_island_the_town_of_Tr%C6%B0%E1%BB%9Dng_Sa.png?width=1280',
      'https://commons.wikimedia.org/wiki/Special:FilePath/Sand_Cay_island.png?width=1280'
    ],
    battles: [
      {
        period: 'Thế kỷ XIX',
        name: 'Triều Nguyễn vẽ bản đồ Đại Nam nhất thống toàn đồ',
        detail: 'Ghi nhận Vạn Lý Trường Sa thuộc lãnh hải Việt Nam cùng hoạt động tuần tra của thủy quân.'
      },
      {
        period: '4/1975',
        name: 'Chiến dịch giải phóng quần đảo Trường Sa',
        detail: 'Hải quân nhân dân Việt Nam tiếp quản các đảo trọng yếu Song Tử Tây, Sơn Ca, Nam Yết, Sinh Tồn, Trường Sa.'
      },
      {
        period: '14/03/1988',
        name: 'Sự kiện Gạc Ma – Cô Lin – Len Đao',
        detail: '64 chiến sĩ Hải quân nhân dân Việt Nam anh dũng hy sinh để bảo vệ chủ quyền tại cụm đảo Sinh Tồn.'
      }
    ],
    sources: [
      {
        title: 'Wikipedia tiếng Việt: Quần đảo Trường Sa',
        url: 'https://vi.wikipedia.org/wiki/Qu%E1%BA%A7n_%C4%91%E1%BA%A3o_Tr%C6%B0%E1%BB%9Dng_Sa',
        license: 'CC BY-SA 4.0'
      }
    ]
  }
};

function nfcDeep(value) {
  if (typeof value === 'string') return value.normalize('NFC');
  if (Array.isArray(value)) return value.map(nfcDeep);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = nfcDeep(v);
    return out;
  }
  return value;
}

function uniq(arr) {
  return [...new Set(arr)];
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(nfcDeep(data), null, 2) + '\n', 'utf8');
}

function inferBloomLevel(question) {
  const t = `${question.text ?? ''} ${question.guide ?? ''}`.toLowerCase();
  if (
    question.type === 'open_discussion' ||
    /\b(vận dụng|liên hệ|nếu|bài học|rút ra|đề xuất|nhận xét|đánh giá|giả sử)\b/i.test(t)
  ) {
    if (/\b(vì sao|tại sao|nguyên nhân|ý nghĩa|hậu quả|so sánh|phân tích|trình bày)\b/i.test(t) && !/\b(vận dụng|liên hệ|bài học|nếu|rút ra|đề xuất)\b/i.test(t)) {
      return 'understand';
    }
    return 'apply';
  }
  if (/\b(vì sao|tại sao|nguyên nhân|ý nghĩa|mục đích|hậu quả|phân tích|so sánh|bước ngoặt|chứng tỏ|thể hiện)\b/i.test(t)) {
    return 'understand';
  }
  return 'remember';
}

function extractKeywordsFromText(text, fallbackTerms) {
  const clean = (text ?? '').normalize('NFC');
  const candidates = [];

  // 1. Capture years & dates present verbatim
  for (const m of clean.match(/\b(1[0-9]{3}|20[0-9]{2}|[0-9]{1,2}-[0-9]{1,2}-[0-9]{4}|[0-9]{1,2}-[0-9]{4})\b/g) ?? []) {
    candidates.push(m);
  }
  // 2. Capture transliterated proper nouns or uppercase acronyms (NEP, Liên Xô, Xta-lin-grát...)
  for (const m of clean.match(/\b([A-ZÀ-Ỹ][a-zà-ỹ]+(?:-[a-zà-ỹ]+)+|NEP|ASEAN|UNESCO|Liên Xô|Đức|Nhật Bản|Mỹ|Anh|Pháp|Trung Quốc|Ấn Độ|Việt Nam|Quang Trung|Nguyễn Huệ|Trần Hưng Đạo|Lê Lợi|Điện Biên Phủ|Hồ Chí Minh|Hoàng Sa|Trường Sa)\b/g) ?? []) {
    candidates.push(m);
  }
  // 3. Split clauses by punctuation to capture factual phrases verbatim from guide/keyNotes
  const clauses = clean
    .split(/[,.;:()–—\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6 && s.length <= 64);
  for (const c of clauses.slice(0, 4)) {
    candidates.push(c);
  }

  const dedup = uniq(candidates.map((s) => s.trim()).filter(Boolean)).slice(0, 6);
  if (dedup.length > 0) return dedup;
  return uniq(fallbackTerms.filter(Boolean)).slice(0, 4);
}

// --- 1. Compile Atlas & Sovereignty Lock ---
const rawLandmarks = JSON.parse(fs.readFileSync(path.join(atlasSrcDir, 'landmarks.json'), 'utf8'));
const rawTopo = JSON.parse(fs.readFileSync(path.join(atlasSrcDir, 'provinces.topo.json'), 'utf8'));

const provinces = rawTopo.objects.provinces.geometries
  .map((g) => g.properties)
  .sort((a, b) => a.name.localeCompare(b.name, 'vi'));

const provinceById = new Map(provinces.map((p) => [p.id, p]));

const rawArchipelagos = rawTopo.objects.archipelagos.geometries.map((g) => g.properties);
const hoangSaRaw = rawArchipelagos.find((a) => a.id === 'hoang-sa');
const truongSaRaw = rawArchipelagos.find((a) => a.id === 'truong-sa');

if (!hoangSaRaw || !truongSaRaw) {
  throw new Error('Missing Hoàng Sa or Trường Sa in provinces.topo.json');
}

function landmarkPriority(lm) {
  if (lm.lessonIds && lm.lessonIds.length > 0) return 5;
  if (lm.kind === 'unesco' || lm.kind === 'kinh-do') return 4;
  if (lm.kind === 'chien-truong') return 3;
  if (lm.kind === 'di-tich') return 2;
  return 1;
}

const compiledLandmarks = rawLandmarks.map((lm) => ({
  ...lm,
  priority: landmarkPriority(lm),
  clusterGroup: lm.provinceId
}));

// Deterministic metrics tables derived strictly from real atlas records
const countByRegion = { 'Bắc Bộ': 0, 'Trung Bộ': 0, 'Nam Bộ': 0 };
const provinceCountByRegion = { 'Bắc Bộ': 0, 'Trung Bộ': 0, 'Nam Bộ': 0 };
for (const p of provinces) {
  if (provinceCountByRegion[p.region] !== undefined) provinceCountByRegion[p.region]++;
}
for (const lm of compiledLandmarks) {
  const p = provinceById.get(lm.provinceId);
  if (p && countByRegion[p.region] !== undefined) countByRegion[p.region]++;
}

const countByKind = {};
for (const lm of compiledLandmarks) {
  countByKind[lm.kind] = (countByKind[lm.kind] ?? 0) + 1;
}

const compiledAtlas = {
  schemaVersion: '1.0.0',
  generatedFrom: 'frontend/src/content/atlas/{landmarks.json,provinces.topo.json,photos.json,illustration-v2.json}',
  attribution: 'Bản đồ © OpenStreetMap contributors, Natural Earth, SRTM',
  provinces: provinces.map((p) => ({
    id: p.id,
    name: p.name,
    type: p.type,
    region: p.region,
    ...(p.label ? { label: p.label } : {})
  })),
  landmarks: compiledLandmarks,
  geoLayers: [
    {
      id: 'vn-provinces-2025',
      name: 'Ranh giới 34 đơn vị hành chính cấp tỉnh & 2 quần đảo chủ quyền',
      sourcePath: 'frontend/src/content/atlas/provinces.topo.json',
      format: 'topojson',
      attribution: '© OpenStreetMap contributors, Natural Earth'
    },
    {
      id: 'vn-illustration-v2',
      name: 'Tranh minh hoạ Atlas Việt Nam v2 và toạ độ điểm nóng',
      sourcePath: 'frontend/src/content/atlas/illustration-v2.json',
      format: 'illustration_manifest',
      attribution: 'Ảnh minh hoạ do AI tạo, chưa kiểm duyệt'
    }
  ],
  metricsTables: [
    {
      id: 'atlas-region-distribution',
      title: 'Phân bố đơn vị hành chính và địa danh theo vùng miền (dữ liệu Atlas)',
      columns: ['region', 'provinceCount', 'landmarkCount'],
      rows: Object.keys(countByRegion).map((region) => ({
        region,
        provinceCount: provinceCountByRegion[region],
        landmarkCount: countByRegion[region]
      })),
      source: 'frontend/src/content/atlas/provinces.topo.json & landmarks.json',
      status: 'verified'
    },
    {
      id: 'atlas-kind-distribution',
      title: 'Phân loại 127 địa danh lịch sử – văn hoá trong Atlas',
      columns: ['kind', 'count'],
      rows: Object.entries(countByKind)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([kind, count]) => ({ kind, count })),
      source: 'frontend/src/content/atlas/landmarks.json',
      status: 'verified'
    }
  ],
  sovereigntyLock: {
    enforced: true,
    hoangSa: {
      id: 'hoang-sa',
      name: hoangSaRaw.name,
      provinceId: hoangSaRaw.provinceId,
      coords: hoangSaRaw.label,
      islands: hoangSaRaw.islands,
      details: ARCHIPELAGO_DETAILS['hoang-sa']
    },
    truongSa: {
      id: 'truong-sa',
      name: truongSaRaw.name,
      provinceId: truongSaRaw.provinceId,
      coords: truongSaRaw.label,
      islands: truongSaRaw.islands,
      details: ARCHIPELAGO_DETAILS['truong-sa']
    }
  }
};

writeJson(path.join(compiledDir, 'atlas.json'), compiledAtlas);

// --- 2. Compile All Lessons & Rubrics ---
const lessonFiles = fs
  .readdirSync(lessonsSrcDir)
  .filter((f) => f.endsWith('.json'))
  .sort();

const rubrics = [];
const glossarySgkLessons = [];
const glossaryVietnamLessons = [];

for (const file of lessonFiles) {
  const raw = JSON.parse(fs.readFileSync(path.join(lessonsSrcDir, file), 'utf8'));
  const is3D = !raw.explorationMode || String(raw.explorationMode).endsWith('_3d');
  const sgkSourceFile = SGK_SOURCE_MAP[raw.id];

  const timeline =
    Array.isArray(raw.timeline) && raw.timeline.length > 0
      ? raw.timeline.map((item) => ({
          year: item.year,
          event: item.event
        }))
      : (raw.sections ?? []).map((sec) => ({
          year: sec.timeLabel || raw.year || raw.era || 'Mốc lịch sử',
          event: sec.title,
          sectionId: sec.id,
          timeLabel: sec.timeLabel
        }));

  const scenes3D =
    is3D && raw.simulation?.scene
      ? [
          {
            id: `${raw.id}-scene-main`,
            title: raw.title,
            terrain: raw.simulation.scene.terrain,
            ...(raw.simulation.scene.kit ? { kit: raw.simulation.scene.kit } : {}),
            ...(raw.simulation.schematicNotice ? { schematicNotice: raw.simulation.schematicNotice } : {}),
            hasRoutes: Array.isArray(raw.simulation.scene.routes) && raw.simulation.scene.routes.length > 0,
            labelCount: (raw.simulation.scene.labels ?? []).length,
            featureCount: (raw.simulation.scene.features ?? []).length
          }
        ]
      : [];

  const fallback2D = {
    mode: is3D ? 'interactive_map' : 'timeline_documentary',
    coverImage: `lessons/${raw.id}.webp`,
    summary: raw.introSummary || raw.objectives || raw.title,
    stepImages: timeline.map((_, idx) => `lessons/${raw.id}-step-${idx + 1}.webp`),
    status: 'draft_needs_hitl'
  };

  // Build Procedural POV strictly from existing lesson sections/timeline (zero invented narration)
  const povSourceSteps = (raw.sections && raw.sections.length > 0
    ? raw.sections.map((sec, idx) => ({
        id: sec.id || `pov-${idx + 1}`,
        timeLabel: sec.timeLabel || raw.era || `Mục ${idx + 1}`,
        title: sec.title,
        text: sec.caption || sec.narration || sec.title
      }))
    : timeline.map((t, idx) => ({
        id: `pov-${idx + 1}`,
        timeLabel: t.year,
        title: t.event,
        text: t.event
      })));

  let cursorSec = 0;
  const povScenes = [];
  const povKeyframes = [];
  const povSubtitles = [];
  for (let i = 0; i < povSourceSteps.length; i++) {
    const s = povSourceSteps[i];
    const durationSec = Math.min(15, Math.max(10, Math.round((8000 + s.text.length * 45) / 1000)));
    povScenes.push({
      id: s.id,
      order: i,
      timeLabel: s.timeLabel,
      title: s.title,
      visualCue: `lessons/${raw.id}-step-${i + 1}.webp`,
      durationSec,
      status: 'draft_needs_hitl'
    });
    povKeyframes.push({
      sceneId: s.id,
      timeSec: cursorSec,
      zoom: i % 2 === 0 ? 1.0 : 1.08,
      panX: i % 2 === 0 ? -0.05 : 0.05,
      panY: 0,
      easing: 'ken_burns'
    });
    povSubtitles.push({
      sceneId: s.id,
      startSec: cursorSec,
      endSec: cursorSec + durationSec,
      text: s.text
    });
    cursorSec += durationSec;
  }

  const narrationText = (raw.sections ?? [])
    .map((sec) => sec.narration)
    .filter(Boolean)
    .join('\n\n') || raw.introSummary || raw.title;

  const checkpoints = (raw.questions ?? []).map((q) => ({
    id: q.id,
    prompt: q.text,
    type: q.type,
    bloomLevel: inferBloomLevel(q),
    ...(q.sectionId ? { sectionId: q.sectionId } : {}),
    ...(q.options ? { options: q.options } : {}),
    ...(q.guide ? { guide: q.guide } : {}),
    status: 'draft_needs_hitl'
  }));

  const textbookCitation =
    raw.sourceCitation ||
    raw.sections?.find((s) => s.source?.book)?.source?.book ||
    'Tư liệu lịch sử lưu hành nội bộ dự án Chạm Sử';

  const pagesMatch = textbookCitation.match(/trang\s+[\d–-]+/i);

  const compiledLesson = {
    schemaVersion: '1.0.0',
    id: raw.id,
    title: raw.title,
    grade: raw.grade || 'Khối 9',
    textbook: textbookCitation,
    era: raw.era || raw.year || '',
    revision: raw.revision ?? 1,
    timeline,
    scenes3D,
    fallback2D,
    proceduralPov: {
      scenes: povScenes,
      cameraKeyframes: povKeyframes,
      subtitles: povSubtitles,
      narrationText,
      status: 'draft_needs_hitl'
    },
    checkpoints,
    textbookSource: {
      citation: textbookCitation,
      ...(sgkSourceFile ? { sourceFile: sgkSourceFile } : {}),
      ...(pagesMatch ? { pages: pagesMatch[0] } : {}),
      reviewFlags: Array.isArray(raw.reviewFlags) ? raw.reviewFlags : []
    },
    verifiedByHitl: false,
    status: 'draft_needs_hitl',
    runtimeV2: raw
  };

  writeJson(path.join(compiledLessonsDir, `${raw.id}.json`), compiledLesson);

  // Extract Rubric items strictly from real open_discussion questions in each lesson
  const openQuestions = (raw.questions ?? []).filter((q) => q.type === 'open_discussion');
  for (let qi = 0; qi < openQuestions.length; qi++) {
    const q = openQuestions[qi];
    const keyNotes = raw.keyNotes ?? [];
    const guideText = q.guide || raw.focusQuestion || keyNotes[0] || raw.objectives || q.text;
    const kwPrimary = extractKeywordsFromText(guideText, [raw.era, raw.title]);
    const kwSecondary = extractKeywordsFromText(keyNotes.join('. '), kwPrimary);

    const nodes = [
      {
        id: `${raw.id}-${q.id}-core`,
        concept: q.text,
        requiredKeywords: kwPrimary,
        synonyms: [],
        weight: 0.6,
        contradictionTriggers: []
      },
      {
        id: `${raw.id}-${q.id}-evidence`,
        concept: keyNotes[0] || raw.objectives || raw.title,
        requiredKeywords: kwSecondary.length ? kwSecondary : kwPrimary,
        synonyms: [],
        weight: 0.4,
        contradictionTriggers: []
      }
    ];

    rubrics.push({
      id: `rubric-${raw.id}-${q.id}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
      lessonId: raw.id,
      sourceQuestionId: q.id,
      prompt: q.text,
      rubricNodes: nodes,
      verifiedByHitl: false,
      status: 'draft_needs_hitl'
    });
  }

  // Extract Master Glossary entries strictly from repo sources
  const lessonTextBlob = [
    raw.title,
    raw.introSummary,
    ...(raw.keyNotes ?? []),
    ...(raw.sections ?? []).map((s) => `${s.title} ${s.narration}`),
    ...(raw.timeline ?? []).map((t) => `${t.year} ${t.event}`)
  ]
    .filter(Boolean)
    .join('\n')
    .normalize('NFC');

  const years = uniq(lessonTextBlob.match(/\b(1[0-9]{3}|20[0-9]{2}|938|939|40)\b/g) ?? []).sort();
  const dates = uniq([
    ...(lessonTextBlob.match(/\b\d{1,2}-\d{1,2}-\d{4}\b/g) ?? []),
    ...(lessonTextBlob.match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/g) ?? []),
    ...(lessonTextBlob.match(/\b\d{1,2}-\d{4}\b/g) ?? [])
  ]).sort();
  const transliteratedNames = uniq(lessonTextBlob.match(/\b[A-ZÀ-Ỹ][a-zà-ỹ]+(?:-[a-zà-ỹ]+)+\b/g) ?? []).sort((a, b) =>
    a.localeCompare(b, 'vi')
  );
  const decimalMetrics = uniq(lessonTextBlob.match(/\b\d+,\d+\b/g) ?? []).sort();

  if (sgkSourceFile) {
    const mdRaw = fs.readFileSync(path.join(rootDir, sgkSourceFile), 'utf8').normalize('NFC');
    const mdYears = uniq(mdRaw.match(/\b(18\d\d|19\d\d|20\d\d)\b/g) ?? []).sort();
    glossarySgkLessons.push({
      id: raw.id,
      title: raw.title,
      grade: raw.grade,
      sourceFile: sgkSourceFile,
      sourceCitation: textbookCitation,
      years: uniq([...years, ...mdYears]).sort(),
      dates,
      figuresAndProperNouns: transliteratedNames,
      decimalMetrics,
      timelineEvents: timeline
    });
  } else {
    glossaryVietnamLessons.push({
      id: raw.id,
      title: raw.title,
      grade: raw.grade,
      era: raw.era,
      commander: raw.commander ?? null,
      opponent: raw.opponent ?? null,
      years,
      atlasPlaceIds: raw.atlasPlaceIds ?? []
    });
  }
}

const compiledRubricBank = {
  schemaVersion: '1.0.0',
  generatedFrom: 'frontend/src/content/lessons/*.json (open_discussion questions & keyNotes)',
  rubrics
};
writeJson(path.join(compiledDir, 'rubrics.json'), compiledRubricBank);

// --- 3. Write Master Glossary (Zero-Hallucination Reference) ---
const masterGlossary = {
  schemaVersion: '1.0.0',
  generatedFrom: [
    'history_data/bai-1-nuoc-nga-va-lien-xo.md',
    'history_data/bai-2-chau-au-va-nuoc-my.md',
    'history_data/bai-3-chau-a.md',
    'history_data/bai-4-chien-tranh-the-gioi-thu-hai.md',
    'frontend/src/content/lessons/*.json',
    'frontend/src/content/atlas/provinces.topo.json',
    'frontend/src/content/atlas/landmarks.json'
  ],
  sovereignty: {
    hoangSa: {
      id: 'hoang-sa',
      name: hoangSaRaw.name,
      provinceId: hoangSaRaw.provinceId,
      provinceName: provinceById.get(hoangSaRaw.provinceId)?.name ?? 'Đà Nẵng',
      coords: hoangSaRaw.label,
      islands: hoangSaRaw.islands
    },
    truongSa: {
      id: 'truong-sa',
      name: truongSaRaw.name,
      provinceId: truongSaRaw.provinceId,
      provinceName: provinceById.get(truongSaRaw.provinceId)?.name ?? 'Khánh Hòa',
      coords: truongSaRaw.label,
      islands: truongSaRaw.islands
    }
  },
  sgkGrade9Lessons: glossarySgkLessons,
  vietnamHistoryLessons: glossaryVietnamLessons,
  atlas: {
    provinceCount: provinces.length,
    landmarkCount: compiledLandmarks.length,
    provinces: provinces.map((p) => ({
      id: p.id,
      name: p.name,
      region: p.region,
      ...(p.label ? { coords: p.label } : {})
    })),
    landmarks: compiledLandmarks.map((lm) => ({
      id: lm.id,
      name: lm.name,
      kind: lm.kind,
      provinceId: lm.provinceId,
      coords: lm.coords
    }))
  }
};

writeJson(path.join(rawSgkDir, 'master-glossary.json'), masterGlossary);

console.log(
  `Compiled ${lessonFiles.length} lessons (${glossarySgkLessons.length} SGK Grade 9 + ${glossaryVietnamLessons.length} VN History), ` +
    `${compiledLandmarks.length} landmarks, ${provinces.length} provinces, 2 sovereignty archipelagos, ` +
    `${rubrics.length} rubrics, and content/raw-sgk/master-glossary.json.`
);
