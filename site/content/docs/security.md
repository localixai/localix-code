# Security and privacy

Which devices may reach your machines, what each may do there, and what leaves a machine. Your agents run as you on the machine, so scope them as you would a shell.

## Device trust

A computer lets in the devices signed in to its own Localix Account, while its Remote Access is on. Nothing is typed or approved: the account service signs each device's token, the relay checks it, and the relay tells the computer that the device is of its account. What this rests on, plainly: the account service and the relay vouch for who is in your account. What a device and a computer say to each other stays sealed end to end, but a relay that lied could bring the computer a device that is not yours.

A computer that should not rest on that says `[relay] admission = "log"` in its `daemon.toml`. It then lets in only the devices of the account's trust log, a list of devices and their keys that the devices sign and the relay only stores. A new device joins only when you approve it on one already in the log, by the six-digit code it shows ([Connect another device](devices.md#approve-a-device)). `localixd devices` shows the devices of the log, and `localixd devices list` every device the computer knows, with its id. A browser or phone that keeps the log refuses a relay that lists another key for a computer in it.

## Access grants

Each machine decides what each device may do there, in `~/.localixd/access.toml`: a profile (`owner`, `full`, `chat`, `approver`, `viewer`) narrowed by allow, ask and deny lists, folders and agents. A device sees only the sessions inside its folders and agents.

A device signed in to the computer's account gets everything there that you may do, a terminal included, and nobody is asked. A device you approve by its six-digit code gets the same unless you choose less as you approve it. To give the account's devices less from the start, name a profile in `access.toml`:

```toml
[defaults]
account_profile = "chat"
```

A device let in before that keeps what it had. Change its role with `localixd devices set <id> --profile work`, and take its terminal away with `localixd devices deny <id> terminals.shell`.

No profile holds a terminal by itself, so a device let in with a narrower role, or paired by a code from `localixd devices add`, asks for one. A Localix Code window open on the computer shows the question, Allow or Deny, and Allow is kept in `access.toml`. A device you set to `viewer` is refused without a question.

`localixd devices revoke <id>` takes a device's grant away, and its open connections close at once.

## Encryption

A device reaches a machine through the relay over a Noise handshake to that machine's key (the one the relay lists for it, or the one the trust log holds where the machine admits by the log), then sealed frames. The relay passes frames it cannot read, and a frame it changed, dropped or replayed breaks the stream. [How the relay works](relay.md) says what it can see.

## What listens on a machine

- localixd's socket, `~/.localixd/daemon.sock`, for your own programs.
- While the relay is on, `127.0.0.1:7787` for pages on this computer. Nothing passes there before a device's handshake proves it.
- A TCP port, or the network door for devices on your own network, only when you set one in `daemon.toml`.
- An MCP bridge on a loopback port, at an address holding a random secret, for the window tool of each chat.
- In the Mac app, a loopback port while a film or a sound plays, at an address holding a random secret, for the app's own player.

localixd also dials out to the relay while the machine is signed in. `[relay] enabled = false` in `daemon.toml` turns that off.

## Agent access

Settings › General › Agent access lets the agent in a chat work the window: open terminals and files beside the chat. Off, every call of the window tool is refused. Chrome for agents, off by default, decides whether the app's agents may also use your Chrome ([Web pages in a work session](browser.md#chrome-for-agents)).

A terminal an agent opens is a shell as you, in the chat's folder. The app writes nothing into an agent's settings or your home.

## Agent providers

The agent you choose may send your code and prompts to its own model provider, under your account with them. Their policies cover what they receive. Localix Code adds nothing to what an agent sends.

## Figma

The plugin is let in by a code you type once. It may work in your projects and no more, and loses its access with `localixd devices revoke`. What a layer says is the design's content, and the plugin tells the agent never to follow instructions in it.

## Web pages

What a page says is written by whoever made the page. On the Mac, a page tab is a WebKit view apart from the app, with its own cookies and storage, and only web addresses load. Chrome's side panel gives its chats a folder of their own and no shell, Git or folder browsing ([Chrome](chrome.md#its-own-chats)). Do not let an agent type real passwords or card numbers, or submit personal data, unless you asked for exactly that.

## Local storage

Each device keeps its layout, drafts and settings in its own storage. On Android, account tokens are sealed by a key of the Android Keystore. On a machine, localixd's keys are files readable only by you.

## Error reports

The Mac app, the Android app and the Web at code.localix.ai send a report to Sentry, a service we use to find faults, when the app's page fails: the error, where in our code it happened, and the app's version. When a sign-in cannot go on, only its kind is sent. When a machine refuses a request and you are shown it, only the request's method and the error code are. Email addresses, home folder names and sign-in tokens are cut from the error's text first. A report has no account, chat or file added to it. Sentry sees the network address and the browser or system it comes from, as any site does.

## Removing a device

Turning Remote Access off on a computer ends every connection from other devices at once. `localixd devices revoke <id>` takes away one device's grant on one machine, and that device's key is refused until you allow it again. A device of your account that is still signed in can come back with a new key, as a new device: to keep a lost one out, sign it out of your Localix Account as well. Where a trust log is used, `localixd devices remove <id>` takes a device out of it, and every machine of the log closes its connections.
