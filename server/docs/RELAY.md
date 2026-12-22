# The relay contract, `localix-relay/1`

The relay joins a person's machines (`localixd`) to their clients over WebSockets. It is Localix
Code's, in this repository's `server/`, served by `code-server` with the session service
([SESSION.md](SESSION.md)). It admits a socket by the account's access token
and a proof of the device's Ed25519 key, keeps each account's trust log (the devices it trusts,
signed by those devices), keeps each machine's link, passes a new device's enrollment between it
and the account's trusted devices, routes a guest (a device outside the account, with a pairing
code or paired before) to the machine that let it in, and pairs a client's stream with a stream
the machine dials. What a stream carries is end-to-end encrypted between the client and the
machine; the relay passes the frames on unread. This file states the wire exactly; `tests/acceptance/relay/` holds the relay to it
over real sockets, and `crates/relay-http/tests/sockets/` in the process.

## Endpoints

The relay's **address** is a scheme, a host, an optional port and an optional path:
`https://code.localix.ai/relay`, or `http://localhost:8787/relay` on the local stand, where a proxy in
front of the relay and the account service passes the path whole. Every endpoint below is under
it (`/relay/v1/link`); a path outside it is `404`. The address is the tokens' `aud` and the
proof's binding, a resource of its own, so a token for the issuer's UserInfo is never one for the
relay. A path is
`/`-separated segments of `a-z 0-9 . _ ~ -`, none `.` or `..`, with no `/` at its end; https,
or http on a loopback host.

