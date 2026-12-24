/**
 * The plugin as a person downloads it: `build/localix-code-figma.zip`, one folder with the three
 * files of `dist/` and the licence, which they unzip and import into Figma by its manifest. Written
 * here, with no program of the machine's: a runner has no `zip` of its own. Run after the build; a
 * build for another port is never packed, since it stands in a folder of its own (`build.ts`).
 *
 *   bun scripts/archive.ts        (in apps/figma, after `bun run build`)
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'

const root = join(import.meta.dir, '..')
const FOLDER = 'Localix Code for Figma'
const FILES: readonly (readonly [name: string, path: string])[] = [
  ...['manifest.json', 'code.js', 'ui.html'].map((file) => [file, join('dist', file)] as const),
  ['LICENSE', '../../LICENSE'],
]

/** The ZIP format's own numbers: version 2.0, names in UTF-8, deflate, 1 January 1980 for every
 *  file, so one build makes one archive. */
const VERSION = 20
const UTF8 = 0x0800
const DEFLATE = 8
const DATE = 0x21

/** Numbers of two or four bytes, the least first, as the format writes them. */
const fields = (...all: readonly (readonly [value: number, size: 2 | 4])[]): Buffer =>
  Buffer.concat(
    all.map(([value, size]) => {
      const part = Buffer.alloc(size)
      part.writeUIntLE(value, 0, size)
      return part
    }),
  )

const files: Buffer[] = []
const listed: Buffer[] = []
let at = 0
for (const [file, path] of FILES) {
  const text = readFileSync(join(root, path))
  const packed = deflateRawSync(text, { level: 9 })
  const name = Buffer.from(`${FOLDER}/${file}`)
  // What a file's own header and its line in the list at the end both say.
  const facts = fields(
    [VERSION, 2],
    [UTF8, 2],
    [DEFLATE, 2],
    [0, 2],
    [DATE, 2],
    [crc32(text), 4],
    [packed.length, 4],
    [text.length, 4],
    [name.length, 2],
    [0, 2],
  )
  const entry = Buffer.concat([fields([0x04034b50, 4]), facts, name, packed])
  const rest = fields([0, 2], [0, 2], [0, 2], [0, 4], [at, 4])
  listed.push(Buffer.concat([fields([0x02014b50, 4], [VERSION, 2]), facts, rest, name]))
  files.push(entry)
  at += entry.length
}
const list = Buffer.concat(listed)
const count = FILES.length
const end = fields(
  [0x06054b50, 4],
  [0, 2],
  [0, 2],
  [count, 2],
  [count, 2],
  [list.length, 4],
  [at, 4],
  [0, 2],
)
const out = join(root, 'build/localix-code-figma.zip')
writeFileSync(out, Buffer.concat([...files, list, end]))
