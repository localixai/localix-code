# Localix Code: the page and its shell

One page for every place Localix Code runs (TERM-120): in a browser it reaches a Localix account's
machines through the relay; inside the app's shell (`src-tauri`, Tauri) the same page is the app
on Android and on macOS, and later on Windows, Linux and maybe iOS. What a platform gives the page
is one port (`src/host/platform/port.ts`): each capability a field, null where it has none, so
the page never asks which system it is on.

- `app/`: the page as the app builds it (`bun run build:app` into `dist-app/`), no rig.
- `preview/`: the developer's preview at a real localixd behind the test relay (`bun run preview`).
- `src/host/`: the host around the shared ui: the account's session, the relay, the platform's
  port, and the phone's own servers (`src/host/phone/`).
- `src/styles/`: the Web's own sheets, for the app and the preview alike.
- `src-tauri/`: the shell, one crate with a strategy per system (`src/platform/*.rs`), and the
  phone plugin (`plugins/phone`): Android's native side, Rust and Kotlin.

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
  `ANDROID_HOME` and `NDK_HOME` set). The shell's checks: `cargo fmt --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` in
  `src-tauri`.

## Servers on this phone

On Android the app opens its own machine first: a server of this phone in place opens at once,
with no choice (started if it stands stopped); one still being set up opens on its install; else a
machine of the account (`src/host/phone/first-run.ts`). Only with none does the first screen ask
(`FirstScreen`, the old app's, ported whole): the phone's picture, "Localix Code", "Where should
your agents run?", two cards at the thumb, On this phone and On your computer, and Skip for Now.
Each card opens a step of its own with a back arrow; each step is an entry of the page's history,
so Android's Back steps back too. On this phone lists the agents to put in a server (Claude Code,
Codex, Localix CLI, each with its mark and size, about how much it downloads in all) and Set up,
then Installing Ubuntu as a flow watched step by step (each step of the phone's plan with what it
does now, Retry where it stopped, Skip for Now, the seal and Open Chat at the end), then
the chat. On your computer takes the code `localixd devices add` shows there, and offers the
account quietly beside it (below). Skip is kept: from then on the app opens the window with no
machine (`app/no-machine.tsx`), never the first screen again: the workspace with its top line, its
drawer, Settings, Machines (Add Machine…) and Sign In where the app has an account, and its new
chat showing the same ways in its place (no Skip), each step closed by its back arrow. The phone
plugin (`src-tauri/plugins/phone/src/local`, its commands in
`src/commands.rs`) then makes the server in the app's own storage with no root, each step marked
when done so a second run resumes where the first stopped:

| Step                | What                                                                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ubuntu 24.04        | Ubuntu's base system for arm64, checked against its published SHA-256, unpacked in Rust (symbolic links kept, hard links copied, nothing outside its folder) |
| System tools        | apt from Ubuntu's archive: libatomic1, ca-certificates, git, curl, less                                                                                      |
| Node.js 26          | the `linux-arm64` tarball, SHA-256 pinned, into `/usr/local`                                                                                                 |
| localixd            | the static `linux-arm64` release from dl.localix.ai, SHA-256 pinned (`plugins/phone/pins.json`)                                                              |
| Settings and access | the network's resolvers, hosts, the phone's trusted roots, the browser opener, and this app's device token                                                   |
| The agents chosen   | each with the ACP adapter localixd runs it through, at the version localixd's registry lists                                                                 |
| Agents ready        | `localixd harnesses --json`: every agent chosen must be one localixd can run, or the install stops with which and why                                        |
| Start               | `localixd serve --listen 127.0.0.1:<free port> --origin https://tauri.localhost`, running once its log says it listens                                       |

Each server has its own Ubuntu (`files/s/<id>`), downloads are cached once for all, and the system
prepared for the first is copied for the next. The install shows in one line with its thin bar; a
tap opens every step; a failure says where and why, with Retry. Manage Machine… (the machine's
menu) opens the server's sheet: Start or Stop, Rename, Repair (every step again, the person's files
kept), Remove (asked first, with the room it frees), its agents' Keys (an API key or token, kept by
the app outside the page's storage, 0600), and its versions with an update when one waits.

The chat reaches a running server as any machine: the page asks the shell for its port and this
app's device token at each connection, trades the token for a ticket, and opens
`ws://127.0.0.1:<port>/acp?ticket=…`; the token is never kept in the page's storage nor written to
a log. A server that stands stopped puts its Start where the workspace was. This app's device is
made with the owner's profile and allowed `terminals.shell` (no profile grants it), so the
workspace's terminals open in the server's Ubuntu; what localixd prints while it makes the device
is never told to the install's lines, since it holds the token.

