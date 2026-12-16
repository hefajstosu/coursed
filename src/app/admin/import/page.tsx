import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-helpers";
import { formatLabels, languageLabel, levelLabels } from "@/lib/format";
import { ingestCourseSchema, ingestSignalsSchema } from "@/schemas/ingest";
import { ImportCandidateActions } from "@/components/admin/ImportCandidateActions";

export const metadata: Metadata = { title: "Import kursów" };
export const dynamic = "force-dynamic";

const dateFmt = new Intl.DateTimeFormat("pl-PL", { dateStyle: "short", timeStyle: "short" });

const TABS = [
  { value: "PENDING", label: "Do przejrzenia" },
  { value: "APPROVED", label: "Zatwierdzone" },
  { value: "DUPLICATE", label: "Duplikaty" },
  { value: "REJECTED", label: "Odrzucone" },
  { value: "IGNORED", label: "Pominięte" },
] as const;
type Status = (typeof TABS)[number]["value"];

// Strony pominięte przez worker to szum dla redakcji — zakładka widoczna tylko na żądanie.
const HIDDEN_TAB: Status = "IGNORED";

const SOURCES = [
  { value: "MANUAL", label: "lista ręczna" },
  { value: "SERP", label: "Google" },
  { value: "META_ADS", label: "reklamy Meta" },
  { value: "BUR", label: "BUR" },
  { value: "COMMONCRAWL", label: "Common Crawl" },
  { value: "EXA", label: "Exa" },
] as const;
type Source = (typeof SOURCES)[number]["value"];
const sourceLabel = (s: string) => SOURCES.find((x) => x.value === s)?.label ?? s;

const ignoreReasonLabels: Record<string, string> = {
  NOT_COURSE: "to nie strona kursu",
  ROBOTS: "zablokowane w robots.txt",
  TDM: "zastrzeżenie TDM",
  OPTED_OUT: "sprzeciw twórcy",
  FETCH_ERROR: "błąd pobierania",
};

function readExtracted(json: Prisma.JsonValue) {
  const obj = (json ?? {}) as { course?: unknown; signals?: unknown };
  const course = ingestCourseSchema.partial().safeParse(obj.course);
  const signals = ingestSignalsSchema.safeParse(obj.signals ?? {});
  return {
    course: course.success ? course.data : {},
    signals: signals.success ? signals.data : {},
  };
}

