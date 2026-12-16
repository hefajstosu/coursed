# coursed.pl: skąd brać kursy i jak je importować

Stan na 2026-12-15. Roadmapa z zadaniami i kolejnością jest w [`plan-dane-roadmap.md`](plan-dane-roadmap.md).

Dokument opiera się na researchu z 15.12.2026. Ceny, limity i regulaminy usług zmieniają się, więc przed podpięciem każdego źródła trzeba je sprawdzić jeszcze raz. Rzeczy, których nie udało się potwierdzić, są oznaczone **(niezweryfikowane)**.

---

## 1. Cel i założenia

**Cel:** zapełnić katalog coursed.pl prawdziwymi kursami, przede wszystkim tymi sprzedawanymi **na własnych stronach twórców i firm szkoleniowych**, a nie na Udemy czy Courserze. Przy okazji chcemy przygotować grunt pod przychód z linków partnerskich.

**Drugi cel (portfolio):** importer to osobny, porządnie napisany backend w Pythonie, z testami, CI i kontraktem API z aplikacją Next.js. Dokładnie tego brakowało na profilu GitHub pod rekrutację na Python backend.

**Zasady, które obowiązują w całym projekcie:**

1. **Człowiek zatwierdza każdy kurs.** Import zapełnia kolejkę, nigdy katalog bezpośrednio.
2. **Zapisujemy fakty, nie treści.** Tytuł, autor, cena, forma, link i opis napisany własnymi słowami. Nie kopiujemy opisów ani okładek.
3. **Szanujemy wolę właściciela strony.** Respektujemy `robots.txt` i zastrzeżenia TDM, przedstawiamy się własnym User-Agentem i robimy maksymalnie 1 żądanie na sekundę na domenę.
4. **Reflink nigdy nie wpływa na ocenę ani kolejność kursu.** Jest oznaczony i opisany publicznie.
5. **Twórca ma kontrolę.** Może przejąć listing, poprawić dane albo usunąć wpis. Informujemy go o wpisie (RODO art. 14).

## 2. Co już jest (stan 15.12.2026)

| Element | Status |
|---|---|
| Dane demo na produkcji (20 fikcyjnych kursów, 7 kont, 60 opinii) | **Usunięte** 15.12. Katalog jest pusty, zostały kategorie |
| Model `ImportCandidate`, `Course.source`, `Course.canonicalUrl` (unikalny) | Gotowe na gałęzi `feat/course-import`, **niewdrożone** |
| `POST /api/ingest/candidates`, `GET /api/ingest/categories` (Bearer `INGEST_TOKEN`) | Gotowe, przetestowane lokalnie |
| Kolejka `/admin/import`: utwórz szkic / duplikat / odrzuć, filtr „ma program partnerski” | Gotowe, przetestowane w przeglądarce |
| Normalizacja URL (`src/lib/canonical-url.ts`) jako klucz deduplikacji | Gotowe, z testami. **Do uzupełnienia o parametry partnerskie** (pkt 6.3) |
| Reflinki: `affiliateUrl`, `affiliateProgram`, `/go/[slug]`, licznik `OutboundClick`, `rel="sponsored"`, dopisek „link partnerski” | Gotowe |
| Baner „dane zebrane automatycznie” i sekcje w `/zasady` oraz polityce prywatności | Gotowe |
| Worker w Pythonie (`ingest/`) | **Do zrobienia** |

---

## 3. Research źródeł danych

### 3.1. Podsumowanie

