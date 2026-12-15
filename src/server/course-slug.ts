import "server-only";
import { db } from "@/lib/db";
import { slugify } from "@/lib/slug";

/**
 * Wolny slug kursu na bazie tytułu: `tytul`, `tytul-2`, `tytul-3`…
 * Po 50 kolizjach dokleja fragment `fallbackId`, żeby nie odpytywać bazy w nieskończoność.
 */
export async function uniqueCourseSlug(title: string, fallbackId: string): Promise<string> {
  const suffix = fallbackId.slice(0, 6);
  const base = slugify(title) || `kurs-${suffix}`;
  let slug = base;
  let n = 1;
  while (await db.course.findUnique({ where: { slug }, select: { id: true } })) {
    n += 1;
    if (n > 50) return `${base}-${suffix}`;
    slug = `${base}-${n}`;
  }
  return slug;
}
