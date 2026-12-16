# Connect another device

Your projects stay on the machine that runs them, and your other devices connect to that machine to see the same work. This page covers signing in, approving a device, choosing a machine and removing one.

## What works today

A device on the same computer as localixd connects to it directly. The Mac app uses its own localixd, and VS Code and Chrome start the one on their computer. VS Code and Chrome need no account.

Reaching a machine from a different device goes through your Localix Account and the relay at code.localix.ai. The Web at https://code.localix.ai, the Mac app and the Android app sign in to your account first. The Web reaches the account's machines, its own computer's included ([Web](web.md)). The Mac app opens this Mac's localixd, signs it in to the same account, and reaches the account's other machines through it. The Android app reaches the account's machines through the relay, beside any server the phone runs itself.

## Sign in

Your Localix Account is the one sign-in of every Localix product, at id.localix.ai, through GitHub or Google. On a machine, localixd holds the sign-in itself:

```sh
localixd login
```

The Mac app and the Android app open on the ways to sign in, Continue with GitHub or Continue with Google, and finish in your browser; the Mac's localixd then signs in to the same account by itself, and Settings › Localix Account shows where it stands. A browser opens https://code.localix.ai on the ways to sign in, Continue with GitHub or Continue with Google, and the window comes after. Localix Code's session service keeps the sign-in in a cookie of code.localix.ai, so every tab of that browser shares it and a reload keeps it. Sign Out in Settings › Localix Account ends it.

## Approve a device

The first machine to sign in starts the account's trust log, the signed list of devices that may reach each other. Every later device asks to join and shows a six-digit code: a browser in a dialog over its window, Allow This Browser, and a machine in its terminal. You approve it on a device that is already in the log.

A Localix Code window open on a machine of the account asks you in a dialog that names the new device, Add … to Your Account? Type the code the new device shows and choose what it may do on that machine:

- View: read chats, files and usage without making changes.
- Work: chat with agents, approve their actions, edit files and make Git changes.
- Manage: everything in Work, plus devices, agent sign-ins, the machine's account and updates.

Without a window, approve it in a terminal on a machine of the log:

```sh
localixd devices requests                    # the requests waiting, each with its code
localixd devices approve 482913              # the code the new device shows; it gets Work here
localixd devices approve 482913 --profile viewer   # View instead; owner is Manage
localixd devices approve 482913 --no-role    # in the account, with nothing allowed on this machine
```

A machine with no screen joins with an enrolment key made on a machine of the log (`localixd devices enroll-key --label vps`, then `localixd login --enroll-key lxe_…` on the new one).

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
