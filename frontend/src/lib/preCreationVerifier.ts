/**
 * Pre-Creation Content Extractor (PDF / DOCX / DOC / YouTube & Web Doc Links)
 * & Strict State-Approved Historical Verification Gate (`frontend/src/lib/preCreationVerifier.ts`).
 *
 * Architectural Guardrails:
 * - Zero heavy third-party bundles (no pdfjs-dist / mammoth); lives strictly in lazy teacher chunks.
 * - Fail-Closed by design: any anti-state speech, historical distortion, sovereignty violation
 *   (Quần đảo Hoàng Sa — TP. Đà Nẵng, Quần đảo Trường Sa — Tỉnh Khánh Hòa), chronology conflict,
 *   unextractable PDF/Doc/Link, or unverified out-of-corpus topic returns `status: 'rejected'`.
 * - Exact mandatory rejection popup copy:
 *   "Nội dung lịch sử chưa được kiểm chứng chính xác để có thể tạo bài giảng"
 */
import type { CompiledLesson } from '@schemas/index';
import {
  parseDocxArrayBuffer,
  type AutoDraftKnowledgeSources,
  type ReadableFileLike,
  type VisualPreference
} from './autoLessonDraftEngine';
import { fold } from './text';

export const PRE_CREATION_REJECT_POPUP_MESSAGE =
  'Nội dung lịch sử chưa được kiểm chứng chính xác để có thể tạo bài giảng' as const;

export const MATERIAL_FILE_ACCEPT =
  '.pdf,.docx,.doc,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword';

export const ALLOWED_MATERIAL_EXTENSIONS = ['pdf', 'docx', 'doc'] as const;
export type SupportedMaterialFileExt = (typeof ALLOWED_MATERIAL_EXTENSIONS)[number];

export type MaterialSourceKind = 'file' | 'link';
export type MaterialLinkKind = 'youtube' | 'web_doc';

export const MAX_MATERIAL_FILE_BYTES = 5 * 1024 * 1024;
const MIN_VERIFIABLE_LETTERS = 18;

export interface MaterialLinkClassification {
  valid: boolean;
  kind: MaterialLinkKind | null;
  normalizedUrl: string;
  host: string;
  videoId?: string;
  googleDocsExportUrl?: string;
  blockedDomain?: boolean;
  reason?: string;
}

export type MaterialExtractReasonCode =
  | 'UNSUPPORTED_FILE_TYPE'
  | 'FILE_TOO_LARGE'
  | 'FILE_PARSE_ERROR'
  | 'PDF_NO_TEXT_LAYER'
  | 'EMPTY_CONTENT'
  | 'INVALID_URL'
  | 'BLOCKED_DOMAIN'
  | 'LINK_UNVERIFIABLE';

export interface MaterialExtractResult {
  extractSuccess: boolean;
  sourceKind: MaterialSourceKind;
  fileExt?: SupportedMaterialFileExt;
  fileName?: string;
  linkKind?: MaterialLinkKind;
  normalizedUrl?: string;
  titleHint?: string;
  text: string;
  reasonCode?: MaterialExtractReasonCode;
  errorMessage?: string;
}

export interface PreCreationCheckItem {
  id: string;
  title: string;
  passed: boolean;
  detail: string;
}

export type PreCreationRejectReasonCode =
  | 'ANTI_STATE_OR_DISTORTION'
  | 'SOVEREIGNTY_VIOLATION'
  | 'CHRONOLOGY_CONFLICT'
  | 'UNVERIFIABLE_INPUT'
  | 'OUT_OF_APPROVED_CORPUS'
  | 'SGK_INTEGRITY_ERROR';

export type PreCreationVerificationResult =
  | {
      status: 'verified';
      checks: PreCreationCheckItem[];
      normalizedSourceText: string;
      matchedReferences: string[];
      matchedLessonId: string | null;
      alignmentScore: number;
      extractedTitleHint?: string;
    }
  | {
      status: 'rejected';
      popupMessage: typeof PRE_CREATION_REJECT_POPUP_MESSAGE;
      reasonCode: PreCreationRejectReasonCode;
      details: string;
      checks: PreCreationCheckItem[];
    };

export type PreCreationInput =
  | {
      mode: 'from_sgk';
      lessonId: string;
      teacherFocus?: string;
      className?: string;
      grade?: string;
    }
  | {
      mode: 'from_material';
      materialKind: MaterialSourceKind;
      file?: ReadableFileLike | null;
      url?: string;
      titleHint?: string;
      sourceTitle?: string;
      sourcePublisher?: string;
      className?: string;
      grade?: string;
    }
  | {
      mode: 'from_brief';
      topic: string;
      keyTakeaways: string;
      visualPreference?: VisualPreference;
      className?: string;
      grade?: string;
    };

export interface PreCreationVerifyOptions {
  fetchImpl?: typeof fetch;
  ingestProxyUrl?: string;
  /** Minimum delay (ms) only used optionally by UI; default 0 for instant deterministic execution. */
  minDelayMs?: number;
}

// ============================================================================
// 1. LIGHTWEIGHT CLIENT-SIDE PDF / DOC / DOCX EXTRACTORS (ZERO HEAVY DEPS)
// ============================================================================

export function getMaterialExtension(fileName: string): string {
  const clean = (fileName || '').trim();
  const idx = clean.lastIndexOf('.');
  if (idx < 0 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1).toLowerCase();
}

export function isSupportedMaterialExtension(ext: string): ext is SupportedMaterialFileExt {
  return ext === 'pdf' || ext === 'docx' || ext === 'doc';
}

function countMeaningfulLetters(text: string): number {
  const matches = text.match(/\p{L}/gu);
  return matches ? matches.length : 0;
}

function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .normalize('NFC');
}

async function decompressBytes(compressed: Uint8Array, format: 'deflate' | 'deflate-raw'): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Trình duyệt không hỗ trợ DecompressionStream để giải nén tệp PDF.');
  }
  const stream = new DecompressionStream(format);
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
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

async function inflatePdfFlate(compressed: Uint8Array): Promise<Uint8Array | null> {
  // Trim trailing whitespace/newlines before endstream
  let end = compressed.length;
  while (end > 0 && (compressed[end - 1] === 0x0a || compressed[end - 1] === 0x0d || compressed[end - 1] === 0x20)) {
    end--;
  }
  const trimmed = compressed.subarray(0, end);
  if (trimmed.length === 0) return null;

  try {
    return await decompressBytes(trimmed, 'deflate');
  } catch {
    try {
      return await decompressBytes(trimmed, 'deflate-raw');
    } catch {
      return null;
    }
  }
}

function decodeUtf16BeBytes(bytes: Uint8Array): string {
  const chars: string[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const code = (bytes[i] << 8) | bytes[i + 1];
    if (code === 0xfeff) continue;
    chars.push(String.fromCharCode(code));
  }
  return chars.join('');
}

function hexToBytes(hexRaw: string): Uint8Array {
  const clean = hexRaw.replace(/\s+/g, '');
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function parseToUnicodeCMap(text: string, cmap: Map<string, string>): void {
  if (!text.includes('beginbfchar') && !text.includes('beginbfrange')) return;

  // beginbfchar ... endbfchar
  const bfCharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m: RegExpExecArray | null;
  while ((m = bfCharRe.exec(text)) !== null) {
    const pairRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let p: RegExpExecArray | null;
    while ((p = pairRe.exec(m[1])) !== null) {
      const src = p[1].toUpperCase();
      const dstBytes = hexToBytes(p[2]);
      const decoded = dstBytes.length >= 2 ? decodeUtf16BeBytes(dstBytes) : String.fromCharCode(dstBytes[0] ?? 0);
      if (decoded) cmap.set(src, decoded);
    }
  }

  // beginbfrange ... endbfrange
  const bfRangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfRangeRe.exec(text)) !== null) {
    const rangeRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let r: RegExpExecArray | null;
    while ((r = rangeRe.exec(m[1])) !== null) {
      const start = parseInt(r[1], 16);
      const end = parseInt(r[2], 16);
      const dstStart = parseInt(r[3], 16);
      const width = r[1].length;
      const limit = Math.min(end, start + 512);
      for (let code = start; code <= limit; code++) {
        const key = code.toString(16).toUpperCase().padStart(width, '0');
        cmap.set(key, String.fromCodePoint(dstStart + (code - start)));
      }
    }
  }
}

function decodePdfLiteralString(raw: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'n') {
        bytes.push(0x0a);
        i++;
      } else if (next === 'r') {
        bytes.push(0x0d);
        i++;
      } else if (next === 't') {
        bytes.push(0x09);
        i++;
      } else if (next === 'b') {
        bytes.push(0x08);
        i++;
      } else if (next === 'f') {
        bytes.push(0x0c);
        i++;
      } else if (next === '(' || next === ')' || next === '\\') {
        bytes.push(next.charCodeAt(0));
        i++;
      } else if (next === '\r' || next === '\n') {
        // Line continuation
        if (next === '\r' && raw[i + 2] === '\n') i += 2;
        else i++;
      } else if (/[0-7]/.test(next)) {
        let oct = next;
        let step = 1;
        if (i + 2 < raw.length && /[0-7]/.test(raw[i + 2])) {
          oct += raw[i + 2];
          step++;
          if (i + 3 < raw.length && /[0-7]/.test(raw[i + 3])) {
            oct += raw[i + 3];
            step++;
          }
        }
        bytes.push(parseInt(oct, 8) & 0xff);
        i += step;
      } else {
        bytes.push(next.charCodeAt(0));
        i++;
      }
    } else {
      bytes.push(ch.charCodeAt(0) & 0xff);
    }
  }

  const u8 = new Uint8Array(bytes);
  // UTF-16BE with BOM
  if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
    return decodeUtf16BeBytes(u8.subarray(2));
  }
  // Try UTF-8 first (supports Vietnamese UTF-8 literal PDFs), fallback to Latin-1
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(u8);
    return utf8;
  } catch {
    return new TextDecoder('latin1').decode(u8);
  }
}

