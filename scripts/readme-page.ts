/**
 * A page of the site's docs read as a README, pure: the page's name becomes the product's, the
 * tabs of a walkthrough its pictures with their words, a link to another page the site's address,
 * and a picture the way there from the README. And the table of settings, from the manifest that
 * declares them.
 */

const DOCS = 'https://localix.ai/code/docs'

export interface Reader {
  /** The README's own first heading. */
  readonly title: string
  /** The page's name, for its address. */
  readonly page: string
  /** Where a picture of the site's is, from the README. */
  readonly picture: (name: string) => string
  /** The notes for who changes the code, from the README; null where there are none. */
  readonly development: string | null
}

const LINKED_PICTURE = /\[!\[([^\]]*)\]\([^)]*?shots\/([^)]+)\)\]\([^)]*\)/g
const PAGE_LINK = /\]\(([a-z][a-z0-9-]*)\.md(#[^)]*)?\)/g
/** A walkthrough: a quote that opens with `[!TABS]`, to its end. */
const TABS = /^> \[!TABS\].*\n(?:>.*\n?)+/gm

/** A walkthrough's tabs one under another: each picture, then its words. */
function unrolled(tabs: string): string {
  const lines = tabs.split('\n').map((line) => line.replace(/^> ?/, ''))
  return lines
    .slice(1)
    .join('\n')
    .split(/^#### .*$/m)
    .map((tab) => tab.trim())
    .filter((tab) => tab !== '')
    .map((tab) => {
      const [words = '', ...pictures] = tab.split(/\n{2,}/)
      return [...pictures, words].join('\n\n')
    })
    .join('\n\n')
    .concat('\n')
}

/** `page`, a page of the docs, as the README of `reader`. */
export function asReadme(page: string, reader: Reader): string {
  const body = page
    .replace(/^# .*\n/, '')
    .replace(TABS, unrolled)
    .replace(LINKED_PICTURE, (_, alt: string, name: string) => `![${alt}](${reader.picture(name)})`)
    .replace(PAGE_LINK, (_, name: string, at = '') => `](${DOCS}/${name}${at})`)
    .trim()
  const more = [
    `[This page in the docs](${DOCS}/${reader.page})`,
    ...(reader.development ? [`[How it is built](${reader.development})`] : []),
    '[Changelog](https://github.com/localixai/localix-code/blob/main/CHANGELOG.md)',
    '[MIT License](https://github.com/localixai/localix-code/blob/main/LICENSE)',
  ].join(' · ')
  return `<!-- Made from site/content/docs/${reader.page}.md: change that file, then run \`bun run readmes\`. -->

# ${reader.title}

${body}

---

${more}
`
}

interface Setting {
  readonly default?: unknown
  readonly description?: string
  readonly markdownDescription?: string
}
/** The part of an editor extension's manifest the table is made from. */
export interface Manifest {
  readonly contributes: {
    readonly configuration: { readonly properties: Readonly<Record<string, Setting>> }
  }
}

const valueOf = (value: unknown): string =>
  value === '' || value === undefined || value === null ? 'empty' : `\`${String(value)}\``

const cell = (text: string): string => text.replaceAll('|', '\\|').replaceAll('\n', ' ')

/** `page` with the table under its Settings made from `manifest`. */
export function withSettings(page: string, manifest: Manifest): string {
  const rows = Object.entries(manifest.contributes.configuration.properties).map(
    ([name, setting]) =>
      `| \`${name}\` | ${valueOf(setting.default)} | ${cell(setting.markdownDescription ?? setting.description ?? '')} |`,
  )
  const table = ['| Setting | Default | What it does |', '| --- | --- | --- |', ...rows].join('\n')
  const made = page.replace(/(^## Settings\n(?:(?!^## |^\|).*\n)*)(?:\|.*\n)+/m, `$1${table}\n`)
  if (made === page && !page.includes(table)) throw new Error('no table under ## Settings')
  return made
}
