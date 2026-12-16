import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth-helpers";
import { urlDomain } from "@/lib/canonical-url";
import { isEmailConfigured } from "@/lib/mailer";
import { art14Deadline } from "@/server/creator-sites";
import { CreatorSiteActions } from "@/components/admin/CreatorSiteActions";

export const metadata: Metadata = { title: "Twórcy" };
export const dynamic = "force-dynamic";

const dateFmt = new Intl.DateTimeFormat("pl-PL", { dateStyle: "short" });
const DAY = 24 * 60 * 60 * 1000;

const VIEWS = [
  { value: "all", label: "Wszyscy" },
  { value: "todo", label: "Informacja z art. 14 do wysłania" },
  { value: "affiliate", label: "Program partnerski" },
  { value: "blocked", label: "Sprzeciw" },
] as const;
type View = (typeof VIEWS)[number]["value"];

type Row = {
  domain: string;
  name: string | null;
  salesEngine: string | null;
  hasAffiliateProgram: boolean;
  affiliateProgramUrl: string | null;
  contactEmail: string | null;
  art14NoticeSentAt: Date | null;
  optedOutAt: Date | null;
  optOutNote: string | null;
  published: number;
  drafts: number;
  pending: number;
  clicks30: number;
  firstImportedAt: Date | null;
};

const needsNotice = (r: Row) => r.published > 0 && !r.art14NoticeSentAt && !r.optedOutAt;

type ViewRow = Row & { deadline: Date | null; overdue: boolean };

async function loadRows(): Promise<ViewRow[]> {
  const now = Date.now();
  const [sites, courses, pending, clicks] = await Promise.all([
    db.creatorSite.findMany(),
    // Kursy z kanonicznym URL-em grupujemy po domenie w pamięci — katalog liczy tysiące
    // wpisów, nie miliony, a domena nie jest osobną kolumną kursu.
    db.course.findMany({
      where: { canonicalUrl: { not: null }, status: { in: ["PUBLISHED", "DRAFT"] } },
      select: { id: true, canonicalUrl: true, status: true, source: true, createdAt: true },
    }),
    db.importCandidate.groupBy({
      by: ["domain", "status"],
      where: { status: { in: ["PENDING", "APPROVED"] } },
      _count: { _all: true },
      _min: { createdAt: true },
    }),
    db.outboundClick.groupBy({
      by: ["courseId"],
      where: { createdAt: { gte: new Date(now - 30 * DAY) } },
      _count: { _all: true },
    }),
  ]);

  const rows = new Map<string, Row>();
  const row = (domain: string): Row => {
    let r = rows.get(domain);
    if (!r) {
      r = {
        domain, name: null, salesEngine: null, hasAffiliateProgram: false,
        affiliateProgramUrl: null, contactEmail: null, art14NoticeSentAt: null,
        optedOutAt: null, optOutNote: null, published: 0, drafts: 0, pending: 0,
        clicks30: 0, firstImportedAt: null,
      }; // prettier-ignore
      rows.set(domain, r);
    }
    return r;
  };

  for (const s of sites) Object.assign(row(s.domain), s);
  const clicksByCourse = new Map(clicks.map((c) => [c.courseId, c._count._all]));
  for (const c of courses) {
    const r = row(urlDomain(c.canonicalUrl!));
    if (c.status === "PUBLISHED") r.published += 1;
    else r.drafts += 1;
    r.clicks30 += clicksByCourse.get(c.id) ?? 0;
    if (c.source === "IMPORT" && (!r.firstImportedAt || c.createdAt < r.firstImportedAt)) {
      r.firstImportedAt = c.createdAt;
    }
  }
  for (const p of pending) {
    const r = row(p.domain);
    if (p.status === "PENDING") r.pending = p._count._all;
    // Dane pozyskaliśmy, gdy worker zapisał kandydata — od tego biegnie miesiąc (art. 14 ust. 3)
    const at = p._min.createdAt;
    if (at && (!r.firstImportedAt || at < r.firstImportedAt)) r.firstImportedAt = at;
  }

  return [...rows.values()].map((r) => {
    const deadline = r.firstImportedAt ? art14Deadline(r.firstImportedAt) : null;
    return { ...r, deadline, overdue: !!deadline && deadline.getTime() < now };
  });
}

