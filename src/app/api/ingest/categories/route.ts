import { db } from "@/lib/db";
import { checkIngestToken } from "@/lib/ingest-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Lista kategorii, do których worker (LLM) przypisuje kandydatów po `slug`.
export async function GET(req: Request) {
  const denied = checkIngestToken(req);
  if (denied) return denied;

  const categories = await db.category.findMany({
    orderBy: [{ parentId: "asc" }, { name: "asc" }],
    select: { slug: true, name: true, description: true, parent: { select: { slug: true } } },
  });

  return Response.json({
    categories: categories.map((c) => ({
      slug: c.slug,
      name: c.name,
      description: c.description,
      parentSlug: c.parent?.slug ?? null,
    })),
  });
}
