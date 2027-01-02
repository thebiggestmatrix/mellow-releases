# Mellow threat model

As of 2 January 2027. This document says what Mellow protects, how it does it, which test checks it and what stays open. [Polish version](threat-model.pl.md).

## What we protect

- passwords, cookies and signed-in sessions
- history, bookmarks and the list of open tabs
- files and programs on the computer
- the truth about which site the user is on

## Whom we do not trust

Any page or frame, ads, the network (public Wi-Fi, for example), downloaded files, list servers and the update server. We trust Windows or Linux, the user's account, current versions of Chromium and Electron, and the key that signs updates.

## Threats and protection

### Pages and the interface

| Threat | Protection | Test |
|---|---|---|
| A page reaches files or a program | sandbox, `contextIsolation`, no Node, no Mellow bridge on pages | `shell.spec.ts`: every view is sandboxed, a website cannot see Node |
| A page imitates or replaces the interface | separate session and `mellow://` scheme, strict CSP, interface navigation blocked | `shell.spec.ts`: cannot open or read the interface address, stays put |
| A hostile command to the program | every interface command is checked; pages have no command channel | `commands.test.ts`, `site-data.test.ts`, malformed interface messages |
| Address spoofing | the bar shows the address known to the program, not one given by the page; titles and icons are only text and pictures | `tabs.spec.ts`: hostile titles and icons |
| A page imitates the bar in full screen (F11) | only the user can press F11; a hint shows how to leave; the real bar appears when the mouse reaches the top edge, on Ctrl+L and with any Mellow panel | `daily.spec.ts`: full screen |
| In Split View or a link preview it is unclear whose page it is | the address bar always shows the page in use; a page cannot take over the focus; a preview has the server name from Mellow above it | `split.spec.ts`: cannot take over, `glance.spec.ts` |
| A page opens a preview by itself or slips in a bad address | only a real Alt+click or a menu choice, one preview per click, only http and https; a preview has the same isolation, warnings and permission questions as a tab | `glance.spec.ts`: a page cannot open it by itself |
| A page from another space jumps to the screen, or loses its sign-in because Mellow counts it as closed | a hidden page cannot show itself or take the focus, sleeps like any unused tab and counts as open when cookies are removed | `spaces.spec.ts` |
| A shortened address hides which site you are on | only the path is shortened; http, the whole server name and the port stay; a click shows the full address; off by default | `bar.spec.ts`: address bar look |
| A page reports a false unread count | the count comes from the title, so a page can write anything; Mellow shows only a number up to 99+, only on tabs the user pinned | `unread.test.ts`, `bar.spec.ts` |
| A page floods Mellow with requests to freeze it | after 10,000 requests in 5 seconds Mellow ends the process of that tab, also when a frame is to blame; for a service worker it removes the worker and stops the tabs of that site; other tabs live on | `flood.test.ts`, `consent.spec.ts`: floods |

### Network and dangerous sites

| Threat | Protection | Test |
|---|---|---|
| A phishing page | a list of about 740,000 addresses on the computer; the page is stopped before the first request, also after a redirect and in a frame | `guard.spec.ts`: a listed site is stopped |
| Eavesdropping and tampering | HTTPS first; without encryption only after consent | `guard.spec.ts`: encryption first |
| A forged certificate | a public site cannot be opened; exceptions only for devices on the home network, until the certificate changes | `guard.spec.ts`: a bad certificate, `guard.test.ts` |
| A page learns the computer's home network address through WebRTC | WebRTC sees only the public address, also in frames, tabs opened by a page and private windows; optionally it works only through a proxy | `chromium.spec.ts` |
| A page icon sends a request to the router or another device at home | the address of the icon and every redirect are checked before connecting; a page from the internet gets no icon from the home network. Behind a proxy only numeric addresses are checked, so that names are not looked up outside of it | `leaks.spec.ts`, `local-address.test.ts` |
| Sites recognize the same browser by the address of a script stand-in | every stand-in gets a new random address, valid for 30 seconds and only in that profile or in private windows | `leaks.spec.ts`, `privacy.spec.ts` |
| A page phishes for a password with a sign-in window | Mellow draws the question in place of the page, with the server name and without its text; pictures, frames and requests to other servers cannot ask; after a refusal the page cannot ask again; a warning when there is no encryption | `access.spec.ts`, `logins.test.ts` |
| A malicious or damaged list from the internet | lists are data, not code; scripts come only from the package; a list that breaks ordinary sites or is too short is refused | `filters.test.ts`, `danger-lists.test.ts` |

### Permissions and the screen

