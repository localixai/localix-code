# Android

Localix Code on an Android phone: the same work sessions, files and terminals, laid out for one hand. Your agents work on your computers, or [on the phone itself](#agents-on-the-phone).

> [!TABS] Walkthrough
> #### On the go
> Check the test result and the two changed files from your phone.
>
> [![The changed files, an agent’s finished answer and the review of its changes on Android](../../public/shots/mobile.webp)](../../public/shots/mobile.webp)
> #### In Termux
> One line, and Termux is one of your computers.
>
> [![Termux after the install: localixd running, Remote Access on, and the sign-in opening in the browser](../../public/shots/termux.webp)](../../public/shots/termux.webp)

## Install

Download [`Localix-Code-android.apk`](https://github.com/localixai/localix-code/releases/latest/download/Localix-Code-android.apk) on the phone and open it. Android asks once to let your browser install apps. The app is built for 64-bit ARM phones with Android 7 or later, and then updates itself from Settings › About. Each release lists the file's SHA-256 in `SHA256SUMS`.

It is new on Android and has been tried in an emulator more than on real phones. It is not in Google Play yet. [Its notes for developers](https://github.com/localixai/localix-code/blob/main/apps/web/DEVELOPMENT.md#build) say how to build it yourself.

## The first start

1. Sign in to your Localix Account, or press Continue Without an Account: agents on the phone itself need no account.
2. With no computer on the account yet, choose your agent and press Continue: the app brings it in with a small Linux to work in, opens the agent's sign-in, then your first chat. Or press Use a Computer Instead and install Localix Code there; it appears by itself.
3. Choose an agent. Localix CLI is here already; Claude Code, Codex, OpenCode, Pi and the others are a press away, with the download's progress in the row.
4. Sign in to that agent. The chat opens with it.

Close the app at any point, and it goes on from there.

## Pick a computer

The app lists the account's computers and reaches any whose Remote Access is on, with no code. One that is off or asleep stays in the list and says so, and shows again when you come back to the app. A computer set up to let devices in only by approval still asks once for the six-digit code it shows ([Connect another device](devices.md#approve-a-device)).

## Agents on the phone

A phone can be one of your computers, with no other machine and no root. It gets a small Linux of its own: Ubuntu 24.04 with Git, curl, ripgrep, Node.js and Localix CLI. It is 76 MB to download, once, and takes about 360 MB of the app's storage. A download that breaks off goes on from where it stopped. Each agent you add takes its own room: about 500 MB for Claude Code.

The server goes on with the screen off and the app closed, and its notification has Stop. New chats start in `/root/projects`. In the list of computers, the gear beside This phone has Stop, Rename, Repair (Linux and localixd again; your files stay), New Server and Remove.

To reach the phone from your other devices, sign in and turn on Remote Access there.

Two settings help with long work:

- Let Localix Code run without battery limits, in Android's settings for the app.
- If an agent stops in the middle, turn on **Developer options › Disable child process restrictions** (Android 14 and later).

### A model on the phone

The app brings no model of its own. A program that serves one can be installed in the server's terminal like any other, and Localix CLI pointed at its address.

### In Termux instead

If you live in [Termux](https://termux.dev), one line makes it a computer of your account:

```sh
curl -fsSL https://dl.localix.ai/install.sh | sh -s -- --remote
```

It downloads about 200 MB and takes about 800 MB: Ubuntu, Node.js, Git and localixd, inside Termux from [F-Droid](https://f-droid.org/packages/com.termux/) or [GitHub](https://github.com/termux/termux-app/releases). Agents work while Termux is open; opened again, localixd starts by itself. `proot-distro login localix` is a shell inside, and the line run again updates localixd. To remove all of it, projects too:

```sh
proot-distro remove localix
rm $PREFIX/bin/localixd $PREFIX/etc/profile.d/localixd.sh
```

## A work session on a small screen

The chat fills the screen. A file, a diff or a terminal rises over it as a sheet, and the side is a drawer from the left: swipe right across the chat to pull it out, left to push it shut. Neither swipe starts at the screen's edges, where Android's Back gesture begins, and Back shuts the sheet or the drawer.

A long press on a chat, a file or a changed file lifts its row and opens its actions. Dragged instead, a file goes onto a folder to move it, or out of the drawer into the chat as context. A swipe down over the chat puts the keyboard away.

## While the app is away

If an agent was at work when you left the app, the phone stays connected and tells you when the agent asks something or finishes. Once nothing is at work, the connection ends. A task that begins later, on your computer for example, is not announced on the phone: open the app to see it.

## Tabs

The drawer's last page, Tabs, lists the web pages and terminals open in the chat. Tap one to show it, tap its cross to close it; closing a terminal ends its shell. Close All Pages closes the pages and leaves the terminals. Under an open page, the number in the bar says how many tabs there are and opens this list.

## A page running on your computer

On a computer, an address like `localhost:3000` opens the page that runs there, wherever the phone is: tap the link in the chat, or type it in a page tab. It goes inside the encrypted connection the app already has to that computer, so nothing is opened to the network. The computer has to let this device use its terminal.

The phone listens on the same port of its own while the tab is open, and other apps on the phone can reach it during that time. A page that itself calls a second port, such as an API on `localhost:4000`, does not reach it yet.

## Films and sounds

A film or a sound from the computer plays in the app as it comes: it starts at once, you can jump to any place without waiting for the rest, and it goes to full screen. While it is open the phone serves it to its own player at an address on the phone itself, under a name no other app can guess.

## Files from the phone

Press + › Attach files or images… to take a file from the system's chooser. An image goes to the chat as an image. Another file is written into `/tmp/localix-attachments` on the machine and attached by its path. A file over 20 MB is refused, with why.

## Settings on the phone

Settings is the same page as everywhere, with the phone's own rows: Text size, Haptic feedback and Updates. Updates, in Settings › About, checks for a newer app, downloads it, checks its checksum and hands it to Android's installer.
