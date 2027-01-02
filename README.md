<p align="center"><img src="docs/img/banner.svg" alt="Mellow" width="100%"></p>

<h1 align="center">A browser that keeps to itself</h1>

<p align="center">One thin bar, and the rest is the page. Mellow blocks ads and trackers from the first launch.<br>No telemetry, no accounts, no AI features.</p>

<p align="center"><a href="https://mellow-browser.github.io/#download"><img src="docs/img/download-en.svg" alt="Download" height="54"></a></p>

<p align="center">Free for Windows 10 and 11, Ubuntu, Debian, Linux Mint, Fedora and openSUSE.<br><a href="https://mellow-browser.github.io">Website</a> | <a href="https://www.youtube.com/@MellowBrowser">YouTube</a> | <a href="README.pl.md">Po polsku</a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="landing/img/window-en-dark.webp">
  <img src="landing/img/window-en-light.webp" alt="A Mellow window: a thin pink bar with the address and four tabs, and below it a page with a painting of a tree in bloom." width="100%">
</picture>

## <img src="mellow-logo/svg/icon.svg" alt="" width="30" align="absmiddle"> Room for the page

- Split View: two to four pages at once, with handles that change their width and height
- link preview: Alt+click opens a link in a small window above the page, which can become a tab
- reading mode, find on page, zoom remembered for each site, full screen, printing
- saving a whole page as a PDF or a picture
- hiding chosen elements for good, your own CSS for a site, dimming of bright pages (off by default)
- video in a small window above other programs, smoother wheel scrolling in three strengths
- gestures for back and forward (off by default)

## <img src="mellow-logo/svg/sleeping-tab.svg" alt="" width="30" align="absmiddle"> Tabs that stay tidy

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="landing/img/split-en-dark.webp">
  <img src="landing/img/split-en-light.webp" alt="Tabs on the side in two named groups, and two pages next to each other in Split View." width="100%">
</picture>

- groups with a name and color, folders of pinned tabs, and spaces: separate sets of tabs in one window
- tabs at the top or on the side, where they can fold to icons or hide completely
- a searchable list of open tabs, reopening closed tabs, restoring tabs after a restart
- a list of what is playing, with pause and mute, and the unread count on pinned tabs
- unused tabs fall asleep after 30 minutes; you can change the time or keep a site awake
- closing tabs unused for 1, 7 or 30 days (off by default)

## <img src="mellow-logo/svg/private-mode.svg" alt="" width="30" align="absmiddle"> Privacy and safety

- blocks ads and trackers with Brave's `adblock-rust` engine and the EasyList, EasyPrivacy, uBlock Origin and Brave Unbreak lists; you can turn it off for a site
- warns about phishing pages (the list is on your computer), missing encryption, bad certificates and files that can run a program
- private windows that leave no history or cookies on disk
- viewing and deleting cookies, optionally whenever the last tab of a site closes
- sign-in with passkeys through Windows Hello
- site permissions you can review and take back; they end when Mellow closes
- a page that floods Mellow with thousands of requests per second is stopped
- updates signed with the publisher’s key, so a swapped file is refused

What is protected and what is not is in the [threat model](docs/threat-model.md).

## <img src="mellow-logo/svg/downloaded.svg" alt="" width="30" align="absmiddle"> Your way

- a light or dark theme, seven colors or your own, bar height, corners, text size, a glass window on Windows 11 (22H2 or later)
- a new tab page with a logo, clock, bookmarks and your own picture, or empty
- shortcuts you can change, a choice of bar buttons, selected Chromium settings, battery saving
- profiles with separate tabs, bookmarks, history, cookies and extensions
- bookmarks and settings synced between computers through a folder you choose, encrypted and without an account
- settings you can save to a file and load on another computer
- a short tour with setup and music on the first start, which you can skip
- DuckDuckGo by default, six other search engines or your own
- searching straight on a site, such as `yt cats`, and menu commands typed in the address bar
- suggestions from local history and, if you turn them on, from the search engine
- bookmarks with folders, searchable history, import from other browsers
- extensions: Bitwarden, Dark Reader, SponsorBlock, Stylus and Return YouTube Dislike straight from their authors on GitHub, any other from a .zip or .crx file, and the Chrome Web Store once you turn it on; with a warning about what will not work
- ten languages: English, German, Spanish, French, Italian, Polish, Brazilian Portuguese, Russian, Japanese and Simplified Chinese

