# The link protocol

Another device of a person reaches their machine through the Localix relay. While the machine is
signed in to a Localix Account ([account.md](account.md)), localixd dials out to the relay and
keeps a WebSocket open to it; the relay carries each stream another device of the same account
opens to the machine as binary frames it cannot read. Which devices are the account's is the relay's
word by default ([by account](#admission-by-account-or-by-the-log)); a machine set to go by the log
takes it from the account's trust log ([trust.md](trust.md)), which the devices sign and the relay
only stores. The relay protocol is `localix-relay/1`;
what follows is enough to write a relay, or the side of a device that opens a stream.

```text
device ---- wss, admitted ---- relay ---- wss, dialled by the machine, admitted ---- localixd
   |                                                                                    |
   +------------- Noise handshake, then sealed ACP frames, end to end -----------------+
```

The relay sees which devices of which account connect and how many bytes pass. It never holds a
key that opens a frame.

## Commands

```sh
localixd login                    # sign in to your Localix Account
localixd remote on                # remote access on: the machine links while it is signed in
localixd remote off               # remote access off: the relay is told, the link closes
localixd remote status            # whether it is on, and what the link is doing
localixd link --status            # the relay, up or down since when, the last error
localixd identity                 # this machine's key fingerprint and device id
localixd machines [--json]        # the account's other machines online
localixd devices                  # the account's trust log: its devices, requests, fingerprint
localixd acp --machine <device>   # ACP to that machine, end to end encrypted
localixd logout                   # sign out: the link closes
```

A running `serve` links as soon as the machine is signed in with remote access on
([below](#remote-access)), and closes the link when it signs out or remote access is turned off.
With the relay off (`[relay] enabled = false`) it never links:

```toml daemon
[relay]
url = "https://code.localix.ai/relay"
enabled = true
admission = "account"
```

`url` is the relay's address: an origin, `https://` (or `wss://`), or `http://` (`ws://`) to this
machine only, for a test's relay, and a path under it or none (segments of lower-case letters,
digits, `-`, `.`, `_` and `~`; a last `/` is dropped). It is `https://code.localix.ai/relay`
unless `daemon.toml` names another.
The link's credential is the account's own, so nothing of the link is written to `daemon.toml`.
`admission` is how the machine lets the account's devices in
([below](#admission-by-account-or-by-the-log)): `account`, the default, or `log`.

### Remote access

Remote access is a switch on the machine itself, kept in `remote.json` in the daemon's folder.
The first `serve` of this version with no `remote.json` writes it: on for a machine that was
reachable before (signed in, with an earlier `serve`'s `link.status.json`), so an upgrade that
comes before the app with the switch leaves no computer out of reach; off for any other, so a
fresh install, which signs in after its first start, stays off until the person turns it on, as
does a sign-in after. Said once in the log (`remote.first_start`); later starts read the file.
It is turned on and off by `localixd remote on`, or a client on this machine
(`_ai.localix/remote/set`, from the socket or the embedded bridge; a device that came through the
relay is refused, since turning it off would end its own way in). Off, a signed-in machine holds
no link and everything on the machine works as before. Turning it off tells the relay first,
`PUT /v1/machines/self` with `{"remote":false}` and the account's bearer token, then closes the
link; turning it on tells the relay `{"remote":true}`, then dials (a `404`, no row yet, is
nothing: the hello makes one). A sign-out takes the machine's row away first,
`DELETE /v1/machines/self`, while the token still holds. A machine signed in with remote access
off says `{"remote":false}` once as `serve` starts and once when a sign-in is taken up (a renewed
token is the same sign-in), by the same call and with no link dialled: a row an older daemon left
on, which never links again to correct it, reads off. A `404` is nothing to correct; a failure is
logged and not retried on a period. So the account's other devices list a
machine whose remote access is off, or which is offline, as such rather than losing it. Where the
switch and the link stand rides on the sign-in's snapshot (`remote`: `on`, `off`; `link`:
`connected`, `connecting`, `offline`; [protocol.md](protocol.md)). `localixd remote on` with no
`serve` writes the file, and a `serve` that runs or starts follows it.

### Admission by account or by the log

By account (`admission = "account"`, the default), a machine lets in every device whose token is
of its own account: the relay vouches for the account of each end, since it admitted both tokens,
and lets such a device reach the machine whether or not the account's trust log holds either. The
machine neither writes the log's first entry nor asks to join it, and a log the account has from
before is left alone. A device the relay brings is made a device of the machine at its first
stream, `acct-<8 hex of its key's SHA-256>`, its key kept like a paired browser's, with the
role `owner` and `terminals.shell` named on its line, or `[defaults] account_profile` when the
person named one ([trust.md](trust.md#by-account)). Only a stream the relay says is a member's
lets a new key in so ([below](#whose-a-stream-is)): a guest with no token of the account, and
every stream behind a relay that does not say, still needs a device let in before or an invite.
The stream is still sealed end to end
between the device and the machine (Noise, as below), to the machine's static key the relay
lists. What is given up, plainly: a relay that lied could attach a device of its own. Binding the
device's account inside the handshake is a later hardening. How a machine admits is the relay's
word too, so a page that keeps a checked copy of the account's trust log holds the list to it: a
machine that log holds is never opened to another key, whichever admission its row names.

By the log (`admission = "log"`), the account's machines trust each other by its trust log: a machine that joined it (approved by
a six-digit code on a device of the log, or with an enrolment key, [trust.md](trust.md)) is
reached with `localixd acp --machine <device>` (or a client of the other machine's socket at
`/acp?machine=<device>`), end to end encrypted to the Noise key the log holds for it, with the
grant `access.toml` gives the account's devices ([devices.md](devices.md#another-machine-of-yours)).
A browser pairs with one machine by a code instead ([below](#pairing-codes)) and is a device of
its own there, `web-<8 hex of its key's SHA-256>`.

## Keys

A machine holds two keys, made by the first `serve` and kept 0600 in its folder:

- `device.key`, Ed25519: the device's proof of itself to the relay. Its id is the first 16 bytes
  of the SHA-256 of its public key, as 32 lower-case hex characters.
- `identity.key`, X25519: the Noise static key; the trust log holds it for the account's other
  machines, and a paired browser pins it.

`localixd identity` shows the X25519 key's fingerprint and the device id.

## The parts

| Part                         | Who opens it                     | Carries                                                       |
| ---------------------------- | -------------------------------- | ------------------------------------------------------------- |
| `GET /v1/link`               | the machine, while signed in     | one WebSocket kept open: the hello, then the relay's frames   |
| `GET /v1/stream/<id>`        | the machine, when asked          | one device's stream: binary frames, end to end encrypted      |
| `GET /v1/stream/spare`       | the machine, ahead of need       | a stream dialled before a device asks, taken by the next one  |
| `GET /v1/connect/<device>`   | another device of the account    | its stream to that machine: binary frames, end to end         |
| `GET /v1/machines`           | another device of the account    | plain HTTPS: the account's machines online                    |
| `GET`, `POST /v1/log`        | any device of the account        | plain HTTPS: the account's trust log, read and grown          |
| `POST /v1/ticket`            | a page (a browser)               | plain HTTPS: a ticket for one socket ([below](#a-browser))    |
| `GET /v1/enroll`             | a page, with a ticket            | its own enrolment in the trust log, nothing else              |
| `GET /v1/pair/<nameplate>`   | a device with a pairing code     | its pairing stream to the machine holding that invite        |
| `GET /v1/reach/<device>`     | a device paired with a machine   | its stream to that machine, admitted by the handshake alone  |

Each path is under the relay's address (`https://code.localix.ai/relay/v1/link`), `wss://`
for a WebSocket. TLS, for the relay and every
HTTPS request, trusts the system's store only (Security.framework on macOS, the system's bundle
on Linux), so a relay behind a private CA the machine trusts works.

## Admission

Every WebSocket to the relay is admitted the same way.

1. The upgrade asks the subprotocol `localix-relay.v2` (`Sec-WebSocket-Protocol`); a relay that
   does not speak it answers 426.
2. It carries `Authorization: Bearer <token>`: an access token of the account's issuer whose
   `aud` is the relay's address and whose `client_id` is `localixd`, not expired. Any other is 401.
   The daemon gets this token by a refresh of its sign-in that names the relay as its `resource`
   (RFC 8707), renews it a minute before it ends, and drops it at a sign-out.
3. The relay's first frame is a challenge, 32 random bytes:

```json link challenge
{ "challenge": "AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI" }
```

The device answers with its Ed25519 key and a signature, each base64url without padding:

```json link proof
{
  "proof": {
    "key": "iojj3XQJ8ZX9UtstPLpdcspnCb8dlBIb83SIAbQPb1w",
    "sig": "e0ubdEEARTmE0LyU6D-AnQHDnFxoDUvdp4V0K9X2JXJG5visiNmN5WlIXO3cFFlwzvIRU3jSulAesLWrUEjSBg"
  }
}
```

The signature is over `localix-relay/1 proof`, a zero byte, the address's length as two bytes
big-endian, the address (`https://code.localix.ai/relay`, as `[relay] url` names it, with no
last `/`),
the challenge, and the SHA-256 of the bearer token. It ties the proof to that relay and that
token: a token taken elsewhere is no use without the key, and a proof is no use on another relay.
The relay verifies it by RFC 8032's strict rule; a wrong one, or none within 10 seconds, closes
`4403 proof`. The connection's account is the token's `sub`, its device the key's id. The two
frames above are the interop vector `proof`
([below](#the-interop-vectors-are-the-contract)): the key of the seed of 32 `0x01` bytes proving
itself to `https://relay.example` under the challenge of 32 `0x02` bytes and the token `t.e.st`.

```json interop /proof/device
"34750f98bd59fcfc946da45aaabe933b"
```

## The machine's side

A running `serve` dials `/v1/link` while the machine is signed in, remote access is on
([below](#remote-access)) and the relay is on, and closes it at a sign-out or when remote access
is turned off, with every stream it carries (`1000`); a sign-in, or remote access turned on,
starts it again, with no restart. Once admitted, the machine says what it is, in at most 8 KiB:

```json link hello
{
  "hello": {
    "name": "ana-laptop",
    "hostname": "ana-laptop.local",
    "version": "0.11.0",
    "noise": "L-V9o0fNYkMVKNqsX7spBzD_9oSvxM_C7ZCZX1jLO3Q",
    "admission": "account",
    "platform": "macos"
  }
}
```

`name` is what the person calls the machine, `hostname` its network name, `version` the daemon's
and `noise` its X25519 public key, base64url; the name and host name are cut to 255 characters
and the version to 64. `admission` says how the machine lets the account's devices in
([below](#admission-by-account-or-by-the-log)): `account` (the default) or `log`; a hello without
it, from a machine before 0.11.0, is `log`. `platform` is `macos`, `linux`, `windows` or
`android`, absent on any other system. The relay lists them to the account's other devices. A device
has one link: a newer link of the same device replaces the older, which closes `4409 replaced`.
A machine whose link was replaced does not dial again: `link --status` says `replaced`, and the
machine links again at its next `serve` or sign-in.

On the link the relay sends text frames, at most 64 KiB each; the machine sends nothing after its
hello. A device opened a stream to this machine:

```json link open
{ "open": "s7Hq2LmX9pRt4vWz" }
```

The id is 8 to 128 characters of `A-Z a-z 0-9 _ -`, since it becomes a path segment, and never
`spare`. The relay restarts, and asks the machine to dial again after a wait it spreads across
machines, then closes `1012`:

```json link restarting
{ "restarting": { "inMs": 4000 } }
```

The device's bytes are held back a while (said once; the machine logs it and does nothing else):

```json link throttled
{ "throttled": { "retryAfterMs": 2000 } }
```

Frames about the account's trust log and its enrolments come on the link too
([below](#the-trust-log)). Anything else on the link is ignored. A link closed `4403`, `4410`,
`4429 limited` or `1013` is down with that reason in `link --status`, and dialled again on the
backoff below. A token the relay refuses (a `401` at the dial, a `4401` close) is never dialled
again: the machine asks the account for a fresh one at once, whatever the token's own end said
(a machine asleep past it), and dials when it comes; a fresh token refused as well waits for the
next the account's own refresh brings. A refresh the account server refuses ends the sign-in
(`needsLogin`, `refreshRefused`) and the link with it. Nothing is tried again on a period.

### Liveness

The machine sends nothing on its own. The relay pings every 15 seconds; the machine answers every
ping with a pong and counts any frame, ping or pong as heard. After 60 seconds with nothing heard
it calls the link down, so a machine that slept or a connection that died without a FIN is found
within a minute; a FIN with no close frame is found at once.

After a drop the machine dials again with a backoff that doubles from 1 s to 30 s, each wait taken
at random from its second half, so machines cut off together come back spread out; after a
restart it waits what the relay said. A dial not answered in 10 seconds is given up and counted as
a drop. `localixd link --status` says whether the link is up, since when, and the last error
(`link.status.json`, which never holds a token).

## Streams and the spare

When a device opens `/v1/connect/<device>` ([below](#connecting-to-a-machine)), the relay gives
it a stream of the machine one of two ways:

1. The spare. While the link is up the machine keeps one stream dialled ahead,
   `/v1/stream/spare`, admitted as every connection is. The relay holds one per machine and joins
   the next device to it. The machine takes the spare as a stream when its first frame arrives,
   then dials a new one.
2. On request. The relay sends `{"open": "<id>"}` on the link; the machine dials
   `/v1/stream/<id>`, admitted as the same device as its link (else `4404`), and the relay joins
   the two sockets.

A spare that ends unused, fails or is refused is not dialled again before the link's next up, so a
relay that does not do spares costs one dial per link. Streams outlive a drop of the link. Each
stream is one device's for its life; the relay passes binary frames both ways unchanged and in
order, and closes a stream that sends text with `1003`, as the daemon does, but for the one word
below.

### Whose a stream is

A client reaches a machine with a token of its account (`/v1/connect/<device>`, a page's ticket),
or as a guest with none (`/v1/reach/<device>`, `/v1/pair/<nameplate>`), and the relay gives both
the machine's stream alike. So a machine whose hello names an `admission` (any value: that is how
it says it reads this) is told, on each stream's own socket and before its first binary frame, one
text frame: `{"client":"member"}` when the client was admitted by a token or a ticket of the
machine's own account, `{"client":"guest"}` for one with none. It comes whichever way the stream
was made (the spare taken, or `open` and the dial of `/v1/stream/<id>`), in order with the bytes
after it.

The machine takes only that one text frame, of at most 256 bytes, before the first binary frame;
any other text closes the stream `1003` as before. Only exactly `{"client":"member"}` makes the
stream the account's, and only on a machine that admits by account does that let an unknown key in
([above](#admission-by-account-or-by-the-log)). A stream that says `guest`, says anything else,
or says nothing (its first frame binary: a relay from before the word) is taken as streams were
before admission by account: an unknown key is refused `4403 unknown_key` unless an invite lets
it in, so a guest who knows a machine's device id is not let in with a fresh key. A page's own
stream on the machine's port ([below](#the-same-stream-on-this-machine)) carries no word and lets
in only a device it knows. Behind a relay that says nothing, a machine that admits by account
lets nobody in by account, and its account state says so: `link` is `accountUnsupported` while the
link is up ([protocol.md](protocol.md), `localixd remote status`: "this relay does not connect
devices by account yet"). A machine that admits by the log reads the word and goes on as before.

## The trust log

The relay keeps one trust log per account ([trust.md](trust.md)) and serves it over plain HTTPS,
the bearer token alone, as `/v1/machines`. Ids and heads are lower-case hex, entries base64url.

`GET /v1/log?after=<seq>` answers the entries after `seq` (0 when `after` is left out), at most 256
a page, with `more` when others follow. Here `after=0`, while the log of the vectors' first chain
([trust.md](trust.md#vectors)) held its genesis alone:

```json link log-page
{
  "logId": "0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a",
  "seq": 1,
  "head": "7dd75034de97ce5ba3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c",
  "entries": [
    "bG9jYWxpeC10cnVzdC8xAAoKCgoKCgoKCgoKCgoKCgoAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAATR1D5i9Wfz8lG2kWqq-kzsAjIqI4910CfGV_VLbLTy6XXLKZwm_HZQSG_N0iAG0D29ce06Qm75__kTEZaIgA31gjuNYl9Me-XLwf3SJLLD3PxMAA21hYwAFbWFjb3NE7QslytCjUOe7EGkQc5L73Dw59Iw9sl03y5p_BTrnpopTOCc-Fe6DKqlaGabMZk4sWkOEG7T5hO-OZIFCeP4FOg1qXlR4HQHRIVfJzdXPsw7kF0hg1CWW1ThH3MLlM_F9HsKryPTp2FXKKE_mmgVMAs_Wdd2f9-oQch2mwZQIAA"
  ],
  "more": false
}
```

An account with no log answers `{"seq":0,"entries":[]}`. `POST /v1/log` takes one entry, here
that chain's second, B added by A:

```json link log-entry
{
  "entry": "bG9jYWxpeC10cnVzdC8xAAoKCgoKCgoKCgoKCgoKCgoAAAAAAAAAAn3XUDTel85bo-l8WvOfjjotc1r5ayuFVpOvBCnQSc0MAjR1D5i9Wfz8lG2kWqq-kzsAjIE5dw6ofRdfVqNUZsNMfszLjYqRtO43ol32D1uPybOUBSpQdzrI2Rdz8tyWYuEvDe_pFeQVuKHI4gpaPWqyuEMAA3ZwcwAFbGludXjNdoRfNDCihi_RtBrQa2VhDNwaCnxd9OFj_sOORApbyT3p5MXqSfTZJmbpaGMyyy_YBljLOdLjJFdsLiXVLecKFioGXnS4aTvaxHqxSDqWBZ2uSt_M-KdkhjxFHoLPMx8tGu7XjcThyyHWYlksUlKytFUwSgAweOtHTtw5PvP9BA"
}
```

and answers `201` with the place and head it reached, or `409` with them when the entry does not
follow the log's last (another device wrote first: build it again on that head and post it again):

```json link log-tip
{ "seq": 2, "head": "8e1af80c9c01ed93f6649ff46b44ba37094ed4929c1595d241ade9b8d98d6c70" }
```

An entry the log's rule refuses is `400` with the reason, one of `too_long`, `malformed`,
`trailing_bytes`, `unknown_kind`, `bad_text`, `other_log`, `not_next`, `log_full`, `no_genesis`,
`genesis_exists`, `unknown_signer`, `bad_signature`, `bad_pop`, `id_taken`, `key_consumed`,
`unknown_target`, `last_device`, `too_many_devices`, `too_many_keys`, `expired`:

```json link log-refused
{ "error": "bad_signature" }
```

An entry whose answer the machine never got, or that was answered `503`, may be in the log all the
same: posted again it is `409` then. While the relay's store is down it answers `503`, and closes links `1013`: the machine tries again
on its backoff. After every entry it takes, and right after a hello, the relay tells every link of
the account where the log stands (`seq` 0 and a head of 64 zeros while it has none); the machine
reads what it lacks:

```json link log
{ "log": { "seq": 1, "head": "7dd75034de97ce5ba3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c" } }
```

A device outside the log is linked but waiting: the relay lists it to no one, and `/v1/connect`
from it or to it closes `4403 untrusted`. The entry that adds it lets it in on the link it holds;
a `remove` closes every socket of the device removed, `4410 removed`. That code is promised to
the removed device alone: the other end of a stream it held may see an ordinary transport close.
A client holds no close code as its proof of trust; before it opens another stream it reads the
log it checked, and a machine no longer there is not reached again. The steps of an enrolment
([trust.md](trust.md#enrolment)) are text frames on the link, which the relay passes between the
new device and the devices of the log, with `from`, the sender's id, added:

```json link enroll
{ "enroll": { "cancel": { "rid": "CwsLCwsLCwsLCwsLCwsLCw", "reason": "denied" } } }
```

The machine renews its token for the relay a minute before it ends, and says the new one on the
link, which the relay checks as at admission and acknowledges with the token's end in unix
seconds; a token of another account, or one that does not hold, closes the link `4401 token`, and
a device whose last token ran out has every socket closed `4401 expired`:

```json link auth
{ "auth": "TOKEN" }
```

```json link auth-ok
{ "authOk": { "exp": 1767225600 } }
```

## Connecting to a machine

Another device of the account (a browser, or another machine's localixd) finds the machines with
`GET /v1/machines`, the bearer token alone, no proof: the account's machines online (every one
that admits by account; one that admits by the log only while the caller and it are in the
account's trust log), `since` in unix seconds.

```json link machines
[
  {
    "device": "34750f98bd59fcfc946da45aaabe933b",
    "name": "ana-laptop",
    "hostname": "ana-laptop.local",
    "version": "0.9.0",
    "noise": "L-V9o0fNYkMVKNqsX7spBzD_9oSvxM_C7ZCZX1jLO3Q",
    "since": 1796895000
  }
]
```

`localixd machines` (`_ai.localix/machines/list`, [protocol.md](protocol.md)) shows the machines
the list says are online, without the machine itself; by the log, only those of the trust log
this machine holds, with the key it holds. By account, `localixd acp --machine <device>` opens
to the key the list says and carries the client's `initialize` alone in message 1, as a browser
does.

It reaches one by `/v1/connect/<device>`, admitted as every connection is. The relay closes it
`4403 untrusted` when that machine admits by the log and the caller or it is outside the
caller's account's log, which says nothing of another account's machines, and `4404 offline`
when that machine holds no link.
Otherwise the socket is a stream of the machine, and carries binary frames only, starting with the
handshake's first byte ([below](#the-first-frame)).

`localixd acp --machine <device>`, or any client of the local socket at `/acp?machine=<device>`
([running.md](running.md)), is carried to that machine: `IK` to the Noise key the trust log holds
for it, with where this machine's log stands and the client's `initialize` in message 1
([below](#opening-ik)), then each line sealed into one frame and each frame opened into one line.
While answers come without a pause (a film read by slices) that machine is let as far ahead as the
link holds in a round trip, 256 KiB to 1 MiB, and back to 256 KiB after a second of quiet.
A machine not in the log, not online, or out of reach is told to the client as the answer to its
`initialize`, so it says why.

## A browser

A page is a device of the account like a machine (`browser` in its trust log, [trust.md](trust.md)),
with its own Ed25519 and X25519 keys, kept where its script cannot read them out. It never
holds a link: it reaches a machine and enrols, nothing more.

- Its token is the account issuer's for the client `localix-web`, with the relay's address as
  `aud`. The relay takes it for `GET /v1/machines`, `GET /v1/log` and `POST /v1/ticket`, and
  for nothing else: `/v1/link` and `/v1/stream/*` answer 401, `POST /v1/log` 403 (a page's
  entry is written by the device that approves it).
- A browser's WebSocket cannot carry `Authorization`, so a page's socket carries a ticket in
  its address instead. `POST /v1/ticket`, with the bearer, asks one for a purpose:

```json link ticket-ask
{ "purpose": "connect", "device": "34750f98bd59fcfc946da45aaabe933b" }
```

  or `{ "purpose": "enroll" }`, and is answered `{"ticket": "<base64url of 32 bytes>",
  "expires_in": 30}`. A machine the account's log does not hold is 403. The relay keeps only
  the ticket's SHA-256, with the account, the SHA-256 of the bearer, the purpose, the machine
  and the asking origin; it lives 30 seconds or to the token's end, whichever is first.
- The page opens `wss://…/v1/connect/<device>?ticket=…` or `wss://…/v1/enroll?ticket=…`
  with the subprotocol, as every socket. The relay takes the ticket out at once, whatever comes
  of it, so a ticket opens one socket: one unknown, used or past its life is 401, one for
  another purpose, machine or origin 403. Then the challenge and the proof are the
  [admission](#admission)'s, the signature over the SHA-256 of the bearer the ticket was issued
  for. Whether the page and the machine are in the log is read after the proof: a page removed
  in between is closed `4403 untrusted`.
- The relay answers a page's origin only if it serves it: a plain request, a preflight or an
  upgrade from another is 403, and an answer names the origin, never `*`. Tickets are not
  logged.

A page's stream to a machine is the same as another machine's: `IK` to the Noise key the log
holds, with its log's head and its `initialize` in message 1 ([below](#opening-ik)).

`/v1/enroll` carries the page's enrolment and nothing else ([trust.md](trust.md#enrolment)):
the page sends `req`, then `rev` once a device accepted, or `cancel`; the relay sends it `acc`,
`done` or `cancel`. A step that is not the page's, not for its own request, or out of turn, a
second request, a binary frame or any other frame closes the socket `4400 enroll`. A `rev` not
sent within a minute of the `acc`, or an enrolment not done within five (a person viewing the
requests or typing the code has all of them), is told `cancel timeout` on both sides; a `done`
or a `cancel` closes the socket `1000`. A page's socket that goes with its request in flight (a
reload, a closed tab) cancels nothing: the relay keeps the request, and the page that comes back
with the identical `req` on a new socket is sent `held` (where it stands and the milliseconds
left) and then the step it missed. A page ends its request by saying so, `cancel user`. A newer
such socket of the same page closes the older `4409 replaced`, and the pages of one account hold at
most 16 at once, one more closed `4429 limited`.

## The same stream on this machine

A page on the machine it opens needs no relay: the daemon's loopback TCP port takes the same
stream a relay would carry, opened by the page itself. Nothing else differs: the same device keys,
the same trust log, the same `IK` and sealed frames, the same grant.

- `GET /v1/local` on the TCP port is a WebSocket upgrade with the subprotocol `localix-relay.v2`,
  as every relay socket; without it, `426`. Its binary frames are a relay stream's after admission:
  the page's first is `0x01 || message 1` ([Opening: IK](#opening-ik)), then sealed frames, and it
  ends by the [close codes](#close-codes).
- No token, ticket or admission: the handshake is the admission. Message 1 opens only under this
  machine's own key, so a page that meant another machine is closed `4400 key_mismatch` at once
  and goes through the relay; the page's static key must be a device of the account's log (or a
  paired browser) with a grant here, as through the relay (`4403 unknown_key`, `4403 revoked`).
- Any origin may open it, since nothing passes before the handshake proves a device. The path is
  served on a loopback address and on the [network door](#the-network-door) only; a TCP port
  listened on beyond this machine does not serve it.
- Where: the port `[listen] tcp` sets, when it is a loopback address; with none set, `serve`
  listens on `127.0.0.1:7787` for this path alone while the relay is on (`[listen] local = false`
  turns it off), and every other path there is `404`. A port another program holds is logged
  once (`local.unbound`), and pages go through the relay.
- A page knows nothing in advance: opening a machine, it tries `ws://127.0.0.1:7787/v1/local`
  with a short deadline and the relay after it; the handshake alone says whether this machine is
  the one. A browser treats `127.0.0.1` as a secure address, so a page served over HTTPS may open
  it; Chrome may ask the person once to let the site reach this device.
- The access log says how a device came: `via local` here, `via relay` through the relay.

## The network door

A phone at home, or a device on a private network the person runs, reaches the machine directly on
the network door: an address other machines reach where `/v1/local` is served and nothing else
(every other path is `404`). No token, ticket or ticket's page crosses it; each stream's handshake
is its whole admission, `IK` for a device of this machine or the account, `XXpsk3` for a device
pairing under a code. It is off unless set:

```toml daemon
[listen]
door = "0.0.0.0:7788"
```

`access.log` says such a device came `via door`. An address that cannot be taken stops `serve`,
as `[listen] tcp` does. The door is served while the link's keeper runs, the relay on or off.

## Pairing from anywhere

A device outside the account holds no token, so the relay cannot route it by the account. While
the machine holds an invite, it says the invite's nameplate on its link, when the invite is made
and again each time the link comes up:

```json link pairing
{ "pairing": { "expiresInMs": 600000, "nameplate": "0121137c3eb14b8d52a51d92c8b59e12" } }
```

and withdraws it once a pairing takes the invite, whatever came of the pairing:

```json link paired
{ "paired": "0121137c3eb14b8d52a51d92c8b59e12" }
```

The relay serves two paths for such devices, with the subprotocol and no token, ticket or proof:

- `GET /v1/pair/<nameplate>` (32 lower-case hex) is routed to the machine whose open link said
  that nameplate, until its `expiresInMs`, the `paired` frame or the link's end, whichever is
  first: the relay asks the machine to dial a stream (`{"open": …}`) and joins the two, as for a
  device of the account. A nameplate no link holds now is closed `4404 no_pairing`. The first
  socket on a nameplate takes it: the relay routes no second one (a code pairs once).
- `GET /v1/reach/<device>` is routed to that machine's open link the same way, so a device paired
  with it comes back from anywhere; `4404 offline` when it holds no link. The machine admits only
  a key it holds a device for (`4403 unknown_key`), so the relay need not know which devices
  those are.

The relay learns the nameplate and nothing of the pre-shared key; it limits both paths per
address on each machine as it limits streams, and keeps a machine's last quarter of streams for
the devices of its account (`4429 limited`). Neither path changes the frames inside the stream.

## Closes

The relay's close codes, besides the daemon's own on a stream ([below](#close-codes)):

| Code   | Reason               | Meaning                                                        |
| ------ | -------------------- | -------------------------------------------------------------- |
| `4403` | `proof`              | the device's proof was wrong, or did not come within 10 s      |
| `4403` | `untrusted`          | a stream from or to a device outside the account's trust log   |
| `4400` | `enroll`             | a page's enrolment socket sent a frame it may not              |
| `4401` | `token`              | the token said on the link is not one the relay takes          |
| `4401` | `expired`            | the device's last token ran out                                |
| `4404` | `offline`            | the machine is not online                                      |
| `4410` | `removed`            | the account's trust log removed the device                     |
| `4409` | `replaced`           | a newer link of the same device, or enrolment of the same page |
| `4429` | `limited`            | past a device's streams, an account's machines or its pages    |
| `1012` | `restarting`         | the relay restarts                                             |
| `1013` |                      | the relay's store is down: dial again later                    |
| `1003` | `binary frames only` | a text frame on a stream                                       |
| `1008` | `message too large`  | a frame over 65 536 bytes                                      |

And its limits:

| Limit                     | Value                                                         |
| ------------------------- | ------------------------------------------------------------- |
| a frame on a stream       | 65 536 bytes (`1008 message too large` past it)               |
| a frame on the link       | 64 KiB                                                        |
| the hello                 | 8 KiB                                                         |
| streams of one device     | 32 in each account; guests only below 24 (`4429 limited`)     |
| machines of one account   | 16 (`4429 limited` past it)                                   |
| pages enrolling at once   | 16 of one account (`4429 limited` past it)                    |
| one device's bytes        | 8 MiB a second, 32 MiB at once (`throttled` past it)          |
| held toward a slow peer   | 4 MiB, then the daemon waits to send more                     |

## End to end

Inside a stream the device and the machine run a Noise handshake, then exchange sealed frames.
The one plaintext the relay can read is the header of the first frame.

### Pairing codes

`localixd devices add` on the machine makes a code and holds an invite for it in the running
`serve` for ten minutes; the person types the code on the other device. Both ends derive the same
two values from it:

- The code is 60 random bits written as 12 characters of Crockford's base 32
  (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`, five bits a character, most significant first), shown
  `XXXX-XXXX-XXXX`. A typed code is read in any case with hyphens and spaces dropped; I and L read
  as 1, O as 0.
- K is PBKDF2-HMAC-SHA256 of the 12 characters (no hyphens, upper case) with the salt
  `localix-pair/1` and 200 000 rounds, 32 bytes.
- HKDF-SHA256 with an empty salt and K as its input gives the nameplate (16 bytes, info
  `nameplate`) and the pre-shared key (32 bytes, info `psk`). Neither tells anything of the other.

The relay may learn the nameplate, which names the invite. Only the two ends know the pre-shared
key. A code pairs once. One of the interop vectors, the code with its nameplate and key as
lower-case hex:

```json interop /codes/keys/0
{
  "code": "7K3M-9QPX-T2HV",
  "nameplate": "0121137c3eb14b8d52a51d92c8b59e12",
  "psk": "cc5515534fa912e1cd5be139f7f71fb1ae470c6daac4d3996a78762d1e51a960"
}
```

A device already paired that manages devices can invite another the same way: it makes a code,
sends the machine its nameplate and key over its own stream (`_ai.localix/devices/invite`,
[protocol.md](protocol.md#_ailocalixdevicesinvite)), and the new device pairs with the code
within ten minutes. The code is that device's word: once it is revoked, or may manage devices no
more, its code pairs nobody (`4403 no_invite`).

### The first frame

The opening device's first frame starts with one byte in the clear that names the handshake:

| First bytes                | Handshake                          | When                                  |
| -------------------------- | ---------------------------------- | ------------------------------------- |
| `0x01`                     | `Noise_IK_25519_AESGCM_SHA256`     | the device knows this machine's key   |
| `0x02` + 16-byte nameplate | `Noise_XXpsk3_25519_AESGCM_SHA256` | pairing under a code's pre-shared key |

The first handshake message follows the header in the same frame. The Noise prologue of both is
the bytes of `localix-e2e/1` and a zero byte, followed by that header, so nothing sent in the clear
can be changed unseen. The prologue of an open, as hex:

```json interop /ik/prologue
"6c6f63616c69782d6532652f310001"
```

and the header of the vectors' pairing, `0x02` and its nameplate:

```json interop /xxpsk3/header
"020121137c3eb14b8d52a51d92c8b59e12"
```

A daemon that does not know the first byte closes the stream `4426 update`.

### Pairing: XXpsk3

The opening device is the initiator, with its own static X25519 key and the code's pre-shared key.

1. Device: `0x02 || nameplate || message 1` (empty payload).
2. Machine: it takes the invite held under the nameplate (the first pairing that names a nameplate
   takes its invite, whether it succeeds or not) and answers message 2 (empty payload), which
   carries its static key. No invite: `4403 no_invite`.
3. Device: message 3, whose payload is its name as UTF-8 JSON:

```json link pairing-hello
{ "name": "Ana's phone" }
```

A wrong code fails message 3: `4400 e2e_failed`. Once message 3 opens, the device is a device of
the machine's own, `web-` and the first 8 hex characters of the SHA-256 of its public key (more
when two keys share them), with the invite's profile. The device then pins the machine's static
key from message 2 and opens its `acp` channel in its first record, `initialize` as the channel's
first message ([channels.md](channels.md)). A device pairs with a key of its own: the key of a
device the account let in ([trust.md](trust.md#by-account)) is not paired, `4400 e2e_failed`.

### Opening: IK

A paired browser opens every later stream with `IK` to the key it pinned; another machine of the
account, to the key the trust log holds for this one.

1. Device: `0x01 || message 1`, whose payload is the first record of the stream's channels
   ([channels.md](channels.md), "The handshake"): its `acp` channel opened and its `initialize`
   request as the channel's first message. More messages may follow it in the record, answered after
   it in their order. Whoever carries message 1 can say it again, so a device puts nothing there that
   changes a chat or runs anything: the pages of Localix Code put `session/resume` alone. One said
   again declares the chat's own MCP servers for a stream nobody reads, so their calls wait until the
   device resumes the chat; whoever carries the stream can stop them as well by closing it. Between two machines of the account the channel's
   params are `{"trust": <head>}`, where the head is where the sender's log stands, `{"logId",
   "seq", "head"}` (`{"seq": 0}` with no log). A payload that starts with `{` is a device of the
   version before channels, closed `4426 update`.
2. Machine: message 1 opens only under its own key; one that does not (another key was pinned, or
   the relay changed it) closes `4400 key_mismatch`. A device key that is no device here closes
   `4403 unknown_key`, a revoked or removed one `4403 revoked`. Between machines, the static key
   must be a device's of the log, and the two heads are compared: the one behind reads the relay
   first, and one place of the log held two ways closes `4403 split`
   ([trust.md](trust.md#on-each-machine)). Otherwise it answers message 2, whose payload is a
   record accepting the `acp` channel (between machines with `{"trust": <head>}` as its params),
   and then the `initialize` answer as the channel's first message.

### Sealed frames

After the handshake both ends split Noise's keys: the initiator sends under the first and reads
under the second; the machine the other way. Each binary frame is one record of the stream's
channels ([channels.md](channels.md), "Records"): its body one or more channel frames, its flags
`0` (a `messages` channel deflates its own bodies), at most 65 536 bytes in all. The format of a
sealed frame is this:

```text
frame     = AES-256-GCM(key, nonce, plaintext, associated data = empty) || 16-byte tag
plaintext = flags (1 byte) || body
nonce     = 4 zero bytes || the direction's message counter, 64-bit big-endian, from 0
```

- Bit 0 of `flags` says the body is deflate-raw (RFC 1951); every other bit is zero, and a frame
  with another bit set is refused. A body of 1 KiB or more is deflated with a fresh context and
  sent deflated only when that is smaller. Any valid deflate-raw stream opens, whoever's
  compressor made it.
- Each direction calls Noise's `Rekey()` after every 2^20 messages: the next key is the first 32
  bytes of 32 zero bytes sealed under the nonce 2^64 - 1, and the counter goes on.
- A body is at most 65 519 bytes, before compression, so a whole frame fits the 65 536 a stream
  carries. A deflated body that would inflate past that is refused.

A frame changed, dropped, repeated, reordered, cut or reflected fails to open, and the first
failure ends its direction; the machine closes the stream `4400 e2e_failed`. There is no
resynchronisation: the device opens a new stream.

### Close codes

The machine closes a stream it will not serve with a code and a reason in the clear, so the
device can tell its states apart (a hint only: the relay could forge a close).

| Code   | Reason               | Meaning                                                                        |
| ------ | -------------------- | ------------------------------------------------------------------------------ |
| `4400` | `e2e_failed`         | a frame did not open or was out of place, or a pairing's code was wrong        |
| `4400` | `key_mismatch`       | an open's message 1 did not open: the device pinned another key                |
| `4403` | `unknown_key`        | the device's key is no device here                                             |
| `4403` | `no_invite`          | no invite holds the pairing's nameplate, or its giver may give none any more   |
| `4403` | `revoked`            | the device was revoked, now or before                                          |
| `4403` | `split`              | the two machines were shown two different trust logs of their account          |
| `4426` | `update`             | the first byte names no handshake this daemon knows                            |
| `1000` |                      | the machine closed the stream (it signed out, or the daemon is stopping)       |
| `1003` | `binary frames only` | a text frame on a stream                                                       |
| `1008` | `message too large`  | a frame over 65 536 bytes                                                      |
| `1008` | `no acp in time`     | a paired device opened no `acp` channel within 30 seconds                      |
| `1001` | `too far behind`     | the device took none of what waits for it for a minute, or 64 MiB wait         |

When `identity.key` is lost, the next `serve` makes a new one, and devices that pinned the old
one get `key_mismatch` until a code pairs them again.

## Fingerprints

Noise keys are X25519, 32 raw bytes; the daemon keeps its private key in `identity.key` as PKCS #8
(0600). A fingerprint, what a person compares between `localixd identity` on the machine and the
paired device, is the first 80 bits of the SHA-256 of the public key, as 16 Crockford characters in
four groups. One of the vectors, from the all-zero private key:

```json interop /identities/0
{
  "secret": "0000000000000000000000000000000000000000000000000000000000000000",
  "public": "2fe57da347cd62431528daac5fbb290730fff684afc4cfc2ed90995f58cb3b74",
  "fingerprint": "4CYE-TXT4-4F3T-FY8J"
}
```

## The interop vectors are the contract

`crates/e2e/tests/fixtures/interop.json` holds the channel and the admission byte for byte, and
another implementation is right when it passes the same vectors. `cargo test -p localixd-e2e
--test interop` holds the daemon to them. What the file holds:

| Key          | What                                                                                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `keys`       | the fixed static and ephemeral keys of both sides (`browser`, `daemon`, `browserE`, `daemonE`)                                                                                             |
| `ik`         | the open: its prologue, each message's payload and ciphertext, the handshake hash, then frames each side sealed (`from`, `n` bytes, `compressible`, `seed`, `sha256` of the body, `frame`) |
| `xxpsk3`     | the pairing: its code, clear header, the three messages, the handshake hash and frames                                                                                                     |
| `rekey`      | ten frames sealed under `key` with a rekey every `every` messages                                                                                                                          |
| `decode`     | 17 plaintexts a peer could send and the verdict on each: the body, or why it is refused (`malformed`, `inflate`, `too_large`)                                                              |
| `codes`      | typed codes and how they read (`parsed`), and codes with their nameplate and key (`keys`)                                                                                                  |
| `identities` | private keys, their public keys and fingerprints                                                                                                                                           |
| `low_order`  | pinning the all-zero public key must fail as a bad key (`key`)                                                                                                                             |
| `proof`      | the admission: a device key's seed, its PKCS #8 form, public key and id, the origin, challenge and token, the signed message, the signature, and the two frames                            |

The rekey vectors seal with a rekey every three messages:

```json interop /rekey/every
3
```

A frame's body is `n` bytes made from `seed`, the same on both sides, so a test can seal it and
compare the frame. A `compressible` body is the line
`{"jsonrpc":"2.0","method":"session/update","params":{"n":<seed>}} ` (with its trailing space)
repeated and cut at `n` bytes; any other is the low byte of each step of xorshift32 (`x ^= x << 13;
x ^= x >> 17; x ^= x << 5`, 32-bit) started from `seed | 1`. Deflated frames may differ between two
compressors and still open on both; `crates/e2e/tests/fixtures/rust-frames.json` holds the frames
the daemon seals after the recorded `IK` handshake, which another implementation must open.

## What the relay sees

The relay sees, and may log:

- the account, the id of each device that connects, the times it does, and its address;
- each machine's hello: its name, host name, version and Noise public key;
- each stream's id, when it opens and closes, and the close code and reason;
- the first frame's header byte, and for a pairing its nameplate;
- the size and timing of every frame.

It cannot read a message, learn a device's static key (it travels encrypted in the handshake), or
change, drop, repeat, reorder or inject a frame without the stream failing. It joins only devices
of one account, but which device a machine serves is the machine's own decision: the account's
trust log, which the relay stores but cannot write, or a pairing by a code, then `IK` to the key
the log holds or the device pinned. A relay that sent a stream to another machine of the account
would be found out: an `IK` message 1 opens only under that machine's private key. A relay that
showed the account's devices two logs is found when two of them meet.
The relay can always refuse to carry a stream.

## The minimum a relay serves

As Localix Code's relay (`server/` of this repository, its wire `server/docs/RELAY.md`) serves
it:

1. Every upgrade: the subprotocol (426), the bearer (401), the challenge and proof (4403).
2. `/v1/link`: read the hello, hold the link per device (an older one closes 4409), ping every
   15 s, send `{"open": "<id>"}` when a device wants a stream and no spare is held.
3. `/v1/stream/spare`: hold it until a device takes it.
4. `/v1/stream/<id>`: check the id is pending for this device (else 4404), join it to the
   device's socket and pass binary frames both ways. To a machine whose hello named an
   `admission`, each stream's first frame is the client's word, `member` or `guest`
   ([above](#whose-a-stream-is)): without it, nobody is let in by account.
5. `/v1/connect/<device>`: check both devices are in the caller's account's log (else 4403
   `untrusted`) and the machine is online (else 4404), then give it a stream as above.
6. `GET /v1/machines`: the bearer's account's machines online (by the log, those in its log);
   `PUT`, `DELETE /v1/machines/self`: the machine's row in the account's computers (remote access
   turned on or off, a sign-out).
7. `GET`, `POST /v1/log`: the account's trust log, each entry taken by its rule, the tip told on
   every link after it; the enrolment's frames passed between a new device and the log's.
8. For pages ([above](#a-browser)): the client `localix-web`, the origins it serves, `POST
   /v1/ticket`, a socket admitted by a ticket, and `/v1/enroll`.

[quickstart.md](quickstart.md#write-a-relay) walks through it.
