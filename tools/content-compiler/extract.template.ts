/**
 * Structured Output Extraction Template for Chạm Sử Content Compiler.
 * Strictly enforces Contract-First Zod schemas in `schemas/` with Zero-Hallucination
 * and mandatory Hoàng Sa / Trường Sa sovereignty lock.
 *
 * NOTE: CLI/tooling only — NEVER import this file into `frontend/src/`.
 */
import {
  AtlasSchema,
  LessonSchema,
  RubricBankSchema,
  type CompiledAtlas,
  type CompiledLesson,
  type RubricBank
} from '../../schemas/index';

export const EXTRACT_SYSTEM_PROMPT = `Bạn là trợ lý biên tập nội dung giáo dục chuẩn SGK Lịch sử & Địa lí lớp 9 (bộ Chân trời sáng tạo) cho dự án phi lợi nhuận Chạm Sử.

NGUYÊN TẮC BẮT BUỘC (ZERO-HALLUCINATION):
1. CHỈ bóc tách mốc năm, nhân vật, sự kiện, số liệu và địa danh có mặt trực tiếp trong văn bản nguồn được cung cấp. TUYỆT ĐỐI KHÔNG tự bịa hay suy đoán thêm dữ kiện lịch sử.
2. Mọi văn bản tiếng Việt phải ở chuẩn Unicode NFC.
3. Mọi trường mở rộng (proceduralPov, bloomLevel, rubricNodes) chưa được chuyên gia duyệt PHẢI gắn "verifiedByHitl": false và "status": "draft_needs_hitl".
4. KHÓA CỨNG CHỦ QUYỀN: Khi trích xuất dữ liệu Atlas, bắt buộc giữ đầy đủ và chính xác "Quần đảo Hoàng Sa" (trực thuộc TP. Đà Nẵng) và "Quần đảo Trường Sa" (trực thuộc tỉnh Khánh Hòa) kèm tọa độ chuẩn.
5. Trả về DUY NHẤT một đối tượng JSON hợp lệ khớp chính xác cấu trúc schema đích.`;

export type ExtractionKind = 'lesson' | 'atlas' | 'rubric_bank';

export interface StructuredExtractorClient {
  completeJson(args: { systemPrompt: string; userPrompt: string }): Promise<unknown>;
}

export interface ExtractionRequest {
  kind: ExtractionKind;
  sourceTitle: string;
  sourceMarkdown: string;
  glossaryContextJson?: string;
}

export function buildExtractionPrompt(req: ExtractionRequest): string {
  const parts = [
    `Loại dữ liệu cần trích xuất: ${req.kind}`,
    `Nguồn tư liệu gốc: ${req.sourceTitle}`,
    '--- BẮT ĐẦU VĂN BẢN NGUỒN ---',
    req.sourceMarkdown.normalize('NFC'),
    '--- KẾT THÚC VĂN BẢN NGUỒN ---'
  ];
  if (req.glossaryContextJson) {
    parts.push('Bảng thuật ngữ chuẩn đối chiếu (master-glossary):', req.glossaryContextJson);
  }
  parts.push('Hãy xuất JSON thuần hợp lệ đúng schema, không bao gồm markdown fence thừa.');
  return parts.join('\n\n');
}

/**
 * Run structured extraction and immediately validate with Contract-First Zod schemas.
 */
export async function extractStructuredContent(
  client: StructuredExtractorClient,
  req: ExtractionRequest
): Promise<CompiledLesson | CompiledAtlas | RubricBank> {
  const raw = await client.completeJson({
    systemPrompt: EXTRACT_SYSTEM_PROMPT,
    userPrompt: buildExtractionPrompt(req)
  });

  if (req.kind === 'lesson') {
    return LessonSchema.parse(raw);
  }
  if (req.kind === 'atlas') {
    return AtlasSchema.parse(raw);
  }
  return RubricBankSchema.parse(raw);
}