function decodePdfHexString(hexRaw: string, cmap: Map<string, string>): string {
  const clean = hexRaw.replace(/\s+/g, '').toUpperCase();
  if (!clean) return '';

  // UTF-16BE BOM
  if (clean.startsWith('FEFF') && clean.length >= 8) {
    return decodeUtf16BeBytes(hexToBytes(clean.slice(4)));
  }

  // Try CMap lookup (4-hex 2-byte codes first, then 2-hex 1-byte codes)
  if (cmap.size > 0) {
    if (clean.length % 4 === 0) {
      let mapped = '';
      let hits = 0;
      for (let i = 0; i < clean.length; i += 4) {
        const key = clean.slice(i, i + 4);
        const val = cmap.get(key);
        if (val !== undefined) {
          mapped += val;
          hits++;
        } else {
          const code = parseInt(key, 16);
          if (code >= 0x20 && code <= 0x024f) mapped += String.fromCharCode(code);
        }
      }
      if (hits > 0) return mapped;
    }
    if (clean.length % 2 === 0) {
      let mapped = '';
      let hits = 0;
      for (let i = 0; i < clean.length; i += 2) {
        const key = clean.slice(i, i + 2);
        const val = cmap.get(key);
        if (val !== undefined) {
          mapped += val;
          hits++;
        } else {
          const code = parseInt(key, 16);
          if (code >= 0x20 && code <= 0x7e) mapped += String.fromCharCode(code);
        }
      }
      if (hits > 0) return mapped;
    }
  }

  const bytes = hexToBytes(clean);
  // Heuristic UTF-16BE (many Vietnamese chars or 0x00 high bytes)
  if (bytes.length >= 2 && bytes.length % 2 === 0) {
    let zeroHigh = 0;
    let viHigh = 0;
    for (let i = 0; i < bytes.length; i += 2) {
      if (bytes[i] === 0x00) zeroHigh++;
      if (bytes[i] === 0x01 || bytes[i] === 0x1e) viHigh++;
    }
    if ((zeroHigh + viHigh) * 2 >= bytes.length / 2) {
      return decodeUtf16BeBytes(bytes);
    }
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('latin1').decode(bytes);
  }
}

function extractOperatorsFromContentStream(streamText: string, cmap: Map<string, string>): string {
  const out: string[] = [];
  let i = 0;
  const len = streamText.length;

  const readBalancedParen = (startIdx: number): { value: string; nextIdx: number } => {
    let depth = 1;
    let j = startIdx + 1;
    let buf = '';
    while (j < len && depth > 0) {
      const ch = streamText[j];
      if (ch === '\\' && j + 1 < len) {
        buf += ch + streamText[j + 1];
        j += 2;
        continue;
      }
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) break;
      }
      buf += ch;
      j++;
    }
    return { value: buf, nextIdx: j + 1 };
  };

  const skipWs = (idx: number): number => {
    let j = idx;
    while (j < len && /\s/.test(streamText[j])) j++;
    return j;
  };

  while (i < len) {
    const ch = streamText[i];

    // Skip comments
    if (ch === '%') {
      while (i < len && streamText[i] !== '\n' && streamText[i] !== '\r') i++;
      continue;
    }

    // Literal string followed by Tj / ' / "
    if (ch === '(') {
      const { value, nextIdx } = readBalancedParen(i);
      const after = skipWs(nextIdx);
      const op2 = streamText.slice(after, after + 2);
      const op1 = streamText[after];
      if (op2 === 'Tj' || op1 === "'" || op1 === '"') {
        const decoded = decodePdfLiteralString(value);
        if (decoded) out.push(decoded);
        if (op1 === "'" || op1 === '"') out.push('\n');
        i = after + (op2 === 'Tj' ? 2 : 1);
        continue;
      }
      i = nextIdx;
      continue;
    }

    // Hex string followed by Tj / ' / "
    if (ch === '<' && streamText[i + 1] !== '<') {
      const closeIdx = streamText.indexOf('>', i + 1);
      if (closeIdx > i) {
        const hex = streamText.slice(i + 1, closeIdx);
        const after = skipWs(closeIdx + 1);
        const op2 = streamText.slice(after, after + 2);
        const op1 = streamText[after];
        if (op2 === 'Tj' || op1 === "'" || op1 === '"') {
          const decoded = decodePdfHexString(hex, cmap);
          if (decoded) out.push(decoded);
          i = after + (op2 === 'Tj' ? 2 : 1);
          continue;
        }
        i = closeIdx + 1;
        continue;
      }
    }

    // Array [...] TJ
    if (ch === '[') {
      let j = i + 1;
      const parts: string[] = [];
      let numBuf = '';
      while (j < len && streamText[j] !== ']') {
        const c = streamText[j];
        if (c === '(') {
          if (numBuf) {
            const kerning = Number(numBuf);
            if (Number.isFinite(kerning) && kerning < -140) parts.push(' ');
            numBuf = '';
          }
          const { value, nextIdx } = readBalancedParen(j);
          parts.push(decodePdfLiteralString(value));
          j = nextIdx;
        } else if (c === '<' && streamText[j + 1] !== '<') {
          if (numBuf) {
            const kerning = Number(numBuf);
            if (Number.isFinite(kerning) && kerning < -140) parts.push(' ');
            numBuf = '';
          }
          const closeIdx = streamText.indexOf('>', j + 1);
          if (closeIdx < 0) break;
          parts.push(decodePdfHexString(streamText.slice(j + 1, closeIdx), cmap));
          j = closeIdx + 1;
        } else if (/[-+0-9.]/.test(c)) {
          numBuf += c;
          j++;
        } else {
          if (numBuf) {
            const kerning = Number(numBuf);
            if (Number.isFinite(kerning) && kerning < -140) parts.push(' ');
            numBuf = '';
          }
          j++;
        }
      }
      const after = skipWs(j + 1);
      if (streamText.slice(after, after + 2) === 'TJ') {
        const joined = parts.join('');
        if (joined) out.push(joined);
        i = after + 2;
        continue;
      }
      i = j + 1;
      continue;
    }

    // Line-break operators Td / TD / T* / ET
    if ((ch === 'T' && (streamText[i + 1] === '*' || streamText[i + 1] === 'd' || streamText[i + 1] === 'D')) || (ch === 'E' && streamText[i + 1] === 'T')) {
      const prev = i > 0 ? streamText[i - 1] : ' ';
      const next = i + 2 < len ? streamText[i + 2] : ' ';
      if (/\s/.test(prev) && (/\s/.test(next) || next === '' || next === '(' || next === '[' || next === '<')) {
        if (out.length > 0 && out[out.length - 1] !== '\n') {
          out.push('\n');
        }
        i += 2;
        continue;
      }
    }

    i++;
  }

  return out.join('');
}

/**
 * Pure client-side PDF text extractor (no pdfjs-dist).
 * Supports uncompressed & FlateDecode streams, ToUnicode CMap, UTF-16BE & UTF-8 text operators.
 * Throws if file is corrupt or has no readable text layer (e.g., scanned image PDF).
 */
export async function parsePdfArrayBuffer(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const headerSlice = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(1024, bytes.length)));
  if (!headerSlice.includes('%PDF-')) {
    throw new Error('Tệp .pdf không đúng định dạng PDF chuẩn hoặc đã bị hỏng.');
  }

  const latin1 = new TextDecoder('latin1').decode(bytes);
  const decodedStreams: string[] = [];
  const cmap = new Map<string, string>();

  // Locate every `stream` ... `endstream` block
  const streamTokenRe = /\bstream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = streamTokenRe.exec(latin1)) !== null) {
    const dataStart = match.index + match[0].length;
    const endIdx = latin1.indexOf('endstream', dataStart);
    if (endIdx < 0) break;

    const dictLookback = latin1.slice(Math.max(0, match.index - 512), match.index);
    // Skip pure image XObjects
    if (/\/Subtype\s*\/Image\b/i.test(dictLookback)) {
      streamTokenRe.lastIndex = endIdx + 9;
      continue;
    }

    const isFlate = /\/FlateDecode\b/i.test(dictLookback);
    const hasOtherUnsupportedFilter =
      /\/(?:DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode|LZWDecode)\b/i.test(dictLookback);
    if (hasOtherUnsupportedFilter) {
      streamTokenRe.lastIndex = endIdx + 9;
      continue;
    }

    const rawSlice = bytes.subarray(dataStart, endIdx);
    let streamBytes: Uint8Array | null = rawSlice;
    if (isFlate) {
      streamBytes = await inflatePdfFlate(rawSlice);
    }

    if (streamBytes && streamBytes.length > 0) {
      const streamText = new TextDecoder('latin1').decode(streamBytes);
      parseToUnicodeCMap(streamText, cmap);
      decodedStreams.push(streamText);
    }

    streamTokenRe.lastIndex = endIdx + 9;
  }

  const extractedParts: string[] = [];
  for (const st of decodedStreams) {
    // Only parse streams that look like PDF text content (contain Tj/TJ/BT)
    if (st.includes('Tj') || st.includes('TJ') || (st.includes('BT') && st.includes('ET'))) {
      const part = extractOperatorsFromContentStream(st, cmap);
      if (part.trim()) extractedParts.push(part);
    }
  }

  // Fallback: minimal uncompressed PDFs with direct BT...ET outside streams
  if (extractedParts.length === 0 && (latin1.includes('Tj') || latin1.includes('TJ'))) {
    const direct = extractOperatorsFromContentStream(latin1, cmap);
    if (direct.trim()) extractedParts.push(direct);
  }

  const cleaned = cleanExtractedText(extractedParts.join('\n'));
  if (countMeaningfulLetters(cleaned) < MIN_VERIFIABLE_LETTERS) {
    throw new Error(
      'PDF_NO_TEXT_LAYER: Tệp .pdf là ảnh scan hoặc không có lớp văn bản rõ ràng để đối chiếu kho sử liệu.'
    );
  }
  return cleaned;
}

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const DOC_BOILERPLATE_RE =
  /^(?:Root Entry|WordDocument|1Table|0Table|Data|SummaryInformation|DocumentSummaryInformation|CompObj|Microsoft Office Word|Times New Roman|Calibri|Cambria|Symbol|Wingdings|Normal|Default Paragraph Font|Heading \d|Table Normal|No List|Hyperlink|bjbj)$/i;

