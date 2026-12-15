// Runs the given acceptance files on Postgres (scripts/acceptance): starts the run's container
// (lib/postgres.mjs), hands it to node:test through CODE_TEST_POSTGRES, and removes it at the end,
// whatever the cases did. Exits with node:test's status.
import { spawnSync } from 'node:child_process'
import { POSTGRES_VAR, STORE_VAR, startPostgres, stopPostgres } from './lib/postgres.mjs'

const files = process.argv.slice(2)
const info = await startPostgres()
const stop = () => stopPostgres(info)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => {
    stop()
    process.exit(1)
  })
}
let status = 1
try {
  if (info.error) {
    console.error(`no Postgres for this run: ${info.error}`)
  } else {
    const env = { ...process.env, [STORE_VAR]: 'postgres', [POSTGRES_VAR]: JSON.stringify(info) }
    const r = spawnSync(process.execPath, ['--test', '--test-concurrency=3', ...files], { env, stdio: 'inherit' })
    status = r.status ?? 1
  }
} finally {
  stop()
}
process.exit(status)