A foreground service (`KeepAliveService.kt`, special use, a partial wake lock) keeps the servers
alive in the background and during an install; its notification has Stop. The same service, with no
wake lock, keeps the link while an agent works and the app is not open. Programs run under
proot, shipped as the phone plugin's native libraries (`plugins/phone/android/src/main/jniLibs`,
made by `scripts/android-proot.sh` from Termux's pinned packages), since Android starts a program
only from the app's native library folder. A web page opened in the app may be
plain HTTP (`plugins/phone/android/src/release`, one setting for every web view of an app); the
app's own page speaks it to `127.0.0.1` alone, by its CSP (`tauri.conf.json`), and a test holds
both.

## A Localix Account in a browser

The browser's window never waits for the account: it opens on this computer (paired by its code)
or with no machine, and the page's own account (`src/host/web-account.ts`, on the one owner every
host shares, `src/host/page-account.ts`) is read beside it. The page holds no token: it signs in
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
request. Only a computer that lets them in by the account's trust log asks this browser to join it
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

The app's machines are one list (`src/host/phone/machines.ts`), each listed under a key that says
its kind: this phone's servers, the machines of the person's Localix Account, and other machines.
The machine's menu switches among all of them and adds one (Add Machine…, the same three ways).

- **Localix Account.** The Web's way in (`account-gate.ts`, PKCE as the page client
  `localix-web`), with the phone's own two edges, as an app signs in (RFC 8252): the request
  opens in the phone's browser, and the answer comes back to the app by its own scheme,
  `ai.localix.code:/` (the deep-link plugin, `tauri.android.conf.json`). The refresh token and
  a sign-in under way are kept by the shell in the app's private files (`files/kept.json`, 0600,
  the phone plugin's `kept_*`), never the page's storage, so a session outlives the app's process
  and Sign Out takes it out of the file. The file holds them sealed (`{"version":2,"sealed":…}`)
  by an AES-GCM key of the Android Keystore that never leaves it (`KeptSeal.kt`): a copy of the
  app's folder opens on no other phone, and reads there as signed out. A file of the first,
  plain shape is read once and written back sealed; the access token stays in memory; this phone is enrolled
  in the account's trust log once, approved on one of its machines (`localixd devices approve`).
  The page is served as `https://tauri.localhost` on Android (`useHttpsScheme`), a secure origin
  the account's relay and its page client take.
