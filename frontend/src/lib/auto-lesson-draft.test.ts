import { beforeAll, describe, expect, it } from 'vitest';
import teacherRouteSrc from '../components/home/TeacherHome.tsx?raw';
import editRouteSrc from '../routes/lesson/$id/edit.tsx?raw';
import editorSrc from '../components/Editor.tsx?raw';
import intakeStepSrc from '../components/teacher-draft/AutoDraftIntakeStep.tsx?raw';
import processingSrc from '../components/teacher-draft/DraftProcessingView.tsx?raw';
import reviewWorkspaceSrc from '../components/teacher-draft/DraftReviewWorkspace.tsx?raw';
import gatePanelSrc from '../components/teacher-draft/VerificationGatePanel.tsx?raw';
import {
  MISSING_SOURCE_PLACEHOLDER,
  generateAdditionalSgkQuestion,
  generateAutoLessonDraft,
  inferTerrainFromText,
  loadAutoDraftKnowledgeSources,
  parseDocxArrayBuffer,
  readMaterialFile,
  regenerateDraftSection,
  runDraftVerificationGate,
  type AutoDraftKnowledgeSources
} from './autoLessonDraftEngine';
import { getBundledLessonIds, loadRuntimeLesson } from '../data/contentLoader';
import { validateLesson } from './lesson-schema';
import type { AppLesson } from './storage';

/** Build a valid minimal uncompressed (method 0) OOXML .docx ZIP buffer containing word/document.xml. */
function buildMinimalDocxBuffer(paragraphs: string[]): ArrayBuffer {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('')}
  </w:body>
</w:document>`;
  const enc = new TextEncoder();
  const nameBytes = enc.encode('word/document.xml');
  const dataBytes = enc.encode(xml);

  const localHeaderSize = 30 + nameBytes.length;
  const cdHeaderSize = 46 + nameBytes.length;
  const eocdSize = 22;
  const totalSize = localHeaderSize + dataBytes.length + cdHeaderSize + eocdSize;

  const buf = new ArrayBuffer(totalSize);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  // Local file header
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, 20, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, 0, true); // method 0 = stored
  view.setUint32(18, dataBytes.length, true);
  view.setUint32(22, dataBytes.length, true);
  view.setUint16(26, nameBytes.length, true);
  out.set(nameBytes, 30);
  out.set(dataBytes, localHeaderSize);

  // Central directory header
  const cdOffset = localHeaderSize + dataBytes.length;
  view.setUint32(cdOffset, 0x02014b50, true);
  view.setUint16(cdOffset + 4, 20, true);
  view.setUint16(cdOffset + 6, 20, true);
  view.setUint16(cdOffset + 10, 0, true);
  view.setUint32(cdOffset + 20, dataBytes.length, true);
  view.setUint32(cdOffset + 24, dataBytes.length, true);
  view.setUint16(cdOffset + 28, nameBytes.length, true);
  view.setUint32(cdOffset + 42, 0, true);
  out.set(nameBytes, cdOffset + 46);

  // End of central directory
  const eocdOffset = cdOffset + cdHeaderSize;
  view.setUint32(eocdOffset, 0x06054b50, true);
  view.setUint16(eocdOffset + 8, 1, true);
  view.setUint16(eocdOffset + 10, 1, true);
  view.setUint32(eocdOffset + 12, cdHeaderSize, true);
  view.setUint32(eocdOffset + 16, cdOffset, true);

  return buf;
}

describe('Auto Lesson Draft Engine, Material Reader & Verification Gate', () => {
  let sources: AutoDraftKnowledgeSources;

  beforeAll(async () => {
    sources = await loadAutoDraftKnowledgeSources();
  });

  it('reads real OOXML .docx material files client-side and rejects .txt/.md or corrupt files', async () => {
    const docxBuf = buildMinimalDocxBuffer([
      'Chiến thắng Rạch Gầm – Xoài Mút (1785)',
      '1. Bối cảnh: Quân Xiêm kéo vào Gia Định cuối năm 1784.',
      '2. Diễn biến: Đêm 19 rạng sáng 20-1-1785, Nguyễn Huệ bố trí trận địa mai phục trên sông Tiền.'
    ]);
    const extracted = await parseDocxArrayBuffer(docxBuf);
    expect(extracted).toContain('Chiến thắng Rạch Gầm – Xoài Mút (1785)');
    expect(extracted).toContain('Nguyễn Huệ');

    const docxRes = await readMaterialFile({
      name: 'giao-an-1785.docx',
      size: docxBuf.byteLength,
      arrayBuffer: async () => docxBuf
    });
    expect(docxRes.kind).toBe('docx');
    expect(docxRes.text).toContain('sông Tiền');

    const mdText = '# Bài 16: Điện Biên Phủ (1954)\nMục tiêu: Hiểu diễn biến 3 đợt tiến công.';
    await expect(
      readMaterialFile({
        name: 'bai-16.md',
        size: mdText.length,
        text: async () => mdText,
        arrayBuffer: async () => new TextEncoder().encode(mdText).buffer
      })
    ).rejects.toThrow(/Không chấp nhận \.txt hoặc \.md/i);

    await expect(
      readMaterialFile({
        name: 'broken.docx',
        size: 16,
        arrayBuffer: async () => new Uint8Array(16).buffer
      })
    ).rejects.toThrow(/không đúng định dạng/i);
  });

  it('generates a publish-ready, schema-valid draft in from_sgk mode with citations, questions and simulation', () => {
    const res = generateAutoLessonDraft(
      {
        mode: 'from_sgk',
        lessonId: 'bai-16-khang-chien-chong-phap-1951-1954',
        teacherFocus: 'Nhấn mạnh nghệ thuật chuyển từ đánh nhanh thắng nhanh sang đánh chắc tiến chắc.',
        teacherName: 'Cô Lan',
        className: 'Lớp 9A2',
        grade: 'Khối 9',
        teachDate: '2026-12-20'
      },
      sources
    );

    expect(res.matchedLessonId).toBe('bai-16-khang-chien-chong-phap-1951-1954');
    expect(validateLesson(res.draft)).toEqual([]);
    expect(res.draft.status).toBe('Nháp');
    expect(res.draft.class).toBe('Lớp 9A2');
    expect(res.draft.sections.length).toBeGreaterThanOrEqual(3);
    expect(res.draft.sections.every((s) => Boolean(s.source?.book?.trim()))).toBe(true);
    expect(res.draft.questions.length).toBeGreaterThanOrEqual(3);
    expect(res.draft.objectives).toContain('đánh chắc tiến chắc');
    expect(res.verification.blockers).toEqual([]);
    expect(res.verification.canPublish).toBe(true);
  });

  it('parses teacher material in from_material mode, infers terrain & factions, and builds valid stages', () => {
    const material = `# Chiến thắng Rạch Gầm – Xoài Mút (1785)