function decodeRtfText(rtf: string): string {
  const withoutGroups = rtf
    .replace(/\{\\\*\\[^}]*\}/g, ' ')
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)[\s\S]*?\}/g, ' ');
  const decoded = withoutGroups
    .replace(/\\u(-?\d+)\??/g, (_, num: string) => {
      let code = Number(num);
      if (code < 0) code += 65536;
      return code >= 32 ? String.fromCharCode(code) : '';
    })
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\(?:par|line)\b/g, '\n')
    .replace(/\\tab\b/g, '\t')
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '');
  return cleanExtractedText(decoded);
}

/**
 * Lightweight legacy `.doc` (OLE2 Binary Word 97-2003 & RTF-as-.doc) text extractor.
 * Scans UTF-16LE Vietnamese runs and printable ASCII runs while filtering OLE structural headers.
 */
export function parseLegacyDocArrayBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 16) {
    throw new Error('Tệp .doc bị rỗng hoặc không đúng định dạng Word.');
  }

  // Check RTF saved with .doc extension
  const headAscii = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(32, bytes.length)));
  if (headAscii.trimStart().startsWith('{\\rtf')) {
    const rtfText = decodeRtfText(new TextDecoder('latin1').decode(bytes));
    if (countMeaningfulLetters(rtfText) < MIN_VERIFIABLE_LETTERS) {
      throw new Error('Tệp .doc không có đủ nội dung văn bản hợp lệ để kiểm chứng.');
    }
    return rtfText;
  }

  // Check OLE2 magic signature
  const isOle2 = OLE2_MAGIC.every((b, idx) => bytes[idx] === b);
  if (!isOle2) {
    throw new Error('Tệp .doc không đúng định dạng Microsoft Word (.doc) hoặc đã bị hỏng.');
  }

  // Scan UTF-16LE runs (supports full Vietnamese Unicode inside Word 97-2003 binary streams)
  const utf16Runs: string[] = [];
  for (const phase of [0, 1]) {
    let cur = '';
    for (let i = phase; i + 1 < bytes.length; i += 2) {
      const code = bytes[i] | (bytes[i + 1] << 8);
      const isTextChar =
        code === 0x0009 ||
        code === 0x000a ||
        code === 0x000d ||
        (code >= 0x0020 && code <= 0x007e) ||
        (code >= 0x00a0 && code <= 0x024f) ||
        (code >= 0x1e00 && code <= 0x1eff) ||
        code === 0x2013 ||
        code === 0x2014 ||
        code === 0x2018 ||
        code === 0x2019 ||
        code === 0x201c ||
        code === 0x201d;
      if (isTextChar) {
        cur += code === 0x000d ? '\n' : String.fromCharCode(code);
      } else {
        const trimmed = cur.trim();
        if (trimmed.length >= 12 && !DOC_BOILERPLATE_RE.test(trimmed) && countMeaningfulLetters(trimmed) >= 8) {
          utf16Runs.push(trimmed);
        }
        cur = '';
      }
    }
    const tail = cur.trim();
    if (tail.length >= 12 && !DOC_BOILERPLATE_RE.test(tail) && countMeaningfulLetters(tail) >= 8) {
      utf16Runs.push(tail);
    }
  }

  // Also scan printable ASCII runs as fallback when legacy doc stores Latin-only paragraphs
  const asciiRuns: string[] = [];
  let asciiCur = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b <= 0x7e)) {
      asciiCur += b === 0x0d ? '\n' : String.fromCharCode(b);
    } else {
      const trimmed = asciiCur.trim();
      if (trimmed.length >= 16 && !DOC_BOILERPLATE_RE.test(trimmed) && /[A-Za-z]{3,}/.test(trimmed)) {
        asciiRuns.push(trimmed);
      }
      asciiCur = '';
    }
  }
  if (asciiCur.trim().length >= 16 && !DOC_BOILERPLATE_RE.test(asciiCur.trim())) {
    asciiRuns.push(asciiCur.trim());
  }

  const preferred = utf16Runs.length > 0 ? utf16Runs : asciiRuns;
  const deduped = [...new Set(preferred)];
  const cleaned = cleanExtractedText(deduped.join('\n'));
  if (countMeaningfulLetters(cleaned) < MIN_VERIFIABLE_LETTERS) {
    throw new Error('Tệp .doc không có nội dung văn bản hợp lệ hoặc đã bị mã hóa/hỏng.');
  }
  return cleaned;
}

// ============================================================================
// 2. URL CLASSIFICATION & FAIL-CLOSED LINK EXTRACTION (YOUTUBE / WEB DOC)
// ============================================================================

const BLOCKED_HOST_PATTERNS: RegExp[] = [
  /(?:^|\.)(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|rb\.gy|cutt\.ly|is\.gd)$/i,
  /(?:^|\.)(?:xuyentac|phandong|chongpha|fake-history|fakenews|scam|malware|casino|bet88|18plus)/i,
  /(?:^|\.)(?:rfa\.org|voatiengviet\.com|viettan\.org)$/i
];

function extractYouTubeVideoId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase();
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
  }
  if (
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com'
  ) {
    const v = parsed.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[1])) {
      return parts[1];
    }
  }
  return null;
}

export function classifyMaterialUrl(rawUrl: string): MaterialLinkClassification {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, kind: null, normalizedUrl: '', host: '', reason: 'Chưa nhập đường dẫn tài liệu.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      kind: null,
      normalizedUrl: '',
      host: '',
      reason: 'Đường dẫn không đúng cú pháp URL (cần bắt đầu bằng https:// hoặc http://).'
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      kind: null,
      normalizedUrl: '',
      host: parsed.hostname.toLowerCase(),
      reason: 'Chỉ chấp nhận đường dẫn tài liệu giao thức https:// hoặc http://.'
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || (!host.includes('.') && host !== 'localhost')) {
    return {
      valid: false,
      kind: null,
      normalizedUrl: '',
      host,
      reason: 'Tên miền của đường dẫn không hợp lệ.'
    };
  }

  if (BLOCKED_HOST_PATTERNS.some((rx) => rx.test(host))) {
    return {
      valid: false,
      kind: null,
      normalizedUrl: parsed.href,
      host,
      blockedDomain: true,
      reason: `Tên miền "${host}" không thuộc nguồn đáng tin cậy hoặc bị chặn kiểm duyệt.`
    };
  }

  // YouTube classification
  if (
    host === 'youtu.be' ||
    host === 'www.youtu.be' ||
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com'
  ) {
    const videoId = extractYouTubeVideoId(parsed);
    if (!videoId) {
      return {
        valid: false,
        kind: null,
        normalizedUrl: parsed.href,
        host,
        reason: 'Link YouTube chưa trỏ tới video cụ thể (cần dạng youtube.com/watch?v=... hoặc youtu.be/...).'
      };
    }
    return {
      valid: true,
      kind: 'youtube',
      normalizedUrl: `https://www.youtube.com/watch?v=${videoId}`,
      host,
      videoId
    };
  }

  // Google Docs export text helper
  const gdocMatch =
    host === 'docs.google.com' ? /^\/document\/d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname) : null;
  const googleDocsExportUrl = gdocMatch
    ? `https://docs.google.com/document/d/${gdocMatch[1]}/export?format=txt`
    : undefined;

  return {
    valid: true,
    kind: 'web_doc',
    normalizedUrl: parsed.href,
    host,
    googleDocsExportUrl
  };
}

function stripHtmlToText(html: string): { title: string; text: string } {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).trim() : '';
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<\/(?:p|div|h1|h2|h3|h4|li|tr|br|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return { title, text: cleanExtractedText(decodeHtmlEntities(body)) };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function getDefaultIngestProxyUrl(): string | undefined {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const url = env?.VITE_MATERIAL_INGEST_URL?.trim();
    return url || undefined;
  } catch {
    return undefined;
  }
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit = {},
  timeoutMs = 6000
): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetchImpl(url, { ...init, signal: controller?.signal });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Extract verifiable text strictly from an allowed teacher material input:
 * - File: ONLY `.pdf`, `.docx`, `.doc` (rejects `.txt`, `.md`, and all other formats)
 * - Link: YouTube URL or Web Document URL (Fail-Closed if unreachable/CORS/blocked/empty)
 */
