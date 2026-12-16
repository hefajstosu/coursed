"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { art14NoticeEmail, isEmailConfigured, sendEmail } from "@/lib/mailer";
import { courseDomainWhere } from "@/server/creator-sites";

export type CreatorActionResult = { ok: true; message?: string } | { ok: false; error: string };

const CONTACT_EMAIL = "kontakt@coursed.pl";

const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9.-]+\.[a-z0-9-]+$/, "Nieprawidłowa domena");

const fail = (e: unknown): CreatorActionResult => ({
  ok: false,
  error: e instanceof z.ZodError ? e.issues[0].message : e instanceof Error ? e.message : "Nieznany błąd",
});

function revalidate() {
  revalidatePath("/admin/tworcy");
  revalidatePath("/admin/import");
  revalidatePath("/kursy");
}

/**
 * Sprzeciw twórcy (art. 21 RODO) albo prośba o usunięcie: kursy domeny bez właściciela
 * wracają do szkiców (znikają z katalogu, ale oceny i historia zostają), oczekujący
 * kandydaci są pomijani, a worker i API nie przyjmą już nic z tej domeny.
 * Kursy przejęte przez zweryfikowanego właściciela zostają — to jego decyzja.
 */
export async function optOutCreatorSite(input: {
  domain: string;
  note?: string;
}): Promise<CreatorActionResult> {
  try {
    const actor = await requireRole("ADMIN");
    const domain = domainSchema.parse(input.domain);
    const note = z.string().trim().max(500).optional().parse(input.note) || null;
    const courseWhere = courseDomainWhere(domain);

    const [site, courses, candidates] = await db.$transaction([
      db.creatorSite.upsert({
        where: { domain },
        create: { domain, optedOutAt: new Date(), optOutNote: note },
        update: { optedOutAt: new Date(), optOutNote: note },
      }),
      db.course.updateMany({
        where: { ...courseWhere, ownerId: null, status: "PUBLISHED" },
        data: { status: "DRAFT" },
      }),
      db.importCandidate.updateMany({
        where: { domain, status: "PENDING" },
        data: { status: "IGNORED", ignoreReason: "OPTED_OUT" },
      }),
    ]);

    await logAudit({
      actorId: actor.id,
      action: "creator.opt_out",
      entity: "CreatorSite",
      entityId: site.id,
      diff: { domain, note, unpublished: courses.count, candidatesIgnored: candidates.count },
    });
    revalidate();
    return {
      ok: true,
      message: `Zablokowano ${domain}: wycofano ${courses.count} kursów, pominięto ${candidates.count} kandydatów.`,
    };
  } catch (e) {
    return fail(e);
  }
}

/** Cofnięcie blokady (np. twórca zmienił zdanie). Kursów nie publikuje z powrotem. */
export async function revokeOptOut(input: { domain: string }): Promise<CreatorActionResult> {
  try {
    const actor = await requireRole("ADMIN");
    const domain = domainSchema.parse(input.domain);
    const site = await db.creatorSite.update({
      where: { domain },
      data: { optedOutAt: null, optOutNote: null },
    });
    await logAudit({
      actorId: actor.id,
      action: "creator.opt_out_revoke",
      entity: "CreatorSite",
      entityId: site.id,
      diff: { domain },
    });
    revalidate();
    return { ok: true, message: "Blokada zdjęta. Kursy domeny trzeba opublikować ręcznie." };
  } catch (e) {
    return fail(e);
  }
}

export async function setCreatorContactEmail(input: {
  domain: string;
  email: string;
}): Promise<CreatorActionResult> {
  try {
    const actor = await requireRole("ADMIN", "EDITOR");
    const domain = domainSchema.parse(input.domain);
    const email = z.union([z.literal(""), z.string().trim().toLowerCase().email()]).parse(input.email);
    const site = await db.creatorSite.upsert({
      where: { domain },
      create: { domain, contactEmail: email || null },
      update: { contactEmail: email || null },
    });
    await logAudit({
      actorId: actor.id,
      action: "creator.contact_email",
      entity: "CreatorSite",
      entityId: site.id,
      diff: { domain },
    });
    revalidate();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Wysyła twórcy informację z art. 14 RODO o kursach domeny opublikowanych w katalogu
 * i odnotowuje datę. Ręcznie z panelu, dopóki treść nie zostanie zatwierdzona do
 * automatycznej wysyłki (plan-dane.md 11, decyzja 5).
 */
export async function sendArt14Notice(input: { domain: string }): Promise<CreatorActionResult> {
  try {
    const actor = await requireRole("ADMIN");
    const domain = domainSchema.parse(input.domain);
    const site = await db.creatorSite.findUnique({ where: { domain } });
    if (!site) throw new Error("Nie znamy tej domeny.");
    if (site.optedOutAt) throw new Error("Domena jest zablokowana po sprzeciwie.");
    if (!site.contactEmail) throw new Error("Brak adresu kontaktowego — uzupełnij go najpierw.");
    if (!isEmailConfigured()) throw new Error("Wysyłka e-mail nie jest skonfigurowana (Resend).");

    const courses = await db.course.findMany({
      where: { ...(courseDomainWhere(domain)), status: "PUBLISHED" },
      select: { title: true, slug: true },
      orderBy: { createdAt: "asc" },
    });
    if (courses.length === 0) throw new Error("Domena nie ma opublikowanych kursów.");

    const mail = art14NoticeEmail({ domain, courses, contactEmail: CONTACT_EMAIL });
    const sent = await sendEmail({ to: site.contactEmail, replyTo: CONTACT_EMAIL, ...mail });
    if (!sent) throw new Error("Resend odrzucił wiadomość — szczegóły w logach serwera.");

    await db.creatorSite.update({ where: { domain }, data: { art14NoticeSentAt: new Date() } });
    await logAudit({
      actorId: actor.id,
      action: "creator.art14_notice",
      entity: "CreatorSite",
      entityId: site.id,
      diff: { domain, courses: courses.length },
    });
    revalidate();
    return { ok: true, message: `Wysłano do ${site.contactEmail}.` };
  } catch (e) {
    return fail(e);
  }
}
