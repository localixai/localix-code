/**
 * How a program the extension runs (`npm`, `npx`, `node`, `git`) is turned into a command line
 * that starts with literal arguments and no shell: on macOS and Linux the executable found; on
 * Windows only a name `PATHEXT` allows, an `.exe` as it is, npm's `.cmd` shims as the `node` beside
 * them running npm's own script, and any other `.cmd` passed over.
 */
import { describe, expect, test } from 'bun:test'

import type { ToolSearch } from '../src/daemon/tool-command.ts'
import { resolveTool } from '../src/daemon/tool-command.ts'

const PATHEXT = '.COM;.EXE;.BAT;.CMD;.VBS;.JS'

function search(files: readonly string[], dirs: readonly string[], platform = 'win32'): ToolSearch {
  const present = new Set(files)
  return {
    platform,
    dirs,
    pathExt: PATHEXT,
    isFile: (path) => Promise.resolve(present.has(path)),
  }
}

const NODEJS = [
  'C:\\Program Files\\nodejs\\npx',
  'C:\\Program Files\\nodejs\\npx.cmd',
  'C:\\Program Files\\nodejs\\npm',
  'C:\\Program Files\\nodejs\\npm.cmd',
  'C:\\Program Files\\nodejs\\node.exe',
  'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js',
  'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js',
]

describe('a tool on Windows', () => {
  test('npx is the node beside its shim running npx-cli.js, never the extensionless script', async () => {
    const found = await resolveTool('npx', search(NODEJS, ['C:\\Program Files\\nodejs']))
    expect(found).toEqual({
      command: 'C:\\Program Files\\nodejs\\node.exe',
      args: ['C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js'],
    })
  })

  test('npm likewise runs npm-cli.js', async () => {
    const found = await resolveTool('npm', search(NODEJS, ['C:\\Program Files\\nodejs']))
    expect(found).toEqual({
      command: 'C:\\Program Files\\nodejs\\node.exe',
      args: ['C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js'],
    })
  })

  test("a shim with no node beside it takes the node on the PATH, as npm's own shim does", async () => {
    const files = [
      'C:\\Users\\dev\\AppData\\Roaming\\npm\\npx.cmd',
      'C:\\Users\\dev\\AppData\\Roaming\\npm\\node_modules\\npm\\bin\\npx-cli.js',
      'C:\\Program Files\\nodejs\\node.exe',
    ]
    const dirs = ['C:\\Users\\dev\\AppData\\Roaming\\npm', 'C:\\Program Files\\nodejs']
    expect(await resolveTool('npx', search(files, dirs))).toEqual({
      command: 'C:\\Program Files\\nodejs\\node.exe',
      args: ['C:\\Users\\dev\\AppData\\Roaming\\npm\\node_modules\\npm\\bin\\npx-cli.js'],
    })
  })

  test('an .exe runs as it is', async () => {
    const files = ['C:\\Program Files\\Git\\cmd\\git.exe']
    const found = await resolveTool('git', search(files, ['C:\\Program Files\\Git\\cmd']))
    expect(found).toEqual({ command: 'C:\\Program Files\\Git\\cmd\\git.exe', args: [] })
  })

  test("a .cmd that is not npm's cannot run without a shell: the search goes on", async () => {
    const files = ['C:\\tools\\git.cmd', 'C:\\Program Files\\Git\\cmd\\git.exe']
    const dirs = ['C:\\tools', 'C:\\Program Files\\Git\\cmd']
    expect(await resolveTool('git', search(files, dirs))).toEqual({
      command: 'C:\\Program Files\\Git\\cmd\\git.exe',
      args: [],
    })
  })

  test('an extensionless file alone is not a program here', async () => {
    const files = ['C:\\Program Files\\nodejs\\npx']
    expect(await resolveTool('npx', search(files, ['C:\\Program Files\\nodejs']))).toBeNull()
  })

  test("npm's shim without npm's script beside it is passed over", async () => {
    const files = ['C:\\Program Files\\nodejs\\npx.cmd', 'C:\\Program Files\\nodejs\\node.exe']
    expect(await resolveTool('npx', search(files, ['C:\\Program Files\\nodejs']))).toBeNull()
  })
})

describe('a tool on macOS and Linux', () => {
  test('the first executable on the PATH, with no arguments of its own', async () => {
    const files = ['/opt/homebrew/bin/npx', '/usr/local/bin/npx']
    const dirs = ['/opt/homebrew/bin', '/usr/local/bin']
    expect(await resolveTool('npx', search(files, dirs, 'darwin'))).toEqual({
      command: '/opt/homebrew/bin/npx',
      args: [],
    })
  })

  test('none on the PATH: null', async () => {
    expect(await resolveTool('npx', search([], ['/usr/bin'], 'linux'))).toBeNull()
  })
})
