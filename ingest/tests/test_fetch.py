import time

import httpx
import pytest
import respx

from coursed_ingest.config import Settings
from coursed_ingest.fetch import Fetcher

HTML = {"content-type": "text/html; charset=utf-8"}
SITE = "https://kurs.pl"


def mock_site(robots: httpx.Response | None = None, tdmrep: httpx.Response | None = None) -> None:
    respx.get(f"{SITE}/robots.txt").mock(return_value=robots or httpx.Response(404))
    respx.get(f"{SITE}/.well-known/tdmrep.json").mock(return_value=tdmrep or httpx.Response(404))


@pytest.fixture
async def fetcher(settings: Settings):  # type: ignore[no-untyped-def]
    f = Fetcher(settings)
    yield f
    await f.aclose()


@respx.mock
async def test_fetches_html_and_sends_user_agent(fetcher: Fetcher) -> None:
    mock_site()
    route = respx.get(f"{SITE}/excel").mock(
        return_value=httpx.Response(200, headers=HTML, text="<h1>Kurs</h1>")
    )
    result = await fetcher.fetch(f"{SITE}/excel")
    assert result.status == "ok"
    assert result.html == "<h1>Kurs</h1>"
    assert route.calls[0].request.headers["user-agent"].startswith("coursedbot/1.0")


@respx.mock
async def test_respects_robots_txt(fetcher: Fetcher) -> None:
    mock_site(robots=httpx.Response(200, text="User-agent: coursedbot\nDisallow: /prywatne/\n"))
    page = respx.get(f"{SITE}/prywatne/kurs").mock(return_value=httpx.Response(200, headers=HTML))
    result = await fetcher.fetch(f"{SITE}/prywatne/kurs")
    assert result.status == "robots"
    assert not page.called


@respx.mock
async def test_robots_server_error_means_disallow(fetcher: Fetcher) -> None:
    mock_site(robots=httpx.Response(503))
    assert (await fetcher.fetch(f"{SITE}/kurs")).status == "robots"


@respx.mock
async def test_robots_fetched_once_per_origin(fetcher: Fetcher) -> None:
    mock_site()
    respx.get(url__regex=rf"{SITE}/k\d").mock(return_value=httpx.Response(200, headers=HTML))
    await fetcher.fetch(f"{SITE}/k1")
    await fetcher.fetch(f"{SITE}/k2")
    assert respx.routes[0].call_count == 1


@respx.mock
async def test_tdmrep_reservation(fetcher: Fetcher) -> None:
    rules = [
        {"location": "/kursy/*", "tdm-reservation": 1},
        {"location": "/*", "tdm-reservation": 0},
    ]
    mock_site(tdmrep=httpx.Response(200, json=rules))
    respx.get(url__startswith=SITE).mock(return_value=httpx.Response(200, headers=HTML))
    assert (await fetcher.fetch(f"{SITE}/kursy/excel")).status == "tdm"
    assert (await fetcher.fetch(f"{SITE}/oferta")).status == "ok"


@respx.mock
async def test_tdm_reservation_header(fetcher: Fetcher) -> None:
    mock_site()
    respx.get(f"{SITE}/kurs").mock(
        return_value=httpx.Response(200, headers={**HTML, "TDM-Reservation": "1"}, text="x")
    )
    assert (await fetcher.fetch(f"{SITE}/kurs")).status == "tdm"


@respx.mock
async def test_redirect_is_checked_against_robots(fetcher: Fetcher) -> None:
    mock_site(robots=httpx.Response(200, text="User-agent: *\nDisallow: /koszyk\n"))
    respx.get(f"{SITE}/kup").mock(
        return_value=httpx.Response(302, headers={"location": "/koszyk?x=1"})
    )
    result = await fetcher.fetch(f"{SITE}/kup")
    assert result.status == "robots"
    assert result.final_url == f"{SITE}/koszyk?x=1"


