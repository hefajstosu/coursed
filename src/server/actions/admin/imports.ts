"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { ingestCourseSchema } from "@/schemas/ingest";
import { uniqueCourseSlug } from "@/server/course-slug";

export type ImportActionResult =
  | { ok: true; redirectTo?: string }
  | { ok: false; error: string };

const idSchema = z.object({ candidateId: z.string().min(1) });

const fail = (e: unknown): ImportActionResult => ({
  ok: false,
  error: e instanceof Error ? e.message : "Nieznany błąd",
});

function withoutPersonalData(extracted: Prisma.JsonValue): Prisma.InputJsonValue {
  const obj = (extracted ?? {}) as { course?: Record<string, unknown>; signals?: Record<string, unknown> };
  const course = { ...(obj.course ?? {}) };
  delete course.authorName;
  const signals = { ...(obj.signals ?? {}) };
  delete signals.contactEmail;
  return { course, signals } as Prisma.InputJsonValue;
}

async function loadPending(candidateId: string) {
  const c = await db.importCandidate.findUnique({ where: { id: candidateId } });
  if (!c) throw new Error("Kandydat nie istnieje.");
  if (c.status !== "PENDING") throw new Error("Kandydat został już rozpatrzony.");
  return c;
}

/**
 * Tworzy kurs w wersji roboczej z danych kandydata i przenosi redakcję do formularza
 * edycji. Publikacja zawsze jest ręczna — import nigdy nie publikuje sam.
 */
export async function approveImportCandidate(input: {
  candidateId: string;
}): Promise<ImportActionResult> {
  try {
    const actor = await requireRole("ADMIN", "EDITOR");
    const { candidateId } = idSchema.parse(input);
    const cand = await loadPending(candidateId);

    // Kurs mógł zostać dodany ręcznie po przyjęciu kandydata
    const existing = await db.course.findUnique({
      where: { canonicalUrl: cand.canonicalUrl },
      select: { id: true, slug: true },
    });
    if (existing) {
      await db.importCandidate.update({
        where: { id: cand.id },
        data: {
          status: "DUPLICATE",
          courseId: existing.id,
          reviewedById: actor.id,
          reviewedAt: new Date(),
        },
      });
      revalidatePath("/admin/import");
      return { ok: false, error: `Ten kurs jest już w katalogu: /kursy/${existing.slug}` };
    }

    const extracted = cand.extracted as { course?: unknown } | null;
    const parsed = ingestCourseSchema.safeParse(extracted?.course);
    if (!parsed.success) return { ok: false, error: "Dane kandydata są niepoprawne — odrzuć go." };
    const data = parsed.data;

    const categories = data.categorySlugs?.length
      ? await db.category.findMany({
          where: { slug: { in: data.categorySlugs } },
          select: { id: true },
        })
      : [];
    const slug = await uniqueCourseSlug(data.title, cand.id);

    const course = await db.$transaction(async (tx) => {
      const created = await tx.course.create({
        data: {
          title: data.title,
          slug,
          shortDescription: data.shortDescription ?? null,
          description: data.description ?? null,
          authorName: data.authorName ?? null,
          platformName: data.platformName ?? null,
          officialUrl: cand.canonicalUrl,
          canonicalUrl: cand.canonicalUrl,
          priceModel: data.priceModel ?? null,
          language: data.language ?? null,
          level: data.level ?? null,
          format: data.format ?? "ONLINE",
          hasCertificate: data.hasCertificate ?? false,
          location: data.location ?? null,
          source: "IMPORT",
          status: "DRAFT",
          categories: { create: categories.map((c) => ({ categoryId: c.id })) },
        },
      });
      await tx.importCandidate.update({
        where: { id: cand.id },
        data: {
          status: "APPROVED",
          courseId: created.id,
          reviewedById: actor.id,
          reviewedAt: new Date(),
        },
      });
      return created;
    });

    await logAudit({
      actorId: actor.id,
      action: "import.approve",
      entity: "ImportCandidate",
      entityId: cand.id,
      diff: { courseId: course.id, slug: course.slug, url: cand.canonicalUrl },
    });

    revalidatePath("/admin/import");
    revalidatePath("/admin/kursy");
    return { ok: true, redirectTo: `/admin/kursy/${course.id}` };
  } catch (e) {
    return fail(e);
  }
}

const rejectSchema = idSchema.extend({ reason: z.string().trim().max(300).optional() });

export async function rejectImportCandidate(input: {
  candidateId: string;
  reason?: string;
}): Promise<ImportActionResult> {
  try {
    const actor = await requireRole("ADMIN", "EDITOR");
    const { candidateId, reason } = rejectSchema.parse(input);
    const cand = await loadPending(candidateId);

    await db.importCandidate.update({
      where: { id: cand.id },
      data: {
        status: "REJECTED",
        // Odrzucony wpis zostaje tylko jako blokada ponownego importu tego URL-a —
        // dane osobowe (autor) nie są już do niczego potrzebne
        extracted: withoutPersonalData(cand.extracted),
        rejectReason: reason || null,
        reviewedById: actor.id,
        reviewedAt: new Date(),
      },
    });

    await logAudit({
      actorId: actor.id,
      action: "import.reject",
      entity: "ImportCandidate",
      entityId: cand.id,
      diff: { url: cand.canonicalUrl, reason: reason || null },
    });

    revalidatePath("/admin/import");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

const duplicateSchema = idSchema.extend({ courseSlug: z.string().trim().min(1).max(200) });

/** Ten sam kurs jest już w katalogu pod innym adresem (np. inna strona sprzedażowa). */
export async function markImportDuplicate(input: {
  candidateId: string;
  courseSlug: string;
}): Promise<ImportActionResult> {
  try {
    const actor = await requireRole("ADMIN", "EDITOR");
    const { candidateId, courseSlug } = duplicateSchema.parse(input);
    const cand = await loadPending(candidateId);

    const course = await db.course.findUnique({
      where: { slug: courseSlug.replace(/^\/?kursy\//, "") },
      select: { id: true, slug: true },
    });
    if (!course) return { ok: false, error: "Nie ma kursu o takim slugu." };

    await db.importCandidate.update({
      where: { id: cand.id },
      data: {
        status: "DUPLICATE",
        courseId: course.id,
        reviewedById: actor.id,
        reviewedAt: new Date(),
      },
    });

    await logAudit({
      actorId: actor.id,
      action: "import.duplicate",
      entity: "ImportCandidate",
      entityId: cand.id,
      diff: { url: cand.canonicalUrl, courseId: course.id, slug: course.slug },
    });

    revalidatePath("/admin/import");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
