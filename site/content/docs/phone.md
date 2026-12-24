# Android

Localix Code on an Android phone: the same work sessions, files and terminals, laid out for one hand. Your agents can run in a Linux system on the phone itself.

> [!TABS] Walkthrough
> #### On the go
> Check the test result and the two changed files from your phone.
>
> [![The changed files, an agent’s finished answer and the review of its changes on Android](../../public/shots/mobile.webp)](../../public/shots/mobile.webp)
> #### Run locally
> Choose **On this phone** to set up Ubuntu without a separate computer. See [the setup walkthrough](android-server.md).
>
> [![Ubuntu downloading on the phone at step one of nine](../../public/shots/setup-0.webp)](../../public/shots/setup-0.webp)

## Install

The Android app is not in Google Play yet. To try it, build it from [the repository](https://github.com/localixai/localix-code) as [its notes for developers](https://github.com/localixai/localix-code/blob/main/apps/web/DEVELOPMENT.md#build) describes. It is built for 64-bit ARM phones. Which Android versions it runs well on has not been measured on real phones yet.

## Choose where agents run

The first screen asks "Where should your agents run?"

- On this phone sets up a Linux system inside the app and runs your agents there. [Your Android as a server](android-server.md) covers it.
- On your computer is for a computer elsewhere. Signed in to your Localix Account, the phone lists the account's computers and reaches any whose Remote Access is on, with no code; one that is off or asleep stays in the list and says so, and shows again when you come back to the app. A computer set up to let devices in only by approval still asks once for the six-digit code it shows ([Connect another device](devices.md#approve-a-device)).
- Skip for Now opens the window with no machine. The first screen does not come back, and Machines (Add Machine…) has the same choices.

Once the phone has a server, the app opens on it.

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
