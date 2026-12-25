# Channels, `localix-channels/1`

What travels inside one end-to-end encrypted stream between a device and a machine
([link.md](link.md), "End to end"): many **channels**, each a conversation with one **service**
of the machine. ACP is one service (`acp`); a terminal's screen, a port on the machine's loopback
and a file's bytes are others. A new kind of traffic is a new service: a name in the contract,
a module in the daemon and one in the client. The relay never sees any of it: it carries the
sealed records unread ([../../server/docs/RELAY.md](../../server/docs/RELAY.md), "Streams").

The protocol follows two published designs and names them only by their documents: a channel's
life and its window are those of the SSH connection protocol (RFC 4254, sections 5.1 to 5.3);
the parity of ids and credit counted in bytes are those of QUIC's streams (RFC 9000, sections 2
to 4) and HTTP/2's flow control (RFC 9113, section 5.2).

The vectors in `crates/channels/tests/fixtures/vectors.json` are the contract byte for byte; the
daemon's Rust and the page's TypeScript (`packages/transport-relay/src/channels/`) are both held
to them.

## Layers

```
service     acp · terminals · tcp · files · …   one per channel, chosen by its OPEN
channels    frames: OPEN, ACCEPT, REJECT, DATA, CREDIT, END, RESET, GOAWAY, PING, PONG
records     sealed frames (link.md), flags 0, at most 65 536 bytes each
stream      one WebSocket through the relay, binary frames only, one record per frame
```

## Records

After the handshake both ends split Noise's keys as before ([link.md](link.md), "Sealed
frames"), and a record is one sealed frame of that section, one binary WebSocket frame: its
`flags` byte is `0` (a record is never deflated: a `messages` channel deflates its own bodies)
and its body is one or more channel frames, back to back, at least one.

- A record is at most **65 536 bytes** on the wire: its body is at most 65 519 bytes (the tag
  16, the flags 1). The relay closes a larger frame `1008` ([RELAY.md](../../server/docs/RELAY.md),
  "Limits").
- Nonces, `Rekey()` and the first failure ending a direction are the sealed frames' own.
- A body that does not split exactly into frames is a protocol error (`4400 protocol`).
- A sender packs what is ready into as few records as fit, in the order the scheduler gives
  ("Order"), and sends a record as soon as nothing more is ready: it never waits to fill one.

## Frames

```text
frame  = type (u8) || channel (u32, big-endian) || length (u16, big-endian) || payload
```

`length` is the payload's length. A frame never crosses a record.

| Type | Name | Channel | Payload |
| --- | --- | --- | --- |
| `0x01` | `OPEN` | the new channel's id | `name length (u8) \|\| name (ASCII) \|\| params (UTF-8 JSON object)` |
| `0x02` | `ACCEPT` | the channel | `params (UTF-8 JSON object)`, possibly empty (`{}` implied) |
| `0x03` | `REJECT` | the channel | `code (u16) \|\| reason (UTF-8)` |
| `0x04` | `DATA` | the channel | 1 to 16 384 bytes of the channel's byte stream |
| `0x05` | `CREDIT` | the channel | `bytes (u32)`: more the peer may send on it |
| `0x06` | `END` | the channel | empty: the sender sends no more `DATA` on it |
| `0x07` | `RESET` | the channel | `code (u16) \|\| reason (UTF-8)`: the channel is gone both ways |
| `0x08` | `GOAWAY` | 0 | `code (u16) \|\| reason (UTF-8)`: no new channel from the sender |
| `0x09` | `PING` | 0 | 8 bytes, any |
| `0x0A` | `PONG` | 0 | the 8 bytes of the `PING` it answers |

Any other type, a frame on channel 0 that is not one of the last three, one of those on another
channel, or a payload of another shape is a protocol error: the stream ends `4400 protocol`.

### A channel's life

- **Ids.** The device opens channels with odd ids, the machine with even ones, each side counting
  up from its first (1, 2) and never using one again. An `OPEN` whose id is not above the
  sender's last, or of the other side's parity, is a protocol error.
