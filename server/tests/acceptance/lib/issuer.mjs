// A test issuer for the relay's acceptance cases (docs/RELAY.md, "Admission"): an RSA key made
// with node:crypto, its discovery document and JWKS on a loopback port, and access tokens minted
// as an OpenID Connect issuer mints them for the relay (RFC 9068 `at+jwt`, RS256, its `kid`, `aud`
// the relay's address). The relay fetches the keys over HTTP as it does in production, so these
// cases check its reading of a token against a second implementation of the signing. The session
// service's cases (lib/oidc.mjs) add the endpoints of a whole OpenID provider to the same key.
import { createServer } from 'node:http'
import { createServer as netServer } from 'node:net'
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'

// The client ids the relay takes: the daemon's, and the pages'.
export const DAEMON = 'localixd'
export const WEB = 'code-web'
// The installed app's client, which signs in itself and presents its own token.
export const APP = 'localix-web'

const b64url = (bytes) => Buffer.from(bytes).toString('base64url')
const part = (value) => b64url(JSON.stringify(value))

// A free loopback port.
export function freePort() {
  return new Promise((resolve, reject) => {
    const server = netServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

// A person of the issuer: its `sub`, opaque and fresh.
export const person = () => ({ sub: `person-${randomBytes(6).toString('hex')}` })

// The body of a request, read whole.
const bodyOf = (req) =>
  new Promise((resolve) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks)))
  })

// Starts the issuer; resolves to { issuer, mint(claims), close() }. `mint` signs `claims` with
// `iss` filled in; `typ` names the header's type (`at+jwt` unless told). `endpoints({ issuer,
// mint })`, when given, returns `{ discovery, handle }`: fields added to the discovery document,
// and a handler asked first with `{ req, url, body }`, answering `{ status, headers, body }` or
// nothing for the issuer's own routes.
export async function startIssuer({ endpoints = null } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwk = publicKey.export({ format: 'jwk' })
  const kid = `test-${randomBytes(4).toString('hex')}`
  const port = await freePort()
  const issuer = `http://127.0.0.1:${port}`
  let extra = { discovery: {}, handle: null }
  const server = createServer(async (req, res) => {
    const answer = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    const body = await bodyOf(req)
    const own = extra.handle && (await extra.handle({ req, url: new URL(req.url, issuer), body }))
    if (own) {
      res.writeHead(own.status, own.headers ?? { 'content-type': 'application/json' })
      return res.end(own.body ?? '')
    }
    if (req.url === '/.well-known/openid-configuration') return answer(200, { issuer, jwks_uri: `${issuer}/jwks`, ...extra.discovery })
    if (req.url === '/jwks') return answer(200, { keys: [{ kty: 'RSA', use: 'sig', alg: 'RS256', kid, n: jwk.n, e: jwk.e }] })
    return answer(404, { error: 'not_found' })
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const mint = (claims, { typ = 'at+jwt' } = {}) => {
    const input = `${part({ alg: 'RS256', kid, typ })}.${part({ iss: issuer, ...claims })}`
    return `${input}.${b64url(sign('sha256', Buffer.from(input), privateKey))}`
  }
  if (endpoints) extra = endpoints({ issuer, mint })
  const close = () => new Promise((resolve) => server.close(() => resolve()))
  return { issuer, mint, close }
}