Mục tiêu: Phân tích nghệ thuật thủy chiến của nghĩa quân Tây Sơn trên sông Tiền.
1. Bối cảnh cuối năm 1784
Quân Xiêm xâm lược Gia Định với lực lượng thủy bộ lớn.
2. Trận địa mai phục trên sông Tiền (1785)
Nguyễn Huệ chọn khúc sông từ Rạch Gầm đến Xoài Mút để bố trí pháo binh và thuyền chiến mai phục.
3. Ý nghĩa lịch sử
Đập tan mưu đồ xâm lược của quân Xiêm, bảo vệ độc lập dân tộc.`;

    const res = generateAutoLessonDraft(
      {
        mode: 'from_material',
        rawText: material,
        fileName: 'rach-gam-1785.docx',
        sourceTitle: 'SGK Lịch sử Việt Nam & Giáo án tổ Sử',
        teacherName: 'Thầy Minh',
        className: 'Lớp 9A1',
        grade: 'Khối 9',
        teachDate: '2026-12-21',
        visualPreference: 'diorama_3d'
      },
      sources
    );

    expect(validateLesson(res.draft)).toEqual([]);
    expect(res.inferredMode).toBe('diorama_3d');
    expect(res.draft.simulation?.scene.terrain).toBe('river');
    expect(res.draft.factions?.a.name).toContain('Tây Sơn');
    expect(res.draft.sections).toHaveLength(3);
    expect(res.draft.questions.length).toBeGreaterThanOrEqual(3);
    expect(res.verification.blockers).toEqual([]);
    expect(res.verification.canPublish).toBe(true);

    expect(inferTerrainFromText('Trận đánh trên lòng chảo Điện Biên Phủ')).toBe('basin');
    expect(inferTerrainFromText('Hải chiến bảo vệ Quần đảo Hoàng Sa trên Biển Đông')).toBe('coast-river');
    expect(inferTerrainFromText('Phục kích tại ải Chi Lăng vùng đèo núi')).toBe('mountain-pass');
  });

  it('handles from_brief for both in-curriculum SGK match and out-of-curriculum zero-hallucination skeleton', () => {
    // 1. In-curriculum brief matches compiled SGK lesson
    const inCurr = generateAutoLessonDraft(
      {
        mode: 'from_brief',
        topic: 'Nước Nga và Liên Xô từ năm 1918 đến năm 1945',
        keyTakeaways: 'Chính sách kinh tế mới NEP; Công nghiệp hóa xã hội chủ nghĩa',
        visualPreference: 'auto',
        teacherName: 'Cô Lan',
        className: 'Lớp 9A3',
        grade: 'Khối 9',
        teachDate: '2026-12-22'
      },
      sources
    );
    expect(inCurr.matchedLessonId).toBe('bai-1-lien-xo');
    expect(validateLesson(inCurr.draft)).toEqual([]);
    expect(inCurr.verification.canPublish).toBe(true);

    // 2. Out-of-curriculum brief: never fabricates years, attaches missing-source blocker
    const outCurr = generateAutoLessonDraft(
      {
        mode: 'from_brief',
        topic: 'Lịch sử chữ viết cổ đại phương Tây',
        keyTakeaways: 'Nguồn gốc bảng chữ cái; Vai trò lưu truyền tri thức',
        visualPreference: 'storytime_pov',
        teacherName: 'Cô Lan',
        className: 'Lớp 9A3',
        grade: 'Khối 9',
        teachDate: '2026-12-22'
      },
      sources
    );
    expect(outCurr.matchedLessonId).toBeNull();
    expect(validateLesson(outCurr.draft)).toEqual([]);
    expect(outCurr.draft.sections.every((s) => s.source?.book === MISSING_SOURCE_PLACEHOLDER)).toBe(true);
    expect(outCurr.verification.canPublish).toBe(false);
    expect(outCurr.verification.blockers.some((b) => b.id === 'stage-sources-missing')).toBe(true);
  });

  it('blocks publishing on sovereignty violations, chronology conflicts, missing sources or missing questions and unlocks once fixed', () => {
    const base = generateAutoLessonDraft(
      {
        mode: 'from_sgk',
        lessonId: 'bai-1-lien-xo',
        teacherName: 'Cô Lan',
        className: 'Lớp 9A1',
        grade: 'Khối 9',
        teachDate: '2026-12-20'
      },
      sources
    ).draft;

    // 1. Sovereignty violation: wrong province for Hoàng Sa
    const badSov = structuredClone(base);
    badSov.sections[0].narration += ' Quần đảo Hoàng Sa thuộc tỉnh Khánh Hòa.';
    const sovReport = runDraftVerificationGate(badSov, sources.glossary ?? null);
    expect(sovReport.canPublish).toBe(false);
    expect(sovReport.blockers.some((b) => b.id === 'sovereignty-lock')).toBe(true);

    // Fix sovereignty -> unlocked
    badSov.sections[0].narration = base.sections[0].narration + ' Quần đảo Hoàng Sa trực thuộc TP. Đà Nẵng.';
    expect(runDraftVerificationGate(badSov, sources.glossary ?? null).canPublish).toBe(true);

    // 2. Chronology conflict vs master-glossary.json (Điện Biên Phủ in wrong year 1962)
    const badYear = structuredClone(base);
    badYear.sections[0].narration = 'Chiến thắng Điện Biên Phủ năm 1962 là mốc son chói lọi.';
    const yearReport = runDraftVerificationGate(badYear, sources.glossary ?? null);
    expect(yearReport.canPublish).toBe(false);
    expect(yearReport.blockers.some((b) => b.id === 'chronology-glossary' && b.message.includes('1954'))).toBe(true);

    // A period after the event's name is fine when it contains the year, and still wrong when it does not.
    const period = (text: string) => {
      const draft = structuredClone(base);
      draft.sections[0].narration = text;
      return runDraftVerificationGate(draft, sources.glossary ?? null);
    };
    expect(period('Quá trình thành lập Đảng Cộng sản Việt Nam (1918 – 1930).').canPublish).toBe(true);
    const wrongPeriod = period('Quá trình thành lập Đảng Cộng sản Việt Nam (1931 – 1935).');
    expect(wrongPeriod.blockers.find((b) => b.id === 'chronology-glossary')?.message).toContain('giai đoạn 1931–1935');
    expect(period('Thành lập Đảng Cộng sản Việt Nam năm 1918.').canPublish).toBe(false);

    // 3. Missing stage source -> blocker points to exact stageIndex
    const badSrc = structuredClone(base);
    delete badSrc.sections[1].source;
    const srcReport = runDraftVerificationGate(badSrc, sources.glossary ?? null);
    expect(srcReport.canPublish).toBe(false);
    const srcBlocker = srcReport.blockers.find((b) => b.id === 'stage-sources-missing');
    expect(srcBlocker?.stageIndex).toBe(1);

    // 4. Missing questions -> blocker
    const noQ = structuredClone(base);
    noQ.questions = [];
    const qReport = runDraftVerificationGate(noQ, sources.glossary ?? null);
    expect(qReport.canPublish).toBe(false);
    expect(qReport.blockers.some((b) => b.id === 'questions-missing')).toBe(true);
  });

  it('lets every bundled lesson through, so a teacher can publish their edit of any of them', async () => {
    for (const id of getBundledLessonIds()) {
      const report = runDraftVerificationGate(await loadRuntimeLesson<AppLesson>(id), sources.glossary ?? null);
      expect(report.blockers.map((b) => b.message), id).toEqual([]);
    }
  });

  it('regenerates a single section selectively without overwriting other teacher-edited sections', () => {
    const initial = generateAutoLessonDraft(
      {
        mode: 'from_sgk',
        lessonId: 'bai-1-lien-xo',
        teacherName: 'Cô Lan',
        className: 'Lớp 9A1',
        grade: 'Khối 9',
        teachDate: '2026-12-20'
      },
      sources
    ).draft;

    initial.objectives = 'MỤC TIÊU GIÁO VIÊN TỰ CHỈNH TAY';
    initial.keyNotes = ['Ý CHỐT GIÁO VIÊN TỰ VIẾT'];

    const regenQuestions = regenerateDraftSection(initial, 'questions', sources);
    expect(regenQuestions.objectives).toBe('MỤC TIÊU GIÁO VIÊN TỰ CHỈNH TAY');
    expect(regenQuestions.keyNotes).toEqual(['Ý CHỐT GIÁO VIÊN TỰ VIẾT']);
    expect(regenQuestions.questions.length).toBeGreaterThan(0);

    const added = generateAdditionalSgkQuestion(regenQuestions, sources);
    expect(added.text.trim().length).toBeGreaterThan(5);
  });

  it('unifies teacher dashboard to a single create button, locks Publish on blockers, lazy-loads 3-step HITL UI and enforces zero backdrop-blur & zero emojis', () => {
    // 1. Teacher dashboard has ONLY 1 create button (#btn-create-lesson) and NO duplicate dropdown/buttons
    expect(teacherRouteSrc).toContain('id="btn-create-lesson"');
    expect(teacherRouteSrc).toContain('Tạo bài mới');
    expect(teacherRouteSrc).not.toMatch(/Tạo từ tư liệu|Tạo bài nháp từ tư liệu|Bài giảng trống|btn-open-content-intake/);
    expect(teacherRouteSrc).toContain('overflow-x-clip');

    // 2. /lesson/$id/edit lazy-loads AutoDraftIntakeStep & DraftProcessingView for id === 'new'
    expect(editRouteSrc).toContain('lazy(');
    expect(editRouteSrc).toContain('AutoDraftIntakeStep');
    expect(editRouteSrc).toContain('DraftProcessingView');
    expect(editRouteSrc).toContain("id === 'new'");

    // 3. Editor.tsx lazy-loads DraftReviewWorkspace, locks #btn-editor-publish on !publishAllowed,
    //    and provides 2-way synced toggle "Chỉnh sửa nâng cao (5 tab)" sharing single useHistory state
    expect(editorSrc).toContain('lazy(');
    expect(editorSrc).toContain('DraftReviewWorkspace');
    expect(editorSrc).toContain('disabled={!publishAllowed}');
    expect(editorSrc).toContain('id="btn-toggle-advanced-editor"');
    expect(editorSrc).toContain('Chỉnh sửa nâng cao (5 tab)');
    expect(editorSrc).toContain('overflow-x-clip');

    // 4. Intake step has all 3 modes + pre-creation gate + discreet blank manual link + 44px touch targets
    expect(intakeStepSrc).toContain('Từ bài SGK lớp 9 có sẵn');
    expect(intakeStepSrc).toContain('Từ tư liệu / giáo án có sẵn');
    expect(intakeStepSrc).toContain('Nhập nhanh 3 dòng');
    expect(intakeStepSrc).toContain('Hoặc tạo từ bản nháp trống (nhập thủ công 5 tab)');
    expect(intakeStepSrc).toContain('Kiểm tra &amp; Xác thực nội dung');
    expect(intakeStepSrc).toContain('Tạo bài giảng');

    // 5. HITL Review workspace & Verification Gate panel have Quick Fix, 5 cards, Regenerate, and 3D deep-link
    expect(gatePanelSrc).toContain('Sửa nhanh');
    expect(reviewWorkspaceSrc).toContain('Tạo lại mục này');
    expect(reviewWorkspaceSrc).toContain('+ Sinh thêm câu hỏi chuẩn SGK');
    expect(reviewWorkspaceSrc).toContain('Mở tùy chỉnh Sa bàn 3D chi tiết');

    // 6. Zero backdrop-blur / backdrop-filter & zero emoji icons across all new teacher-draft UI
    const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const emojiRx = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    for (const src of [intakeStepSrc, processingSrc, reviewWorkspaceSrc, gatePanelSrc]) {
      expect(stripComments(src)).not.toMatch(/backdrop-blur|backdrop-filter/i);
      expect(src).not.toMatch(emojiRx);
    }
    for (const src of [intakeStepSrc, reviewWorkspaceSrc, gatePanelSrc]) {
      expect(src).toContain('min-h-[44px]');
    }
    expect(processingSrc).toContain('prefers-reduced-motion');
  });
});
