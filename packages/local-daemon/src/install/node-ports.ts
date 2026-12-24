/**
 * The installer's ports on this machine: the system name (with Rosetta asked through `sysctl`),
 * downloads (`download.ts`), the signature checked by `ssh-keygen -Y verify` against the release
 * key, SHA-256, gunzip, a private work folder (removed after), the new executable run once with
 * a home of its own, the placement plan carried out step by step, and the placed program's
 * `browsers` run; and what a localixd already installed says its version is. No shell anywhere.
 */
import { createHash } from 'node:crypto'
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readlink,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzip } from 'node:zlib'

import type { Net } from '../ports.ts'
import { download } from './download.ts'
import type { Step } from './placement.ts'
import { binsOf, linkOf, placementPlan } from './placement.ts'
import { NAMESPACE, parseVersion, signersLine, systemName } from './release.ts'
import type { InstallPorts } from './run-install.ts'
import { InstallError } from './run-install.ts'
import { runLiteral } from './spawn-literal.ts'

const TOOL_TIMEOUT_MS = 20_000

type Steps = {
  readonly [K in Step['op']]: (step: Extract<Step, { readonly op: K }>) => Promise<unknown>
}

const STEPS: Steps = {
  mkdir: (step) => mkdir(step.path, { recursive: true }),
  chmod: (step) => chmod(step.path, step.mode),
  copy: (step) => copyFile(step.from, step.to),
  rename: (step) => rename(step.from, step.to),
  remove: (step) => rm(step.path, { force: true }),
  symlink: (step) => symlink(step.target, step.path),
}

/** Carries out a placement plan, in order; the first failing step stops it. */
async function applySteps(steps: readonly Step[]): Promise<void> {
  for (const step of steps) await (STEPS[step.op] as (step: Step) => Promise<unknown>)(step)
}

async function translated(): Promise<boolean> {
  if (process.platform !== 'darwin' || process.arch !== 'x64') return false
  const ran = await runLiteral('sysctl', ['-n', 'sysctl.proc_translated'], {
    timeoutMs: TOOL_TIMEOUT_MS,
  })
  return ran.stdout.trim() === '1'
}

/** The version the localixd at `path` says to `--version`; null when it does not run or say one. */
export async function installedVersion(path: string): Promise<string | null> {
  const ran = await runLiteral(path, ['--version'], { timeoutMs: TOOL_TIMEOUT_MS })
  return ran.code === 0 ? parseVersion(ran.stdout) : null
}

/** The ports and the work folder they use; `dispose` removes it. */
export async function nodePorts(
  cancel: AbortSignal,
  progress: (text: string, share: number) => void,
  net?: Net,
): Promise<{ readonly ports: InstallPorts; dispose(): Promise<void> }> {
  if (process.getuid?.() === 0)
    throw new InstallError('the editor runs as root: localixd installs for a person, not root')
  const work = await mkdtemp(join(tmpdir(), 'localixd-install-'))
  const home = homedir()
  const ports: InstallPorts = {
    system: async () => systemName(process.platform, process.arch, await translated()),
    fetch: (url, maxBytes, onFraction) => download(url, maxBytes, { cancel, onFraction, net }),
    verify: async (sums, signature) => {
      await writeFile(join(work, 'signers'), signersLine())
      await writeFile(join(work, 'SHA256SUMS.sig'), signature)
      const args = [
        '-Y',
        'verify',
        '-f',
        join(work, 'signers'),
        '-I',
        NAMESPACE,
        '-n',
        NAMESPACE,
        '-s',
        join(work, 'SHA256SUMS.sig'),
      ]
      const ran = await runLiteral('ssh-keygen', args, { input: sums, timeoutMs: TOOL_TIMEOUT_MS })
      if (ran.failed !== null)
        throw new InstallError('ssh-keygen (OpenSSH) is needed to check the release')
      return ran.code === 0
    },
    sha256: (bytes) => createHash('sha256').update(bytes).digest('hex'),
    gunzip: (bytes) =>
      new Promise((resolve, reject) =>
        gunzip(bytes, (error, out) =>
          error === null ? resolve(out) : reject(new InstallError('could not unpack the build')),
        ),
      ),
    stage: async (bytes) => {
      const path = join(work, 'localixd')
      await writeFile(path, bytes, { mode: 0o755 })
      return path
    },
    runVersion: async (path) => {
      const env = { ...process.env, LOCALIXD_HOME: join(work, 'home') }
      const ran = await runLiteral(path, ['--version'], { env, timeoutMs: TOOL_TIMEOUT_MS })
      return ran.code === 0 ? ran.stdout : ''
    },
    place: async (staged, version) => {
      const existing = await readdir(binsOf(home)).catch(() => [])
      const previous = await readlink(linkOf(home)).catch(() => null)
      const plan = placementPlan({
        home,
        version,
        staged,
        existing,
        previous,
        tag: String(process.pid),
      })
      await applySteps(plan.steps)
      return plan.link
    },
    browsers: async (path) => {
      const ran = await runLiteral(path, ['browsers'], { timeoutMs: TOOL_TIMEOUT_MS })
      if (ran.failed !== null) throw new InstallError(`${path} browsers did not run: ${ran.failed}`)
      if (ran.code !== 0) throw new InstallError(`${path} browsers exited with ${String(ran.code)}`)
    },
    progress,
  }
  return { ports, dispose: () => rm(work, { recursive: true, force: true }) }
}
