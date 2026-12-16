import pytest

from coursed_ingest.fingerprint import detect_engine, fingerprint
from coursed_ingest.page import parse_page

from .conftest import html_fixture


def fp_of(name: str, url: str = "https://example.pl/kurs"):  # type: ignore[no-untyped-def]
    html = html_fixture(name)
    return fingerprint(html, parse_page(html, url))


def test_publigo_with_affiliate_program() -> None:
    fp = fp_of("publigo_course.html", "https://akademiatabel.pl/kurs/excel-analityk/")
    assert fp.engine == "publigo"
    assert fp.has_affiliate_program
    assert fp.affiliate_program_url == "https://akademiatabel.pl/program-partnerski/"
    assert fp.has_price and fp.has_buy_button and fp.has_checkout_link
    assert fp.looks_like_offer


def test_woocommerce_learndash() -> None:
    fp = fp_of("woocommerce_learndash.html")
    assert fp.engine == "woocommerce+learndash"
    assert not fp.has_affiliate_program
    assert fp.looks_like_offer


def test_teachable_in_english() -> None:
    fp = fp_of("teachable_course.html")
    assert fp.engine == "teachable"
    assert fp.has_affiliate_program
    assert fp.looks_like_offer


def test_blog_article_is_not_an_offer() -> None:
    fp = fp_of("blog_article.html")
    assert fp.engine is None
    assert not fp.has_price
    assert not fp.looks_like_offer


@pytest.mark.parametrize(
    ("html", "engine"),
    [
        ('<script src="https://app.easycart.pl/x.js">', "easycart"),
        ('<link href="https://kajabi-cdn.com/a.css">', "kajabi"),
        ('<a href="https://kurs.systeme.io/landing">', "systeme"),
        ('<meta name="generator" content="WooCommerce 9.0">', "woocommerce"),
        ('<link href="/wp-content/plugins/tutor/a.css">', "wordpress+tutor"),
        ("<p>zwykła strona</p>", None),
    ],
)
def test_detect_engine(html: str, engine: str | None) -> None:
    assert detect_engine(html.lower()) == engine


def test_partners_page_is_not_an_affiliate_program() -> None:
    html = '<a href="/partnerzy">Nasi partnerzy</a><p>kurs</p>'
    assert not fingerprint(html, parse_page(html, "https://x.pl")).has_affiliate_program


def test_article_about_courses_without_sales_signals() -> None:
    html = (
        "<title>Jak stworzyć kurs online i sprzedać kurs – poradnik</title>"
        "<h1>Jak stworzyć własny kurs internetowy</h1>"
        "<p>Kurs, moduły, lekcje, webinar — wszystko o kursach.</p>"
        '<a href="/oferta">Zamów konsultację</a>'
    )
    fp = fingerprint(html, parse_page(html, "https://firma.pl/blog/kurs"))
    assert fp.has_buy_button and fp.course_word_hits >= 2
    assert not fp.looks_like_offer
