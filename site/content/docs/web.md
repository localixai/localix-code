# Web

The same window in a browser tab: work sessions, terminals, files, Git and the board of a machine that runs localixd. The browser holds no agent and no project of its own.

## Open it

Open https://code.localix.ai and sign in to your Localix Account with GitHub or Google. The window opens once you are signed in. The browser then asks to join your account and shows a six-digit code in a dialog, Allow This Browser: approve it on a machine of the account ([Connect another device](devices.md#approve-a-device)). Until then the machines do not answer it.

The sign-in is kept for the whole browser, so a new tab or a reload stays signed in. Sign Out is in Settings › Localix Account.

## This computer

When the computer the browser runs on has localixd signed in to the same account, the page finds it on its loopback port (`127.0.0.1:7787`) and lists it first, as This Computer. It talks to it there directly, and no code is typed for it beyond the browser's one approval.

1. In a terminal on this computer, run `localixd login` and sign in to the same account.
2. Open the page, sign in, and approve the browser's code.

This Computer is then first in Machines and opens when you choose no other.

`?localixd=<port>` in the address names a localixd on another loopback port of this computer.

## Terminals from a browser

No role grants a browser a shell. When it asks for a terminal, a Localix Code window open on that computer, such as the Mac app, asks you in a dialog: Allow or Deny. With nobody there to ask, allow it by hand:

```sh
localixd devices allow <id> terminals.shell
```

`localixd devices` lists the browser with its id.

## Your other machines

Signed in to your Localix Account, a browser reaches the account's other machines through the relay, after you approve it once on one of them ([Connect another device](devices.md)).

## Limits

- A browser cannot know the computer's home folder, so it opens with no project. Open Folder… is the window's folder browser.
- Web pages do not open inside the window. A link opens a new browser tab.
- Settings and the layout are kept in this browser's storage, apart from other browsers and devices.
