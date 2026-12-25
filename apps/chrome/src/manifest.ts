/**
 * The extension's manifest (Manifest V3) as data, typed by the keys this extension uses and the
 * values Chrome documents for each (developer.chrome.com/docs/extensions/reference/manifest): a
 * key Chrome does not know, a permission outside the closed list or a page the build does not
 * make fails to compile. It is held to SchemaStore's schema of the manifest too, as flowapi types
 * it (`schema/README.md`). The build writes it as `dist/manifest.json` (`vite.config.ts`).
 *
 * What each permission is for: `sidePanel` the chat beside a tab; `nativeMessaging` starting
 * localixd on this machine, the only way the extension reaches it; `scripting` reading a tab's
 * selection and text when a prompt carries it, and the agent's hands in the page beside the chat
 * (the probe in the tab's isolated world, `src/hands/`); `debugger` those hands' real presses and
 * keys, and a page out of sight kept drawing, in the tab the agent works in and only while it
 * does (`src/hands/held-tabs.ts`): Chrome says so in a bar meanwhile, whose Cancel ends the
 * agent's work; `webNavigation` when a page the agent opened is there to be read, why one did not
 * load, and which tabs its page opened (`src/hands/tab-load.ts`, `opened-tabs.ts`): no history is
 * kept or sent; `tabGroups` the person's tabs grouped by the agent when they ask it to sort them
 * (titles and addresses only, nothing read inside), and the group "Localix" that holds the tabs an
 * agent with no chat beside opens for itself; `contextMenus` the page's right-click items that ask
 * the chat about the page or its selection; `storage` the selection kept in the session's memory
 * until the panel opening for it reads it (`src/asks.ts`), and there too the numbers of the tabs
 * the worker holds, so that its next run lets go of them (`src/hands/leftovers.ts`).
 * Hosts: every page, so a tab the chat sits beside can be read after it moved on from the page the
 * panel opened on, its picture taken (`captureVisibleTab` asks for every page), and a tab's address
 * and title seen as they change, with no `tabs` permission (Chrome tells them to an extension that
 * may reach the page; Chrome's own pages stay unnamed). The pages reach no address: localixd is a program Chrome starts, not a server.
 *
 * `key` is the extension's public key: it fixes the id of the extension loaded unpacked
 * (`nnpccconldndckkkfgjhnininfjmapfp`). Its private half is the lab's, kept out of this
 * repository. The store signs what it installs with a key of its own, so there the id is
 * `hpnkphckdijgfakclemldfecipodkole`, and the package sent to it carries no `key`
 * (`docs/release-checklist.md`). localixd lets both start it (`localixd browsers`).
 */

import type { Root as SchemaManifest } from './generated/manifest-schema.ts'

/** The permissions this extension asks for: a closed list, each named in the header above. */
export const PERMISSIONS = [
  'sidePanel',
  'nativeMessaging',
  'scripting',
  'debugger',
  'webNavigation',
  'tabGroups',
  'contextMenus',
  'storage',
] as const
type Permission = (typeof PERMISSIONS)[number]

/** The pages the build makes, by the path the manifest names them at. */
export const PAGES = { panel: 'panel.html' } as const

/** The service worker's file, as the build names it. */
export const WORKER = 'background.js'

/** The keys of Manifest V3 this extension sets, as Chrome documents them. */
export interface Manifest {
  readonly manifest_version: 3
  readonly name: string
  readonly short_name: string
  readonly description: string
  /** One to four dot-separated integers. */
  readonly version: string
  /** The public key, base64 DER: it fixes the extension's id. */
  readonly key: string
  readonly minimum_chrome_version: string
  readonly icons: Readonly<Record<'16' | '32' | '48' | '128', string>>
  readonly action: {
    readonly default_title: string
    readonly default_icon: Readonly<Record<'16' | '32', string>>
  }
  readonly commands: Readonly<
    Record<
      '_execute_action',
      { readonly suggested_key: { readonly default: string; readonly mac: string } }
    >
  >
  readonly background: { readonly service_worker: typeof WORKER; readonly type: 'module' }
  readonly side_panel: { readonly default_path: (typeof PAGES)['panel'] }
  readonly permissions: readonly Permission[]
  readonly host_permissions: readonly string[]
  readonly content_security_policy: { readonly extension_pages: string }
}

/** The pages run only the extension's own scripts, which reach no address but their own files; a
 *  picture an answer shows from the web is loaded from its address (TERM-169). */
const CSP = "script-src 'self'; object-src 'self'; connect-src 'self'"

/** The extension's public key (`key`), base64 DER; the id it gives is `EXTENSION_ID`. */
const KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAzO4yWVuod9Bn7C4jEFhAV/3o3gYdEksaIoWf9/pjirP9umbKUJHkKoayS1it+/zDYlzT1+hdv2MJJk8kHB8TeiH6K/AIaHJg7H3bAjrlnroQmTHb6NXDEZfXaq/aCjI2NSOoMP3J0bWrOm/fANvbvNIm0rRwaujC4KxrPRZvdo2aYK2fLsARYxje99Ip4wVy34p3x26DfbfrmVN1cd8a5Xa1XAkAMGkiI6UUT7602gHVuOOCjz6iMB/pMVK6gibDET8zd41DNmu+t8NHipd8OoK16ps1kzs+X8ZRYY+Tl7A4KB8fi86pNmDsNR/LxjNYx4n3D3UbVuxPgQ4FBwreDQIDAQAB'

/** The id Chrome gives the extension loaded unpacked, by its key. */
export const EXTENSION_ID = 'nnpccconldndckkkfgjhnininfjmapfp'

export function manifestOf(version: string): Manifest {
  const manifest = {
    manifest_version: 3,
    name: 'Localix Code',
    short_name: 'Localix Code',
    description:
      'Your coding agents beside every page: Claude Code, Codex or any ACP agent, through localixd.',
    version,
    key: KEY,
    // `sidePanel.open` from the action's click came in Chrome 116, and `light-dark()`, which the
    // theme follows the system's appearance with, in 123.
    minimum_chrome_version: '123',
    icons: {
      '16': 'icons/16.png',
      '32': 'icons/32.png',
      '48': 'icons/48.png',
      '128': 'icons/128.png',
    },
    action: {
      default_title: 'Open Localix Code beside this tab',
      default_icon: { '16': 'icons/16.png', '32': 'icons/32.png' },
    },
    // The toolbar button's own shortcut: it opens the chat beside the tab in front, as a click.
    // On macOS, Option+L types a symbol in text fields, so mac binds Command+Shift+L instead.
    commands: { _execute_action: { suggested_key: { default: 'Alt+L', mac: 'Command+Shift+L' } } },
    background: { service_worker: WORKER, type: 'module' },
    side_panel: { default_path: PAGES.panel },
    permissions: [...PERMISSIONS],
    host_permissions: ['<all_urls>'],
    content_security_policy: { extension_pages: CSP },
  } satisfies Manifest
  return manifest satisfies SchemaManifest
}
