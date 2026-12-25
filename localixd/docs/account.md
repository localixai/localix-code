# The Localix Account

The daemon is the one place on a machine that holds its sign-in to a Localix Account. A client
does not sign in itself: it asks the daemon where the sign-in stands, starts or cancels one, and
signs out, through four methods of the extension; every client of the machine hears each change.
This page is the person's side and how the sign-in works. A client's side, with each message, is
in [protocol.md](protocol.md#_ailocalixauthstatus-authbegin-authcancel-authsignout).

## Commands

```sh
localixd login          # in a browser on this machine
localixd login --code   # with a code typed on any device: for a machine with no browser
localixd login --enroll-key <key>   # by the log: then join its devices with an enrolment key
localixd account        # which account this machine is signed in to
localixd logout
```

Each goes through the `serve` that runs, so every client sees the change at once; with none
running, `login` (without an enrolment key, by the log) and `logout` do the work themselves and the
next `serve` reads what they kept. A `serve` that started meanwhile hears `account.json` change (its
folder's watch, no period) and, signed out, takes the sign-in up at once.
`account` with no `serve` reads the kept account and asks nothing of the network.

`login` prints the address to open (and, with `--code`, the code to type there), waits until the
person finishes or the attempt runs out (ten minutes, or less when the issuer says; it prints that
moment as this machine's clock shows it, `Waiting until 14:05…`, or in UTC, said so, when the
system names no zone), and prints
`Signed in as …`. A machine that admits by account (the default,
[link.md](link.md#admission-by-account-or-by-the-log)) then says in one line whether its other
devices reach it now, or that `localixd remote on` lets them: signed in is connected, with no code
and no approval. By the log (`[relay] admission = "log"`), the machine joins the account's devices
([trust.md](trust.md)): the first to sign in starts the account's trust log; any other asks to
join, prints the six digits to type on a device of the log, and waits until one approves it
(`login` ends then, or when the request ends; Ctrl-C leaves the request until it runs out). It asks
over its link, so `localixd remote on` comes before `login` there. With
`--enroll-key` (or `LOCALIXD_ENROLL_KEY`) it joins at once; the key goes to `serve` before the
sign-in begins, so by the log `login` with a key is refused, signed in to nothing, when no `serve`
runs (`localixd serve --detach` starts one) or the text is no key
([trust.md](trust.md#enrolment-keys)). `login` with no key, through a running serve, asks to join also after a key that
failed. Ctrl-C while signing in cancels the attempt. It opens no browser itself: the address works
on any browser of this machine. A machine already signed in is refused: `logout` first.

`logout` forgets the sign-in here and asks the issuer to revoke it. When the issuer cannot be
reached it is forgotten all the same, and `logout` says the issuer was not told.

## The two ways

**In a browser** (OAuth 2.0 for native apps, RFC 8252): the daemon listens on a loopback port it
picks, `http://127.0.0.1:<port>/callback`, and the address it gives carries that redirect with
PKCE's `S256` challenge (RFC 7636), a `state` and a `nonce`. The browser's return is held to the
`state`, and to `iss` when it carries one (RFC 9207), before its code is exchanged; a request that
is not the attempt's is shown so in the browser and changes nothing, so a page of another site
cannot end the attempt. The port answers only `GET /callback`, and closes when the attempt ends.

**With a code** (the device grant, RFC 8628): the daemon asks the issuer for a code, and the person
types it at the address on any device. The daemon then asks the issuer whether the person is done,
and the issuer holds each ask until it has news, up to 30 seconds: the answer comes the moment the
person approves, with no timer asking on a period (E5 in `AGENTS.md`). An issuer that answers at
once is asked again only after the interval it named, and `slow_down` adds five seconds to it.

One attempt waits at a time. A second `begin` of the same way joins the one that waits and gets
the same address; one of the other way ends it (`replaced`) and starts its own.

## Proof of possession

The daemon's grant is bound to a key of its own (DPoP, RFC 9449), so a token or a refresh token
copied off the machine is of no use without it. The key is an Ed25519 key made at each new sign-in
(from the attempt's randomness) and kept in `account.json` beside the refresh token, so the grant
stays bound across restarts; it is the account's alone, apart from the link's Noise key and the
device key that signs the trust log, so no signature made for one protocol can stand in another.

Every request that makes or uses the grant carries a fresh proof in its `DPoP` header: the device
authorization, every token request (the code's exchange, each ask of a device code, each
renewal, the relay's token) and UserInfo. A proof is a compact JWS whose header is `typ:
"dpop+jwt"`, `alg: "Ed25519"` and the public key as a JWK (`kty: "OKP"`, `crv: "Ed25519"`, `x`),
and whose claims are a `jti` no other proof of the daemon repeats, `htm` (the method), `htu` (the
endpoint's address without its query or fragment) and `iat` (now, in seconds); at UserInfo the
access token goes as `Authorization: DPoP <token>` and the proof adds `ath`, the base64url SHA-256
of that token. The issuer answers `token_type: "DPoP"`; an answer of another type was not bound,
and is not taken. Revocation needs no proof. An issuer that refuses a proof (`invalid_dpop_proof`)
ends a sign-in at once with that reason; a refused renewal is said as the snapshot's `problem` and
tried again as an unreachable issuer is.

The relay takes the relay's token as it is: it reads the token's audience and signature, not its
key binding (`cnf`), and the link proves the device's own key to it.

## The issuer

```toml daemon
[account]
issuer = "https://id.localix.ai"
```

The issuer is `https://id.localix.ai` unless `daemon.toml` names another; a plain `http://`
one is taken only on a loopback address (a test's issuer on this machine). The daemon is a public
client with the fixed id `localixd`, asks for `openid email profile offline_access`, and reads the
issuer's endpoints from its discovery document (`/.well-known/openid-configuration`), each of which
must be on the issuer's own origin. The ID token's RS256 signature is checked against the issuer's
published keys, then its `iss`, `aud` (with `azp`), `exp` (a minute of clock skew) and, for a
browser's attempt, its `nonce`; what it says of the person is read only after that.

## The account's profile

An ID token may name nothing of the person but `sub`, as the Localix Account server's does, so the
daemon reads the email and the name at the issuer's UserInfo endpoint (`userinfo_endpoint` in its
discovery document; OpenID Connect Core 1.0 section 5.3): a `GET` with the access token, once
before a sign-in is kept and again after each renewal. The answer's `sub` must be the ID token's:
at a sign-in one of another account fails the attempt; after a renewal it changes nothing. A
profile that cannot be read (the endpoint down, a 401, a body that does not read) never undoes a
sign-in: the account is kept with what is known, the snapshot's `problem` says the profile could
not be read, and the next renewal asks again. What the ID token said of the person (`email`,
`email_verified`, `name`) is kept where the profile says nothing. The commands name the account
by its email, else its name, else its `sub`.

The profile's `preferred_username` is kept as the account's `login`. Its `picture` is an address
on the web, which no client is given: the daemon fetches it once a run, with a `GET` over HTTPS only,
and keeps the body when it is a PNG, a JPEG, a GIF or a WebP (read from its first bytes, never
its stated type) of at most 256 KiB. Clients are told it as a `data:` URL in the account's
`picture`. A later profile with the address fetched last in this run fetches nothing; a fetch
that fails, or a body that is not such a picture (an SVG, a page), leaves the picture kept as it
was, and the next profile asks again.

An account kept from another issuer than the one `daemon.toml` names is not used: the sign-in
needs a login again (`issuerChanged`).

## What is kept

`account.json` in the daemon's folder (0600) holds the issuer, the account's id there (`sub`), its
email, whether the issuer verified it, its name, its login and its picture (as the `data:` URL clients are told) when
the issuer gave them, the refresh token, and the DPoP key it is bound to (`dpopKey`, its 32-byte
seed in base64url; version 2 of the file: a file of version 1, whose grant was bound to no key,
is refused and the person signs in again). A refresh token without its key needs a login. The
access token lives in the
running daemon's memory only, and an attempt is never written down: a daemon restarted while one
waits starts with none. A file the daemon cannot read is reported as a problem in the snapshot,
naming where it broke and never what it holds.

The daemon renews the access token a minute before it ends, taking the new refresh token when the
issuer rotates it. When the issuer cannot be reached the renewal is tried again after 5 seconds,
doubling up to 5 minutes; when it refuses, the account stays shown and the sign-in needs a login
(`refreshRefused`). A write of `account.json` that fails (a full disk) is shown as the snapshot's
`problem` until a later write succeeds.

While the machine is signed in and the relay is on (`[relay]` in `daemon.toml`,
[link.md](link.md#commands)), the daemon holds a second access token of the same sign-in, for the
relay alone: a refresh that names the relay's address as its `resource` (RFC 8707) is answered with
a token whose audience is the relay, and with a new refresh token, as any refresh is: the daemon
writes it to `account.json` in the place of the one it spent. The relay's token too lives in memory
only, is renewed a minute before it ends, one refresh at a time, and is tried again after 5
seconds, doubling up to 5 minutes, when the issuer cannot be reached; a refusal ends the sign-in
as above. A token the relay refuses (a `401`, a `4401` close) is renewed at once, whatever its own
end said, so a machine that slept past it is never left dialling with it; one renewal is asked
per refused token. A sign-out drops it, and the link to the relay closes with it (the relay's row
of the machine taken away first, [link.md](link.md#remote-access)).

The snapshot says `remote` (`on`, `off`) and `link` (`connected`, `connecting`, `offline`) while
the relay is on ([link.md](link.md#remote-access)).

The log says `account.changed` with the new state and any problem; no token, code or verifier is
ever written there (S7).

## Who may do what

`_ai.localix/auth/status` is free to every device: each reads where the sign-in stands and as
whom. The `attempt` of a sign-in that waits, its address and its code, reaches only a device
allowed `account.manage`, in the answer and in `_ai.localix/auth/changed` alike: whoever opens
them first signs the machine in, so any other device reads `signingIn` with no `attempt`.
Starting, cancelling and signing out need `account.manage`, and so does listing the account's
other machines ([protocol.md](protocol.md#_ailocalixmachineslist)), which only the `owner`
profile allows: `full` does not, since signing the machine into another account changes whose
machine it is
([protocol.md](protocol.md#devices-and-grants)).
