# How the relay works

The relay joins your devices to your machines when they are not on the same computer. It passes encrypted frames between them and keeps your account's trust log. The hosted relay runs at code.localix.ai.

## The connection

```text
device ── wss ── relay ── wss, dialled by the machine ── localixd
   └──────── Noise handshake, then sealed frames, end to end ────────┘
```

While a machine is signed in to your Localix Account, its localixd dials out to the relay and keeps the connection open, so the machine needs no open port. Another device of the same account asks the relay for that machine, and the relay joins the two. The device and the machine then run a Noise handshake to the key the trust log holds for the machine, and every frame after it is sealed.

localixd's relay address is `https://code.localix.ai/relay` unless `daemon.toml` names another:

```toml
[relay]
url = "https://code.localix.ai/relay"
enabled = true
```

`enabled = false` keeps localixd from linking at all. `localixd link --status` says whether the link is up and its last error.

## What the relay can see

- Your account, the id of each device that connects, when it does and its address.
- Each machine's name, host name, version and public key.
- When each stream opens and closes, and why.
- The size and timing of every frame.
- The trust log: your devices, their public keys and names, signed by your devices.

It cannot read a message or learn a device's private key, and a frame it changes, drops, repeats or reorders breaks the stream. It cannot add a device to your log, since only your devices can sign an entry. It can always refuse to carry a stream.

## When the relay is not needed

A browser on the same computer as localixd, signed in and approved, connects to it on the loopback port with the same handshake, and no frame passes through the relay. The Mac app, VS Code and Chrome reach their own computer's localixd directly.

## Running your own relay

This is developer documentation. The relay's source is in `server/` of the repository, with its wire contract in [server/docs/RELAY.md](https://github.com/localixai/localix-code/blob/main/server/docs/RELAY.md). A working installation also needs an account service that issues tokens for it, registered clients and TLS, and every client set to its address. A supported guide for running one will come once that has been reproduced on a clean machine.
