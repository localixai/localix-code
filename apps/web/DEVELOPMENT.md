# Localix Code: the page and its shell

One page for every place Localix Code runs (TERM-120): in a browser it reaches a Localix account's
machines through the relay; inside the app's shell (`src-tauri`, Tauri) the same page is the app
on Android and on macOS, and later on Windows, Linux and maybe iOS. What a platform gives the page
is one port (`src/host/platform/port.ts`): each capability a field, null where it has none, so
the page never asks which system it is on.

- `app/`: the page as the app builds it (`bun run build:app` into `dist-app/`), no rig.
- `preview/`: the developer's preview at a real localixd behind the test relay (`bun run preview`).
- `src/host/`: the host around the shared ui: the account's session, the relay, the platform's
  port, and what the phone's window keeps (`src/host/phone/`).
- `src/styles/`: the Web's own sheets, for the app and the preview alike.
- `src-tauri/`: the shell, one crate with a strategy per system (`src/platform/*.rs`), and the
  phone plugin (`plugins/phone`): Android's native side, Rust and Kotlin; and the servers plugin
  (`plugins/servers`): a Linux with localixd in it on the phone ("A server on the phone").
- `phone-system/`: the pins of the system a server on the phone starts from, and what makes it.

## Build

- The page: `bun run build:app`.
- The Web's image (code.localix.ai in a browser): `docker build apps/web` from the repository's
  root after `build:app`, nginx serving `dist-app/` on 8080 as an unprivileged user (`Dockerfile`,
  `nginx.conf`): a path that is no file is the page, every response `no-cache` (the files have
  fixed names), `/index.html` the readiness probe. Released to GHCR with the relay's by a
  `server-v<version>` tag (CONTRIBUTING.md, "Releasing").
- Errors: set `VITE_SENTRY_DSN` in `app/.env.production` to send the page's uncaught errors and a
  sign-in stuck where a person cannot go on (its kind alone) to Sentry, and add its ingest origin
  to `nginx.conf`'s `connect-src` (`src/host/page-errors.ts`; `tests/page-errors.test.ts` holds
  the two together). No variable, no client: nothing is started or sent.
