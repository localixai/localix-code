# Mac

The Mac app is a window for your work sessions, with this Mac's own localixd behind it. It needs a Mac with Apple silicon and macOS 13 or later.

> [!TABS] Walkthrough
> #### Workspace
> Open a project and ask Claude Code to add a promo code. Follow its edits beside the chat.
>
> [![The cart file and the agent’s test results in the Mac app](../../public/shots/window.webp)](../../public/shots/window.webp)
> #### Review
> Select the changed cart file to compare the new discount calculation with the original.
>
> [![The discount calculation highlighted in the cart diff](../../public/shots/git.webp)](../../public/shots/git.webp)
> #### Board
> Check the project board for tasks waiting for your review.
>
> [![Project tasks grouped by status beside a chat](../../public/shots/board.webp)](../../public/shots/board.webp)
> #### Devices
> Run the change on an iPhone and an Android phone without leaving the window. See [Emulators and virtual machines](emulators.md).
>
> [![An iPhone and an Android phone side by side in the Mac app, beside the chat](../../public/shots/devices.webp)](../../public/shots/devices.webp)

## Download

Take [`Localix-Code-macos.dmg`](https://github.com/localixai/localix-code/releases/latest/download/Localix-Code-macos.dmg), open it and drag the app to Applications. Opened straight from the image, it offers to move there itself, since from there it cannot update. It is signed with a Developer ID and notarized by Apple. It is a regular Mac app with a Dock icon, a menu bar and ⌘Q. The first time it opens, it asks you to sign in to your Localix Account with GitHub or Google, in your browser. Continue Without an Account opens the window on this Mac alone, which you need only to reach this Mac from other devices.

## Install from a terminal

```sh
curl -fsSL https://raw.githubusercontent.com/localixai/localix-code/main/install.sh | sh
```

The script takes the latest release, checks it against the release's `SHA256SUMS` before it writes anything, and puts Localix Code.app in `~/Applications`. `LOCALIX_CODE_VERSION=0.14.2` picks a release. Builds for other systems are not made yet, and the script says so.

## localixd on this Mac

The app reaches this Mac's localixd through its socket. It looks for localixd where your login shell looks: `LOCALIX_CODE_LOCALIXD` when you set it, then your shell's `PATH`, then `~/.local/bin`, then the copies in `~/.localixd/bin`. A copy older than the app needs counts as missing.

As it opens, before you sign in, the app starts localixd; with none, it first installs the latest signed release into `~/.localixd/bin`, checking the checksums' signature and the archive's checksum. It updates only a copy it put there, at its start and at most hourly. Settings › Computers › this computer shows its state, with Restart and Check for Updates.

## Updates

From 0.10.0 the app updates itself. It reads one signed list of releases on dl.localix.ai, downloads a newer one, checks its checksum, its signature and its notarization, and Settings › About then offers Restart. The new app takes the old one's place whole when it restarts, and your projects and settings stay. An app in a disk image, or in a folder you cannot write, does not replace itself.

Localix Code 0.9.0 and earlier take 0.10.0 from its release on GitHub, the way they always updated.

## What the Mac adds

The Mac's window has its glass, menus made from the shortcut table, several windows (⌘N) and notices while you are in another app. It shows [web pages](browser.md) inside the window as tabs of a work session, as the [Android app](phone.md#tabs) does, and only on the Mac can an agent work in them.

The chat you have open has a small window over any other app: press ⌥Space, and it goes on there. Press ⌥Space again to fold it, and ⌥⇧Space for the large window with the same chat. It is there from the first start, and Settings › Small Window turns it off. It reads nothing of the app under it, and macOS is asked for no permission but the microphone.

## Build from source

You need Bun and Rust. Run `bun install` at the repository's root, then `bun run tauri build --bundles app` in `apps/web`. The app is `apps/web/src-tauri/target/release/bundle/macos/Localix Code.app`, signed ad hoc for this Mac. A build from source is updated the way it was made.