<details>
<summary><b>Keyboard shortcuts</b></summary>

| Shortcut | Action |
|---|---|
| Ctrl+T, Ctrl+W | new tab, close tab |
| Ctrl+L | address bar |
| Ctrl+Shift+C | copy the page address |
| Ctrl+R or F5, Ctrl+Shift+R | reload, reload without cache |
| Ctrl+Tab, Ctrl+1 to 9 | switch tabs |
| Alt+Left, Alt+Right | back, forward |
| Ctrl+D | bookmark |
| Ctrl+H | history |
| Ctrl+J | downloads |
| Ctrl+Shift+N | private window |
| Ctrl+Shift+A | list of open tabs |
| Ctrl+Shift+E | next space |
| Ctrl+Shift+T | reopen a closed tab |
| F9 | reading mode |
| Ctrl+F | find on page |
| Ctrl+P | print |
| Ctrl+plus, Ctrl+minus, Ctrl+0 | zoom in, zoom out, default zoom |
| Alt+click a link, Esc | link preview, close it |
| F11 | full screen |
| F12 | developer tools |

You can change the shortcuts in settings, except F5, F11, Ctrl+Tab, Ctrl+1 to 9 and the zoom shortcuts.

</details>

## Install

**Windows 10 and 11, 64-bit.** [Download the installer](https://mellow-browser.github.io/#download) and open it. It needs no administrator rights. The installer is not digitally signed yet, so Windows shows “Windows protected your PC”: choose “More info”, then “Run anyway”.

**Ubuntu 22.04, Debian 12, Linux Mint 21 and newer, 64-bit.** Download the `.deb` package and install it in its folder:

```
sudo apt install ./Mellow-*-amd64.deb
```

**Fedora and openSUSE Tumbleweed, 64-bit.** Download the `.rpm` package and use the first command on Fedora or the second on openSUSE:

```
sudo dnf install ./Mellow-*-x86_64.rpm
sudo zypper install --allow-unsigned-rpm ./Mellow-*-x86_64.rpm
```

Mellow downloads later versions by itself.

## Run it from source

You need [Node.js](https://nodejs.org) 26 or later.

```
npm install
npm start
```

Mellow is built with Electron and TypeScript. Building the installers, tests, updates and the structure of the code are described in [Working on Mellow](docs/development.md).

## What Mellow cannot do

- Films with DRM (Netflix, Disney+ and similar) need a separate Widevine agreement and signature.
- Extensions work in part. They cannot block ads or connections themselves, connect to a program on the computer (such as unlocking Bitwarden with a fingerprint) or use keyboard shortcuts. Mellow lists the gaps before you add one.
- There is no Google Safe Browsing, so Mellow may not know very new scams. The [threat model](docs/threat-model.md) describes what is protected and what is not.
- A page sees the chosen screen until it stops by itself or you click the sharing icon in the bar, which reloads the page. Electron does not say when a page has finished.
- The default browser is chosen in Windows settings, which Mellow only opens (on Linux Mellow sets it directly). It does not open `.html` files from disk.
- On Linux there is no glass window, and sign-in with passkeys was not tested. Arch and other systems without `.deb` or `.rpm` packages have no package yet.

## Support Mellow

Mellow is free, and every feature stays free. If you like it, you can leave a voluntary tip through [GitHub Sponsors](https://github.com/sponsors/thebiggestmatrix) or [Ko-fi](https://ko-fi.com/thebiggestmatrix).

## Contributing

Report bugs and ideas in the issues. For a larger change, open an issue first, so that nobody works in vain. A change should come with a test that fails without it, and `npm test` should pass. By sending a change you agree to publish it under the license of the project.

Corrections from native speakers are especially welcome: the texts are in `src/shared/texts/` and `scripts/site-texts.ts`.

Report vulnerabilities only by e-mail, as described in [SECURITY.md](SECURITY.md).

## License

The code of Mellow is free software under the [GNU General Public License](LICENSE), version 3 or any later version. You may use, change and share it, also for money, as long as you pass on the source code under the same license. There is no warranty.

- The song from the tour, `src/ui/mellow.mp3`, is by thebiggestmatrix and is under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- The license does not cover the right to the name Mellow and its logo as marks. If you publish your own version, give it another name and logo, and change the update address and key, so that nobody takes it for the original.
- Libraries, filter lists and fonts have their own licenses. They are listed in `LICENSES.mellow.txt` next to the program.
