// Znormalizowany adres strony kursu — klucz deduplikacji importu (Course.canonicalUrl,
// ImportCandidate.canonicalUrl). Ta sama reguła jest zaimplementowana w workerze
// `ingest/` (canonical.py); zmiany trzeba wprowadzać w obu miejscach.

// Parametry śledzące i partnerskie — nie identyfikują kursu, więc nie mogą wpływać na
// deduplikację. Reflink trzymamy osobno w Course.affiliateUrl.
const DROPPED_PARAMS = new Set([
  "fbclid",
  "gclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "yclid",
  "mc_cid",
  "mc_eid",
  "_ga",
  "_gl",
  "ref",
  "aff",
  "affiliate",
  "partner",
  "pp",
]);

function isDroppedParam(name: string): boolean {
  const key = name.toLowerCase();
  return key.startsWith("utm_") || DROPPED_PARAMS.has(key);
}

/**
 * Zwraca znormalizowany URL albo `null`, gdy wejście nie jest adresem http(s).
 * https, host bez `www.`, bez fragmentu, portu domyślnego, parametrów śledzących
 * i końcowego ukośnika; pozostałe parametry posortowane.
 */
export function canonicalizeUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const port = url.port && url.port !== "80" && url.port !== "443" ? `:${url.port}` : "";

  let path = url.pathname.replace(/\/{2,}/g, "/");
  if (path.length > 1) path = path.replace(/\/+$/, "");

  const params = [...url.searchParams.entries()]
    .filter(([name]) => !isDroppedParam(name))
    .sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
  const query = params.length > 0 ? `?${new URLSearchParams(params).toString()}` : "";

  return `https://${host}${port}${path === "/" ? "" : path}${query}`;
}

/** Domena bez `www.` (do grupowania kandydatów w panelu). */
export function urlDomain(canonicalUrl: string): string {
  return new URL(canonicalUrl).hostname;
}
