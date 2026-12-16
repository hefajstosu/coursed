import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { LIMITS, rateLimit } from "@/lib/rate-limit";

const sha256 = (s: string) => createHash("sha256").update(s).digest();

/**
 * Sprawdza `Authorization: Bearer <INGEST_TOKEN>` dla endpointów workera importu.
 * Zwraca odpowiedź błędu albo `null`, gdy token jest poprawny. Bez ustawionego
 * INGEST_TOKEN endpointy są wyłączone (503), a nie otwarte.
 */
export function checkIngestToken(req: Request): Response | null {
  const expected = process.env.INGEST_TOKEN;
  if (!expected) return Response.json({ error: "ingest_disabled" }, { status: 503 });

  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  // Porównanie skrótów: stała długość, więc timingSafeEqual nie zdradza długości tokenu
  if (!token || !timingSafeEqual(sha256(token), sha256(expected))) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}

/**
 * Token + limit zapytań. Limit jest wspólny dla całego workera (jeden token), więc
 * zapętlony przebieg nie zaleje bazy ani kolejki redakcji.
 */
export async function guardIngest(req: Request): Promise<Response | null> {
  const denied = checkIngestToken(req);
  if (denied) return denied;

  const rl = await rateLimit("ingest", LIMITS.ingest);
  if (!rl.ok) {
    const retryAfter = Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000));
    return Response.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }
  return null;
}