- **Open.** `OPEN` names the service and its params. The other side answers `ACCEPT` (with the
  service's answer in its params) or `REJECT` with a code ("Codes"). Data may follow `OPEN` at
  once, before the answer: a rejected channel's data is dropped unread.
- **Close.** Each direction ends on its own with `END` (half-close, as a TCP FIN); a channel is
  gone once both directions ended, or at once with `RESET` from either side. After `REJECT`,
  `RESET` or both `END`s its id is closed; a frame for a closed id is ignored, and one for an id
  never opened is a protocol error.
- **At most 256 channels** are open on a stream at once, both sides' together; an `OPEN` past it
  is answered `REJECT 429`.
- **Going away.** `GOAWAY` says the sender opens nothing more and will answer any `OPEN` with
  `REJECT 503`; the channels open go on. A daemon that stops sends it, then ends each channel,
  then closes the stream `1000`.

### Credit

Each direction of each channel starts with **262 144 bytes** (256 KiB) of credit: the sender may
send that many bytes of `DATA` payload, and no more until the receiver grants more with `CREDIT`.
`DATA` beyond the credit is a protocol error. The receiver grants credit as the service takes the
bytes, so a channel holds at most its window in memory at the receiver; a service that stops
reading stops its peer, and no other channel. A receiver may grant more than was taken, to widen its
window where a link is long, and then holds as much; to narrow it again it grants back less than was
taken. Credit is counted in `DATA` payload bytes only: every other frame is sent whatever the credit.
The machine keeps at most 64 MiB for a device on `acp` and `terminals` together, and for a minute
with none of it taken; past either it closes the stream `1001`.

### Liveness

Either side may send `PING` on channel 0; the other answers `PONG` with the same bytes at once. A
device sends one when nothing came for 30 seconds and ends the stream when nothing comes within
10 more; a machine does the same, so a stream whose other end went away (a phone asleep, a relay
that lost it without a close) is let go and its channels with it.

A device measures the link by a `PING` too. It ends its record with it, and the credit that lets
data go is in the next one: the `PONG` then comes alone, before that data, never in a record with it.

## Order

The sender's scheduler decides which ready frame goes next. Control frames (`OPEN`, `ACCEPT`,
`REJECT`, `CREDIT`, `END`, `RESET`, `GOAWAY`, `PING`, `PONG`) go first. Then `DATA` by the
service's class: every **interactive** channel's ready data before any **bulk** channel's, and
within a class one `DATA` frame per channel in turn. So a keystroke waits behind at most one
16 KiB frame, never behind a file or a page of a preview.

## Disciplines

A service is one of three kinds of byte stream; the kind is the service's, written in the
contract, never said on the wire.

- **`messages`**: the bytes are messages, each `length (u32) || flags (u8) || body`, `length`
  counting the flags and the body. Bit 0 of `flags` says the body is deflate-raw (RFC 1951), sent
  so only when that is smaller, for bodies of 1 KiB or more; any other bit set is a protocol
  error. A message is at most 32 MiB before compression (localixd S6); a larger one, or one that
  would inflate past it, ends the channel `RESET 413`. A side may take less than that of its peer
  and end the channel the same way. Messages arrive whole and in order.
- **`latest`**: `messages` on the wire, and the sender's promise that each message is the whole
  state, or a change from the one it sent before. While the channel has no credit the sender
  keeps only what it would send next (the newest state, or the changes since the last sent folded
  into one), never a queue: a viewer that falls behind is sent the present, not the past.
- **`stream`**: the bytes are the service's own, unframed (a TCP connection's, a file's).

## Services

A service is a name a channel's `OPEN` gives. The machine serves those below; any other is
`REJECT 404`. A device opens `acp` in its handshake and byte streams after; the machine opens
`terminals`.

| Service | Discipline | Class | `OPEN` params | What it carries |
| --- | --- | --- | --- | --- |
| `acp` | `messages` | interactive | `{}`; between machines `{"trust": <head>}` | one ACP connection: each message a JSON-RPC message ([protocol.md](protocol.md)); `ACCEPT` between machines `{"trust": <head>}` ([trust.md](trust.md)) |
| `terminals` | `messages` | interactive | `{}`, opened by the machine | the device's terminals' frames, each message one `_ai.localix/terminals/frame` notification of its ACP connection ([terminals.md](terminals.md)); the machine opens it at the first frame, so a key's echo never waits behind a long answer on `acp`. A frame is the rows changed since the one before, so it is not yet `latest`: that needs the daemon to draw a viewer that fell behind anew |
| `tcp` | `stream` | bulk | `{"port": N}`, N from 1 to 65 535 | one TCP connection to `127.0.0.1:N` on the machine, or `[::1]:N` where nothing answers there ("Ports") |
| `screen` | `stream` | bulk | `{"device": id}` | the live screen of one of the machine's devices ("Screens") |
| `files` | `stream` | bulk | `{"root": R, "path": P}`, with `offset`, `length` and `window` as wanted | one file's bytes, from any place of it ("Files") |

Who may open what is the machine's to decide, by the same grant as every request (localixd S1).

### Ports

`tcp` is how a device sees a site the person runs on the machine (a dev server, its live reload
over a WebSocket): the device's own app listens on its loopback and carries each connection it
accepts as one `tcp` channel. It reaches only the machine's loopback (`127.0.0.1`, `::1`), and only for a
device whose grant allows `terminals.shell`, read from access's files at each open: from a shell
it could reach any such port anyway, so the channel gives it nothing new, and no second list of
ports is kept beside the grant. A device that may run a shell no more keeps none open: as its grant
changes, each is `RESET 403` and its socket closes.

