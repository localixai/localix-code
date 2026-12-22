# The session contract, `localix-code-session/1`

The session service signs a person's browser in to Localix Code. It is Localix Code's, in this
repository's `server/`, a context of its own beside the relay ([RELAY.md](RELAY.md)): the two
share no crate but two helpers of no context (`shared-postgres`, `shared-jws`), and one binary,
`code-server`, serves both. The service reaches the relay in that process: what this file calls
the relay's `GET /v1/machines` (or `/v1/computers`, `/v1/log`, `/v1/ticket`, `/v1/renew`) is
that endpoint's own operation, asked with the account's token for the relay, with no HTTP hop. It is an OpenID
Connect client of Localix ID (`code-web`, a `web_server`: confidential, with a secret) and holds
the account's tokens itself. The page at code.localix.ai never sees a token: its browser holds
one cookie, and asks this service for the four things a page needs of an account: who is signed
in, the account's machines, the account's trust log, and a ticket for one socket at the relay.

Why a service and not tokens in the page: a client of Localix Code reaches a person's own
machines, so a stolen refresh token is worth those machines. Here a script injected into the page
can still act while the page is open (ask for a ticket), but it cannot carry the sign-in away,
and the sign-in ends everywhere when the account says so (the issuer's back-channel).

What stays the page's own, and never comes here: its device keys (Ed25519 and X25519, kept
unextractable in the browser), the check of every trust-log entry, the proof it signs for the
relay, and the encrypted channel to a machine. This service is no proxy of the relay: it passes
the three reads below and nothing else, and it never sees what a stream carries.

This file states the wire exactly; `tests/acceptance/session/` holds the service to it over HTTP
against a stand-in issuer, with the real relay of the same `code-server`.

## Address

The service answers under the page's own origin, at the configured `path`, `/auth`:
`https://code.localix.ai/auth/…`, or `http://localhost:8787/code/auth/…` on the local stand, where
the proxy in front passes the path whole (`path = "/code/auth"` there). Its **origin** is the
page's (`https://code.localix.ai`); every answer is for that origin alone and none carries a CORS
header. A path outside the table is `404`; a method an endpoint does not take is `405`. The table
names the endpoints under `/auth`; on another `path` they move with it.

| Endpoint | Who | What |
| --- | --- | --- |
| `GET /auth/signin` | the browser, by navigation | starts a sign-in at the issuer |
| `GET /auth/callback` | the browser, sent back by the issuer | ends it: the session's cookie |
| `GET /auth/session` | the page | who is signed in, or that nobody is |
| `GET /auth/machines` | the page | the account's machines on their link (the relay's list) |
| `GET /auth/computers` | the page | the account's computers, on their link or away (the relay's list) |
| `DELETE /auth/computers/<device>` | the page | that computer taken off the account's list at the relay |
| `GET /auth/log?after=<seq>` | the page | a page of the account's trust log (the relay's bytes) |
| `POST /auth/ticket` | the page | a ticket for one socket at the relay, and what its proof signs |
| `POST /auth/keep` | the page | moves the deadline of the page's sockets at the relay |
| `POST /auth/signout` | the page | ends the session here and its grant at the issuer |
| `POST /auth/backchannel` | the issuer | the account's session ended: end ours |
| `GET /auth/ready` | the orchestrator | `200` `ready` while the store answers, `503` while not |

## Cookies

Two, both `__Host-` prefixed with `Path=/`, `Secure`, `HttpOnly`, `SameSite=Lax` and no `Domain`:

- `__Host-localix_code_flow`: a sign-in under way, 32 random bytes as base64url, `Max-Age=600`.
- `__Host-localix_code`: the session, 32 random bytes as base64url, `Max-Age` the seconds left to
  the session's end. The store keeps only its SHA-256.

A cookie is cleared with `Max-Age=0`. An unknown, malformed or ended value is no session, and the
answer clears it. The service reads no other cookie and sets none.

## Signing in

