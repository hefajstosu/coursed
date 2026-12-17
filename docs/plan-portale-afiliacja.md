# coursed.pl: import z portali, afiliacja i inne kanały pozyskiwania kursów

Stan na 2026-12-17. Dokument uzupełnia [`plan-dane.md`](plan-dane.md), który opisuje import ze stron twórców. Tutaj jest drugi tor: kursy z innych portali i marketplace’ów, programy partnerskie oraz sposoby pozyskiwania kursów inne niż import.

Research z 17.12.2026. Stawki, regulaminy i API zmieniają się często, więc przed podpięciem każdego źródła trzeba je sprawdzić jeszcze raz. Rzeczy, których nie udało się potwierdzić w źródle pierwotnym, są oznaczone **(niezweryfikowane)**; zebrane są też w pkt 13.

---

## 1. Wnioski w skrócie

1. **Około 1 500 polskojęzycznych pozycji da się zaimportować od razu, bez czyjejkolwiek akceptacji.** Videopoint (474 kursy wideo, publiczny plik XML, 5% prowizji), Microsoft Learn (435 ścieżek i 136 kursów po polsku, API bez klucza) i eduweb.pl (452 kursy, publiczny plik JSON).
2. **Największy wolumen z afiliacją jest w sieci Impact:** Coursera, Udemy, Domestika, edX. Każda marka akceptuje wydawcę osobno, a Udemy wymaga 500 użytkowników miesięcznie. Stąd kolejność: najpierw katalog z punktu 1 i pierwszy ruch, potem wnioski do marek.
3. **Scraping katalogów marketplace’ów nadal odpada.** Marketplace’y wchodzą do katalogu wyłącznie kanałem licencjonowanym: plik z programu partnerskiego, oficjalne API albo pisemna zgoda.
4. **Masowy import wymaga dwóch zmian zasad projektu.** Po pierwsze, przy plikach z programów partnerskich redakcja zatwierdza źródło, a nie każdy rekord. Po drugie, strona kursu z takiego pliku nie jest indeksowana przez Google, dopóki nie ma własnej treści (opinii albo opisu redakcyjnego). Bez drugiej zmiany Google potraktuje katalog jako strony afiliacyjne bez wartości.
5. **Poza importem najlepszy stosunek efektu do nakładu mają dwa mechanizmy:** dodawanie kursu przy pisaniu opinii (użytkownik wkleja adres, worker wyciąga dane) oraz darmowe zaproszenia do opinii dla twórców.
6. **Nie znaleźliśmy polskiego serwisu z opiniami użytkowników o kursach niezależnych twórców.** Istniejące katalogi szkoleń pobierają od firm 129–1346 zł rocznie i nie mają opinii.

## 2. Co zmienia się względem dotychczasowego planu

| Zasada z `plan-dane.md` | Było | Propozycja |
|---|---|---|
| Źródła | Tylko własne strony twórców | Także portale i marketplace’y, ale wyłącznie przez plik partnerski, oficjalne API albo pisemną zgodę |
| „Człowiek zatwierdza każdy kurs” | Każdy rekord przechodzi przez `/admin/import` | Zostaje dla stron twórców. Dla plików partnerskich człowiek zatwierdza źródło i mapowanie pól, a rekordy publikują się same |
| „Zapisujemy fakty, nie treści” | Bez opisów i okładek | Opis nadal własnymi słowami (wymóg SEO, pkt 10). Okładka z pliku partnerskiego jest dozwolona, bo regulamin programu daje na nią licencję; trzeba ją usunąć po wyjściu z programu |
| Indeksacja | Każdy opublikowany kurs trafia do sitemapy | Kurs z pliku jest `noindex` i poza sitemapą, dopóki nie ma własnej treści |
| Reflink | Wklejany ręcznie w `affiliateUrl` | Budowany w `/go/[slug]` z szablonu programu; `affiliateUrl` zostaje jako nadpisanie dla pojedynczego kursu |

Zasady „reflink nie wpływa na ocenę ani kolejność” i „twórca ma kontrolę” zostają bez zmian.

---

## 3. Źródła: ile kursów i co je blokuje

