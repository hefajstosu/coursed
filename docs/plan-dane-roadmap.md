# coursed.pl: roadmapa importu kursów

Stan na 2026-12-15. Uzasadnienia, research źródeł i architektura są w [`plan-dane.md`](plan-dane.md). Tutaj są tylko kolejność, zadania i kryteria ukończenia.

Szacunki czasu podaję w dniach pracy jednej osoby z asystentem AI. To orientacyjne wartości, nie zobowiązania.

## Przegląd

| Etap | Cel | Czas | Wynik dla katalogu | Status |
|---|---|---|---|---|
| E0 | Usunąć dane demo z produkcji | — | Katalog pusty, ale uczciwy | ✅ zrobione 15.12 |
| E1 | Kolejka importu i reflinki w aplikacji | — | Infrastruktura | ✅ zrobione |
| E2 | Domknięcie E1 i wdrożenie | 1 dzień | Można przyjmować kandydatów na produkcji | ✅ zrobione 16.12 |
| E3 | Worker w Pythonie: ekstrakcja z listy URL-i | 4–5 dni | **Pierwsze 50–100 prawdziwych kursów** (lista ręczna) | 🟡 kod gotowy 16.12, czeka na klucz API i listę URL-i |
| E4 | Import z BUR | 2–3 dni | +kilkaset szkoleń, lista ~7 tys. domen firm | ⬜ (czeka na konto i zgodę PARP) |
| E5 | Odkrywanie: Google PL (DataForSEO) i Meta Ad Library, cron | 3–4 dni | Stały dopływ kandydatów | ⬜ |
| E6 | Twórcy: `CreatorSite`, informacja z art. 14, outreach | 2–3 dni | Zgodność z RODO, pierwsze przejęte listingi | 🟡 kod gotowy 16.12, czeka na akceptację treści maila |
| E7 | Reflinki w praktyce | ciągłe | Pierwsze linki partnerskie | ⬜ |
| E8 | Skalowanie: Common Crawl i Exa, utrzymanie | 3–5 dni | Tysiące kandydatów, kontrola jakości | ⬜ |

Drugi tor, czyli import z portali i marketplace’ów przez programy partnerskie (etapy P1–P6), jest w [`plan-portale-afiliacja.md`](plan-portale-afiliacja.md). Nie zależy od E3–E5 i może iść równolegle.

Kolejność E3 → E4 → E5 jest celowa. Najpierw kalibrujemy ekstrakcję na małej, znanej liście, a dopiero potem otwieramy szerokie źródła.

**E6 musi być gotowe, zanim wejdzie duży wolumen z E5.** Obowiązek informacyjny z art. 14 to miesiąc od pozyskania danych.

---

## E0: Usunięcie danych demo ✅

- [x] Suchy przebieg na produkcji: 20 kursów, 7 kont, 100 ocen, 60 opinii, 0 prawdziwych treści do stracenia
- [x] Usunięcie danych i weryfikacja (`/kursy` puste, kategorie zostały)
- [x] Endpoint usunięty z kodu (commit `d478a9c`)
- [ ] **Ty:** usunąć zmienną `CLEANUP_TOKEN` z Vercela

## E1: Kolejka importu i reflinki ✅ (gałąź `feat/course-import`, commit `35d0914`)

- [x] `ImportCandidate`, `Course.source`, `Course.canonicalUrl` (unikalny), migracja
- [x] `POST /api/ingest/candidates`, `GET /api/ingest/categories` (Bearer, porównanie stałoczasowe)
- [x] `/admin/import`: utwórz szkic / duplikat / odrzuć, filtr „ma program partnerski”, audit log
- [x] `uniqueCourseSlug`, `canonicalizeUrl` z testami
- [x] `affiliateUrl`, `affiliateProgram`, `/go/[slug]`, `OutboundClick`, `rel="sponsored"`
- [x] Baner importu, `/zasady` (źródła kursów, linki partnerskie), polityka prywatności (dane twórców)

## E2: Domknięcie E1 i wdrożenie (1 dzień)

