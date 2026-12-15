import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { canonicalizeUrl, urlDomain } from "@/lib/canonical-url";
import type { IngestBatch, IngestResult } from "@/schemas/ingest";

/**
 * Zapisuje partię kandydatów z workera jako ImportCandidate(PENDING).
 * Duplikat = ten sam canonicalUrl u innego kandydata (w dowolnym statusie, więc odrzuceni
 * nie wracają) albo u istniejącego kursu.
 */
export async function ingestCandidates(batch: IngestBatch): Promise<IngestResult[]> {
  const prepared = batch.candidates.map((c) => ({
    input: c,
    canonicalUrl: canonicalizeUrl(c.canonicalUrl ?? c.url),
  }));

  const keys = [...new Set(prepared.flatMap((p) => (p.canonicalUrl ? [p.canonicalUrl] : [])))];
  const [candidates, courses] = await Promise.all([
    db.importCandidate.findMany({
      where: { canonicalUrl: { in: keys } },
      select: { canonicalUrl: true },
    }),
    db.course.findMany({
      where: { canonicalUrl: { in: keys } },
      select: { canonicalUrl: true },
    }),
  ]);
  const inCandidates = new Set(candidates.map((c) => c.canonicalUrl));
  const inCourses = new Set(courses.map((c) => c.canonicalUrl));

  const results: IngestResult[] = [];
  const toCreate: Prisma.ImportCandidateCreateManyInput[] = [];
  const seenInBatch = new Set<string>();

  for (const { input, canonicalUrl } of prepared) {
    const base = { url: input.url, canonicalUrl };
    if (!canonicalUrl) {
      results.push({ ...base, status: "invalid" });
    } else if (inCourses.has(canonicalUrl)) {
      results.push({ ...base, status: "duplicate", existing: "course" });
    } else if (inCandidates.has(canonicalUrl) || seenInBatch.has(canonicalUrl)) {
      results.push({ ...base, status: "duplicate", existing: "candidate" });
    } else {
      seenInBatch.add(canonicalUrl);
      toCreate.push({
        canonicalUrl,
        url: input.url,
        domain: urlDomain(canonicalUrl),
        confidence: input.confidence ?? null,
        extractorVersion: batch.extractorVersion,
        extracted: { course: input.course, signals: input.signals ?? {} },
      });
      results.push({ ...base, status: "created" });
    }
  }

  // skipDuplicates: dwa równoległe przebiegi workera nie wywalą się na unique
  if (toCreate.length > 0) {
    await db.importCandidate.createMany({ data: toCreate, skipDuplicates: true });
  }
  return results;
}