`GET /auth/signin` takes `provider` (`github` or `google`; absent: the issuer offers its ways),
`quiet` (`1`: the issuer answers with nothing shown, `prompt=none`) and `return` (where the page
was: a path of this origin starting with `/` and not `//`, at most 2048 bytes, with no `\`, no
whitespace and no control character; anything else is `/`). It keeps a flow for 10 minutes (state and nonce of 16 random bytes each, a PKCE verifier of
32, the return path, whether it was quiet), sets the flow's cookie, and answers `303` to the
issuer's authorization endpoint with `response_type=code`, `client_id`, the exact `redirect_uri`
(`<origin><path>/callback`: `https://code.localix.ai/auth/callback`), `scope=openid email profile`, `state`, `nonce`,
`code_challenge` (S256), and `provider` or `prompt=none` where asked. While the issuer's
discovery has not been read (it is read on the first sign-in and kept once it names the
configured issuer), or the store does not answer, `503 {"error":"unavailable"}` and no cookie. A
query that cannot be read (a key given twice) is `400 {"error":"malformed"}`.

`GET /auth/callback` ends the flow the cookie names, whatever comes of it: the flow is taken out
and its cookie cleared at once, so an answer is read once. The store not answering is `503
{"error":"unavailable"}`, the flow's cookie cleared all the same.

- No flow cookie, an unknown or expired flow, or a `state` that is not the flow's: `303` to `/`
  with `?signin=forged` (the origin's root: with no flow there is no return path to trust).
  Nothing is exchanged.
- The issuer's `error`: `303` to the return path with `?signin=<error>` (`access_denied`,
  `login_required`, `interaction_required`, …: the issuer's own code when it is `a-z_`, 1 to 64
  characters, else `error`). A quiet flow's `login_required` is how a page learns that a press is
  needed.
- A `code`: exchanged at the issuer's token endpoint as the client (`client_secret_basic`, the
  flow's verifier). The answer must hold an ID token that verifies: RS256 by a key of the issuer's
  JWKS (read again once 10 minutes old, and when it lacks the token's `kid`; kept to an hour old
  while the issuer does not answer), `iss` the issuer, `aud` this client, `nonce` the flow's,
  `exp` not passed, a `sub`, a `sid`. Then UserInfo is asked once with the access token, and its
  `sub` must be the ID token's. Any of these failing, or an answer with no refresh token: `303` to
  the return path with `?signin=failed`, nothing kept. All holding: a session is made (below), its
  cookie set, and the answer is `303` to the return path. `?signin=` goes before a fragment and
  after a query the return path already has (`&signin=`).

A browser that already holds a live session and signs in again gets a new session; the old one
ends as by `signout`.

## A session

A session is: its cookie's digest, the account (`iss`, `sub`), the issuer's session it was signed
into (`sid`), the refresh token **sealed** (AES-256-GCM under the service's key, the session's id
as associated data), the profile as UserInfo last said it, when it began, and when it was last
used. It ends at the first of: `signout`; the issuer's back-channel for its `sid` or its account;
a refresh the issuer refuses as gone (`invalid_grant`); `idle` (30 days) without a request; `max`
(90 days) after it began. Ended sessions are deleted when met; there is no sweep.

**The relay's token.** The page needs it only as its digest, and the service needs it to call
the relay. It is asked by a refresh naming the relay as `resource`, when a request needs one and
the one held (in memory, never stored) ends within 60 seconds: on use, never by a timer. One
refresh runs at a time for a session, in this process and across processes: the store's row holds
a lease for the exchange and the rotated refresh token is written before the lease goes, so a
second request waits and takes the fresh token. A refresh that does not answer (the issuer out of
reach, an answer that is not a token and not `invalid_grant`) leaves the session as it was and
answers the request `503`; the client is confidential, so the issuer lets a spent refresh token
be tried again within its retry window, which covers an answer lost on the way.

## What the page asks

Every request below is the page's own: `GET`s need the session cookie; a change (`POST`,
`DELETE`) also needs `Sec-Fetch-Site: same-origin` (or, where a browser sends none, an `Origin`
equal to the page's) and the header `X-Localix-Code: 1`, which no cross-site form or script can
add. A change without them is `403 {"error":"cross_site"}` and changes nothing. Every answer is JSON with
`Cache-Control: no-store`. No session answers `401 {"error":"signed_out"}` (and clears the
cookie); the issuer or the store out of reach (or the relay's store) answers `503 {"error":"unavailable"}`.
A `POST`'s body is read only once the same-origin check passed.

- `GET /auth/session` is `200` always:
  `{"signedIn":false}`, or
  `{"signedIn":true,"account":{"issuer":"…","sub":"…"},"relay":"<the relay's address>",
  "client":"code-web","profile":{"name","email","login","picture"}}` with each profile field a
  string or `null` (`email` only a verified one; `login` UserInfo's `preferred_username`;
  `picture` only an `https://` address). Signed in, the answer sets the session's cookie again
  with `Max-Age` the seconds now left; a cookie that names no live session is cleared. The
  profile is asked of UserInfo again when the one kept is older than a day, on this request,
  with an access token a refresh gives (no `resource`); a UserInfo that does not answer leaves
  the one kept, and a refresh refused as gone ends the session (`{"signedIn":false}`).
- `GET /auth/machines` is the relay's `GET /v1/machines` for the account, its body passed as it
  came (`200`), or the relay's refusal as `502 {"error":"relay"}`.
- `GET /auth/computers` is the relay's `GET /v1/computers` for the account, its body passed as
  it came (`200`) with the relay's `Revision` header, or the relay's refusal as
  `502 {"error":"relay"}`. `GET /auth/computers?wait=<revision>` asks the relay's held request
  with that `wait` and is held as long as the relay holds it (no `upstream` deadline bounds it: the
  relay is in the process, and its own bound, `relay_timing.computers_wait`, ends the wait): it answers the relay's `200` with the new list and its
  `Revision`, or the relay's `304` as `304` with the same `Revision` and no body. A `wait` that is
  not 1 to 64 letters and digits, or given twice, is `400 {"error":"malformed"}`, the relay not
  asked.
- `DELETE /auth/computers/<device>` asks the relay's `DELETE /v1/computers/<device>` and answers
  `204` once the computer is off the list; the relay's `409` (the computer holds its link) is
  `409 {"error":"linked"}`, any other refusal `502 {"error":"relay"}`. A `<device>` that is not 32
  lowercase hex is outside the table, `404`.
- `GET /auth/log?after=<seq>` is the relay's `GET /v1/log`, its body passed as it came (`after`
  absent is `0`; one that is not a number, or given twice, is `400 {"error":"malformed"}`). The
  page checks every entry itself; this service vouches for none.
- `POST /auth/ticket` with `{"purpose":"connect","device":"<32 hex>"}` or `{"purpose":"enroll"}`
  (anything else, or over 1 KiB, `400 {"error":"malformed"}`) asks the relay's `POST /v1/ticket`
  with the account's token and the page's origin, and answers
  `200 {"ticket":"<base64url>","tokenDigest":"<base64url, SHA-256 of the token>",
  "expiresIn":30,"deadline":<unix seconds, the token's exp>}`. The page signs the relay's proof
  over `tokenDigest`, as the relay's contract has it; the token itself never leaves the service.
  The relay's `403` (a machine the log does not hold, and that does not admit by the account) is
  `403 {"error":"untrusted"}`.
- `POST /auth/keep` with `{"device":"<32 hex, the page's own device id>"}` asks a fresh token if
  the one held ends within 5 minutes, then the relay's `POST /v1/renew` for that device, and
  answers `200 {"deadline":<unix seconds>}`: the page's sockets at the relay now end then. A page
  with a socket open asks it once, a minute before the deadline it was last told (one due moment,
  never a period).
- `POST /auth/signout` ends the session: its refresh token revoked at the issuer (RFC 7009; a
  revocation that does not answer is not waited for twice), the row deleted, the cookie cleared.
  `204`, also when there was no session.

## The issuer's back-channel

`POST /auth/backchannel`, form-encoded `logout_token=<JWT>` (OpenID Connect Back-Channel Logout
1.0), from the issuer. The token must verify as the issuer's (RS256, a published `kid`), with
`iss` the issuer, `aud` this client, `iat` within 2 minutes, the `events` member naming
`http://schemas.openid.net/event/backchannel-logout`, no `nonce`, a `jti` not seen in the last 2
minutes, and a `sid` or a `sub`. Then every session of that `sid` (else of that account) ends.
`200` when taken (also when no session matched), `400` otherwise (a body that is not the form
included); never a redirect or a cookie, and none of the page's headers is asked for. The store
not answering is `503`.

## What the service keeps, sees and logs

It keeps, in `[store]`: sessions (the cookie's digest, the account, the `sid`, the sealed refresh
token, the profile, the two moments) and flows (the cookie's digest, state, nonce, verifier,
return path, quiet, the moment), each deleted when ended or met expired. In memory: the issuer's
discovery and keys, each session's relay token, the back-channel's seen `jti`s. It sees the
account's profile and machines' names and the trust log's public entries; never a device's
private key, a code, or what a stream carries. Logs carry the first 8 characters of an id and a
refusal's reason, never a cookie, a token, a ticket, a `code`, a `state` or an email. The store,
the issuer or the relay failing to answer is an `error`. With `CODE_SENTRY_DSN` set, the log's
`error` events, a panic and the error the server stopped on go to that Sentry project (release
`code-server@<version>`), nothing below `error`, with no default personal data
(`send_default_pii` off) and no request attached; unset or empty, no client is made, and a value
that is not a DSN stops the start.
`/metrics` (on `metrics_bind` only) counts requests by endpoint and status
(`session_requests_total{endpoint,status}`), with no id.

## Configuration

One file serves the relay and this service: [RELAY.md](RELAY.md), "Configuration", has it whole
and the commands (`code-server --config`, `code-server migrate`). This service reads `issuer`,
`[session]`, `[store]` and `[session_timing]`, and takes the relay's address from `relay.url`.
Unknown keys are refused; times are seconds. The issuer is `https://`, or `http://` on a loopback
host, with no trailing slash (its path may be of any case); the origin is the same with no path;
`path` is `/segment[/segment]`, other than the relay's path; `idle` is at most `max`; every time
is above zero. The client's secret and the sealing key are never in the file:
`SESSION_SERVER_CLIENT_SECRET` and `SESSION_SERVER_SEAL_KEY` (32 bytes as base64url) are read
from the environment, and the server refuses to start without either.

```toml
[session]
client = "code-web"                       # this service's client at the issuer (a web_server)
origin = "https://code.localix.ai"        # the page's origin: cookies, redirects, the same-origin check
path = "/auth"                            # where the service answers under it

[session_timing]                          # optional; the defaults
flow = 600
idle = 2592000
max = 7776000
profile = 86400
keys_refetch = 30
upstream = 10                             # the longest a call to the issuer waits
```

A refresh holds its session's lease three times `upstream`: no other request takes it over while
an exchange can still answer. Every request under `path` runs to its end even when the page goes
away, so a refresh token the issuer rotated is always stored (a held `GET /computers?wait=` alone
stops waiting when the page goes).

With `kind = "postgres"` the service reads `SESSION_SERVER_DATABASE_URL`, the runtime role
`code_session` of Localix Code's database `code` (schema `session`: DML only); serving never
migrates. One process serves the database ([RELAY.md](RELAY.md), "Configuration"): a session it
ends has its sockets closed and its tokens forgotten in the same process, at once. The
back-channel's seen `jti`s are kept in the database, so a logout token replayed after a restart
is still refused.

## What the relay and the issuer are asked to hold

- The issuer registers `code-web` as a `web_server` with the redirect URI `<origin>/auth/callback`,
  the back-channel URI `<origin>/auth/backchannel`, the relay's address among its `resources`,
  and the name "Localix Code".
- The relay takes `code-web` as its pages' client: the tokens this service asks the relay's
  `/v1/machines`, `/v1/log`, `/v1/ticket` and `/v1/renew` with (in the process) are that client's, and a ticket is
  issued for the origin the service names (the page's), which the page's socket then comes from
  ([RELAY.md](RELAY.md), "Pages").

## Standards

| Part | Follows |
| --- | --- |
| The pattern | A backend for the front end: the browser holds cookies alone, the tokens stay with the service (`draft-ietf-oauth-browser-based-apps`, "Backend For Frontend") |
| Signing in | OpenID Connect Core 1.0, the code flow; PKCE S256, RFC 7636; the authorization response's `iss` checked when the issuer sends it, RFC 9207; the OAuth security best practice, RFC 9700 (exact redirect URI, state and nonce, refresh tokens held server-side and rotated) |
| Cookies | `__Host-` prefix, `Secure`, `HttpOnly`, `SameSite=Lax`, RFC 6265bis |
| Signing out | OpenID Connect Back-Channel Logout 1.0 (each `jti` taken once) |
| Refusals | Problem details, RFC 9457, the service's word kept as `error`; `Retry-After` on `503` |

## Choices this contract makes

- The page's place is kept in `return`, never in `state`: `state` is random and says nothing.
- A failed sign-in says why in the query (`?signin=`), which the page reads once and takes out of
  its address; nothing else of the answer reaches the page's address.
- `GET /auth/session` is `200` when nobody is signed in: a page asks it at every load, and a
  signed-out person is no error.
- The service passes the relay's bodies unread: the machines' list and the log's pages are the
  relay's contract, not this one's.
- No request extends the issuer's own session: a person is signed in to Localix Code for as long
  as the issuer's session lives, and the back-channel ends it when that goes.
