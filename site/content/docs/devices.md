# Connect another device

Your projects stay on the computer that runs them, and your other devices connect to that computer to see the same work. This page covers signing in, Remote Access, choosing a computer, removing one, and approval by code for a computer set up to ask for it.

## What works today

A device on the same computer connects to it directly: the Mac app, VS Code, Chrome, Obsidian and Figma talk to the Localix Code engine on their own computer (localixd).

Reaching a computer from a different device goes through your Localix Account and the relay at code.localix.ai. Sign in to the same account on both and turn on Remote Access on the computer. The device then lists the computer and connects to it, with no code and nothing to approve. The Web at https://code.localix.ai and the Android app sign in first. The Mac app asks at its first start, and Continue Without an Account opens it on this Mac alone. VS Code keeps the account in its Settings.

## Sign in

Your Localix Account is the one sign-in of every Localix product, at id.localix.ai, through GitHub or Google. On a computer without the app, localixd holds the sign-in itself:

```sh
localixd login
```

The Mac app and the Android app open on the ways to sign in, Continue with GitHub or Continue with Google (or Continue Without an Account), and finish in your browser; the Mac's localixd then signs in to the same account by itself, and Settings › Localix Account shows where it stands. A browser opens https://code.localix.ai on the ways to sign in, Continue with GitHub or Continue with Google, and the window comes after. Localix Code's session service keeps the sign-in in a cookie of code.localix.ai, so every tab of that browser shares it and a reload keeps it. Sign Out in Settings › Localix Account ends it.

## Remote Access

Remote Access is a switch on the computer itself. While it is on, every device signed in to the same account can reach the computer; while it is off, none can, and the computer stays in the account's list and says it is off. It starts off on a new install. A computer that was already linked before the update to Localix Code 0.14.0 keeps it on.

- In the Mac app: Settings › Computers › your Mac, or Remote Access in the model picker. Open on Your Phone… shows the address to open on the other device, and its QR code.
- In VS Code: Settings › Computers › this computer, or Remote Access in the model picker.
- In a terminal: `localixd remote on`, `localixd remote off`, `localixd remote status`.

Only the computer can turn it on. A device that reached it from somewhere else sees the state and where to change it.

A device let in this way may do everything on the computer that you may, a terminal included ([Security and privacy](security.md#device-trust) says what that rests on). To narrow what the account's devices get, name a profile in `~/.localixd/access.toml`: `[defaults] account_profile = "chat"`. It holds for devices let in after that; [Access grants](security.md#access-grants) says how to change one that is in already.

## Choose a computer

The crumbs at the top of the window name the computer, the project and the chat. The computer's step is a menu of the account's computers, and Settings › Computers lists each with its state in words: connected, Remote Access off, offline with when it was last seen, or in need of an update. Choosing one opens it in the same window. A computer that comes back is noticed while the window is in front, with no reload.

An account with no computer yet shows Add Your Computer: the Mac app, and under Without the App the one line for a server.

## Reopen a session

A work session belongs to a project on one computer. Open that computer and that project, and its sessions, terminals and board are there as localixd keeps them. What each device keeps for itself is in [How devices sync](sync.md).

## Remove a computer

Settings › Computers › the computer › Remove from Account… takes a computer that is not connected off the account's list. One that is connected is turned off first: Remote Access off there. A computer still signed in shows again the next time its app starts; sign it out there (Sign Out in the app, or `localixd logout`) to keep it off the list.

## Approve a device

A computer can be set to let in only the devices you approved, each by a six-digit code, instead of every device of the account. Say so in its `daemon.toml`:

```toml
[relay]
admission = "log"
```

Such a computer joins the account's trust log, the signed list of devices that may reach each other. Every later device asks to join and shows a six-digit code: a browser in a dialog over its window, Allow This Browser, and a computer in its terminal. You approve it on a device that is already in the log.

A Localix Code window open on a computer of the log asks you in a dialog that names the new device, Add … to Your Account? Type the code the new device shows and choose what it may do on that computer:

- View: read chats, files and usage without making changes.
- Work: chat with agents, approve their actions, edit files and make Git changes.
- Manage: everything in Work, plus a terminal, devices, agent sign-ins, the computer's account and updates.

Without a window, approve it in a terminal on a computer of the log:

```sh
localixd devices requests                    # the requests waiting, each with its code
localixd devices approve 482913              # the code the new device shows; it may do everything here
localixd devices approve 482913 --profile work     # Work instead; viewer is View
localixd devices approve 482913 --no-role    # in the account, with nothing allowed on this machine
```

A computer with no screen joins with an enrolment key made on a computer of the log (`localixd devices enroll-key --label vps`, then `localixd login --enroll-key lxe_…` on the new one).

### Remove a device

```sh
localixd devices remove <id>       # out of the trust log: every machine closes its connections
localixd devices revoke <id>       # this machine's grant only: its connections here close
```

`localixd devices list` shows the devices this computer knows, with each one's id. A device removed from the log loses its connections at once. `revoke` works on a computer that admits by account too: the device's key is refused there until you allow it again. A device still signed in to your account can come back with a new key, as a new device: to keep a lost one out, sign it out of your Localix Account as well.

### Recover

If a device stops seeing the others, `localixd devices trust-reset` forgets the log kept on that computer and reads it again from the relay, and `localixd devices join` asks to join again. A sign-in that could not reach the relay stays standing, and `localixd devices join` asks once the relay answers.
