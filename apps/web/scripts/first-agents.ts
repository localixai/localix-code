/**
 * `bun apps/web/scripts/first-agents.ts <localixd>`: writes `packages/contracts/src/offered-agents.json`, the first
 * agents a new server on the phone offers, as that server's own localixd will tell them. A start asks
 * which agent a person wants before there is a server to ask (`app/phone-start.tsx`), so the app
 * carries this one answer; nobody writes a name into it by hand. Run again as localixd's pin moves.
 * Localix CLI is marked as added, since the system carries it (`phone-system/Dockerfile`).
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { connect } from '../../../localixd/sdk/src/index.ts'
import { stdioTransport } from '../../../localixd/sdk/src/node/index.ts'

/** As many as the ui shows before the rest (`agent-rows.ts`, `SHOWN_FIRST`). */
const FIRST = 6
const OUT = new URL('../../../packages/contracts/src/offered-agents.json', import.meta.url)

const lacksMark = (agents: readonly { readonly icon?: string | null }[]): boolean =>
  agents.slice(0, FIRST).some((agent) => !agent.icon)

const [program] = process.argv.slice(2)
if (program === undefined) throw new Error('name the localixd to ask')
const home = mkdtempSync(join(tmpdir(), 'localixd-agents-'))
const env = { ...process.env, LOCALIXD_HOME: home }
const { localix, close } = await connect({
  transport: stdioTransport({
    command: program,
    args: ['acp', '--embedded'],
    env,
    stderr: 'ignore',
  }),
  client: { name: 'first-agents', version: '1' },
  handlers: { 'session/request_permission': () => ({ outcome: { outcome: 'cancelled' } }) },
})
try {
  if (localix === null) throw new Error('it does not speak the extension')
  // Their marks are fetched behind the first answer.
  let found = (await localix.request('_ai.localix/harnesses/available', {})).agents
  for (let tries = 0; tries < 20 && lacksMark(found); tries += 1) {
    await Bun.sleep(1000)
    found = (await localix.request('_ai.localix/harnesses/available', {})).agents
  }
  if (lacksMark(found)) throw new Error('an agent came with no mark: run it again')
  const first = found.slice(0, FIRST).map((agent) => ({
    id: agent.id,
    name: agent.name,
    version: agent.version,
    description: agent.description ?? null,
    icon: agent.icon ?? null,
    install: agent.install ?? null,
    unavailable: null,
    added: agent.id === found[0]?.id,
  }))
  await Bun.write(OUT, `${JSON.stringify(first, null, 2)}\n`)
  console.log(first.map((agent) => agent.name).join(', '))
} finally {
  close()
  rmSync(home, { recursive: true, force: true })
}