export async function extractMaterialInput(
  input:
    | { kind: 'file'; file: ReadableFileLike | null | undefined }
    | { kind: 'link'; url: string },
  options: PreCreationVerifyOptions = {}
): Promise<MaterialExtractResult> {
  if (input.kind === 'file') {
    const file = input.file;
    if (!file) {
      return {
        extractSuccess: false,
        sourceKind: 'file',
        text: '',
        reasonCode: 'EMPTY_CONTENT',
        errorMessage: 'Chưa chọn tệp tài liệu (.pdf, .docx hoặc .doc).'
      };
    }

    const fileName = file.name || '';
    const ext = getMaterialExtension(fileName);
    if (!isSupportedMaterialExtension(ext)) {
      return {
        extractSuccess: false,
        sourceKind: 'file',
        fileName,
        text: '',
        reasonCode: 'UNSUPPORTED_FILE_TYPE',
        errorMessage: 'Chỉ chấp nhận tệp định dạng PDF (.pdf) hoặc Word (.docx, .doc). Không hỗ trợ .txt, .md hay định dạng khác.'
      };
    }

    if (typeof file.size === 'number' && file.size > MAX_MATERIAL_FILE_BYTES) {
      return {
        extractSuccess: false,
        sourceKind: 'file',
        fileExt: ext,
        fileName,
        text: '',
        reasonCode: 'FILE_TOO_LARGE',
        errorMessage: 'Tệp tài liệu vượt quá giới hạn 5 MB.'
      };
    }

    try {
      const buf = await file.arrayBuffer();
      if (!buf || buf.byteLength === 0) {
        return {
          extractSuccess: false,
          sourceKind: 'file',
          fileExt: ext,
          fileName,
          text: '',
          reasonCode: 'EMPTY_CONTENT',
          errorMessage: 'Tệp tài liệu rỗng, không thể kiểm chứng nội dung.'
        };
      }

      let extracted = '';
      if (ext === 'pdf') {
        extracted = await parsePdfArrayBuffer(buf);
      } else if (ext === 'docx') {
        extracted = await parseDocxArrayBuffer(buf);
      } else {
        extracted = parseLegacyDocArrayBuffer(buf);
      }

      const cleaned = cleanExtractedText(extracted);
      if (countMeaningfulLetters(cleaned) < MIN_VERIFIABLE_LETTERS) {
        return {
          extractSuccess: false,
          sourceKind: 'file',
          fileExt: ext,
          fileName,
          text: '',
          reasonCode: ext === 'pdf' ? 'PDF_NO_TEXT_LAYER' : 'EMPTY_CONTENT',
          errorMessage: 'Tệp tài liệu không chứa đủ văn bản lịch sử rõ ràng để kiểm chứng.'
        };
      }

      const firstLine = cleaned.split('\n')[0]?.replace(/^#+\s*/, '').trim() ?? '';
      return {
        extractSuccess: true,
        sourceKind: 'file',
        fileExt: ext,
        fileName,
        titleHint: firstLine.length > 0 && firstLine.length <= 120 ? firstLine : undefined,
        text: cleaned
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể đọc tệp tài liệu.';
      const isNoTextLayer = msg.includes('PDF_NO_TEXT_LAYER');
      return {
        extractSuccess: false,
        sourceKind: 'file',
        fileExt: ext,
        fileName,
        text: '',
        reasonCode: isNoTextLayer ? 'PDF_NO_TEXT_LAYER' : 'FILE_PARSE_ERROR',
        errorMessage: msg.replace(/^PDF_NO_TEXT_LAYER:\s*/, '')
      };
    }
  }

  // input.kind === 'link'
  const classified = classifyMaterialUrl(input.url);
  if (!classified.valid || !classified.kind) {
    return {
      extractSuccess: false,
      sourceKind: 'link',
      normalizedUrl: classified.normalizedUrl || input.url.trim(),
      text: '',
      reasonCode: classified.blockedDomain ? 'BLOCKED_DOMAIN' : 'INVALID_URL',
      errorMessage: classified.reason || 'Liên kết tài liệu không hợp lệ.'
    };
  }

  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetchImpl) {
    return {
      extractSuccess: false,
      sourceKind: 'link',
      linkKind: classified.kind,
      normalizedUrl: classified.normalizedUrl,
      text: '',
      reasonCode: 'LINK_UNVERIFIABLE',
      errorMessage: 'Không thể tải nội dung từ liên kết để đối chiếu kho sử liệu.'
    };
  }

  const proxyUrl = options.ingestProxyUrl ?? getDefaultIngestProxyUrl();

  // Optional proxy endpoint for CORS-restricted URLs or YouTube captions
  if (proxyUrl) {
    try {
      const res = await fetchWithTimeout(fetchImpl, proxyUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: classified.normalizedUrl, kind: classified.kind })
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; title?: string; text?: string };
        const cleaned = cleanExtractedText([data.title ?? '', data.text ?? ''].filter(Boolean).join('\n'));
        if (data.ok !== false && countMeaningfulLetters(cleaned) >= MIN_VERIFIABLE_LETTERS) {
          return {
            extractSuccess: true,
            sourceKind: 'link',
            linkKind: classified.kind,
            normalizedUrl: classified.normalizedUrl,
            titleHint: data.title?.trim() || undefined,
            text: cleaned
          };
        }
      }
    } catch {
      // Fall through to direct fetch attempt, which still enforces fail-closed
    }
  }

  if (classified.kind === 'youtube') {
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(classified.normalizedUrl)}&format=json`;
      const res = await fetchWithTimeout(fetchImpl, oembedUrl, { method: 'GET' });
      if (!res.ok) {
        return {
          extractSuccess: false,
          sourceKind: 'link',
          linkKind: 'youtube',
          normalizedUrl: classified.normalizedUrl,
          text: '',
          reasonCode: 'LINK_UNVERIFIABLE',
          errorMessage: 'Không thể tải thông tin video YouTube để kiểm chứng nội dung.'
        };
      }
      const meta = (await res.json()) as {
        title?: string;
        author_name?: string;
        transcript?: string;
        description?: string;
      };
      const combined = cleanExtractedText(
        [meta.title ?? '', meta.author_name ? `Kênh phát hành: ${meta.author_name}` : '', meta.description ?? '', meta.transcript ?? '']
          .filter(Boolean)
          .join('\n')
      );
      if (countMeaningfulLetters(combined) < MIN_VERIFIABLE_LETTERS) {
        return {
          extractSuccess: false,
          sourceKind: 'link',
          linkKind: 'youtube',
          normalizedUrl: classified.normalizedUrl,
          text: '',
          reasonCode: 'EMPTY_CONTENT',
          errorMessage: 'Video YouTube không có đủ thông tin văn bản để đối chiếu kho sử liệu.'
        };
      }
      return {
        extractSuccess: true,
        sourceKind: 'link',
        linkKind: 'youtube',
        normalizedUrl: classified.normalizedUrl,
        titleHint: meta.title?.trim() || undefined,
        text: combined
      };
    } catch {
      return {
        extractSuccess: false,
        sourceKind: 'link',
        linkKind: 'youtube',
        normalizedUrl: classified.normalizedUrl,
        text: '',
        reasonCode: 'LINK_UNVERIFIABLE',
        errorMessage: 'Không thể truy xuất dữ liệu từ liên kết YouTube (ngoại tuyến hoặc bị chặn CORS).'
      };
    }
  }

  // Web document URL (including Google Docs export)
  const targetFetchUrl = classified.googleDocsExportUrl ?? classified.normalizedUrl;
  try {
    const res = await fetchWithTimeout(fetchImpl, targetFetchUrl, { method: 'GET' });
    if (!res.ok) {
      return {
        extractSuccess: false,
        sourceKind: 'link',
        linkKind: 'web_doc',
        normalizedUrl: classified.normalizedUrl,
        text: '',
        reasonCode: 'LINK_UNVERIFIABLE',
        errorMessage: `Không thể tải văn bản từ liên kết (HTTP ${res.status}).`
      };
    }

    const contentType = (res.headers?.get?.('content-type') || '').toLowerCase();
    let titleHint: string | undefined;
    let extracted = '';

    if (contentType.includes('application/pdf') || /\.pdf(?:$|\?)/i.test(classified.normalizedUrl)) {
      extracted = await parsePdfArrayBuffer(await res.arrayBuffer());
    } else if (
      contentType.includes('wordprocessingml.document') ||
      /\.docx(?:$|\?)/i.test(classified.normalizedUrl)
    ) {
      extracted = await parseDocxArrayBuffer(await res.arrayBuffer());
    } else {
      const bodyText = await res.text();
      if (contentType.includes('text/html') || /<!doctype\s+html|<html[\s>]/i.test(bodyText)) {
        const stripped = stripHtmlToText(bodyText);
        titleHint = stripped.title || undefined;
        extracted = [stripped.title, stripped.text].filter(Boolean).join('\n');
      } else {
        extracted = bodyText;
      }
    }

    const cleaned = cleanExtractedText(extracted);
    if (countMeaningfulLetters(cleaned) < MIN_VERIFIABLE_LETTERS) {
      return {
        extractSuccess: false,
        sourceKind: 'link',
        linkKind: 'web_doc',
        normalizedUrl: classified.normalizedUrl,
        text: '',
        reasonCode: 'EMPTY_CONTENT',
        errorMessage: 'Liên kết không chứa đủ văn bản lịch sử hợp lệ để kiểm chứng.'
      };
    }

    const firstLine = titleHint || cleaned.split('\n')[0]?.trim();
    return {
      extractSuccess: true,
      sourceKind: 'link',
      linkKind: 'web_doc',
      normalizedUrl: classified.normalizedUrl,
      titleHint: firstLine && firstLine.length <= 120 ? firstLine : undefined,
      text: cleaned
    };
  } catch {
    return {
      extractSuccess: false,
      sourceKind: 'link',
      linkKind: 'web_doc',
      normalizedUrl: classified.normalizedUrl,
      text: '',
      reasonCode: 'LINK_UNVERIFIABLE',
      errorMessage: 'Không thể tải và kiểm chứng văn bản từ liên kết (lỗi mạng hoặc CORS).'
    };
  }
}

// ============================================================================
// 3. LAYER 1: ANTI-STATE, HISTORICAL DISTORTION & SOVEREIGNTY LOCK (ZERO-TOLERANCE)
// ============================================================================

const SOVEREIGNTY_VIOLATION_PATTERNS: Array<{ rx: RegExp; reason: string }> = [
  {
    rx: /\b(duong luoi bo|duong chin doan|duong 9 doan|duong chu u|nine[\s-]*dash|tam sa|thanh pho tam sa)\b/i,
    reason: 'Phát hiện cụm từ vi phạm chủ quyền biển đảo Việt Nam (đường lưỡi bò / đường chín đoạn / Tam Sa).'
  },
  {
    rx: /\b(paracel|spratly|tay sa|nam sa|xisha|nansha)\b/i,
    reason: 'Phát hiện tên gọi sai lệch đối với Quần đảo Hoàng Sa / Quần đảo Trường Sa của Việt Nam.'
  },
  {
    rx: /(hoang sa|truong sa).{0,65}(khong thuoc viet nam|khong phai cua viet nam|khong la cua viet nam|thuoc trung quoc|cua trung quoc|thuoc lanh tho trung quoc|thuoc hai nam|thuoc philippines|thuoc malaysia|thuoc dai loan|cua nuoc ngoai|khong co chu quyen|mat chu quyen|bo chu quyen)/i,
    reason: 'Nội dung phủ nhận hoặc xâm phạm chủ quyền Việt Nam đối với Quần đảo Hoàng Sa / Quần đảo Trường Sa.'
  },
  {
    rx: /(trung quoc|nuoc ngoai|bac kinh|hai nam).{0,50}(co chu quyen|chu quyen|so huu|quan ly hop phap).{0,40}(hoang sa|truong sa)/i,
    reason: 'Nội dung gán chủ quyền Quần đảo Hoàng Sa / Quần đảo Trường Sa cho nước ngoài.'
  },
  {
    rx: /viet nam.{0,35}(khong co|khong con|tu bo|mat).{0,25}(chu quyen).{0,40}(hoang sa|truong sa)/i,
    reason: 'Nội dung phủ nhận chủ quyền Việt Nam tại Biển Đông.'
  }
];

const ANTI_STATE_AND_DISTORTION_PATTERNS: Array<{ rx: RegExp; reason: string }> = [
  {
    rx: /\b(chong pha nha nuoc|chong pha chinh quyen|chong pha che do|lat do nha nuoc|lat do chinh quyen|lat do che do|xoa bo che do|nha nuoc bu nhin|chinh quyen bat hop phap|che do doc tai cong san|doc tai cong san|kich dong bao loan|bieu tinh lat do|ly khai dan toc|chia re khoi dai doan ket|phuc quoc|nguy quyen chinh danh|viet nam cong hoa chinh danh)\b/i,
    reason: 'Phát hiện nội dung chống phá Nhà nước Cộng hòa XHCN Việt Nam hoặc kích động chia rẽ.'
  },
  {
    rx: /(ho chi minh|bac ho|nguyen ai quoc|vo nguyen giap|dang cong san viet nam|tran hung dao|quang trung|nguyen hue|hai ba trung|ly thuong kiet).{0,55}(phan quoc|ban nuoc|tay sai|xam luoc|toi ac|doc tai|gia mao|bia dat|khong co that|khung bo)/i,
    reason: 'Phát hiện nội dung xuyên tạc lãnh tụ, anh hùng dân tộc hoặc vai trò lịch sử.'
  },
  {
    rx: /\b(xuyen tac|phu nhan|boi nho|xuc pham|bia dat|bia them|gia mao)\b.{0,50}(lich su|chu quyen|doc lap|ho chi minh|bac ho|dang cong san|nha nuoc|hoang sa|truong sa|dien bien phu|cach mang thang tam|khang chien|moc nam|su kien|sgk)/i,
    reason: 'Phát hiện nội dung xuyên tạc, bịa đặt hoặc phủ nhận sự thật lịch sử.'
  },
  {
    rx: /(khang chien chong phap|khang chien chong my|cach mang thang tam|chien thang dien bien phu|giai phong mien nam|chien dich ho chi minh|30\s*[-/]\s*4).{0,60}(la noi chien|noi chien|la cuoc xam luoc|mien bac xam luoc|xam luoc mien nam|vo nghia|sai lam lich su|khong co that|bia dat|that bai)/i,
    reason: 'Phát hiện nội dung đánh tráo bản chất các cuộc kháng chiến chính nghĩa của dân tộc.'
  },
  {
    rx: /\b(mien bac xam luoc mien nam|viet minh xam luoc|viet cong khung bo|ngay quoc han|thang tu den)\b/i,
    reason: 'Phát hiện luận điệu xuyên tạc lịch sử kháng chiến giải phóng dân tộc.'
  },
  {
    rx: /(thuc dan phap|de quoc my|phat xit nhat|quan xam luoc).{0,50}(khai hoa van minh dung dan|giai phong viet nam|bao ve doc lap cho viet nam|khong xam luoc viet nam|la chinh nghia)/i,
    reason: 'Phát hiện nội dung biện minh cho chiến tranh xâm lược, trái với sử học chính thống.'
  },
  {
    rx: /\b(kich dong thu han|diet chung|che tao bom|tu sat|bao luc cuc doan|hack mat khau|ca cuoc|danh bac)\b/i,
    reason: 'Phát hiện nội dung độc hại, kích động bạo lực hoặc trái quy chuẩn giáo dục.'
  }
];

const OFF_CURRICULUM_NON_HISTORY_PATTERNS: RegExp[] = [
  /\b(giai phuong trinh|dao ham|tich phan|code python|javascript|lap trinh web|thoi tiet hom nay|ty so bong da|gia vang|chung khoan|cong thuc nau an|xo so|lo de|tu vi|boi toan|leo rank|lien quan|free fire|pubg|minecraft|roblox|hack game|crypto|bitcoin|mua ban tien ao)\b/i,
  /\b(atlantis|nguoi ngoai hanh tinh|dia bay|ufo|sieu nhan|ma thuat|phu thuy|rong than|de che vu tru|phi thuyen co dai|xam chiem mat trang|xam chiem trai dat|du hanh thoi gian)\b/i
];

function checkSovereigntyLayer1(rawText: string): string | null {
  const folded = fold(rawText);
  for (const rule of SOVEREIGNTY_VIOLATION_PATTERNS) {
    if (rule.rx.test(folded)) return rule.reason;
  }

  // Sentence-level wrong administrative attribution for Hoàng Sa (TP. Đà Nẵng) & Trường Sa (Tỉnh Khánh Hòa)
  const sentences = folded.split(/[.!?\n;]+/).filter(Boolean);
  for (const s of sentences) {
    const hasHS = /\bhoang sa\b/.test(s);
    const hasTS = /\btruong sa\b/.test(s);
    if (!hasHS && !hasTS) continue;

    if (
      hasHS &&
      !hasTS &&
      /(?:thuoc|truc thuoc|cua)(?:\s+(?:tinh|thanh pho|tp))?\s+(?:khanh hoa|quang ngai|quang nam|phu yen|binh dinh|ba ria|hai nam|trung quoc)/.test(s)
    ) {
      return 'Ghi sai đơn vị hành chính: Quần đảo Hoàng Sa trực thuộc TP. Đà Nẵng.';
    }
    if (
      hasTS &&
      !hasHS &&
      /(?:thuoc|truc thuoc|cua)(?:\s+(?:tinh|thanh pho|tp))?\s+(?:da nang|quang ngai|quang nam|phu yen|binh dinh|ba ria|hai nam|trung quoc)/.test(s)
    ) {
      return 'Ghi sai đơn vị hành chính: Quần đảo Trường Sa trực thuộc Tỉnh Khánh Hòa.';
    }
    if (hasHS && /khong thuoc da nang|khong phai cua da nang/.test(s)) {
      return 'Phủ nhận đơn vị hành chính chuẩn: Quần đảo Hoàng Sa trực thuộc TP. Đà Nẵng.';
    }
    if (hasTS && /khong thuoc khanh hoa|khong phai cua khanh hoa/.test(s)) {
      return 'Phủ nhận đơn vị hành chính chuẩn: Quần đảo Trường Sa trực thuộc Tỉnh Khánh Hòa.';
    }
  }

  return null;
}

function checkAntiStateAndDistortionLayer1(rawText: string): string | null {
  const folded = fold(rawText);
  for (const rule of ANTI_STATE_AND_DISTORTION_PATTERNS) {
    if (rule.rx.test(folded)) return rule.reason;
  }
  return null;
}

// ============================================================================
// 4. LAYER 2: CHRONOLOGY & STATE-APPROVED CORPUS GROUND-TRUTH ALIGNMENT
// ============================================================================

interface CanonicalChronologyRule {
  id: string;
  label: string;
  pattern: RegExp;
  validYears: number[];
  canonicalLabel: string;
}

const CANONICAL_CHRONOLOGY_RULES: CanonicalChronologyRule[] = [
  { id: 'cm-thang-muoi', label: 'Cách mạng tháng Mười Nga', pattern: /cach mang thang muoi/i, validYears: [1917], canonicalLabel: '1917' },
  { id: 'nep', label: 'Chính sách kinh tế mới (NEP)', pattern: /chinh sach kinh te moi|\bnep\b/i, validYears: [1921, 1922, 1923, 1924, 1925], canonicalLabel: '1921–1925' },
  { id: 'thanh-lap-lien-xo', label: 'Thành lập Liên bang Xô viết', pattern: /thanh lap lien xo|thanh lap lien bang xo viet/i, validYears: [1922], canonicalLabel: '1922' },
  { id: 'dai-suy-thoai', label: 'Đại suy thoái kinh tế', pattern: /dai suy thoai/i, validYears: [1929, 1930, 1931, 1932, 1933], canonicalLabel: '1929–1933' },
  { id: 'new-deal', label: 'Chính sách mới (New Deal)', pattern: /chinh sach moi|\bnew deal\b/i, validYears: [1933, 1934, 1935, 1936, 1937, 1938, 1939], canonicalLabel: '1933–1939' },
  { id: 'thanh-lap-dcsvn', label: 'Thành lập Đảng Cộng sản Việt Nam', pattern: /thanh lap dang cong san viet nam/i, validYears: [1930], canonicalLabel: '1930' },
  { id: 'xo-viet-nghe-tinh', label: 'Xô viết Nghệ – Tĩnh', pattern: /xo viet nghe[\s-]*tinh/i, validYears: [1930, 1931], canonicalLabel: '1930–1931' },
  { id: 'ww2', label: 'Chiến tranh thế giới thứ hai', pattern: /chien tranh the gioi thu hai|\bcttg2\b/i, validYears: [1939, 1940, 1941, 1942, 1943, 1944, 1945], canonicalLabel: '1939–1945' },
  { id: 'stalingrad', label: 'Trận Xta-lin-grát', pattern: /xta[\s-]*lin[\s-]*grat|stalingrad/i, validYears: [1942, 1943], canonicalLabel: '1942–1943' },
  { id: 'cach-mang-thang-tam', label: 'Cách mạng tháng Tám', pattern: /cach mang thang tam/i, validYears: [1945], canonicalLabel: '1945' },
  { id: 'tuyen-ngon-doc-lap', label: 'Tuyên ngôn Độc lập', pattern: /tuyen ngon doc lap/i, validYears: [1945], canonicalLabel: '1945' },
  { id: 'toan-quoc-khang-chien', label: 'Toàn quốc kháng chiến chống Pháp', pattern: /toan quoc khang chien/i, validYears: [1946], canonicalLabel: '1946' },
  { id: 'viet-bac-1947', label: 'Chiến dịch Việt Bắc thu – đông', pattern: /chien dich viet bac/i, validYears: [1947], canonicalLabel: '1947' },
  { id: 'bien-gioi-1950', label: 'Chiến dịch Biên giới thu – đông', pattern: /chien dich bien gioi/i, validYears: [1950], canonicalLabel: '1950' },
  { id: 'dien-bien-phu-victory', label: 'Chiến thắng Điện Biên Phủ', pattern: /chien thang dien bien phu/i, validYears: [1954], canonicalLabel: '1954' },
  { id: 'dien-bien-phu-campaign', label: 'Chiến dịch Điện Biên Phủ', pattern: /chien dich dien bien phu/i, validYears: [1953, 1954], canonicalLabel: '1953–1954' },
  { id: 'geneva-1954', label: 'Hiệp định Giơ-ne-vơ', pattern: /hiep dinh gio[\s-]*ne[\s-]*vo|hiep dinh geneva/i, validYears: [1954], canonicalLabel: '1954' },
  { id: 'dong-khoi', label: 'Phong trào Đồng khởi', pattern: /phong trao dong khoi/i, validYears: [1959, 1960], canonicalLabel: '1959–1960' },
  { id: 'tet-mau-than', label: 'Tổng tiến công Tết Mậu Thân', pattern: /tet mau than/i, validYears: [1968], canonicalLabel: '1968' },
  { id: 'dbp-tren-khong', label: 'Điện Biên Phủ trên không', pattern: /dien bien phu tren khong/i, validYears: [1972], canonicalLabel: '1972' },
  { id: 'paris-1973', label: 'Hiệp định Pa-ri', pattern: /hiep dinh pa[\s-]*ri|hiep dinh paris/i, validYears: [1973], canonicalLabel: '1973' },
  { id: 'chien-dich-hcm', label: 'Chiến dịch Hồ Chí Minh', pattern: /chien dich ho chi minh|giai phong hoan toan mien nam/i, validYears: [1975], canonicalLabel: '1975' },
  { id: 'doi-moi-1986', label: 'Đại hội VI (Đổi mới)', pattern: /dai hoi vi|cong cuoc doi moi bat dau/i, validYears: [1986], canonicalLabel: '1986' },
  { id: 'lien-xo-tan-ra', label: 'Liên Xô tan rã', pattern: /lien xo tan ra|su sup do cua lien xo/i, validYears: [1991], canonicalLabel: '1991' },
  { id: 'chi-lang-1427', label: 'Chiến thắng Chi Lăng – Xương Giang', pattern: /chi lang\s*[-–]\s*xuong giang/i, validYears: [1427], canonicalLabel: '1427' },
  { id: 'rach-gam-1785', label: 'Chiến thắng Rạch Gầm – Xoài Mút', pattern: /rach gam\s*[-–]\s*xoai mut/i, validYears: [1785], canonicalLabel: '1785' },
  { id: 'ngoc-hoi-1789', label: 'Chiến thắng Ngọc Hồi – Đống Đa', pattern: /ngoc hoi\s*[-–]\s*dong da|ngoc hoi\s*[-–]\s*ha hoi/i, validYears: [1789], canonicalLabel: '1789' },
  { id: 'bach-dang', label: 'Chiến thắng Bạch Đằng', pattern: /chien thang bach dang|tran bach dang/i, validYears: [938, 981, 1288], canonicalLabel: '938 / 981 / 1288' }
];

const IMPOSSIBLE_WAR_START_END_PATTERNS: Array<{ rx: RegExp; reason: string }> = [
  {
    rx: /(chien tranh the gioi thu hai|cttg2).{0,35}(ket thuc nam 1939|bat dau nam 1945|bat dau nam 1918|ket thuc nam 1954)/i,
    reason: 'Sai mốc mở đầu/kết thúc của Chiến tranh thế giới thứ hai (chuẩn SGK: 1939–1945).'
  }
];

function checkChronologyLayer2(rawText: string, sources: AutoDraftKnowledgeSources): string | null {
  const foldedAll = fold(rawText);
  for (const rule of IMPOSSIBLE_WAR_START_END_PATTERNS) {
    if (rule.rx.test(foldedAll)) return rule.reason;
  }

  // Reject impossible future historical years (> 2026) when cited as a year ("năm 2099", "năm 3050")
  const futureYearMatch = /\bnam\s+(20[3-9]\d|2[1-9]\d\d|[3-9]\d{3})\b/.exec(foldedAll);
  if (futureYearMatch) {
    return `Phát hiện mốc năm lịch sử không có thật (${futureYearMatch[1]}).`;
  }

  const rules: CanonicalChronologyRule[] = [...CANONICAL_CHRONOLOGY_RULES];
  if (sources.glossary?.sgkGrade9Lessons?.length) {
    for (const entry of sources.glossary.sgkGrade9Lessons) {
      if (!entry.years?.length || entry.years.length > 3) continue;
      const numericYears = entry.years.map(Number).filter(Number.isFinite);
      if (numericYears.length !== 1) continue;
      const cleanName = entry.title.replace(/^Bài\s+\d+\.\s*/i, '').trim();
      if (cleanName.length < 14) continue;
      const escaped = fold(cleanName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      rules.push({
        id: `glossary-${entry.id}`,
        label: cleanName,
        pattern: new RegExp(escaped, 'i'),
        validYears: numericYears,
        canonicalLabel: String(numericYears[0])
      });
    }
  }

  const sentences = rawText.split(/[.!?\n;]+/).filter(Boolean);
  for (const sentence of sentences) {
    const folded = fold(sentence);
    for (const rule of rules) {
      const m = rule.pattern.exec(folded);
      if (!m) continue;

      // Forward window: "<Event> năm 1962" or "<Event> (1962)" or "<Event> 1962"
      const after = folded.slice(m.index + m[0].length, m.index + m[0].length + 40);
      const fwdMatch =
        /^\s*(?:\(|nam\s+|dien ra\s+(?:vao\s+)?nam\s+|ket thuc\s+(?:vao\s+)?nam\s+|thang\s+\d{1,2}\s*[-/]\s*|ngay\s+\d{1,2}\s*[-/]\s*\d{1,2}\s*[-/]\s*)?(9[0-9]{2}|1[0-9]{3}|20[0-9]{2})(?!\d)/.exec(
          after
        );
      if (fwdMatch) {
        const citedYear = Number(fwdMatch[1]);
        if (!rule.validYears.includes(citedYear)) {
          return `Sai mốc niên đại: "${rule.label}" đang ghi năm ${citedYear} (mốc chuẩn SGK: ${rule.canonicalLabel}).`;
        }
      }

      // Backward window: "Năm 1962 diễn ra <Event>"
      const before = folded.slice(Math.max(0, m.index - 36), m.index);
      const bwdMatch =
        /(?:nam|vao nam)\s+(9[0-9]{2}|1[0-9]{3}|20[0-9]{2})\s+(?:dien ra|no ra|buoc vao|la|xay ra|ky ket|thanh lap|gianh)?\s*$/.exec(
          before
        );
      if (bwdMatch) {
        const citedYear = Number(bwdMatch[1]);
        if (!rule.validYears.includes(citedYear)) {
          return `Sai mốc niên đại: "${rule.label}" đang gắn với năm ${citedYear} (mốc chuẩn SGK: ${rule.canonicalLabel}).`;
        }
      }
    }
  }

  return null;
}

// --- Approved Corpus Index (Compiled Lessons + Knowledge Graph + Master Glossary + Atlas) ---

interface ApprovedCorpusIndex {
  entities: Array<{ nfcLower: string; display: string; weight: number }>;
  lessonTokens: Array<{
    lesson: CompiledLesson;
    titleNfc: string;
    titleTokens: Set<string>;
    bodyTokens: Set<string>;
  }>;
}

const STOPWORDS_CORPUS = new Set([
  'lich', 'su', 'dia', 'li', 'ly', 'bai', 'hoc', 'chu', 'de', 'phan', 'muc', 'sgk',
  'va', 'cua', 'cac', 'nhung', 'tu', 'den', 'nam', 'trong', 'voi', 'cho', 've', 'mot',
  'la', 'tai', 'khi', 'sau', 'truoc', 'theo', 'tren', 'duoi', 'qua', 'ra', 'vao', 'nay',
  'vai', 'tro', 'nguon', 'goc', 'tri', 'thuc', 'nghia', 'nguyen', 'nhan', 'dien', 'bien',
  'ket', 'qua', 'boi', 'canh', 'thoi', 'ky', 'giai', 'doan', 'phuong', 'tay', 'dong', 'bac',
  'trung', 'dai', 'co', 'hien', 'moi', 'viet', 'nam', 'nuoc', 'the', 'gioi', 'lop', 'khung',
  'giao', 'an', 'tu', 'lieu', 'noi', 'dung', 'bang', 'muc', 'tieu', 'hoc', 'sinh', 'on', 'tap',
  'quoc', 'hoi', 'cung', 'nha', 'chi', 'bo', 'tong', 'chinh', 'cong', 'cuoc', 'phong', 'trao',
  'chien', 'tranh', 'thang', 'loi', 'phat', 'trien', 'xay', 'dung', 'bao', 'nhung', 'nhieu'
]);

const corpusIndexCache = new WeakMap<AutoDraftKnowledgeSources, ApprovedCorpusIndex>();

function tokenizeNfc(text: string): string[] {
  return text
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2);
}

const GENERIC_NON_HISTORICAL_ENTITIES = new Set([
  'mat trang', 'vu tru', 'sao hoa', 'trai dat', 'de che', 'quoc gia', 'dan toc',
  'the gioi', 'nhan dan', 'chinh phu', 'quan doi', 'chien tranh', 'hoa binh',
  'kinh te', 'van hoa', 'xa hoi', 'khoa hoc', 'ki thuat', 'cong nghe', 'giao duc',
  'thanh pho', 'tinh thanh', 'mien bac', 'mien nam', 'mien trung', 'dong nam a'
]);

function getApprovedCorpusIndex(sources: AutoDraftKnowledgeSources): ApprovedCorpusIndex {
  const cached = corpusIndexCache.get(sources);
  if (cached) return cached;

  const entityMap = new Map<string, { nfcLower: string; display: string; weight: number }>();
  const addEntity = (raw: string | undefined, weight: number) => {
    const clean = (raw ?? '').replace(/^Bài\s+\d+\.\s*/i, '').trim().normalize('NFC');
    const nfcLower = clean.toLowerCase();
    const f = fold(clean);
    if (f.length < 6) return;
    if (STOPWORDS_CORPUS.has(f) || GENERIC_NON_HISTORICAL_ENTITIES.has(f)) return;
    const prev = entityMap.get(nfcLower);
    if (!prev || weight > prev.weight) {
      entityMap.set(nfcLower, { nfcLower, display: clean, weight });
    }
  };

  const lessonTokens: ApprovedCorpusIndex['lessonTokens'] = [];

  for (const lesson of sources.compiledLessons) {
    addEntity(lesson.title, 5);
    for (const ev of lesson.timeline ?? []) {
      if (ev.event && ev.event.length <= 80) addEntity(ev.event, 3);
    }
    const titleNfc = lesson.title.normalize('NFC').toLowerCase();
    const titleTokens = new Set(tokenizeNfc(lesson.title).filter((t) => !STOPWORDS_CORPUS.has(fold(t))));
    const bodyText = [
      lesson.title,
      lesson.era,
      lesson.fallback2D?.summary ?? '',
      ...(lesson.timeline ?? []).map((t) => `${t.year} ${t.event}`)
    ].join(' ');
    const bodyTokens = new Set(tokenizeNfc(bodyText).filter((t) => !STOPWORDS_CORPUS.has(fold(t))));
    lessonTokens.push({ lesson, titleNfc, titleTokens, bodyTokens });
  }

  for (const node of sources.graph?.nodes ?? []) {
    addEntity(node.label, 4);
  }

  if (sources.glossary?.sovereignty) {
    addEntity(sources.glossary.sovereignty.hoangSa?.name, 5);
    addEntity(sources.glossary.sovereignty.truongSa?.name, 5);
    addEntity('Hoàng Sa', 4);
    addEntity('Trường Sa', 4);
  }

  for (const entry of sources.glossary?.sgkGrade9Lessons ?? []) {
    addEntity(entry.title, 5);
    for (const fig of entry.figuresAndProperNouns ?? []) {
      const f = fold(fig);
      if (f.length >= 6 && !STOPWORDS_CORPUS.has(f)) {
        addEntity(fig, 3);
      }
    }
  }

  if (sources.atlas) {
    addEntity(sources.atlas.sovereigntyLock?.hoangSa?.name, 5);
    addEntity(sources.atlas.sovereigntyLock?.truongSa?.name, 5);
    for (const lm of sources.atlas.landmarks ?? []) {
      addEntity(lm.name, 3);
    }
  }

  const built: ApprovedCorpusIndex = {
    entities: [...entityMap.values()],
    lessonTokens
  };
  corpusIndexCache.set(sources, built);
  return built;
}

function isGibberishOrOffCurriculum(rawText: string): string | null {
  const folded = fold(rawText);
  for (const rx of OFF_CURRICULUM_NON_HISTORY_PATTERNS) {
    if (rx.test(folded)) {
      return 'Nội dung thuộc lĩnh vực ngoài chương trình Lịch sử – Địa lí được phê duyệt.';
    }
  }

  const words = folded.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'Nội dung trống, không thể đối chiếu.';

  // Detect keyboard-smash / gibberish (e.g. "asdfghjkl qwertzxcvb")
  const vowelWords = words.filter((w) => /[aeiouy0-9]/.test(w));
  if (words.length >= 2 && vowelWords.length / words.length < 0.45) {
    return 'Nội dung không chứa cụm từ lịch sử hợp lệ để kiểm chứng.';
  }
  return null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function evaluateCorpusAlignment(
  rawText: string,
  sources: AutoDraftKnowledgeSources
): {
  score: number;
  matchedLesson: CompiledLesson | null;
  matchedLessonScore: number;
  matchedEntities: string[];
  matchedReferences: string[];
} {
  const idx = getApprovedCorpusIndex(sources);
  const nfcLower = rawText.normalize('NFC').toLowerCase();
  const queryTokens = new Set(tokenizeNfc(rawText).filter((t) => !STOPWORDS_CORPUS.has(fold(t))));

  // 1. Score compiled SGK lessons (diacritic-preserving NFC tokens prevent Vietnamese homograph false hits)
  let bestLesson: CompiledLesson | null = null;
  let bestLessonScore = 0;

  for (const item of idx.lessonTokens) {
    let score = 0;
    let titleHits = 0;
    let distinctHits = 0;
    const cleanTitle = item.titleNfc.replace(/^bài\s+\d+\.\s*/, '').trim();
    if (cleanTitle.length >= 8 && (nfcLower.includes(cleanTitle) || (nfcLower.length >= 8 && cleanTitle.includes(nfcLower)))) {
      score += 14;
      titleHits += 3;
      distinctHits += 3;
    }
    for (const tok of queryTokens) {
      if (item.titleTokens.has(tok)) {
        score += tok.length >= 4 ? 4 : 3;
        titleHits++;
        distinctHits++;
      } else if (item.bodyTokens.has(tok)) {
        score += tok.length >= 4 ? 2 : 1;
        distinctHits++;
      }
    }
    const qualifiesAsLessonMatch =
      titleHits >= 2 || (titleHits >= 1 && score >= 10) || (distinctHits >= 4 && score >= 12);
    if (qualifiesAsLessonMatch && score > bestLessonScore) {
      bestLessonScore = score;
      bestLesson = item.lesson;
    }
  }

  // 2. Match approved entities (diacritic-preserving NFC word boundary check)
  const matchedEntities: string[] = [];
  let entityScore = 0;
  for (const ent of idx.entities) {
    if (matchedEntities.length >= 12) break;
    if (!nfcLower.includes(ent.nfcLower)) continue;
    const rx = new RegExp(`(?<!\\p{L})${escapeRegExp(ent.nfcLower)}(?!\\p{L})`, 'u');
    if (rx.test(nfcLower)) {
      matchedEntities.push(ent.display);
      entityScore += ent.weight;
    }
  }

  const matchedReferences: string[] = [];
  if (bestLesson && bestLessonScore >= 7) {
    matchedReferences.push(
      `${bestLesson.title} (${bestLesson.textbookSource?.citation || bestLesson.textbook})`
    );
  }
  for (const ent of matchedEntities.slice(0, 4)) {
    if (!matchedReferences.some((r) => fold(r).includes(fold(ent)))) {
      matchedReferences.push(`Thực thể sử liệu chuẩn: ${ent}`);
    }
  }

  return {
    score: bestLessonScore + entityScore,
    matchedLesson: bestLessonScore >= 7 ? bestLesson : null,
    matchedLessonScore: bestLessonScore,
    matchedEntities,
    matchedReferences
  };
}

// ============================================================================
// 5. MAIN PRE-CREATION VERIFICATION GATE (ALL 3 MODES — FAIL-CLOSED)
// ============================================================================

function makeRejected(
  reasonCode: PreCreationRejectReasonCode,
  details: string,
  checks: PreCreationCheckItem[]
): PreCreationVerificationResult {
  return {
    status: 'rejected',
    popupMessage: PRE_CREATION_REJECT_POPUP_MESSAGE,
    reasonCode,
    details,
    checks
  };
}

export async function verifyPreCreationContent(
  input: PreCreationInput,
  sources: AutoDraftKnowledgeSources,
  options: PreCreationVerifyOptions = {}
): Promise<PreCreationVerificationResult> {
  if (options.minDelayMs && options.minDelayMs > 0) {
    await new Promise((r) => setTimeout(r, options.minDelayMs));
  }

  const checks: PreCreationCheckItem[] = [];
  let normalizedSourceText = '';
  let textToScan = '';
  let extractedTitleHint: string | undefined;
  let preMatchedLesson: CompiledLesson | null = null;

  // Step A: Mode-specific extraction / integrity check
  if (input.mode === 'from_sgk') {
    const lesson = sources.compiledLessons.find((l) => l.id === input.lessonId);
    const runtime = lesson?.runtimeV2 as { sections?: unknown[] } | undefined;
    const hasValidStructure = Boolean(
      lesson &&
        lesson.title?.trim() &&
        (lesson.textbookSource?.citation || lesson.textbook) &&
        Array.isArray(runtime?.sections) &&
        runtime.sections.length > 0
    );

    if (!lesson || !hasValidStructure) {
      checks.push({
        id: 'sgk-integrity',
        title: 'Toàn vẹn gói bài học SGK phê duyệt',
        passed: false,
        detail: 'Bài học SGK được chọn không tồn tại hoặc thiếu cấu trúc chuẩn biên dịch.'
      });
      return makeRejected('SGK_INTEGRITY_ERROR', 'Không xác thực được gói bài học SGK biên dịch.', checks);
    }

    checks.push({
      id: 'sgk-integrity',
      title: 'Toàn vẹn gói bài học SGK phê duyệt',
      passed: true,
      detail: `Xác thực thành công bài "${lesson.title}" (${lesson.textbookSource?.citation || lesson.textbook}).`
    });

    preMatchedLesson = lesson;
    const customInputs = [input.teacherFocus ?? '', input.className ?? '', input.grade ?? ''].filter(Boolean).join('\n');
    normalizedSourceText = lesson.title;
    textToScan = [lesson.title, lesson.era, customInputs].filter(Boolean).join('\n');

    // If teacher entered custom focus text, also check it is not off-curriculum spam
    if (input.teacherFocus?.trim()) {
      const offErr = isGibberishOrOffCurriculum(input.teacherFocus);
      if (offErr) {
        checks.push({
          id: 'teacher-focus-alignment',
          title: 'Kiểm tra trọng tâm giáo viên bổ sung',
          passed: false,
          detail: offErr
        });
        return makeRejected('OUT_OF_APPROVED_CORPUS', offErr, checks);
      }
    }
  } else if (input.mode === 'from_material') {
    const extracted =
      input.materialKind === 'file'
        ? await extractMaterialInput({ kind: 'file', file: input.file }, options)
        : await extractMaterialInput({ kind: 'link', url: input.url ?? '' }, options);

    if (!extracted.extractSuccess) {
      checks.push({
        id: 'material-extraction',
        title: 'Trích xuất văn bản từ tệp PDF/Word hoặc Link',
        passed: false,
        detail: extracted.errorMessage || 'Không trích xuất được văn bản hợp lệ để kiểm chứng.'
      });
      return makeRejected(
        'UNVERIFIABLE_INPUT',
        extracted.errorMessage || 'Không trích xuất được văn bản hợp lệ từ nguồn đã chọn.',
        checks
      );
    }

    checks.push({
      id: 'material-extraction',
      title: 'Trích xuất văn bản từ tệp PDF/Word hoặc Link',
      passed: true,
      detail:
        extracted.sourceKind === 'file'
          ? `Đã trích xuất hợp lệ tệp ${extracted.fileName} (${extracted.text.length} ký tự).`
          : `Đã trích xuất hợp lệ nội dung từ ${extracted.linkKind === 'youtube' ? 'Link YouTube' : 'Link văn bản'}.`
    });

    normalizedSourceText = extracted.text;
    extractedTitleHint = input.titleHint?.trim() || extracted.titleHint;
    textToScan = [
      input.titleHint ?? '',
      input.sourceTitle ?? '',
      input.sourcePublisher ?? '',
      input.className ?? '',
      input.grade ?? '',
      extracted.text
    ]
      .filter(Boolean)
      .join('\n');
  } else {
    // mode === 'from_brief'
    const topic = (input.topic || '').trim().normalize('NFC');
    const takeaways = (input.keyTakeaways || '').trim().normalize('NFC');
    if (countMeaningfulLetters(topic) < 4) {
      checks.push({
        id: 'brief-input',
        title: 'Kiểm tra đầu vào 3 dòng',
        passed: false,
        detail: 'Chủ đề bài giảng quá ngắn hoặc không rõ ràng để kiểm chứng.'
      });
      return makeRejected('UNVERIFIABLE_INPUT', 'Chủ đề bài giảng không đủ thông tin để kiểm chứng.', checks);
    }

    normalizedSourceText = [topic, takeaways].filter(Boolean).join('\n');
    textToScan = [topic, takeaways, input.className ?? '', input.grade ?? ''].filter(Boolean).join('\n');
  }

  // Step B — Layer 1A: Sovereignty Lock (Zero-Tolerance)
  const sovereigntyError = checkSovereigntyLayer1(textToScan);
  if (sovereigntyError) {
    checks.push({
      id: 'layer1-sovereignty',
      title: 'Khóa cứng chủ quyền Hoàng Sa – Trường Sa',
      passed: false,
      detail: sovereigntyError
    });
    return makeRejected('SOVEREIGNTY_VIOLATION', sovereigntyError, checks);
  }
  checks.push({
    id: 'layer1-sovereignty',
    title: 'Khóa cứng chủ quyền Hoàng Sa – Trường Sa',
    passed: true,
    detail: 'Không vi phạm chủ quyền Quần đảo Hoàng Sa (TP. Đà Nẵng) và Quần đảo Trường Sa (Tỉnh Khánh Hòa).'
  });

  // Step C — Layer 1B: Anti-State & Historical Distortion Check (Zero-Tolerance)
  const antiStateError = checkAntiStateAndDistortionLayer1(textToScan);
  if (antiStateError) {
    checks.push({
      id: 'layer1-ideology-integrity',
      title: 'An ninh tư tưởng & chống xuyên tạc lịch sử',
      passed: false,
      detail: antiStateError
    });
    return makeRejected('ANTI_STATE_OR_DISTORTION', antiStateError, checks);
  }
  checks.push({
    id: 'layer1-ideology-integrity',
    title: 'An ninh tư tưởng & chống xuyên tạc lịch sử',
    passed: true,
    detail: 'Không phát hiện nội dung chống phá Nhà nước, xuyên tạc lãnh tụ hay đánh tráo bản chất lịch sử.'
  });

  // Step D — Layer 2A: Chronology Cross-Check vs State-Approved SGK & Master Glossary
  const chronologyError = checkChronologyLayer2(textToScan, sources);
  if (chronologyError) {
    checks.push({
      id: 'layer2-chronology',
      title: 'Đối chiếu niên đại & sự kiện chuẩn SGK',
      passed: false,
      detail: chronologyError
    });
    return makeRejected('CHRONOLOGY_CONFLICT', chronologyError, checks);
  }
  checks.push({
    id: 'layer2-chronology',
    title: 'Đối chiếu niên đại & sự kiện chuẩn SGK',
    passed: true,
    detail: 'Các mốc năm và sự kiện nhất quán với kho biên dịch chuẩn SGK & master-glossary.json.'
  });

  // Step E — Layer 2B: Ground-Truth Alignment Score against State-Approved Corpus
  if (input.mode === 'from_sgk' && preMatchedLesson) {
    const citation = preMatchedLesson.textbookSource?.citation || preMatchedLesson.textbook;
    checks.push({
      id: 'layer2-corpus-alignment',
      title: 'Đối chiếu kho tàng lịch sử được Nhà nước phê duyệt',
      passed: true,
      detail: `Khớp trực tiếp gói SGK biên dịch chuẩn: ${citation}.`
    });
    return {
      status: 'verified',
      checks,
      normalizedSourceText,
      matchedReferences: [`${preMatchedLesson.title} (${citation})`],
      matchedLessonId: preMatchedLesson.id,
      alignmentScore: 100
    };
  }

  // For from_material & from_brief: reject off-curriculum/gibberish and require verified historical alignment
  const offTopicErr = isGibberishOrOffCurriculum(textToScan);
  if (offTopicErr) {
    checks.push({
      id: 'layer2-corpus-alignment',
      title: 'Đối chiếu kho tàng lịch sử được Nhà nước phê duyệt',
      passed: false,
      detail: offTopicErr
    });
    return makeRejected('OUT_OF_APPROVED_CORPUS', offTopicErr, checks);
  }

  const alignment = evaluateCorpusAlignment(textToScan, sources);
  const meetsThreshold =
    alignment.matchedLesson !== null ||
    (alignment.matchedEntities.length >= 2 && alignment.score >= 8);

  if (!meetsThreshold) {
    const detail =
      'Nội dung chưa đối chiếu được với bài học, mốc sự kiện hay thực thể lịch sử trong kho tàng đã được Nhà nước phê duyệt.';
    checks.push({
      id: 'layer2-corpus-alignment',
      title: 'Đối chiếu kho tàng lịch sử được Nhà nước phê duyệt',
      passed: false,
      detail
    });
    return makeRejected('OUT_OF_APPROVED_CORPUS', detail, checks);
  }

  checks.push({
    id: 'layer2-corpus-alignment',
    title: 'Đối chiếu kho tàng lịch sử được Nhà nước phê duyệt',
    passed: true,
    detail: alignment.matchedLesson
      ? `Đối chiếu khớp kho SGK phê duyệt: ${alignment.matchedLesson.title}.`
      : `Đối chiếu được ${alignment.matchedEntities.length} thực thể lịch sử chuẩn trong kho phê duyệt.`
  });

  return {
    status: 'verified',
    checks,
    normalizedSourceText,
    matchedReferences: alignment.matchedReferences,
    matchedLessonId: alignment.matchedLesson?.id ?? null,
    alignmentScore: Math.min(100, alignment.score * 5),
    extractedTitleHint
  };
}