- [x] **Normalizacja URL:** dodać parametry partnerskie znalezione w researchu (`afp`, `afp-campaign`, `sa`, `affcode`, `coupon`, `coupon_code`, `affiliate_id`) i testy
- [x] Wydzielić przypadki testowe normalizacji do wspólnego pliku `test/fixtures/canonical-urls.json`, z którego czyta i Vitest, i (w E3) pytest
- [x] Status `IGNORED` w `ImportCandidateStatus` z polem `ignoreReason` (`not_course`, `robots`, `tdm`, `opted_out`, `fetch_error`). Zakładka w panelu domyślnie ukryta
- [x] Pole `ImportCandidate.source` (`manual`, `serp`, `meta_ads`, `bur`, `commoncrawl`, `exa`)
- [x] `POST /api/ingest/lookup`: które URL-e już znamy (maksymalnie 500 na zapytanie)
- [x] Limit zapytań na endpointy ingest (`rateLimit`, np. 600 na godzinę)
- [x] Sprawdzić, czy `/zasady` mówi wprost, **jak** weryfikujemy opinie (Omnibus, art. 6 ust. 4 pkt 7). Nie mówiła: dopisana sekcja `#weryfikacja-opinii` i notka nad opiniami na stronie kursu
- [x] Mocniejsze oznaczenie przy reflinku: „Reklama · link afiliacyjny: możemy dostać prowizję, cena się nie zmienia”
- [x] `INGEST_TOKEN` na Vercelu (`openssl rand -base64 32`), merge do `main`, deploy
- [x] Weryfikacja na produkcji: 401 bez tokenu, `lookup` i `categories` odpowiadają 200, walidacja `candidates` 422, `/go/` 404 dla nieznanego kursu. Testowego kandydata nie zapisywaliśmy na produkcji (pełny przepływ sprawdzony lokalnie)
- [x] Przy okazji: produkcyjna baza Upstash Redis już nie istnieje (NXDOMAIN), przez co każde działanie z limitem (oceny, opinie, głosy, logowanie linkiem) zwracało 500. Limiter przechodzi teraz na pamięć, gdy Redis nie odpowiada. **Ty:** załóż nową bazę Upstash albo usuń zmienne `UPSTASH_*` z Vercela

**Gotowe, gdy:** produkcja przyjmuje kandydatów, a kolejka w panelu działa.

## E3: Worker w Pythonie, ekstrakcja z listy URL-i (4–5 dni)

**Szkielet:**
- [x] `ingest/`: Python 3.13, `uv`, `pyproject.toml`, `ruff`, `mypy --strict`, `pytest` + `respx`
- [x] Konfiguracja przez `pydantic-settings`: `INGEST_API_URL`, `INGEST_TOKEN`, `ANTHROPIC_API_KEY`, limity
- [x] Job `ingest` w `.github/workflows/ci.yml` oraz ręczny workflow `ingest.yml` (przebieg na produkcję; `INGEST_TOKEN` już w sekretach GitHuba)

**Pobieranie:**
- [x] `canonical.py`: odwzorowanie `canonical-url.ts`, testy na wspólnych fixturach z E2
- [x] `fetch.py`: `httpx` async, robots.txt (z cache), `tdm-reservation` (nagłówek, meta i `/.well-known/tdmrep.json`), przekierowania sprawdzane krok po kroku, limit 1 żądania na sekundę na domenę, timeout, limit rozmiaru, cache na dysku z ETag

**Ekstrakcja:**
- [x] `fingerprint.py`: Publigo, EasyCart, WooCommerce z LMS, Teachable, Thinkific, Kajabi, LearnWorlds, Systeme.io, Podia (tabela w `plan-dane.md` 4.4), sygnały sprzedażowe i program partnerski
- [x] `page.py` (zamiast `extract_structured.py`): sam `selectolax` (lexbor) — JSON-LD i OpenGraph to proste tagi, `extruct` nie dawał nic ponad to, a nie ma typów. Microdata pominięte
- [x] `extract_llm.py`: SDK `anthropic`, structured outputs do modelu pydantic `CourseCandidate`, cache promptu systemowego i listy kategorii, obsługa `stop_reason` i błędów 429/5xx

**Wysyłka i uruchamianie:**
- [x] `pipeline.py` + `api.py`: `lookup`, a potem partie po 50 do `/api/ingest/candidates` (razem z `IGNORED`), budżet kosztu na przebieg, raport JSONL w `runs/`
- [x] `cli.py`: `ingest run --source manual --urls seeds.txt [--dry-run] [--limit N] [--no-llm]`, `ingest check URL [--llm]`, raport na koniec przebiegu (liczby, koszt LLM)

