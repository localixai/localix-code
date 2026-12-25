<!-- Made from site/content/docs/web.md: change that file, then run `bun run readmes`. -->

# Localix Code on the Web

Your agents, terminals, files, Git and board in a browser tab, on any of your computers. Open https://code.localix.ai, sign in and go on where you left off. The code and the agents stay on your machine: the browser holds neither, and what passes between them is encrypted end to end.

The [Mac app](https://localix.ai/code/docs/mac) and the [Android app](https://localix.ai/code/docs/phone) are this same window as an app of its own.

![Localix Code in a browser: the sessions on the left, and the agent's answer with the two files it changed](../../site/public/shots/web.webp)

The agent added a promo code to the shop's cart on your computer. The browser shows the same session, with the files it changed.

![The two changed files as a diff, beside the chat](../../site/public/shots/web-changes.webp)

Read each file line by line beside the chat. The files stay on the connected computer.

![The agent asks to run the tests: Allow, Always allow or Deny](../../site/public/shots/web-ask.webp)

It asks before it runs the tests. Allow it here, or from your phone.

## Open it

Open https://code.localix.ai and sign in to your Localix Account with GitHub or Google. The window opens on your account's computers, with no code to type. A computer whose Remote Access is off stays in the list and says where to turn it on; one that is asleep or closed says when it was last seen. An account with no computer yet shows Add Your Computer, with the Mac app, and under Without the App the one line for a server.

A computer set up to let devices in only by approval still asks once, Allow This Browser, with a six-digit code to approve on a computer of the account ([Connect another device](https://localix.ai/code/docs/devices#approve-a-device)).

The sign-in is kept for the whole browser, so a new tab or a reload stays signed in. Sign Out is in Settings › Localix Account.

## This computer

When Localix Code on the computer the browser runs on is signed in to the same account, the page finds it on its loopback port (`127.0.0.1:7787`) and lists it first, as This Computer, and talks to it there directly. If its Remote Access is off or its app is closed, the page shows Open Localix Code, which opens the Mac app on Remote Access.

This Computer is then first in Computers and opens when you choose no other.

`?localixd=<port>` in the address names a localixd on another loopback port of this computer.

## Terminals from a browser

A browser signed in to your account opens a terminal on a computer without asking: it may do everything there that you may. [Security and privacy](https://localix.ai/code/docs/security#access-grants) says how to give your devices less.

A browser let in with a narrower role, or paired by a code from `localixd devices add`, asks first. A Localix Code window open on that computer, such as the Mac app, asks you in a dialog: Allow or Deny. With nobody there to ask, allow it by hand:

```sh
localixd devices allow <id> terminals.shell
```

`localixd devices list` shows the browser with its id.

## Your other machines

Signed in to your Localix Account, a browser reaches every computer of the account whose Remote Access is on ([Connect another device](https://localix.ai/code/docs/devices)).

## Limits

- A browser cannot know the computer's home folder, so it opens with no project. Open Folder… is the window's folder browser.
- Web pages do not open inside the window. A link opens a new browser tab.
- Settings and the layout are kept in this browser's storage, apart from other browsers and devices.

---

[This page in the docs](https://localix.ai/code/docs/web) · [How it is built](DEVELOPMENT.md) · [Changelog](https://github.com/localixai/localix-code/blob/main/CHANGELOG.md) · [MIT License](https://github.com/localixai/localix-code/blob/main/LICENSE)
