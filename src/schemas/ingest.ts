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
  // Dane domeny (CreatorSite): nazwa marki i publiczny e-mail kontaktowy ze strony —
  // adresat informacji z art. 14 RODO
  siteName: text(200),
  contactEmail: z.string().trim().toLowerCase().email().max(200).optional(),
});

export const INGEST_SOURCES = ["manual", "serp", "meta_ads", "bur", "commoncrawl", "exa"] as const;
export const IGNORE_REASONS = ["not_course", "robots", "tdm", "opted_out", "fetch_error"] as const;
export type IngestSource = (typeof INGEST_SOURCES)[number];
export type IgnoreReason = (typeof IGNORE_REASONS)[number];

const urlField = z.string().trim().url().max(1000);

// Strona z wyciągniętym kursem — trafia do kolejki redakcji (PENDING).
const extractedCandidateSchema = z.object({
  url: urlField,
  // rel=canonical ze strony, jeśli był; serwer i tak normalizuje go sam
  canonicalUrl: urlField.optional(),
  confidence: z.number().min(0).max(1).optional(),
  course: ingestCourseSchema,
  signals: ingestSignalsSchema.optional(),
});

// Strona, którą worker pominął — zapisana jako IGNORED, żeby nie wracać do niej
// w każdym przebiegu. Redakcja jej nie ogląda.
const ignoredCandidateSchema = z.object({
  url: urlField,
  canonicalUrl: urlField.optional(),
  ignoreReason: z.enum(IGNORE_REASONS),
  signals: ingestSignalsSchema.optional(),
});

export const ingestCandidateSchema = z.union([ignoredCandidateSchema, extractedCandidateSchema]);

export const ingestBatchSchema = z.object({
  extractorVersion: z.string().trim().min(1).max(50),
  source: z.enum(INGEST_SOURCES).default("manual"),
  candidates: z.array(ingestCandidateSchema).min(1).max(50),
});

export const ingestLookupSchema = z.object({
  urls: z.array(z.string().trim().min(1).max(1000)).min(1).max(500),
});

export type IngestCourse = z.infer<typeof ingestCourseSchema>;
export type IngestCandidate = z.infer<typeof ingestCandidateSchema>;
export type IngestBatch = z.infer<typeof ingestBatchSchema>;
export type IngestLookup = z.infer<typeof ingestLookupSchema>;

export type IngestResult = {
  url: string;
  canonicalUrl: string | null;
  // blocked = domena po sprzeciwie twórcy (CreatorSite.optedOutAt)
  status: "created" | "updated" | "duplicate" | "invalid" | "blocked";
  existing?: "candidate" | "course";
};

/** Co serwer wie o danym URL-u. `ignored` niesie powód, żeby worker mógł ponowić fetch_error. */
export type KnownUrl =
  | { kind: "course"; status: string }
  | { kind: "candidate"; status: string }
  | { kind: "ignored"; reason: IgnoreReason; at: string };

export type LookupResult = {
  url: string;
  canonicalUrl: string | null;
  known: KnownUrl | null;
};