**Kalibracja:**
- [ ] **Zestaw testowy 50 stron** (`ingest/eval/`): 30 kursów, 10 nie-kursów, 10 trudnych przypadków, z ręcznie opisanym oczekiwanym wynikiem
- [ ] `ingest eval`: trafność pól i klasyfikacji, koszt na stronę
- [ ] **Decyzja o modelu:** Opus 5.5 (domyślny) albo Haiku 5.5, jeśli wyniki na zestawie testowym będą równie dobre
- [ ] **Ty:** lista startowa 50–100 URL-i kursów polskich twórców (`ingest/seeds/manual.txt`)
- [ ] Przebieg na produkcję i przegląd kolejki: **pierwsze kursy opublikowane**

**Dokumentacja:**
- [x] README `ingest/` (architektura, kontrakt API, uruchamianie, jak powstało z AI) i link z głównego README

**Ustalenia z testów na prawdziwych stronach (16.12):**
- Serwery prawie zawsze odpowiadają gzipem — pierwsza wersja `fetch.py` rozpakowywała treść dwa razy i każda strona wyglądała na zablokowaną w robots.txt. Naprawione, z testem regresji.
- Artykuły *o* kursach (poradniki) mają dużo słów „kurs” i przycisk „zamów” — odsiew wymaga teraz twardego sygnału sprzedaży (cena, koszyk albo silnik sprzedaży), inaczej strona nie idzie do modelu.
- Strony marketingowe samych platform (np. systeme.io) przechodziły odsiew. Teraz główne domeny platform i marketplace’ów (`PLATFORM_HOSTS` w `pipeline.py`) są pomijane bez pobierania; kursy na subdomenach twórców (`szkola.teachable.com`) przechodzą dalej.

**Gotowe, gdy:** ≥ 80% pól poprawnych bez edycji na zestawie testowym, a na produkcji jest co najmniej 50 opublikowanych kursów.

## E4: Import z BUR (2–3 dni, zależy od kroków po Twojej stronie)

- [ ] **Ty:** konto w BUR przez login.gov.pl i klucz API (profil, zakładka „Dostęp do API”)
- [ ] **Ty:** mail do PARP (`pomoc_iwk@parp.gov.pl`) z prośbą o zgodę na wykorzystanie danych z API BUR w serwisie z ocenami i linkami partnerskimi. Zbiór ma licencję CC BY-NC-ND 4.0 (bez użycia komercyjnego), więc **bez pisemnej zgody nie importujemy.**
- [ ] `discover/bur.py`:
  - logowanie tokenem;
  - stronicowanie `GET /usluga` (status: opublikowana; formy zdalne i hybrydowe na początek);
  - mapowanie kategorii BUR na kategorie coursed;
  - mapowanie cen z groszy na „1 299 zł brutto”;
  - mapowanie formy na `ONLINE` / `HYBRID` / `OFFLINE`
- [ ] Deduplikacja po NIP i znormalizowanym tytule, terminy ignorowane. **Bez danych osobowych** (osoby kontaktowe, trenerzy)
- [ ] `officialUrl`: najpierw próba znalezienia podstrony szkolenia w `adresyWww` dostawcy (wyszukiwanie tytułu na stronie), a jako fallback strona główna dostawcy
- [ ] Domeny z `adresyWww` (około 7 tys.) zapisywane jako `CreatorSite` z `source=bur`. To wejście dla E5 i E6

**Gotowe, gdy:** kandydaci z BUR są w kolejce z `source=bur`, a pierwsze sto zatwierdzonych jest opublikowane.

## E5: Odkrywanie i harmonogram (3–4 dni)

**Google PL przez DataForSEO:**
- [ ] **Ty:** konto DataForSEO, doładowanie (minimum kilka $)
- [ ] `discover/serp.py`: szablony zapytań nisza × fraza × wykluczenia (`plan-dane.md` 3.2), kolejka standardowa (0,60 $ / 1000), Google PL
- [ ] Rankingi „najlepsze kursy …” trafiają osobno: z nich wyciągamy linki do stron twórców

