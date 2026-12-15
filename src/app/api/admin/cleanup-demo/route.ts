// TYMCZASOWY endpoint: usuwa z produkcji dane demo wgrane 2026-09-15 przez /api/admin/reseed
// (20 fikcyjnych kursów i 7 kont *.demo@coursed.pl razem z ich ocenami i opiniami).
// Kategorie zostają. Zabezpieczony nagłówkiem `x-cleanup-token` == process.env.CLEANUP_TOKEN.
// Domyślnie tylko raport (dry run); usuwa dopiero przy body {"execute": true}.
// Po użyciu ten plik oraz zmienna CLEANUP_TOKEN są usuwane.
import { createHash, timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DEMO_COURSE_SLUGS = [
  "vue-3-od-podstaw",
  "typescript-zaawansowany",
  "nextjs-16-app-router",
  "go-dla-backend-developerow",
  "docker-kubernetes-od-zera",
  "postgresql-dla-programistow",
  "wprowadzenie-do-machine-learning",
  "deep-learning-pytorch",
  "llm-budowa-aplikacji-ai",
  "scrum-agile-zarzadzanie-projektami",
  "sprzedaz-b2b-od-podstaw",
  "facebook-instagram-ads",
  "angielski-konwersacje-c1",
  "niemiecki-od-zera-do-b1",
  "wloski-dla-podroznikow",
  "matura-jezyk-polski",
  "fizyka-maturalna-rozszerzona",
  "chemia-maturalna-pelny-kurs",
  "inwestowanie-w-etf",
  "ethereum-smart-kontrakty",
];

const DEMO_USER_EMAILS = [
  "ola.demo@coursed.pl",
  "michal.demo@coursed.pl",
  "kasia.demo@coursed.pl",
  "piotr.demo@coursed.pl",
  "ania.demo@coursed.pl",
  "tomek.demo@coursed.pl",
  "krytyk.demo@coursed.pl",
];

const sha256 = (s: string) => createHash("sha256").update(s).digest();

function authorized(req: Request): boolean {
  const expected = process.env.CLEANUP_TOKEN;
  const token = req.headers.get("x-cleanup-token");
  return Boolean(expected && token && timingSafeEqual(sha256(token), sha256(expected)));
}

async function inventory() {
  const [demoCourses, demoUsers, otherCourses, usersByRole, blogPosts] = await Promise.all([
    db.course.findMany({
      where: { slug: { in: DEMO_COURSE_SLUGS } },
      select: { id: true, slug: true, status: true },
    }),
    db.user.findMany({
      where: { email: { in: DEMO_USER_EMAILS } },
      select: {
        id: true,
        email: true,
        role: true,
        _count: { select: { ratings: true, reviews: true, blogPosts: true, auditLogs: true } },
      },
    }),
    db.course.findMany({
      where: { slug: { notIn: DEMO_COURSE_SLUGS } },
      select: { slug: true, title: true, status: true, createdAt: true, ratingsCount: true },
      orderBy: { createdAt: "asc" },
    }),
    db.user.groupBy({ by: ["role"], _count: { _all: true } }),
    db.blogPost.count(),
  ]);

  const demoCourseIds = demoCourses.map((c) => c.id);
  const demoUserIds = demoUsers.map((u) => u.id);

  // Treści prawdziwych osób na kursach demo — przepadłyby razem z kursem
  const [realRatingsOnDemo, realReviewsOnDemo, demoRatingsOnReal, demoReviewsOnReal, follows, claims] =
    await Promise.all([
      db.rating.count({ where: { courseId: { in: demoCourseIds }, userId: { notIn: demoUserIds } } }),
      db.review.count({ where: { courseId: { in: demoCourseIds }, userId: { notIn: demoUserIds } } }),
      db.rating.count({ where: { courseId: { notIn: demoCourseIds }, userId: { in: demoUserIds } } }),
      db.review.count({ where: { courseId: { notIn: demoCourseIds }, userId: { in: demoUserIds } } }),
      db.courseFollow.count({ where: { courseId: { in: demoCourseIds } } }),
      db.courseClaim.count({ where: { courseId: { in: demoCourseIds } } }),
    ]);

  return {
    demoCourses: { count: demoCourses.length, nonPublished: demoCourses.filter((c) => c.status !== "PUBLISHED").map((c) => c.slug) },
    demoUsers: demoUsers.map((u) => ({ email: u.email, role: u.role, ...u._count })),
    totals: {
      ratingsOnDemoCourses: await db.rating.count({ where: { courseId: { in: demoCourseIds } } }),
      reviewsOnDemoCourses: await db.review.count({ where: { courseId: { in: demoCourseIds } } }),
    },
    collateral: { realRatingsOnDemo, realReviewsOnDemo, demoRatingsOnReal, demoReviewsOnReal, follows, claims },
    untouched: {
      otherCourses,
      usersByRole: usersByRole.map((r) => ({ role: r.role, count: r._count._all })),
      blogPosts,
    },
    ids: { demoCourseIds, demoUserIds },
  };
}

export async function POST(req: Request) {
  if (!authorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { execute?: boolean };
  const before = await inventory();
  const { ids, ...report } = before;

  if (!body.execute) {
    return Response.json({ dryRun: true, ...report }, { headers: { "Cache-Control": "no-store" } });
  }

  // Kurs → kaskada: oceny, opinie (+ głosy, zgłoszenia, odpowiedzi), kategorie kursu, obserwacje.
  // Użytkownik → kaskada: sesje, konta OAuth i jego pozostałe treści.
  const [courses, users] = await db.$transaction([
    db.course.deleteMany({ where: { id: { in: ids.demoCourseIds } } }),
    db.user.deleteMany({ where: { id: { in: ids.demoUserIds } } }),
  ]);

  revalidatePath("/", "layout");

  const { ids: _afterIds, ...after } = await inventory();
  void _afterIds;
  return Response.json(
    { executed: true, deleted: { courses: courses.count, users: users.count }, before: report, after },
    { headers: { "Cache-Control": "no-store" } },
  );
}
