# Android

Localix Code on an Android phone: the same work sessions, files and terminals, laid out for one hand. Your agents work on your computers, or [on the phone itself](#agents-on-the-phone).

> [!TABS] Walkthrough
> #### On the go
> Check the test result and the two changed files from your phone.
>
> [![The changed files, an agent’s finished answer and the review of its changes on Android](../../public/shots/mobile.webp)](../../public/shots/mobile.webp)
> #### On the phone itself
> One line in Termux, and the phone is one of your computers.
>
> [![Termux after the install: localixd running, Remote Access on, and the sign-in opening in the browser](../../public/shots/termux.webp)](../../public/shots/termux.webp)

## Install

Download [`Localix-Code-android.apk`](https://github.com/localixai/localix-code/releases/latest/download/Localix-Code-android.apk) on the phone and open it. Android asks once to let your browser install apps. The app is built for 64-bit ARM phones with Android 7 or later, and then updates itself from Settings › Updates. Each release lists the file's SHA-256 in `SHA256SUMS`.

It is new on Android and has been tried in an emulator more than on real phones. It is not in Google Play yet. [Its notes for developers](https://github.com/localixai/localix-code/blob/main/apps/web/DEVELOPMENT.md#build) say how to build it yourself.

## Pick a computer

Sign in to your Localix Account, and the app lists the account's computers and reaches any whose Remote Access is on, with no code. One that is off or asleep stays in the list and says so, and shows again when you come back to the app. A computer set up to let devices in only by approval still asks once for the six-digit code it shows ([Connect another device](devices.md#approve-a-device)).

An account with no computer yet shows Add Your Computer.

## Agents on the phone

A phone can be one of your computers: Claude Code, Codex and the others run on it, with no other machine. They need Linux, which [Termux](https://termux.dev), a free terminal app, gives them.

1. Install Termux from [F-Droid](https://f-droid.org/packages/com.termux/) or [its releases on GitHub](https://github.com/termux/termux-app/releases). The version in Google Play has not been tried with this.
2. Open Termux, paste this line and press Enter:

   ```sh
   curl -fsSL https://dl.localix.ai/install.sh | sh -s -- --remote
   ```

3. The browser opens. Sign in with the account you use in Localix Code.
4. Open Localix Code. The phone is in the list of computers, and [Settings › Agents](agents.md) adds the agents you want.

The line asks nothing and needs no root. It downloads about 200 MB and takes about 800 MB on the phone, before the agents: Ubuntu, Node.js, Git and localixd, all inside Termux. It took a little over a minute in an emulator; a real phone may need longer.

### Keep it running

Termux shows a notification while it is open, and the agents work as long as it does, with the screen off too. Android may still close it. Open Termux again, and localixd starts by itself. Two settings help:

- Let Termux run without battery limits, in Android's settings for the app.
- If an agent stops in the middle of long work, turn on **Developer options › Disable child process restrictions** (Android 14 and later).

### Work in it

`localixd` in Termux is the one in Ubuntu: `localixd remote status` says whether other devices reach the phone. For a shell inside, where `apt`, `npm` and your projects are:

```sh
proot-distro login localix
```

Run the install line again to update localixd. To remove all of it, projects too:

```sh
proot-distro remove localix
rm $PREFIX/bin/localixd $PREFIX/etc/profile.d/localixd.sh
```

## A work session on a small screen

The chat fills the screen. A file, a diff or a terminal rises over it as a sheet, and the side is a drawer from the left: swipe right across the chat to pull it out, left to push it shut. Neither swipe starts at the screen's edges, where Android's Back gesture begins, and Back shuts the sheet or the drawer.

A long press on a chat, a file or a changed file lifts its row and opens its actions. Dragged instead, a file goes onto a folder to move it, or out of the drawer into the chat as context. A swipe down over the chat puts the keyboard away.

## Tabs

The drawer's last page, Tabs, lists the web pages and terminals open in the chat. Tap one to show it, tap its cross to close it; closing a terminal ends its shell. Close All Pages closes the pages and leaves the terminals. Under an open page, the number in the bar says how many tabs there are and opens this list.

## A page running on your computer

On a computer, an address like `localhost:3000` opens the page that runs there, wherever the phone is: tap the link in the chat, or type it in a page tab. It goes inside the encrypted connection the app already has to that computer, so nothing is opened to the network. The computer has to let this device use its terminal.

The phone listens on the same port of its own while the tab is open, and other apps on the phone can reach it during that time. A page that itself calls a second port, such as an API on `localhost:4000`, does not reach it yet.

## Films and sounds

A film or a sound from the computer plays in the app as it comes: it starts at once, and you can jump to any place without waiting for the rest. While it is open the phone serves it to its own player at an address on the phone itself, under a name no other app can guess.

## Files from the phone

+ › Attach files or images… takes a file from the system's chooser. An image goes to the chat as an image. Another file is written into `/tmp/localix-attachments` on the machine and attached by its path. A file over 20 MB is refused, with why.

## Settings on the phone

Settings is the same page as everywhere, with the phone's own rows: Text size, Haptic feedback and Updates. Settings › Updates checks for a newer app, downloads it, checks its checksum and hands it to Android's installer.