| # | Źródło | Co daje | Koszt | Uzysk dla „kursów twórców” | Ryzyko | Werdykt |
|---|---|---|---|---|---|---|
| 1 | **Lista ręczna** (Twoja wiedza, polecenia, grupy FB) | URL-e stron kursów | 0 zł | Niski wolumen, wysoka jakość | Brak | **Start.** Zestaw testowy do kalibracji ekstrakcji |
| 2 | **Wyniki Google PL przez DataForSEO** | URL-e z zapytań typu „kurs online {nisza}” | ~0,60 $ / 1000 zapytań | Wysoki | Niskie (regulamin Google to ryzyko dostawcy) | **Główny kanał odkrywania** |
| 3 | **Meta Ad Library API** (reklamy w PL) | Nazwy stron i domeny sprzedawców, którzy płacą za reklamy | 0 zł, wymaga weryfikacji tożsamości | Wysoki i bardzo precyzyjny | Nisko-średnie (warunki komercyjnego użycia niezweryfikowane) | **Drugi kanał.** Najlepszy sygnał „to aktywny sprzedawca” |
| 4 | **Baza Usług Rozwojowych (BUR, PARP)**, oficjalne API | Gotowe rekordy usług z ceną i formą, plus **strony WWW dostawców** | 0 zł, konto przez login.gov.pl | Średni: głównie szkolenia B2B, mało solowych twórców | Niskie, ale licencja ponownego wykorzystania do potwierdzenia | **Osobny import.** Szybki sposób na pierwsze setki prawdziwych kursów |
| 5 | **Common Crawl**, indeks kolumnowy (Parquet, DuckDB/Athena) | Hurtowo URL-e `.pl` ze ścieżkami `/kurs`, `/szkolenie` oraz domeny Teachable, Thinkific i innych | 0 zł (koszt transferu, jeśli Athena) | Wysoki recall, dużo szumu | Niskie | **Faza późniejsza.** Do skalowania |
| 6 | **Exa** („znajdź podobne strony”) | Długi ogon podobnych twórców | ~4–7 $ / 1000, 10 $ darmowego kredytu miesięcznie | Średni | Niskie (regulamin do sprawdzenia) | **Opcjonalnie** |
| 7 | **Web Data Commons**, podzbiór Product | Strony z `Product`/`Offer` i ceną | 0 zł | Niski: dane z X 2024, głównie sklepy, **brak podzbioru Course** | Niskie | Odpuszczamy na start |
| 8 | Zintegrowany Rejestr Kwalifikacji (ZRK API, CC0) | Kwalifikacje i instytucje certyfikujące | 0 zł | Brak kursów | Brak | Tylko wzbogacanie danych (tagi kwalifikacji) |
| — | Brave Search API | — | 5 $ / 1000 | — | **Regulamin zakazuje przechowywania wyników** | Odrzucone |
| — | Google Custom Search JSON API | — | — | — | Zamknięte dla nowych klientów, koniec 1.01.2027 | Odrzucone |
| — | Bing Web Search API | — | — | — | Wyłączone 11.08.2025 | Odrzucone |
| — | Rejestr Instytucji Szkoleniowych (RIS) | — | — | — | Zamknięty 31.12.2025, zastąpił go BUR | Odrzucone |
| — | Europass / European Learning Data | — | — | Dla Polski pusto (snapshot 13.12.2026) | — | Odrzucone |
| — | crt.sh, Google Ads Transparency, TikTok Ad Library | — | — | Brak lub bez dostępu | — | Odrzucone |
| — | Scraping katalogów marketplace’ów (Udemy, strefakursow…) | — | — | — | **Prawo sui generis do baz danych** | Odrzucone świadomie |

### 3.2. Wyniki Google PL przez DataForSEO

