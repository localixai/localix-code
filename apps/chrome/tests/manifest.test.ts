/**
 * The manifest the build writes: Manifest V3, a service worker and a side panel that are the
 * files the build makes, only the permissions the header of `src/manifest.ts` names, pages that
 * run no script but their own and reach no address, and the key that gives the extension the id
 * localixd lets start it.
 */
import { describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { EXTENSION_ID, manifestOf, PAGES, PERMISSIONS, WORKER } from '../src/manifest.ts'

/** The id Chrome derives from a key: SHA-256 of its DER, the first 32 hex digits as a to p. */
const idOf = (key: string): string =>
  createHash('sha256')
    .update(Buffer.from(key, 'base64'))
    .digest('hex')
    .slice(0, 32)
    .replaceAll(/[0-9a-f]/g, (digit) => String.fromCodePoint(97 + Number.parseInt(digit, 16)))

const manifest = manifestOf('1.2.3')

describe('manifestOf', () => {
  test('is Manifest V3 at the version it is given', () => {
    expect(manifest.manifest_version).toBe(3)
    expect(manifest.version).toBe('1.2.3')
  })

  test('names the pages and the worker the build makes', () => {
    expect(manifest.background).toEqual({ service_worker: WORKER, type: 'module' })
    expect(manifest.side_panel.default_path).toBe(PAGES.panel)
  })

  test('asks for the closed list of permissions and no other', () => {
    expect(manifest.permissions).toEqual([...PERMISSIONS])
    // Each one is named in the manifest's header and in the README's table: a new one is a choice.
    expect([...manifest.permissions].toSorted()).toEqual([
      'contextMenus',
      'debugger',
      'nativeMessaging',
      'scripting',
      'sidePanel',
      'storage',
      'tabGroups',
      'webNavigation',
    ])
  })

  test('reads tabs by its hosts, with no `tabs` permission and its history warning', () => {
    expect(manifest.permissions).not.toContain('tabs')
    expect(manifest.host_permissions).toEqual(['<all_urls>'])
  })

  test('the toolbar button has a shortcut, which opens the chat as a click does', () => {
    expect(manifest.commands['_execute_action'].suggested_key).toEqual({
      default: 'Alt+L',
      mac: 'Command+Shift+L',
    })
  })

  test('asks for nothing that reads or changes the browser beyond the tabs acted in', () => {
    // The debugger drives a tab (`src/hands/debug.ts` names every command it is sent); what a
    // person keeps in the browser is none of the extension's.
    for (const none of ['cookies', 'history', 'bookmarks', 'downloads', 'webRequest', 'management'])
      expect([...manifest.permissions] as string[]).not.toContain(none)
    expect(manifest.permissions).toContain('tabGroups')
  })

  test('lets the pages run only their own scripts and reach no address', () => {
    const csp = manifest.content_security_policy.extension_pages
    expect(csp).toContain("script-src 'self'")
    expect(csp).toContain("connect-src 'self'")
    expect(csp).not.toMatch(/https?:|wss?:/)
  })

  test('its key gives the id localixd lets start it', () => {
    expect(idOf(manifest.key)).toBe(EXTENSION_ID)
    // localixd lets this id in without being told (`localixd browsers`).
    const daemon = readFileSync(
      resolve(import.meta.dir, '../../../localixd/crates/localixd/data/extensions.json'),
      'utf8',
    )
    expect(daemon).toContain(`"${EXTENSION_ID}"`)
  })

  test('is a version Chrome reads: one to four dot-separated integers', () => {
    expect(manifest.version).toMatch(/^\d+(?:\.\d+){0,3}$/)
  })
})