export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("ADMIN", "EDITOR");
  const sp = await searchParams;
  const status: Status = TABS.find((t) => t.value === sp.status)?.value ?? "PENDING";
  const onlyAffiliate = sp.affiliate === "1";
  const source: Source | null = SOURCES.find((x) => x.value === sp.source)?.value ?? null;

  const where: Prisma.ImportCandidateWhereInput = {
    status,
    ...(source ? { source } : {}),
    ...(onlyAffiliate
      ? { extracted: { path: ["signals", "hasAffiliateProgram"], equals: true } }
      : {}),
  };

  const [candidates, counts, sourceCounts] = await Promise.all([
    db.importCandidate.findMany({
      where,
      orderBy: [{ confidence: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: 100,
      include: { course: { select: { slug: true, title: true } } },
    }),
    db.importCandidate.groupBy({ by: ["status"], _count: { _all: true } }),
    db.importCandidate.groupBy({ by: ["source"], where: { status }, _count: { _all: true } }),
  ]);
  const countOf = (s: Status) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const href = (s: Status, aff: boolean, src: Source | null = source) => {
    const q = new URLSearchParams({ status: s });
    if (aff) q.set("affiliate", "1");
    if (src) q.set("source", src);
    return `/admin/import?${q}`;
  };
  const visibleTabs = TABS.filter((t) => t.value !== HIDDEN_TAB || status === HIDDEN_TAB);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Import kursów</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Kandydaci znalezieni przez worker <code>ingest/</code> na stronach twórców. „Utwórz szkic”
          zakłada kurs w wersji roboczej — sprawdź dane ze strony źródłowej i opublikuj ręcznie.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-md border border-border p-0.5 text-sm w-fit">
          {visibleTabs.map((t) => (
            <Link
              key={t.value}
              href={href(t.value, onlyAffiliate)}
              className={`rounded px-3 py-1 transition-colors ${
                status === t.value
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.label} <span className="opacity-60">{countOf(t.value)}</span>
            </Link>
          ))}
        </div>
        <Link
          href={href(status, !onlyAffiliate)}
          className={`rounded-md border px-3 py-1 text-sm transition-colors ${
            onlyAffiliate
              ? "border-foreground text-foreground"
              : "border-border text-muted-foreground hover:text-foreground"
          }`}
        >
          {onlyAffiliate ? "✓ " : ""}Ma program partnerski
        </Link>
        {sourceCounts.length > 1 || source ? (
          <div className="flex flex-wrap gap-1 text-sm">
            {sourceCounts.map((c) => (
              <Link
                key={c.source}
                href={href(status, onlyAffiliate, source === c.source ? null : c.source)}
                className={`rounded-md border px-2 py-1 transition-colors ${
                  source === c.source
                    ? "border-foreground text-foreground"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {source === c.source ? "✓ " : ""}
                {sourceLabel(c.source)} <span className="opacity-60">{c._count._all}</span>
              </Link>
            ))}
          </div>
        ) : null}
        {status !== HIDDEN_TAB && countOf(HIDDEN_TAB) > 0 && (
          <Link
            href={href(HIDDEN_TAB, false)}
            className="ml-auto text-xs text-muted-foreground underline-offset-4 hover:underline"
          >
            Pominięte przez worker: {countOf(HIDDEN_TAB)}
          </Link>
        )}
      </div>

      {candidates.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center text-muted-foreground">
          Brak kandydatów w tej kolejce.
        </div>
      ) : (
        <ul className="space-y-3">
          {candidates.map((c) => {
            const { course, signals } = readExtracted(c.extracted);
            const facts = [
              course.authorName,
              course.priceModel,
              languageLabel(course.language),
              course.level ? levelLabels[course.level] : null,
              course.format ? formatLabels[course.format] : null,
              course.hasCertificate ? "certyfikat" : null,
            ].filter(Boolean);
            return (
              <li key={c.id} className="rounded-lg border border-border bg-card p-4 space-y-2">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <h3 className="font-semibold leading-tight">
                      {course.title ?? "(bez tytułu)"}
                    </h3>
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="block text-xs text-muted-foreground hover:text-foreground truncate underline-offset-4 hover:underline"
                    >
                      {c.canonicalUrl} ↗
                    </a>
                    {course.shortDescription && (
                      <p className="text-sm text-foreground/80">{course.shortDescription}</p>
                    )}
                    {facts.length > 0 && (
                      <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p>
                    )}
                    <div className="flex flex-wrap gap-2 text-xs text-muted-foreground pt-1">
                      {signals.hasAffiliateProgram && (
                        <span className="rounded bg-primary/15 px-1.5 py-0.5 text-primary-foreground dark:text-primary">
                          program partnerski
                          {signals.affiliateProgramUrl && (
                            <>
                              {" "}
                              <a
                                href={signals.affiliateProgramUrl}
                                target="_blank"
                                rel="noopener noreferrer nofollow"
                                className="underline underline-offset-2"
                              >
                                ↗
                              </a>
                            </>
                          )}
                        </span>
                      )}
                      {signals.salesEngine && <span>silnik: {signals.salesEngine}</span>}
                      <span>źródło: {sourceLabel(c.source)}</span>
                      {course.categorySlugs?.length ? (
                        <span>kategorie: {course.categorySlugs.join(", ")}</span>
                      ) : null}
                      {c.confidence != null && (
                        <span>pewność: {Math.round(c.confidence * 100)}%</span>
                      )}
                      <span>{dateFmt.format(c.createdAt)}</span>
                      <span>· {c.extractorVersion}</span>
                    </div>
                    {c.course && (
                      <p className="text-xs pt-1">
                        Kurs:{" "}
                        <Link
                          href={`/kursy/${c.course.slug}`}
                          className="underline underline-offset-4"
                        >
                          {c.course.title}
                        </Link>
                      </p>
                    )}
                    {c.ignoreReason && (
                      <p className="text-xs text-muted-foreground">
                        Pominięte: {ignoreReasonLabels[c.ignoreReason] ?? c.ignoreReason}
                      </p>
                    )}
                    {c.rejectReason && (
                      <p className="text-xs text-muted-foreground">Powód: {c.rejectReason}</p>
                    )}
                  </div>
                  {status === "PENDING" && <ImportCandidateActions candidateId={c.id} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
