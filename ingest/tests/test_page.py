from coursed_ingest.page import jsonld_offers, parse_page, summary_for_llm

from .conftest import html_fixture

URL = "https://akademiatabel.pl/kurs/excel-analityk/"


def test_publigo_page_basics() -> None:
    page = parse_page(html_fixture("publigo_course.html"), URL)
    assert page.title == "Excel w pracy analityka – kurs online | Akademia Tabel"
    assert page.h1 == "Excel w pracy analityka"
    assert page.lang == "pl-PL"
    assert page.canonical == "https://akademiatabel.pl/kurs/excel-analityk/"
    assert page.og["og:site_name"] == "Akademia Tabel"
    assert page.prices_pln == [597.0, 497.0]
    assert not page.tdm_reserved


def test_visible_text_skips_scripts_and_navigation() -> None:
    page = parse_page(html_fixture("publigo_course.html"), URL)
    assert "Anna Kowalska" in page.text
    assert "dataLayer" not in page.text
    assert "Start" not in page.text.split("\n")[0]


def test_links_are_absolute() -> None:
    page = parse_page(html_fixture("publigo_course.html"), URL)
    hrefs = {link.href for link in page.links}
    assert "https://akademiatabel.pl/regulamin/" in hrefs


def test_jsonld_graph_is_flattened_and_bad_json_ignored() -> None:
    page = parse_page(html_fixture("woocommerce_learndash.html"), "https://szkolakadru.pl/kurs")
    offers = jsonld_offers(page)
    assert len(offers) == 1
    assert offers[0]["name"] == "Fotografia mobilna od zera"


def test_tdm_meta() -> None:
    page = parse_page(html_fixture("tdm_reserved.html"), "https://copy.pl/kurs")
    assert page.tdm_reserved


def test_summary_omits_image_and_empty_fields() -> None:
    summary = summary_for_llm(parse_page(html_fixture("publigo_course.html"), URL))
    assert "og:image" not in summary["openGraph"]
    assert summary["pricesFoundPLN"] == [497.0, 597.0]
    assert "jsonLd" not in summary
