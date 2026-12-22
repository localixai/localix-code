/**
 * The preview's machine (TERM-118, dev only): Vite starts `localixd`'s `web-rig` beside the page,
 * a real daemon behind the test relay with a test account, and answers the page at `/rig/*` for
 * what a person would do on the machine: the rig's ready line, the code the page shows approved,
 * the device let use a shell, and a project with a Git repository opened; `/rig/scene` passes
 * one rig command through for a scene set up from outside the page. The binaries are the
 * daemon's debug build, copied to a folder of the run so a later build cannot retire them.
 */
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, mkdtempSync, mkdirSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import type { Plugin } from 'vite'

import { isDevice } from '../src/host/account-computers.ts'

const DAEMON_DIR = resolve(import.meta.dirname, '../../../localixd')

type Said = Record<string, unknown>

/** The rig, one command a line and its answer, one at a time. */
function startRig(origin: string) {
  execFileSync(
    'cargo',
    [
      'build',
      '-p',
      'localixd',
      '-p',
      'localixd-conformance',
      '--bin',
      'localixd',
      '--bin',
      'web-rig',
    ],
    {
      cwd: DAEMON_DIR,
      stdio: 'inherit',
    },
  )
  const bin = mkdtempSync(join(tmpdir(), 'localix-preview-'))
  for (const name of ['localixd', 'web-rig'])
    copyFileSync(join(DAEMON_DIR, 'target/debug', name), join(bin, name))
  const child = spawn(
    join(bin, 'web-rig'),
    ['--daemon', join(bin, 'localixd'), '--origin', origin],
    {
      stdio: ['pipe', 'pipe', 'inherit'],
    },
  )
  // A rig that ended (Vite restarting the server, a crash) fails the asks after it with its end;
  // a write to its closed input never takes the server down.
  child.stdin.on('error', () => undefined)
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const read = async (): Promise<Said> => {
    const line = await lines.next()
    if (line.done) throw new Error('the rig ended')
    return JSON.parse(line.value) as Said
  }
  let queue: Promise<unknown> = Promise.resolve()
  const ask = (command: Said): Promise<Said> => {
    const asked = queue.then(() => {
      if (child.exitCode !== null || child.stdin.destroyed) throw new Error('the rig ended')
      child.stdin.write(`${JSON.stringify(command)}\n`)
      return read()
    })
    queue = asked.catch(() => undefined)
    return asked
  }
  return { ready: read(), ask, stop: () => child.kill() }
}

/** A project `alpha` on the machine: a Git repository on a branch, a file changed on it. */
async function project(ask: (command: Said) => Promise<Said>): Promise<string> {
  // A local command's answer comes under its own name.
  const local = async (command: Said) => (await ask(command))[Object.keys(command)[0] ?? ''] as Said
  const root = ((await local({ openProject: 'alpha' }))['project'] as { path: string }).path
  const git = (...args: string[]) => local({ git: { root: 'alpha', args } })
  const write = (path: string, text: string) => local({ writeFile: { root: 'alpha', path, text } })
  mkdirSync(join(root, 'src', 'auth'), { recursive: true })
  await write('src/auth/legacy.ts', 'export const enabled = false\n')
  await write('src/auth/login.ts', 'export const attempts = 1\n')
  await write('notes.md', 'first\n')
  await write(
    'graph.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600"><rect width="1200" height="600" fill="#345"/><circle cx="600" cy="300" r="120" fill="#fc6"/></svg>\n',
  )
  await write('README.md', '# alpha\n\nA project on the preview machine.\n')
  await git('init', '-q', '-b', 'main')
  await git('add', '.')
  await git('commit', '-q', '-m', 'start')
  await git('checkout', '-q', '-b', 'fix/login')
  await write('notes.md', 'first\nsecond\n')
  await git('rm', '--quiet', '--', 'src/auth/legacy.ts')
  await git('reset', '--quiet', 'HEAD', '--', 'src/auth/legacy.ts')
  await write('src/auth/login.ts', 'export const attempts = 3\n')
  await write('src/auth/session.ts', 'export const session = true\n')
  // A second project, so there is one to switch to.
  await local({ openProject: 'beta' })
  await local({ writeFile: { root: 'beta', path: 'README.md', text: '# beta\n' } })
  return root
}

const body = async (request: IncomingMessage): Promise<Said> => {
  let text = ''
  for await (const chunk of request) text += String(chunk)
  return text === '' ? {} : (JSON.parse(text) as Said)
}

const json = (response: ServerResponse, value: unknown) => {
  response.setHeader('content-type', 'application/json')
  response.end(JSON.stringify(value))
}

/**
 * The shell each device the page joined as may open on the machine: its grant written, and
 * answered once the machine took it.
 */
