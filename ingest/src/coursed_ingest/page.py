"""Deterministyczna ekstrakcja ze strony: meta, OpenGraph, JSON-LD, rel=canonical, tekst.

To, co da się odczytać bez modelu, idzie do LLM jako podpowiedź, a czysty tekst strony
jako główne wejście. Polskie strony rzadko mają poprawny schema.org `Course`
(plan-dane.md 3.6), więc JSON-LD to dodatek, nie podstawa.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urljoin

from selectolax.lexbor import LexborHTMLParser as HTMLParser
from selectolax.lexbor import LexborNode as Node

# Elementy, które nie niosą treści oferty
_NOISE = (
    "script, style, noscript, template, svg, iframe, form, nav, footer, header [role=navigation]"
)

_PRICE_RE = re.compile(r"(?<![\w,.])(\d{1,3}(?:[  .]\d{3})*|\d+)(?:[,.](\d{2}))?\s?(zł|PLN|pln)\b")
_WS_RE = re.compile(r"[ \t ]+")
_BLANK_LINES_RE = re.compile(r"\n{3,}")
_EMAIL_RE = re.compile(r"[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}", re.IGNORECASE)
# Adresy, które nie są kontaktem z twórcą (zasoby @2x, przykłady, systemowe)
_EMAIL_IGNORE = re.compile(
    r"\.(png|jpe?g|gif|webp|svg)$|@(example|sentry|wixpress|domain)\.|^(no-?reply)@",
    re.IGNORECASE,
)


@dataclass
class Link:
    href: str
    text: str


@dataclass
class Page:
    url: str
    title: str | None = None
    h1: str | None = None
    meta_description: str | None = None
    lang: str | None = None
    canonical: str | None = None
    og: dict[str, str] = field(default_factory=dict)
    jsonld: list[dict[str, Any]] = field(default_factory=list)
    tdm_reserved: bool = False
    text: str = ""
    links: list[Link] = field(default_factory=list)
    prices_pln: list[float] = field(default_factory=list)
    emails: list[str] = field(default_factory=list)


def _clean(s: str | None) -> str | None:
    if s is None:
        return None
    s = _WS_RE.sub(" ", s).strip()
    return s or None


def _meta(tree: HTMLParser, *, name: str | None = None, prop: str | None = None) -> str | None:
    selector = f'meta[name="{name}" i]' if name else f'meta[property="{prop}" i]'
    node = tree.css_first(selector)
    return _clean(node.attributes.get("content")) if node else None


def _flatten_jsonld(data: Any) -> list[dict[str, Any]]:
    """JSON-LD bywa listą, obiektem z @graph albo jednym obiektem — spłaszczamy do listy."""
    out: list[dict[str, Any]] = []
    if isinstance(data, list):
        for item in data:
            out.extend(_flatten_jsonld(item))
    elif isinstance(data, dict):
        if "@graph" in data:
            out.extend(_flatten_jsonld(data["@graph"]))
        else:
            out.append(data)
    return out


def _parse_jsonld(tree: HTMLParser) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for node in tree.css('script[type="application/ld+json"]'):
        raw = node.text(deep=True, strip=True)
        if not raw:
            continue
        try:
            items.extend(_flatten_jsonld(json.loads(raw)))
        except json.JSONDecodeError:
            continue
    return items


def _visible_text(tree: HTMLParser) -> str:
    body = tree.body
    if body is None:
        return ""
    clone = HTMLParser(body.html or "")
    for node in clone.css(_NOISE):
        node.decompose()
    root = clone.body
    if root is None:
        return ""
    text = root.text(separator="\n", strip=True)
    lines = [_WS_RE.sub(" ", line).strip() for line in text.splitlines()]
    return _BLANK_LINES_RE.sub("\n\n", "\n".join(line for line in lines if line))


def _parse_price(match: re.Match[str]) -> float | None:
    whole = re.sub(r"[  .]", "", match.group(1))
    try:
        return float(f"{whole}.{match.group(2) or '00'}")
    except ValueError:
        return None


def _links(tree: HTMLParser, base_url: str) -> list[Link]:
    out: list[Link] = []
    for a in tree.css("a[href]"):
        href = (a.attributes.get("href") or "").strip()
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        out.append(Link(href=urljoin(base_url, href), text=_clean(a.text(deep=True)) or ""))
    return out


def _emails(tree: HTMLParser) -> list[str]:
    """Publiczne adresy e-mail z całej strony (także ze stopki): mailto, potem tekst."""
    found = [
        (a.attributes.get("href") or "")[7:].split("?")[0] for a in tree.css('a[href^="mailto:" i]')
    ]
    body = tree.body
    if body is not None:
        found.extend(_EMAIL_RE.findall(body.text(separator=" ")))
    out: list[str] = []
    for raw in found:
        email = raw.strip().lower()
        if _EMAIL_RE.fullmatch(email) and not _EMAIL_IGNORE.search(email) and email not in out:
            out.append(email)
    return out


def contact_email(page: Page, site_domain: str) -> str | None:
    """Adres kontaktowy twórcy; pierwszeństwo ma adres w domenie strony (kontakt@, biuro@…)."""

    def same_site(email: str) -> bool:
        mail_domain = email.rsplit("@", 1)[1]
        return site_domain == mail_domain or site_domain.endswith("." + mail_domain)

    same = [e for e in page.emails if same_site(e)]
    candidates = same or page.emails
    return candidates[0] if candidates else None


def _attr(node: Node | None, name: str) -> str | None:
    return _clean(node.attributes.get(name)) if node else None


def parse_page(html: str, url: str) -> Page:
    tree = HTMLParser(html)
    page = Page(url=url)

    title_node = tree.css_first("title")
    page.title = _clean(title_node.text()) if title_node else None
    h1 = tree.css_first("h1")
    page.h1 = _clean(h1.text(deep=True)) if h1 else None
    page.meta_description = _meta(tree, name="description")
    page.lang = _attr(tree.css_first("html"), "lang")

    canonical = _attr(tree.css_first('link[rel="canonical" i]'), "href")
    page.canonical = urljoin(url, canonical) if canonical else None

    for node in tree.css('meta[property^="og:"]'):
        prop = node.attributes.get("property")
        content = _clean(node.attributes.get("content"))
        if prop and content and prop not in page.og:
            page.og[prop] = content

    page.jsonld = _parse_jsonld(tree)
    # TDMRep (W3C CG): <meta name="tdm-reservation" content="1"> zastrzega eksplorację
    page.tdm_reserved = _meta(tree, name="tdm-reservation") == "1"
    page.links = _links(tree, url)
    page.emails = _emails(tree)
    page.text = _visible_text(tree)
    page.prices_pln = [
        p for m in _PRICE_RE.finditer(page.text) if (p := _parse_price(m)) is not None
    ]
    return page


def _types(item: dict[str, Any]) -> set[str]:
    t = item.get("@type")
    values = t if isinstance(t, list) else [t]
    return {str(v) for v in values if v}


def jsonld_offers(page: Page) -> list[dict[str, Any]]:
    """Obiekty Course / Product / Event (z ofertami) z JSON-LD — podpowiedź dla modelu."""
    wanted = {"Course", "Product", "Event", "EducationEvent", "CourseInstance"}
    return [item for item in page.jsonld if _types(item) & wanted]


def summary_for_llm(page: Page) -> dict[str, Any]:
    """Zwięzłe, deterministyczne fakty o stronie dołączane do promptu."""
    data: dict[str, Any] = {
        "url": page.url,
        "title": page.title,
        "h1": page.h1,
        "metaDescription": page.meta_description,
        "lang": page.lang,
        "openGraph": {k: v for k, v in page.og.items() if k != "og:image"},
        "pricesFoundPLN": sorted(set(page.prices_pln))[:10],
    }
    offers = jsonld_offers(page)
    if offers:
        data["jsonLd"] = offers[:3]
    return {k: v for k, v in data.items() if v not in (None, {}, [])}
