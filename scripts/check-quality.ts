/**
 * The code rules a regular expression can hold, as one ratchet (`config/quality-baseline.json`,
 * empty in a new project, so every rule is at zero):
 *
 *   switch        LS-TYPE-3  no `switch`: a strategy in a registry typed over the union
 *   kind-literal  LS-TYPE-3  a kind-like field is never compared to a string
 *   ts-enum       LS-TYPE-4  no TS `enum`: one `as const` array and its union
 *   core-io       LS-CORE-1  layers below 2 name no runtime, clock, randomness, timer or DOM
 *
 * `bun scripts/check-quality.ts --update` writes the baseline when a rule is first added to an
 * existing codebase; after that the baseline only shrinks.
 */
import { createRequire } from 'node:module'

import { codeLines, workspaceSources } from './files.ts'
import { ratchet, tally } from './ratchet.ts'

interface Place {
  readonly dir: string
  readonly layer: number
}

const KIND = '(?:kind|type|state|status|trigger)'
const RULES: Record<string, RegExp> = {
  switch: /\bswitch\s*\(/,
  'kind-literal': new RegExp(
    `\\.${KIND}\\s*[!=]==?\\s*['"\`]|['"\`]\\s*[!=]==?\\s*[\\w.]+\\.${KIND}\\b`,
  ),
  'ts-enum': /^\s*(?:export\s+)?(?:declare\s+)?(?:const\s+)?enum\s/,
}
const CORE_IO =
  /\b(?:Bun\.|process\.|Date\.now\(|new Date\(|fetch\(|Math\.random\(|crypto\.|set(?:Timeout|Interval)\(|window\.|document\.|globalThis\.)/

const layers = createRequire(import.meta.url)('../config/layers.cjs') as Record<string, Place>
const pure = Object.values(layers)
  .filter((place) => place.layer < 2)
  .map((place) => `${place.dir}/`)

const found: { rule: string; file: string }[] = []
for (const file of workspaceSources()) {
  const lines = codeLines(await Bun.file(file).text())
  for (const line of lines) {
    for (const [rule, pattern] of Object.entries(RULES)) {
      if (pattern.test(line)) found.push({ rule, file })
    }
    if (pure.some((dir) => file.startsWith(dir)) && CORE_IO.test(line)) {
      found.push({ rule: 'core-io', file })
    }
  }
}

await ratchet('check-quality', 'config/quality-baseline.json', tally(found))