| Źródło | Pozycji | Po polsku | Afiliacja | Jak dostać dane | Co blokuje start |
|---|---|---|---|---|---|
| **Videopoint** (Grupa Helion) | 474 | tak | 5% netto, 30 dni | publiczny XML | Nic. Reflinki po rejestracji w programie |
| **Microsoft Learn** | 435 ścieżek, 136 kursów z instruktorem (oraz 1 923 moduły) | tak | brak | API bez klucza | Nic. Stare API jest po terminie wycofania |
| **eduweb.pl** | 452 aktywne | tak | brak | publiczny JSON | Nic przy samych faktach i linku |
| **Udemy** | ok. 2 200 po polsku | tak | 10% bazowo, 7 dni | katalog w Impact **(niezweryfikowane)** albo plik w Admitad | Akceptacja marki; próg 500 użytkowników miesięcznie |
| **Coursera** | 26 945, w tym 4 477 z polskimi napisami | 3 kursy | 15–45%, 30 dni | plik w Impact aktualizowany codziennie | Akceptacja marki |
| **Domestika** | 4 003, w tym 769 z polskim audio | częściowo, ceny w zł | 40% pierwszy zakup, 20% kolejne | brak pliku | Akceptacja; przyjmowanie wydawców z Polski niepewne |
| **edX** | ok. 8 900 | nie | od 10% | sitemap, API na wniosek | Akceptacja marki |
| **strefakursow.pl + eduj.pl** | 967 + 1 307 | tak | 50% pierwszego zamówienia (strefakursow) | brak pliku | Pisemna zgoda właściciela (The Hero) |
| **Navoica + Copernicus College** | 1 482 + 180 edycji | tak | brak | API Open edX | Zgoda operatora (regulamin zakazuje użytku komercyjnego) |
| **Cisco NetAcad** | 12 | tak | brak | ręcznie | Nic |

Liczby pochodzą z pomiarów z 17.12.2026: pliki Videopoint i eduweb oraz API Microsoft Learn sprawdzone bezpośrednio, Udemy to suma 13 kategorii z filtrem języka, Coursera to pomiar z jej publicznego API.

---

## 4. Polskie portale i programy partnerskie

### 4.1. Grupa Helion (Videopoint, Helion, Ebookpoint): zacząć tutaj