- `ACCEPT` once the port answered, within 5 seconds; `REJECT 403` for a device that may not run a
  shell, `REJECT 400` for params that name no port, `REJECT 502` when nothing answers.
- Bytes pass both ways by credit: the machine grants the device's bytes back once its socket took
  them, and reads the socket only while less than the window waits unsent, so a slow device holds
  back its own port and nothing else.
- `END` either way shuts that way of the socket, and is sent as soon as the socket sends no more; the socket's close ends the channel; `RESET` or
  the stream's end closes the socket.

### Screens

`screen` is how a device sees and touches the screen of one of the machine's own devices: a virtual
machine, an emulator or a simulator ([protocol.md](protocol.md), "`_ai.localix/screens/*`"). localixd
runs `twin view <id>`, one process a viewer, and passes its output to the device and the device's
bytes to its input, both unread: a picture is encoded once, beside the screen, and opened once, where
it is drawn. Each way is messages of the program's own, `length (u32, big-endian: type and body) ||
type (u8) || body`, which a frame of the channel may cut anywhere. It needs what a port does,
`terminals.shell`, read from access's files at each open.

- `ACCEPT` once the program was started; `REJECT 403` for a device that may not run a shell, `400` for
  params that name no device, `502` where the program is not on the machine.
- The device's credit is the back pressure: the output is read only while less than a channel's first
  window waits unsent, so a slow link holds back its own screen, which sends the present and never a
  queue of what was.
- `END` from the program is the end of the screen (the device was stopped); `RESET 502` when it ended
  before it showed anything, whose reason is the program's own words. `END` or `RESET` from the device
  ends the program, and `RESET 403` comes as the device's grant no longer lets it run a shell.

### Files

`files` is how a device reads a file as it goes: a film played from any place of it, a long file
kept as it comes. `root` and `path` are `files/read`'s. Left out, `offset` is 0, `length` runs to the
file's end, and `window` is the 262 144 bytes every channel starts with. The service needs `files.read`
on the root, read from access's files at each open, and reaches what `files/read` does: nothing
outside the root, never the daemon's own folder, never through a link. Where the owner is to be asked
for that right, the channel is refused and the device asks by `files/read`, which puts the question.

- `ACCEPT` `{"size": N, "modified": ms}` of the file as it was opened, the very numbers `files/read`
  gives, so a device knows by them whether it is still the file it read before. Then the bytes: at
  most `length`, and none from past the file's end. Then `END`. An `END` before all of them is the
  machine going away, never the file's.
- At most `window` bytes, 1 to 262 144, come before the device's first `CREDIT`: over a slow link a
  channel's whole first credit is a second in everyone's way.
- `REJECT 400` for bad params, `403` for a device that may not read there, `410` where there is no
  such file (`404` is a machine that has no such service), `429` past 16 files open on the stream,
  `500` when the file could not be opened within 2 seconds. A read the disk never answers counts
  among the 16 until it does.
- The file is read only while less than a channel's first window waits unsent, so a slow device holds
  back its own file and nothing else. The device sends nothing after its `OPEN`, and may `END` its way
  at once; its `RESET` ends the reading.
- `RESET 403` once the device may no longer read there, as its grant changes; `409` when the file
  ended before the bytes it had when it was opened; `500` when a part of it could not be read within
  2 seconds; `408` when nothing of what waits left for 30 seconds. A file nobody goes on reading is
  not kept open, so its disk can be ejected, and a device that wants more opens it where it stopped.

## The handshake

The handshakes are [link.md](link.md)'s, byte for byte ("The first frame", `IK` and `XXpsk3`);
what their payloads carry is this protocol's:

- **IK.** Message 1's payload is a record's body: `OPEN 1 acp` with its params, then the
  `initialize` request as the channel's first message, so ACP starts with no round trip. Message
  2's payload is a record's body too: `ACCEPT 1`, or `REJECT 1` and the stream's close. A
  message 1 whose payload starts with `{` is a device of the version before channels (its payload
  was the `initialize` request itself): the machine closes it `4426 update`.
- **XXpsk3.** Messages 1 and 2 carry nothing; message 3 carries the device's name as before. The
  device then opens `acp` in its first record. The machine reads the device's grant again as `acp`
  is opened, so one revoked since it paired is closed `4403 revoked`; a stream that has opened none
  30 seconds after the pairing is closed `1008`.

## Codes

`REJECT` and `RESET` carry HTTP's codes for what they mean, so a client tells them apart without
a table of its own: `400` bad params, `403` not allowed, `404` no such service, `408` nobody took it
in time, `409` the thing changed, `410` no such thing, `413` too large, `429` too many channels,
`502` the machine's side failed (a port that refused), `503` going away, `500` anything else. The
reason is for a log, never shown as is to a person.

A stream ends with the WebSocket close codes of [link.md](link.md), "Close codes", and two of
this protocol: `4400 protocol`, a frame this document refuses; `4400 e2e_failed`, a record that
did not open.
