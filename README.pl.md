<p align="center"><img src="docs/img/banner.svg" alt="Mellow" width="100%"></p>

<h1 align="center">Przeglądarka, która się nie narzuca</h1>

<p align="center">Jeden cienki pasek, a reszta to strona. Mellow blokuje reklamy i trackery od pierwszego uruchomienia.<br>Bez telemetrii, kont i funkcji AI.</p>

<p align="center"><a href="https://mellow-browser.github.io/pl/#pobierz"><img src="docs/img/download-pl.svg" alt="Pobierz" height="54"></a></p>

<p align="center">Za darmo na Windows 10 i 11, Ubuntu, Debiana, Linux Minta, Fedorę i openSUSE.<br><a href="https://mellow-browser.github.io/pl/">Strona Mellow</a> | <a href="https://www.youtube.com/@MellowBrowser">YouTube</a> | <a href="README.md">In English</a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="landing/img/window-pl-dark.webp">
  <img src="landing/img/window-pl-light.webp" alt="Okno Mellow: cienki różowy pasek z adresem i czterema kartami, a pod nim strona z obrazem kwitnącego drzewa." width="100%">
</picture>

## <img src="mellow-logo/svg/icon.svg" alt="" width="30" align="absmiddle"> Miejsce dla strony

- Split View: od dwóch do czterech stron naraz, z uchwytami do zmiany szerokości i wysokości
- podgląd linku: Alt i kliknięcie otwiera link w okienku nad stroną, z którego można zrobić kartę
- tryb czytania, szukanie na stronie, powiększenie pamiętane dla każdej witryny, pełny ekran, drukowanie
- zapis całej strony do PDF albo jako obraz
- ukrywanie wybranych elementów na stałe, własny CSS dla witryny, przyciemnianie jasnych stron (domyślnie wyłączone)
- wideo w małym oknie nad innymi programami, miękkie przewijanie kółkiem w trzech stopniach
- gesty do cofania i przechodzenia dalej (domyślnie wyłączone)

## <img src="mellow-logo/svg/sleeping-tab.svg" alt="" width="30" align="absmiddle"> Karty pod kontrolą

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="landing/img/split-pl-dark.webp">
  <img src="landing/img/split-pl-light.webp" alt="Karty z boku w dwóch grupach z nazwami i dwie strony obok siebie w Split View." width="100%">
</picture>

- grupy z nazwą i kolorem, foldery przypiętych kart i przestrzenie: osobne zestawy kart w jednym oknie
- karty u góry albo z boku, gdzie zwijają się do ikon lub chowają całkiem
- lista otwartych kart z wyszukiwaniem, ponowne otwieranie zamkniętych, przywracanie kart po restarcie
- lista tego, co gra, z zatrzymywaniem i wyciszaniem, oraz liczba nieprzeczytanych na przypiętych kartach
- nieużywane karty zasypiają po 30 minutach; czas można zmienić, a wybrana strona może nie zasypiać
- zamykanie kart nieużywanych od 1, 7 lub 30 dni (domyślnie wyłączone)

## <img src="mellow-logo/svg/private-mode.svg" alt="" width="30" align="absmiddle"> Prywatność i bezpieczeństwo

- blokuje reklamy i trackery silnikiem `adblock-rust` z Brave i listami EasyList, EasyPrivacy, uBlock Origin i Brave Unbreak; dla wybranej strony można to wyłączyć
- ostrzega przed stronami wyłudzającymi dane (lista jest na Twoim komputerze), brakiem szyfrowania, złym certyfikatem i plikami, które mogą uruchomić program
- okna prywatne, które nie zostawiają na dysku historii ani ciasteczek
- podgląd i usuwanie ciasteczek, opcjonalnie po każdym zamknięciu ostatniej karty witryny
- logowanie kluczem dostępu przez Windows Hello
- zgody stron do obejrzenia i cofnięcia; kończą się po zamknięciu Mellow
- strona, która zasypuje Mellow tysiącami zapytań na sekundę, jest zatrzymywana
- aktualizacje podpisane kluczem wydawcy, więc podmieniony plik zostaje odrzucony

