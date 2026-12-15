# Web

The same window in a browser tab: work sessions, terminals, files, Git and the board of a machine that runs localixd. The browser holds no agent and no project of its own.

## Open it

A hosted copy of the web app is not published yet. To try it now, build and serve `apps/web` from [the repository](https://github.com/localixai/localix-code), as [its README](https://github.com/localixai/localix-code/blob/main/apps/web/README.md) describes.

## This computer

The page first tries the localixd of the computer it runs on, on its loopback port (`127.0.0.1:7787`). No account or relay is involved: the browser pairs with localixd once by a code.

1. In a terminal on this computer, run `localixd devices add --profile owner`. It prints a code that lasts ten minutes.
2. Type the code in the page's Code field and press Connect.

The browser is then a device of that localixd, named `web-` and eight characters in `localixd devices list`, and This Computer opens at once next time. Forget in Machines undoes the pairing.

`?localixd=<port>` in the address names a localixd on another loopback port of this computer.

## Terminals from a browser

No profile grants a browser a shell. When it asks for a terminal, a Localix Code window open on that computer, such as the Mac app, asks you in a dialog: Allow or Deny. With nobody there to ask, allow it by hand:

```sh
localixd devices allow web-1a2b3c4d terminals.shell
```

## Your other machines

Signed in to your Localix Account, a browser reaches the account's other machines through the relay, after you approve it once on one of them ([Connect another device](devices.md)). The hosted relay is not running yet.

## Limits

- A browser cannot know the computer's home folder, so it opens with no project. Open Folder… is the window's folder browser.
- Web pages do not open inside the window. A link opens a new browser tab.
- Settings and the layout are kept in this browser's storage, apart from other browsers and devices.
