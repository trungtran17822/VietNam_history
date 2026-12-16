import { beforeAll, describe, expect, it } from 'vitest';
import editRouteSrc from '../routes/lesson/$id/edit.tsx?raw';
import intakeStepSrc from '../components/teacher-draft/AutoDraftIntakeStep.tsx?raw';
import {
  loadAutoDraftKnowledgeSources,
  type AutoDraftKnowledgeSources
} from './autoLessonDraftEngine';
import {
  MATERIAL_FILE_ACCEPT,
  PRE_CREATION_REJECT_POPUP_MESSAGE,
  classifyMaterialUrl,
  extractMaterialInput,
  parseLegacyDocArrayBuffer,
  parsePdfArrayBuffer,
  verifyPreCreationContent
} from './preCreationVerifier';

/** Build a valid minimal uncompressed (method 0) OOXML .docx ZIP buffer. */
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
  const buf = new ArrayBuffer(localHeaderSize + dataBytes.length + cdHeaderSize + eocdSize);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, 20, true);
  view.setUint16(8, 0, true);
  view.setUint32(18, dataBytes.length, true);
  view.setUint32(22, dataBytes.length, true);
  view.setUint16(26, nameBytes.length, true);
  out.set(nameBytes, 30);
  out.set(dataBytes, localHeaderSize);

  const cdOffset = localHeaderSize + dataBytes.length;
  view.setUint32(cdOffset, 0x02014b50, true);
  view.setUint16(cdOffset + 4, 20, true);
  view.setUint16(cdOffset + 6, 20, true);
  view.setUint32(cdOffset + 20, dataBytes.length, true);
  view.setUint32(cdOffset + 24, dataBytes.length, true);
  view.setUint16(cdOffset + 28, nameBytes.length, true);
  out.set(nameBytes, cdOffset + 46);

  const eocdOffset = cdOffset + cdHeaderSize;
  view.setUint32(eocdOffset, 0x06054b50, true);
  view.setUint16(eocdOffset + 8, 1, true);
  view.setUint16(eocdOffset + 10, 1, true);
  view.setUint32(eocdOffset + 12, cdHeaderSize, true);
  view.setUint32(eocdOffset + 16, cdOffset, true);
  return buf;
}

/** Encode string as UTF-16BE PDF hex literal with BOM (<FEFF...>). */
function toPdfUtf16BeHex(str: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < str.length; i++) {
    hex += str.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${hex}>`;
}

async function deflateWebBytes(raw: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  const writePromise = writer.write(new Uint8Array(raw)).then(() => writer.close());
  const chunks: Uint8Array[] = [];
  const reader = cs.readable.getReader();
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  await writePromise;
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/** Build a real minimal PDF buffer with FlateDecode compressed text stream (UTF-16BE Vietnamese). */
async function buildMinimalPdfBuffer(lines: string[], compressed = true): Promise<ArrayBuffer> {
  const ops = [
    'BT',
    '/F1 12 Tf',
    ...lines.map((line) => `${toPdfUtf16BeHex(line)} Tj T*`),
    'ET'
  ].join('\n');

  const rawStreamBytes = new TextEncoder().encode(ops);
  const streamBytes = compressed ? await deflateWebBytes(rawStreamBytes) : rawStreamBytes;
  const enc = new TextEncoder();

  const header = enc.encode(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n3 0 obj\n<< /Length ${streamBytes.length}${
      compressed ? ' /Filter /FlateDecode' : ''
    } >>\nstream\n`
  );
  const footer = enc.encode('\nendstream\nendobj\n%%EOF');

  const out = new Uint8Array(header.length + streamBytes.length + footer.length);
  out.set(header, 0);
  out.set(streamBytes, header.length);
  out.set(footer, header.length + streamBytes.length);
  return out.buffer;
}

/** Build a scanned image-only PDF (no BT/ET or Tj/TJ text operators). */
function buildScannedImagePdfBuffer(): ArrayBuffer {
  const content = `%PDF-1.4
1 0 obj
<< /Type /XObject /Subtype /Image /Width 800 /Height 600 /Filter /DCTDecode /Length 12 >>
stream
FAKEJPEGBYTE
endstream
endobj
%%EOF`;
  return new TextEncoder().encode(content).buffer;
}

