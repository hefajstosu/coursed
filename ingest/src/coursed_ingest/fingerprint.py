"""Rozpoznanie silnika sprzedaży, programu partnerskiego i sygnałów „to oferta kursu”.

Tabela odcisków: plan-dane.md 4.4. Sygnały odsiewają blogi i artykuły, zanim strona
trafi do LLM — najtańsze tokeny to te niewysłane.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from .page import Page

# (nazwa, wzorce w surowym HTML). Kolejność = priorytet przy kilku trafieniach.
ENGINES: list[tuple[str, tuple[str, ...]]] = [
    ("publigo", ("/wp-content/plugins/wp-idea/", "bpmj_eddcm", "bpmj_eddpayu", "publigo")),
    ("easycart", ("app.easycart.pl", "cart.easy.tools", "assets.easy.tools", "easl.ink")),
    ("teachable", ("teachablecdn.com", ".teachable.com")),
    ("thinkific", ("cdn.thinkific.com", "window.thinkific")),
    ("kajabi", ("kajabi-cdn.com", ".mykajabi.com")),
    ("learnworlds", ("cdn.mycourse.app", ".mycourse.app")),
    ("systeme", (".systeme.io", "systeme.io/")),
    ("podia", ("app.podia.com", "podia.com/")),
]
LMS_PLUGINS: list[tuple[str, str]] = [
    ("learndash", "/plugins/sfwd-lms/"),
    ("tutor", "/plugins/tutor/"),
    ("lifterlms", "/plugins/lifterlms/"),
    ("masterstudy", "/plugins/masterstudy-lms"),
]

# Publigo dokłada ten skrypt tylko przy włączonym programie partnerskim
_PUBLIGO_AFFILIATE = "wpi_affiliate_program"
_AFFILIATE_TEXT = re.compile(
    r"program\w* partnersk|program\w* afiliac|zostań partnerem|zostan partnerem|"
    r"affiliate program|become an affiliate|poleć i zarabiaj|polecaj i zarabiaj",
    re.IGNORECASE,
)
# Sam „/partnerzy” to zwykle lista partnerów biznesowych, nie program — stąd węższy wzorzec
_AFFILIATE_HREF = re.compile(r"program[-_]?partnersk|afiliac|affiliate", re.IGNORECASE)

_BUY_TEXT = re.compile(
    r"\b(kup(uję| teraz| kurs| dostęp)?|zamawiam|zamów|do koszyka|dodaj do koszyka|"
    r"zapisz(uję)? się|dołącz(am)?( teraz| do kursu)?|chcę dołączyć|chcę kurs|"
    r"rezerwuj|buy now|enroll|enrol|get access|join now)\b",
    re.IGNORECASE,
)
_COURSE_WORDS = re.compile(
    r"\b(kurs\w*|szkoleni\w*|moduł\w*|lekcj\w*|webinar\w*|warsztat\w*|"
    r"dostęp do (kursu|materiałów|platformy)|certyfikat\w*|masterclass|akademi\w*|"
    r"bootcamp\w*|program kursu|courses?|lessons?|modules?|workshops?|masterclass)\b",
    re.IGNORECASE,
)
_CHECKOUT_HREF = re.compile(
    r"add-to-cart=|/zamowienie|/koszyk|/checkout|/cart|/enroll|/offers/[^/]+/checkout|"
    r"easycart\.pl|cart\.easy\.tools|/order",
    re.IGNORECASE,
)


@dataclass
class Fingerprint:
    engine: str | None = None
    has_affiliate_program: bool = False
    affiliate_program_url: str | None = None
    has_price: bool = False
    has_buy_button: bool = False
    has_checkout_link: bool = False
    course_word_hits: int = 0
    reasons: list[str] = field(default_factory=list)

    @property
    def score(self) -> int:
        return (
            (2 if self.engine else 0)
            + (2 if self.has_price else 0)
            + (1 if self.has_buy_button else 0)
            + (2 if self.has_checkout_link else 0)
            + min(self.course_word_hits, 3)
        )

    @property
    def looks_like_offer(self) -> bool:
        """Czy strona warta jest wywołania LLM. Próg celowo niski: lepiej zapłacić
        za jedną zbędną ekstrakcję niż zgubić kurs. Ale bez ceny, koszyka ani silnika
        sprzedaży to artykuł o kursach, nie oferta (np. blogi poradnikowe)."""
        hard_signal = self.has_price or self.has_checkout_link or self.engine is not None
        return hard_signal and self.course_word_hits > 0 and self.score >= 4


def detect_engine(html_lower: str) -> str | None:
    engine = next((name for name, pats in ENGINES if any(p in html_lower for p in pats)), None)
    lms = next((name for name, pat in LMS_PLUGINS if pat in html_lower), None)
    if lms:
        woo = "woocommerce" in html_lower
        base = engine or ("woocommerce" if woo else "wordpress")
        return f"{base}+{lms}"
    if engine:
        return engine
    if 'content="woocommerce' in html_lower or "/plugins/woocommerce/" in html_lower:
        return "woocommerce"
    return None


def fingerprint(html: str, page: Page) -> Fingerprint:
    lower = html.lower()
    fp = Fingerprint(engine=detect_engine(lower))
    if fp.engine:
        fp.reasons.append(f"engine:{fp.engine}")

    if _PUBLIGO_AFFILIATE in lower:
        fp.has_affiliate_program = True
        fp.reasons.append("affiliate:publigo-module")
    for link in page.links:
        if _AFFILIATE_TEXT.search(link.text) or _AFFILIATE_HREF.search(link.href):
            fp.has_affiliate_program = True
            fp.affiliate_program_url = fp.affiliate_program_url or link.href
            fp.reasons.append("affiliate:link")
            break

    fp.has_price = bool(page.prices_pln)
    fp.has_buy_button = any(_BUY_TEXT.search(link.text) for link in page.links) or bool(
        _BUY_TEXT.search(page.text[:20_000])
    )
    fp.has_checkout_link = any(_CHECKOUT_HREF.search(link.href) for link in page.links)
    fp.course_word_hits = len(_COURSE_WORDS.findall(" ".join(filter(None, [page.title, page.h1]))))
    # W treści słowa typu „kurs” padają też na blogach — liczą się słabiej niż w tytule
    fp.course_word_hits += min(len(_COURSE_WORDS.findall(page.text[:20_000])), 6) // 2

    for flag in ("has_price", "has_buy_button", "has_checkout_link"):
        if getattr(fp, flag):
            fp.reasons.append(flag)
    fp.reasons.append(f"course_words:{fp.course_word_hits}")
    return fp
