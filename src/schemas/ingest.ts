import { z } from "zod";

// Kontrakt POST /api/ingest/candidates (worker `ingest/`, model CourseCandidate w Pythonie).
// Limity pól = limity formularza kursu (src/schemas/admin-courses.ts), żeby zatwierdzony
// kandydat zawsze dał się zapisać bez poprawek.

const text = (max: number) => z.string().trim().min(1).max(max).optional();

export const ingestCourseSchema = z.object({
  title: z.string().trim().min(3).max(200),
  shortDescription: text(300),
  description: text(20000),
  authorName: text(200),
  platformName: text(200),
  priceModel: text(100),
  language: text(10),
  level: z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED"]).optional(),
  format: z.enum(["ONLINE", "OFFLINE", "HYBRID"]).optional(),
  hasCertificate: z.boolean().optional(),
  location: text(200),
  categorySlugs: z.array(z.string().trim().min(1).max(200)).max(5).optional(),
});

export const ingestSignalsSchema = z.object({
  isCoursePage: z.boolean().optional(),
  salesEngine: text(100), // np. "publigo", "woocommerce", "teachable"
  hasAffiliateProgram: z.boolean().optional(),
  affiliateProgramUrl: z.string().trim().url().max(1000).optional(),
});

export const ingestCandidateSchema = z.object({
  url: z.string().trim().url().max(1000),
  // rel=canonical ze strony, jeśli był; serwer i tak normalizuje go sam
  canonicalUrl: z.string().trim().url().max(1000).optional(),
  confidence: z.number().min(0).max(1).optional(),
  course: ingestCourseSchema,
  signals: ingestSignalsSchema.optional(),
});

export const ingestBatchSchema = z.object({
  extractorVersion: z.string().trim().min(1).max(50),
  candidates: z.array(ingestCandidateSchema).min(1).max(50),
});

export type IngestCourse = z.infer<typeof ingestCourseSchema>;
export type IngestCandidate = z.infer<typeof ingestCandidateSchema>;
export type IngestBatch = z.infer<typeof ingestBatchSchema>;

export type IngestResult = {
  url: string;
  canonicalUrl: string | null;
  status: "created" | "duplicate" | "invalid";
  existing?: "candidate" | "course";
};
