# Connect another device

Your projects stay on the machine that runs them, and your other devices connect to that machine to see the same work. This page covers signing in, approving a device, choosing a machine and removing one.

## What works today

A device on the same computer as localixd connects to it directly. The Mac app uses its own localixd, VS Code and Chrome start the one on their computer, and a browser pairs with this computer's localixd by a code ([Web](web.md)). None of this needs an account.

Reaching a machine from a different device goes through your Localix Account and the relay. The relay is built and tested, but the hosted one is not running yet, and the Mac and Android apps do not offer an account sign-in in this release. The steps below describe how the connection works so you know what to expect when it opens.

## Sign in

Your Localix Account is the one sign-in of every Localix product, at id.localix.ai, through GitHub or Google. On a machine, localixd holds the sign-in itself:

```sh
localixd login
```

A browser signs in from Sign In in the side, a card in a new chat, or a row of Machines. Its session belongs to that browser tab.

## Approve a device

The first machine to sign in starts the account's trust log, the signed list of devices that may reach each other. Every later device asks to join and shows a six-digit code. You approve it on a device that is already in the log:

```sh
localixd devices requests          # the requests waiting, each with its code
localixd devices approve 482913    # the code the new device shows
```

A browser asks in a dialog over its window, Allow This Browser, with the code to check. A machine with no screen joins with an enrolment key made on a machine of the log (`localixd devices enroll-key --label vps`, then `localixd login --enroll-key lxe_…` on the new one).

Add Machine… in the machine menu of the crumbs, or in Machines (⌃⌘M), shows the line to run on the new computer and follows it as it asks, joins and comes online.

## Choose a machine

The crumbs at the top of the window name the machine, the project and the chat. The machine's step is a menu of the account's machines, and Machines lists each with its state. Choosing one opens it in the same window.

## Reopen a session

A work session belongs to a project on one machine. Open that machine and that project, and its sessions, terminals and board are there as localixd keeps them. What each device keeps for itself is in [How devices sync](sync.md).

## Remove a device

```sh
localixd devices remove <id>       # out of the trust log: every machine closes its connections
localixd devices revoke <id>       # this machine's grant only: its connections here close
```

`localixd devices` shows the trust log, with each device's id. A device removed from the log loses its connections at once.

## Recover

If a device stops seeing the others, `localixd devices trust-reset` forgets the log kept on that machine and reads it again from the relay, and `localixd devices join` asks to join again. A sign-in that could not reach the relay stays standing, and `localixd devices join` asks once the relay answers.
