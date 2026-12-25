# Devices and access

Every connection to the daemon is a device, and every request is checked against that device's
grant (S1 in `AGENTS.md`). This page is the person's side: how a connection is a device, what
`access.toml` grants, and the commands that pair, change and revoke devices. A client's side, with
every capability, the profiles and the refusal codes, is in
[protocol.md](protocol.md#devices-and-grants).

## Which device a connection is

There is one wire, ACP over WebSocket, one text frame per message. A client differs from another
only by the device its credential names and what `access.toml` grants that device:

- the Unix socket (`daemon.sock`, 0600) is the device `local`, or `browser` when the address asks
  for it (`?device=browser`): this machine's browser, which the daemon runs for Localix Code for
  Chrome, kept to its chats' folder `~/.localix/chrome` while `access.toml` does not list it
  ([protocol.md](protocol.md#a-browser-on-this-machine));
- the TCP port, when `serve --listen` or `daemon.toml` sets one (`[listen] tcp = "127.0.0.1:7787"`,
  `allowed_origins`), takes `Authorization: Bearer <token>` (a token of `devices add --token`, or
  the owner's `token`) or a browser's `?ticket=`, traded for its token by `POST /ticket`
  ([protocol.md](protocol.md#the-tcp-port));
- a stream through the relay is the device of the other end's own key: a device let in by account,
  `acct-<8 hex of its key's SHA-256>` ([trust.md](trust.md#by-account)); a browser or a phone
  paired by a code, `web-<8 hex of its key's SHA-256>` ([link.md](link.md)); a machine of the
  account's trust log, its device id there ([below](#by-the-log)).

`localixd acp` on stdio is `local` too.

## `access.toml`

`access.toml` gives each device a profile (`owner`, `full`, `work`, `chat`, `approver`, `viewer`,
or one of the person's own), allow, ask and deny lists over it (deny over ask over allow), and the
folders and harnesses that narrow it; the person's shell (`terminals.shell`), in no profile, is
asked of a manager for any device with a role unless its lines allow or deny it; `local` unlisted may do everything, a shell in a terminal too (only
the person's own programs reach its socket), and a `devices` command that changes it lists it as
the owner with `terminals.shell` allowed, so it keeps what it had. A device sees only the
sessions, updates and questions inside its folders and harnesses.

The file is read on every call and watched: a new connection, on any path (the socket, the TCP
port, `/v1/local`, a stream the relay carries), is decided by the files as they are when it
comes, so once `localixd devices revoke` returns the device's next connection is refused; a
device revoked or narrowed out loses its open connections at once, and a connection that advertised the extension hears its new grant
(`_ai.localix/access/changed`). What it still had waiting to be written, made, moved or copied in
a folder is not. A device let in
until a day (`expires`, `devices set --expires`) is let in through that day in UTC, and loses its
open connections as it ends, as if revoked. The keys, with an example, are in
[protocol.md](protocol.md#devices-and-grants).

An `ask` is put to the other connected devices allowed `devices.manage`, and the first answer
holds: once, for the session (the rest of that connection), always or no. "Always" holds on that
connection at once and is written into `access.toml` by the daemon, the capability put on the
device's `allow` list (a device of the account not listed yet gets its line, starting from what
it may do), so the device is not asked again; a person changes or takes it back there, or with
`localixd devices`. A capability put back to `ask` is asked about at the device's next use of it,
on the connections it has open too.

## Commands

```sh
localixd devices add                 # a code for one more device: ten minutes, profile chat
localixd devices add <name> --token  # a program on the TCP port: its token, shown once
localixd devices list                # id, name, profile, expiry, a browser's key fingerprint
localixd devices show <id>           # one device and its grant
localixd devices set <id> ...        # change its name, profile, folders, agents or expiry
localixd devices allow|ask|deny <id> <capability>   # also a device of the account not listed yet
localixd devices revoke <id>         # its tokens or key and its grant; its connections close
localixd devices log                 # access.log: connections, refusals, pairings, revokes
localixd devices                     # the account's trust log: its devices, requests, fingerprint
```

A code from `devices add` pairs a phone from anywhere: on the network door when it answers, else
through the relay by the code's nameplate ([link.md](link.md#pairing-from-anywhere)).

The last device of the `owner` profile but `local` cannot be revoked from a browser, so no
browser locks the others out.

A paired browser or program revoked loses its key or token and its line: it pairs again with a new
invite. A device of your account (below) holds neither here, and unlisted it would get what the
account's devices get, so its line stays with the word `revoked` in place of a profile, its name
kept and nothing else:

```toml access
[devices.34750f98bd59fcfc946da45aaabe933b]
name = "desk"
profile = "revoked"
```

It then gets nothing on this machine, its connections refused as a revoked device's, whatever
`[defaults] account_profile` says, and `devices list` shows it `revoked`. `revoked` is no profile:
nothing grants it, not even a `[profiles.revoked]` of the file, and no invite or `devices set`
names it. The device comes back only by the machine's owner: `localixd devices set <id> --profile
<name>` (or `_ai.localix/devices/set` from a client), or, where `[defaults] account_profile` gives
the account's devices a profile, `localixd devices allow <id> <capability>`, which starts from it. A name, folders, `ask` or `deny` changed meanwhile keep it revoked, and what
they narrowed stays narrowed once it is allowed again; so does an ask of it answered "always"
after the revoke, which the person did not mean as letting it back in.

A device let in by account (`acct-…`, [trust.md](trust.md#by-account)) keeps such a line too, but
the line refuses its key alone. While the device is signed in to your account it can come back with
a new key, as a new device: to keep a lost one out, sign it out of the account as well.

A code a device made for another one ends with it: revoked, or lowered out of managing devices, its
codes not used yet pair nobody.

Changes made at the same moment, by the daemon or by `localixd devices`, are made one after the
other, so none is lost under another. An edit of `access.toml` in an editor does not wait for them.

## Another machine of yours

A machine signed in to your Localix Account with remote access on links to the relay while `serve`
runs ([link.md](link.md#the-machines-side)). By default it lets in every device of the account
([trust.md](trust.md#by-account)), so nothing is approved:

```sh
localixd login                             # on each machine: the same account
localixd remote on                         # on the machine to reach
localixd machines                          # either machine: the account's machines online
localixd acp --machine <device>            # ACP to one, end to end encrypted
```

### By the log

A machine with `[relay] admission = "log"` in `daemon.toml` goes by the account's trust log instead,
which the account's devices sign and the relay only stores ([trust.md](trust.md)). The first such
machine to sign in starts the log; every other joins it once. The request and its answer travel on
the link to the relay, so remote access is on, and `serve` running, on both machines:

```sh
localixd remote on                         # on both, before the new one signs in
localixd login                             # on the new machine: it asks to join and shows a code
localixd devices requests                  # on a machine of the log: the request and its state
localixd devices approve 482913            # the code it shows: it may do everything here
```

A machine with no screen joins with a key made on a machine of the log instead, used once:
`localixd devices enroll-key --label vps` there, `localixd login --enroll-key lxe_…` (or
`LOCALIXD_ENROLL_KEY`) on it. `localixd devices remove <id>` takes a machine out of the log on
every machine at once: its connections close, and the relay cuts its own. Every enrolment key not
used yet is cancelled with it, yours included: make another for a machine still to join. Its role
goes too: each machine takes its line out of `access.toml` (one that says `revoked` stays), and let
in again it is given its role, folders and agents anew.

What a machine of the log may do on this one is this machine's word, in `access.toml`: nothing
until this machine gives it a role. A machine never lists its own device of the log: it never
connects to itself, and `local` stands for the person at it. It connects, and every call that needs a capability is
refused `no-role`, so a client says it is not allowed here yet. A role is the device's line in
the file, written by the person, by `localixd devices approve <code>` (`owner` with a terminal
allowed, unless it names another with `--profile <name>`, or none with `--no-role`), by a client that manages devices when
it approves the device (`_ai.localix/trust/approve`'s `grant`, none when it names none) or later
(`_ai.localix/devices/set`), or here:

```sh
localixd devices set 34750f98bd59fcfc946da45aaabe933b --profile work --folders ~/code
```

`[defaults] account_profile` gives every device of the log the file does not list one profile at
once:

```toml access
[defaults]
account_profile = "chat"

[devices.34750f98bd59fcfc946da45aaabe933b]
name = "desk"
profile = "viewer"
```

## Roles

A role is a profile and the folders and harnesses that narrow it; `work` is the one made for a
device of yours: sessions, files and git in its folders, its usage, and nothing that administers
the machine, signs an agent in, runs a local program or opens a shell unasked. `devices list`
shows every device of the account's log, one with no role as `-` (over the protocol
`profile: null`), with its shell (`ask`, `allow` or `deny`). A change takes effect on the device's
open connections at once: what it may no longer do is refused, a terminal it may no longer reach
stops showing to it, and its connections and every manager hear of it.

From a client, `_ai.localix/devices/set` changes one device's role, shell, folders, harnesses or
name ([protocol.md](protocol.md#_ailocalixdevicesset)); `folders: null` and `harnesses: null` put
it back on every one. It never changes `local`, never leaves the machine without a device but
`local` that manages devices (the last one stays, as with a revoke), and changes the caller's own
device out of managing devices only with `self: true`. A device never allows its own shell: the
ask is there for a second party's yes, so `shell: "allow"` for the caller's own device is refused
and another device that manages devices, or `local`, sets it; tightening its own (`deny`) is its
own to do.

A device that only views opens no shell. Giving a device `viewer`, by `devices/set`, approval's
`grant` or `localixd devices set --profile viewer`, puts `terminals.shell` on its deny list and
forgets a remembered allow; a shell it had open closes as the change lands, as any shell does
whose opener's device is refused it from then on.

Before this version a device of the account the file did not list had the `owner` profile. The
first start of this version keeps that for each device of the log `access.log` saw connect: it
writes its line, `profile = "owner"`, once, and leaves `access.roles-migrated` in the daemon's
folder so it never runs again. A machine whose `[defaults] account_profile` is set, or which no
device of the account reached, writes nothing.

The relay lists only the machines of the account's log and joins only devices of one account, and
a stream is encrypted to the Noise key the log holds, so the relay cannot send it to another
machine unseen, nor slip a machine into the log: every entry is signed by a device already in it.
