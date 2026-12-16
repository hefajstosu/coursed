import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { ImportIgnoreReason, ImportSource } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { canonicalizeUrl, urlDomain } from "@/lib/canonical-url";
import type {
  IgnoreReason,
  IngestBatch,
  IngestCandidate,
  IngestLookup,
  IngestResult,
  IngestSource,
  LookupResult,
} from "@/schemas/ingest";

const toSource = (s: IngestSource) => s.toUpperCase() as ImportSource;
const toReason = (r: IgnoreReason) => r.toUpperCase() as ImportIgnoreReason;
const fromReason = (r: ImportIgnoreReason) => r.toLowerCase() as IgnoreReason;

// Pominięte strony worker może wysłać ponownie (np. po błędzie pobierania albo gdy strona
// zmieniła się w kurs) — wtedy nadpisujemy wpis. Sprzeciwu twórcy nie nadpisuje nic.
const isOverwritable = (c: { status: string; ignoreReason: ImportIgnoreReason | null }) =>
  c.status === "IGNORED" && c.ignoreReason !== "OPTED_OUT";

function candidateData(
  input: IngestCandidate,
  batch: IngestBatch,
): Omit<Prisma.ImportCandidateCreateManyInput, "canonicalUrl" | "domain"> {
  const common = {
    url: input.url,
    source: toSource(batch.source),
    extractorVersion: batch.extractorVersion,
  };
  if ("ignoreReason" in input) {
    return {
      ...common,
      status: "IGNORED",
      ignoreReason: toReason(input.ignoreReason),
      confidence: null,
      extracted: { signals: input.signals ?? {} },
    };
  }
  return {
    ...common,
    status: "PENDING",
    ignoreReason: null,
    confidence: input.confidence ?? null,
    extracted: { course: input.course, signals: input.signals ?? {} },
  };
}

/**
 * Zapisuje partię kandydatów z workera: kursy jako ImportCandidate(PENDING), pominięte
 * strony jako IGNORED. Duplikat = ten sam canonicalUrl u kursu albo u innego kandydata
 * (w dowolnym statusie, więc odrzuceni nie wracają). Wyjątek: wpis IGNORED zostaje
 * nadpisany nowym wynikiem ("updated").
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
      select: { id: true, canonicalUrl: true, status: true, ignoreReason: true },
    }),
    db.course.findMany({
      where: { canonicalUrl: { in: keys } },
      select: { canonicalUrl: true },
    }),
  ]);
  const existingCandidates = new Map(candidates.map((c) => [c.canonicalUrl, c]));
  const inCourses = new Set(courses.map((c) => c.canonicalUrl));

  const results: IngestResult[] = [];
  const toCreate: Prisma.ImportCandidateCreateManyInput[] = [];
  const toUpdate: Prisma.PrismaPromise<unknown>[] = [];
  const seenInBatch = new Set<string>();

  for (const { input, canonicalUrl } of prepared) {
    const base = { url: input.url, canonicalUrl };
    if (!canonicalUrl) {
      results.push({ ...base, status: "invalid" });
      continue;
    }
    const existing = existingCandidates.get(canonicalUrl);
    if (inCourses.has(canonicalUrl)) {
      results.push({ ...base, status: "duplicate", existing: "course" });
    } else if (seenInBatch.has(canonicalUrl)) {
      results.push({ ...base, status: "duplicate", existing: "candidate" });
    } else if (existing && isOverwritable(existing)) {
      seenInBatch.add(canonicalUrl);
      toUpdate.push(
        db.importCandidate.update({
          where: { id: existing.id },
          data: candidateData(input, batch) as Prisma.ImportCandidateUpdateInput,
        }),
      );
      results.push({ ...base, status: "updated" });
    } else if (existing) {
      results.push({ ...base, status: "duplicate", existing: "candidate" });
    } else {
      seenInBatch.add(canonicalUrl);
      toCreate.push({
        ...candidateData(input, batch),
        canonicalUrl,
        domain: urlDomain(canonicalUrl),
      });
      results.push({ ...base, status: "created" });
    }
  }

  // skipDuplicates: dwa równoległe przebiegi workera nie wywalą się na unique
  await db.$transaction([
    ...toUpdate,
    ...(toCreate.length > 0
      ? [db.importCandidate.createMany({ data: toCreate, skipDuplicates: true })]
      : []),
  ]);
  return results;
}

/**
 * Co już wiemy o podanych URL-ach — worker pyta, zanim cokolwiek pobierze.
 * Kurs ma pierwszeństwo przed kandydatem (zatwierdzony kandydat wskazuje na kurs).
 */
export async function lookupUrls({ urls }: IngestLookup): Promise<LookupResult[]> {
  const prepared = urls.map((url) => ({ url, canonicalUrl: canonicalizeUrl(url) }));
  const keys = [...new Set(prepared.flatMap((p) => (p.canonicalUrl ? [p.canonicalUrl] : [])))];

  const [candidates, courses] = await Promise.all([
    db.importCandidate.findMany({
      where: { canonicalUrl: { in: keys } },
      select: { canonicalUrl: true, status: true, ignoreReason: true, updatedAt: true },
    }),
    db.course.findMany({
      where: { canonicalUrl: { in: keys } },
      select: { canonicalUrl: true, status: true },
    }),
  ]);
  const candidateBy = new Map(candidates.map((c) => [c.canonicalUrl, c]));
  const courseBy = new Map(courses.map((c) => [c.canonicalUrl, c]));

  return prepared.map(({ url, canonicalUrl }) => {
    const course = canonicalUrl ? courseBy.get(canonicalUrl) : undefined;
    const candidate = canonicalUrl ? candidateBy.get(canonicalUrl) : undefined;
    let known: LookupResult["known"] = null;
    if (course) {
      known = { kind: "course", status: course.status };
    } else if (candidate?.status === "IGNORED" && candidate.ignoreReason) {
      known = {
        kind: "ignored",
        reason: fromReason(candidate.ignoreReason),
        at: candidate.updatedAt.toISOString(),
      };
    } else if (candidate) {
      known = { kind: "candidate", status: candidate.status };
    }
    return { url, canonicalUrl, known };
  });
}
