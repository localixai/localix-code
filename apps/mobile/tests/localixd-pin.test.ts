/**
 * The localixd a server of the phone installs is the one the app's SDK was made from: localixd and
 * its SDK are released together under one version, and the app takes the SDK from its folder in
 * this repository (`localixd/sdk`, by `workspace:`), so the pin in `src-tauri/pins.json` follows
 * that SDK's version and never drifts from the contract the app is typed by. Bumping one without
 * the other fails here: after a release of the daemon, `bun scripts/pin-localixd.mjs` moves the
 * pin to it.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))

const SDK = '@localix-ai/localixd-sdk'

test('the localixd pin is the version of the SDK the app takes', () => {
  const app = read('../package.json') as { dependencies: Record<string, string> }
  const pins = read('../src-tauri/pins.json') as { localixd: { version: string; url: string } }
  expect(app.dependencies[SDK]).toBe('workspace:*')
  const sdk = (read('../../../localixd/sdk/package.json') as { version: string }).version
  expect(sdk).toMatch(/^\d+\.\d+\.\d+$/)
  expect(pins.localixd.version).toBe(sdk)
  expect(pins.localixd.url).toContain(`/localixd/${sdk}/localixd-${sdk}-linux-arm64`)
})

test('every package of the workspace takes the same SDK', () => {
  const versions = [
    '../package.json',
    '../../../packages/core/package.json',
    '../../../packages/runtime/package.json',
    '../../vscode/extension/package.json',
    '../../desktop/ui/package.json',
  ].map((path) => {
    const manifest = read(path) as Record<string, Record<string, string> | undefined>
    return manifest['dependencies']?.[SDK] ?? manifest['devDependencies']?.[SDK]
  })
  expect(new Set(versions)).toEqual(new Set(['workspace:*']))
})