- **Dlaczego to, a nie Brave:** Brave od lutego 2026 nie ma darmowego planu i kosztuje 5 $/1000 zapytań. Ważniejsze, że jego regulamin zabrania tworzenia bazy z wyników wyszukiwania poza tymczasowym przechowywaniem, a nasza kolejka to właśnie przechowywanie URL-i. DataForSEO zwraca wyniki Google dla lokalizacji i języka PL za **0,60 $/1000** w kolejce standardowej (wynik po około 5 minutach, co nam wystarcza).
  - Źródła: [cennik DataForSEO](https://dataforseo.com/apis/serp-api/pricing), [regulamin Brave](https://api-dashboard.search.brave.com/documentation/resources/terms-of-service)
- **Szablony zapytań:** `{nisza} × {fraza sprzedażowa} × {wykluczenia}`.
  - Nisze z drzewa kategorii coursed, np. „excel”, „fotografia”, „copywriting”, „matura matematyka”, „programowanie python”, „inwestowanie”.
  - Frazy sprzedażowe: „kurs online”, „dostęp do kursu”, „kup kurs”, „zapisz się na kurs”, „kurs video”.
  - Wykluczenia: `-udemy -coursera -strefakursow -allegro -ceneo`.
  - 100 nisz × 5 fraz × 2 strony wyników = 1000 zapytań ≈ **0,60 $ za pełny przebieg**.
- **Odsiew:** wyniki przechodzą przez fingerprint silnika sprzedaży i sygnały ceny (pkt 4.3). Artykuły typu „10 najlepszych kursów” trafiają do osobnej listy „źródła linków”: to rankingi, z których bierzemy linki do stron twórców, a nie kandydaci na kursy.

### 3.3. Meta Ad Library API

- Od czasu DSA API zwraca **wszystkie reklamy wyświetlane w UE**, nie tylko polityczne: `ad_type=ALL`, `ad_reached_countries=['PL']`, `search_terms="kurs online"`.
  - Pola: `page_name`, `page_id`, treść reklamy, tytuł i podpis linku (podpis to często domena docelowa), daty emisji, zasięg w UE.
  - **Nie ma pola z adresem strony docelowej.** Domenę bierzemy z podpisu linku albo szukamy jej po nazwie strony.
  - Źródło: [dokumentacja ads_archive](https://developers.facebook.com/docs/graph-api/reference/ads_archive/)
- **Dostęp:** potwierdzenie tożsamości dowodem na facebook.com/ID i aplikacja deweloperska. Limity nie są opublikowane (błąd 613 oznacza przekroczenie).
- **Wartość:** ktoś, kto teraz płaci za reklamę kursu, na pewno sprzedaje kurs. To najwyższa precyzja ze wszystkich kanałów, a do tego daje datę aktywności (reklama trwa, więc kurs jest żywy).
- **Do sprawdzenia przed startem:** czy warunki Meta pozwalają na komercyjne użycie danych z biblioteki reklam **(niezweryfikowane)**. Wtedy z API bierzemy tylko domeny, a dane kursu i tak pobieramy z jego strony.

### 3.4. Baza Usług Rozwojowych (BUR, PARP)

- **API:** <https://uslugirozwojowe.parp.gov.pl/api/>, specyfikacja OpenAPI pod `/api/schemat.json`.
  - Klucz API jest w profilu BUR, w zakładce „Dostęp do API”. Wymienia się go na token przez `POST /autoryzacja/logowanie`.
  - **Od 1.01.2026 do BUR logujemy się wyłącznie przez login.gov.pl**, więc potrzebny jest profil zaufany albo e-dowód. Konto zakłada operator, czyli Ty.
- **Endpointy:**
  - `GET /usluga` z filtrami: kategoria, forma, województwo, NIP dostawcy, kod ZRK;
  - `/usluga/{id}/harmonogram`;
  - `GET /dostawca-uslug`;
  - `/dostawca-uslug/{id}/usluga`.
- **Pola usługi:** tytuł, status, daty, kategoria, forma (np. zdalna w czasie rzeczywistym), liczba godzin, ceny netto i brutto w groszach, dofinansowanie, grupa docelowa, program, efekty uczenia się, adres, ocena BUR.
- **Pola dostawcy:** NIP, nazwa, opis, **`adresyWww`**, e-maile, telefony, ocena.
- **Skala:** około 7 tys. dostawców i około 35 tys. usług dostępnych w danym dniu (PARP, 10.2026).
  - Źródła: [10 lat BUR](https://www.parp.gov.pl/component/content/article/90503:baza-uslug-rozwojowych-swietuje-10-lat), [dekada BUR](https://www.parp.gov.pl/component/content/article/91403:dekada-bazy-uslug-rozwojowych-jakosc-skala-i-to-co-naprawde-sie-liczy)
- **Zastrzeżenia:**
  - Licencja na ponowne wykorzystanie danych jest **niezweryfikowana**: regulamin BUR był zablokowany dla automatów. Przed importem trzeba napisać do PARP (`pomoc_iwk@parp.gov.pl`) i zapytać wprost.
  - Dane to w większości dofinansowane szkolenia B2B, często powtarzane terminy tego samego szkolenia. Deduplikujemy po dostawcy i znormalizowanym tytule, a terminy ignorujemy.
  - **Nie importujemy osób kontaktowych ani trenerów** (dane osobowe).
  - Usługa w BUR nie ma linku do strony kursu u dostawcy. Mamy tylko domenę dostawcy, więc `officialUrl` trzeba znaleźć na jego stronie albo podać stronę główną dostawcy.
- **Zastosowania:**
  - Szybki import kilkuset prawdziwych szkoleń z ceną i formą jako osobne źródło `source=IMPORT`, `importSource=bur`.
  - Lista około 7 tys. domen firm szkoleniowych jako wejście do workera.

### 3.5. Common Crawl

- Najnowszy crawl to **CC-MAIN-2026-47** (XI 2026, około 2,2 mld stron).
  - API CDX przy testach 15.12 zwracało **504 na każde zapytanie**, więc się nie nadaje.
  - Działa **indeks kolumnowy** (Parquet, `s3://commoncrawl/cc-index/table/cc-main/warc/`), który można odpytać przez DuckDB albo Athenę.
- Przykładowe filtry:
  - `url_host_tld = 'pl' AND regexp_like(url_path, '/(kurs|kursy|szkolenie|akademia|webinar)')`
  - `url_host_registered_domain IN ('teachable.com','thinkific.com','mykajabi.com','systeme.io')` razem z `content_languages LIKE '%pol%'`
- **Zastosowanie:** etap skalowania, gdy pipeline ekstrakcji będzie już skalibrowany. Daje dziesiątki tysięcy URL-i i dużo szumu, a dane są nawet sprzed miesiąca.

### 3.6. Dlaczego nie liczymy na schema.org `Course`

- **12.06.2025 Google wycofał wyniki rozszerzone „Course Info”.** Lista kursów została, ale działa tylko po angielsku.
  - Źródło: [ogłoszenie Google](https://developers.google.com/search/blog/2025/06/simplifying-search-results)
- Polskie strony nie mają więc żadnego powodu, żeby dodawać JSON-LD `Course`. Research potwierdza, że w praktyce go nie ma. Niezawodnie pojawia się tylko `Product`/`Offer` z WooCommerce.
- **Wniosek:** ekstrakcja deterministyczna to OpenGraph, meta, `Product`/`Offer`, tabele cenowe i przyciski koszyka, a resztę uzupełnia LLM.

---

## 4. Architektura

```
                 ┌──────────────── ingest/ (Python, GitHub Actions cron) ────────────────┐
 źródła          │                                                                        │
 ─────────       │  discover/          fetch/              extract/            submit/    │
 seeds.txt  ───► │  manual.py     ┐                                                       │
 DataForSEO ───► │  serp.py       ├─► kolejka URL ─► robots + rate ─► fingerprint ─►      │
 Meta Ads   ───► │  meta_ads.py   │   (dedupe przez   limit + cache   + structured ─►    │
 BUR API    ───► │  bur.py        │    /lookup)                       + LLM (Claude)      │
 CommonCrawl──►  │  commoncrawl.py┘                                        │              │
                 └─────────────────────────────────────────────────────────┼──────────────┘
                                                                           │ HTTPS + Bearer INGEST_TOKEN
                 ┌──────────────── coursed.pl (Next.js 16, Vercel, Neon) ──▼──────────────┐
                 │ POST /api/ingest/lookup      → które URL-e już znamy                    │
                 │ POST /api/ingest/candidates  → ImportCandidate (PENDING / IGNORED)      │
                 │ POST /api/ingest/sites       → CreatorSite (silnik, program partnerski) │
                 │ GET  /api/ingest/categories  → drzewo kategorii dla LLM                 │
                 │                                                                         │
                 │ /admin/import  → redakcja: szkic / duplikat / odrzuć → Course (DRAFT)  │
                 │ /admin/tworcy  → strony twórców, programy partnerskie, wysyłka art. 14 │
                 │ /kursy/[slug]  → baner importu, /go/[slug] → reflink lub oficjalny URL │
                 └─────────────────────────────────────────────────────────────────────────┘
```

**Dlaczego worker nie łączy się z bazą:** produkcyjne sekrety na Vercelu są tylko do zapisu, a tak jest też bezpieczniej. Worker zna jedynie `INGEST_TOKEN` i rozmawia z aplikacją przez wąskie API. Unieważnienie tokenu odcina go całkowicie.

### 4.1. Zmiany w modelu danych (poza tym, co już jest)

**`ImportCandidateStatus`** dostaje nową wartość **`IGNORED`**. Worker zapisuje tak strony, które nie są kursem albo są zablokowane w `robots.txt`. Dzięki temu nie odwiedza ich przy każdym przebiegu, a redakcja ich nie ogląda. Zakładka w panelu jest domyślnie ukryta.

**Nowy model `CreatorSite`** (jedna domena twórcy lub firmy):

| Pole | Opis |
|---|---|
| `domain` (unikalne) | np. `example-kurs.pl` |
| `name` | nazwa marki ze strony lub z BUR |
| `salesEngine` | `publigo`, `woocommerce+learndash`, `easycart`, `teachable`, … |
| `hasAffiliateProgram`, `affiliateProgramUrl`, `affiliateParam` | np. `afp` dla Publigo |
| `contactEmail` | publiczny adres kontaktowy ze strony, do informacji z art. 14 i outreachu |
| `robotsAllowed`, `tdmReserved` | wynik ostatniego sprawdzenia |
| `art14NoticeSentAt` | kiedy wysłaliśmy informację z art. 14 RODO |
| `optedOutAt` | twórca poprosił o usunięcie: blokada ponownego importu z tej domeny |
| `lastCrawledAt`, `source` | kiedy i skąd domena trafiła do systemu |

Relacja: `Course.creatorSiteId?` oraz `ImportCandidate.creatorSiteId?`.

**`Course.lastCheckedAt`, `Course.linkStatus`** (`OK`/`DEAD`/`REDIRECTED`) służą do cotygodniowego sprawdzania linków.

**`ImportCandidate.source`** przyjmuje wartości `manual` / `serp` / `meta_ads` / `bur` / `commoncrawl` / `exa`. Pozwala mierzyć, które źródło daje zatwierdzane kursy.

### 4.2. Kontrakt API (rozszerzenie istniejącego)

- `POST /api/ingest/lookup`: przyjmuje `{ urls: string[≤500] }` i zwraca `{ known: { [canonicalUrl]: "course" | "candidate" | "ignored" | "opted_out" } }`. Worker pyta, zanim cokolwiek pobierze.
- `POST /api/ingest/candidates`: już istnieje. Dochodzi pole `source` i możliwość wysłania `status: "IGNORED"` z powodem.
- ~~`POST /api/ingest/sites`~~ — zrezygnowaliśmy z osobnego endpointu: `CreatorSite` aktualizuje się przy `POST /api/ingest/candidates` z sygnałów kandydata (`siteName`, `contactEmail`, silnik, program partnerski). Odpowiedź `blocked` oznacza domenę po sprzeciwie.
- Wszystkie endpointy chroni Bearer `INGEST_TOKEN`. Stały limit zapytań na token przez istniejący `rateLimit` (`src/lib/rate-limit.ts`), np. 600 na godzinę.

### 4.3. Pipeline jednej strony

1. **Normalizacja i deduplikacja.** `canonical.py` odwzorowuje 1:1 `src/lib/canonical-url.ts`, a wspólny plik fixtur testuje obie implementacje. Potem `lookup`.
2. **`robots.txt` i zastrzeżenie TDM.** Sprawdzamy `urllib.robotparser` dla naszego User-Agenta, a także meta `tdm-reservation` i nagłówek `TDM-Reservation`. Odmowa oznacza status `IGNORED` z powodem `robots` lub `tdm`.
3. **Pobranie strony.** `httpx` (async), timeout 15 s, maksymalnie 2 MB, tylko `text/html`, User-Agent `coursedbot/1.0 (+https://coursed.pl/zasady#usuniecie-kursu)`. Między żądaniami do tej samej domeny co najmniej 1 s przerwy. Pobrane strony trafiają do cache na dysku (ETag i Last-Modified).
4. **Fingerprint silnika** (tabela 4.4) i sygnały sprzedażowe: cena w zł, przycisk „kup / dołącz / zapisz się”, link do koszyka, słowa „moduł / lekcja / dostęp”.
   - Strona bez sygnałów dostaje `IGNORED` z powodem `not_course` i nie trafia do LLM, co oszczędza koszty.
5. **Ekstrakcja deterministyczna:** `extruct` (JSON-LD, microdata, OpenGraph), `selectolax` (tytuł, `og:image` tylko jako informacja, cena z tabel cenowych Elementora, WooCommerce i Publigo), `rel=canonical`, `lang`.
6. **Ekstrakcja przez LLM** (pkt 5): oczyszczony tekst strony (maksymalnie około 6 tys. tokenów), dane z kroku 5 i lista kategorii idą do modelu. Wraca obiekt zgodny ze schematem `CourseCandidate` (pydantic, structured outputs) z polami:
   - `isCoursePage`, `confidence`;
   - pola kursu (tytuł, autor, cena, język, poziom, forma, certyfikat);
   - `categorySlugs` z istniejącej listy;
   - `shortDescription` napisany **własnymi słowami**, maksymalnie 300 znaków.
7. **Walidacja** względem limitów z `src/schemas/ingest.ts`, potem wysyłka partiami po 50.

### 4.4. Fingerprinty silników sprzedaży (z researchu)

| Silnik | Po czym go rozpoznać | Program partnerski i reflink |
|---|---|---|
| **Publigo** (dawniej WP Idea) | `/wp-content/plugins/wp-idea/`, uchwyty `bpmj_eddcm_*`, `bpmj_eddpayu`, `edd-ajax-js`, koszyk `/zamowienie?add-to-cart=` | Wbudowany moduł. **`wpi_affiliate_program-js` na stronie oznacza, że program jest włączony.** Reflink: `?afp=KOD` (opcjonalnie `&afp-campaign=`), atrybucja ostatniego kliknięcia przez 30 dni ([docs](https://poznaj.publigo.pl/docs/jak-wlaczyc-program-partnerski/)) |
| **EasyCart / easy.tools** | Linki do `app.easycart.pl`, `cart.easy.tools`, `easl.ink`; zasoby `assets.easy.tools`. Strona sprzedażowa bywa na innym silniku | Zakładka partnerów, reflink `?ref=KOD` ([docs](https://easy.tools/docs/managing-affiliates)) |
| **WooCommerce + LMS** | `<meta name="generator" content="WooCommerce">`, `?add-to-cart=`, `/koszyk/`. LMS: `plugins/sfwd-lms` (LearnDash), `plugins/tutor` (Tutor LMS), `plugins/lifterlms`, `plugins/masterstudy-…` | Wtyczki afiliacyjne (różne). JSON-LD `Product`/`Offer` jest zwykle obecny |
| **Teachable** | `fedora.teachablecdn.com`, `*.teachable.com` | `…/a/aff_xxx/external?affcode=xxx` ([docs](https://support.teachable.com/en/articles/11682546-affiliate-links-and-resources)) |
| **Thinkific** | `cdn.thinkific.com`, `window.Thinkific`, `/enroll/{id}` | `?ref=KOD` ([docs](https://support.thinkific.com/hc/en-us/articles/360059591353)) |
| **Kajabi** | `*.mykajabi.com`, `kajabi-cdn.com`, `/offers/{id}/checkout` **(niezweryfikowane)** | Share links, 30 dni. Parametr niezweryfikowany |
| **LearnWorlds** | `cdn.mycourse.app`, `lwfiles*.mycourse.app` | — |
| **Systeme.io** | Subdomeny `*.systeme.io` | `?sa=ID` ([docs](https://help.systeme.io/article/212-how-to-send-the-affiliate-links-to-your-affiliates)) |
| **Podia** | `app.podia.com` | — |

Wniosek z researchu: część twórców chwalonych na publigo.pl przeszła już na WooCommerce z LearnDash albo Tutor LMS. Dlatego fingerprint musi rozpoznawać kilka silników naraz.

---

## 5. Ekstrakcja przez LLM: model i koszty

- **Wywołanie:** jedno zapytanie na stronę przez oficjalne SDK `anthropic` w Pythonie.
  - Odpowiedź w formacie JSON wymuszona przez structured outputs (`output_config.format`, w Pythonie `client.messages.parse()` z modelem pydantic).
  - Stały prompt systemowy i lista kategorii idą do cache (prompt caching).
  - Partie nocne idą przez **Message Batches API (−50%)**.
- **Szacunek na stronę:** około 6 tys. tokenów wejścia (cache obniża koszt stałej części), około 1 tys. tokenów wyjścia razem z myśleniem.

| Model | Cena za 1M tokenów (wejście / wyjście) | Koszt na stronę | 5 tys. stron miesięcznie | To samo przez Batch API |
|---|---|---|---|---|
| `claude-opus-5-5` | 4 $ / 20 $ | ~0,045 $ | ~225 $ | ~110 $ |
| `claude-haiku-5-5` | 0,10 $ / 0,50 $ | ~0,001 $ | ~5,5 $ | ~3 $ |

- **Decyzja do podjęcia (Twoja):** domyślnym modelem jest Opus 5.5. To prosta ekstrakcja, więc warto sprawdzić Haiku 5.5 na zestawie testowym (pkt 9) i przejść na niego tylko wtedy, gdy trafność się utrzyma.
- **Najtańsze tokeny to te niewysłane.** Strony bez sygnałów sprzedażowych odpadają przed LLM (krok 4).

---

## 6. Deduplikacja

1. **Ten sam URL.** `canonicalUrl` jest unikalny w `Course` i `ImportCandidate`. Działa już teraz.
2. **Ten sam kurs pod różnymi URL-ami** (strona kursu, landing z reklamy, koszyk). Worker wysyła `rel=canonical`, a koszyki (`/zamowienie`, `cart.easy.tools`) nie są kandydatami, tylko sygnałem.
3. **Uzupełnienie parametrów w normalizacji URL (trzeba zrobić).** Research znalazł parametry partnerskie, których `canonical-url.ts` jeszcze nie usuwa: **`afp`, `afp-campaign`** (Publigo), **`sa`** (Systeme.io), **`affcode`, `coupon`, `coupon_code`** (Teachable i Thinkific), **`affiliate_id`** (Kajabi, niezweryfikowane). Bez tej zmiany ten sam kurs z reflinkiem i bez niego dałby dwa rekordy.
4. **Ten sam kurs w innym miejscu** (np. BUR i strona dostawcy). Panel podpowiada podobne kursy: ta sama domena i podobny tytuł (trigramy `pg_trgm` albo istniejący FTS). Redakcja oznacza wtedy duplikat.

---

## 7. Prawo i zgodność (praktycznie)

| Temat | Podstawa | Co robimy |
|---|---|---|
| Kopiowanie treści stron (TDM) | Art. 26³ pr. aut. i art. 8a ustawy o bazach danych (Dz.U. 2024 poz. 1254, od 20.09.2024): eksploracja dozwolona, chyba że uprawniony zastrzegł inaczej w formie czytelnej maszynowo ([tekst](https://api.sejm.gov.pl/eli/acts/DU/2024/1254/text.html)) | Respektujemy `robots.txt` oraz `tdm-reservation`. Publikujemy tylko fakty i własny opis (cytat co najwyżej krótki, art. 29). Nie hotlinkujemy okładek |
| Bazy danych (sui generis) | TSUE C-762/19 CV-Online | Pojedyncza strona twórcy to zwykle nie „baza”. **Nie scrapujemy katalogów marketplace’ów** |
| Dane twórców | RODO art. 14; decyzja UODO w sprawie Bisnode (2019), utrzymana przez NSA III OSK 2538/21 (2023): wyjątek „niewspółmiernego wysiłku” czytany wąsko, a koszt nie jest argumentem ([UODO](https://uodo.gov.pl/en/553/1572)) | **W ciągu miesiąca od publikacji wysyłamy twórcy informację z art. 14** na publiczny adres kontaktowy (`CreatorSite.contactEmail`), z linkiem do przejęcia listingu i do usunięcia wpisu. Dokumentujemy test uzasadnionego interesu. Domena po sprzeciwie trafia na listę blokad (`optedOutAt`) |
| Linki partnerskie | Rekomendacje UOKiK dotyczące oznaczania treści reklamowych (26.09.2022): prowizja od linku to wynagrodzenie, więc treść trzeba oznaczyć | Dopisek „link partnerski” przy przycisku (jest), sekcja w `/zasady` (jest). Warto rozważyć mocniejsze oznaczenie „Reklama · link partnerski” |
| Opinie (Omnibus) | Ustawa o przeciwdziałaniu nieuczciwym praktykom rynkowym, art. 6 ust. 4 pkt 7 (trzeba poinformować, czy i jak sprawdzamy, że opinie pochodzą od konsumentów) i art. 7 pkt 25–26 (zakaz fałszywych opinii) ([tekst](https://eli.gov.pl/api/acts/DU/2023/845/text.html)) | Fałszywe opinie zostały usunięte 15.12. **Do sprawdzenia:** czy `/zasady` mówi wprost, *jak* weryfikujemy opinie. Jeśli nie, dopisać sekcję |
| BUR | Ustawa o otwartych danych; regulamin BUR (niezweryfikowany) | Przed importem pisemne potwierdzenie od PARP, że wolno ponownie wykorzystać dane. Bez danych osobowych |
| Meta Ad Library | Warunki Meta (niezweryfikowane dla użycia komercyjnego) | Z API bierzemy tylko domeny. Przed startem sprawdzić warunki |

---

## 8. Reflinki: plan monetyzacji

**Co już jest:** pola `affiliateUrl` i `affiliateProgram`, przekierowanie `/go/[slug]`, licznik kliknięć i oznaczenia (pkt 2).

**Skąd brać programy:**
- Realnie z **programów samych twórców**: Publigo `?afp=`, EasyCart `?ref=`, Teachable, Thinkific, Systeme.io.
- Polskie sieci afiliacyjne (WebePartners, Convertiser, Awin PL) nie mają widocznej kategorii kursów online. Ich listy reklamodawców są dostępne dopiero po zalogowaniu.
- Udemy (Impact, około 10%, 7 dni **(niezweryfikowane)**) i Coursera (Impact, do 45%) mają programy, ale są poza naszym celem. Można je dodać, jeśli kiedyś wejdą do katalogu.

**Proces:**
1. Worker oznacza `CreatorSite.hasAffiliateProgram` (np. po `wpi_affiliate_program-js`).
2. Panel pokazuje listę „twórcy z programem partnerskim” posortowaną po kliknięciach w `/go`.
3. Zapisujesz się do programu ręcznie, u każdego twórcy osobno.
4. Wklejasz reflink w polu `affiliateUrl`.

**Argument w rozmowie z twórcą:** „w ostatnich 30 dniach wysłaliśmy Ci N kliknięć”. Mamy te dane z `OutboundClick` od pierwszego dnia.

**Zasady:**
- Reflink nie wpływa na oceny, kolejność ani sekcję „polecane przez redakcję”.
- Każde odstępstwo od tej zasady (np. sekcja sponsorowana) wymaga osobnego, wyraźnego oznaczenia.

---

## 9. Jakość, metryki i testy

- **Zestaw testowy:** 50 ręcznie opisanych stron.
  - Skład: 30 kursów (różne silniki), 10 nie-kursów (blog, ranking, sklep), 10 trudnych przypadków (wiele kursów na stronie, kurs stacjonarny, webinar).
  - Służy do mierzenia trafności pól i klasyfikacji „to kurs / to nie kurs” oraz do wyboru modelu.
- **Metryki w logu każdego przebiegu:**
  - URL-e odkryte, nowe po `lookup`, `IGNORED` z podziałem na powody, kandydaci wysłani;
  - koszt LLM;
  - błędy pobierania.
- **Metryki redakcyjne:**
  - odsetek kandydatów zatwierdzonych, z podziałem na źródła;
  - średni czas decyzji;
  - liczba poprawek pól przed publikacją.
- **Cele na start:**
  - ≥ 80% pól poprawnych bez edycji;
  - ≥ 60% zatwierdzonych wśród kandydatów z `confidence ≥ 0,8`;
  - 0 kandydatów z domen z `optedOutAt`.
- **Testy:**
  - `pytest` + `respx`, bez sieci, na fixturach HTML (te same strony co zestaw testowy);
  - wspólne fixtury normalizacji URL dla Pythona i TypeScriptu;
  - Vitest dla nowych endpointów.

---

## 10. Ryzyka

| Ryzyko | Skutek | Przeciwdziałanie |
|---|---|---|
| Mało polskich twórców ma czytelne strony (dużo landingów z Elementora bez struktury) | Słaba ekstrakcja | Fallback na LLM i zestaw testowy. Pole `confidence` i sortowanie kolejki |
| Kolejka rośnie szybciej, niż redakcja (Ty) nadąża | Zator | Dzienny limit kandydatów, próg `confidence`, `IGNORED` dla pewnych nie-kursów |
| Koszt LLM przy skalowaniu (Common Crawl) | Rachunek | Odsiew przed LLM, Batch API, ewentualnie tańszy model po teście |
| Skarga twórcy lub UODO | Prawne | Informacja z art. 14, łatwe usunięcie, lista blokad, minimum danych |
| Zmiany w API zewnętrznych (Meta, DataForSEO, BUR) | Przestój źródła | Każde źródło to osobny moduł w `discover/`, awaria jednego nie zatrzymuje reszty |
| Pusty katalog na produkcji do czasu pierwszych importów | Rekruter lub użytkownik widzi pustą stronę | Priorytet: ręczna lista i BUR, żeby mieć pierwsze 50–100 kursów jak najszybciej |

---

## 11. Decyzje do podjęcia

1. **Model LLM:** Opus 5.5 (domyślny) czy Haiku 5.5 po teście na zestawie 50 stron.
2. **BUR:** czy zakładasz konto przez login.gov.pl i piszesz do PARP o licencję.
3. **Meta Ad Library:** czy przechodzisz weryfikację tożsamości na Facebooku.
4. **Budżet miesięczny na zewnętrzne API:** proponuję limit 20 $ (DataForSEO kilka dolarów i LLM).
5. **Kto wysyła informację z art. 14:** automatycznie z Resend po zatwierdzeniu kursu czy ręcznie z panelu (proponuję automatycznie, z szablonem zatwierdzonym przez Ciebie).