- Android: `bun run tauri android build --debug --apk --target aarch64` (`JAVA_HOME` a JDK 21,
  `ANDROID_HOME` and `NDK_HOME` set). A server on it downloads its Linux ("What a server is made
  of", for a build that carries it or takes it from this machine). The shell's checks: `cargo fmt --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` in
  `src-tauri`.
- Android, a release: the same with no `--debug` leaves an unsigned APK, and
  `scripts/android-sign.sh` signs it with the lab's key and checks it (its header). For Google Play,
  `scripts/android-system.sh --carry`, then `LOCALIX_CODE_CHANNEL=play` with `--aab`: a build the
  store updates, with no update of its own and no right to install apps, and its Linux in it. A phone with a debug build takes a release only after the debug
  build is uninstalled, since the two keys differ.

## A first start

One line from nothing to a chat that answers, on every host. A step is the first fact that is missing,
read anew each time, so nothing of the line is kept and a start left in the middle is found where it was.

| Fact                           | Whose    | Step                                                                          |
| ------------------------------ | -------- | ----------------------------------------------------------------------------- |
| Signed in, or put off          | the host | the gate (`app/account-steps.tsx`, `app/sign-in-later.tsx`)                   |
| There is a computer            | the host | Add Your Computer; on a phone, Set Up (`src/host/phone/screen.ts`)            |
| It runs                        | the host | the setup's steps (`packages/ui/src/servers`), the Mac's keeper               |
| An agent there takes a message | localixd | Choose an Agent (`packages/ui/src/first-run/agent-need.ts`, `agent-step.tsx`) |
| A project is open              | localixd | the choice of one (`packages/ui/src/home/no-folder.tsx`)                      |

The last two are the computer's, so they are the ui's and stand where a new chat would on every host.
Which agents come first, by which name, is localixd's (`crates/registry/data/rank.json`).

## A server on the phone

Each server is a folder of the app's storage, `files/s/<id>`: its record, its system `r/`, a mark per
step taken in `done/`, and the app's token, outside the system. A setup resumes where it stopped.

- The system is the person's once unpacked: a newer app does not unpack over it, Repair does. localixd
  is replaced by a newer app's at the next start, never by an older one.
- Localix CLI is in the system (`/usr/local/share/localix`) as localixd installs it, and is put into the
  server's own localixd at its setup; localixd brings it up to date from then on.
- Remote access is turned on by the server's own `localixd remote`, run in its system: localixd takes
  that from a program of the machine alone, and the page comes by the port with a token.
- proot runs from the native library folder, the one place Android lets an app start a program from, so
  the libraries are unpacked at install (`useLegacyPackaging`).

### What a server is made of

Two files, both pinned in `phone-system/pins.json` by address, size and SHA-256: the system (Ubuntu, its
tools, Node.js, Localix CLI), made by `scripts/android-system.sh` and published at
`dl.localix.ai/localix-code/system/<revision>/system.tar.zst`, and localixd as its release publishes it.
Where a server gets them is settled when the app is built (`plugins/servers/build.rs`):

| Build                                       | The two files                                             | Its assets                          |
| ------------------------------------------- | --------------------------------------------------------- | ----------------------------------- |
| the site's APK, any build by default        | downloaded as a server is set up                          | `scripts/android-system.sh --lean`  |
| Google Play's (`LOCALIX_CODE_CHANNEL=play`) | in the app: the store forbids an app to download programs | `scripts/android-system.sh --carry` |

- A download (`src-tauri/update`, `fetch` and `patient`, the one the app's own update takes) goes into the
  app's cache, is taken up where it stopped after a break or a killed app, waits by itself while there
  is no network, is held to its size and SHA-256 before it is unpacked and removed after. A refusal
  (4xx), a file that is wrong twice and a phone without the room end the step with one sentence.
- Carried, they are zstd files left uncompressed in the app (`noCompress`), read where they lie.
- After an update of the app its newer localixd is downloaded at the server's next start, or its Repair:
  tried once and given up soon. When it cannot be had the server starts with the one it has, and the
  next start tries again. Only a server with no localixd that runs waits for it.
- A release build that downloads stops at a pin that is not whole, the store's without the files.

`scripts/android-system.sh` (Docker, zstd, jq) makes both into `~/.cache/localix-phone-system/out` and says
the size and SHA-256 to pin; `LOCALIXD=<a musl arm64 build>` takes a daemon not released yet. A release's
system is made and published by the workflow `phone-system.yml`: with the new revision in `system.url`
and `llx` at the version the released localixd installs, `gh workflow run phone-system.yml --ref main`,
then the size and SHA-256 it says are pinned. To try
a build with them, serve that folder (`python3 -m http.server 8790` in it) and build with what
`scripts/android-system.sh --trial http://127.0.0.1:8790` says (after `adb reverse tcp:8790 tcp:8790`:
Android 17 lets no app reach the local network, `10.0.2.2` in it, unasked):
`LOCALIX_SYSTEM_URL`, `_SHA256`, `_SIZE` and the same of `LOCALIX_LOCALIXD_`. Only such a build takes
plain http.

A new system takes a new `revision`, in its address too, and its size and SHA-256 in the pins. The
release takes the one published there; while none is, it makes the system itself and publishes it only
when that is the one pinned. Ubuntu's packages move, so one made on another day is another file: the
one that was pinned is then published by hand, before the tag.

What runs on Android alone is compiled for it: `cargo clippy -p tauri-plugin-localix-servers --target
aarch64-linux-android -- -D warnings`, with the NDK's clang as `CC_aarch64_linux_android`.

## A Localix Account in a browser

A browser's page signs in first (`app/account-steps.tsx`): its first frame is the window's skeleton
where this device is most likely signed in, else the ways in, and its own account
(`src/host/web-account.ts`, on the one owner every host shares, `src/host/page-account.ts`) opens
the window. The page holds no token: it signs in
through Localix Code's session service (`src/host/service-account.ts`, the server's
`docs/SESSION.md`), which answers under the page's own origin and folder (`/auth`, `/code/auth`
on the local stand: `serviceBase` in `src/host/account-config.ts`, from the page's base) and holds
the account's tokens behind one cookie. At each load the page asks who is signed in
(`GET /auth/session`: the account, the relay's address, the profile). Sign In is in the side, a
card in the new chat with no machine (Sign in to Localix Account), and a row of Machines: it leaves
the tab for `/auth/signin` with the page's own path to come back to, once a look says the service
answers (else the step says so, with Try Again); a sign-in that failed comes back as `?signin=`,
read once and taken out of the address. The side names the person, Manage Account… opens the
account's page, Sign Out is the service's (`POST /auth/signout`), and only its answer signs the
page out: one that does not come leaves it signed in, said so, and a page signed out is not
signed in again with nothing shown at its next load. Any ask the service answers
`401` ends the session in the page, said so; one out of reach keeps it. The machines, the trust
log and each socket's ticket are asked of the service, the device's proof signed over the digest
the ticket came with; while a socket to a machine is open, its deadline is moved once a minute
before it (`/auth/keep`, one due moment, never a period). Nothing of the session is kept in the
browser's storage but whether it signed in before, for the sign-in with nothing shown. The window
shows the page's account, not the machine's (`src/host/account-view.ts`), its join requests kept.
The app on the Mac and the phone signs in itself instead and holds its own tokens
(`src/host/app-account.ts`, `src/host/session.ts`), and keeps its sockets' deadline itself: a
minute before the token a socket was opened with ends, it asks the relay's `POST /v1/renew` with
a fresh one (`src/host/relay-renew.ts`, the same `Keeper`). A request of the host's own made while
the machine's connection is being made again waits for it, up to 15 seconds, rather than failing
at once (`packages/runtime/src/link-arrival.ts`). The gate is written against one port both ways
give (`src/host/account-port.ts`).

Once signed in, the account's computers (`GET /auth/computers`, or the relay's `/v1/computers`
for the app: every machine of the account, on its link or away, TERM-150) join the crumbs' menu
and Settings › Computers (`src/host/computer-list.ts`, `src/host/machine-list.ts`), each with its
state, watched while the page is shown (one request the relay holds until the list changes,
`?wait=<revision>`) and read again on the page's own events (shown again, the network back, a
connection's end); hidden or signed out, nothing is held.
A computer that lets the account's devices in by the account is reached as it is, sealed to the
Noise key the list gives (`src/host/computer-reach.ts`, the transport's `byAccount`): no code, no
request. Where this browser keeps the account's trust log and it holds that computer, the list may
not give another key: the connection is refused. Only a computer that lets them in by the account's trust log asks this browser to join it
(its code approved there: the request is kept beside the device's keys while it is under way, so
a reload asks again with the same request and its code stays the same; Hide puts it away until
Show Request in the window brings it back). A computer away is not dialled until a read finds it
on; each is reached through the relay, this computer's own port tried first. With no computer at
all the window opens on Add Your Computer. This computer stays first; the same
computer as a machine of the account is found by its key in the trust log and left out. Signed in
from a window with no machine, the account's first machine opens. `LOCALIX_ACCOUNT=local` builds
for the platform on this computer (http://localhost:8787, whose `localix-web` client admits
http://127.0.0.1:5311, the app's account); any other build for id.localix.ai
(`src/host/account-place.ts`). The Web's own account is wherever the page is served: its session
service is beside it.

## The ways to a machine (Android)

The app's machines are the computers of the person's Localix Account, as a browser's are
(`app/phone.tsx`): sign-in first, then the list, or Add Your Computer where it is empty. The phone
runs no machine of its own; agents on a phone are localixd's in Termux (its `docs/running.md`), a
computer of the account like any other.

- **Localix Account.** The Web's way in (`account-gate.ts`, PKCE), with the phone's own two edges, as an app signs in (RFC 8252): the
  request opens in the phone's browser as the app's client `code-app`, and the answer comes back to
  the app by its own scheme, `ai.localix.code:/signin` (the deep-link plugin,
  `tauri.android.conf.json`). The app on a Mac signs in the same way. Its tokens are bound to a
  P-256 key of the app's own (RFC 9449), made at the first sign-in and kept in the web view's store
  (`packages/transport-relay/src/browser/token-key.ts`), where no script can read it out: every
  request that shows a token carries that key's proof of the request (`held.ts` there), and a token
  copied without the key opens nothing. The refresh token of such a sign-in stays the same however
  often it is used, so an answer lost on the way, or the app closed in the middle of one, signs
  nobody out. An app signed in by a release before this one goes on as the page client
  `localix-web` until that sign-in ends (`src/host/session-grant.ts`). The refresh token and
  a sign-in under way are kept by the shell in the app's private files (`files/kept.json`, 0600,
  the phone plugin's `kept_*`), never the page's storage, so a session outlives the app's process
  and Sign Out takes it out of the file. The file holds them sealed (`{"version":2,"sealed":…}`)
  by an AES-GCM key of the Android Keystore that never leaves it (`KeptSeal.kt`): a copy of the
  app's folder opens on no other phone, and reads there as signed out. A file of the first,
  plain shape is read once and written back sealed; the access token stays in memory; this phone is enrolled
  in the account's trust log once, approved on one of its machines (`localixd devices approve`).
  The page is served as `https://tauri.localhost` on Android (`useHttpsScheme`), a secure origin
  the account's relay and its page client take.

- **A page of the computer.** `localhost:3000` in a page tab is the chosen computer's
  (`src/host/far-pages.ts`, `far-ways.ts`): the shell listens on that port of the phone
  (`src-tauri/src/loopback/ports.rs`), and each connection is a `tcp` stream of the relay connection the
  window has (localixd `docs/channels.md`). The port is held until the tab is closed or another
  address is asked for in it, so also while the page itself has gone on to another site (a link, a
  sign-in that comes back): that site's pages and the phone's other apps can reach the server
  meanwhile. Back to an address whose port was let go takes it again where nothing answers there. To
  the phone the same port of two computers is one site, as every page has one profile
  (`PageView.kt`): the cookies, the storage and a service worker the first computer's server left
  are there for the second's.

- **A film of the computer.** Its player asks a port of the phone, and the page answers ("Pictures,
  films and sounds" below). Full screen is the app's own window client's over the shell's
  (`FullChrome.kt`, `FullScreen.kt`): the web view offers it only to a client that has both of its
  methods, and a release's build takes the shell's empty one out.

Which account a build signs in to is chosen when the page is built (`LOCALIX_ACCOUNT`,
`src/host/account-place.ts`): `local` is the platform run on this computer
(localix-platform `scripts/local up`, the phone reaching its `localhost:8787` by `adb reverse`),
built with `--config src-tauri/tauri.local-account.conf.json`, which lets the page reach it. With
none (a release) every host signs in to id.localix.ai. The platform's client `code-app` takes
`ai.localix.code:/signin` as a return address, and names the app's own page as one that may ask for
its tokens (`page_origins`): `https://tauri.localhost` on Android and `tauri://localhost` on macOS,
where a web view has no `https` origin; the account service and the relay each serve that origin by
name.

## The app's updates and Settings

The app has one update channel on every system (`src-tauri/update`, the crate both the phone
plugin and the shell take): one manifest a release publishes and signs with the release key
(format 2, an entry per platform under `apps`: `android` with its version code and APK,
`darwin-aarch64` with its zipped `.app`; windows and linux take names of the same form), the
OpenSSH signature, versions, and the key and address fixed per build channel (`trust.rs`). The
Web app never takes Desktop's `v*` releases; its own will be tagged `web-v<version>`. It looks as
it starts and as it comes back to the front, at most every six hours, and when the person asks.

### Android

The phone's part is `src-tauri/plugins/phone/src/update`. Settings › About shows the app's
version with the one action that fits (Check, Update, Install, Retry) and the download's bar; the
APK is checked against the manifest's SHA-256 (a kept download only while it still matches) and
handed to Android's installer, and what the installer, the person or Play Protect answers after
its prompt is said on the row in plain words. A build for
Google Play (`LOCALIX_CODE_CHANNEL=play`, `BY_STORE` in `src-tauri/update/src/trust.rs`) looks for
nothing: the store updates the app, the row says so, and
`gen/android/app/src/play` takes `REQUEST_INSTALL_PACKAGES` out of the manifest. An APK a person
downloaded is then shown in the system's Downloads, where Android lets them open it.

A dev build (`LOCALIX_CODE_CHANNEL=dev`) reads its manifest from this Mac under a test key:
`scripts/dev-updates.mjs key`, then `app` (build, publish, install), `app --version 0.1.1
--install false` (a newer app to be offered) and
`serve` (port 8766, carried by `adb reverse`). Its files are in `~/.localix-code-dev/web` or
`$LOCALIX_CODE_DEV_HOME`; `scripts/update-manifest.mjs` signs a manifest and refuses a
debug-signed APK (or an ad hoc Mac bundle) in a release's, and a release's in a dev one.

### macOS

The Mac's part is `src/platform/macos/update`. A newer app for this Mac is fetched at once with
`/usr/bin/curl` (as the keeper fetches), never past its published size, held to the manifest's
SHA-256, its names read before `ditto` unpacks it, and the bundle held to the app's identifier,
the version offered and its signature (a release's: the lab's team and Apple's notarization; a
dev build's: whole, ad hoc). Settings › About then says "0.2.0 is ready · restart to install
it" with Restart, and the Event Center lists it under Updates ("Localix Code 0.2.0 is ready"), its
row restarting the app. Restart moves the old bundle aside, puts the new one in its place whole
and opens it once this app has ended; a new app that does not open gives the place back to the
old. A digest that does not match, or a manifest whose signature does not, is refused and said
under Updates Failed. Only an app in a place that lasts and that the person may write (not a disk
image) replaces itself, and a release build only one a release made.

`scripts/dev-updates.mjs mac --version 0.1.0 --host <ip> --publish false` builds a dev Mac app
that reads this Mac at `<ip>` and keeps it in `~/.localix-code-dev/web/mac/0.1.0`; `mac --version
0.2.0 --host <ip>` builds a newer one and offers it; `serve` serves both.

On a phone, Settings is the Web's one page with the phone's rows behind what the app has: Text
size (under a finger), Haptic feedback (where the app plays touches), Updates, About (the app's
version, its website, the lab, GitHub, X and the privacy policy, each opened in the phone's browser)
and the open-source programs the APK carries. A file of the phone (`+` › Attach files or
images…, the system's chooser) reaches the chat as an image when it is one, or written through
the machine's localixd into `/tmp/localix-attachments` and attached by its path; a browser
attaches its computer's files the same way. A file that cannot go (over 20 MB, or a binary file
to a localixd that writes text only) is said over the composer with why.

Under a finger the window is moved by the hand. A swipe to the right across the chat pulls the
drawer out, and one to the left pushes it shut; neither starts in the strips at the screen's
edges where Android's Back gesture begins, which the app reads from the system (its gesture
insets, so they follow the person's Back sensitivity and are none with the three buttons) and
never takes from it. As the Back gesture goes (Android 13 and later) the sheet it would shut sinks
and the drawer slides with the finger; let go, it leaves from there, taken back, it returns, and
under Reduce Motion Back only shuts. Back has one order (`packages/ui/src/lib/back-steps.ts`): a page
tab goes back in its own history, the layer on top shuts, an open chat leads to the list (the chat
leans aside as the finger goes), the history steps back, and with nothing left the app is left, on
Android 16 and later by the system's own animation. A long press on a chat, a file or folder of the tree or a
changed file in Git is felt and lifts the row: lifted there, its actions open as a bottom sheet;
moved on, the row is dragged under the finger onto a folder (the move asks first) or, past the
screen's right edge, out of the drawer and into the chat as a chip. A swipe down over the chat
puts the keyboard away, and the composer stays above the keyboard while it is up.

The launcher icons, in `src-tauri/gen/android/app/src/main/res`, are the app's mark, as every other
icon of it is. They are all written by the brand kit from one drawing and never made by hand.

## This Mac (macOS)

The shell reaches this Mac's localixd through the daemon's socket as the `local` device. The copy
the chats use is chosen by one keeper (`src/platform/macos/keeper.rs`, ported from the desktop
app): `LOCALIX_CODE_LOCALIXD`, else the login shell's PATH, `~/.local/bin`, then the app's own link
or newest copy in `~/.localixd/bin`; a copy older than the SDK's version counts as missing. With
none, the first connection installs the latest signed release there (the checksums' signature held
to the release key by `ssh-keygen`, the archive to its checksum, the program run to say its
version). Only a copy in `~/.localixd/bin` is updated: at the app's start and at most hourly as a
connection opens. The status bar and Settings › Computers › this computer show it through the port's `keeper`.

The menu bar (`menu.rs`) is made from the page's shortcut table (`packages/ui` `menu-groups.ts`)
and sent again when a chord changes; a picked item is told back and done as its key is. Drops are
WebKit's (`dragDropEnabled` off, so the page's own drags work); for files from the Finder the page
asks the shell where they are (`drop.rs`, the drag pasteboard's file addresses matched by name),
and the shell reads only inside what was dropped.

Web pages show inside the window (TERM-136, the capability `pages`): the ui's `WebPages` is
`src/host/platform/tauri-pages.ts` over the shell's `page_*` commands and its `page` event, the
same on the Mac and on Android (what no system owns is `src-tauri/src/pages`: what a page may
load, where it stands, its state and epoch, find and pick and their scripts, the event's kinds).
The pages are the device's, not a machine's: every window the app draws has them, whichever
machine it shows and however it is reached (`src/host/platform/device-pages.ts`, set as the
platform starts). The agent's hands in them are a capability of their own (`page-hands`, the
Mac's alone), given to the Mac's own window. On the
Mac each page is a WebKit view of its own (`src-tauri/plugins/macos` `pages`, where the native calls
are; the shell's `src/platform/macos/pages/` keeps them by id with their windows). The view is laid
over the page's slot as a sibling of the app's web view in the window's content view, never a
child webview of Tauri's, and cut where anything of the ui stands over it, so the page stays in sight. A page reaches
nothing of the app: no Tauri bridge, its cookies and storage in a data store of its own (by a fixed
identifier, kept across launches, on macOS 14 and later; a store that keeps nothing before), and
the app's own scripts (find, pick) only in a content world of their own, the one world whose
message handler is registered. It loads only http, https, about and blob addresses; a link or a
script that asks for a new window opens the address as a page tab instead (under an agent's call in
the page, a tab of that agent's chat, told in its answer: `src/host/platform/opened-by.ts`), a
small window of a script's own (a sign-in) as a view over the page (`pages/small.rs`), and a file is
told by its address and name, for the person's own browser to take. What a page asks the person
(`alert`, `confirm`, `prompt`, files, a name and password) is a sheet of the window naming the site
(`pages/asks.rs`), and plain HTTP is allowed to web content alone (`Info.plist`). Find draws its matches with the CSS Custom Highlight API and
leaves the page's DOM as it was; a pick outlines the element under the pointer, takes the click
from the page and answers it as the hands' outline names a control.

On Android each page is a `WebView` of its own (`PagesPlugin.kt` and `PageView.kt`, the Kotlin side
of the phone crate's second Tauri plugin, `localix-pages`, apart from `localix-phone` since Tauri
keys a plugin's Kotlin class by its name; the shell's `src/platform/android/pages`), added to the
container the app's web view is the content of, above it, over the page's slot: the slot's CSS
pixels turned into the phone's by the screen's density and the app's web view's place
(`src/pages/laid.rs`), a page size of its own laid out whole and scaled down to fit. The commands
only queue what was asked; one thread of the pages' own does it in order and keeps every page, since
each call to Kotlin waits for Android's main thread, and every page's words come back on one
channel. A page has no interface of the app's, no file or content access and no mixed content, its
cookies and storage in a profile of its own where the phone's web view has profiles (else the app's,
apart from it by origin), and it loads only http, https, about and blob addresses; a link or a
script that asks for a new window after a tap opens the address as a page tab, a small window of a
script's own (a sign-in) as a view over the page, and a file is
told by its address and name, for the person's own browser to take. Files, a name and password and
a video over the whole screen are asked by the system's own means (`PageAsks.kt`). Android has no
world of its own for the app's scripts, so find
and the pick run in the page's, whose own scripts share it, see what they do and can send a pick of
their own: find keeps the page's DOM as it was, and the pick's end is named on no global. A pick
answers through a listener (`localixPages`) heard from the main frame alone, once while a pick is
under way and never past 64 KiB, held by the shell to the pick's ask and the page's origin; the
chip's address and title are the page's own, never the post's. A pick is given up when its document
goes. A page whose renderer ends is taken away and said to have stopped. The agent's hands are not
carried here, so the shell names no `page-hands`.

## This computer (a browser)

In a browser, once signed in, the page looks for the account's computer it runs on
(`src/host/this-computer.ts`, called by `app/this-computer.tsx`): each computer on its link is
knocked on in turn, by an `IK` handshake with its own key, at the daemon's loopback port,
`ws://127.0.0.1:7787/v1/local` (localixd `docs/link.md`, "The same stream on this machine"), which
any origin may open since the handshake is the admission. The one whose key answers is This
Computer, with no code: first in the list, and opened when the address names none. Its streams try
that port before the relay. An account with no computer opens the window with no machine
(`app/no-machine.tsx`): the workspace, Settings and Machines in reach, its new chat Add Your
Computer.

The computer found here is listed as This Computer with the way `local` (`src/host/machine-list.ts`):
the page reaches it by its port but does not run it, so it has no Remote Access switch; when that
computer's remote access is off or its app is closed, its waiting places add Open Localix Code
(`ai.localix.code://settings/remote`, which the Mac shell opens on Settings › Computers › this computer,
`src/host/app-links.ts`).

`?localixd=<port>` names a daemon of this computer on another loopback port (one with
`[listen] tcp` set). `lab-local up` in the workspace serves this page from the tree at
`http://127.0.0.1:5311/`, beside the local platform.

## Machines

One screen for every host (`packages/ui/src/machines/`): a tab where the window is wide, the
phone's sheet where it is narrow, the window's body while no project is open. It is reached from
the crumbs' machine menu (Computers…), Settings › Computers, the ⋯ menu and ⌃⌘M (the Mac's Window
menu, made from the shortcut table). A host gives it the machines it can reach (`MachinesSlot`);
the machine in use says the rest itself (`machine/info`, `daemon/info`, `devices/list`).

- In a browser: the account's computers (`src/host/computer-list.ts`), the one the page runs on
  first, as This Computer (`src/host/this-computer.ts`).
- On macOS: This Mac first, then the account's other machines as This Mac's localixd lists them
  (`machines/list`, asked each time a window on This Mac links, kept in the app's storage,
  `src/host/this-machine-others.ts`, `app/this-computer-list.tsx`), reached through its socket at
  `/acp?machine=<device>`. Choosing one opens it in the same window, which keeps it.
- On Android: the account's machines (`app/phone-machine.tsx`),
  each reached through the relay (`reachOf`, `app/phone-reach.ts`).
- Every place a device's code is typed or shown uses one control, the code's cells
  (`packages/ui/src/controls/code-cells.tsx`).

## Panes

A tab can hold several panes, as the desktop app's tabs do (`packages/ui` `workspace/splits.ts`,
`pane-tree.ts`, `split-view.tsx`). Split Right (⌘D) and Split Down (⇧⌘D) open a new terminal
beside the pane in use, in the folder of the terminal beside it (else the project's), when both
parts keep 190 points; the tab menu's Open in Split View puts a tab beside the one in front, and
Split View (⇧⌘\) does the same with the next tab, or takes the pane in use out of a split. A
split is one tab of the row naming each of its panes; a file, a diff, a page or a terminal can be
a pane. The line between two panes is dragged, moved with the arrows, or evened with a double
click or Home. The Pane menu (a group of the one shortcut table, so the macOS menu bar has it and
Settings › Keyboard lists it) moves the keys to the pane left, right, above or below (⌥⌘ and an
arrow) or the next (⌥⌘], ⌥⌘[), zooms the pane in use alone over its tab and back (⇧⌘↩; the tab
then shows how many panes are put by), moves a divider a step (⌃⌘ and an arrow, ⇧ farther),
evens the tab (⌃⌘=) and moves a pane to a tab of its own. ⌘W closes the pane in use, the one before
it taking the keys. Each pane's terminal is shown in its own pane of localixd's view (its size,
history and find). Splits are kept with the session's documents across a reload. Where a pane
would be under its least (a narrow window), the pane in use is drawn alone and the split's panes
are tabs of the row; on a phone the pane is a page with ‹ › and "1 of 2" to the others. A tab carried
over a pane lands on the side whose edge the pointer is nearest (`pane-drop.tsx`), that half
marked while it is over it. While a divider or the side's edge is held the panes follow the
pointer, and a terminal's program is told its new size once, as it is let go
(`lib/held-resize.ts`). The macOS menu bar greys what does nothing now (Split Right where the pane
would go under its least, Zoom Pane over a pane alone, Find with nothing that finds holding the
keys): the page tells the shell which of the table's items those are (`menu-off.ts`, `menu_off`).

## History

⌘Y (Window › Tab History, and Tab History in the bar's ⋯) lists the session's tabs under the ⋯ with
what became of each: its mark and name, under it its place and "closed" or "open", a closed one
drawn quieter; the closed ones first, the last closed first, then the open ones, the newest first
(`packages/ui` `workspace/tab-history.ts`, `history-list.tsx`). Picked, an open tab is shown and a
closed one opened again in front. A terminal's shell ends with its tab, so it is not listed once
closed.

## Board

⇧⌘B (Tabs › Board) opens the project's board as a tab, the desktop's board on localixd's tasks
of the folder (`_ai.localix/work/*`): the same on every device, followed while the tab is open
(`packages/ui` `board/`), nothing kept by the page. Six columns in order (Backlog, Todo, Doing,
Review, Done, Discarded), each card at the place localixd gives it; a column a newer localixd adds
is shown after them, its cards never put in another; archived tasks are off the board. An empty
Backlog, Review, Done or Discarded folds to a rail. The bar says how much of the work is done and
adds a card to Backlog (N takes the keys there). A card shows why it is blocked, what the person
said sending it back, what was handed in, who holds it and since when; pointed at, its quick
action (Move to Todo, Run in Chat, Unblock, Reopen; Accept and Send Back in Review) and its menu
(also on a right click). A drag moves it to any column and between cards (`before`), ⌥← and ⌥→
a column, ↑↓←→ move the keys. A card opened stands at the board's side (its whole width where the
board is narrow): its column as a menu, who holds it, Run in Chat, Delete (asked once more in
place); its title, Blocked with Unblock, Handed In with Accept and Send Back… (the words of what
is still wrong; the card goes to the top of Todo, its block and result cleared), its note, a
comment to the agent, and its history. Every change is the person's (`actor: person`), sent at the
revision held; one that met another (`-32013`) shows the task as it is now in one quiet line, and
the field keeps what the person wrote. Doing's head sets how many cards one worker holds there
(1 to 9, `work/limit`). Run in Chat moves a waiting card into Doing, starts a new chat in the
project whose first message is the card's chip, and gives the task that chat once it is made; a
card with a chat opens it. Where two columns do not fit, each takes the width and the row swipes
a column at a time, the phone's one layout (there the title line's menu opens it, Board, in the
phone's sheet). In the chat, `@ › Board` lists the cards as the board
orders them with their column and who holds them; a card's chip reads the task whole as it is
sent, with its note, block, result and history (`runtime` `mentions/board-level.ts`).

## Windows

A window's place is its address, in the fragment: `#/machines/<id>/projects/<key>/chats/<id>`
and Settings after it (`/settings/agents`, `/settings/computers/<id>`), so a reload, a copied
link, Back and Forward come back to it (`src/host/machine-location.ts`, `src/host/window-route.ts`;
the grammar in docs/windows.md, Addresses). An address in the old form (`?machine=…&project=…`)
is read once and written anew.

New Window (⌘N, Tabs › New Window) opens another window; a tab dragged out of the row and let
go outside the window, where nothing takes it, opens in a window of its own with its work
session, and leaves the window it came from. Each window keeps its own tabs and panes (its name in
its address, `?window=w2`; `src/host/window-place.ts`). On macOS the windows are the app's own
(`src-tauri/src/platform/macos/windows.rs`), listed in the Window menu; a menu item goes to the
window in front, whose greyed items the bar shows. In a browser a new window is the browser's
(⌘N stays the browser's there; the menu's item and a torn tab open one).

A tab dragged onto another open window's row moves there: the drag carries its document and work
session, the window that takes it opens it at the spot, and tells the one it came from, which
closes it on that word (`packages/ui` `workspace/tab-carry.ts`, a `BroadcastChannel` the page's
windows share: the app's windows and a browser's alike). A tab nothing takes is torn out as above.

On macOS each window opens where it was left in the launch before (`placement.rs`, by the window's
name, while enough of it is still on a screen); a click into a window while another app is in front
reaches the page too, so the first keys typed after it go where it was. Minimize (⌘M, Window ›
Minimize) and Quit (⌘Q) are the shortcut table's, with the person's chords, and the shell does them
(`presence.rs`): a window minimized is put out of sight still drawing, so a chat or a terminal
keeps working, and the app's icon brings it back; an agent's work never brings it forward. New Chat
Pane (Tabs, no key by default) starts a new chat in the chat's pane, its field taking the keys.

## Find

Find (⌘F), Find Next (⌘G) and Find Previous (⇧⌘G) are the Edit menu's, and go to what holds the
keys (`packages/ui` `lib/finders.ts`): a terminal's find row under its screen, or the chat's over
the conversation (`session/chat-find-row.tsx`, `chat-find.ts`). The chat's finds the words a
person reads, case ignored unless Match Case is on, every match lit by the page's highlights
(nothing of the chat is wrapped or changed) and the one shown scrolled into view; Return goes to
the next below, Shift-Return to the one above, Escape closes and gives the keys back. The count
follows an answer as it streams in. Over a file the editor keeps its own Find. Off a Mac the
terminal's find keys stay its own (Ctrl-Shift-F, F3), since Ctrl-F is the program's.

## What waits for the person

The window's bell is the Event Center (`packages/ui` `workspace/events.ts`): one list read from
what the page is told (a chat's question, a program's own state, a device asking to join,
localixd out of reach, an update failing or at work), each row leading to what it is about, ⇧⌘E
opening it. The status bar counts the project's chats and terminals at work or waiting. Every
terminal is heard, shown or not: each connection follows them all (`_ai.localix/terminals/follow`,
again after a reconnect), so a terminal another tab or device holds waits, ends and says things
here too. A command typed in a terminal the person was not looking at (not shown, or the window
not in use) that ran at least as long as Settings › General › Finished commands asks (30 seconds
by default; localixd keeps it as `desktop.command-notice`, shared with the desktop app) is listed
under Commands Finished with how it ended and how long it ran; so is a bell rung meanwhile and a
program's note (OSC 9, OSC 777), under Programs Say. They stay until the person types in that
terminal. On macOS
the shell says the same list outside the window (`notices.rs`, the `notices` capability): a
silent notice for each new thing while the person is in another app, taken back once it no
longer waits, and the Dock's count. The system asks the person once whether the app may show
notices and badges; a build signed only by the linker gets no notices (sign the bundle, ad hoc
at least: `codesign --force --deep -s -`). A press on a notice is heard by a delegate of the app's own
class (`plugins/macos`, the one crate where `unsafe` is allowed, in one module), which brings the
window in front and tells the page the event's key (`eventFired`).

## The window for the agents

The agent of each chat is served the window beside it as its own `window` tool, the same tool
and schema every host serves (`packages/runtime` `window/tool.ts`, `window/daemon-window.ts`):
listing that chat's tabs, opening a file or a terminal on the machine (in the project, its command
typed and the daemon's wait for its output), typing into one, reading a tab, and closing one. A
terminal's screenshot is a JPEG of it as the page draws it (`packages/ui` `terminals/terminal-shot.ts`:
its cells, colours and cursor in the page's font and theme, its long side at most 1280 px, quality
0.7, as the desktop's) with its screen as text below; a terminal drawn nowhere at the moment is
read as text alone, and a file is read as text. The page serves it itself over the connection (an `acp` MCP server of the client's own),
declared once per chat with that chat's id (`<server>/<chat>`), so a call reaches only that chat's
tabs, whether the person looks at that chat or not. Settings › General › Agent access turns it off
on this device: a chat that asks what it has is then given nothing, and a call is refused, saying
why; on again, the chats that had it have it again.

The tree's and the tabs' menus show an entry in the Finder and open a file in its own app
through the opener (`on-disk`, `opener:allow-reveal-item-in-dir` and `opener:allow-open-path`),
only where the localixd the window reaches runs on this Mac. There, Open Folder… is the system's own
panel (the shell's `pick_folder`, folders only, with New Folder); on another machine it is the
window's folder browser, which walks that machine through its localixd.

## Pictures, films and sounds

A picture, a film or a sound of the project opens in a tab of its own, drawn by the browser's own
element with its own controls (`packages/ui` `files/media-view.tsx`; the kinds by extension are
the desktop's served kinds, `files/media.ts`). A picture's bytes come through localixd's `files/read`
(`bytes`), up to the read's limit (4 MiB): a larger file says so with its size. An svg opens
drawn, as an image (nothing in it runs or reaches the page), with its text a press away (the
eye and code buttons, ⇧⌘V) and in the tree's menu as Open as Text. The shell's content policy
lets the page draw them from its own local addresses (`img-src`, `media-src` `blob:`). On a phone
they open in the sheet, a film's controls keeping their drags.

A film or a sound plays as it comes (`src/host/film/`). It lives in the page (`film.ts`), which
remembers what was played, 64 MiB of all films together and nothing on disk, and reads the computer by
at most two reads at a time, only as a player waits and only up to what is held already. A player that
takes all it is given is held back at half a minute ahead (`enough.ts`). The player reaches the film
by one of two doors:

- **A port of the device's loopback** in the app, on Android and on the Mac (`port-door.ts`, the
  shell's `src-tauri/src/loopback.rs`), open while a film is, under a name nobody can guess: other
  programs of the device can reach the port.
- **The page's service worker** in a browser (`worker-door.ts`, `preview/public/film-worker.js`): it
  hands a request for `film/<name>` to the page whose player asked, and leaves every other request
  alone. It is registered with the first film and let go of with the last. The site's policy lets this
  one worker run, and its server answers `/film/` with 404 (`nginx.conf`).

Where a browser has neither (one inside another app, a page that is not secure, Lockdown Mode), the
file is read whole first, up to 128 MB (`packages/ui` `files/whole-read.ts`). A film whose way failed
is opened again once in the same element, at the same place (`files/media-player.tsx`).

The bytes come by a byte stream of the connection, localixd's `files` service, or by slices of
`files/read` where there is none: the Mac's own socket, and a localixd before protocol 7
(`packages/runtime` `files/`). How much is on its way at once follows what the link holds in a round
trip, 32 KiB to 1 MiB (`files/pace.ts`): less leaves a long link idle, and more is a queue the chat's
answers stand behind.

## A device's live screen

A device's tab (`docs/windows.md`) draws pictures the computer encodes beside the device's own screen
(`twin view`, H.264). They come unread through localixd: on this computer from an address of its
loopback made for the one view (`_ai.localix/screens/open`), from elsewhere by the connection's
`screen` stream. `packages/runtime` `devices/` holds the messages (`wire.ts`) and the viewer
(`viewer.ts`: every picture answered, a whole one asked for when the place is lost, nothing held while
hidden), with no platform in either; `src/host/screen/` opens the address (`address.ts`), decodes by
the browser's own decoder (`decoder.ts`, WebCodecs) and paints by WebGL (`painter.ts`). All on the page:
in WebKit a worker that drew the same pictures held 140 MB more while they moved and kept about 12 MB
of every screen closed, and the page's thread only hands bytes on. A closed screen's canvas is kept for
the next, since WebKit frees a drawing context late. A way that goes is made anew
(`live-screen.ts`).

## The window's motion

As a layout changes (the side or the chat shown or hidden, a pane split or closed), the columns
and panes it moved glide from where they stood to where they go on their place alone, never
their size, by the layout's spring; a column that comes opens from the window's edge as it fades
in (`packages/ui` `motion/glide.ts`, the views marked `data-glide`). Nothing moves while an edge
is held or the window is resized, and a tab brought in front shows at once. Under Reduce Motion
nothing travels: a column that comes fades in. The timings are the kit's tokens (`--lx-t-in`,
`--lx-t-fade`, `--lx-t-settle`, `--lx-spring`), the desktop window's.

## The status bar

On the left Settings, then the project's branch and its
changes; on the right the computer (its name; on the Mac only an update at work or one that
failed), the project's work and Terminal. The engine's version is under the computer's Advanced.

## The sheet under a finger

The ui's bottom sheet (`packages/ui` `Drawer`) is moved by the hand where the main pointer is a
finger: the whole sheet drags; it shuts past a fifth of its height or on a flick, felt as the
drag passes the point where letting go would shut it; with stops it opens at the lowest and rises
to the whole screen; a list inside scrolls until its top before the drag moves the sheet.

On a phone every document opens in that sheet over the chat, never as a page of its own: a file,
a diff or a terminal opens tall (88% of the screen) and a swipe up takes it to the whole screen;
Settings, the plan usage, the agents and localixd open at half the screen and rise the same way.
Opened from the drawer, the sheet rises over it and the drawer stays as it was beneath (on Files,
on Git, where the person was). A page of the app names itself at its top; a document's sheet
has a head that names it with its glyph, a diff's
steps to the previous and the next changed file ("‹ 2 of 4 ›", a split's panes the same), and
Close. A swipe down shuts it once the text under the finger is scrolled to its top, and so do a
tap above the sheet, Close and Back; a file's text and a diff scroll and select as they do in a
pane, and a terminal's screen keeps every drag for its own history and keys, so its sheet moves
by its head. A link that leaves the app (in the chat, in a file) asks in the sheet too: the
address in full, Open, Copy Link; a swipe down, a tap above it or Back cancels. With a mouse, or
in a window wide enough for panes, documents stay tabs and panes and a link asks in the dialog.