@respx.mock
async def test_redirect_followed(fetcher: Fetcher) -> None:
    mock_site()
    respx.get(f"{SITE}/stary").mock(return_value=httpx.Response(301, headers={"location": "/nowy"}))
    respx.get(f"{SITE}/nowy").mock(return_value=httpx.Response(200, headers=HTML, text="ok"))
    result = await fetcher.fetch(f"{SITE}/stary")
    assert (result.status, result.final_url, result.html) == ("ok", f"{SITE}/nowy", "ok")


@respx.mock
async def test_non_html_and_http_errors(fetcher: Fetcher) -> None:
    mock_site()
    respx.get(f"{SITE}/plik.pdf").mock(
        return_value=httpx.Response(200, headers={"content-type": "application/pdf"})
    )
    respx.get(f"{SITE}/brak").mock(return_value=httpx.Response(404))
    pdf = await fetcher.fetch(f"{SITE}/plik.pdf")
    missing = await fetcher.fetch(f"{SITE}/brak")
    assert (pdf.status, missing.status, missing.http_status) == ("error", "error", 404)


@respx.mock
async def test_size_limit(settings: Settings) -> None:
    mock_site()
    respx.get(f"{SITE}/duza").mock(return_value=httpx.Response(200, headers=HTML, text="x" * 5000))
    fetcher = Fetcher(settings.model_copy(update={"max_page_bytes": 1000}))
    result = await fetcher.fetch(f"{SITE}/duza")
    await fetcher.aclose()
    assert result.status == "error"
    assert "larger than" in (result.error or "")


@respx.mock
async def test_conditional_request_uses_cache(fetcher: Fetcher) -> None:
    mock_site()
    route = respx.get(f"{SITE}/kurs").mock(
        side_effect=[
            httpx.Response(200, headers={**HTML, "ETag": '"v1"'}, text="<h1>v1</h1>"),
            httpx.Response(304),
        ]
    )
    first = await fetcher.fetch(f"{SITE}/kurs")
    second = await fetcher.fetch(f"{SITE}/kurs")
    assert route.calls[1].request.headers["if-none-match"] == '"v1"'
    assert (first.from_cache, second.from_cache, second.html) == (False, True, "<h1>v1</h1>")


@respx.mock
async def test_network_error(fetcher: Fetcher) -> None:
    mock_site()
    respx.get(f"{SITE}/kurs").mock(side_effect=httpx.ConnectError("boom"))
    result = await fetcher.fetch(f"{SITE}/kurs")
    assert (result.status, result.error) == ("error", "boom")


@respx.mock
async def test_per_domain_delay(settings: Settings) -> None:
    mock_site()
    respx.get(url__regex=rf"{SITE}/k\d").mock(return_value=httpx.Response(200, headers=HTML))
    fetcher = Fetcher(settings.model_copy(update={"per_domain_delay_s": 0.05}))
    start = time.monotonic()
    for i in range(3):
        await fetcher.fetch(f"{SITE}/k{i}")
    await fetcher.aclose()
    # robots + tdmrep + 3 strony = 5 żądań, 4 przerwy
    assert time.monotonic() - start >= 0.2


@respx.mock
async def test_gzip_encoded_responses(fetcher: Fetcher) -> None:
    import gzip

    robots = gzip.compress(b"User-agent: *\nDisallow: /admin\n")
    page = gzip.compress("<h1>Kurs łódzki</h1>".encode())
    respx.get(f"{SITE}/robots.txt").mock(
        return_value=httpx.Response(200, headers={"content-encoding": "gzip"}, content=robots)
    )
    respx.get(f"{SITE}/.well-known/tdmrep.json").mock(return_value=httpx.Response(404))
    respx.get(f"{SITE}/kurs").mock(
        return_value=httpx.Response(200, headers={**HTML, "content-encoding": "gzip"}, content=page)
    )
    result = await fetcher.fetch(f"{SITE}/kurs")
    assert (result.status, result.html) == ("ok", "<h1>Kurs łódzki</h1>")
    assert (await fetcher.fetch(f"{SITE}/admin")).status == "robots"
