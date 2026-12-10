import { z } from 'zod';

/**
 * Zero-PII Class Attempt Telemetry Schema.
 * STRICTLY permits ONLY the 6 anonymous fields below.
 * Any PII field (name, email, ip, studentId, phone, deviceFingerprint, etc.) is rejected.
 */
export const ClassAttemptTelemetrySchema = z
  .object({
    classCode: z.string().regex(/^[A-Z0-9-]{4,16}$/, 'classCode must be 4-16 uppercase alphanumeric chars'),
    anonymousSessionHash: z
      .string()
      .regex(/^[a-f0-9]{16,64}$/, 'anonymousSessionHash must be a 16-64 char lowercase hex digest'),
    nodeId: z.string().min(1).max(120),
    isCorrect: z.boolean(),
    latencyMs: z.number().int().min(0).max(3600000),
    timestamp: z.string().datetime({ offset: true })
  })
  .strict();

export type ClassAttemptTelemetry = z.infer<typeof ClassAttemptTelemetrySchema>;