- **Plik:** [`produkty-videopoint.xml`](https://videopoint.pl/xml/produkty-videopoint.xml) odpowiada bez logowania. 17.12.2026 miał 474 rekordy, wszystkie `typ=5` (kurs wideo) i `status=1`. Pozostałe pliki są pod [helion.pl/xml](https://helion.pl/xml/); w pliku Helionu jest 455 kursów wśród 22 317 pozycji, w większości tych samych.
- **Pola:** `ident`, `isbn`, `tytul`, `link`, `autor`, `wydawca`, `datawydania`, `okladka`, `opis` (HTML), `cenadetaliczna`, `cena`, `znizka`, `status`, `bestseller`, `nowosc`, `md5`, opcjonalnie `seriatematyczna`. Nie ma ocen, czasu trwania ani liczby lekcji.
- **Program:** [program-partnerski.helion.pl](https://program-partnerski.helion.pl/), 5% netto, atrybucja ostatniego partnera przez 30 dni, wypłata od 50 zł, dla firm i osób prywatnych.
- **Czy wolno budować katalog:** [regulamin](https://program-partnerski.helion.pl/regulamin/firma.htm) wymienia okładki, opisy i spisy treści i stwierdza: „Księgarnia upoważnia Partnera do wykorzystania w celach promocyjnych powyższych materiałów, bez konieczności uzyskania indywidualnego zezwolenia”. [Dokumentacja](https://program-partnerski.helion.pl/dokumentacjapp.pdf) opisuje skrypt, który pobiera całą bazę co kilka dni.
- **Zastrzeżenia:**
  - regulamin (ostatnia zmiana w 2018) nie wymienia pliku XML z nazwy, więc przed publikacją warto dostać potwierdzenie mailem (`pp@helion.pl`);
  - opinii czytelników Helionu nie importujemy: [FAQ](https://program-partnerski.helion.pl/info/faq.htm) mówi, że Helion nie ma zgody autorów opinii na publikację gdzie indziej;
  - partnera można wykluczyć bez uprzedzenia, a regulamin zmienić z 7-dniowym wyprzedzeniem.
- **Nie zapisywać się do Helionu przez WebePartners.** Tam Videopoint daje „do 4%”, a regulamin sieci przewiduje 2 000 zł netto kary za przejście z reklamodawcą na współpracę bezpośrednią.

### 4.2. strefakursow.pl i eduj.pl (ten sam właściciel, The Hero)

- **Program strefakursow:** [50% netto pierwszego zamówienia](https://strefakursow.pl/program_partnerski.html) w ciągu 30 dni od kliknięcia. To najwyższa stawka w całym badaniu.
- **Dane:** partner dostaje tylko kreacje graficzne i linki. Pliku z ofertą nie ma.
- **Zakazy z [regulaminu](https://strefakursow.pl/regulamin_programu_partnerskiego.html) (§5.4):** kopiowanie opisów kursów i innych treści oraz zakładanie profili „w porównywarkach cenowych lub innych serwisach agregujących informacje”, jeśli mogłyby mylić co do właściciela.
- **eduj.pl:** marketplace wielu autorów (1 307 produktów), bez programu partnerskiego.
- **Wniosek:** jedna rozmowa (`pp@strefakursow.pl`) może otworzyć około 2 270 pozycji, ale tylko za pisemną zgodą. Pobranie listy kursów z ich sitemapy bez zgody to dokładnie ten przypadek, którego unikamy (pkt 9).

### 4.3. eduweb.pl

- **Dane:** serwis sam publikuje [`catalog.json`](https://eduweb.pl/agent/catalog.json) (wskazany w [`llms.txt`](https://eduweb.pl/llms.txt)): 639 tytułów, z czego 452 aktywne. Pola: `slug`, `name`, `subtitle`, `description` (skrócony), `category`, `technology`, `author`, `format`, `minutes`, `lessons`, `url`. Nie ma cen ani okładek.
- **Ograniczenie:** plik ma służyć wyszukiwaniu i linkowaniu, licencji na republikację opisów nie ma. Bierzemy fakty i link, opis piszemy sami.
- **Afiliacja:** brak. Przy okazji warto zapytać o współpracę (`hello@eduweb.pl`).

### 4.4. Nauka języków: źródło przychodu, nie katalogu

Każdy z tych serwisów to jedna lub kilka pozycji w katalogu, za to z wysoką prowizją.

| Serwis | Gdzie | Stawka |
|---|---|---|
| Tutlo | [własny program](https://tutlo.com/pl/program-partnerski/) | 600 zł brutto za opłaconą umowę 12 lub 24 miesiące; regulamin ma karę umowną 5 000 zł |
| Novakid | MyLead, Awin, Impact | 60 EUR za sprzedaż (MyLead), cookie 7 dni |
| Preply | MyLead, Admitad | cookie 30 dni; stawka podana niejasno |
| Lerni | MyLead, Awin | 18,75%, cookie 30 dni |
| Taalhammer | [własny program](https://taalhammer.com/pl/partnerzy/) | 30% netto przez 12 miesięcy, cookie 90 dni |

Bez programu dla wydawców: eTutor, SuperMemo, Fluentbe, Speakingo.

### 4.5. Czego w Polsce nie ma

- **Bootcampy:** Coders Lab i Kodilla mają tylko polecenia dla własnych kursantów. Future Collars, infoShare Academy i CODE:ME nie mają publicznego programu. Zostaje kontakt bezpośredni.
- **Katalog zbiorczy platform twórców:** Publigo, easy.tools, Zanfia, WebToLearn i Naffy nie mają jednego miejsca, w którym afiliant znajdzie kursy wielu twórców. Program prowadzi zawsze pojedynczy sprzedawca. W EasyCart samo dopisanie `?ref=` nie działa, dopóki sprzedawca nie doda partnera ([dokumentacja](https://easy.tools/docs/defining-your-partners)). To potwierdza plan z `plan-dane.md` (E7): do twórców trzeba pisać pojedynczo.
- **Pominąć:** Złote Myśli (ebooki), ekademia.pl (dziś SaaS), Legimi, Empik Go, ESKK (w likwidacji).

---

## 5. Globalne marketplace’y

### 5.1. Przegląd

| Platforma | Sieć | Prowizja | Cookie | Dane katalogu | Treści dla Polaków | Werdykt |
|---|---|---|---|---|---|---|
| Udemy | Impact | 10% bazowo | 7 dni | API zamknięte; katalog w Impact niepotwierdzony | ok. 2 200 kursów po polsku, polska wersja serwisu | Najwięcej treści po polsku, ale próg ruchu |
| Coursera | Impact | 15–45% | 30 dni | plik aktualizowany codziennie | 4 477 kursów z polskimi napisami | Pierwszy wniosek |
| Domestika | Impact | 40% / 20% | 30 dni | brak pliku | polska wersja, ceny w zł, 769 kursów z polskim audio | Obiecująca, akceptacja niepewna |
| edX | Impact | od 10% | nie podano | sitemap, API na wniosek | brak | Drugi rzut |
| Skillshare | Impact | 20%, maks. 34 USD | 30 dni | sitemap | brak wersji polskiej | Niski priorytet |
| DataCamp | Impact | 15–20% planu rocznego | do 30 dni | brak informacji | polska strona programu | Nisza data/AI |
| Educative | własny | 20% | 30 dni | sitemap | nie sprawdzono | Prosty start, niski priorytet |
| Pluralsight, Codecademy, Udacity | CJ, Pepperjam, Impact | niskie | 7–30 dni | — | brak | Pominąć na start |
| LinkedIn Learning, MasterClass, FutureLearn, Brilliant | program zamknięty albo brak oficjalnej strony | — | — | — | — | Pominąć |

### 5.2. Udemy

- **Affiliate API jest zamknięte od 1.01.2025** ([komunikat w dokumentacji](https://www.udemy.com/developers/affiliate/)). Następcy nie ma. Program działa w [Impact](https://www.udemy.com/affiliate/).
- **Wymogi:** działająca strona i 500 unikalnych użytkowników miesięcznie przez ostatnie 3 miesiące (albo 500 obserwujących). Ruch sprawdzają w Similarweb, nowe strony mogą dostać odmowę. Wydawcy spoza USA są przyjmowani.
- **Zakazy:** płatne reklamy, licytowanie marki, marka w domenie, scrapowanie ([umowa API](https://www.udemy.com/terms/api/), §3.4 i §3.6).
- **Treści:** wolno użyć grafiki kursu i części opisu do rzetelnej promocji. Nie wolno kopiować spisu lekcji ani wideo.
- **Jak dostać listę kursów:** nie wiadomo, czy Udemy wystawia katalog w Impact (widać to dopiero po akceptacji). Drugą drogą jest [oferta „Udemy WW” w Admitad](https://www.admitad.com/store/offers/udemy-ww/), przy której wymieniony jest plik produktowy.

### 5.3. Coursera

- **Program:** [15–45%](https://www.coursera.org/about/affiliates), cookie 30 dni, bez ograniczeń krajowych, plik produktowy aktualizowany codziennie.
- **Publiczne API (`api.coursera.org/api/courses.v1`) odpowiada bez klucza, ale nie jest podstawą importu.** `robots.txt` blokuje `/api/`, a [regulamin z 1.01.2026](https://www.coursera.org/about/terms) zakazuje scrapowania i użytku komercyjnego bez pisemnej zgody.
- **Do ustalenia po akceptacji:** standardowy plik Impact nie ma pola języka ani napisów. O listę kursów z polskimi napisami trzeba zapytać opiekuna programu albo poprosić o zgodę na użycie API.

### 5.4. Fuzja Coursery i Udemy

Połączenie zamknięto 11.05.2026; Udemy jest spółką zależną Coursery ([komunikat](https://blog.coursera.org/coursera-and-udemy-are-now-one-company-creating-the-worlds-most-comprehensive-skills-platform/), [raport 10-Q](https://www.sec.gov/Archives/edgar/data/0001651562/000165156226000072/cour-20260930.htm)). Platformy działają na razie osobno i mają osobne kampanie w Impact. Programy mogą zostać połączone, więc reflinki trzeba budować w jednym miejscu (`/go/[slug]`), a nie zapisywać gotowe w bazie.

### 5.5. Domestika i edX

- **Domestika:** [program](https://www.domestika.org/en/affiliates) płaci też 2 USD za rejestrację. Agencja prowadząca program podaje jako rynek docelowy USA, Kanadę i Amerykę Łacińską, więc wniosek z Polski może zostać odrzucony. Bez pliku produktowego zostaje ręczne dodawanie wybranych kursów.
- **edX:** [program](https://www.edx.org/affiliate-program) nie pozwala promować studiów magisterskich i bootcampów. Dokumentacja Course Catalog API zastrzega, że API nie służy do afiliacji.

---

## 6. Sieci afiliacyjne

| Sieć | Co daje | Narzędzia | Warunki | Werdykt |
|---|---|---|---|---|
| **Impact** | Coursera, edX, Skillshare, Domestika, Udemy, DataCamp | API katalogów i [API linków](https://integrations.impact.com/impact-publisher/reference/create-a-tracking-link); deep link ma stały wzór z parametrem `?u=` | bezpłatnie, weryfikacja ok. 2 dni, wypłata od 10 USD, także w PLN | **Pierwsza** |
| **Admitad** | Udemy, Coursera, Skillshare, Preply, Novakid | plik produktowy przy ofercie, API deep linków | bezpłatnie, wypłata od 30 USD | **Druga**, zapasowa droga do Udemy i Coursery |
| **Awin** | Novakid, Lerni, Fiszki i inne marki językowe | pliki CSV, API linków | bez opłat, wypłata od 100 zł | Gdy powstanie sekcja językowa |
| **MyLead** | Novakid, Preply, Lerni, Coders Lab (5,25%) | API ofert | wypłata od 100 EUR | Tylko dla marek, których nie ma gdzie indziej |
| **Convertiser** | lista reklamodawców niepubliczna | najlepiej udokumentowane API w Polsce; [`offers/detect`](https://docs.convertiser.com/publisher/offers-detect-list) rozpoznaje reklamodawcę po adresie | wypłata od 50 zł | Sprawdzić ofertę po rejestracji |
| **WebePartners** | Videopoint, Helion, Tutlo, Fiszki | pliki XML, klucz API | wypłata od 100 zł; kara 2 000 zł za przejście na współpracę bezpośrednią | Pominąć (Helion i Tutlo mają lepsze programy własne) |
| Tradedoubler, TradeTracker, CJ, Rakuten, Partnerize | brak istotnych marek edukacyjnych dla Polski | — | — | Pominąć |

Sprostowanie do `plan-dane.md`: tamten dokument mówił, że polskie sieci nie mają widocznej kategorii kursów. WebePartners ma kategorię [„Edukacja i szkolenia”](https://webepartners.pl/programy-partnerskie-kategoria/edukacja-i-szkolenia/).

**Narzędzia, które same zamieniają zwykłe linki na partnerskie** (Skimlinks, Sovrn Commerce, Yieldkit, digidip, Takeads): nie na start. Marki, o które chodzi, są dostępne bezpośrednio, narzędzia zabierają nieujawnioną część prowizji, a progi wypłat są wyższe (55–100 EUR). Mogą się przydać później jako warstwa zapasowa w `/go/[slug]` dla domen bez umowy. Najlepiej pasują Takeads (publiczny katalog z Udemy, Courserą, Skillshare i Domestiką, dopuszcza mały ruch) i Skimlinks (link budowany po stronie serwera, [dokumentacja](https://developers.skimlinks.com/link.html)).

---

## 7. Źródła bez afiliacji

Darmowe kursy też są wartościowe dla katalogu, bo ludzie je oceniają, a ruch z nich pomaga przejść próg Udemy.

- **Microsoft Learn.** `GET https://learn.microsoft.com/api/catalog/?locale=pl-pl` działa bez klucza i odświeża się codziennie. Pole `locale` odróżnia treść polską od angielskiej: 435 z 849 ścieżek i 1 923 z 3 554 modułów są po polsku. Proponuję importować ścieżki i kursy z instruktorem, a moduły pominąć (to jednostki po 10–60 minut).
  - **Ryzyko:** [dokumentacja](https://learn.microsoft.com/en-us/training/support/catalog-api) zapowiadała wycofanie tego adresu po czerwcu 2026, a następca wymaga rejestracji aplikacji. Regulamin API wymaga aktualności danych i ogranicza budowanie baz poza przewidzianym zastosowaniem; dokumentacja przewiduje jednak linkowanie do treści z własnego serwisu.
- **Navoica i Copernicus College.** Obie platformy mają to samo publiczne API Open edX (1 482 i 180 edycji kursów po polsku), ale `robots.txt` je blokuje, a [regulamin Navoica](https://navoica.pl/tos) zakazuje użytku komercyjnego. Import dopiero po zgodzie OPI PIB (`navoica@opi.org.pl`) i Copernicus Center.
- **Cisco NetAcad.** 12 kursów z wersją polską. Dodać ręcznie.
- **BUR (etap E4 z roadmapy).** Zbiór „Baza Usług Rozwojowych – API” ma na dane.gov.pl licencję [CC BY-NC-ND 4.0](https://api.dane.gov.pl/1.4/datasets/2746,baza-uslug-rozwojowych-api): bez użycia komercyjnego i bez utworów zależnych. Serwis z linkami partnerskimi jest użyciem komercyjnym, więc bez pisemnej zgody PARP import z BUR odpada.
- **Odrzucone:** publiczne API Coursery i edX (regulaminy), Khan Academy (API usunięte), YouTube Data API (dane trzeba odświeżać co 30 dni, zakaz własnych metryk), zbiory z Kaggle i Hugging Face (stare, bez licencji), MIT OpenCourseWare (licencja niekomercyjna, tylko po angielsku), Europass (0 ofert kursów dla Polski).

---

## 8. Inne kanały pozyskiwania kursów (poza importem)

Kolejność według stosunku efektu do nakładu. Przy każdym kanale jest serwis, który tak działa.

1. **Dodanie kursu przy pisaniu opinii.** Użytkownik nie znajduje kursu, wkleja adres, a worker od razu wyciąga dane i tworzy szkic. Wpis przychodzi z treścią i nie wymaga udziału twórcy. Glassdoor tworzy profil firmy przy pierwszej opinii, Trustpilot po wpisaniu adresu strony. Dziś `/zglos-kurs` kończy się na formularzu dla redakcji.
2. **Pliki z programów partnerskich** (pkt 4–6). Tak zarabiają Class Central i Coursesity.
3. **Zaproszenia do opinii jako darmowa usługa dla twórcy.** Twórca sam zakłada wpis, bo dostaje link dla kursantów, opinie i widżet. Ceneo wysyła ankietę po zakupie, Trustpilot z adresu w kopii maila z zamówieniem. Przejmowanie listingu i widżet już mamy; brakuje linku z zaproszeniem.
4. **Darmowy profil bez limitu i kontakt z firmami szkoleniowymi.** Konkurenci biorą za wpis pieniądze: [szkolenia.com](https://www.szkolenia.com/panel/dodaj) 129 zł netto za szkolenie, inne katalogi 49–1346 zł rocznie. Firmy są przyzwyczajone do samodzielnego dodawania ofert, więc „za darmo i z opiniami” łatwo zakomunikować.
5. **Własny format pliku z ofertą.** Dostawca podaje jeden adres XML, JSON albo CSV, który pobieramy raz na dobę, jak [Ceneo](https://www.ceneo.pl/poradniki/Instrukcja-tworzenia-pliku-XML). Sklepy na WooCommerce wystawiają listę produktów bez klucza przez [Store API](https://developer.woocommerce.com/docs/apis/store-api/), więc twórca po przejęciu listingu może podać samą domenę. Żaden polski katalog szkoleń nie opisuje publicznie takiego importu.
6. **Odznaki, rankingi roczne i zniżki dla naszych użytkowników.** Twórca wkleja odznakę na stronę i przejmuje wpis. SwitchUp rozdaje odznaki „Best Bootcamps”, Course Report negocjuje zniżki, Eventis wymaga od organizatora 5% zniżki.
7. **Redakcyjne zestawienia kategorii na blogu.** Każde wymusza ręczne dodanie kilkunastu kursów i ściąga zgłoszenia pominiętych twórców.
8. **Konektory do platform sprzedaży.** Twórca wkleja klucz tylko do odczytu, a my pobieramy jego kursy. API mają Teachable, Kajabi, [easy.tools](https://developers.easy.tools/easycart/products/get-products) i WebToLearn. Platform jest dużo, więc nakład rośnie z każdą kolejną.
9. **Partnerstwo z polską platformą sprzedaży** (opcja „opublikuj w coursed.pl” w Publigo albo easy.tools). Największy możliwy efekt, ale zależy od partnera i wymaga pokazania ruchu.
10. **Redaktorzy-wolontariusze z punktami**, jak w Filmwebie i Lubimyczytać. Opłaca się dopiero przy większym ruchu.

Odkrywanie przez wyniki Google, Meta Ad Library i Common Crawl jest już w roadmapie (E5, E8) i zostaje bez zmian.

---

## 9. Ograniczenia prawne

To przegląd z podstawami, nie porada prawna.

| Sposób pozyskania | Podstawa | Ryzyko | Warunki |
|---|---|---|---|
| Plik z programu partnerskiego | Odwołalna licencja z regulaminu programu lub sieci | Niskie prawnie, średnie biznesowo | Tylko do promocji reklamodawcy; dane aktualne; po wyjściu z programu usunąć materiały; oznaczyć reklamę |
| Oficjalne API | Warunki API | Zależy od dostawcy | Czytać warunki: Udemy, Coursera i edX zakazują takiego użycia |
| Strona twórcy (obecny tor) | Fakty nie są chronione; wyjątek eksploracji tekstu i danych | Niskie do średniego | Tylko fakty, `robots.txt`, zastrzeżenia, RODO art. 14, sprzeciw |
| Katalog marketplace’u bez zgody | Brak; przeciw: prawo do baz danych i wyrok TSUE [CV-Online](https://eur-lex.europa.eu/legal-content/PL/TXT/?uri=CELEX:62019CJ0762) | Wysokie dla producentów z UE (Helion, strefakursow) | Nie robimy |
| Dane od dostawcy | Zgoda albo umowa | Niskie | Zapisać zakres zgody i kanał wycofania |

Najważniejsze ustalenia:

- **Wyjątek eksploracji tekstu i danych nie legalizuje publikacji katalogu.** Pozwala zrobić kopię roboczą do analizy. Publikacja istotnej części cudzej bazy to nadal „wtórne wykorzystanie” ([ustawa o ochronie baz danych](https://api.sejm.gov.pl/eli/acts/DU/2024/1769/text.html), art. 6 i 8).
- **Konto w programie partnerskim oznacza akceptację regulaminu.** Zakazy z regulaminu (np. kopiowania opisów w strefakursow) wiążą nas wtedy wprost.
- **Licencja z pliku partnerskiego jest odwołalna.** Awin: „all licences will terminate” po rozwiązaniu umowy; Helion może wykluczyć partnera bez uprzedzenia. Opisy i okładki z plików muszą być oznaczone w bazie tak, żeby dało się je usunąć jednym poleceniem.
- **Ocen z cudzej platformy nie pokazujemy jako własnych.** „4,6 na Udemy” to fakt, ale Google zakazuje agregowania ocen z innych serwisów w danych strukturalnych, a przy nieaktualnej liczbie wprowadzamy w błąd. Jeśli w ogóle, to zwykłym tekstem z nazwą źródła i datą.
- **Kolejność wyników trzeba opisać.** [Ustawa o przeciwdziałaniu nieuczciwym praktykom rynkowym](https://api.sejm.gov.pl/eli/acts/DU/2023/845/text.html) (art. 6 ust. 4 pkt 8) wymaga podania głównych parametrów ustalających kolejność także wtedy, gdy zakup odbywa się gdzie indziej. W `/zasady` nie ma dziś takiej sekcji.
- **Oznaczenie reklamy:** obecny dopisek „Reklama · link afiliacyjny” i `rel="sponsored"` są zgodne z [rekomendacjami UOKiK](https://uokik.gov.pl/download/26685) i wytycznymi Google.
- **Nazwiska autorów z plików to dane osobowe.** Obecna procedura z art. 14 RODO jest zbudowana wokół domeny twórcy. Przy plikach partnerskich trzeba ją opisać osobno w polityce prywatności i w teście uzasadnionego interesu. To punkt do rozstrzygnięcia przed importem.

---

## 10. SEO: jak nie zaszkodzić domenie

[Zasady Google dotyczące spamu](https://developers.google.com/search/docs/essentials/spam-policies) opisują dokładnie ten przypadek:

- strony afiliacyjne bez wartości to takie, na których „product descriptions and reviews are copied directly from the original merchant without any original content or added value”;
- nadużyciem jest też „scraping feeds, search results, or other content to generate many pages…, where little value is provided to users”.

Dobre strony afiliacyjne dodają według Google własne opinie, oceny, porównania i nawigację po kategoriach. To jest dokładnie to, co coursed.pl ma dawać, ale dopiero gdy opinie się pojawią.

Zasady wdrożenia:

1. **Import oddzielony od indeksacji.** Kurs z pliku jest domyślnie `noindex, follow` i poza sitemapą. Nie blokujemy go w `robots.txt`, żeby Google widział znacznik.
2. **Indeksujemy stronę kursu, gdy ma własną wartość:** co najmniej jedną opinię z treścią, opis redakcyjny albo dane, których nie ma u sprzedawcy.
3. **Od razu indeksujemy strony zbiorcze:** kategorie, zestawienia, profile twórców.
4. **Wdrażamy partiami** (setki, potem tysiące) i obserwujemy w Search Console status „Crawled – currently not indexed”.
5. **Ten sam kurs z kilku źródeł to jedna strona** z kilkoma ofertami.
6. **Opisy własne.** Opis z pliku służy tylko jako wejście do własnego streszczenia.
7. **`AggregateRating` wyłącznie z własnych ocen.** Tak jest już teraz w `src/app/(public)/kursy/[slug]/page.tsx`.

Przy 10–50 tys. stron problemem jest jakość, a nie budżet indeksowania: przewodnik Google o budżecie dotyczy serwisów od miliona stron.

---

## 11. Zmiany w kodzie

1. **Źródło i identyfikator rekordu.** `Course` dostaje `sourceKey` (np. `helion-videopoint`, `mslearn`, `eduweb`, `impact-coursera`) i `externalId`, unikalne razem. Do tego `feedSeenAt` (kiedy rekord był ostatnio w pliku) i znacznik, że okładka pochodzi z licencji programu.
2. **Osobna ścieżka dla plików.** Nowy endpoint, np. `POST /api/ingest/feed`, który tworzy i aktualizuje kursy po parze `sourceKey` + `externalId`, z pominięciem kolejki `/admin/import`. Źródło musi być wcześniej włączone w panelu. Obecny `POST /api/ingest/candidates` zostaje dla stron twórców.
3. **Programy partnerskie jako konfiguracja.** Tabela `AffiliateProgram`: klucz, sieć, domena sprzedawcy, szablon linku. `src/app/go/[slug]/route.ts` buduje reflink z `officialUrl` w chwili kliknięcia. Zmiana sieci albo identyfikatora to wtedy jedna zmiana, a nie aktualizacja tysięcy rekordów.
4. **Indeksacja.** `generateMetadata` na stronie kursu zwraca `robots: noindex, follow` dla kursów z pliku bez własnej treści, a `src/app/sitemap.ts` je pomija. Dziś sitemap zawiera wszystkie opublikowane kursy.
5. **Worker.** Moduły `ingest/src/coursed_ingest/feeds/` (`helion.py`, `mslearn.py`, `eduweb.py`, później `impact.py`) i polecenie `ingest feed --source …`. Lista `PLATFORM_HOSTS` w `pipeline.py` zostaje: stron marketplace’ów nadal nie pobieramy.
6. **Kategorie i opisy.** Mapowanie na drzewo kategorii i krótki opis własnymi słowami robi model na podstawie tytułu i opisu z pliku. Przy Haiku 5.5 to około 0,001 $ za kurs, czyli kilka dolarów za cały import.
7. **Wycofywanie.** Rekord, którego nie ma w dwóch kolejnych pobraniach pliku, wraca do szkiców. Polecenie „zakończ program” usuwa okładki z licencji i reflinki dla całego `sourceKey`.
8. **Dodanie kursu przy opinii.** Formularz przyjmuje adres, tworzy kandydata z nowym źródłem `user` i uruchamia ekstrakcję od razu, zamiast czekać na przebieg tygodniowy.
9. **`/zasady`.** Sekcja „Skąd są kursy w katalogu” musi wymienić pliki partnerów (dziś mówi, że każdy wpis sprawdza człowiek). Dochodzi sekcja „Jak ustalamy kolejność”.
10. **Okładki.** Host `static01.helion.com.pl` w `images.remotePatterns` w `next.config.ts`.

---

## 12. Proponowana kolejność

| Etap | Zakres | Wynik | Zależy od Ciebie |
|---|---|---|---|
| **P1** | Ścieżka plików (pkt 11.1–11.7), importery Videopoint, Microsoft Learn i eduweb, zasady indeksacji, aktualizacja `/zasady` | ok. 1 500 polskich pozycji w katalogu | Akceptacja dwóch zmian zasad (pkt 2); rejestracja w programie Helion |
| **P2** | Dodanie kursu przy opinii; link z zaproszeniem do opinii dla twórców | Katalog rośnie sam, pierwsze strony z własną treścią | — |
| **P3** | Konto w Impact, wnioski do Coursery, Domestiki i edX; importer plików Impact; szablony reflinków | Do kilku tysięcy pozycji z afiliacją | Konto wydawcy i wnioski |
| **P4** | Udemy po przekroczeniu 500 użytkowników miesięcznie; Admitad jako droga zapasowa | ok. 2 200 kursów po polsku | Wniosek do Udemy |
| **P5** | Źródła za zgodą: strefakursow i eduj, Navoica, BUR | Do 3 700 pozycji | Maile z prośbą o zgodę |
| **P6** | Własny format pliku dla dostawców, konektor WooCommerce, odznaki | Dostawcy zasilają katalog sami | — |

P1 nie wymaga czekania na nikogo: import może ruszyć bez identyfikatora partnera, a reflinki włączą się po jego dodaniu.

**Twoje zadania:**

| Kiedy | Co |
|---|---|
| przed P1 | Decyzja w sprawie dwóch zmian zasad. Rejestracja w [programie Helion](https://program-partnerski.helion.pl/) i mail na `pp@helion.pl` z pytaniem o użycie pliku XML w serwisie z ocenami |
| przed P3 | Konto wydawcy w Impact; wnioski do Coursery, Domestiki, edX |
| przed P4 | Wniosek do Udemy, gdy Similarweb pokaże 500 użytkowników miesięcznie |
| przed P5 | Maile: The Hero (`pp@strefakursow.pl`), OPI PIB (`navoica@opi.org.pl`), PARP (zgoda mimo licencji CC BY-NC-ND), eduweb (`hello@eduweb.pl`) |
| w dowolnym momencie | Programy językowe: Tutlo, Taalhammer, MyLead |

---

## 13. Niezweryfikowane i do potwierdzenia

- **Katalogi w Impact:** czy Udemy, Coursera i edX wystawiają pełny katalog i z jakimi polami. Widać to dopiero po akceptacji.
- **Stawka Udemy w 2026:** ostatnie źródło pierwotne jest z 31.01.2024. Strony pomocy dla partnerów są dziś za logowaniem, czytaliśmy kopie z archiwum.
- **Aktualny regulamin afiliacyjny Udemy:** adres `udemy.com/terms/affiliate` zwraca „nie znaleziono”.
- **Plik Udemy w Admitad:** format, pola i to, czy Admitad jest dopuszczoną drogą po przejściu Udemy do Impact.
- **Domestika:** czy przyjmuje wydawców z Polski.
- **Helion:** brak pisemnego potwierdzenia, że plik XML wolno wykorzystać w serwisie z ocenami.
- **Microsoft Learn:** jak długo stary adres API pozostanie aktywny.
- **Navoica:** czy regulamin wiąże niezalogowanego użytkownika API i jakie są licencje poszczególnych kursów.
- **Połączenie programów Udemy i Coursery:** brak komunikatu.
- **Udział narzędzi typu Skimlinks w prowizji:** nie jest publikowany.
- **Polskie orzecznictwo o scrapingu:** nie znaleźliśmy zweryfikowanego wyroku; ocena ryzyka opiera się na orzeczeniach TSUE.
- **Class Central:** serwis blokuje automatyczne pobieranie, więc jego praktyk indeksacji nie potwierdziliśmy.
