/**
 * What the marketplaces show of the extension, read from the files they are made from: the
 * manifest's listing fields, the icon's real size, the README's first screen (what a person gets),
 * what it says it downloads and runs, the systems and the install paths. A listing that drifts
 * from this is rejected by a marketplace or reads as something it is not.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

interface Manifest {
  readonly name: string
  readonly publisher: string
  readonly displayName: string
  readonly description: string
  readonly icon: string
  readonly keywords: readonly string[]
  readonly categories: readonly string[]
  readonly homepage: string
  readonly bugs: { readonly url: string }
  readonly qna: string
  readonly sponsor: { readonly url: string }
  readonly pricing: string
  readonly extensionKind: readonly string[]
  readonly galleryBanner: { readonly color: string; readonly theme: string }
  readonly capabilities: {
    readonly untrustedWorkspaces: {
      readonly supported: boolean | string
      readonly description: string
      readonly restrictedConfigurations?: readonly string[]
    }
    readonly virtualWorkspaces: {
      readonly supported: boolean | string
      readonly description: string
    }
  }
}

const root = join(import.meta.dir, '..')
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as Manifest
const readme = readFileSync(join(root, 'README.md'), 'utf8')
const firstScreen = readme.slice(0, readme.indexOf('\n## '))
const installs = /\n## What it installs\n([\s\S]*?)\n## /.exec(readme)?.[1] ?? ''
const reference = readFileSync(join(root, '../../../site/content/docs/vscode-reference.md'), 'utf8')

describe('the manifest', () => {
  test('the icon is a 256 by 256 PNG, the size the gallery asks for on a Retina screen', () => {
    const bytes = readFileSync(join(root, manifest.icon))
    expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([256, 256])
  })

  test('the gallery banner is dark, a hex colour', () => {
    expect(manifest.galleryBanner.theme).toBe('dark')
    expect(manifest.galleryBanner.color).toMatch(/^#[0-9a-f]{6}$/i)
  })

  test('keywords are 10 to 30 distinct lower-case words (the marketplace refuses more than 30)', () => {
    expect(manifest.keywords.length).toBeGreaterThanOrEqual(10)
    expect(manifest.keywords.length).toBeLessThanOrEqual(30)
    expect(new Set(manifest.keywords).size).toBe(manifest.keywords.length)
    for (const keyword of manifest.keywords) expect(keyword).toBe(keyword.toLowerCase())
  })

  test('the keywords name no editor or product as a name of ours', () => {
    for (const banned of ['vscode', 'vs code', 'visual studio code', 'copilot']) {
      expect(manifest.keywords).not.toContain(banned)
    }
  })

  test('questions, support and cost are stated: issues, the lab’s cup, free', () => {
    expect(manifest.qna).toBe('https://github.com/localixai/localix-code/issues')
    expect(manifest.sponsor.url).toBe('https://buymeacoffee.com/localix')
    expect(manifest.pricing).toBe('Free')
    expect(manifest.bugs.url).toBe('https://github.com/localixai/localix-code/issues')
    expect(manifest.homepage).toMatch(/^https:\/\//)
  })

  test('it runs where the workspace is: remote windows host the extension and the daemon', () => {
    expect(manifest.extensionKind).toEqual(['workspace'])
  })

  test('every path is a local file: no virtual workspace', () => {
    const { virtualWorkspaces } = manifest.capabilities
    expect(virtualWorkspaces.supported).toBe(false)
    expect(virtualWorkspaces.description.length).toBeGreaterThan(10)
  })

  test('a folder not trusted is supported in part: the extension says why it waits', () => {
    const { untrustedWorkspaces } = manifest.capabilities
    expect(untrustedWorkspaces.supported).toBe('limited')
    expect(untrustedWorkspaces.description).toContain('Trust This Folder…')
  })

  test("a folder's own value of a setting is never read before it is trusted", () => {
    const { untrustedWorkspaces } = manifest.capabilities
    expect(untrustedWorkspaces.restrictedConfigurations?.toSorted()).toEqual([
      'localix.autoInstall',
      'localix.commitMessage.instructions',
      'localix.daemonPath',
      'localix.editorTools',
      'localix.location',
      'localix.openInEditorOnStart',
    ])
  })

  test('the description says what it is, in the reader’s words', () => {
    expect(manifest.description.length).toBeLessThanOrEqual(250)
    expect(manifest.description).toMatch(/Claude Code/)
    expect(manifest.description).not.toMatch(/localixd|daemon/i)
  })

  test('the categories are the two the gallery has for this', () => {
    expect(manifest.categories).toEqual(['AI', 'Chat'])
  })
})

describe('the README', () => {
  test('its first screen is what a person gets, with no word of the parts under it', () => {
    expect(firstScreen).toMatch(/Claude Code, Codex or any ACP agent/)
    expect(firstScreen).not.toMatch(/localixd|daemon|signature/i)
  })

  test('a section of its own says it downloads a program, from where, checked how, and the way out', () => {
    expect(installs).toMatch(/downloads/)
    expect(installs).toContain('dl.localix.ai')
    expect(installs).toMatch(/signature/)
    expect(installs).toMatch(/SHA-?256/)
    expect(installs).toContain('localix.autoInstall')
  })

  test('it names the systems it runs on, and the one it does not', () => {
    expect(readme).toContain('macOS or Linux')
    expect(readme).toMatch(/no Windows version yet/)
  })

  test('its identifier in the marketplaces is localix.localix-code', () => {
    // The Marketplace holds the bare name `code`: no extension may take it.
    expect(`${manifest.publisher}.${manifest.name}`).toBe('localix.localix-code')
  })

  test('it installs from the marketplaces, with the .vsix in the reference', () => {
    expect(readme).toContain(
      'https://marketplace.visualstudio.com/items?itemName=localix.localix-code',
    )
    expect(readme).toContain('https://open-vsx.org/extension/localix/localix-code')
    expect(reference).toContain('ext install localix.localix-code')
    expect(readme).not.toMatch(/until it is in the marketplaces/i)
    expect(readme).not.toMatch(/code-\d+\.\d+\.\d+\.vsix/)
  })

  test('the reference tells a person who installed a .vsix to install from a marketplace once', () => {
    expect(reference).toMatch(/\.vsix[^.]*never\s+updates/)
  })

  test('its pictures are https and not SVG (a marketplace refuses the others)', () => {
    for (const [, url] of readme.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
      expect(url).toMatch(/^https:\/\//)
      expect(url).not.toMatch(/\.svg(\?|$)/)
    }
  })
})
