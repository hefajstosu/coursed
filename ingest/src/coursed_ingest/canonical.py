"""Normalizacja URL — klucz deduplikacji kandydatów i kursów.

Odwzorowanie 1:1 `src/lib/canonical-url.ts` z aplikacji Next.js. Serwer i tak normalizuje
adres sam, ale worker potrzebuje tego samego klucza, żeby deduplikować przed pobraniem
strony. Obie implementacje testuje wspólny plik `test/fixtures/canonical-urls.json`.
"""

from __future__ import annotations

from urllib.parse import parse_qsl, quote_plus, urlsplit

# Parametry śledzące i partnerskie — nie identyfikują kursu.
DROPPED_PARAMS = frozenset(
    {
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
        "affiliate_id",
        "partner",
        "pp",
        "afp",  # Publigo
        "afp-campaign",
        "sa",  # Systeme.io
        "affcode",  # Teachable
        "coupon",
        "coupon_code",
    }
)

# Znaki, które parser WHATWG (new URL w JS) koduje w ścieżce; resztę ASCII zostawia.
_PATH_ENCODE = frozenset(' "<>`{}')


def _is_dropped(name: str) -> bool:
    key = name.lower()
    return key.startswith("utm_") or key in DROPPED_PARAMS


def _encode_path(path: str) -> str:
    out: list[str] = []
    for ch in path:
        code = ord(ch)
        if code < 0x20 or code == 0x7F or code > 0x7E or ch in _PATH_ENCODE:
            out.extend(f"%{b:02X}" for b in ch.encode("utf-8"))
        else:
            out.append(ch)
    return "".join(out)


def _remove_dot_segments(path: str) -> str:
    segments: list[str] = []
    parts = path.split("/")
    for i, seg in enumerate(parts):
        last = i == len(parts) - 1
        if seg in (".", "%2e", "%2E"):
            if last:
                segments.append("")
        elif seg in ("..", ".%2e", ".%2E", "%2e.", "%2E.", "%2e%2e", "%2E%2E"):
            if len(segments) > 1:
                segments.pop()
            if last:
                segments.append("")
        else:
            segments.append(seg)
    return "/".join(segments)


def _form_encode(value: str) -> str:
    # application/x-www-form-urlencoded jak URLSearchParams: bezpieczne tylko A-Z a-z 0-9 * - . _
    return quote_plus(value, safe="*").replace("~", "%7E")


def canonicalize_url(raw: str) -> str | None:
    """Znormalizowany URL albo None, gdy wejście nie jest adresem http(s).

    https, host bez `www.`, bez fragmentu, portu domyślnego, parametrów śledzących
    i końcowego ukośnika; pozostałe parametry posortowane.
    """
    try:
        parts = urlsplit(raw.strip())
        port = parts.port
    except ValueError:
        return None
    if parts.scheme.lower() not in ("http", "https") or not parts.hostname:
        return None

    try:
        host = parts.hostname.encode("idna").decode("ascii").lower()
    except UnicodeError:
        return None
    host = host.removeprefix("www.")
    port_part = f":{port}" if port is not None and port not in (80, 443) else ""

    path = _encode_path(_remove_dot_segments(parts.path or "/"))
    while "//" in path:
        path = path.replace("//", "/")
    if len(path) > 1:
        path = path.rstrip("/") or "/"

    params = [
        (name, value)
        for name, value in parse_qsl(parts.query, keep_blank_values=True)
        if not _is_dropped(name)
    ]
    params.sort()
    query = (
        "?" + "&".join(f"{_form_encode(n)}={_form_encode(v)}" for n, v in params) if params else ""
    )

    return f"https://{host}{port_part}{'' if path == '/' else path}{query}"


def url_domain(canonical_url: str) -> str:
    """Domena bez `www.` (do grupowania i limitów na domenę)."""
    return urlsplit(canonical_url).hostname or ""
