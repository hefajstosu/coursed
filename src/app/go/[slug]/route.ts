import { after } from "next/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Crawlery i podglądy linków nie są kliknięciami — nie liczymy ich.
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|whatsapp|curl|wget|python-|headless/i;

/**
 * „Przejdź do kursu”: 302 na link partnerski albo oficjalny, z licznikiem kliknięć.
 * Reflink nie wpływa na nic poza tym przekierowaniem (oceny, kolejność, polecane).
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const course = await db.course.findUnique({
    where: { slug },
    select: {
      id: true,
      status: true,
      officialUrl: true,
      affiliateUrl: true,
      mergedInto: { select: { slug: true } },
    },
  });

  if (course?.status === "MERGED" && course.mergedInto) {
    return Response.redirect(new URL(`/go/${course.mergedInto.slug}`, req.url), 308);
  }

  const target = course?.status === "PUBLISHED" ? (course.affiliateUrl ?? course.officialUrl) : null;
  if (!course || !target) {
    return Response.json({ error: "not_found" }, { status: 404 });
  }

  const ua = req.headers.get("user-agent") ?? "";
  if (!BOT_UA.test(ua)) {
    const isAffiliate = Boolean(course.affiliateUrl);
    after(() =>
      db.outboundClick
        .create({ data: { courseId: course.id, isAffiliate } })
        .catch((e) => console.error("outboundClick", e)),
    );
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: target,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
