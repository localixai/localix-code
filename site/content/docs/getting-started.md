# Getting started

Install the app, open a folder as a project, and open a terminal or start an agent in it. The app is all there is to install: it holds the window, its chat with your agents and the tools it gives them. Nothing is written into an agent's settings or your home.

## Install

macOS 13+ on Apple Silicon. Builds for Linux and Windows are to come.

```sh
curl -fsSL https://raw.githubusercontent.com/localixai/localix-code/main/install.sh | sh
```

On macOS that is **Localix Code.app** in `~/Applications`. Or take [`Localix-Code-macos.dmg`](https://github.com/localixai/localix-code/releases/latest/download/Localix-Code-macos.dmg), open it and drag the app to Applications: it is signed and notarized by Apple. It is a regular Mac app, with a Dock icon, a menu bar and ⌘Q.

The script checks `SHA256SUMS` before it writes anything; `LOCALIX_CODE_VERSION=0.10.0` picks a release.

### From source

Bun and Rust 1.92+, on macOS. `bun install` at the repository's root, then `bun run tauri build --bundles app` in `apps/web` makes `apps/web/src-tauri/target/release/bundle/macos/Localix Code.app`, signed ad hoc for this Mac.

## Sign in

The first time it opens, the app asks you to sign in with your Localix ID, the one account of every Localix product, through GitHub or Google. The sign-in page opens in your browser. This Mac's localixd keeps the sign-in, so the app, VS Code and Chrome on this Mac share it.

## Open a project

Opened, the app brings the window to you. **Open Folder…** (⌘O) opens a folder as a project, and a project you come back to shows what it had open. With nothing left open, the window offers New Work Session, New Terminal, Board and Open Folder… with their keys.

## Start an agent

Start a chat (⇧⌘K): its agent is one localixd runs, already [connected to the window](agents.md), so it can open pages, drive terminals and plan on the board with [the window tool](window-tool.md). No terminal opens unasked, and an agent you type into a terminal runs there as any program does.

## Updates

From 0.10.0 the app updates itself. It reads one signed list of releases on dl.localix.ai, downloads a newer one when you choose Update in Settings, checks its checksum, its Developer ID signature and its notarization, and puts it in place of the old app whole when it restarts. Your projects and settings stay. Localix Code 0.9.0 and earlier take 0.10.0 the way they always updated, from its release on GitHub. A build from source is updated the way it was made.