**Meta Ad Library:**
- [ ] **Ty:** weryfikacja tożsamości na facebook.com/ID, aplikacja deweloperska, token
- [ ] **Sprawdzić warunki Meta dla użycia komercyjnego** (z API bierzemy tylko domeny)
- [ ] `discover/meta_ads.py`: `ad_type=ALL`, `ad_reached_countries=PL`, frazy „kurs online”, „webinar”, „szkolenie”, „dostęp do kursu”; z podpisu linku wyciągamy domenę, a jej strona główna i linki „kurs” idą do pipeline’u

**Harmonogram i kontrola:**
- [ ] `.github/workflows/ingest.yml`: cron raz w tygodniu i `workflow_dispatch`; sekrety `INGEST_API_URL`, `INGEST_TOKEN`, `ANTHROPIC_API_KEY`, `DATAFORSEO_*`, `META_ADS_TOKEN`; podsumowanie przebiegu w GitHub Step Summary
- [ ] Dzienny limit nowych kandydatów (np. 100), żeby kolejka nie zalała redakcji
- [ ] Budżet: stop przebiegu po przekroczeniu limitu kosztu LLM i API (np. 20 $ miesięcznie)

**Gotowe, gdy:** cotygodniowy przebieg sam dokłada kandydatów, a raport pokazuje koszt i skuteczność każdego źródła.

## E6: Twórcy, RODO i outreach (2–3 dni, przed dużym wolumenem z E5)

- [x] Model `CreatorSite` (domena, nazwa, silnik, program partnerski, `contactEmail`, `art14NoticeSentAt`, `optedOutAt`, `optOutNote`). Wiązany z kursami i kandydatami **po domenie**, bez kluczy obcych (kurs może istnieć przed domeną i odwrotnie). `robotsAllowed`/`tdmReserved` pominięte — worker i tak zapisuje takie strony jako `IGNORED` z powodem
- [x] Zamiast osobnego `POST /api/ingest/sites`: serwer aktualizuje `CreatorSite` przy każdym `POST /api/ingest/candidates` z sygnałów kandydata (`siteName`, `salesEngine`, program partnerski, `contactEmail`). E-mail ustawiony wcześniej, np. ręcznie, nie jest nadpisywany. Worker szuka publicznego adresu na stronie (mailto i tekst, także stopka) i woli adres w domenie strony
- [x] `/admin/tworcy`: lista domen z liczbą kursów (opublikowane, szkice, w kolejce), kliknięciami w `/go` z 30 dni, silnikiem, programem partnerskim, e-mailem i statusem informacji z art. 14; widoki „do wysłania”, „program partnerski”, „sprzeciw”
- [x] **Informacja z art. 14 RODO:** szablon `art14NoticeEmail` w `src/lib/mailer.ts` (administrator, dane i źródło, cel i podstawa, odbiorcy i transfer poza EOG, okres, prawa ze sprzeciwem i skargą do UODO, link do przejęcia listingu). Wysyłka **ręcznie** przyciskiem w panelu (tylko ADMIN), zapis `art14NoticeSentAt` i audyt. Termin liczony od zapisania pierwszego kandydata z domeny (wtedy pozyskujemy dane), panel oznacza przekroczone terminy
- [ ] **Ty:** przeczytać i zatwierdzić treść maila z art. 14. Po akceptacji można włączyć wysyłkę automatyczną po publikacji pierwszego kursu z domeny
- [ ] Test uzasadnionego interesu (krótki dokument, poza repo publicznym, jeśli wolisz)
- [x] Sprzeciw lub usunięcie: akcja w panelu „Sprzeciw / usuń” (tylko ADMIN) ustawia `optedOutAt`, przenosi opublikowane kursy domeny bez właściciela do szkiców, oczekujących kandydatów oznacza `IGNORED/OPTED_OUT`. `lookup` zwraca `opted_out` dla każdego URL-a z domeny, `candidates` odpowiada `blocked`. Blokadę da się zdjąć
- [x] Minimalizacja: odrzucony kandydat traci nazwisko autora i e-mail z zapisanych danych; polityka prywatności opisuje e-mail kontaktowy, zachowanie samej domeny po sprzeciwie i Anthropic jako odbiorcę
- [ ] Formularz „usuń mój kurs” zamiast samego maila (opcjonalnie)

