import { checkIngestToken } from "@/lib/ingest-auth";
import { ingestBatchSchema } from "@/schemas/ingest";
import { ingestCandidates } from "@/server/ingest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Worker `ingest/` wysyła tu partie (max 50) kandydatów; trafiają do kolejki /admin/import.
export async function POST(req: Request) {
  const denied = checkIngestToken(req);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = ingestBatchSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_payload", issues: parsed.error.issues.slice(0, 20) },
      { status: 422 },
    );
  }

  const results = await ingestCandidates(parsed.data);
  return Response.json({ results });
}
