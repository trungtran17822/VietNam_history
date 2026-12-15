#!/usr/bin/env node
/**
 * Closed-Loop Lesson Compiler CLI (`tools/content-compiler/compile-lesson.mjs`).
 * Pure Node.js (native fetch + existing root `zod`).
 *
 * Usage:
 *   node tools/content-compiler/compile-lesson.mjs --input <file_sgk.txt> --out <draft.json> [--provider=gemini|openai|mock] [--approve]
 *
 * 4-Step Pipeline:
 *   1. Extract JSON draft matching LessonSchema (+ KnowledgeGraph & Rubric draft metadata) via
 *      live REST API (`gemini` / `openai`) or deterministic offline parser (`--provider=mock`).
 *   2. Run `fact-check.mjs` against `content/raw-sgk/master-glossary.json` (aborts exit 1 on red flags).
 *   3. Run `hitl-diff.mjs` to display reviewer-friendly terminal diff against existing compiled lesson.
 *   4. If `--approve` is passed (and fact-check passed), write compiled lesson to `content/compiled/lessons/<id>.json`
 *      and automatically rebuild Knowledge Graph, Int8 Semantic Index, and SHA-256 checksums.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');
const compiledLessonsDir = path.join(rootDir, 'content', 'compiled', 'lessons');
const glossaryPath = path.join(rootDir, 'content', 'raw-sgk', 'master-glossary.json');
const factCheckScript = path.join(__dirname, 'fact-check.mjs');
const hitlDiffScript = path.join(__dirname, 'hitl-diff.mjs');

function printHelp() {
  console.log(`Chạm Sử Closed-Loop Lesson Compiler CLI
Usage:
  node tools/content-compiler/compile-lesson.mjs --input <file_sgk.txt> --out <draft.json> [--provider=gemini|openai|mock] [--approve]

Options:
  --input <path>               Input textbook markdown/text file (required)
  --out <path>                 Output draft JSON path (required)
  --provider=gemini|openai|mock  Extraction provider (defaults to LLM_PROVIDER env or 'mock')
  --approve                    After passing fact-check, publish into content/compiled/lessons/ and rebuild indexes/checksums
  --help                       Show usage`);
}

function parseArgs(argv) {
  const opts = {
    input: '',
    out: '',
    provider: (process.env.LLM_PROVIDER || 'mock').toLowerCase(),
    approve: false,
    help: false
  };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--help' || tok === '-h') {
      opts.help = true;
      continue;
    }
    if (tok === '--approve') {
      opts.approve = true;
      continue;
    }
    const eq = tok.indexOf('=');
    const key = eq >= 0 ? tok.slice(0, eq) : tok;
    const val = eq >= 0 ? tok.slice(eq + 1) : argv[++i];
    if (key === '--input') opts.input = val ?? '';
    else if (key === '--out') opts.out = val ?? '';
    else if (key === '--provider') opts.provider = (val ?? 'mock').toLowerCase();
  }
  return opts;
}

function nfcDeep(v) {
  if (typeof v === 'string') return v.normalize('NFC');
  if (Array.isArray(v)) return v.map(nfcDeep);
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) out[k] = nfcDeep(val);
    return out;
  }
  return v;
}

function slugify(str) {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'bai-hoc-nhap';
}

function inferBloom(text, type) {
  const low = text.toLowerCase();
  if (type === 'open_discussion' || /\b(vận dụng|liên hệ|nếu|bài học)\b/i.test(low)) return 'apply';
  if (/\b(vì sao|tại sao|nguyên nhân|ý nghĩa|hậu quả|phân tích)\b/i.test(low)) return 'understand';
  return 'remember';
}

/** Deterministic offline parser (`--provider=mock`) extracting strictly from the input text. */
function extractWithMockParser(rawText, sourceFileName) {
  const text = rawText.normalize('NFC');
  const lines = text.split(/\r?\n/);

  const titleLine = lines.find((l) => /^#\s+/.test(l))?.replace(/^#\s+/, '').trim() || 'Bài học lịch sử nháp';
  const idMatch = text.match(/^-\s*ID:\s*([a-z0-9-]+)/im);
  const gradeMatch = text.match(/^-\s*Khối:\s*(.+)$/im);
  const sourceMatch = text.match(/^-\s*Nguồn:\s*(.+)$/im);
  const eraMatch = text.match(/^-\s*Giai đoạn:\s*(.+)$/im);

  const id = idMatch ? idMatch[1].trim() : slugify(titleLine);
  const grade = gradeMatch ? gradeMatch[1].trim() : 'Khối 9';
  const textbook = sourceMatch ? sourceMatch[1].trim() : `Tư liệu biên soạn từ ${sourceFileName}`;
  const era = eraMatch ? eraMatch[1].trim() : (titleLine.match(/\d{4}\s*[–-]\s*\d{4}/)?.[0] ?? '1918–1945');

  // Parse markdown timeline table rows: | year | event |
  const timeline = [];
  for (const line of lines) {
    const m = line.match(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|$/);
    if (!m) continue;
    const col1 = m[1].trim();
    const col2 = m[2].trim();
    if (/^(năm|-+)$/i.test(col1) || /^-+$/.test(col2)) continue;
    timeline.push({ year: col1, event: col2 });
  }

  // Parse sections starting with "## Giai đoạn" or "## Mục"
  const sections = [];
  let curSec = null;
  for (const line of lines) {
    if (/^##\s+(Giai đoạn|Mục)/i.test(line)) {
      if (curSec) sections.push(curSec);
      const secTitle = line.replace(/^##\s+/, '').trim();
      const timeLabel = secTitle.match(/\(([^)]+)\)/)?.[1] ?? era;
      curSec = {
        id: `sec-${sections.length + 1}`,
        title: secTitle,
        timeLabel,
        bullets: []
      };
    } else if (/^##\s+/.test(line)) {
      if (curSec) {
        sections.push(curSec);
        curSec = null;
      }
    } else if (curSec && /^-\s+/.test(line.trim())) {
      curSec.bullets.push(line.trim().replace(/^-\s+/, ''));
    }
  }
  if (curSec) sections.push(curSec);

  if (sections.length === 0) {
    sections.push({
      id: 'sec-1',
      title: titleLine,
      timeLabel: era,
      bullets: timeline.map((t) => `${t.year}: ${t.event}`)
    });
  }

  if (timeline.length === 0) {
    for (const s of sections) {
      timeline.push({ year: s.timeLabel, event: s.title, sectionId: s.id });
    }
  }

  // Parse numbered questions: "1. (Trắc nghiệm) ..." / "2. (Thảo luận) ..."
  const checkpoints = [];
  let curQ = null;
  for (const line of lines) {
    const qMatch = line.match(/^\d+\.\s*\((Trắc nghiệm|Thảo luận)\)\s*(.+)$/i);
    if (qMatch) {
      if (curQ) checkpoints.push(curQ);
      const type = /trắc nghiệm/i.test(qMatch[1]) ? 'multiple_choice' : 'open_discussion';
      const prompt = qMatch[2].trim();
      curQ = {
        id: `${id}-q${checkpoints.length + 1}`,
        prompt,
        type,
        bloomLevel: inferBloom(prompt, type),
        sectionId: sections[0].id,
        ...(type === 'multiple_choice' ? { options: [] } : { guide: prompt }),
        status: 'draft_needs_hitl'
      };
      continue;
    }
    const optMatch = line.match(/^\s*-\s*([A-D])\.\s*(.+)$/);
    if (optMatch && curQ && curQ.type === 'multiple_choice') {
      const rawOpt = optMatch[2].trim();
      const isCorrect = rawOpt.includes('✔');
      curQ.options.push({
        id: `${curQ.id}-${optMatch[1].toLowerCase()}`,
        text: rawOpt.replace(/\s*✔\s*$/, '').trim(),
        isCorrect,
        explanation: isCorrect ? 'Đáp án đúng đối chiếu trực tiếp từ văn bản SGK.' : 'Chưa khớp dữ kiện SGK.'
      });
    }
  }
  if (curQ) checkpoints.push(curQ);

  if (checkpoints.length === 0) {
    checkpoints.push({
      id: `${id}-q1`,
      prompt: `Trình bày nét chính của ${titleLine}.`,
      type: 'open_discussion',
      bloomLevel: 'understand',
      sectionId: sections[0].id,
      guide: sections[0].bullets[0] || titleLine,
      status: 'draft_needs_hitl'
    });
  }

  // Build proceduralPov strictly from extracted sections
  let cursor = 0;
  const povScenes = [];
  const cameraKeyframes = [];
  const subtitles = [];
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    const narration = s.bullets.join(' ') || s.title;
    const durationSec = 12;
    povScenes.push({
      id: s.id,
      order: i,
      timeLabel: s.timeLabel,
      title: s.title,
      visualCue: `lessons/${id}-step-${i + 1}.webp`,
      durationSec,
      status: 'draft_needs_hitl'
    });
    cameraKeyframes.push({
      sceneId: s.id,
      timeSec: cursor,
      zoom: i % 2 === 0 ? 1.0 : 1.08,
      panX: i % 2 === 0 ? -0.05 : 0.05,
      panY: 0,
      easing: 'ken_burns'
    });
    subtitles.push({
      sceneId: s.id,
      startSec: cursor,
      endSec: cursor + durationSec,
      text: narration.slice(0, 220)
    });
    cursor += durationSec;
  }

  const narrationText = sections.map((s) => s.bullets.join(' ')).filter(Boolean).join('\n\n') || titleLine;

  // Build KnowledgeGraph & RubricBank supplementary draft proposals
  const knowledgeGraphDraft = {
    nodes: sections.map((s) => ({
      id: `concept:${id}:${s.id}`,
      type: 'concept',
      label: s.title,
      year: s.timeLabel,
      deepLink: { targetType: 'lesson', id, sceneId: s.id }
    }))
  };

  const rubricsDraft = checkpoints
    .filter((c) => c.type === 'open_discussion')
    .map((c) => ({
      id: `rubric-${id}-${c.id}`.replace(/[^a-z0-9-]+/g, '-'),
      lessonId: id,
      sourceQuestionId: c.id,
      prompt: c.prompt,
      rubricNodes: [
        {
          id: `${c.id}-core`,
          concept: c.prompt,
          requiredKeywords: [era, ...timeline.slice(0, 3).map((t) => t.year)],
          synonyms: [],
          weight: 1,
          contradictionTriggers: []
        }
      ],
      verifiedByHitl: false,
      status: 'draft_needs_hitl'
    }));

  return nfcDeep({
    schemaVersion: '1.0.0',
    id,
    title: titleLine,
    grade,
    textbook,
    era,
    revision: 1,
    timeline,
    scenes3D: [],
    fallback2D: {
      mode: 'timeline_documentary',
      coverImage: `lessons/${id}.webp`,
      summary: sections[0].bullets[0] || titleLine,
      stepImages: timeline.map((_, idx) => `lessons/${id}-step-${idx + 1}.webp`),
      status: 'draft_needs_hitl'
    },
    proceduralPov: {
      scenes: povScenes,
      cameraKeyframes,
      subtitles,
      narrationText,
      status: 'draft_needs_hitl'
    },
    checkpoints,
    textbookSource: {
      citation: textbook,
      sourceFile: sourceFileName,
      reviewFlags: ['Bản nháp sinh bởi compile-lesson.mjs (--provider=mock), chờ chuyên gia duyệt HITL.']
    },
    verifiedByHitl: false,
    status: 'draft_needs_hitl',
    runtimeV2: {
      schemaVersion: 2,
      revision: 1,
      id,
      title: titleLine,
      era,
      grade,
      subject: 'Lịch sử',
      teacher: 'Giáo viên biên soạn',
      class: 'Lớp 9',
      date: '2026-12-11',
      objectives: sections.map((s) => s.title).join('; '),
      focusQuestion: checkpoints[checkpoints.length - 1]?.prompt || titleLine,
      status: 'Nháp',
      explorationMode: 'timeline_documentary',
      sourceCitation: textbook,
      timeline,
      sections: sections.map((s, idx) => ({
        id: s.id,
        title: s.title,
        narration: s.bullets.join(' '),
        timeLabel: s.timeLabel,
        timelineRange: sections.length > 1 ? Number((idx / (sections.length - 1)).toFixed(2)) : 0
      })),
      keyNotes: sections.flatMap((s) => s.bullets).slice(0, 6),
      privateNotes: 'Bản nháp biên dịch tự động.',
      questions: checkpoints.map((c) => ({
        id: c.id,
        text: c.prompt,
        type: c.type,
        sectionId: c.sectionId,
        ...(c.options ? { options: c.options } : {}),
        ...(c.guide ? { guide: c.guide } : {})
      }))
    },
    compilerDraftExtras: {
      knowledgeGraphDraft,
      rubricsDraft
    }
  });
}

