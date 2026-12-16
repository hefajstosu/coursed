# coursed-ingest

Python worker that finds real courses on Polish creators' own websites and feeds them into the
[coursed.pl](https://coursed.pl) editorial queue. It never publishes anything itself: every
candidate is reviewed by a human in `/admin/import` before it becomes a course.

The full plan (data sources research, legal analysis, roadmap) is in
[`docs/plan-dane.md`](../docs/plan-dane.md) and [`docs/plan-dane-roadmap.md`](../docs/plan-dane-roadmap.md) (Polish).

## How it works

```
seeds / discovery ──► lookup ──► fetch ──► parse + fingerprint ──► Claude ──► submit
                      (skip      (robots,   (JSON-LD, OG, price,    (structured  (batches of 50,
                      known)     TDM, 1 rps  sales engine, affiliate  output)      IGNORED pages
                                 per host)   program; drop non-offers)              included)
```

| Step | Module | Notes |
|---|---|---|
| Canonical URL | `canonical.py` | 1:1 port of `src/lib/canonical-url.ts`; both are tested against the same cases in `test/fixtures/canonical-urls.json`. Strips tracking and affiliate params (`utm_*`, `afp`, `sa`, `affcode`, …) so a course reached through a reflink is not a new record. |
| Lookup | `api.py` | Asks the app which URLs it already knows (course, candidate, ignored page) before fetching anything. Pages that failed to fetch are retried after 7 days. |
| Fetch | `fetch.py` | `robots.txt` for `coursedbot` (RFC 9309 semantics), TDM reservation (`TDM-Reservation` header, `/.well-known/tdmrep.json`, `<meta name="tdm-reservation">`) as required by art. 26³ of the Polish Copyright Act, ≥ 1 s between requests to one host, redirects checked hop by hop, 2 MB limit, HTML only, on-disk cache with ETag / Last-Modified. |
| Parse | `page.py` | `selectolax` (lexbor): title, h1, meta, OpenGraph, flattened JSON-LD, `rel=canonical`, visible text without navigation and scripts, PLN prices. |
| Fingerprint | `fingerprint.py` | Detects the sales engine (Publigo, EasyCart, WooCommerce + LearnDash/Tutor/LifterLMS, Teachable, Thinkific, Kajabi, LearnWorlds, Systeme.io, Podia), an affiliate program and sales signals. Pages without a price, checkout link or sales engine never reach the LLM. |
| Extract | `extract_llm.py` | One Claude call per page with structured outputs (`messages.parse` → pydantic). The system prompt with the category list is prompt-cached; page text is passed as data inside `<page>` and the prompt tells the model to ignore instructions found there. The description is written in the model's own words — we store facts, not copied text. |
| Submit | `pipeline.py`, `api.py` | Builds candidates within the server's field limits, drops a `rel=canonical` pointing to another site, keeps a per-run LLM budget, writes a JSONL report of every URL to `runs/`. |

The worker never sees the database: it talks to the app only through the token-guarded
`/api/ingest/*` endpoints (`lookup`, `candidates`, `categories`), rate-limited on the server.

## Usage

```bash
cd ingest
uv sync
cp .env.example .env            # INGEST_API_URL, INGEST_TOKEN, ANTHROPIC_API_KEY

# one page: what the fetcher sees, fingerprint, optionally the model's answer (nothing is sent)
uv run ingest check https://example.pl/kurs --offline
uv run ingest check https://example.pl/kurs --llm

# a list of URLs (one per line, # comments allowed)
uv run ingest run --urls seeds/manual.txt --dry-run      # report only, see runs/*.jsonl
uv run ingest run --urls seeds/manual.txt --limit 50     # submit to the review queue
uv run ingest run --urls seeds/manual.txt --no-llm       # fetch + fingerprint only
```

Against production from your machine: keep the production token in `ingest/.env.production`
(git-ignored) and run `uv run --env-file .env.production ingest run …`.
On production the same command also runs from GitHub Actions (`.github/workflows/ingest.yml`,
manual trigger; secrets `INGEST_TOKEN` and `ANTHROPIC_API_KEY`).

### Model and cost

Default model is `claude-opus-5-5` with `effort: low` (≈ $0.045 per page). Set
`MODEL=claude-haiku-5-5` (≈ $0.001 per page) once it matches Opus on the evaluation set.
`RUN_BUDGET_USD` (default 5) stops LLM calls for the rest of a run; the remaining pages are
picked up by the next one.

## Development

```bash
uv run pytest        # no network: respx mocks + synthetic HTML fixtures, fake Anthropic client
uv run mypy          # strict
uv run ruff check . && uv run ruff format --check .
```

## How it was built

Designed and written with Claude Code: the research into data sources, Polish legal
constraints and sales-engine fingerprints came first (see the plan), then the app-side API,
then this worker. Every module has tests; real-page checks during development caught a
double-gzip-decoding bug and a too-permissive offer filter that synthetic fixtures had missed,
and both now have regression tests.