function deviceShells(rig: ReturnType<typeof startRig>): (id: unknown) => Promise<unknown> {
  // The devices the page joined as, oldest first. The daemon keeps at most 64 devices
  // (`MAX_DEVICES` in `localixd/crates/trust`) and each page load in a fresh browser context
  // joins as a new one, so a suite that repeats met "joining ended as denied" after ~60 loads.
  // The machine forgets the oldest beyond `KEEP` (`devices remove`, as a person would), which
  // leaves far more than any suite has open at once.
  const KEEP = 24
  const devices = new Set<string>()
  const forget = async () => {
    for (const old of Array.from(devices).slice(0, Math.max(0, devices.size - KEEP))) {
      devices.delete(old)
      await rig.ask({ remove: old })
    }
  }
  // How many grant sets the machine has applied: its watch of `access.toml` logs each.
  const applied = async () => {
    const logged = (await rig.ask({ logged: {} }))['logged']
    return (typeof logged === 'string' ? logged : '')
      .split('\n')
      .filter((line) => line.includes('"event":"access.grants"')).length
  }
  /**
   * Writes the grants and answers once the machine has taken them: the rig's write returns as
   * the file is written, and the daemon reads it on its own watch a moment later, so a page
   * that opened a shell at once was refused (`terminals.shell`). One write at a time.
   */
  let granting: Promise<unknown> = Promise.resolve()
  const grant = (text: string) => {
    const step = granting.then(async () => {
      const before = await applied()
      await rig.ask({ access: text })
      for (let waited = 0; waited < 5000; waited += 50) {
        if ((await applied()) > before) return {}
        await new Promise((done) => setTimeout(done, 50))
      }
      throw new Error('the machine did not take the new grants')
    })
    granting = step.catch(() => undefined)
    return step
  }
  return (id) => {
    if (typeof id !== 'string' || !isDevice(id)) throw new Error('Invalid device')
    devices.add(id)
    return forget().then(() =>
      grant(
        Array.from(
          devices,
          (device) => `[devices.${device}]\nprofile = "owner"\nallow = ["terminals.shell"]\n`,
        ).join('\n'),
      ),
    )
  }
}

export function rigPlugin(origin: string): Plugin {
  return {
    name: 'localix-preview-rig',
    configureServer(server) {
      const rig = startRig(origin)
      const root = rig.ready.then(() => project(rig.ask))
      // Kept for the page to ask; a failure is told there, not thrown from the server.
      root.catch((error: unknown) =>
        server.config.logger.error(`the preview's project: ${String(error)}`),
      )
      server.httpServer?.once('close', rig.stop)
      let adding: Promise<{ machine: string; root: string }> | undefined
      const add = async () => {
        const machine = (await rig.ask({ addMachine: {} }))['addMachine']
        if (typeof machine !== 'string') throw new Error('The preview machine could not join.')
        const folder = (await rig.ask({ secondFolder: 'alpha' }))['secondFolder']
        if (typeof folder !== 'string') throw new Error('The project could not open.')
        return { machine, root: folder }
      }
      const shell = deviceShells(rig)
      const routes: Record<string, (said: Said) => Promise<unknown>> = {
        '/rig/ready': async () => ({
          ...((await rig.ready)['ready'] as Said),
          root: await root,
          token: (await rig.ask({ token: {} }))['token'],
          second: await adding,
        }),
        '/rig/machine': () =>
          (adding ??= add().catch((error: unknown) => {
            adding = undefined
            throw error
          })),
        // The machine lists the page's request as a person would (`devices requests`), which
        // brings the code to the page; then the code it shows is approved.
        '/rig/requests': () => rig.ask({ requests: {} }),
        '/rig/approve': ({ code }) => rig.ask({ approve: code }),
        '/rig/token': async () => ({ token: (await rig.ask({ token: {} }))['token'] }),
        '/rig/shell': ({ id }) => shell(id),
        // One command of the rig's as a person would act on the machine (`openProject`,
        // `writeFile`, `git`, `createWork`, `updateWork`, `call`), for a scene set up from outside
        // the page: the landing's stills (the workspace's brand kit) put a project, an agent and
        // its cards on the machine through it.
        '/rig/scene': (command) => rig.ask(command),
      }
      server.middlewares.use((request, response, next) => {
        const route = routes[request.url ?? '']
        if (route === undefined) return next()
        if (request.method !== 'POST' || request.headers.origin !== origin) {
          response.statusCode = 403
          return response.end()
        }
        body(request)
          .then(route)
          .then(
            (value) => json(response, value),
            (error: unknown) => {
              response.statusCode = 500
              json(response, { failed: String(error) })
            },
          )
      })
    },
  }
}