export default async function CreatorsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole("ADMIN", "EDITOR");
  const sp = await searchParams;
  const view: View = VIEWS.find((v) => v.value === sp.view)?.value ?? "all";

  const all = await loadRows();
  const counts: Record<View, number> = {
    all: all.length,
    todo: all.filter(needsNotice).length,
    affiliate: all.filter((r) => r.hasAffiliateProgram).length,
    blocked: all.filter((r) => r.optedOutAt).length,
  };
  const visible = all
    .filter((r) =>
      view === "todo"
        ? needsNotice(r)
        : view === "affiliate"
          ? r.hasAffiliateProgram
          : view === "blocked"
            ? !!r.optedOutAt
            : true,
    )
    .sort(
      (a, b) =>
        Number(needsNotice(b)) - Number(needsNotice(a)) ||
        b.clicks30 - a.clicks30 ||
        b.published - a.published ||
        a.domain.localeCompare(b.domain),
    )
    .slice(0, 300);

  const emailReady = isEmailConfigured();

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Twórcy</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Domeny, z których pochodzą kursy. Po opublikowaniu pierwszego kursu z importu mamy
          miesiąc na wysłanie twórcy informacji z art. 14 RODO. Sprzeciw wycofuje kursy domeny z
          katalogu i blokuje ponowny import.
        </p>
        {!emailReady && (
          <p className="text-sm text-amber-600 dark:text-amber-400 mt-2">
            Wysyłka e-mail nie jest skonfigurowana (AUTH_RESEND_KEY) — informacji nie da się wysłać.
          </p>
        )}
      </header>

      <div className="flex gap-1 rounded-md border border-border p-0.5 text-sm w-fit flex-wrap">
        {VIEWS.map((v) => (
          <Link
            key={v.value}
            href={`/admin/tworcy?view=${v.value}`}
            className={`rounded px-3 py-1 transition-colors ${
              view === v.value
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {v.label} <span className="opacity-60">{counts[v.value]}</span>
          </Link>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center text-muted-foreground">
          Brak domen w tym widoku.
        </div>
      ) : (
        <ul className="space-y-3">
          {visible.map((r) => {
            const { deadline, overdue } = r;
            return (
              <li key={r.domain} className="rounded-lg border border-border bg-card p-4 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <h3 className="font-semibold leading-tight">
                      <a
                        href={`https://${r.domain}`}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="hover:underline underline-offset-4"
                      >
                        {r.domain} ↗
                      </a>
                      {r.name && (
                        <span className="ml-2 font-normal text-muted-foreground">{r.name}</span>
                      )}
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      {[
                        `${r.published} opublikowanych`,
                        r.drafts ? `${r.drafts} szkiców` : null,
                        r.pending ? `${r.pending} w kolejce importu` : null,
                        `${r.clicks30} kliknięć / 30 dni`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                      {r.salesEngine && <span>silnik: {r.salesEngine}</span>}
                      {r.hasAffiliateProgram && (
                        <span className="rounded bg-primary/15 px-1.5 py-0.5">
                          program partnerski
                          {r.affiliateProgramUrl && (
                            <>
                              {" "}
                              <a
                                href={r.affiliateProgramUrl}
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
                      <span>e-mail: {r.contactEmail ?? "brak"}</span>
                    </div>
                    <p className="text-xs">
                      {r.optedOutAt ? (
                        <span className="text-destructive">
                          Sprzeciw {dateFmt.format(r.optedOutAt)}
                          {r.optOutNote ? ` — ${r.optOutNote}` : ""}
                        </span>
                      ) : r.art14NoticeSentAt ? (
                        <span className="text-muted-foreground">
                          Informację z art. 14 wysłano {dateFmt.format(r.art14NoticeSentAt)}
                        </span>
                      ) : needsNotice(r) ? (
                        <span className={overdue ? "text-destructive" : "text-amber-600 dark:text-amber-400"}>
                          Informacja z art. 14 do wysłania
                          {deadline ? ` do ${dateFmt.format(deadline)}` : ""}
                          {overdue ? " — po terminie" : ""}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <CreatorSiteActions
                    domain={r.domain}
                    contactEmail={r.contactEmail}
                    optedOut={!!r.optedOutAt}
                    canSendNotice={emailReady && needsNotice(r) && !!r.contactEmail}
                    isAdmin={user.role === "ADMIN"}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
