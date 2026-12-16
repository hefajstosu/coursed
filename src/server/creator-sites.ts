import "server-only";
import type { Prisma } from "@/generated/prisma/client";

/** Kursy, których canonicalUrl leży w danej domenie (host bez www, jak CreatorSite.domain). */
export function courseDomainWhere(domain: string): Prisma.CourseWhereInput {
  return {
    OR: [
      { canonicalUrl: `https://${domain}` },
      { canonicalUrl: { startsWith: `https://${domain}/` } },
      { canonicalUrl: { startsWith: `https://${domain}?` } },
      { canonicalUrl: { startsWith: `https://${domain}:` } },
    ],
  };
}

/** Termin na informację z art. 14 RODO: miesiąc od pozyskania danych (pierwszy kurs). */
export function art14Deadline(firstCourseAt: Date): Date {
  const d = new Date(firstCourseAt);
  d.setMonth(d.getMonth() + 1);
  return d;
}
