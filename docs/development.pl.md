# Praca nad Mellow

Jak uruchomić, zbudować, przetestować i wydać Mellow. [In English](development.md). [Wróć do README](../README.pl.md).

## Język

Angielski, niemiecki, hiszpański, francuski, włoski, polski, portugalski brazylijski, rosyjski, japoński i chiński uproszczony. Nowa osoba zaczyna po angielsku i może wybrać inny w obchodzie albo w ustawieniach. Kto ma już Mellow, zostaje przy swoim języku.

Teksty angielskie są w `src/shared/i18n.ts`, pozostałe w `src/shared/texts/`. Testy sprawdzają, czy każdy język ma te same teksty, w tej samej kolejności i z tymi samymi miejscami do uzupełnienia. Ośmiu nowszych tłumaczeń nie sprawdziły jeszcze osoby, dla których to język ojczysty.

## Uruchomienie z kodu

Potrzebny jest [Node.js](https://nodejs.org) 26 lub nowszy.

```
npm install
npm start
```

Pierwsze uruchomienie pobiera listy filtrów do katalogu `filters/`; potrzebują ich też testy, więc przed `npm test` uruchom Mellow choć raz. Wersja uruchamiana z kodu trzyma dane osobno, w `%APPDATA%\Mellow Dev` (na Linuksie w `~/.config/Mellow Dev`).

## Instalator dla Windows

```
npm run dist
```

Gotowy plik to `release/Mellow-Setup-<wersja>.exe`. Instaluje się dla bieżącego użytkownika, bez praw administratora, w `%LOCALAPPDATA%\Programs\mellow`. Numer wersji pochodzi z `package.json`.

Instalator nie jest podpisany cyfrowo, więc Windows SmartScreen pokaże ostrzeżenie „System Windows ochronił ten komputer”. Trzeba wybrać „Więcej informacji”, potem „Uruchom mimo to”.

Dane użytkownika (zakładki, historia, ciasteczka, ustawienia) leżą w `%APPDATA%\Mellow`. Profil główny jest bezpośrednio w tym folderze, dodatkowe w podfolderach `profiles` i `Partitions`. Deinstalator pyta, czy je usunąć.

## Paczka dla Linuksa

Buduje się ją w Linuksie, bo narzędzie do pakowania nie działa na Windows:

```
npm ci
npm run build
npx electron-builder --linux --x64 --publish=never
```

System potrzebuje `rpm`, `binutils` i `xz-utils`. Wynik to `release/Mellow-<wersja>-amd64.deb`, `release/Mellow-<wersja>-x86_64.rpm` i `release/latest-linux.yml`. Skopiuj je do `release/` na komputerze z kluczem i uruchom `node scripts/sign-update.ts`. Klucz nigdy nie opuszcza tego komputera. Paczka `.deb` musi być pierwsza w `latest-linux.yml`, bo Mellow do 0.31.4 porównuje pobraną aktualizację tylko z pierwszym plikiem; skrypt to sprawdza.

Instalacja: `sudo apt install ./Mellow-<wersja>-amd64.deb`, na Fedorze `sudo dnf install ./Mellow-<wersja>-x86_64.rpm`, na openSUSE `sudo zypper install --allow-unsigned-rpm ./Mellow-<wersja>-x86_64.rpm`. Program trafia do `/opt/Mellow`, należy do roota i ma profil AppArmor, bo bez niego Ubuntu 24.04 blokuje sandbox. Dane użytkownika są w `~/.config/Mellow` i zostają po `sudo apt remove mellow`.

Nie ma AppImage: na Ubuntu 24.04 uruchamiałby się bez sandboxa.

`tests/packaged/linux.mjs` sprawdza paczkę systemu, na którym działa: instalację, odrzucone i przyjęte aktualizacje oraz usunięcie. Uruchamiaj go tylko w osobnym kontenerze, bo instaluje i usuwa Mellow.

## Aktualizacje

Mellow sprawdza aktualizacje 10 sekund po starcie i potem co 6 godzin, pobiera je w tle i instaluje przy zamknięciu programu. Na Linuksie instaluje je dopiero po wybraniu „Uruchom ponownie i zaktualizuj”, bo system pyta o hasło. Można też wybrać w menu „Uruchom ponownie i zaktualizuj”. Zapytanie nie zawiera żadnego identyfikatora.

Nowa wersja musi być podpisana kluczem wydawcy. Bez pasującego podpisu Mellow nawet nie zacznie jej pobierać, także gdyby ktoś przejął konto z plikami.

**Klucz.** `npm run update-key` tworzy parę kluczy: prywatny w `~/.mellow/update-key.pem`, publiczny w `src/main/update-key.ts`. Istniejącego klucza nie nadpisuje. Zrób kopię pliku `.pem` w bezpiecznym miejscu i nigdy nie wgrywaj go do repozytorium. Jeśli zginie, zainstalowane kopie nie przyjmą już żadnej aktualizacji.

**Miejsce.** Aktualizacje leżą w GitHub Releases, w tym repozytorium. Do wersji 0.31.2 nazywało się `mellow-releases`; GitHub przekierowuje stary adres, więc nigdy nie zakładaj nowego repozytorium o tej nazwie. Adres jest w `electron-builder.yml`.

**Wydanie.** Po `npm run release` utwórz na GitHubie wydanie z tagiem `v<wersja>` i wgraj z katalogu `release/` pliki `Mellow-Setup-<wersja>.exe`, `Mellow-Setup-<wersja>.exe.blockmap`, `latest.yml`, `Mellow-<wersja>-amd64.deb`, `Mellow-<wersja>-x86_64.rpm` i `latest-linux.yml`, a z `filters/` pliki `lists.json` i `resources.json`, bo licencja GPL wymaga udostępnienia użytych list i skryptów. Możesz to zrobić na stronie albo programem `gh` (`gh release create v<wersja> <pliki> -R thebiggestmatrix/Mellow --draft --title "Mellow <wersja>" --notes ""`, a potem `gh release edit v<wersja> -R thebiggestmatrix/Mellow --draft=false`). Opublikuj je dopiero, gdy są wszystkie pliki. Nic nie wysyła się samo. Starych wydań nie usuwaj, bo dzięki nim pobierana jest tylko zmieniona część.

Wersje 0.1.0 i 0.2.0 nie znają tego adresu, więc nie zaktualizują się same.

## Strona

`landing/index.html` (po angielsku) i `landing/pl/index.html` (po polsku) pisze się ręcznie i otwiera zwykłym dwukliknięciem. Pozostałe osiem wersji powstaje ze strony angielskiej i `scripts/site-texts.ts`: po każdej zmianie uruchom `node scripts/site.ts`. Polityka prywatności działa tak samo, z `scripts/policy-texts.ts`. Przyciski dla Windows i Linuksa prowadzą do plików bieżącej wersji w GitHub Releases, więc najpierw opublikuj wydanie, a potem stronę.

Pełny adres strony jest w `canonical`, `hreflang`, `og:url` i `og:image` na każdej podstronie. Jeśli się zmieni, zmień go wszędzie; testy sprawdzają, czy podstrony się zgadzają. Strona jest pod adresem https://mellow-browser.github.io. Wyświetla ją GitHub Pages z repozytorium [mellow-browser.github.io](https://github.com/mellow-browser/mellow-browser.github.io), w którym jest kopia `landing/` i pusty plik `.nojekyll`. Po każdym wydaniu skopiuj tam `landing/` i wyślij na `main`. Jeśli wysyłanie skończy się błędem 401, dodaj `-c http.postBuffer=20000000`.

## Wydawanie wersji i podbijanie Electrona

Electron zawiera silnik Chromium, więc jego aktualizacje to łatki bezpieczeństwa. Sprawdzaj je co najmniej raz na dwa tygodnie:

```
npm outdated electron
npm install --save-dev electron@latest
npm version patch --no-git-tag-version
npm run release
```

Po zmianie numeru wersji zmień go też w linkach pobierania na obu stronach w `landing/`. Jeśli o tym zapomnisz, testy się zatrzymają.

`npm run release` przerywa pracę, jeśli Electron nie jest najnowszy albo zależność ma poważną znaną lukę. Potem odświeża listy filtrów (zatrzyma się, jeśli któraś ma ponad 30 dni), uruchamia wszystkie testy, buduje instalator, sprawdza go, stronę i aktualizację z lokalnego serwera. Test aktualizacji instaluje i odinstalowuje osobną kopię o nazwie MellowTest, więc nie rusza zainstalowanego Mellow.

## Testy

```
npm test
npm run test:packaged
npm run test:landing
```

`npm test` sprawdza typy, testy jednostkowe i całą aplikację. `npm run test:packaged` sprawdza wersję spakowaną przez `npm run dist`, a `npm run test:landing` stronę w przeglądarce Edge.

## Silnik blokowania

`engine/blocker.wasm` to `adblock-rust` z przeglądarki Brave skompilowany do WebAssembly. Ten sam plik działa na Windows, Linuksie i macOS, więc do zwykłej pracy Rust nie jest potrzebny. Nową wersję silnika buduje się tak:

```
rustup target add wasm32-unknown-unknown
npm run engine
```

Skrypt sprawdza, czy w pliku nie ma nazwy konta, i odświeża spis licencji. Listy, które zepsułyby zwykłe strony albo przestały blokować znane trackery, są odrzucane zarówno przy budowaniu, jak i w działającej przeglądarce.

## Struktura

```
src/main      okna, karty, sesje, filtry, pobieranie, zapis danych
src/preload   wąski most między interfejsem a programem
src/ui        pasek, panele i strona startowa
src/shared    polecenia, tłumaczenia, rozpoznawanie adresów
engine        silnik blokowania w Rust i gotowy plik WebAssembly
scripts       budowanie silnika, pobieranie list filtrów, spis licencji
build         dodatki do instalatora
landing       strona w dziesięciu językach
tests         testy jednostkowe, aplikacji, wersji spakowanej i strony
```