| Endpoint | Kind | Who |
| --- | --- | --- |
| `GET /v1/link` | WebSocket | a machine: its one link |
| `GET /v1/stream/<id>` | WebSocket | a machine: the stream a client asked for by `open` |
| `GET /v1/stream/spare` | WebSocket | a machine: a stream dialled ahead for its next client |
| `GET /v1/connect/<device>` | WebSocket | a client: a stream to that machine |
| `GET /v1/machines` | HTTP, bearer only | a client: the account's machines on their link |
| `GET /v1/computers` | HTTP, bearer only | a client: the account's computers, on their link or away ([Computers](#computers)) |
| `DELETE /v1/computers/<device>` | HTTP, bearer only | a client: that computer taken off the account's list |
| `PUT /v1/machines/self` | HTTP, bearer only | a machine: its remote access turned off or on |
| `DELETE /v1/machines/self` | HTTP, bearer only | a machine: it signed out, its row goes |
| `GET /v1/log?after=<seq>` | HTTP, bearer only | any device: the account's trust log, a page at a time |
| `POST /v1/log` | HTTP, bearer only | any device: one entry for the account's trust log |
| `POST /v1/ticket` | HTTP, the pages' bearer | for a page: a ticket for one socket ([Pages](#pages)) |
| `POST /v1/renew` | HTTP, the pages' bearer | for a page: its sockets' deadline moved to the token's ([Pages](#pages)) |
| `GET /v1/enroll?ticket=…` | WebSocket, by a ticket | a page: its own enrollment, nothing else |
| `GET /v1/pair/<nameplate>` | WebSocket, no token | a guest with a pairing code: a stream to the machine holding it ([Guests](#guests)) |
| `GET /v1/reach/<device>` | WebSocket, no token | a guest paired before: a stream to that machine |
| `GET /v1/ready` | HTTP, no token | the orchestrator: `200` `ready` while the trust store answers, `503` while it does not |
| `GET /metrics` | HTTP, on `metrics_bind` only | Prometheus text, for the operator |

`<device>`, `<id>` and `<nameplate>` are 32 lowercase hexadecimal characters; any other path, or
an id of another form, is `404`.

## Admission (every WebSocket but a guest's)

1. **The subprotocol.** The request is a WebSocket upgrade (`Upgrade: websocket`,
   `Sec-WebSocket-Version: 13`, a key) whose `Sec-WebSocket-Protocol` offers `localix-relay.v2`;
   anything else, a plain request included, is `426`. The `101` names `localix-relay.v2`.
2. **The bearer token.** `Authorization: Bearer <access token>`: an RS256 JWT of the configured
   issuer (RFC 9068, `typ: at+jwt`, a `kid` the issuer publishes) with `iss` the issuer, `aud`
   the relay's address (a string, or an array holding it), `client_id` on the configured list,
   and `exp` not passed (an MCP resource's token is taken for less: "MCP servers"). The signature
   is checked locally against the issuer's JWKS, read from its discovery at start, again when a
   token names a `kid` the relay does not hold, and again before a token is judged once the keys
   held are 10 minutes old, so a key the issuer withdraws is refused soon after; at most once per
   `keys_refetch`. An issuer that does not answer leaves the keys held standing until they are an
   hour old. A missing token is `401` with `WWW-Authenticate: Bearer`; a refused one `401` with
   `Bearer error="invalid_token"`. While the relay holds no key it may judge by, the answer is
   `503`. The token's `exp` is the socket's deadline ("Token renewal" below).
3. **The proof.** The relay's first frame is text, `{"challenge":"<base64url, 32 bytes>"}`. The
   device answers in one text frame `{"proof":{"key":"<base64url Ed25519 public key>","sig":
   "<base64url signature>"}}` (no padding, no other field), signing

   ```
   "localix-relay/1 proof" || 0x00 || u16be(len address) || address || challenge || SHA-256(bearer token)
   ```

   with `address` the relay's canonical address as UTF-8 and the token's bytes as sent. The
   signature is checked strictly (Ed25519, small-order and non-canonical keys refused). A wrong
   signature, a frame that is not this shape, or no answer within `proof` closes `4403 proof`.

The socket's account is the token's `sub`; its device is the key's id: the lowercase hex of the
first 16 bytes of SHA-256 of the 32-byte public key. Whether the device may do more than hold a
link is the account's trust log's to say ("Admission by the log"), unless the machine at the other
end admits by the account ("Admission by the account").

## Trust log

Each account has one append-only log of signed entries, the protocol's own format: a genesis
naming the first device, then devices added, renamed and removed, and enrollment keys added and
removed, each entry naming the hash of the one before. The relay takes an entry only by the log's
rules (the signer a device or key the log holds, the signature, the place, the limits of 64
devices, 16 keys and 4096 entries); a device's own copy of the log checks the same rules, so the
relay cannot add a device unseen. The relay keeps the log in `[store]` and judges what it holds
by it.

`GET /v1/log?after=<seq>` (`after` absent is 0) answers `200`, `Cache-Control: no-store`,
`{"logId":"<hex, 16 bytes>","seq":N,"head":"<hex, 32 bytes>","entries":["<base64url>",…],
"more":bool}`: the entries after `after`, at most 256 and none past `seq`, `more` when others
follow, `seq` and `head` the log's tip. An account with no log answers `{"seq":0,"entries":[]}`.
An `after` that is not a number is `400 {"error":"malformed"}`.

`POST /v1/log` with `{"entry":"<base64url>"}`, or `{"entry","rid"}` for the add that finishes an
enrollment ("Enrollment"; `rid` 16 bytes as base64url), no other field, at most 4 KiB, answers:

- `201 {"seq":N,"head":"<hex>"}`: taken, the new tip. Every link of the account is sent the tip.
- `400 {"error":"<reason>"}`: refused, `reason` one of `too_long`, `malformed`,
  `trailing_bytes`, `unknown_kind`, `bad_text`, `other_log`, `not_next`, `log_full`,
  `no_genesis`, `genesis_exists`, `unknown_signer`, `bad_signature`, `bad_pop`, `id_taken`,
  `key_consumed`, `unknown_target`, `last_device`, `too_many_devices`, `too_many_keys`, or
  `expired`: an add signed by an enrollment key whose `expires_at` the relay's clock has reached,
  or `enrollment`: the `rid` names no live request this device accepted and N revealed, or the
  entry does not add N.
- `409 {"seq":N,"head":"<hex>"}`: the entry was built on a tip that is no longer the log's; the
  body is the tip it missed. Of two entries racing for one place, one is `201` and the other `409`.
- `503` while the store cannot be reached; `401` for a token as above.

An entry once posted is taken to its end, whether or not its sender is still there to be answered.
When the store's answer to the write is lost, the relay reads the log back: an entry it holds is
taken, `201` as any. When that cannot be told, the answer is `503`, the relay judges by nothing it
read before, and the next read of the log that succeeds does what follows the entry if it was
written ("Admission by the log"): the tip to every link, a removed device's sockets ended. Posted
again, an entry that was written is `409` with the tip. An entry can come to the log later still,
after it was read back without it (the relay's connection to the database lost while a commit was
under way): the relay then judges by the log without it until the next entry is posted, which is
`409`, and what follows the late entry is done then. A sender answered `503` should post again.

The head of an empty log is 64 zeros wherever a head is sent.

## Admission by the log

This is how a machine whose hello says `admission: "log"` admits; a machine in `account`
admission is below. A device the
account's log holds is **trusted**; any other, not yet added or removed, is
**pending**. A pending device may hold its link (to enroll, or to post the genesis of an empty
log) and use `/v1/log`; every stream it would be an end of closes `4403 untrusted`:
`/v1/stream/<id>`, `/v1/stream/spare`, and `/v1/connect/<device>` from it or to a machine the
log does not hold. `/v1/machines` lists only trusted machines.

The log decides at once: when an entry adds a device that holds a link, the link is trusted from
then on, with no new socket; when an entry removes a device, each of its sockets, its link,
spares and streams included, closes `4410 removed` (the other end of a stream `1000`). While the
store cannot be read, a socket that needs the log closes `1013 unavailable`.

## Admission by the account

A machine whose hello says `admission: "account"` admits every client whose token is of its own
account. The relay then asks the log nothing about it or its clients:

- `/v1/connect/<device>` from any device of the account, or a page's socket by a ticket for it,
  reaches the machine whether or not the log holds either end; away, it is `4404 offline`, told
  by its row in the account's computers ([Computers](#computers)), never `4403`.
- Its own `/v1/stream/<id>` and `/v1/stream/spare` are taken as a trusted machine's.
- Every stream it is brought begins with the relay's word on the client ([Streams](#streams)):
  `{"client":"member"}` for a client of its account, `{"client":"guest"}` for a guest. A guest
  holds no token, so only a stream that says `member` may let in a key the machine does not
  know.
- `/v1/machines` and `/v1/computers` list it for every token of the account, and `POST
  /v1/ticket` issues a ticket for it.
- Its link is held as trusted without the log. It neither posts a genesis nor asks to join, and a
  log the account has from before is left alone; an entry that removes it, or a client of one of
  its streams, ends none of those sockets (a removal ends only what the log let in).

Every close code and limit stays. The trust given up, plainly: the relay vouches for the account
of each end, since it admitted both tokens, so a relay that lied could attach a device of its own
to such a machine. The stream is still sealed end to end between the device and the machine
(Noise, as for every stream), with the machine's static key taken from the relay's answer
(`noise`). Binding the device's account inside the handshake is a later hardening, not part of
this contract. A person keeps a device off such a machine by signing that device out of the
account, not by the log.

## The link

After the proof the machine sends one text frame, at most 8 KiB:
`{"hello":{"name","hostname","version","noise":"<base64url X25519 public key, 32 bytes>",
"admission","platform"?}}`.
`name` and `hostname` are 1 to 255 characters and `version` 1 to 64, trimmed, without control
characters. `admission` is `"account"` or `"log"` ("Admission by the account"); absent, null or
any other value is a bad hello. `platform` is `"macos"`, `"linux"`, `"windows"` or
`"android"`, what the machine runs on; absent, null or another word is not said. Other keys inside
`hello` are ignored. A hello that is missing after `hello` seconds, unreadable or too long closes
`1007 bad hello`. Once placed, the link's row in the account's computers is written from the
hello with remote access on ([Computers](#computers)); a store that cannot write it closes the
link `1013 unavailable`. A new link of the device replaces the
old one, which is closed `4409 replaced`; a link past the account's machines closes
`4429 limited`. Then the relay sends, as text:

- `{"open":"<stream id>"}`: a client asked for a stream; dial `/v1/stream/<stream id>`.
- `{"throttled":{"retryAfterMs":N}}`: this device went over its byte budget (below), once per
  episode.
- `{"restarting":{"inMs":N}}`, then close `1012 restarting`: dial again in `N` ms.
- `{"log":{"seq":N,"head":"<hex>"}}`: the log's tip, once right after the hello and again after
  every entry taken; a device fetches the entries it lacks with `GET /v1/log`.
- `{"authOk":{"exp":N}}`, `{"enroll":{…}}`: below.

The machine may send `{"auth":…}`, `{"enroll":{…}}`, `{"pairing":{…}}` and `{"paired":…}`
(below); other frames on its link after the hello are read for liveness and otherwise ignored.

## Token renewal

Every socket has one deadline, the `exp` of a token: a link's is that of the latest token its
device sent, every other socket's that of its device's link while it has one, else its own. At
the deadline the socket closes `4401 expired`. One timer per socket, on that moment.

On its link a device sends `{"auth":"<access token>"}` (at most 8 KiB) before the deadline. A
token the relay admits as at admission, of the same account and the same `client_id`, is answered
`{"authOk":{"exp":N}}` and moves the deadline of the device's every socket to `N`; any other
closes the link `4401 token`.

## Enrollment

A new device (N, pending) is trusted by one of the account's trusted devices (A) after the two
compare a code; the relay passes the steps on and never sees the code. Each is a text frame on a
link (or, for a page, on its enrollment socket), `{"enroll":{"<step>":{…}}}`, at most 4 KiB, its
byte strings base64url without padding:

| Step | From → to | Body |
| --- | --- | --- |
| `req` | N → every trusted link | `rid` (16 bytes), `signPub`, `noisePub`, `name`, `platform`, `commit`; the relay adds `from`, N's device id |
| `held` | relay → N | `rid`, `stage`, `leftMs`: the request is kept, where it stands (`waiting`, `accepted`, `revealed`), and the milliseconds to the deadline that now applies to it |
| `acc` | A → N | `rid`, `signer` (A's device id), `eph`, `sig` |
| `rev` | N → A | `rid`, `eph`, `pop`, `entryPop` |
| `done` | A → N | `rid`, `seq` (where A posted N's add) |
| `cancel` | either → the other side | `rid`, `reason`, and with `limited` a `retryAfterMs` (milliseconds until a request is taken again) |

A `req` must name the key N proved, and only a pending device sends one; only a trusted device
sends `acc` (as itself) and `done`; only N sends `rev`. A step that breaks these, does not read,
or names a `rid` it has no part in, is dropped.

**A request is kept, not carried by a socket.** The relay writes each request to its store
(`[store]`: `relay.enrollments` in Postgres) before it answers `held` and before any trusted
device hears of it, with the account, the `rid`, N's device id, the `req` as the relay passes it,
its stage (`waiting`, `accepted`, `revealed`), the one device that accepted and its `acc`, N's
`rev`, its two deadlines as moments of the wall clock, how it ended, and a revision every write
compares and moves, so two relays (or two requests of one) never both change one request. A
socket is only how its steps travel:

- N's socket going (a reload, a closed tab, the network) cancels nothing. N comes back with the
  same `req` (the same `rid` and the same fields) on a new socket and is answered `held` with the
  stage it left at, then the step it missed: the `acc` when the request is `accepted` or
  `revealed`, or the outcome when it ended (`done`, or `cancel` with its reason). A `req` with a
  kept `rid` and other fields, from another device or of another account, is dropped (a page's
  socket closes `4400 enroll`). A second socket of N for one `rid` takes its place; the older one
  closing does not touch the request.
- The relay restarting loses nothing: the stage and the deadlines are the store's, and a deadline
  is a moment, never a span started again.
- A trusted device that links, or that the log has just added, is sent the requests still
  `waiting` (never its own, nor one it declined), and A, linking again, N's `rev` of a request it
  accepted that N revealed. A request that comes while a device links may reach it twice, by that
  replay and by its own broadcast: a device answers a request by its `rid`, once.

The first `acc` takes the request, decided in the store (of two racing, one is taken): the other
trusted links are sent `cancel accepted`, and so is a later `acc`; an `acc` for a `rid` unknown
or ended is answered `cancel timeout`. After its `rev` N is bound to that one A and that one
exchange: no other `acc` and no other `eph` is ever passed for the `rid`.

**The add and the outcome are one write.** A adds N with `POST /v1/log` naming the request,
`{"entry":"…","rid":"<base64url>"}`: the relay takes the entry only when it adds N's device, A is
the device that accepted, N revealed and the request is still live, and writes the entry and the
request's end (`done` at the entry's `seq`) in one transaction, checked against the request's
revision; N is then sent `done`. A request that changed meanwhile (N cancelled, it timed out) is
`400 {"error":"enrollment"}` and nothing is written; one whose deadline came is ended `timeout`
by that post and both sides told, so N does not go on showing its code; an entry the log refuses ends the request
`trust_conflict` on both sides. A `done` step A sends after is not passed again. An A that posts
without the `rid` (a device before this contract) has its `done` passed once the log holds N.

A request ends once, and how it ended is kept for `enroll_outcome` (10 minutes) so an N that
comes back late is told rather than left waiting:

| Reason | Said by | When |
| --- | --- | --- |
| `done` (the step) | A | A posted N's add; the relay holds the entry in the log before it passes `done` |
| `denied`, `mismatch`, `commitment` | A | a person said no; the code typed was not the one shown; N's key did not match its commitment (N says `commitment` too, when A's `acc` does not hold) |
| `user` | N | N's person gave up (a `cancel` N sent, never a socket that went) |
| `busy` | A | this device is in another enrollment now; told to N only when no other trusted device holds a link that has not declined |
| `timeout` | relay | not done within `enroll_request` (5 minutes) of the `req`, or no `rev` within `enroll_reveal` (60 s) of the `acc`; once N revealed, the person typing the code has the rest of the 5 minutes |
| `accepted` | relay | told to a trusted device that was not the first |
| `approver_gone` | relay, A | the A that accepted can no longer finish (it was removed from the log, or it says it lost the exchange) |
| `unavailable` | A | this device cannot take requests now (it is not signed in, its log does not agree); told to N only when no other trusted device holds a link that has not declined |
| `trust_conflict` | relay | the add A posted for the request was refused by the log's rules |
| `limited` | relay | the bounds below; `retryAfterMs` says when a request will be taken again |

A `busy` or `unavailable` from a trusted device before any accept declines the request for that
device alone: it is not sent the request again, and the request ends with that reason only when
every trusted device holding a link has declined. Any other `cancel` from a trusted device before
an accept (`denied`, `mismatch`, `commitment`) ends the request; after the accept only A's ends
it. N's `cancel` ends it whatever its stage, and both sides are told the reason N gave. A `cancel`
from any other pending device is dropped. Every end is kept for `enroll_outcome` and the store
forgets the request after that; nothing sweeps it.

**Bounds**, kept in the store (`relay.enroll_bounds`) and judged when a request comes: a `rid`
lives `enroll_request`; an account makes at most `enroll_requests` (10) *new* requests in
`enroll_window` (10 minutes) and one device at most `enroll_requests_per_device` (5), a request
resumed counting nothing; `enroll_refusals` (3) refusals by a trusted device (`denied`,
`mismatch`, `commitment`) in the window block the account's new requests for `enroll_block`
(1 hour), each refusal counted once, when it ends its request. A `cancel` N sent, whatever its
reason, `user`, `timeout`, `limited`, the reasons a device declines with and a socket that went
count as nothing. A request past the bounds is answered `cancel limited`
with `retryAfterMs`, and is not kept.

## Pages

A page (a browser) is a device of the account like a machine (`browser` in its trust log), with
its own Ed25519 key, but it never holds a link: it reaches a machine and enrolls, nothing more.
The relay serves pages only with `[[relay.pages]]` in its configuration: one table per pages' client
(none of `clients`), each with the origins served for that client alone. The Web's page comes
through Localix Code's session service (`code-web`, `https://code.localix.ai`); the installed
app signs in itself and presents its own token (`localix-web`; its own page's origin is
`https://tauri.localhost` on Android and `tauri://localhost` on macOS, where a WebView has no
`https` origin: no site in a browser can have that one, so serving it lets in nothing a program
could not ask with no `Origin` at all).

- **Its token** is the issuer's for a pages' client, with the relay's address as `aud`. The Web's
  page never holds it: Localix Code's session service does ([SESSION.md](SESSION.md)), and asks
  the relay for the page; the app holds its own. The token is taken for `GET /v1/machines`, `GET
  /v1/computers`, `DELETE /v1/computers/<device>`, `GET /v1/log`, `POST /v1/ticket` and `POST
  /v1/renew`, and nothing else (`PUT` and `DELETE /v1/machines/self` are a machine's, `401`): `/v1/link` and `/v1/stream/*` answer
  `401`, `POST /v1/log` `403` (a page's entry is written by the device that approves it). A
  device's token at `POST /v1/ticket` or `/v1/renew` is `401`.
- **Its origin.** A request that carries `Origin` is answered only when the relay serves that
  origin: a plain request, a preflight or an upgrade from another is `403`. An origin is served
  for the client it is listed under alone: a page's token from an origin listed under another
  pages' client is `403` on every endpoint, its ticket included. An answer to a served
  one names it in `Access-Control-Allow-Origin` (never `*`) with `Vary: origin`; a preflight
  (`OPTIONS`) is `204` with `Access-Control-Allow-Methods: GET, POST, PUT, DELETE`,
  `Access-Control-Allow-Headers: authorization, content-type` and a max age of 600 s. A request
  with no `Origin` (a daemon's) passes as before.
- **A ticket.** A browser's WebSocket cannot carry `Authorization`, so a page's socket carries a
  ticket in its address. `POST /v1/ticket` with a pages' bearer, naming an origin served for its
  client in `Origin` (the page's own, which the session service passes on; none is `403`), asks `{"purpose":"connect","device":"<id>"}` or `{"purpose":"enroll"}` (anything else,
  or over 1 KiB, `400`) and is answered `200 {"ticket":"<base64url of 32 bytes>","expires_in":30}`.
  A machine the account's log does not hold is `403`, unless it admits by the account. The relay keeps only the ticket's SHA-256,
  with the account, the SHA-256 of the bearer, its client and `gid`, the purpose, the machine and
  the origin that asked, so a ticket of one client never opens a socket as another's;
  it lives 30 s or to the bearer's `exp`, whichever is first; at most 4096 are held (past that,
  `503` until some are used or expire). Tickets are never logged.
- **A page's socket**, `/v1/connect/<device>?ticket=…` or `/v1/enroll?ticket=…`, offers the
  subprotocol (`426`) and carries no bearer. The ticket is taken out at once, whatever comes of
  it, so it opens one socket: unknown, used or past its life is `401`; issued for another purpose,
  machine or origin `403`. Then the challenge and the proof are the admission's, the signature
  over the SHA-256 of the bearer the ticket was issued for. Whether the page and the machine are
  in the log is read after the proof (`4403 untrusted`; nothing is read for a machine that admits
  by the account), and a page's stream to a machine is a client's stream as below.
- **`/v1/enroll`** carries the page's own enrollment and nothing else: the page sends `req`, then
  `rev` once a device accepted, or `cancel`; the relay sends it `acc`, `done` or `cancel`, passed
  as for a pending link. A step that is not the page's, not for its own request, or out of turn, a
  second request, a binary frame or anything else closes the socket `4400 enroll`. The page's
  `req` is answered `held` (and, resumed, the step it missed) as in "Enrollment". A `rev` not
  sent within `enroll_reveal` (60 s) of the `acc`, or an enrollment not done within
  `enroll_request` (5 minutes), is told `cancel timeout` on both sides, those moments being the
  request's own, never restarted by a new socket; a `done` or a `cancel` closes the socket
  `1000`. A page's socket that goes with its request in flight (a reload, a
  closed tab) cancels nothing: the request is kept ("Enrollment"), and the page takes it up again
  on a new socket with the same `req`. A page holds one such socket: a newer one of the same device
  closes the older `4409 replaced`.
- **A page's deadline.** A page's socket ends at the `exp` of the token its ticket was issued
  for (`4401 expired`), and a page holds no link to renew on. `POST /v1/renew` with the pages'
  bearer, the same account's, and `{"device":"<32 hex>"}` moves the deadline of every socket that
  device opened by a ticket to this token's `exp` and answers `200 {"exp":N}`; a device with no
  such socket is `200` too, with nothing moved. The session service asks it for a page a minute
  before the deadline; a stream to a machine thus lives as long as the person stays signed in.
- **Its grant.** The issuer names the sign-in a token was issued under in its `gid` claim (the
  grant's id, Localix ID's `docs/CONTRACT.md` section 5). A ticket keeps the `gid` of the bearer
  it was issued for, and a page's socket opened by it is held to that grant: `POST /v1/renew`
  with a token of another grant for a device whose sockets were opened under one is
  `403 {"error":"grant"}` and moves nothing. When the session of a grant ends (its person signs
  out, or the issuer says so), every socket opened under it closes `4401 token`, and so does one
  still opening then: a ticket not used yet, or a proof not given, is answered with that close
  once the proof is given, and the machine is asked nothing. Another sign-in is another grant. A
  token without `gid` binds nothing.

### A bound token (planned, not served yet)

The app (client `code-app`, a public `program` client) will present DPoP-bound tokens (RFC 9449):
an access token carrying `cnf.jkt`, the SHA-256 thumbprint of the app's own P-256 key, and with
each request a `DPoP` header, a JWT signed by that key (`typ: dpop+jwt`, `alg: ES256`, the public
key in `jwk`) with `htm` the request's method, `htu` the endpoint's address without query,
`iat` within 60 s of the relay's clock, a `jti` not seen in the last 5 minutes, and `ath` the
base64url SHA-256 of the access token. The relay will take a `code-app` token only with a proof
that holds, on the HTTP endpoints and on every upgrade (the proof on the upgrade's request), and
`401` with `WWW-Authenticate: DPoP error="invalid_dpop_proof"` otherwise; a link's `auth`
renewal will carry `{"auth":"<token>","dpop":"<proof>"}` with `htm` `GET` and `htu` the link's
address. Until the relay serves it, `code-app` is not on `clients`, and its tokens are refused as
any client's not listed.

## Guests

A device outside the account (a phone pairing by a code, or one paired with a machine by a code
before) holds no token, so the relay routes it by what the machine said on its link. While the
machine holds an invite, it names the invite's nameplate on its link, at most 256 bytes:

```json
{ "pairing": { "expiresInMs": 600000, "nameplate": "0121137c3eb14b8d52a51d92c8b59e12" } }
```

and withdraws it once a pairing takes the invite: `{"paired":"<nameplate>"}`. An invite is held
for `expiresInMs` (at most an hour), until it is withdrawn, or until the link ends, whichever is
first; a link holds at most 16 at once, and one more is not held. Nothing is answered.

A guest's socket offers the subprotocol (`426` without it) and carries no token, ticket or
proof; the relay sends it no challenge:

- `GET /v1/pair/<nameplate>` is routed to the machine whose link holds that nameplate now, and the
  nameplate is taken: the first socket on it is the only one (a code pairs once). None held is
  `4404 no_pairing`.
- `GET /v1/reach/<device>` is routed to that machine while it holds its link, else `4404 offline`.

Either is then a client's stream to the machine as in [Streams](#streams): its spare, or `open` on
its link and its dial, and the machine's end is held to the log as any. The machine is told first
that the client is `{"client":"guest"}`. The machine's own handshake is the guest's whole
admission: it lets in only a key it holds a device for, or a pairing that proves the code. The
relay learns the nameplate and nothing of the code. A guest's streams and bytes count under its
address (an IPv4 address mapped into IPv6) on that machine, as a device's under its key, so
`streams_per_device` and the byte budget bound guests too; what an address does on one machine
uses up nothing of it on another, since many people may come from one address. The address is the
connection's peer or, when that is one of `trusted_proxies`, what the proxy says: the one address
in `client_ip_header` when that is set (the peer when the header is absent, repeated or not one
address), else the rightmost address of `X-Forwarded-For` that is not a trusted proxy's. A header
from any other peer is ignored. The server speaks no TLS, so with an https `url` a proxy stands in
front and must be named, or its address would stand for every guest's: `trusted_proxies` empty
then stops the start. The header named must be one the proxy sets itself on every request, over
whatever a client sent. Anyone may dial as a guest, so a machine takes one only while it holds
fewer than three quarters of its `streams_per_device` (24 of 32): the last quarter waits for the
devices of its account, which guests can never keep out. A guest past that is `4429 limited`.

## MCP servers

An MCP server (localixd's `code-mcp`) acts for a person on their computers. The person approves an
MCP client at the issuer for the server's own address, and the client's token names that address
as its `aud`, not the relay's; the server passes it on to reach the person's machines. With
`[relay.mcp]` the relay takes a token whose `aud` is one of `resources`, of any client the issuer
registered and whose `sub` is a person, for these alone:

- `GET /v1/machines` and `GET /v1/computers`, by the bearer.
- `GET /v1/connect/<device>`, when the device that gives the proof is one of `devices`: the MCP
  servers' own. From any other device it closes `4403 untrusted`, before the machine is asked
  anything: the token says what the person let the server do, and one who merely holds it, the
  client included, is not the server.

`code-mcp` prints its device id when it starts (`device <id>`). The id is that of the key made from
`MCP_SERVER_KEY` (32 bytes in hexadecimal); without that variable the key, and so the id, is new at
every start, so a server named here has it set. `resources` with no `devices` stops the start.

## Machines

`GET /v1/machines` with the bearer token (no proof; a device's or a page's) answers `200`, `Cache-Control: no-store`,
`application/json`: `[{"device","name","hostname","version","noise","since"}]`, the account's
machines on their link that the log holds or that admit by the account, `since` the unix seconds
the link came, `noise` base64url. A refused token is `401` as above.

## Computers

The relay keeps, per account, a row per machine that outlives its link: `device`, `name`,
`hostname`, `platform`, `version`, `admission`, `remote` (whether its remote access is on, as it
last said) and `seen` (the unix seconds its link was last held), in `[store]` (`relay.computers`
in Postgres). A link that opens upserts its row from the hello with `remote` true; a link that
ends leaves the row, `seen` set then. Both are events of the link's own life: nothing sweeps the
rows. An account holds at most `machines_per_account` rows; a new machine past that takes the
place of the row away longest (the oldest `seen` of a machine not on its link).

A request with the bearer alone carries no proof, so a machine is known by its token's grant (the
`gid` claim, "Its grant" under [Pages](#pages)): the grant of the token its link opened with.

- `PUT /v1/machines/self`, the machine's bearer (a device's token), body `{"remote":false}` or
  `{"remote":true}`, at most 1 KiB: `204`. The machine says its remote access was turned off (it
  then closes its link itself) or on (before it dials; the hello turns it on again anyway). `401`
  for a refused token, a page's included; `404` when no row is of the token's grant; `400` for
  another body.
- `DELETE /v1/machines/self`, the machine's bearer: the row of the token's grant goes (the machine
  signed out, or its person removed it): `204`, also when there was none.
- `DELETE /v1/computers/<device>`, the bearer of any device or page of the account: the person
  takes a computer off the list from another device: `204`, also when there was none; a machine
  on its link is refused `409` (turn it off or sign it out there).
- `GET /v1/computers`, the bearer alone (a device's or a page's): `200`, `Cache-Control:
  no-store`, `application/json`: `[{"device","name","hostname","platform","version","admission",
  "remote":bool,"online":bool,"seen":N,"noise"?,"since"?}]`, every row of the account, in no
  order; `platform` is null when the machine did not say; `online` is true while its link is
  held, and only then are `noise` and `since` (as in `/v1/machines`) present. The answer names
  the list's revision in the header `Revision`: an opaque word (16 hexadecimal characters) that
  changes whenever the list would, rows in the order of their device ids.
- `GET /v1/computers?wait=<revision>` (a revision is 1 to 64 letters and digits; another `wait`,
  or two, is `400`) answers at once, as above, when the list's revision is another. Otherwise the
  request is held until the list changes, then answered `200` with the list and its new revision;
  or, when `computers_wait` seconds pass first, or its token's `exp` comes first, `304` with the
  same revision and no body. A change wakes the account's held requests from where it is made: a
  link of the account that opens or ends, `PUT /v1/machines/self`, `DELETE /v1/machines/self`
  and `DELETE /v1/computers/<device>`; nothing else wakes one but its own deadline, and another
  account's change never does. An account holds at most `computers_held` requests at once; one
  more is `429`. `/metrics` counts the requests held (`relay_computers_held`). A page's answer
  from a served origin exposes `Revision` (`Access-Control-Expose-Headers: revision`).

Each answers `503` while the store cannot be reached.

## Streams

`/v1/connect/<device>` from a client, once proven: a device the account's log does not hold,
another account's included, is `4403 untrusted`, and so is a client the log does not hold; a
trusted machine not on its link is `4404 offline`. A machine that admits by the account is
reached by every client of its account, and away is `4404 offline` ("Admission by the
account"). If the machine holds a spare, the client is
paired with it at once and the link hears nothing; otherwise the link is sent `open` and the
client waits up to `pairing` seconds for the machine to dial `/v1/stream/<id>` with the same
device, else `4404 offline`. A dial of an id the device was not sent is `4404 offline` too.

**The relay's word on the client.** The relay's first frame to the machine's end of every stream
it pairs, before any binary frame, is one text frame: `{"client":"member"}` when the
client was admitted by a bearer token or a page's ticket of the machine's own account,
`{"client":"guest"}` for `/v1/pair` and `/v1/reach`. It goes on the stream's own socket, for a
spare taken and for a dialled stream alike, and nothing of the client is read before it is sent,
so bytes the client sent before the machine's end was there follow it.

`/v1/stream/spare` needs the device's link (`4404 offline` without one). The newest spare of a
device is kept; an older one is closed `1000`, as is a spare whose link goes, and a spare that
sends data before a client takes it.

A paired stream carries binary frames both ways, unchanged and in order. A text frame closes its
sender `1003 binary frames only` and the other end `1000`; a frame over `max_frame_bytes` closes
its sender `1008 message too large` and the other end `1000`. An end that closes with `1000` or a
code of `4000` to `4999` closes the other with the same code and reason, as it sent them: that is
how a machine tells a device why it will not serve it (`4400 e2e_failed`, `4403 revoked`, `4426
update`), which the device reads as a hint only, since a relay could forge it. An end that closes
with any other code, or drops, closes the other `1000`.

## Liveness

Every socket that is proven is pinged (a WebSocket ping) when `ping` seconds have passed since the
last ping; any frame from the peer, a pong included, counts as heard. `silence` seconds without a
frame closes `1001 silent`. A stream's two ends are watched apart.

## Limits

- `streams_per_device` (32): streams a device of an account is an end of, a stream waiting for its
  machine included; one more closes the new socket `4429 limited`. The machine and the client both
  count. A device signed in to several accounts at once (a server that acts for many people)
  counts in each apart: its streams and its bytes in one account never use up another's. A guest
  is of no account and counts under its address on each machine apart, and a machine's last quarter of places is never
  a guest's ([Guests](#guests)).
- `machines_per_account` (16): links of one account; one more closes `4429 limited`. It also
  bounds the account's computers' rows ([Computers](#computers)), and the pages of one account
  enrolling at once: `/v1/enroll` of one device more closes `4429 limited`, while a device that
  holds such a socket takes its own place again.
- `bytes_per_second` (8 MiB) and `burst_bytes` (32 MiB): a token bucket per device of an
  account, or per guest, over the bytes it sends on its streams. A frame always passes whole; one the bucket cannot cover leaves the
  device in debt, and the relay reads none of its streams again until the debt is paid. The first
  time in an episode (until the bucket is full again) its link, if it has one, gets `throttled`
  with the wait.
- `max_frame_bytes` (64 KiB): one message on any socket; a stream's frame is one record of its
  channels (localixd `docs/channels.md`, "Records"), which is at most that.
- `connections` (10000): open sockets; past it, `503`.

## Restarts

On SIGTERM or SIGINT the relay drains: new sockets are `503`; each link is sent `restarting` with
`inMs` drawn at random below `restart_spread` seconds, so machines come back apart, then closed
`1012`; spares are closed `1012`; streams carry on. When the last stream ends, or after `drain`
seconds, what is left is closed `1012` and the process exits 0.

## Close codes

| Code | Reason | When |
| --- | --- | --- |
| HTTP 304 | | `GET /v1/computers?wait=` whose list did not change before its deadline |
| HTTP 400 | | an entry refused, `{"error"}`; a body of `PUT /v1/machines/self` that is not `{"remote":bool}`; a `wait` that is not one revision |
| HTTP 401 | | no token, or one refused; a page's ticket unknown, used or expired; a device's token where the pages' is asked |
| HTTP 403 | | an origin not served; a page's token writing the log; a ticket for another purpose, machine or origin, or for a machine the log does not hold |
| HTTP 404 | | an unknown path, an id that is not 32 hex; `PUT /v1/machines/self` with no row of the token's grant |
| HTTP 409 | | an entry built on a stale tip; `DELETE /v1/computers/<device>` of a machine on its link |
| HTTP 426 | | not a WebSocket upgrade offering `localix-relay.v2` |
| HTTP 429 | | past `computers_held` requests for the computers held at once |
| HTTP 503 | | the issuer's keys not read yet, or over an hour ago, `connections` reached, a drain, the store down |
| 1000 | | the other end of a stream went; a spare replaced, let go or sent data |
| 1000, 4000–4999 | as sent | the other end of a stream closed with this code and reason, passed on |
| 1001 | `silent` | nothing heard for `silence` seconds |
| 1003 | `binary frames only` | a text frame on a stream |
| 1007 | `bad hello` | no hello in time, or one that cannot be read |
| 1008 | `message too large` | a frame over `max_frame_bytes` |
| 1012 | `restarting` | the relay restarts |
| 1013 | `unavailable` | the store cannot be read |
| 4400 | `enroll` | a page's enrollment socket sent a frame it may not |
| 4401 | `token` | a renewing token refused; the session a page's socket was opened under ended |
| 4401 | `expired` | the deadline of the device's latest token passed |
| 4403 | `proof` | the proof is wrong or late |
| 4403 | `untrusted` | a stream of a device the log does not hold, to a machine that does not admit by the account; a stream asked with an MCP resource's token from a device that is not a named MCP server's |
| 4404 | `offline` | a trusted machine away; an id not this device's; a guest's machine not on its link |
| 4404 | `no_pairing` | no link holds a guest's nameplate now |
| 4410 | `removed` | the log removed the device |
| 4409 | `replaced` | a newer link of the device, or a newer enrollment socket of the page |
| 4429 | `limited` | streams per device of an account or per guest, a machine's places open to guests, machines per account, or pages of an account enrolling at once |

Every close is the closing handshake of RFC 6455 (section 5.5.1): the relay sends its close frame and
holds the connection, reading and dropping what comes, until the peer answers with its own close
or 5 s pass. A peer that had not read the close yet and was still sending (a pong) thus still reads
the code: a connection dropped at once would be reset under it, and the close thrown away unread.
When what comes cannot be read as frames (the rest of a frame refused by its header), the relay ends
its side of the connection and drains the bytes until the peer ends its own, within the same 5 s.

## What the relay sees and logs

It sees the account, device ids, public keys, the hello's names, the trust log (signed entries
naming devices, keys and their names), the enrollment steps (never the code), the account's
computers and the grant (`gid`) each machine's link opened with, frame sizes and times, and IP
addresses; never what a stream carries. Logs carry the endpoint, the first 8 characters of an id,
close codes and refusal reasons, never a hello, a token, a ticket or a frame; a guest that got no
stream is named by its endpoint alone (`pair`, `reach`). A bearer token
refused names the endpoint and the reason, and, when a key the relay holds signed it (an expired
token, another client's), the client it was issued to and the device whose link is up under its
grant, as the relay holds it in memory (no device when none is up): a refused request never costs
a read of the store. A refusal or an end a person meets as a failure (a token refused, a proof that failed, no
stream, a link ended by its token or the log) is a `warn`; a request with no token at all and an
end as it should be (a client left, a link replaced, a restart) are `info`; the store or the
issuer failing is an `error`.

With `CODE_SENTRY_DSN` set, the log's `error` events, a panic and the error the server stopped on
go to that Sentry project (release `code-server@<version>`), nothing below `error`, with no
default personal data (`send_default_pii` off) and no request attached; unset or empty, no client
is made, and a value that is not a DSN stops the start. `/metrics` counts sockets by endpoint,
open sockets, refusals by reason, bytes, streams paired and open, replacements and machines on
their link, with no id.

## Configuration

The relay and the session service ([SESSION.md](SESSION.md)) are one binary, `code-server`, with
one file: `code-server --config <file.toml>` serves both on `bind`, the relay under `relay.url`'s
path and the session service under `session.path`; `code-server migrate` brings both contexts'
Postgres schemas to head with `CODE_SERVER_DATABASE_OWNER_URL` and stops. Unknown keys are
refused, and so is a pages' client named twice or an origin listed under two; times are seconds.
One process serves a database: on Postgres it takes a session-level advisory lock at start on
a connection of its own and holds it while it serves, so a second process on the same database
stops before it listens (it says another serves the database), and a process whose lock
connection ends drains and stops with an error. What a process holds in memory (the links, the
streams, the pages' tickets, the tokens it holds) is so the whole truth. It is replaced by
stopping it first (the deployment's `Recreate`), its drain sending the machines away for a
moment ("Restarts"); the listen backlog is 511, so the machines coming back at once are not
dropped at the door.

`GET /ready` (outside both paths, for the deployment's probe) is `200 ready` while both stores
answer and no restart has begun its drain; `503` else.

```toml
issuer = "https://id.localix.ai"         # whose access tokens are taken, and the session's issuer
bind = "0.0.0.0:8080"
metrics_bind = "127.0.0.1:9464"         # loopback only; both contexts' metrics

[relay]
url = "https://code.localix.ai/relay"   # the address: the tokens' aud, the proof's binding, the endpoints' prefix
clients = ["localixd"]                  # client_id allow-list
trusted_proxies = ["10.0.0.0/16"]       # addresses and CIDRs of the proxy in front, whose word on a guest's address is taken; required with an https url
client_ip_header = "CF-Connecting-IP"   # optional: the header it names the client in, one address; without it X-Forwarded-For

[[relay.pages]]                         # optional, one per pages' client: without any no page is served
client = "code-web"                     # the session service's client, never one of `clients`
origins = ["https://code.localix.ai"]    # https://host[:port], http on a loopback host, or tauri://localhost; each origin under one client

[[relay.pages]]
client = "localix-web"                  # the installed app's own sign-in
origins = ["https://tauri.localhost", "tauri://localhost"]

[relay.mcp]                             # optional: MCP resource URLs admitted on read/connect endpoints ("MCP servers")
resources = ["https://mcp.localix.ai/computer"]
devices = ["34750f98bd59fcfc946da45aaabe933b"]  # required with resources: the device ids of the servers behind them

[session]                               # SESSION.md, "Configuration"
client = "code-web"
origin = "https://code.localix.ai"
path = "/auth"

[store]                                 # required: where the trust logs, computers and sessions are kept
kind = "postgres"                       # or "memory", gone when the process exits
relay_max_connections = 10              # optional, postgres only: the relay's pool
session_max_connections = 10            # optional, postgres only: the session service's pool
acquire_timeout = 5                     # optional, postgres only

[limits]                                # optional; the defaults
streams_per_device = 32
machines_per_account = 16
bytes_per_second = 8388608
burst_bytes = 33554432
max_frame_bytes = 65536
connections = 10000
enroll_requests = 10
enroll_requests_per_device = 5
enroll_refusals = 3
computers_held = 8                      # requests for the computers an account holds at once

[relay_timing]                          # optional; the defaults
proof = 10
hello = 10
ping = 15
silence = 60
pairing = 10
drain = 30
restart_spread = 10
keys_refetch = 30
enroll_request = 300
enroll_window = 600
enroll_block = 3600
enroll_reveal = 60
enroll_outcome = 600
computers_wait = 25                     # the longest a request for the computers is held

[session_timing]                        # optional; SESSION.md, "Configuration"
```

With `kind = "postgres"` the relay reads `RELAY_SERVER_DATABASE_URL`, the runtime role `code_app`
of Localix Code's database `code`: it reads and writes the trust logs (`relay.trust_entries`),
the enrollments and their bounds (`relay.enrollments`, `relay.enroll_bounds`), the account's
computers (`relay.computers`), the pages' one-time tickets (`relay.tickets`, kept as their
digest, at most 256 live for an account, so a ticket asked of one process opens a socket at
another) and nothing else,
and serving never migrates. `code-server migrate` applies the migrations this binary
embeds (`crates/relay-postgres/migrations`, AGENTS.md "Migrations") as the database's owner; a
schema other than the one the binary was built for stops the start. The log is cached in the
process; every write is a compare-and-swap on the log's place, so two writers never both take one.

The issuer gives `localixd` the relay as a resource (its client `localixd` lists the relay's
address among its `resources`), and the daemon gets the relay's token by a refresh naming it
(RFC 8707 `resource`). The pages' client (`code-web`, Localix Code's session service) is given the
same resource, and the service gets the token for the relay the same way; the Web's page holds
none. The app's client (`localix-web`) is given it too, for the app's own sign-in.

## Vectors

The proof and the device id, held byte for byte by `crates/relay-domain/src/proof_tests.rs`,
`crates/relay-crypto/src/token_tests.rs`, `tests/acceptance/relay/admission.test.mjs` and the
daemon's own tests. Secret key 32 bytes of `0x01`, challenge 32 bytes of `0x02`, address
`https://relay.example`, token `t.e.st`:

| | |
| --- | --- |
| public key | `8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c` |
| device id | `34750f98bd59fcfc946da45aaabe933b` |
| SHA-256(token) | `3ad70a1f1ee563223b83dc5b92d7f992d3e35eaad91079a3797c4135c1ca054c` |
| message | `6c6f63616c69782d72656c61792f312070726f6f6600001568747470733a2f2f72656c61792e6578616d706c65` `0202020202020202020202020202020202020202020202020202020202020202` `3ad70a1f1ee563223b83dc5b92d7f992d3e35eaad91079a3797c4135c1ca054c` (one string, split for width) |
| signature | `7b4b9b744100453984d0bc94e83f809d01c39c5c680d4bdda785742bd5f6257246e6f8ac88d98de569485ceddc145970cef2115378d2ba501eb0b5ab5048d206` |
| challenge, base64url | `AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI` |
| public key, base64url | `iojj3XQJ8ZX9UtstPLpdcspnCb8dlBIb83SIAbQPb1w` |

The trust log's entries and the enrollment's code, held by `crates/relay-domain/src/trust_tests.rs`,
`enroll_tests.rs` and `tests/acceptance/relay/vectors.test.mjs`. Device A's secret key is 32 bytes
of `0x01`, B's of `0x02`, enrollment key K's of `0x03`; Noise keys 32 bytes of `0x11` (A) and
`0x12` (B); log id 16 bytes of `0x0a`. The entries' full bytes are in `trust_tests.rs`. The
enrollment has B (`vps`, `linux`) as the new device and A accepting, ephemeral X25519 keys 32
bytes of `0x21` (B) and `0x22` (A).

| | |
| --- | --- |
| key id A | `34750f98bd59fcfc946da45aaabe933b` |
| key id B | `6a3803d5f059902a1c6dafbc9ba47292` |
| key id K | `b62e867fa2f33afe62d5d6b1642e1621` |
| genesis A, hash | `7dd75034de97ce5ba3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c` |
| add B by A, hash | `8e1af80c9c01ed93f6649ff46b44ba37094ed4929c1595d241ade9b8d98d6c70` |
| rename B `box`, hash | `0aaa7de0d84854d54c5a7059207d9fb5b5156cb08fdb9826dd517fa6ce902a77` |
| remove B, hash | `357bca15a18dd1740414d7162f94e01c995e8590b7e463beeea070744dedc8fc` |
| enrollment key K (`ci`, expires 1767225600), hash | `3e5aa61f4de7e2aefba3df1f0ea3ee2ae7dfecdcb98e2f9cacef2d8072b677fd` |
| add B by K, hash | `bde4b241cdab610b684118cf79a5b1eeded3383c232677c50000d8ee55ca58a0` |
| enrollment `rid` 16 × `0x0b`: commit | `6f6be184ae63408c41fbefbab69cbb79a71afd503013692a4b0937b5c4dac34e` |
| transcript T | `7a69a129f2185f8af289e794daf7298913b0f9cea8d0f36b3058c45b198e302d` |
| code | `659230` |

## Standards

| Part | Follows | Where it departs, and why |
| --- | --- | --- |
| Sockets | WebSocket, RFC 6455 (its closing handshake, section 5.5.1); codes 4000 to 4999 for the relay's own reasons | |
| Tokens | JWT access tokens, RFC 9068; the relay's address as the audience, RFC 8707; JWT best practices, RFC 8725 (RS256 alone, `kid` required); the issuer's JWKS, RFC 7517 | |
| A device's proof | | Its own: the relay's fresh challenge signed with the device key over the token's digest (Admission, 3), fresher than a DPoP proof's window (RFC 9449) and bound to this relay's address |
| Refusals | Problem details, RFC 9457 (`application/problem+json`), the relay's word kept as the extension member `error`; `Retry-After`, RFC 9110 10.2.3, on `503` and `429` | A WebSocket's refusal after the upgrade is a close code, not a body |
| What streams carry | Nothing of the relay's: localixd `docs/channels.md` (channels with credit after RFC 4254 and RFC 9000) | |

## Choices this contract makes

Where the protocol note left a point open, the relay does this:

- A plain request to a WebSocket endpoint is `426`, as a missing subprotocol is; `503` while no
  issuer key is known, while at `connections`, and during a drain.
- The relay reads nothing of a stream's frames, not even the first byte of the encrypted
  channel's header: the stream is opaque to it.
- The hello's failures close `1007 bad hello`; text on a link after the hello is ignored.
- A stream waits `pairing` seconds for its machine, then `4404`; stream ids are 128 random bits as
  32 hex.
- The throttle never drops or splits a frame: it stops reading the device's streams until the
  bucket is paid back.
- During a drain, streams run until they end or `drain` passes; spares close `1012` at once.
- An enrollment key counts as expired from the second its `expires_at` names (`now >=
  expires_at`); an empty log's head is 64 zeros; the log's id and head travel as hex, entries as
  base64url.
- A device outside the log, another account's included, is `4403 untrusted` on `connect`: the
  log answers for every device, so being away (`4404`) is told only of a trusted one.
- The store down closes a socket that needs the log `1013 unavailable`, and `/v1/log` is `503`.
- An `acc` for a `rid` unknown or past its time is answered `cancel timeout`; requests waiting
  are passed again to a device trusted later.
- A hello's `admission` of another word is a bad hello, since it decides who reaches the machine;
  a `platform` of another word is read as not said, since it only picks a picture.
- A bearer with no proof is known as a machine by its grant (`gid`), the grant its link opened
  with; a token without one is no machine's (`PUT /v1/machines/self` `404`).
- A stream's first frame to the machine is the relay's word on its client.
- A computer is `online` while its link is held on this relay; its row's `seen` is written when
  the link opens and when it ends, never on a timer.
