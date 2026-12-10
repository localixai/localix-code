# Localix Code for phones

The same chat as Localix Code for VS Code, in an app for Android (and, later, iOS): one Tauri 2
codebase. The page (`src/`) is the chat's whole client: the shared ui (`@localix-code/ui`) on the
shared core (`@localix-code/core`), run by the runtime's loop (`@localix-code/runtime`) inside the
WebView, connected to localixd with `@localix-ai/localixd-sdk`. The Rust shell (`src-tauri/`) only
shows the page.

On Android the app also runs servers of its own: one tap sets up an Ubuntu system inside the
app, with localixd and the agents the person chose, and the chat connects to it like to any other
server ([Servers on this phone](#servers-on-this-phone)).

![Localix Code for Android: a folder's chats on the phone's own server, and a new chat](../../assets/phone-dark.png)

## How it reaches localixd

localixd runs on the phone (set up by the app, or by the person in Termux under proot-distro's
Ubuntu) or on another machine, and opens a loopback port. The page cannot set `Authorization` on a WebSocket, so it trades the device's token for a
ticket (`POST http://127.0.0.1:<port>/ticket`) and opens `ws://127.0.0.1:<port>/acp?ticket=…`,
one JSON-RPC message per text frame (`src/socket.ts`). Opening it is the core's `spawn`; closing
it, its `kill` (`src/daemon.ts`).

The page's origin is `http://tauri.localhost`, and the daemon lets it in only when its
`daemon.toml` lists it:

```toml
[listen]
socket = true
tcp = "127.0.0.1:7787"
allowed_origins = ["http://tauri.localhost"]
```

`localixd devices add phone --token` prints the token once; the app's first screen takes it with
the port and the folder new chats start in (a path inside the daemon's system), and keeps them on
the phone. The projects sheet lists that daemon's projects, the one list localixd keeps for every
client (`_ai.localix/projects/list`): a folder opened on the Mac or in VS Code is there on the
phone too, and the folder the chat has open stays warm in the daemon while it is open.

## Servers on this phone

"Add server" → "On this phone" (or the first screen's "Set up on this phone") makes a server in
the app's own storage, with no root and nothing else to install. The Rust side
(`src-tauri/src/local/`, its commands in `src-tauri/src/android.rs`) takes these steps, each
marked when done so a second run resumes where the first stopped:

| Step                            | What                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ubuntu 24.04                    | Ubuntu's base system for arm64 from cdimage.ubuntu.com, checked against its published SHA-256, unpacked in Rust (nothing outside its folder; symbolic links kept; hard links copied, since Android refuses them in an app's storage)                                                                                                                                                                                                      |
| System tools                    | apt from Ubuntu's archive (`main` only, a few MB of lists): libatomic1 (Node.js needs it), ca-certificates, git, curl, less                                                                                                                                                                                                                                                                                                               |
| Node.js 26                      | the LTS release's `linux-arm64` tarball, SHA-256 pinned, into `/usr/local`                                                                                                                                                                                                                                                                                                                                                                |
| localixd 0.6.0                  | the static `linux-arm64` release from dl.localix.ai, SHA-256 pinned                                                                                                                                                                                                                                                                                                                                                                       |
| Settings and access             | `/etc/resolv.conf` (the network's resolvers), `/etc/hosts`, the phone's trusted roots as `/etc/ssl/certs/ca-certificates.crt`, the browser opener, and this app's device token (`localixd devices add 'Localix Code' --token --profile owner`)                                                                                                                                                                                            |
| Claude Code, Codex, Localix CLI | the agents chosen: `npm install --global @anthropic-ai/claude-code`, `@openai/codex`, each with the ACP adapter localixd runs it through (`@agentclientprotocol/claude-agent-acp`, `@agentclientprotocol/codex-acp`) at the version localixd's registry lists (read with `localixd harness available` when the kept one is missing or over an hour old), so localixd installs nothing after it starts; `localixd harness add localix-cli` |
| Agents ready                    | `localixd harnesses --json` read once: every agent chosen must be one localixd can run, or the install stops with which and why. Taken again before a start whenever a step before it was taken (an added agent, a repair, an update)                                                                                                                                                                                                     |
| Start                           | `localixd serve --listen 127.0.0.1:<free port> --origin http://tauri.localhost`, ready when its log says `tcp.listening`; only then does the server read as running and its chat open                                                                                                                                                                                                                                                     |

Every program runs under proot, shipped in the APK as native libraries
(`src-tauri/gen/android/app/src/main/proot/arm64-v8a`: `libproot.so`, its loader, libtalloc and
libandroid-shmem, from Termux's packages; `scripts/android-proot.sh` makes them again from the
pinned packages), because Android starts a program only from the app's native library folder.
Each server has its own Ubuntu (`files/s/<id>/r`), so removing one frees all it took; downloads
are cached once for all (`files/c`). The device token and the keys a person gives the agents are
kept in the server's folder outside its system (0600), never in the page's storage; the page asks
for the port and token as it connects.

A foreground service (`LocalServerService.kt`, special use, a partial wake lock) keeps the
servers alive while the app is in the background and the screen is off, and during an install;
its notification has Stop. Android 12 and later stop apps' child processes past 32 on the whole
device, or that use much CPU in the background: a server is proot, localixd and an adapter and
agent per session, so keep few servers running at once. If an agent is stopped during long work,
turn on Developer options → "Disable child process restrictions" (Android 14 and later).

Signing an agent in: an address a program in a server opens (`xdg-open`, `BROWSER`) goes to the
phone's browser, and the browser reaches the agent's callback on `127.0.0.1`, since proot shares
the phone's network. Every agent signs in the same way, by ACP, in the ui's one sign-in (the
model picker on that agent, and under its row in the agents panel; the line over the field opens
the picker): it lists the ways the agent itself names (localixd passes its `authMethods`), a long
list (a provider each) with a search. A way the agent does itself is ACP's `auth/login`; what it
asks on the way, a page to open or a key to type (elicitation tied to that request), shows there.
A way that is a program of the agent's own (a terminal way: Claude Code's) runs in the server's
Ubuntu with the command localixd gives for it (`src/sign-in-run.ts`, the ui's `useSignInRun`
slot), drawn in place: the wait for the browser, a field for a code, its output under Details,
and Cancel. The app names no agent's command itself. Keys a server holds (`CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY`,
`OPENAI_API_KEY`, `CODEX_API_KEY`) reach the adapters through its `harnesses.toml`.

## Terminals

The drawer's Terminals page lists the server's terminals, whichever device opened them: the
phone's, the app's on a Mac, the editor's. Each row is named by what runs in it (a program's
title, else the program; a shell waiting, its folder) and says under it only what its name does
not: where it runs, how it ended, or that its program needs the person. New terminal opens the
person's shell in the project. A terminal lives in localixd, not in the phone: going back to the
chat stops showing it, and it goes on; it ends only when its program does, and Close lets an
ended one go on every device. The device the person is at sizes it: showing it here fits it to
the phone, turned or with the keyboard up.

What is typed goes through a hidden field the system keyboard writes into, read by what changed
(`packages/ui/src/terminals/typed.ts`), so swipe typing, corrections and a long press's Paste all
reach the program as text, and Backspace and Enter as keys. A row of keys over the keyboard has
what it lacks: Esc, Tab, Ctrl and Alt (held for the next key), the arrows, and the symbols a shell
asks for; it scrolls sideways where the screen is narrow. A drag moves through the history, and a
full-screen program gets arrows; Latest comes back to the end. Two fingers pinched set the font's
size, kept on this phone. While a program reads a password, a line says that what is typed is not
shown, and the keyboard offers no suggestions.

## Touch

A swipe to the right across the chat pulls the drawer out under the finger, never from the
screen's left edge, which is the system's Back; let go, the finger's speed over its last 100 ms
settles it open or shut (`src/drawer-pull.ts`, `src/kit/shared/lib/fling.ts`). A sheet follows a
drag down and shuts past a fifth of its height or on a flick, and gives like a rubber band when
pulled the other way; a half sheet rises to the whole screen with a swipe up. Reduced motion
lands each at once.

Haptics answer what the person did, while Settings keeps them on (`src/haptics.ts` is the whole
vocabulary): a tick for a choice, a light tap for a switch, a sent message and the moment a drag
passes the point where letting go would act, a firm one for starting a server, the system's
success, warning and error for a turn or task that ended, a dialog that asks before something is
lost, and a failure. Nothing plays for what only goes by on its own (an agent's steps). On
Android the window plays each as the system's own feedback (`LocalixWindow.feel`, `Haptics.kt`:
a segment tick, a toggle, confirm and reject), which the phone's maker tunes to its motor and
the person's touch-feedback setting governs; a raw waveform is never played, since on most
motors it is a dull hum. On iOS the haptics plugin plays it with the system's generators; each
command it takes is allowed by name in `src-tauri/capabilities/default.json`: its `default` set
allows none.

## Updates

The app and the servers on the phone update from one manifest a release publishes:
`https://dl.localix.ai/localix-code/android/manifest.json` and its signature beside it,
`manifest.json.sig` (`src-tauri/src/update/`). The manifest names the newest app (version,
Android version code, APK address, size, SHA-256), the pins a server's system is made from
(Ubuntu, Node.js, localixd: version, address, SHA-256, size, as `src-tauri/pins.json` holds the
app's own), the revision of the system's packages, the agents' versions, and for each layer
`min`, its lowest safe version: an urgent patch is a release with a raised `min`. It is signed as
localixd's `SHA256SUMS` is, `ssh-keygen -Y sign` with an Ed25519 key, under the namespace
`localix-code-update`; the app checks the signature in Rust against the release key it was built
with (`update/trust.rs`) and refuses a manifest older than the one it holds (its `serial` only
grows), of another format, or with a download that is not whole.

- **When it looks**: when the app starts (the page's `update_state`), each time it comes back to
  the front, at most once every six hours, and on `update_check`. Nothing looks on a timer.
- **The app**: `update_app` downloads the newer APK into `files/u/apk` (resumed where it stopped,
  never past its size, checked against the manifest's SHA-256) and hands it to Android's
  installer (`AppInstaller.kt`, `REQUEST_INSTALL_PACKAGES`), where the person confirms; the first
  time Android also asks to let the app install apps. Android installs an update only over an app
  signed with the same key: a build signed with the release key cannot replace one signed with
  the SDK's debug key, so a phone with a debug build takes the first release by hand
  (uninstalling the debug build, and with it its servers) once.
- **The servers**: each keeps what it holds in `files/s/<id>/versions.json` (Ubuntu, Node.js,
  localixd, the packages' revision, each agent's version from what its installer left, and a
  localixd taken back with why). What is newer is offered per layer, urgent below `min`, in the
  server's wire. With "Update servers automatically" on (the default, `update_set_auto`), a
  stopped server takes its updates at its next start, and a running one when no turn is in
  flight: localixd follows its own program and retires when idle once that file is replaced, so
  the app replaces it with the same bytes and takes the steps at its end, then starts it again.
  Off, they wait for a tap (`update_server { id, layer }`, `all`, `system`, `localixd` or an
  agent's key), which stops a running server, takes them and starts it again.
- **The steps**, told like an install's: "System packages" (`apt-get update && apt-get upgrade`,
  the person's files untouched), "Node.js" of the new pin unpacked over the old (the agents npm
  installed stay), an agent brought to the manifest's version or its newest (`npm install
  --global …@<version>`, `localixd harness add localix-cli --force`), and localixd: downloaded once
  for the phone, checked by its SHA-256, run once with `--version` in the server, then put in place
  with the old one kept. The start that follows is its trial: if it does not listen within 45
  seconds, the old one is put back and started, and the version is recorded as taken back so the
  updater does not try it again on its own. New pins also make a new prepared system for the next
  server; a newer localixd alone is carried into the one there once a server kept it after its
  trial, so a localixd that does not start never reaches the system new servers are copied from.

The localixd a server installs is the version of the SDK the app is typed by: localixd and
`@localix-ai/localixd-sdk` are released together under one version, so the pin's version and
address follow the SDK's exact version in `package.json`, the same in every package of the
workspace, and `tests/localixd-pin.test.ts` fails when one is bumped without the other. At
connect the SDK checks the daemon's extension number against its own and names both when they
differ.

### Channels: prod and dev

A build has one channel, `LOCALIX_CODE_CHANNEL`: `prod` (also when unset) or `dev`, read once by
`src-tauri/build.rs` for the Rust side and by Gradle for the app's id; any other value stops the
build. A prod build is `ai.localix.code`, reads only the published manifest and trusts only the
release key. A dev build is another app, `ai.localix.code.test` ("Localix Code Test"), which installs
beside the real one and never takes a real release's updates: compiled with `cfg(dev_channel)`, it
reads its manifest from the Mac (plain `http`) and trusts the Mac's test key. Nothing of the dev
channel is compiled into a prod build, and `update-manifest.mjs` refuses to sign a dev build's
APK without `--dev true`, and a prod one with it.

A dev build tries an unreleased localixd through the app's own updater, with no release and no
access to the app's files:

```sh
node scripts/dev-updates.mjs serve        # in a terminal of its own: the Mac serves on port 8766
node scripts/dev-updates.mjs app          # once: the dev app, for the emulator (--host <ip> for a phone)
node scripts/dev-updates.mjs localixd     # each change: localixd/ built, signed and published
```

The app sees the new localixd when it comes back to the front (or on Check in Settings → Updates)
and takes it as it takes a release's: a running server when it is idle, with the trial start and
the old one put back if the new one does not listen. The test key is made once in
`~/.localix-code-dev/`, where what is published also lives.

To publish a release (the owner wires this into CI; nothing publishes yet):

1. Build and sign the APK with the release's signing key, and upload it to a new address, e.g.
   `dl.localix.ai/localix-code/android/<version>/localix-code-<version>.apk`; a published file is
   never replaced.
2. Make and sign the manifest with the update key:
   `node scripts/update-manifest.mjs --key <update key> --apk <the APK> --version <version>
   --code <versionCode> --url <its address> --out <folder>`, with `--agents claude=<v>,…` and
   any `--min-<layer> <v>` for an urgent patch. It reads the pins from `src-tauri/pins.json`.
3. Upload `manifest.json.sig`, then `manifest.json`, last, to
   `dl.localix.ai/localix-code/android/`, with a short cache time.

The update key's public half goes into `OWNER_KEY` in `src-tauri/src/update/trust.rs`; until then
a prod build takes no update and says so (`signed: false`).

The page asks with `update_state`, `update_check`, `update_app`, `update_server {id, layer}`,
`update_set_auto {on}` and `local_kept_size`, and hears `update://state` (`src/update-wire.ts`
reads it) and `local://server`, which now carries a server's `versions`, its `offer` and whether
an update `waiting` for it to be idle (`src/local-wire.ts`). `local_catalog` says whether the
prepared system is on the phone (`ready`), when a new server downloads none of it.

## Build

With JDK 17, the Android SDK (platform-tools, `platforms;android-37.0`, `build-tools;37.0.0`, NDK 29) and the Rust target `aarch64-linux-android`:

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=$HOME/Library/Android/sdk NDK_HOME=$ANDROID_HOME/ndk/29.0.14206865
bun run tauri android build --debug --target aarch64 --apk
```

The APK is `src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`;
`adb install -r` it, or copy it to the phone and open it there. It is about 250 MB: the debug
build carries the Rust library unoptimized with its debug information. For a phone, build the
release (stripped, `opt-level = "z"`, LTO; about 7 MB) and sign it with the SDK's debug key,
which the debug builds are signed with too, so it installs over them:

```sh
bun run tauri android build --target aarch64 --apk
"$ANDROID_HOME"/build-tools/37.0.0/apksigner sign --ks ~/.android/debug.keystore \
  --ks-pass pass:android --key-pass pass:android --out localix-code.apk \
  src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk
```

`bun run build` builds the page alone into `dist/`; the repository's `bun run check` covers its
TypeScript and tests.

The launcher icons are drawn from the lab's bird, never redrawn:
`scripts/android-icons.sh ../../../brand/logo/logo.svg` writes the adaptive icon (the bird two
thirds of what a launcher shows, on the macOS app's near-black tile) and the square and round
ones into `src-tauri/gen/android/app/src/main/res`, with the workspace's `brand/bin/html-shot`.

## Third-party software in the APK

proot (GPL-2.0, source at https://github.com/termux/proot, the Termux package 5.1.107.104),
talloc (LGPL-3.0, https://talloc.samba.org) and libandroid-shmem (BSD-3-Clause,
https://github.com/termux/libandroid-shmem) are shipped unmodified but for the one library name
shortened in place (`scripts/android-proot.sh`). Settings lists them under "Open source", each with its licence and opening its source. What a
server downloads (Ubuntu, Node.js, localixd, the agents) are fetched from their
publishers on the phone and keep their own licences.

## Next

- iOS: no daemon runs on the phone; the page reaches one on another machine through localixd's
  link. `tauri ios init` adds `src-tauri/gen/apple`; the page and the crate stay as they are.
