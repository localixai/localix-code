// A stand-in OpenID provider for the session service's cases (docs/SESSION.md, "Signing in"): the
// test issuer's key and JWKS (lib/issuer.mjs) with the endpoints of a whole provider added, each
// held to what the contract asks of the service: the authorization endpoint (who is signed in
// there is the case's to set), the token endpoint (client_secret_basic, PKCE S256, the exact
// redirect URI, refresh tokens rotated, `resource` for the relay's token; each sign-in a grant of
// its own, its `gid` kept across its refreshes), UserInfo, RFC 7009
// revocation, and back-channel logout tokens. Every call to the token and revocation endpoints is
// recorded, and a case can script the next refreshes: refused as gone, failing, or slow.
import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { startIssuer } from './issuer.mjs'

const token = () => randomBytes(24).toString('base64url')
const now = () => Math.floor(Date.now() / 1000)
const json = (status, value) => ({ status, body: JSON.stringify(value), headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const s256 = (verifier) => createHash('sha256').update(verifier, 'ascii').digest('base64url')

// Starts the provider for `client` with `secret`; resolves to its handle (see the fields below).
export async function startOidc({ client, secret }) {
  const op = {
    client,
    // Who is signed in at the issuer: { sub, sid, profile }, or null.
    as: null,
    // An `error` the authorization endpoint answers instead of a code, once.
    error: null,
    // A nonce the next ID token carries instead of the flow's, once.
    nonce: null,
    // A `sub` UserInfo answers instead of the token's, while set.
    userinfoSub: null,
    // The next refreshes: 'gone' (invalid_grant), 'down' (500), or { delay } in milliseconds.
    plan: [],
    // Every call to the token endpoint ({ grant, resource }), and every token revoked.
    calls: [],
    revoked: [],
    // What the authorization endpoint was last asked.
    asked: null,
    // The access tokens' life, in seconds.
    life: 3600,
    // An `aud` the access tokens a refresh answers carry instead of the `resource` asked, while
    // set: a token the relay refuses.
    audience: null,
  }
  const codes = new Map()
  const families = new Map()
  const access = new Map()
  const basic = `Basic ${Buffer.from(`${client}:${secret}`).toString('base64')}`

  const authorize = (url) => {
    const q = Object.fromEntries(url.searchParams)
    op.asked = q
    const back = new URL(q.redirect_uri)
    back.searchParams.set('state', q.state)
    const ours = q.client_id === client && q.response_type === 'code' && q.code_challenge_method === 'S256' && q.scope?.split(' ').includes('openid')
    const error = !ours ? 'invalid_request' : op.error ?? (op.as ? null : q.prompt === 'none' ? 'login_required' : 'access_denied')
    op.error = null
    if (error) back.searchParams.set('error', error)
    else {
      const code = token()
      codes.set(code, { q, who: op.as })
      back.searchParams.set('code', code)
    }
    return { status: 303, headers: { location: back.toString() } }
  }

  const tokens = (mint, { who, gid }, resource, refresh) => {
    const at = mint({ sub: who.sub, aud: resource ?? op.issuer, client_id: client, gid, exp: now() + op.life, iat: now(), jti: token() })
    access.set(at, who)
    return { access_token: at, token_type: 'Bearer', expires_in: op.life, refresh_token: refresh }
  }

  const exchange = (form, mint) => {
    const grant = codes.get(form.get('code'))
    codes.delete(form.get('code'))
    if (!grant || form.get('redirect_uri') !== grant.q.redirect_uri || s256(form.get('code_verifier') ?? '') !== grant.q.code_challenge) {
      return json(400, { error: 'invalid_grant' })
    }
    const refresh = token()
    const family = { who: grant.who, gid: grant.who.gid ?? `grant-${token()}`, current: true }
    families.set(refresh, family)
    const answer = tokens(mint, family, null, refresh)
    const nonce = op.nonce ?? grant.q.nonce
    op.nonce = null
    answer.id_token = mint({ sub: grant.who.sub, sid: grant.who.sid, aud: client, nonce, iat: now(), exp: now() + 300 }, { typ: 'JWT' })
    return json(200, answer)
  }

  const refreshed = async (form, mint) => {
    const step = op.plan.shift()
    if (step?.delay) await wait(step.delay)
    if (step === 'down') return json(500, { error: 'server_error' })
    const held = families.get(form.get('refresh_token'))
    if (step === 'gone' || !held?.current) return json(400, { error: 'invalid_grant' })
    held.current = false
    const next = token()
    families.set(next, { ...held, current: true })
    return json(200, tokens(mint, held, op.audience ?? form.get('resource'), next))
  }

  const tokenEndpoint = async (req, body, mint) => {
    if (req.method !== 'POST' || req.headers.authorization !== basic) return json(401, { error: 'invalid_client' })
    const form = new URLSearchParams(body.toString('utf8'))
    op.calls.push({ grant: form.get('grant_type'), resource: form.get('resource') })
    if (form.get('grant_type') === 'authorization_code') return exchange(form, mint)
    if (form.get('grant_type') === 'refresh_token') return refreshed(form, mint)
    return json(400, { error: 'unsupported_grant_type' })
  }

  const userinfo = (req) => {
    const who = access.get((req.headers.authorization ?? '').replace(/^Bearer /, ''))
    if (!who) return json(401, { error: 'invalid_token' })
    return json(200, { sub: op.userinfoSub ?? who.sub, ...(who.profile ?? {}) })
  }

  const revoke = (req, body) => {
    if (req.headers.authorization !== basic) return json(401, { error: 'invalid_client' })
    const form = new URLSearchParams(body.toString('utf8'))
    op.revoked.push(form.get('token'))
    const held = families.get(form.get('token'))
    if (held) held.current = false
    return { status: 200, body: '' }
  }

  const base = await startIssuer({
    endpoints: ({ issuer, mint }) => ({
      discovery: {
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        userinfo_endpoint: `${issuer}/userinfo`,
        revocation_endpoint: `${issuer}/revoke`,
      },
      handle: ({ req, url, body }) => {
        if (url.pathname === '/authorize') return authorize(url)
        if (url.pathname === '/token') return tokenEndpoint(req, body, mint)
        if (url.pathname === '/userinfo') return userinfo(req)
        if (url.pathname === '/revoke') return revoke(req, body)
        return null
      },
    }),
  })
  op.issuer = base.issuer
  op.close = base.close
  // Signs `claims` as the issuer: a token any client of it would hold (a daemon's, for a case).
  op.mint = base.mint
  // A back-channel logout token (Back-Channel Logout 1.0 2.4) for `claims` (`sid` and/or `sub`).
  op.logoutToken = (claims) =>
    base.mint(
      { aud: client, iat: now(), jti: token(), events: { 'http://schemas.openid.net/event/backchannel-logout': {} }, ...claims },
      { typ: 'logout+jwt' },
    )
  // A person of the issuer, signed in there under a session of its own.
  op.person = (profile = {}) => ({ sub: `person-${randomBytes(6).toString('hex')}`, sid: `sid-${randomBytes(6).toString('hex')}`, profile: { name: 'Ada', email: 'ada@example.com', email_verified: true, ...profile } })
  // The refreshes asked so far, by `resource` (null: the issuer's own).
  op.refreshes = () => op.calls.filter((c) => c.grant === 'refresh_token')
  return op
}
