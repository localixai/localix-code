# Web

The same window in a browser tab: work sessions, terminals, files, Git and the board of one of your computers. The browser holds no agent and no project of its own.

> [!TABS] Walkthrough
> #### Connect
> Sign in and choose a computer with Remote Access enabled.
>
> [![The Computers page: two computers online, the MacBook Pro in use with its projects](../../public/shots/computers.webp)](../../public/shots/computers.webp)
> #### Resume
> Open a project and follow a card back to its work session.
>
> [![Project tasks grouped by status beside a chat](../../public/shots/board.webp)](../../public/shots/board.webp)
> #### Review
> Review the changes in the browser. The files stay on the connected computer.
>
> [![The discount calculation highlighted in the cart diff](../../public/shots/git.webp)](../../public/shots/git.webp)

## Open it

Open https://code.localix.ai and sign in to your Localix Account with GitHub or Google. The window opens on your account's computers, with no code to type. A computer whose Remote Access is off stays in the list and says where to turn it on; one that is asleep or closed says when it was last seen. An account with no computer yet shows Add Your Computer, with the Mac app and the VS Code extension.

A computer set up to let devices in only by approval still asks once, Allow This Browser, with a six-digit code to approve on a computer of the account ([Connect another device](devices.md#approve-a-device)).

The sign-in is kept for the whole browser, so a new tab or a reload stays signed in. Sign Out is in Settings › Localix Account.

## This computer

When Localix Code on the computer the browser runs on is signed in to the same account, the page finds it on its loopback port (`127.0.0.1:7787`) and lists it first, as This Computer, and talks to it there directly. If its Remote Access is off or its app is closed, the page shows Open Localix Code, which opens the Mac app on Remote Access.

This Computer is then first in Computers and opens when you choose no other.

`?localixd=<port>` in the address names a localixd on another loopback port of this computer.

## Terminals from a browser

No role grants a browser a shell. When it asks for a terminal, a Localix Code window open on that computer, such as the Mac app, asks you in a dialog: Allow or Deny. With nobody there to ask, allow it by hand:

```sh
localixd devices allow <id> terminals.shell
```

`localixd devices` lists the browser with its id.

## Your other machines

Signed in to your Localix Account, a browser reaches every computer of the account whose Remote Access is on ([Connect another device](devices.md)).

## Limits

- A browser cannot know the computer's home folder, so it opens with no project. Open Folder… is the window's folder browser.
- Web pages do not open inside the window. A link opens a new browser tab.
- Settings and the layout are kept in this browser's storage, apart from other browsers and devices.