Co jest chronione, a co nie, opisuje [model zagrożeń](docs/threat-model.pl.md).

## <img src="mellow-logo/svg/downloaded.svg" alt="" width="30" align="absmiddle"> Po Twojemu

- jasny lub ciemny motyw, siedem kolorów albo własny, wysokość paska, rogi, rozmiar tekstu, okno ze szkła w Windows 11 (od 22H2)
- nowa karta z logo, zegarem, zakładkami i własnym obrazem albo pusta
- skróty do zmiany, wybór przycisków na pasku, wybrane ustawienia Chromium, oszczędzanie baterii
- profile z osobnymi kartami, zakładkami, historią, ciasteczkami i rozszerzeniami
- zakładki i ustawienia synchronizowane między komputerami przez wybrany folder, zaszyfrowane i bez konta
- ustawienia do zapisania w pliku i wczytania na innym komputerze
- krótki obchód z konfiguracją i muzyką przy pierwszym uruchomieniu, który można pominąć
- domyślnie DuckDuckGo, a do wyboru sześć innych wyszukiwarek albo własna
- szukanie prosto na stronie, na przykład `yt kot`, i polecenia menu wpisywane w pasku adresu
- podpowiedzi z lokalnej historii i, jeśli je włączysz, z wyszukiwarki
- zakładki z folderami, historia z wyszukiwaniem, import z innych przeglądarek
- rozszerzenia: Bitwarden, Dark Reader, SponsorBlock, Stylus i Return YouTube Dislike prosto od autorów z GitHuba, każde inne z pliku .zip lub .crx, a sklep Chrome po włączeniu; z ostrzeżeniem, co nie zadziała
- dziesięć języków: angielski, niemiecki, hiszpański, francuski, włoski, polski, portugalski brazylijski, rosyjski, japoński i chiński uproszczony

<details>
<summary><b>Skróty klawiszowe</b></summary>

| Skrót | Działanie |
|---|---|
| Ctrl+T, Ctrl+W | nowa karta, zamknij kartę |
| Ctrl+L | pasek adresu |
| Ctrl+Shift+C | kopiowanie adresu strony |
| Ctrl+R lub F5, Ctrl+Shift+R | odśwież, odśwież bez pamięci podręcznej |
| Ctrl+Tab, Ctrl+1 do 9 | przełączanie kart |
| Alt+strzałka w lewo lub w prawo | wstecz, dalej |
| Ctrl+D | zakładka |
| Ctrl+H | historia |
| Ctrl+J | pobrane pliki |
| Ctrl+Shift+N | okno prywatne |
| Ctrl+Shift+A | lista otwartych kart |
| Ctrl+Shift+E | następna przestrzeń |
| F9 | tryb czytania |
| Ctrl+F | szukanie na stronie |
| Ctrl+P | drukowanie |
| Ctrl+Shift+T | ponowne otwarcie zamkniętej karty |
| Ctrl+plus, Ctrl+minus, Ctrl+0 | powiększ, pomniejsz, przywróć domyślne powiększenie |
| Alt+kliknięcie linku, Esc | podgląd linku, zamknięcie podglądu |
| F11 | pełny ekran |
| F12 | narzędzia dla programistów |

Skróty można zmienić w ustawieniach, oprócz F5, F11, Ctrl+Tab, Ctrl+1 do 9 i skrótów powiększania.

</details>

## Instalacja

