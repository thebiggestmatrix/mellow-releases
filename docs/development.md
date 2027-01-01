# Working on Mellow

How to run, build, test and release Mellow. [Po polsku](development.pl.md). [Back to the README](../README.md).

## Language

English, German, Spanish, French, Italian, Polish, Brazilian Portuguese, Russian, Japanese and Simplified Chinese. A new person starts in English and can choose another in the tour or in settings. Somebody who already has Mellow keeps the language they had.

English texts are in `src/shared/i18n.ts`, the others in `src/shared/texts/`. The tests check that every language has the same texts, in the same order and with the same placeholders. Native speakers have not checked the eight newer translations yet.

## Running from source

You need [Node.js](https://nodejs.org) 26 or later.

```
npm install
npm start
```

The first run downloads filter lists into `filters/`; the tests need them too, so start Mellow once before `npm test`. A copy run from source keeps its data separately, in `%APPDATA%\Mellow Dev` (`~/.config/Mellow Dev` on Linux).

## Windows installer

```
npm run dist
```

The result is `release/Mellow-Setup-<version>.exe`. It installs for the current user, without administrator rights, in `%LOCALAPPDATA%\Programs\mellow`. The version comes from `package.json`.

The installer is not digitally signed, so Windows SmartScreen shows “Windows protected your PC”. Choose “More info”, then “Run anyway”.

User data (bookmarks, history, cookies, settings) is in `%APPDATA%\Mellow`. The main profile is directly in that folder, others in `profiles` and `Partitions`. The uninstaller asks whether to delete it.

## Linux packages

Build it in Linux, because the packaging tool does not run on Windows:

```
npm ci
npm run build
npx electron-builder --linux --x64 --publish=never
```

The system needs `rpm`, `binutils` and `xz-utils`. The result is `release/Mellow-<version>-amd64.deb`, `release/Mellow-<version>-x86_64.rpm` and `release/latest-linux.yml`. Copy them to `release/` on the computer with the key and run `node scripts/sign-update.ts`. The key never leaves that computer. The `.deb` package must stay first in `latest-linux.yml`, because Mellow up to 0.31.4 compares a downloaded update only with the first file; the script checks this.

Install it with `sudo apt install ./Mellow-<version>-amd64.deb`, on Fedora `sudo dnf install ./Mellow-<version>-x86_64.rpm`, on openSUSE `sudo zypper install --allow-unsigned-rpm ./Mellow-<version>-x86_64.rpm`. The program goes to `/opt/Mellow`, belongs to root and brings an AppArmor profile, because without it Ubuntu 24.04 blocks the sandbox. User data is in `~/.config/Mellow` and stays after `sudo apt remove mellow`.

There is no AppImage: on Ubuntu 24.04 it would start without the sandbox.

`tests/packaged/linux.mjs` checks the package of the system it runs on: installation, refused and accepted updates and removal. Run it only in a separate container, because it installs and removes Mellow.

## Updates

Mellow checks for updates 10 seconds after it starts and then every 6 hours, downloads them in the background and installs them when it closes. On Linux it installs them only after you choose “Restart and update”, because the system asks for a password. The request carries no identifier.

A new version must be signed with the publisher's key. Without a matching signature Mellow does not even start the download, also if somebody took over the account with the files.

**Key.** `npm run update-key` creates a pair: the private key in `~/.mellow/update-key.pem` and the public key in `src/main/update-key.ts`. It never overwrites an existing key. Keep a copy of the `.pem` file somewhere safe and never put it in the repository. If it is lost, installed copies will accept no more updates.

**Place.** Updates are in GitHub Releases, in this repository. Until version 0.31.2 it was called `mellow-releases`; GitHub redirects the old address, so never create a new repository with that name. The address is in `electron-builder.yml`.

**Release.** After `npm run release`, create a GitHub release with the tag `v<version>`. Upload `Mellow-Setup-<version>.exe`, `Mellow-Setup-<version>.exe.blockmap`, `latest.yml`, `Mellow-<version>-amd64.deb`, `Mellow-<version>-x86_64.rpm` and `latest-linux.yml` from `release/`, plus `lists.json` and `resources.json` from `filters/`, because the GPL requires the lists and scripts used to be available. Publish it only when every file is there. Do not delete old releases: thanks to them only the changed part is downloaded.

Versions 0.1.0 and 0.2.0 do not know this address, so they do not update themselves.

## Website

`landing/index.html` (English) and `landing/pl/index.html` (Polish) are written by hand and open with a double click. The other eight versions come from the English page and `scripts/site-texts.ts`: after every change run `node scripts/site.ts`. The privacy policy works the same way, with `scripts/policy-texts.ts`. The buttons for Windows and Linux lead to the files of the current version in GitHub Releases, so publish the release before the website.

The full address of the site is in `canonical`, `hreflang`, `og:url` and `og:image` on every page. If it changes, change it on every page; the tests check that the pages agree. The site is at https://mellow-browser.github.io, served by GitHub Pages from the repository [mellow-browser.github.io](https://github.com/mellow-browser/mellow-browser.github.io), which holds a copy of `landing/` and an empty `.nojekyll`. After each release, copy `landing/` there and push to `main`. If a push ends with error 401, add `-c http.postBuffer=20000000`.

## New versions and Electron

Electron contains the Chromium engine, so its updates are security patches. Check for them at least every two weeks:

```
npm outdated electron
npm install --save-dev electron@latest
npm version patch --no-git-tag-version
npm run release
```

After changing the version, change it in the download links on both pages in `landing/` too. If you forget, the tests stop.

`npm run release` stops when Electron is not the newest or a dependency has a serious known vulnerability. Then it refreshes the filter lists (and stops if one is over 30 days old), runs every test, builds the installer, and checks it, the website and an update from a local server. The update test installs and removes a separate copy called MellowTest, so it does not touch an installed Mellow.

## Tests

```
npm test
npm run test:packaged
npm run test:landing
```

`npm test` checks types, unit tests and the whole app. `npm run test:packaged` checks the version packed by `npm run dist`, and `npm run test:landing` the website in Edge.

## Blocking engine

`engine/blocker.wasm` is `adblock-rust` from the Brave browser compiled to WebAssembly. The same file works on Windows, Linux and macOS, so everyday work needs no Rust. To build a new version of the engine:

```
rustup target add wasm32-unknown-unknown
npm run engine
```

The script checks that the file does not contain an account name and refreshes the list of licenses. Lists that would break ordinary sites or stop blocking known trackers are refused both at build time and in a running browser.

## Structure

```
src/main      windows, tabs, sessions, filters, downloads, saved data
src/preload   the narrow bridge between the interface and the program
src/ui        bar, panels and start page
src/shared    commands, translations, address recognition
src/picker    choosing elements to hide
src/reader    reading mode
engine        blocking engine in Rust and the built WebAssembly file
scripts       engine build, filter list download, list of licenses
build         additions to the installer
landing       website in ten languages
tests         unit, app, packaged and website tests
```
