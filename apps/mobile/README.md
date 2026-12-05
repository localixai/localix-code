# Localix Code for phones

The same chat as Localix Code for VS Code, in an app for Android (and, later, iOS): one Tauri 2
codebase. The page (`src/`) is the chat's whole client: the shared ui (`@localix-code/ui`) on the
shared core (`@localix-code/core`), run by the runtime's loop (`@localix-code/runtime`) inside the
WebView, connected to localixd with `@localix-ai/localixd-sdk`. The Rust shell (`src-tauri/`) only
shows the page.

This is a first sample: Android, a debug build, a daemon the person runs on the phone.

## How it reaches localixd

localixd runs on the phone (today in Termux, under proot-distro's Ubuntu) and opens a loopback
port. The page cannot set `Authorization` on a WebSocket, so it trades the device's token for a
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
the phone.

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

## Next

- Android: the app brings up its own daemon (an Ubuntu root under proot, node, the agents,
  localixd, the token, `localixd serve` in a foreground service). The seam is
  `src-tauri/src/android.rs`.
- iOS: no daemon runs on the phone; the page reaches one on another machine through localixd's
  link. `tauri ios init` adds `src-tauri/gen/apple`; the page and the crate stay as they are.
