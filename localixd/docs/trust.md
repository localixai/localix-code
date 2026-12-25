# The account's trust log

A machine admits the account's devices by account (the default) or by this log
(`[relay] admission = "log"` in `daemon.toml`, [link.md](link.md#admission-by-account-or-by-the-log)).
Everything below is the log's; [By account](#by-account) says what a machine does instead.

Which devices belong to a person's Localix Account is not the relay's word. It is a log the
devices write themselves, each entry signed by a device already in it, which the relay stores and
serves but cannot write: an entry it made up would carry no signature of the account's devices,
and a log it cut short or showed two ways is found by the devices when they compare where the log
stands. The format is `localix-trust/1`; the short code that lets a new device in is
`localix-sas/1`. What follows is enough to write either side, or the relay's.

```text
device A (in the log) ---- POST /v1/log: entries it signed ----> relay: stores, checks, serves
device N (new)        <--- GET /v1/log: every entry, in order --- relay
A and N               <--- the enrolment's frames on /v1/link --> relay passes them on
```

## Commands

```sh
localixd devices                         # the log: its devices, the requests waiting, its fingerprint
localixd devices trust [--json]          # the same, or as JSON (`_ai.localix/trust/state`)
localixd devices requests [--json]       # the devices asking to join, each with its code once shown
localixd devices approve <code> [--rid <rid>] [--profile <name> | --no-role]   # let one in by its six digits: everything here, a narrower role, or none
localixd devices deny <rid|name>         # refuse a request (an id that begins with `-` goes after `--`)
localixd devices remove <id>             # take a device out: every machine closes its connections
localixd devices rename <id> <name>
localixd devices enroll-key --label <label> [--ttl 1h]   # a key a machine with no screen joins with
localixd devices join [--enroll-key <key>]  # ask to join again
localixd devices trust-reset             # forget the log kept here, read the relay's again
localixd login [--enroll-key <key>]      # sign in, then join (LOCALIXD_ENROLL_KEY works too)
```

The first machine of an account to sign in finds no log and writes its first entry, `genesis`: it
is the account's one device. Every later machine, after `localixd login`, asks to join and prints
a six-digit code; on a device already in the log, `localixd devices requests` shows the request
and `localixd devices approve <code>` lets it in when the code typed is the one shown. Both sides
speak over their links, so both need remote access on (`localixd remote on`,
[link.md](link.md#remote-access)): with it off the new machine asks nothing and shows no code, and
the other hears of no request. A machine
with no screen joins with an enrolment key instead, made on a device of the log, used once. A
relay that cannot be reached leaves the sign-in standing: `login` says why the account's devices
were not reached, and `localixd devices join` asks once the relay answers. The
same calls are in ACP for an app: `_ai.localix/trust/*` ([protocol.md](protocol.md)), each
gated on `devices.manage` but `trust/state`.

## Entries

`b(x)` is `x` behind its length as two bytes big-endian; `str` is `b` of UTF-8 text trimmed, with
no control characters: a name 1 to 64 bytes, a platform 1 to 16 (`macos`, `linux`, `windows`,
`ios`, `android`, `browser`), a label 1 to 64. A key's id is the first 16 bytes of the SHA-256 of
its Ed25519 public key, written as 32 lower-case hex characters: a device's id, the same id it
proves to the relay ([link.md](link.md#admission)).

```text
U = "localix-trust/1" 0x00     16 bytes
    log_id                     16, random, chosen by the genesis
    seq                        u64 big-endian: 1 for the genesis, then one more each entry
    prev                       32, the hash of the entry before; zeros for the genesis
    kind                       u8
    signer                     16, the id of the key that signs
    b(body)
E    = U || Ed25519(signer's key, U)       the entry: U and 64 bytes of signature
hash = SHA-256(E); the log's head is the hash of its last entry
```

A device `D` in a body is `sign_pub 32 || noise_pub 32 || str name || str platform || pop 64`,
where `pop` is the new key's signature over `"localix-trust/1 pop" 0x00 || log_id || sign_pub ||
noise_pub || str name || str platform`: a key that cannot sign never enters the log.

| Kind | Body | Signed by | Taken when |
| --- | --- | --- | --- |
| 1 `genesis` | `D` | the device in `D` | the log is empty and `seq` is 1 |
| 2 `add_device` | `D` | a device of the log, or an enrolment key not used | the id is not a device of the log (one removed may come back); the key is used by it |
| 3 `remove` | `id 16` | a device of the log | the id is a device, or an enrolment key not used; never the last device |
| 4 `rename` | `id 16 \|\| str name` | a device of the log | the id is a device |
| 5 `enroll_key` | `key_pub 32 \|\| u64 expires_at \|\| str label` | a device of the log | at most 16 keys not used; `expires_at` in unix seconds |

The log's state is a pure function of its entries: its id, place and head, its devices (keys,
name, platform, the entry that added each and who signed it), its enrolment keys (key, end,
label, the device that used it). A signature is checked against the state before the entry. An
unknown kind, bytes left over, a wrong `prev` or `seq`, an entry over 1 KiB, more than 64 devices
or 4096 entries are refused. Whether an enrolment key ran out is not part of the state, since a
device cannot know the moment an entry was written: the relay checks it when it takes an
`add_device` the key signed (`expired` from `now >= expires_at`). That a key is used once, the log
itself holds.

## The relay

The relay keeps one log per account (the token's `sub`) and takes an entry only by the same rule;
its HTTP calls and frames are in [link.md](link.md#the-trust-log). A device outside the log, or of
an account with no log yet, is linked but waiting: no other device lists it or reaches it, nor it
them (`4403 untrusted`), and it may only read and write the log and send the enrolment's frames.
The entry that adds it lets it in on the link it holds. A `remove` closes every socket of the
device removed, `4410 removed`; it comes back waiting.

## Enrolment

A new device N asks on its link (a browser, which holds no link, on its own enrolment socket,
[link.md](link.md#a-browser)); a device A of the log answers. Frames are text of at most 4 KiB
on `/v1/link`, bytes in base64url without padding. `rid` is 16 random bytes; the relay keeps a
request five minutes and passes its frames between the two. It keeps the request, not the socket
it came on: a socket that goes cancels nothing.

1. N: `{"enroll":{"req":{"rid","signPub","noisePub","name","platform","commit"}}}`, where
   `commit = SHA-256("localix-sas/1 commit" 0x00 || rid || signPub || eN)` and `eN` is a fresh
   X25519 key whose public half N does not send yet. The relay takes it only when `signPub` is the
   key this link proved, and sends it to every link of the account's devices with
   `"from":"<N's id>"`. Requests still waiting go to a device the moment it is let in.
2. A, once a person was shown the request: `{"enroll":{"acc":{"rid","signer","eph","sig"}}}`,
   `eph` is `eA`, and `sig = Ed25519(A, "localix-sas/1 acc" 0x00 || rid || commit || eA)`. The
   relay passes the first `acc` to N and sends the other devices `cancel accepted`; an `acc` for a
   request it does not hold gets `cancel timeout`, a second one `cancel accepted`. A gives at most
   eight such answers in five minutes, below. N checks that
   A is a device of its log and that the signature holds.
3. N: `{"enroll":{"rev":{"rid","eph","pop","entryPop"}}}`, `eph` now `eN`. A checks `commit`
   against it, else `cancel commitment`.
4. Both compute `shared = X25519(own e, other e)` (all zeros is refused),
   `T = SHA-256("localix-sas/1 T" 0x00 || rid || signPub_N || noisePub_N || signPub_A || commit ||
   eN || eA || str name || str platform)`, `okm = HKDF-SHA256(salt T, ikm shared, info
   "localix-sas/1 code", 8 bytes)`, and the code, `u64(okm) mod 10^6`, shown as `482 913`.
   `pop = Ed25519(N, "localix-sas/1 pop" 0x00 || T)` is N's proof that it holds its key, which A
   checks; `entryPop` is the `pop` of N's `D`, made over the log's id N read from the relay.
5. The person types on A the code N shows (`localixd devices approve 482913`). The same: A posts
   `add_device` naming the request, `POST /v1/log` with `{"entry","rid"}`, which the relay takes
   with the request's end in one write, and sends `{"enroll":{"done":{"rid","seq"}}}`. Another:
   `cancel mismatch`. `localixd devices deny`: `cancel denied`. A request no longer live when A
   posts (N cancelled, it timed out) is `400 {"error":"enrollment"}` and nothing is written, and
   one that timed out is ended `timeout` then on both sides, so N stops showing its code; an
   add the log refuses ends the request `trust_conflict` on both sides, which A then says nothing
   of; an add A could not post at all gives the request up, `cancel approver_gone`.
6. N waits for the entry that holds its own keys.

`{"enroll":{"cancel":{"rid","reason"}}}` ends a request, `reason` one of `denied`, `mismatch`,
`commitment`, `timeout`, `accepted`, `limited` (with `retryAfterMs`, the milliseconds until the
relay takes a request of the account again, which `trust/state` says as `joinRetryAt`), `user`,
`busy`, `unavailable`, `approver_gone`, `trust_conflict`.

A device of the log answers a request by its `rid`, once: one may reach it twice, by the relay's
replay of the requests still waiting when it links and by the request's own broadcast. A request
it cannot take it declines for itself rather than staying silent: `cancel busy` while it holds 16
others or once it gave eight answers (`acc`) within the last five minutes, `cancel unavailable`
while it is not in the log as it reads it or its log has a problem
(a conflict or a split). Such a decline leaves the request to the account's other devices; the relay ends it so
only when every device holding a link declined. Signed out, a machine gives up a request it
accepted (`approver_gone`) and declines those it held unanswered (`unavailable`).

N's request lives on the relay, not its socket. After its link comes back N says the identical
`req` again (the same `rid` and fields), never a new one while the request lives; the relay
answers `{"enroll":{"held":{"rid","stage","leftMs"}}}`, where it stands (`waiting`, `accepted`,
`revealed`) and the milliseconds to the deadline that now applies, and then the step N missed
(`acc`, or the end). N ends its own deadline a few seconds after that one, so the relay's
`timeout` comes first. A relay that forgot the request (its outcome kept no longer) takes the
identical `req` as a new one and answers `held` `waiting`; N, already showing a code, knows by
that the accept its code came from is gone, and ends it `cancel timeout`, to be asked again by
its person (`localixd devices join`), with a new code. Only N's person, or a sign-out, ends N's request from its side:
`cancel user`. The whole takes at most five minutes, each
side keeping its own clock. A step taken without a person has 60 seconds besides: N's `rev` after
A's `acc`, and the entry after `done`; a person looking at the requests or typing the code has
the rest of the five minutes. The commitment comes first so that a
relay in the middle, which sees both halves, cannot choose its own keys after seeing N's to reach
a code it wants: N's key is fixed before A's is known, and a code made from the public keys alone
would fall at the birthday bound (`crates/trust/tests/sas.rs`). That leaves it one chance in a
million for each request A answers, and a relay can make requests of its own and end them. So a
machine answers eight in five minutes and declines the rest as `busy`. An answer counts until it is
five minutes old or A's person approves a device; a request denied, mistyped, cancelled or timed out
still counts, since a relay can bring those ends about.

## Enrolment keys

`localixd devices enroll-key --label vps [--ttl 1h]` on a device of the log makes an Ed25519 key,
writes its `enroll_key` entry, and prints the key once as `lxe_<base64url of its 32-byte seed and
the 32-byte hash of that entry>`, 90 characters; nothing else keeps it. On the new machine, `localixd login --enroll-key lxe_…` (or `LOCALIXD_ENROLL_KEY`)
signs in, then writes its own `add_device` signed by that key. A key is used by one machine; a
second is refused (`key_consumed`), and one past its end too (`expired`). A key lasts an hour
unless `--ttl` says otherwise, a day at most.

The first log a new machine reads is the relay's word: any log is consistent with itself. The hash
in the key says which one the key is of, and the chain fixes every entry before it. So a machine
given a key joins only a log that holds that very entry. Any other, whether it holds the key's
public half in another entry or not at all, is refused, kept nowhere, and said as a `conflict` until
`localixd devices trust-reset`, and the request the machine made on its own as it signed in ends with
it. A key used or cancelled still has its entry in its log, and is refused with no conflict.

A machine already a device of a log that never held the key stays in it, as the key may be another
account's: it is told so, and to compare the logs or start over. A log that could not be read is no
log to judge: the key is refused with the reason, to be given again. A machine given a key asks by
itself to be let into no log, whatever came of the key and whatever log the relay shows it later:
the request it had made ends as the key is given, and it makes another only once a person signs in
again with no key while serve runs (`localixd logout`, then `localixd login`), runs `localixd devices join` with no
key, or `trust-reset`. `trust/log.json` keeps that (`byKey`), so it holds after a restart, until the
machine is in the log.

`login` tells `serve` of the key before the sign-in begins, so a machine whose `login` was cut short
is signed in by `serve` and still asks nothing. With no `serve` to tell, `login` with a key is
refused before it signs in, and says to run `localixd serve --detach` first. A text that is no key
is refused before the sign-in too, and leaves the machine as it was. A key of a localixd before
this, its seed alone, is refused so: make another. A new key takes this version on both machines.

A machine joining by code has no such check. It prints the log's fingerprint as it joins, and it
must be the one `localixd devices` shows on the device that approved it: comparing them is the
person's to do, and localixd cannot do it for them.

## On each machine

localixd keeps the account's log in `trust/log.json` in its folder (0600), and takes from the relay
only what continues it. A shorter log, another entry at a place it holds, or another log of the
same account stops it as a `conflict`; only `localixd devices trust-reset` on the machine starts
it again from the relay's. Two devices compare where their logs stand in the first messages of
every end-to-end stream ([link.md](link.md#opening-ik)): the one behind reads the relay; one place
held two ways is a `split`, the stream is refused and both say so (`localixd devices`, the API's
`standing`) until `trust-reset`. A split is one device's word with nothing signed behind it, so it
stops no other work: the machine goes on reading and writing the log, each entry still held to its
own history and signatures, and a device removed after it is let in no more. A new device is not
approved on a machine that says either problem: a new request is declined, and one already shown is
given up (`approver_gone`) when its code is typed. A conflict found later takes a split's place.
A machine lets a stream in only when its `IK` static key is the `noise_pub` of a
device of the log, and a `remove` closes that device's sessions at once: a device the log removed
gets no grant. Its line in `access.toml` is taken out before the machine keeps the new log, so a
device let in again starts with no role there and is given one anew, on a machine that was off
meanwhile too; a `revoked` line stays, and so does a line for a device the machine's log never held.

`localixd devices remove` of a device takes every enrolment key not used yet out of the log with it,
whoever made each, since the log cannot say who holds one and the device could add itself again with
it. localixd writes a `remove` entry for each key, then the device's, then one for any key added
meanwhile; it says so when a key could not be cancelled. A machine about to join with such a key
needs a new one. The log's own rule for a `remove` is unchanged: one entry, one id. The fingerprint of a log
(16 Crockford characters of the SHA-256 of its id and head) is the same on every device that holds
the same log.

What a device of the log may do on a machine is that machine's word: nothing until the machine
gives it a role, by its line in `access.toml` (written at approval with `grant`, by
`_ai.localix/devices/set` or `localixd devices set`) or by `[defaults] account_profile` for every
device of the log; with a role, a shell (`terminals.shell`, in no profile) is asked of the
machine's owner unless its line says otherwise ([devices.md](devices.md#another-machine-of-yours)); `localixd devices revoke` lists it
`revoked`, and it gets nothing there until the owner allows it again
([devices.md](devices.md#commands)). The app on the machine asks the
person; "always" writes the device's line, so it is asked once.

## By account

A machine that admits by account writes no entry and asks to join nothing: at its sign-in it
neither posts the log's first entry nor sends a request, and a log the account has from before is
left alone (its `trust/log.json`, if one is kept from before, is read as before for the devices it
names). Signed in to another account, the machine drops the log it kept for the former one, by
account as by the log: its devices are let in no more and their connections end. A device the relay brings to it is let in at its first stream and kept as a device of its
own, `acct-<8 hex of its key's SHA-256>` in `devices.json`, with the role `owner` and
`terminals.shell` on its line, what `devices approve` gave a device of the account (TERM-149), or
`[defaults] account_profile` when the person set one. Only a stream the relay marked a member's
(`{"client":"member"}`, [link.md](link.md#whose-a-stream-is)) lets a new key in so: a guest's
stream (`/v1/reach`, `/v1/pair`, no token of the account), a stream with no word (a relay from
before it, which the account state then names `accountUnsupported`) and a stream that came another
way (this machine's port, the network door) are not, and their unknown key is refused as before.
Being of the account is the condition of each stream, not a standing the device keeps: a device
let in so is let in again only on a member's stream while the machine admits by account. On a
guest's stream, a stream with no word, this machine's port, or once the machine admits by the log,
its key is refused as an unknown key is, though its entry stays; so a device signed out of the
account, or whose token was revoked, no longer gets in by the key it kept. `localixd devices set`
narrows such a device. `localixd devices revoke` refuses its key, on a member's stream too: the key
stays, under a revoked entry, so it is refused as revoked rather than let in again. It refuses that
one key and not the account: a device still signed in to the account can make a new key, and is
then let in as a new device, with a new device's role. What removes a lost device is ending its
session on the account's pages (the relay then marks no stream of it a member's), beside the revoke
here. `devices approve`, `requests`, `enroll-key`, `join` and the
methods behind them answer that the machine lets in every device of its account, and how to ask
for approvals instead; `_ai.localix/trust/state` still answers.

## Vectors

Both sides record these and check them byte for byte (`crates/trust/tests/fixtures/vectors.json`).
Seeds are 32 bytes of one value, the signing seed first and the Noise seed after: A `01`/`11`,
named `mac` on `macos`; B `02`/`12`, `vps` on `linux`; the enrolment key `03`, label `ci`, ending at
1767225600. The log's id is 16 bytes of `0a`. The first chain is the genesis of A, B added by A, B
renamed `box`, B removed; the second is the genesis, an enrolment key, B added by that key.

```text
genesis (chain first)
E:
6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a00000000000000010000000000000000
0000000000000000000000000000000000000000000000000134750f98bd59fcfc946da45aaabe933b008c8a88e3dd74
09f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c7b4e909bbe7ffe44c465a220037d608ee35897d31e
f972f07f74892cb0f73f1300036d616300056d61636f7344ed0b25cad0a350e7bb1069107392fbdc3c39f48c3db25d37
cb9a7f053ae7a68a5338273e15ee832aa95a19a6cc664e2c5a43841bb4f984ef8e64814278fe053a0d6a5e54781d01d1
2157c9cdd5cfb30ee4174860d42596d53847dcc2e533f17d1ec2abc8f4e9d855ca284fe69a054c02cfd675dd9ff7ea10
721da6c1940800
hash: 7dd75034de97ce5ba3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c

add_device B by A (chain first)
E:
6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a00000000000000027dd75034de97ce5b
a3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c0234750f98bd59fcfc946da45aaabe933b008c8139770ea8
7d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394052a50773ac8d91773f2dc9662e12f0defe915e415
b8a1c8e20a5a3d6ab2b843000376707300056c696e7578cd76845f3430a2862fd1b41ad06b65610cdc1a0a7c5df4e163
fec38e440a5bc93de9e4c5ea49f4d92666e9686332cb2fd80658cb39d2e324576c2e25d52de70a162a065e74b8693bda
c47ab1483a96059dae4adfccf8a764863c451e82cf331f2d1aeed78dc4e1cb21d662592c5252b2b455304a003078eb47
4edc393ef3fd04
hash: 8e1af80c9c01ed93f6649ff46b44ba37094ed4929c1595d241ade9b8d98d6c70

rename B to box (chain first)
E:
6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a00000000000000038e1af80c9c01ed93
f6649ff46b44ba37094ed4929c1595d241ade9b8d98d6c700434750f98bd59fcfc946da45aaabe933b00156a3803d5f0
59902a1c6dafbc9ba472920003626f78e8b38ae1229475252b5c319d3607eff7e05950ec9fa9897bdcf1f23e4655d944
33dcdb4a01a107dbb1436cfac6e2780ed96d1e3b15b0cb092bc4b92cf3ba7a09
hash: 0aaa7de0d84854d54c5a7059207d9fb5b5156cb08fdb9826dd517fa6ce902a77

remove B (chain first)
E:
6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a00000000000000040aaa7de0d84854d5
4c5a7059207d9fb5b5156cb08fdb9826dd517fa6ce902a770334750f98bd59fcfc946da45aaabe933b00106a3803d5f0
59902a1c6dafbc9ba4729255c40867b9c8d02181fcc29dcb6239c16892b01e8158155344e28d6cc4670b2eddc5e6b092
2e7a8563a3161bac7b1a0a89d5fc58e2ef6e93af04b901d0d11707
hash: 357bca15a18dd1740414d7162f94e01c995e8590b7e463beeea070744dedc8fc

enroll_key ci (chain second)
E:
6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a00000000000000027dd75034de97ce5b
a3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c0534750f98bd59fcfc946da45aaabe933b002ced4928c628
d1c2c6eae90338905995612959273a5c63f93636c14614ac8737d1000000006955b900000263693208bebe63ebe88747
d85cf5d8907c1ed9338e98eb4fd0f0a0c2ad0dc3e47403d753821dadc37dd5f6940eec282a40f4d3addaa7ca27303b81
3a24b160e54b0b
hash: 3e5aa61f4de7e2aefba3df1f0ea3ee2ae7dfecdcb98e2f9cacef2d8072b677fd

add_device B by the enrolment key (chain second)
E:
6c6f63616c69782d74727573742f31000a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a00000000000000033e5aa61f4de7e2ae
fba3df1f0ea3ee2ae7dfecdcb98e2f9cacef2d8072b677fd02b62e867fa2f33afe62d5d6b1642e1621008c8139770ea8
7d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394052a50773ac8d91773f2dc9662e12f0defe915e415
b8a1c8e20a5a3d6ab2b843000376707300056c696e7578cd76845f3430a2862fd1b41ad06b65610cdc1a0a7c5df4e163
fec38e440a5bc93de9e4c5ea49f4d92666e9686332cb2fd80658cb39d2e324576c2e25d52de70a55582d488b494fa301
9a0f23c791ffe8165224c93e852918320d7bb79ef7fa5112ef12c0500fc28b33b5b02cc4d75bdb33cc82be0e001f5339
bc527dbea89a05
hash: bde4b241cdab610b684118cf79a5b1eeded3383c232677c50000d8ee55ca58a0
```

The short code for B joining through A, with `rid` 16 bytes of `0b` and the ephemeral seeds `21`
for N and `22` for A:

```text
rid:    0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b
eN:     7d34a4815fa6b982535e60af3bd9b49556816080f1641ff81d2b7c8ae8268a44
eA:     0faa684ed28867b97f4a6a2dee5df8ce974e76b7018e3f22a1c4cf2678570f20
commit: 6f6be184ae63408c41fbefbab69cbb79a71afd503013692a4b0937b5c4dac34e
T:      7a69a129f2185f8af289e794daf7298913b0f9cea8d0f36b3058c45b198e302d
code:   659230
accSig:
24aec2286ee57ade6136a3bb505a7af021a12dd7e65ba394982c6e56faccdd1293c422dc2d525185d51c7b43559af922
f1aa33692cc9651165761ae1d741f206
pop:
b41f7677e388a9c3034c95ce9b47c2a8fe93a636e5175905a7c60027fa7eee8375d066cbc6ded93b0235ddf8f805815e
962caeda6838f9e6c9878cc29a45c502
```
