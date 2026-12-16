import { guardIngest } from "@/lib/ingest-auth";
import { ingestLookupSchema } from "@/schemas/ingest";
import { lookupUrls } from "@/server/ingest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Worker pyta, które URL-e już znamy (kurs, kandydat, pominięta strona), zanim je pobierze.
export async function POST(req: Request) {
  const denied = await guardIngest(req);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = ingestLookupSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_payload", issues: parsed.error.issues.slice(0, 20) },
      { status: 422 },
    );
  }

  return Response.json({ results: await lookupUrls(parsed.data) });
}
