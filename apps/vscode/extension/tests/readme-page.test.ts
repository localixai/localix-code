/**
 * A page of the docs as a README: its heading becomes the product's, a walkthrough's tabs its
 * pictures with their words, links and pictures work where the README is read, and the settings'
 * table is the manifest's, whatever stood there.
 */
import { expect, test } from 'bun:test'

import type { Reader } from '../../../../scripts/readme-page.ts'
import { asReadme, withSettings } from '../../../../scripts/readme-page.ts'

const PAGE = `# VS Code

Agents beside your code. See [Devices](devices.md#approve) and [the web](https://a.example/x.md).

> [!TABS] Walkthrough
> #### One
> The first words.
>
> [![First](../../public/shots/one.webp)](../../public/shots/one.webp)
> #### Two
> The second words.
>
> [![Second](../../public/shots/two.webp)](../../public/shots/two.webp)

## Settings

The extension's own:

| Setting | Default | What it does |
| --- | --- | --- |
| \`old\` | empty | Gone |

## Privacy

None is sent.
`
const READER: Reader = {
  title: 'The product for VS Code',
  page: 'vscode',
  picture: (name) => `../shots/${name}`,
  development: 'DEVELOPMENT.md',
}

test('the page reads as a README, its pictures before their words', () => {
  const readme = asReadme(PAGE, READER)
  expect(readme).toStartWith('<!-- Made from site/content/docs/vscode.md')
  expect(readme).toContain('\n# The product for VS Code\n\nAgents beside your code.')
  expect(readme).toContain('[Devices](https://localix.ai/code/docs/devices#approve)')
  expect(readme).toContain('[the web](https://a.example/x.md)')
  expect(readme).toContain(
    '![First](../shots/one.webp)\n\nThe first words.\n\n![Second](../shots/two.webp)\n\nThe second words.\n\n## Settings',
  )
  expect(readme).not.toMatch(/TABS|^> /m)
  expect(readme).toContain('[How it is built](DEVELOPMENT.md)')
  expect(asReadme(PAGE, { ...READER, development: null })).not.toContain('How it is built')
})

test('the table of settings is the manifest’s, and making it again changes nothing', () => {
  const manifest = {
    contributes: {
      configuration: {
        properties: {
          'a.path': { default: '', description: 'A | path' },
          'a.on': { default: true, markdownDescription: 'Turns `it` on' },
        },
      },
    },
  }
  const made = withSettings(PAGE, manifest)
  expect(made).toContain(
    '| `a.path` | empty | A \\| path |\n| `a.on` | `true` | Turns `it` on |\n\n## Privacy',
  )
  expect(made).not.toContain('Gone')
  expect(withSettings(made, manifest)).toBe(made)
  expect(() => withSettings('# None\n', manifest)).toThrow('no table')
})
