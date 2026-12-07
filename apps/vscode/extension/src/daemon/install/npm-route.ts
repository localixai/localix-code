/**
 * localixd through npm: updating a daemon installed with `npm install -g localixd` by the npm
 * beside it (else the one on the search `PATH`), and running it through `npx` while nothing is
 * installed and the signed download could not be had. Literal arguments, no shell, a deadline;
 * npm's output goes to the log.
 */
import { dirname } from 'node:path'

import type { Log } from '@localix-code/runtime'
import { locateTool } from '../locate.ts'
import { childEnv } from '../shell-path.ts'
import { runLiteral } from './spawn-literal.ts'

const NPM_TIMEOUT_MS = 180_000
/** The version npx runs when the latest cannot be learned (dl.localix.ai unreachable). */
const NPX_FALLBACK_VERSION = '0.4.0'

export type NpmResult = { readonly ok: true } | { readonly ok: false; readonly reason: string }

/** `npm install -g localixd@<version>` with the npm next to the found `localixd` link. */
export async function updateThroughNpm(
  linkPath: string,
  version: string,
  log: Log,
): Promise<NpmResult> {
  const npm = await locateTool('npm', dirname(linkPath))
  if (npm === null) return { ok: false, reason: 'npm was not found' }
  const args = [...npm.args, 'install', '-g', `localixd@${version}`]
  log.info(`running ${npm.command} ${args.join(' ')}`)
  const ran = await runLiteral(npm.command, args, {
    env: await childEnv(),
    timeoutMs: NPM_TIMEOUT_MS,
  })
  for (const line of ran.stdout.split('\n').filter((text) => text.trim().length > 0)) {
    log.info(`[npm] ${line}`)
  }
  if (ran.failed !== null) return { ok: false, reason: ran.failed }
  if (ran.code !== 0) {
    return { ok: false, reason: `npm ended with code ${ran.code} (permissions, or no network)` }
  }
  return { ok: true }
}

/** The npx command line that runs localixd without installing it; null without npx. */
export async function npxRunner(
  version: string | null,
): Promise<{ readonly command: string; readonly args: readonly string[] } | null> {
  const npx = await locateTool('npx')
  return npx === null
    ? null
    : {
        command: npx.command,
        args: [...npx.args, '--yes', `localixd@${version ?? NPX_FALLBACK_VERSION}`],
      }
}
