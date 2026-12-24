# Security and privacy

Which devices may reach your machines, what each may do there, and what leaves a machine. Your agents run as you on the machine, so scope them as you would a shell.

## Device trust

A computer lets in the devices signed in to its own Localix Account, while its Remote Access is on. Nothing is typed or approved: the account service signs each device's token, the relay checks it, and the relay tells the computer that the device is of its account. What this rests on, plainly: the account service and the relay vouch for who is in your account. What a device and a computer say to each other stays sealed end to end, but a relay that lied could bring the computer a device that is not yours.

A computer that should not rest on that says `[relay] admission = "log"` in its `daemon.toml`. It then lets in only the devices of the account's trust log, a list of devices and their keys that the devices sign and the relay only stores. A new device joins only when you approve it on one already in the log, by the six-digit code it shows ([Connect another device](devices.md#approve-a-device)). `localixd devices` shows the devices a computer knows. A browser or phone that keeps the log refuses a relay that lists another key for a computer in it.

## Access grants

Each machine decides what each device may do there, in `~/.localixd/access.toml`: a profile (`owner`, `full`, `chat`, `approver`, `viewer`) narrowed by allow, ask and deny lists, folders and agents. A device sees only the sessions inside its folders and agents.

No profile grants a shell. A browser that wants a terminal asks, and the machine's owner answers Allow or Deny in a dialog; Allow is kept in `access.toml`. `localixd devices revoke <id>` takes a device's grant away, and its open connections close at once.

## Encryption

A device reaches a machine through the relay over a Noise handshake to that machine's key (the one the relay lists for it, or the one the trust log holds where the machine admits by the log), then sealed frames. The relay passes frames it cannot read, and a frame it changed, dropped or replayed breaks the stream. [How the relay works](relay.md) says what it can see.

## What listens on a machine

- localixd's socket, `~/.localixd/daemon.sock`, for your own programs.
- While the relay is on, `127.0.0.1:7787` for pages on this computer. Nothing passes there before a device's handshake proves it.
- A TCP port, or the network door for devices on your own network, only when you set one in `daemon.toml`.
- An MCP bridge on a loopback port, at an address holding a random secret, for the window tool of each chat.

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

Each device keeps its layout, drafts and settings in its own storage. On Android, account tokens are sealed by a key of the Android Keystore, and agent keys are kept by the app outside the page's storage. On a machine, localixd's keys are files readable only by you.

## Removing a device

Turning Remote Access off on a computer ends every connection from other devices at once. `localixd devices revoke <id>` takes away one device's grant on one machine, and it stays out until you allow it again. Where a trust log is used, `localixd devices remove <id>` takes a device out of it, and every machine of the log closes its connections.