| Threat | Protection | Test |
|---|---|---|
| Camera, microphone, location, clipboard, home network | a question at first use; everything else is always refused | `shell.spec.ts`, `tabs.spec.ts`: camera |
| A forgotten permission | permissions never reach the disk and end when Mellow closes; the list in settings shows the full site name; taking one back reloads every tab where that site runs, also in a frame, so the camera turns off; private windows have their own | `consent.spec.ts`: consents |
| A page sees the screen without consent | Mellow asks every time which screen or window, nothing is preselected, computer sound is off by default; an attempt to get the screen around this question closes the page before it receives a picture | `access.spec.ts`: sharing the screen in a call |
| A page starts other programs | a question with the full address; dangerous schemes are always refused | `tabs.spec.ts`: links to other programs |

### Files

| Threat | Protection | Test |
|---|---|---|
| A malicious file | a question before opening a file that can run a program, the internet mark on the file, safe names | `downloads.spec.ts`: a file that can run a program, hostile names |
| A page suggests a name with a foreign folder or a hidden extension | the suggested name goes through the same cleaning as an ordinary download | `habits.spec.ts`: Mellow asks where to save, `file-name.test.ts` |
| Files saved in an unwanted place | a folder can be chosen only in a system window; paths from the interface are not accepted | `settings.spec.ts`, `commands.test.ts` |
| Closing Mellow during a download deletes a file the user chose to replace | the old file goes only once the new one is complete | `habits.spec.ts`: quitting in the middle |
| The wrong file is deleted | the interface gives a download number, not a path; the file goes to the Recycle Bin, and stays if there is none | `tools.spec.ts`: downloads |
| A malicious picture as the new tab background | chosen only by the user in a system window; only PNG, JPEG and WebP recognized by content, up to 20 MB, decoded in the isolated interface process | `look.spec.ts`, `picture.test.ts` |
| A huge page uses up memory while being saved as a picture | limits of 40,000 pixels of scrolling, about 60 million pixels and 30 seconds | `pages.spec.ts`: page as a picture |

### Extensions

| Threat | Protection | Test |
|---|---|---|
| A forged or altered extension | from the store: the store's and the author's signatures are checked before saving; from the author: only a finished release in the repository written into Mellow, over HTTPS, with the SHA-256 that GitHub gives for that file; size limit, safe file paths | `crx.test.ts`, `author-packages.test.ts`, `extensions.spec.ts`, `authors.spec.ts` |
| A file added by hand poses as another extension | a file with the identity of an extension that Mellow gets from its author is refused, and so is an unsigned one with the identity of an extension added from elsewhere; before a file replaces an earlier one, Mellow says that it will get its data | `authors.spec.ts`: cannot pretend |
| Google learns about extensions without consent | the Chrome Web Store is off until the user agrees; off, it gets no request at all | `authors.spec.ts`: only after consent |
| An extension poses as Bitwarden or Proton Pass | the “Official extension” label depends on the identifier confirmed by the signature or by the source written into Mellow, not on the name | `extensions.spec.ts`, `managers.mjs` |
| An extension reaches further than allowed | a question with the list of permissions; addresses, titles and cookies only from allowed sites; an update that wants more waits for consent; no connection to programs on the computer | `extension-rules.test.ts`, `extensions.spec.ts` |
| An extension that asks for access only after a click reaches further | access only to the clicked site, given by a click on its button or menu item; it ends about 30 seconds after the last clicked tab leaves that site or closes (later if a page of the extension is still open), and always when Mellow closes; no cookies; the change is never kept on disk, also after a crash | `extensions.spec.ts`: asks for a click, `extension-rules.test.ts` |
| An extension gives itself access it did not ask for | a popup opened by the extension does not count as a click; a permission file from the package cannot replace the one shown in the question; restyling a page needs access to it; an unsigned package cannot replace a signed one | `extensions.spec.ts`, `authors.spec.ts` |
| A page uses the consent given to an extension to record the screen | consent to the sound of a tab works only for the clicked extension, once and until the page changes | `extensions.spec.ts` |
| A link preview shows the address of a site that has not answered yet | the address changes only when the new page replaces the old one | `glance.spec.ts` |
| An extension listens to or photographs a tab | sound and picture only with the `tabCapture` permission and only from the tab where it was clicked, while the same page is open; a screenshot only of the visible tab and only of an allowed page | `extensions.spec.ts`, `extension-rules.test.ts` |
| An extension in private mode | extensions work only in ordinary windows | `extensions.spec.ts` |

### Data on the computer

