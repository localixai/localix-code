/**
 * A ratchet for rules the code does not meet yet (LS-GATE-6): the violations that exist are
 * written down once, per rule and file, and from then on may only go away. A check fails when a
 * count grows or a new file breaks a rule, and also when the baseline lists more than the code
 * has (a fix must take its entry out), so the baseline always tells the truth and reaches `{}`.
 * `--update` writes the baseline from the code and refuses to raise a count once it exists.
 */

/** Rule → file → how many times the file breaks the rule. */
export type Counts = Record<string, Record<string, number>>

export function tally(found: readonly { rule: string; file: string }[]): Counts {
  const counts: Counts = {}
  for (const { rule, file } of found) {
    const files = (counts[rule] ??= {})
    files[file] = (files[file] ?? 0) + 1
  }
  return counts
}

function differences(baseline: Counts, actual: Counts): { grown: string[]; shrunk: string[] } {
  const grown: string[] = []
  const shrunk: string[] = []
  for (const rule of new Set([...Object.keys(baseline), ...Object.keys(actual)])) {
    const was = baseline[rule] ?? {}
    const now = actual[rule] ?? {}
    for (const file of new Set([...Object.keys(was), ...Object.keys(now)])) {
      const before = was[file] ?? 0
      const after = now[file] ?? 0
      if (after > before) grown.push(`${rule}: ${file} has ${after}, the baseline allows ${before}`)
      if (after < before) shrunk.push(`${rule}: ${file} is down to ${after} from ${before}`)
    }
  }
  return { grown, shrunk }
}

function sorted(counts: Counts): Counts {
  return Object.fromEntries(
    Object.keys(counts)
      .toSorted()
      .map((rule) => {
        const files = counts[rule] ?? {}
        return [
          rule,
          Object.fromEntries(
            Object.keys(files)
              .toSorted()
              .map((f) => [f, files[f] ?? 0]),
          ),
        ]
      }),
  )
}

/** Checks `actual` against the baseline at `path`, or updates it with `--update`. */
export async function ratchet(name: string, path: string, actual: Counts): Promise<void> {
  const file = Bun.file(path)
  const exists = await file.exists()
  const baseline = exists ? ((await file.json()) as Counts) : {}
  const { grown, shrunk } = differences(baseline, actual)
  const total = Object.values(actual).reduce(
    (sum, files) => sum + Object.values(files).reduce((a, b) => a + b, 0),
    0,
  )
  if (process.argv.includes('--update')) {
    if (exists && grown.length > 0) {
      console.error(`${name}: the baseline only shrinks; fix these first:\n${grown.join('\n')}`)
      process.exit(1)
    }
    await Bun.write(path, `${JSON.stringify(sorted(actual), null, 2)}\n`)
    console.log(`${name}: baseline written, ${total} known violations left`)
    return
  }
  if (grown.length > 0) {
    console.error(`${name}: new violations (LS-GATE-6):\n${grown.join('\n')}`)
    process.exit(1)
  }
  if (shrunk.length > 0) {
    console.error(`${name}: fixed, so take them out of ${path} (--update):\n${shrunk.join('\n')}`)
    process.exit(1)
  }
  console.log(`${name} ok: ${total} known violations left in ${path}, none new`)
}