const SYSTEM_PROMPT = `Bạn là trình biên dịch học liệu Lịch sử & Địa lí lớp 9 (Chân trời sáng tạo) chuẩn Contract-First cho dự án Chạm Sử.
LUẬT BẮT BUỘC:
1. ZERO-HALLUCINATION: Chỉ trích xuất mốc năm, nhân vật, sự kiện, số liệu có mặt trong văn bản nguồn.
2. KHÓA CHỦ QUYỀN: Bảo toàn chính xác "Quần đảo Hoàng Sa" và "Quần đảo Trường Sa" nếu được nhắc tới.
3. Gắn "verifiedByHitl": false và "status": "draft_needs_hitl".
4. Xuất DUY NHẤT JSON hợp lệ khớp LessonSchema (id, title, grade, textbook, era, timeline[], scenes3D[], fallback2D, proceduralPov, checkpoints[] kèm bloomLevel, textbookSource, verifiedByHitl, runtimeV2).`;

async function extractWithLiveLlm(provider, rawText, glossaryJson) {
  const userPrompt = `Văn bản nguồn SGK:\n---\n${rawText.normalize('NFC')}\n---\nMaster Glossary đối chiếu (tóm tắt):\n${glossaryJson.slice(0, 3500)}\n\nTrả về JSON chuẩn LessonSchema (tiếng Việt NFC).`;

  if (provider === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('Missing GEMINI_API_KEY environment variable for --provider=gemini (see .env.example)');
    }
    const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1 }
      })
    });
    if (!res.ok) throw new Error(`Gemini API HTTP ${res.status}: ${await res.text()}`);
    const data = await res.json();
    const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!content) throw new Error('Gemini API returned empty structured JSON content');
    return nfcDeep(JSON.parse(content));
  }

  if (provider === 'openai') {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error('Missing OPENAI_API_KEY environment variable for --provider=openai (see .env.example)');
    }
    const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt }
        ]
      })
    });
    if (!res.ok) throw new Error(`OpenAI API HTTP ${res.status}: ${await res.text()}`);
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new Error('OpenAI API returned empty JSON content');
    return nfcDeep(JSON.parse(content));
  }

  throw new Error(`Unsupported --provider="${provider}". Use gemini, openai, or mock.`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }
  if (!opts.input || !opts.out) {
    console.error('ERROR: --input and --out are required.\n');
    printHelp();
    process.exit(1);
  }

  const inputPath = path.resolve(process.cwd(), opts.input);
  const outPath = path.resolve(process.cwd(), opts.out);
  if (!fs.existsSync(inputPath)) {
    console.error(`ERROR: Input file not found: ${inputPath}`);
    process.exit(1);
  }

  const rawText = fs.readFileSync(inputPath, 'utf8');
  const glossaryJson = fs.existsSync(glossaryPath) ? fs.readFileSync(glossaryPath, 'utf8') : '{}';

  // Step 1: Extract JSON draft
  console.log(`[1/4 Extract] Provider=${opts.provider} | Input=${path.relative(rootDir, inputPath)}`);
  const draft =
    opts.provider === 'mock'
      ? extractWithMockParser(rawText, path.relative(rootDir, inputPath).replace(/\\/g, '/'))
      : await extractWithLiveLlm(opts.provider, rawText, glossaryJson);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(draft, null, 2) + '\n', 'utf8');
  console.log(`  -> Wrote draft JSON: ${outPath}`);

  // Step 2: Fact-Check against Zod + master-glossary.json
  console.log('\n[2/4 Fact-Check] Running fact-check.mjs...');
  const fc = spawnSync(process.execPath, [factCheckScript, outPath], { stdio: 'inherit' });
  if (fc.status !== 0) {
    console.error('\nABORTED: Fact-check detected red flags. Fix source/draft before HITL approval.');
    process.exit(1);
  }

  // Step 3: HITL Diff against existing compiled lesson (or empty baseline)
  console.log('\n[3/4 HITL Diff] Running hitl-diff.mjs...');
  const existingPath = path.join(compiledLessonsDir, `${draft.id}.json`);
  let diffBasePath = existingPath;
  let tempEmptyPath = null;
  if (!fs.existsSync(existingPath)) {
    tempEmptyPath = path.join(os.tmpdir(), `cham-su-empty-${Date.now()}.json`);
    fs.writeFileSync(tempEmptyPath, '{}\n', 'utf8');
    diffBasePath = tempEmptyPath;
  }
  spawnSync(process.execPath, [hitlDiffScript, diffBasePath, outPath], { stdio: 'inherit' });
  if (tempEmptyPath && fs.existsSync(tempEmptyPath)) fs.unlinkSync(tempEmptyPath);

  // Step 4: Approve & Rebuild Indexes + SHA-256 Checksums (only when --approve is explicitly passed)
  if (!opts.approve) {
    console.log('\n[4/4 Approve] Dry-draft finished (no --approve flag). Real content/compiled/ was NOT modified.');
    process.exit(0);
  }

  console.log(`\n[4/4 Approve] Publishing approved lesson to content/compiled/lessons/${draft.id}.json...`);
  const { compilerDraftExtras: _extras, ...cleanLesson } = draft;
  fs.mkdirSync(compiledLessonsDir, { recursive: true });
  fs.writeFileSync(existingPath, JSON.stringify(cleanLesson, null, 2) + '\n', 'utf8');

  for (const scriptRel of [
    'scripts/build-knowledge-graph.mjs',
    'scripts/build-semantic-index.mjs',
    'scripts/generate-checksums.mjs'
  ]) {
    const res = spawnSync(process.execPath, [path.join(rootDir, scriptRel)], { stdio: 'inherit' });
    if (res.status !== 0) {
      console.error(`ERROR: Post-approve step failed: ${scriptRel}`);
      process.exit(res.status ?? 1);
    }
  }
  console.log('\nOK: Lesson compiled, fact-checked, approved, indexed, and SHA-256 checksummed.');
}

main().catch((err) => {
  console.error('compile-lesson fatal error:', err.message || err);
  process.exit(1);
});