| Threat | Protection | Test |
|---|---|---|
| Traces of private mode | a session in memory only; no history, tabs or cookies on disk | `privacy.spec.ts`: leaves no trace |
| Data of one profile visible in another | a separate session and folder for each profile | `profiles.spec.ts`, `profiles.test.ts` |
| An import slips in bad addresses or takes somebody else's data | only after a click, without passwords and cookies; the source comes from the list Mellow found; only http and https addresses; a copy of the other browser's history is deleted right after reading | `imports.spec.ts`, `browsers.test.ts`, `bookmark-file.test.ts` |
| Hostile names in bookmarks and history | shown only as text, cleaned of control characters and shortened | `library.test.ts`, `commands.test.ts`, `organize.spec.ts` |
| Search text, closed tabs and zoom reveal visited sites | search text and closed tabs stay in memory; zoom is removed with history; a private window saves none of it | `daily.spec.ts` |
| A password from the sign-in form stays on disk | it is only in memory, and closing Mellow, clearing data or closing private windows removes it | `access.spec.ts`: nothing is written to disk |
| The back and forward list reveals too much | only addresses and titles, without form contents, up to 20 each way; removed together with history | `tools.spec.ts` |
| Icons in history reveal sites or fill the disk | one icon per server, up to 4 MB in total; removed together with history | `library.test.ts`, `assist.spec.ts`: history |
| The sync folder, or the cloud service that copies it, reads or changes bookmarks | files are encrypted and authenticated with AES-256-GCM and a random 125-bit code; without the code nothing can be read, changed or added; only http and https addresses and settings that pass the usual checks are accepted, up to 30 MB a file and 100 files | `sync-code.test.ts`, `sync-state.test.ts`, `sync.spec.ts` |
| A lost or damaged file on one computer deletes bookmarks on all of them | a bookmark counts as deleted only when Mellow removed it from a list it had read correctly; after a loss the list comes back from the folder | `sync.spec.ts` |
| Fetching bookmark icons reveals too much or reaches the home network | only the site of the bookmark is asked, without cookies and without the saved address; sites on the home network are skipped; a picture up to 128 KB | `icons.spec.ts`, `icon-link.test.ts` |
| A bug report reveals too much | only the user's description, the Mellow version and the system version; vulnerabilities only by email | `assist.spec.ts`: a bug report, `report.test.ts` |
| A picture or recording for a report shows too much | Mellow records only its own window, after a click, without sound, up to 30 seconds; there is a preview, and files are deleted at the next start | `capture.spec.ts`, `report-files.test.ts` |
| Automatic closing of tabs loses work | off by default; a tab with an unsaved form, sound, a download or a call does not fall asleep, so it is not closed either | `pages.spec.ts`: closing long unused tabs |

### Settings and the address bar

| Threat | Protection | Test |
|---|---|---|
| A planted search engine, search word or start page | only the user adds them; https only (http just for this computer); the searched text cannot change the server | `address.test.ts`, `settings.test.ts`, `settings.spec.ts` |
| A planted settings file | chosen by the user in a system window; every value goes through the same checks as saved settings; Mellow asks first and lists unknown addresses; the file cannot change the download folder, site exceptions or cookie clearing | `settings-file.test.ts`, `settings.spec.ts` |
| A settings file reveals visited sites | lists of sites, the download folder and the picture are left out | `settings-file.test.ts` |
| Damaged shortcut or size settings | only values from a list; a shortcut cannot take typing, copying, pasting or Alt+F4 | `keys.test.ts`, `settings.test.ts`, `tune.spec.ts` |
| Chromium settings weaken protection | only six listed options; no other switch can be added, even in the settings file; experimental features are off by default and never apply to the interface | `chromium.spec.ts`, `settings.test.ts` |
| The clipboard holds a `javascript:` address or a file path | “Paste and open” goes through the same checks as a typed address; the clipboard is read only after a right click on the address bar | `habits.spec.ts`: nothing dangerous |
| Search suggestions reveal the typed text | off by default; when on, the text goes only to the chosen built-in search engine, over https, without cookies; addresses and private windows are skipped; a settings file cannot turn them on | `ask.test.ts`, `asking.spec.ts` |
| A planted suggestion | up to 128 KB and five suggestions, only as text; a suggestion that would open a page instead of searching is dropped | `ask.test.ts`, `asking.spec.ts`: hostile answers |
| A command in the address bar runs by mistake | it runs only when chosen from the list; Enter alone still searches | `bar.spec.ts`: commands |
| A hostile link from another program | only http and https; the rest of the command line after `--` does not act as a switch | `tools.spec.ts`: a link from another program |

### Tools that work on pages