**Windows 10 i 11, 64-bitowy.** [Pobierz instalator](https://mellow-browser.github.io/pl/#pobierz) i otwórz go. Nie potrzebuje uprawnień administratora. Instalator nie ma jeszcze podpisu cyfrowego, więc Windows pokaże „System Windows ochronił ten komputer”: wybierz „Więcej informacji”, a potem „Uruchom mimo to”.

**Ubuntu 22.04, Debian 12, Linux Mint 21 i nowsze, 64-bitowe.** Pobierz paczkę `.deb` i zainstaluj ją w jej folderze:

```
sudo apt install ./Mellow-*-amd64.deb
```

**Fedora i openSUSE Tumbleweed, 64-bitowe.** Pobierz paczkę `.rpm` i użyj pierwszego polecenia na Fedorze albo drugiego na openSUSE:

```
sudo dnf install ./Mellow-*-x86_64.rpm
sudo zypper install --allow-unsigned-rpm ./Mellow-*-x86_64.rpm
```

Kolejne wersje Mellow pobiera samo.

## Uruchomienie z kodu

Potrzebny jest [Node.js](https://nodejs.org) 26 lub nowszy.

```
npm install
npm start
```

Mellow powstaje w Electronie i TypeScripcie. Budowanie instalatorów, testy, aktualizacje i strukturę kodu opisuje [Praca nad Mellow](docs/development.pl.md).

## Czego Mellow nie potrafi

- filmy z DRM (Netflix, Disney+ i podobne) nie działają bez osobnej umowy i podpisu Widevine
- rozszerzenia działają częściowo: nie zablokują same reklam ani połączeń, nie połączą się z programem na komputerze (na przykład odblokowanie Bitwardena odciskiem palca) i nie mają skrótów klawiszowych; Mellow wymienia braki przed dodaniem
- nie ma Google Safe Browsing, więc bardzo nowych oszustw Mellow może jeszcze nie znać; co chroni, a co nie, opisuje [model zagrożeń](docs/threat-model.pl.md)
- strona widzi wybrany ekran, dopóki sama nie skończy albo nie kliknie się ikony udostępniania na pasku, która odświeża stronę; Electron nie mówi, kiedy strona skończyła, więc ikona zostaje do przejścia na inną stronę
- domyślną przeglądarkę wybiera się w ustawieniach Windows, Mellow tylko je otwiera (na Linuksie ustawia ją samo); plików `.html` z dysku nie otwiera
- na Linuksie nie ma okna ze szkła, a logowanie kluczem dostępu nie było sprawdzane; Arch i inne systemy bez paczek `.deb` i `.rpm` nie mają jeszcze swojej paczki

## Wesprzyj Mellow

Mellow jest za darmo i wszystkie funkcje takie zostaną. Jeśli je lubisz, możesz zostawić dobrowolną wpłatę przez [GitHub Sponsors](https://github.com/sponsors/thebiggestmatrix) albo [Ko-fi](https://ko-fi.com/thebiggestmatrix).

## Współpraca

Błędy i pomysły zgłaszaj w Issues. Przed większą zmianą najpierw załóż zgłoszenie, żeby nikt nie pracował na darmo. Zmiana powinna mieć test, który bez niej nie przechodzi, a `npm test` powinien przejść. Wysyłając zmianę, zgadzasz się opublikować ją na licencji projektu.

Szczególnie przydadzą się poprawki od osób, które znają dany język: teksty są w `src/shared/texts/` i `scripts/site-texts.ts`.

Luki w zabezpieczeniach zgłaszaj tylko e-mailem, tak jak opisuje [SECURITY.md](SECURITY.md).

## Licencja

Kod Mellow jest wolnym oprogramowaniem na licencji [GNU General Public License](LICENSE) w wersji 3 lub dowolnej późniejszej. Możesz go używać, zmieniać i udostępniać, także za pieniądze, jeśli przekazujesz kod źródłowy na tej samej licencji. Nie ma gwarancji.

- Piosenka z obchodu, `src/ui/mellow.mp3`, jest autorstwa thebiggestmatrix i ma licencję [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.pl).
- Licencja nie daje prawa do nazwy Mellow i jej logo jako oznaczeń. Jeśli wydajesz własną wersję, nadaj jej inną nazwę i logo oraz zmień adres i klucz aktualizacji, żeby nikt nie wziął jej za oryginał.
- Biblioteki, listy filtrów i czcionki mają własne licencje. Są spisane w pliku `LICENSES.mellow.txt` obok programu.