- **A computer by its code.** No port, token or folder is typed anywhere. The phone reads the
  12-character code (`src/host/phone/pairing.ts`) and says at once when what was typed is not
  one; a code alone does not yet reach the computer from a phone (localixd pairs a code only on
  its own loopback port, or through the relay for the account's own devices), so a well-formed
  code is answered with that, and the account is the way to a computer.

Which account a build signs in to is chosen when the page is built (`LOCALIX_ACCOUNT`,
`src/host/account-place.ts`): `local` is the platform run on this computer
(localix-platform `scripts/local up`, the phone reaching its `localhost:8787` by `adb reverse`),
built with `--config src-tauri/tauri.local-account.conf.json`, which lets the page reach it. With
none (a release) every host signs in to id.localix.ai. The platform's page client takes
`ai.localix.code:/` as a return address and answers the app's own page: `https://tauri.localhost`
on Android and `tauri://localhost` on macOS, where a web view has no `https` origin; the account
service and the relay each serve that origin by name.

## The app's updates and Settings

The app has one update channel on every system (`src-tauri/update`, the crate both the phone
plugin and the shell take): one manifest a release publishes and signs with the release key
(format 2, an entry per platform under `apps`: `android` with its version code and APK,
`darwin-aarch64` with its zipped `.app`; windows and linux take names of the same form), the
OpenSSH signature, versions, and the key and address fixed per build channel (`trust.rs`). The
Web app never takes Desktop's `v*` releases; its own will be tagged `web-v<version>`. It looks as
it starts and as it comes back to the front, at most every six hours, and when the person asks.

### Android

The phone's part is `src-tauri/plugins/phone/src/update`. Settings › Updates shows the app's
version with the one action that fits (Check, Update, Install, Retry) and the download's bar; the
APK is checked against the manifest's SHA-256 (a kept download only while it still matches) and
handed to Android's installer, and what the installer, the person or Play Protect answers after
its prompt is said on the row in plain words. Servers bring a newer localixd, system or agent in
on their own while idle, unless Update servers automatically is off. A build has no release key
until the owner sets one (`src-tauri/update/src/trust.rs`): it then says it takes no updates. The app asks Android for
`REQUEST_INSTALL_PACKAGES` only once the release channel is chosen, since a debug-signed build
with it is blocked by Play Protect.

A dev build (`LOCALIX_CODE_CHANNEL=dev`) reads its manifest from this Mac under a test key:
`scripts/dev-updates.mjs key`, then `app` (build, publish, install), `app --version 0.1.1
--install false` (a newer app to be offered), `localixd` (this tree's localixd for the servers),
and `serve` (port 8766, carried by `adb reverse`). Its files are in `~/.localix-code-dev/web` or
`$LOCALIX_CODE_DEV_HOME`; `scripts/update-manifest.mjs` signs a manifest and refuses a
debug-signed APK (or an ad hoc Mac bundle) in a release's, and a release's in a dev one.

### macOS

The Mac's part is `src/platform/macos/update`. A newer app for this Mac is fetched at once with
`/usr/bin/curl` (as the keeper fetches), never past its published size, held to the manifest's
SHA-256, its names read before `ditto` unpacks it, and the bundle held to the app's identifier,
the version offered and its signature (a release's: the lab's team and Apple's notarization; a
dev build's: whole, ad hoc). Settings › Updates then says "0.2.0 is ready · restart to install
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
version, its website, the lab, GitHub, X and Buy Us a Coffee, each opened in the phone's browser)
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
under Reduce Motion Back only shuts. A long press on a chat, a file or folder of the tree or a
changed file in Git is felt and lifts the row: lifted there, its actions open as a bottom sheet;
moved on, the row is dragged under the finger onto a folder (the move asks first) or, past the
screen's right edge, out of the drawer and into the chat as a chip. A swipe down over the chat
puts the keyboard away, and the composer stays above the keyboard while it is up.

The launcher icons are the lab's bird, drawn by `scripts/android-icons.sh` from the brand's logo
into `src-tauri/gen/android/app/src/main/res`, the same files as the phone app's.

## This Mac (macOS)

The shell reaches this Mac's localixd through the daemon's socket as the `local` device. The copy
the chats use is chosen by one keeper (`src/platform/macos/keeper.rs`, ported from the desktop
app): `LOCALIX_CODE_LOCALIXD`, else the login shell's PATH, `~/.local/bin`, then the app's own link
or newest copy in `~/.localixd/bin`; a copy older than the SDK's version counts as missing. With
none, the first connection installs the latest signed release there (the checksums' signature held
to the release key by `ssh-keygen`, the archive to its checksum, the program run to say its
version). Only a copy in `~/.localixd/bin` is updated: at the app's start and at most hourly as a
connection opens. The status bar and Settings › localixd show it through the port's `keeper`.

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
child webview of Tauri's, and hidden while anything of the ui is drawn over it. A page reaches
nothing of the app: no Tauri bridge, its cookies and storage in a data store of its own (by a fixed
identifier, kept across launches, on macOS 14 and later; a store that keeps nothing before), and
the app's own scripts (find, pick) only in a content world of their own, the one world whose
message handler is registered. It loads only http, https, about and blob addresses; a link or a
script that asks for a new window opens the address as a page tab instead, a small window of a
script's own (a sign-in) as a view over the page (`pages/small.rs`), and a file is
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

In a browser the page's start tries this computer's own localixd first, before anything else
(`src/host/this-computer.ts`, the one owner of finding and opening it, which a list of machines
calls; `app/this-computer.tsx`): the daemon's loopback port, `ws://127.0.0.1:7787/v1/local`
(localixd `docs/link.md`, "The same stream on this machine"), which any origin may open since the
handshake is the admission. No relay, token or account is involved.

- **Paired.** The page holds a pairing for the address (IndexedDB `localix-link`, store `paired`:
  the daemon's static key; the page's own keys under a scope of their own): This Computer opens at
  once, its connection `IK` to the pinned key with the SDK's `initialize` as message 1
  (`packages/transport-relay` `transport/paired-transport.ts`). A browser cannot know the
  computer's home, so it opens with no project, Open Folder… and the projects listed.
- **Not paired.** The window with no machine (`app/no-machine.tsx`): the workspace, Settings and
  Machines in reach, its new chat the first screen's way to this computer (On your computer: the
  command, `localixd devices add --profile owner`, to copy, and a Code field with Connect right
  under it), whether or not a daemon answers yet. Pair runs `XXpsk3` on the same
  port (`browser/pair.ts`, `noise/xxpsk3.ts`, held to the daemon's recorded vectors), sends its
  `initialize` sealed, and pins the key only once the daemon answers it; a code never made, used or
  past its ten minutes, or not the one shown, is said under the field. The device is
  `web-<8 hex>` in `localixd devices list`, with the owner's profile; a terminal also needs
  `localixd devices allow <web-…> terminals.shell`, since no profile grants a shell.

The computer found here is listed as This Computer with the way `local` (`src/host/machine-list.ts`):
the page reaches it by its port but does not run it, so it has no Remote Access switch; when that
computer's remote access is off or its app is closed, its waiting places add Open Localix Code
(`ai.localix.code://settings/remote`, which the Mac shell opens on Settings › This Computer,
`src/host/app-links.ts`).

`?localixd=<port>` names a daemon of this computer on another loopback port (one with
`[listen] tcp` set). `lab-local up` in the workspace serves this page from the tree at
`http://127.0.0.1:5311/`, beside the local platform.

## Machines

One screen for every host (`packages/ui/src/machines/`): a tab where the window is wide, the
phone's sheet where it is narrow, the window's body while no project is open. It is reached from
the crumbs' machine menu (Machines…), Settings › Machines, the ⋯ menu and ⌃⌘M (the Mac's Window
menu, made from the shortcut table). A host gives it the machines it can reach (`MachinesSlot`);
the machine in use says the rest itself (`machine/info`, `daemon/info`, `devices/list`).

- In a browser: This Computer (`/v1/local`, `src/host/this-computer.ts`); Forget undoes the
  pairing and the page asks for a code again.
- On macOS: This Mac first, then the account's other machines as This Mac's localixd lists them
  (`machines/list`, asked each time a window on This Mac links, kept in the app's storage,
  `src/host/this-machine-others.ts`, `app/this-computer-list.tsx`), reached through its socket at
  `/acp?machine=<device>`. Choosing one opens it in the same window, which keeps it.
- On Android: this phone's servers first, then the account's machines (`app/phone-machine.tsx`),
  each reached by its kind (`reachOf`, `app/phone-reach.ts`); a server of the phone has Manage.
- Every place a device's code is typed or shown uses one control, the code's cells
  (`packages/ui/src/controls/code-cells.tsx`).
- Pair a Device makes a one-time code on this page (`src/host/pair-device.ts`), sends the machine
  only its nameplate and key (`devices/invite`, profile `full`) and shows the code to be read; it
  is never logged or kept.

## Panes

A tab can hold several panes, as the desktop app's tabs do (`packages/ui` `workspace/splits.ts`,
`pane-tree.ts`, `split-view.tsx`). Split Right (⌘D) and Split Down (⇧⌘D) open a new terminal
beside the pane in use, in the folder of the terminal beside it (else the project's), when both
parts keep 190 points; the tab menu's Open in Split View puts a tab beside the one in front, and
Split View (⇧⌘\) does the same with the next tab, or takes the pane in use out of a split. A
split is one tab of the row naming each of its panes; a file, a diff, a page or a terminal can be
a pane. The line between two panes is dragged, moved with the arrows, or evened with a double
click or Home. The Pane menu (a group of the one shortcut table, so the macOS menu bar has it and
Settings › Shortcuts lists it) moves the keys to the pane left, right, above or below (⌥⌘ and an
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

⌘Y (Window › History, and the bar's History button) lists the session's tabs with what became of
each, as the desktop's History does: its mark and name, under it its place and "closed" or
"open", a closed one drawn quieter; the closed ones first, the last closed first, then the open
ones, the newest first (`packages/ui` `workspace/tab-history.ts`, `history-menu.tsx`). Picked, an open tab is shown and a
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
not in use) that ran at least as long as Settings › Terminal › Finished commands asks (30 seconds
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
tabs, whether the person looks at that chat or not. Settings › Agents › Agent access turns it off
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
the desktop's served kinds, `files/media.ts`). Its bytes come through localixd's `files/read`
(`bytes`), up to the read's limit (4 MiB): a larger file says so with its size. An svg opens
drawn, as an image (nothing in it runs or reaches the page), with its text a press away (the
eye and code buttons, ⇧⌘V) and in the tree's menu as Open as Text. The shell's content policy
lets the page draw them from its own local addresses (`img-src`, `media-src` `blob:`). On a phone
they open in the sheet, a film's controls keeping their drags.

## The window's motion

As a layout changes (the side or the chat shown or hidden, a pane split or closed), the columns
and panes it moved glide from where they stood to where they go on their place alone, never
their size, by the layout's spring; a column that comes opens from the window's edge as it fades
in (`packages/ui` `motion/glide.ts`, the views marked `data-glide`). Nothing moves while an edge
is held or the window is resized, and a tab brought in front shows at once. Under Reduce Motion
nothing travels: a column that comes fades in. The timings are the kit's tokens (`--lx-t-in`,
`--lx-t-fade`, `--lx-t-settle`, `--lx-spring`), the desktop window's.

## The status bar

On the left the cup (Buy Us a Coffee: the lab's tip page, opened outside the app, in the
browser's own tab where there is no app) and Settings, then the project's branch and its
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
