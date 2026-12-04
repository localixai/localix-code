#!/usr/bin/env node
// One call of the app's API (apps/desktop/src/server/api.rs) over its socket, for scripts and the
// end-to-end run: the handshake, then `method` with `params` (JSON, `{}` when none), and the
// answer's `text` printed (the whole result with --json). The socket is the one given with
// --socket, else in $LOCALIX_CODE_RUNTIME, else where the app keeps it (src/paths.rs: `localix-code-<uid>`
// in the user's temporary directory). Exit 0 when answered, 1 when the app said no, 3 when no
// app answers.
//   node apps/desktop/scripts/api.mjs [--json] [--socket PATH] METHOD [PARAMS]
import { execFileSync } from 'node:child_process'
import { connect } from 'node:net'
import { join } from 'node:path'

const args = process.argv.slice(2)
let json = false
let socket = join(
  process.env.LOCALIX_CODE_RUNTIME || join(userTemp(), `localix-code-${process.getuid()}`),
  'desk.sock',
)
while (args[0]?.startsWith('--')) {
  const flag = args.shift()
  if (flag === '--json') json = true
  else if (flag === '--socket') socket = args.shift()
  else fail(3, `no option ${flag}`)
}
const [method, params = '{}'] = args
if (!method) fail(3, 'usage: api.mjs [--json] [--socket PATH] METHOD [PARAMS]')

/** The per-user temporary directory, as the app finds it: macOS names one, elsewhere /tmp. */
function userTemp() {
  if (process.platform !== 'darwin') return '/tmp'
  const dir = execFileSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' })
  return dir.trim().replace(/\/+$/, '')
}

function fail(code, why) {
  process.stderr.write(`api: ${why}\n`)
  process.exit(code)
}

const PROTOCOL = 3
const stream = connect(socket)
let buffer = Buffer.alloc(0)
const send = (id, name, body) =>
  stream.write(JSON.stringify({ jsonrpc: '2.0', id, method: name, params: body }) + '\n')

stream.on('error', (error) => fail(3, `no app answers at ${socket}: ${error.code ?? error}`))
stream.on('connect', () =>
  send(1, 'initialize', {
    protocolVersion: PROTOCOL,
    clientInfo: { name: 'api.mjs', version: '0' },
    capabilities: { binary: false },
  }),
)
stream.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk])
  let end
  while ((end = buffer.indexOf(10)) >= 0) {
    const line = buffer.subarray(0, end).toString()
    buffer = buffer.subarray(end + 1)
    answered(JSON.parse(line))
  }
})
stream.on('end', () => fail(3, 'the app closed the connection before answering'))

function answered(message) {
  if (message.id === undefined) return
  if (message.error) fail(message.id === 1 ? 3 : 1, message.error.message)
  if (message.id === 1) return send(2, method, JSON.parse(params))
  const result = message.result ?? {}
  process.stdout.write(json ? JSON.stringify(result) + '\n' : `${result.text ?? ''}\n`)
  process.exit(0)
}