| Threat | Protection | Test |
|---|---|---|
| A hostile page in reading mode | Mellow copies only allowed tags and attributes, without scripts, frames, forms and page styles; a page cannot start the mode | `reader.spec.ts`: a hostile article |
| A page abuses hiding of elements | only a real click chooses; the picker runs in an isolated world; the description of an element must match a strict pattern, so it cannot insert other styles | `hidden.test.ts`, `tidy.spec.ts` |
| Dimming gives somebody access to a page | the engine's own dimming through its internal channel, only within the Mellow process; no port is opened | `tidy.spec.ts`: dimming |
| Your own style harms you | only the user writes it, for one site, in the main frame; it goes through a CSS parser and `@import` is dropped; the panel warns against pasting from unsure sources, because a style can load pictures and fonts | `styles.test.ts`, `pages.spec.ts`: own style |
| A page fakes a gesture | Mellow reads the mouse, not the page; the only result is back or forward in the same tab | `gesture.test.ts`, `pages.spec.ts`: gestures |
| A page abuses the small video window | a menu click or a setting opens it, only for a playing video with sound; opening by itself is off by default, because the page is then briefly allowed what a click usually allows | `comfort.spec.ts` |
| A page learns that Mellow paused it, or pauses other tabs | pausing runs in a separate world the page cannot see and only on a command from the interface | `playing.spec.ts` |

### The program and updates

| Threat | Protection | Test |
|---|---|---|
| A planted update | an Ed25519 signature and the file names checked before the download, a checksum after it | `update-signature.test.ts`, `test:update` |
| Replaced program files | Electron fuses and an integrity check of the package | `packaged.spec.ts` |

## What stays open

- **The list does not know everything.** A new scam page gets through until somebody reports it. Popular sites are removed from the lists to avoid false alarms, so a scam on a subpage of a popular service gets through too.
- **The largest list is refreshed only with a new Mellow version**, because it is 11 MB and a daily download would burden its authors. The other two are refreshed daily.
- **A site visited earlier may have worked from its own memory** (service worker) even after it reached the list. Mellow then shows the warning and removes that memory (`attacks.spec.ts`). The page's code may run for a moment before the warning covers it.
- **Unencrypted IP addresses and names on the home network** open without a warning, only with the icon for missing encryption.
- **An extension allowed on all sites sees everything on them**, including passwords. Chrome is the same. A signature confirms the author, not honesty.
- **A started sound capture goes on** after that tab moves to another page, until the extension ends it or the tab closes.
- **An extension present on every page through its scripts** that also asks for access after a click may use its tools on those same pages without a click. Mellow says before adding that it can read and change all sites.
- **Passkeys** are kept and shown by Windows, not by Mellow. Any page may ask for one, and Windows asks the user each time.
- **Profiles have no passwords.** They separate data, but anyone using the same Windows account can open them.
- **Leftover files of a removed profile** that was open, such as extension settings, are deleted at the next start.
- **The Chrome Web Store**, if turned on, receives the list of extensions added from it and their versions once a day.
- **An author's GitHub account taken over by someone else** could publish a harmful version, and Mellow would add it as an ordinary update. The checksum comes from GitHub too, so it does not protect against that. An update that wants more permissions still waits for consent.
- **An extension added from a file** is as safe as its source. Mellow cannot tell who made an unsigned file and says so.
- **HSTS exceptions** are left to Chromium.
- **A malicious program already running on the computer** can read browser data, as with any other browser.
- **The installer has no Windows signature**, so the first installation can be confirmed only by the download address. The same is true of the `.deb` and `.rpm` packages.
- **On Linux an update is installed with administrator rights**, after the system asks for a password. Mellow checks the publisher's signature before the download. After the password, the administrator side copies the package to a folder only it can change, checks the checksum there and installs that copy, so a file replaced while the password window is open is refused too (`tests/packaged/linux.mjs`).
- **Anyone who has both the sync code and the folder** can read and change the synced bookmarks and settings, including the search engine and start page. The code is kept unencrypted in the Mellow folder on the computer, like bookmarks themselves.
- **A cloud service with the sync folder** sees the number, size and times of the files. It can also withhold them or return older ones, which delays changes but reveals nothing.
- **On Linux cookies are encrypted with a key from the system keyring** (GNOME Keyring or KWallet). Without a keyring the encryption is only nominal, as in Chromium.
- **Linux does not mark files from the internet.** Mellow asks before opening files that can start a program, also `.desktop`, `.sh`, `.AppImage` and `.deb`.
- **Only the page knows when screen sharing ends.** Mellow shows an icon from consent until the page changes. Clicking it reloads the page and ends sharing for certain.
- **A shared window** shows the page everything that appears in it. A shared screen also shows notifications.
- **Permissions for further downloads and for opening other programs** are not on the list in settings. The first ends when Mellow closes, and Mellow asks for the second every time.
- **A flood below 10,000 requests in 5 seconds** does not stop a page. In trials it did not slow the interface.
- **The Rust code** (blocking engine) is not covered by `npm audit`. It runs inside WebAssembly, without access to files or the network.

## Before every release

`npm run release` stops when Electron is not the newest, a dependency has a known high or critical vulnerability, the lists are old, or any test fails.

To report a vulnerability, write to mellowcontactinc@gmail.com. Please do not open a public issue.