**Gotowe, gdy:** każda domena z opublikowanym kursem ma wysłaną informację, a sprzeciw działa w jedną minutę. Kod jest gotowy (16.12), sprzeciw sprawdzony end-to-end lokalnie. Brakuje akceptacji treści maila.

## E7: Reflinki w praktyce (ciągłe)

- [ ] Widok „twórcy z programem partnerskim” posortowany po kliknięciach (z E6)
- [ ] **Ty:** zapisy do programów (Publigo `?afp=`, EasyCart `?ref=`, Teachable, Thinkific, Systeme.io) i wklejanie reflinków w `affiliateUrl`
- [ ] Mail do twórcy z danymi: „w ostatnich 30 dniach wysłaliśmy Ci N kliknięć”
- [ ] Statystyki kliknięć w panelu (na kurs i na domenę, 7/30/90 dni)
- [ ] Opcjonalnie: Udemy i Coursera przez Impact, jeśli kiedyś wejdą do katalogu

## E8: Skalowanie i utrzymanie (3–5 dni, gdy E3–E6 działają stabilnie)

- [ ] `discover/commoncrawl.py`: zapytania DuckDB po indeksie kolumnowym CC-MAIN (`.pl` ze ścieżkami `/kurs`, `/szkolenie`, `/akademia`; domeny Teachable, Thinkific, Kajabi i Systeme.io z językiem polskim)
- [ ] `discover/exa.py`: „znajdź podobne” na podstawie zatwierdzonych twórców
- [ ] Sprawdzanie linków co tydzień (`Course.lastCheckedAt`, `linkStatus`), martwe kursy oznaczane w panelu
- [ ] Podpowiedzi duplikatów w kolejce (ta sama domena i podobny tytuł, `pg_trgm`)
- [ ] Ponowna ekstrakcja przy zmianie strony (ETag, zmiana ceny) jako propozycja aktualizacji w panelu
- [ ] Opcjonalnie: tagi kwalifikacji z ZRK API (CC0)

---

## Kamienie milowe

| Kamień | Kryterium | Po etapie |
|---|---|---|
| **M1: produkcja przyjmuje import** | Kandydat testowy przechodzi przez API i kolejkę na coursed.pl | E2 |
| **M2: pierwszy prawdziwy katalog** | ≥ 50 opublikowanych kursów polskich twórców | E3 |
| **M3: katalog z pokryciem kategorii** | ≥ 300 kursów, każda kategoria najwyższego poziomu ma ≥ 20 | E4 + E5 |
| **M4: zgodność i relacje z twórcami** | 100% domen z wysłaną informacją z art. 14, sprzeciw działa, pierwsze przejęte listingi | E6 |
| **M5: pierwszy przychód** | ≥ 5 aktywnych reflinków, pierwsza prowizja | E7 |

## Twoje zadania (poza kodem)

| Kiedy | Co |
|---|---|
| teraz | Usunąć zmienną `CLEANUP_TOKEN` z Vercela; nowa baza Upstash Redis (stara nie istnieje) i jej dane w `UPSTASH_REDIS_REST_*` |
| przed E3 | Lista 50–100 URL-i kursów twórców; klucz Anthropic API w `ingest/.env` i jako sekret GitHuba `ANTHROPIC_API_KEY` |
| przed E4 | Konto w BUR przez login.gov.pl, mail do PARP w sprawie licencji |
| przed E5 | Konto DataForSEO; weryfikacja na Facebooku pod Meta Ad Library |
| przed E6 | Akceptacja treści maila z informacją z art. 14 |
| ciągle | Przegląd kolejki `/admin/import`, zapisy do programów partnerskich |

## Koszty miesięczne (szacunek)

| Pozycja | Koszt |
|---|---|
| DataForSEO (1–5 tys. zapytań) | 0,60–3 $ |
| LLM przy ~5 tys. stron (po odsiewie), Batch API | ~3 $ (Haiku 5.5) do ~110 $ (Opus 5.5) |
| Meta Ad Library, BUR, Common Crawl (DuckDB lokalnie), GitHub Actions (repo publiczne) | 0 $ |
| Resend (informacje z art. 14) | w ramach obecnego planu |