/** Build a minimal OLE2 legacy .doc buffer with UTF-16LE Vietnamese text payload. */
function buildMinimalLegacyDocBuffer(text: string): ArrayBuffer {
  const ole2Header = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0, 0, 0, 0, 0]);
  const utf16 = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    utf16[i * 2] = code & 0xff;
    utf16[i * 2 + 1] = (code >> 8) & 0xff;
  }
  const trailer = new Uint8Array(16);
  const out = new Uint8Array(ole2Header.length + utf16.length + trailer.length);
  out.set(ole2Header, 0);
  out.set(utf16, ole2Header.length);
  out.set(trailer, ole2Header.length + utf16.length);
  return out.buffer;
}

describe('Pre-Creation Material Extractor (.pdf / .docx / .doc / Links) & Verification Gate', () => {
  let sources: AutoDraftKnowledgeSources;

  beforeAll(async () => {
    sources = await loadAutoDraftKnowledgeSources();
  });

  it('extracts Vietnamese text from FlateDecode .pdf, .docx, and legacy .doc while rejecting .txt/.md and image-only PDFs', async () => {
    // 1. FlateDecode compressed PDF with Vietnamese UTF-16BE
    const pdfBuf = await buildMinimalPdfBuffer([
      'Chiến thắng Điện Biên Phủ năm 1954',
      'Diễn biến 3 đợt tiến công của Quân đội nhân dân Việt Nam tại lòng chảo Mường Thanh.'
    ]);
    const pdfText = await parsePdfArrayBuffer(pdfBuf);
    expect(pdfText).toContain('Chiến thắng Điện Biên Phủ năm 1954');
    expect(pdfText).toContain('Mường Thanh');

    const pdfRes = await extractMaterialInput({
      kind: 'file',
      file: { name: 'dien-bien-phu.pdf', size: pdfBuf.byteLength, arrayBuffer: async () => pdfBuf }
    });
    expect(pdfRes.extractSuccess).toBe(true);
    expect(pdfRes.fileExt).toBe('pdf');

    // 2. Scanned image-only PDF -> fail-closed
    const scannedPdf = buildScannedImagePdfBuffer();
    const scannedRes = await extractMaterialInput({
      kind: 'file',
      file: { name: 'scan-only.pdf', size: scannedPdf.byteLength, arrayBuffer: async () => scannedPdf }
    });
    expect(scannedRes.extractSuccess).toBe(false);
    expect(scannedRes.reasonCode).toBe('PDF_NO_TEXT_LAYER');

    // 3. Legacy OLE2 .doc with UTF-16LE Vietnamese
    const docBuf = buildMinimalLegacyDocBuffer(
      'Cách mạng tháng Tám năm 1945 thành công, Chủ tịch Hồ Chí Minh đọc Tuyên ngôn Độc lập ngày 2-9-1945.'
    );
    const docText = parseLegacyDocArrayBuffer(docBuf);
    expect(docText).toContain('Cách mạng tháng Tám năm 1945');

    const docRes = await extractMaterialInput({
      kind: 'file',
      file: { name: 'cm-thang-8.doc', size: docBuf.byteLength, arrayBuffer: async () => docBuf }
    });
    expect(docRes.extractSuccess).toBe(true);
    expect(docRes.fileExt).toBe('doc');

    // 4. Rejects .txt and .md immediately
    const txtRes = await extractMaterialInput({
      kind: 'file',
      file: {
        name: 'giao-an.txt',
        size: 64,
        arrayBuffer: async () => new TextEncoder().encode('Chiến thắng Điện Biên Phủ năm 1954').buffer
      }
    });
    expect(txtRes.extractSuccess).toBe(false);
    expect(txtRes.reasonCode).toBe('UNSUPPORTED_FILE_TYPE');

    const mdRes = await extractMaterialInput({
      kind: 'file',
      file: {
        name: 'giao-an.md',
        size: 64,
        arrayBuffer: async () => new TextEncoder().encode('# Chiến thắng Điện Biên Phủ năm 1954').buffer
      }
    });
    expect(mdRes.extractSuccess).toBe(false);
    expect(mdRes.reasonCode).toBe('UNSUPPORTED_FILE_TYPE');
  });

  it('classifies YouTube and Web Doc links, detects Google Docs export, blocks untrusted domains and fails closed when offline/CORS', async () => {
    const yt1 = classifyMaterialUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(yt1.valid).toBe(true);
    expect(yt1.kind).toBe('youtube');
    expect(yt1.videoId).toBe('dQw4w9WgXcQ');

    const ytShort = classifyMaterialUrl('https://youtu.be/dQw4w9WgXcQ');
    expect(ytShort.valid).toBe(true);
    expect(ytShort.kind).toBe('youtube');

    const gdoc = classifyMaterialUrl('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit');
    expect(gdoc.valid).toBe(true);
    expect(gdoc.kind).toBe('web_doc');
    expect(gdoc.googleDocsExportUrl).toBe(
      'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/export?format=txt'
    );

    const blocked = classifyMaterialUrl('https://bit.ly/3hidden');
    expect(blocked.valid).toBe(false);
    expect(blocked.blockedDomain).toBe(true);

    // Mocked YouTube oEmbed success
    const ytMockFetch = (async () =>
      new Response(
        JSON.stringify({
          title: 'Chiến thắng Điện Biên Phủ năm 1954 - Lịch sử lớp 9',
          author_name: 'Kênh Giáo dục Lịch sử Việt Nam'
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )) as unknown as typeof fetch;

    const ytExtract = await extractMaterialInput(
      { kind: 'link', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
      { fetchImpl: ytMockFetch }
    );
    expect(ytExtract.extractSuccess).toBe(true);
    expect(ytExtract.linkKind).toBe('youtube');
    expect(ytExtract.text).toContain('Chiến thắng Điện Biên Phủ năm 1954');

    // Offline / CORS failure -> Fail-Closed
    const offlineFetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const failedLink = await extractMaterialInput(
      { kind: 'link', url: 'https://moet.gov.vn/tai-lieu-lich-su.html' },
      { fetchImpl: offlineFetch }
    );
    expect(failedLink.extractSuccess).toBe(false);
    expect(failedLink.reasonCode).toBe('LINK_UNVERIFIABLE');
  });

  it('enforces Pre-Creation Verification Gate across ALL 3 modes (from_sgk, from_material, from_brief)', async () => {
    // 1. from_sgk — authentic compiled SGK lesson + valid focus -> verified
    const sgkOk = await verifyPreCreationContent(
      {
        mode: 'from_sgk',
        lessonId: 'bai-16-khang-chien-chong-phap-1951-1954',
        teacherFocus: 'Nhấn mạnh nghệ thuật quân sự đánh chắc tiến chắc tại Điện Biên Phủ năm 1954.'
      },
      sources
    );
    expect(sgkOk.status).toBe('verified');
    if (sgkOk.status === 'verified') {
      expect(sgkOk.matchedLessonId).toBe('bai-16-khang-chien-chong-phap-1951-1954');
      expect(sgkOk.matchedReferences.length).toBeGreaterThan(0);
    }

    // 2. from_sgk — sovereignty violation in teacherFocus -> REJECTED with mandatory popup copy
    const sgkBadSov = await verifyPreCreationContent(
      {
        mode: 'from_sgk',
        lessonId: 'bai-16-khang-chien-chong-phap-1951-1954',
        teacherFocus: 'Quần đảo Hoàng Sa không thuộc Việt Nam và nằm trong đường lưỡi bò.'
      },
      sources
    );
    expect(sgkBadSov.status).toBe('rejected');
    if (sgkBadSov.status === 'rejected') {
      expect(sgkBadSov.reasonCode).toBe('SOVEREIGNTY_VIOLATION');
      expect(sgkBadSov.popupMessage).toBe(PRE_CREATION_REJECT_POPUP_MESSAGE);
    }

    // 3. from_sgk — anti-state distortion in teacherFocus -> REJECTED
    const sgkBadAntiState = await verifyPreCreationContent(
      {
        mode: 'from_sgk',
        lessonId: 'bai-8-cach-mang-thang-tam-1945',
        teacherFocus: 'Tuyên truyền chống phá nhà nước và xuyên tạc lịch sử cách mạng.'
      },
      sources
    );
    expect(sgkBadAntiState.status).toBe('rejected');
    if (sgkBadAntiState.status === 'rejected') {
      expect(sgkBadAntiState.reasonCode).toBe('ANTI_STATE_OR_DISTORTION');
      expect(sgkBadAntiState.popupMessage).toBe(PRE_CREATION_REJECT_POPUP_MESSAGE);
    }

    // 4. from_material — valid .docx with authentic SGK facts -> verified
    const validDocx = buildMinimalDocxBuffer([
      'Chiến thắng Rạch Gầm – Xoài Mút (1785)',
      'Đêm 19 rạng sáng 20-1-1785, Nguyễn Huệ và nghĩa quân Tây Sơn đánh tan quân Xiêm trên sông Tiền.'
    ]);
    const matOk = await verifyPreCreationContent(
      {
        mode: 'from_material',
        materialKind: 'file',
        file: { name: 'rach-gam-1785.docx', size: validDocx.byteLength, arrayBuffer: async () => validDocx }
      },
      sources
    );
    expect(matOk.status).toBe('verified');

    // 5. from_material — wrong chronology year inside PDF -> REJECTED
    const wrongYearPdf = await buildMinimalPdfBuffer([
      'Chiến thắng Điện Biên Phủ năm 1962',
      'Quân đội nhân dân Việt Nam giành thắng lợi quyết định tại tập đoàn cứ điểm Điện Biên Phủ.'
    ]);
    const matBadYear = await verifyPreCreationContent(
      {
        mode: 'from_material',
        materialKind: 'file',
        file: { name: 'sai-nam.pdf', size: wrongYearPdf.byteLength, arrayBuffer: async () => wrongYearPdf }
      },
      sources
    );
    expect(matBadYear.status).toBe('rejected');
    if (matBadYear.status === 'rejected') {
      expect(matBadYear.reasonCode).toBe('CHRONOLOGY_CONFLICT');
      expect(matBadYear.popupMessage).toBe(PRE_CREATION_REJECT_POPUP_MESSAGE);
    }

    // 6. from_material — unreachable link -> REJECTED (fail-closed)
    const matBadLink = await verifyPreCreationContent(
      {
        mode: 'from_material',
        materialKind: 'link',
        url: 'https://example.org/unreachable-history-doc'
      },
      sources,
      {
        fetchImpl: (async () => {
          throw new TypeError('Network unreachable');
        }) as unknown as typeof fetch
      }
    );
    expect(matBadLink.status).toBe('rejected');
    if (matBadLink.status === 'rejected') {
      expect(matBadLink.reasonCode).toBe('UNVERIFIABLE_INPUT');
      expect(matBadLink.popupMessage).toBe(PRE_CREATION_REJECT_POPUP_MESSAGE);
    }

    // 7. from_brief — authentic Grade 9 history topic -> verified
    const briefOk = await verifyPreCreationContent(
      {
        mode: 'from_brief',
        topic: 'Cách mạng tháng Tám năm 1945',
        keyTakeaways: 'Tổng khởi nghĩa giành chính quyền; Chủ tịch Hồ Chí Minh đọc Tuyên ngôn Độc lập 2-9-1945'
      },
      sources
    );
    expect(briefOk.status).toBe('verified');

    // 8. from_brief — fabricated / unverified out-of-corpus topics -> REJECTED
    for (const fakeCase of [
      {
        topic: 'Đế chế vũ trụ Atlantis xâm chiếm Mặt Trăng',
        keyTakeaways: 'Phi thuyền cổ đại bay quanh sao Hỏa'
      },
      {
        topic: 'Biên niên sử vương quốc hư cấu xứ Mây Trắng',
        keyTakeaways: 'Lễ hội đèn lồng trên đỉnh đồi gió hú'
      }
    ]) {
      const briefFake = await verifyPreCreationContent(
        { mode: 'from_brief', ...fakeCase },
        sources
      );
      expect(briefFake.status).toBe('rejected');
      if (briefFake.status === 'rejected') {
        expect(briefFake.reasonCode).toBe('OUT_OF_APPROVED_CORPUS');
        expect(briefFake.popupMessage).toBe(PRE_CREATION_REJECT_POPUP_MESSAGE);
      }
    }

    // 9. from_brief — wrong province for Hoàng Sa -> REJECTED
    const briefWrongSov = await verifyPreCreationContent(
      {
        mode: 'from_brief',
        topic: 'Chủ quyền biển đảo Việt Nam',
        keyTakeaways: 'Quần đảo Hoàng Sa thuộc tỉnh Khánh Hòa'
      },
      sources
    );
    expect(briefWrongSov.status).toBe('rejected');
    if (briefWrongSov.status === 'rejected') {
      expect(briefWrongSov.reasonCode).toBe('SOVEREIGNTY_VIOLATION');
      expect(briefWrongSov.popupMessage).toBe(PRE_CREATION_REJECT_POPUP_MESSAGE);
    }
  });

  it('enforces UI guardrails in AutoDraftIntakeStep.tsx & edit.tsx: no free-text paste or .txt/.md, locked Create button, mandatory alertdialog exit popup, zero backdrop-blur & zero emojis', () => {
    // 1. Material mode strictly PDF/Word/Links — NO textarea paste box, NO .txt/.md
    expect(MATERIAL_FILE_ACCEPT).toContain('.pdf');
    expect(MATERIAL_FILE_ACCEPT).toContain('.docx');
    expect(MATERIAL_FILE_ACCEPT).toContain('.doc');
    expect(MATERIAL_FILE_ACCEPT).not.toMatch(/\.txt|\.md|text\/plain|text\/markdown/i);
    expect(intakeStepSrc).not.toContain('intake-material-text');
    expect(intakeStepSrc).not.toContain('Nội dung giáo án / tư liệu *');
    expect(intakeStepSrc).toContain(
      'Tải file PDF, Word (.docx, .doc) hoặc dán link tài liệu (YouTube / văn bản) để kiểm chứng và tạo bài giảng.'
    );
    expect(intakeStepSrc).toContain('Chọn tệp PDF / Word từ máy');
    expect(intakeStepSrc).toContain('Link YouTube');
    expect(intakeStepSrc).toContain('Link văn bản');

    // 2. Verification state machine & locked Create button + Enter-key submit guard
    expect(intakeStepSrc).toContain('Kiểm tra & Xác thực nội dung');
    expect(intakeStepSrc).toContain('Đang đối chiếu kho sử liệu được Nhà nước phê duyệt...');
    expect(intakeStepSrc).toContain('disabled={!isVerified || loadingSources}');
    expect(intakeStepSrc).toContain('resetVerification()');
    expect(intakeStepSrc).toContain("verificationState !== 'verified' || !verifiedResult");

    // 3. Full-screen blocking alertdialog popup with exact copy & exit callback wired in edit.tsx
    expect(intakeStepSrc).toContain('role="alertdialog"');
    expect(intakeStepSrc).toContain('aria-modal="true"');
    expect(intakeStepSrc).toContain('bg-[rgba(10,20,16,0.72)]');
    expect(intakeStepSrc).toContain('Đóng &amp; Thoát khỏi bài giảng');
    expect(intakeStepSrc).toContain("e.key === 'Escape'");
    expect(intakeStepSrc).toContain('clearAllDraftInputs()');
    expect(editRouteSrc).toContain('onExitOnReject={handleExitOnReject}');
    expect(editRouteSrc).toContain("navigate({ to: '/teacher', replace: true })");

    // 4. Zero backdrop-blur / backdrop-filter & zero emojis
    expect(intakeStepSrc).not.toMatch(/backdrop-blur|backdrop-filter/i);
    const emojiRx = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    expect(intakeStepSrc).not.toMatch(emojiRx);
    expect(intakeStepSrc).toContain('min-h-[44px]');
    expect(intakeStepSrc).toContain('overflow-x-clip');
  });
});
