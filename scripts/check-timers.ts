/**
 * LS-EVT-1: nothing learns or repairs state by asking on a period. A `setInterval` in a source
 * file fails unless `config/periodic-timers.json` lists the file with its count and why; a listed
 * file with fewer fails too, so the list stays true and only shrinks. Work starts from an event,
 * from a timer for one known due moment, or from a read at use.
 */
import { codeLines, workspaceSources } from './files.ts'

interface Allowed {
  readonly count: number
  /** Why this signal has to be periodic, in one sentence. */
  readonly why: string
}

const LIST = 'config/periodic-timers.json'
const CALL = /\bsetInterval\s*\(/g
const allowed = (await Bun.file(LIST).json()) as Record<string, Allowed>

const found: string[] = []
const seen = new Set<string>()
for (const file of workspaceSources()) {
  const lines = codeLines(await Bun.file(file).text())
  const count = lines.reduce((sum, line) => sum + (line.match(CALL)?.length ?? 0), 0)
  if (count === 0) continue
  seen.add(file)
  const entry = allowed[file]
  if (!entry) found.push(`${file}: ${count} setInterval, not listed`)
  else if (count !== entry.count)
    found.push(`${file}: ${count} setInterval, the list says ${entry.count}`)
}
for (const [file, entry] of Object.entries(allowed)) {
  if (!seen.has(file)) found.push(`${file}: no setInterval left, remove its entry`)
  else if (entry.why.trim().length < 20) found.push(`${file}: its entry does not say why`)
}

if (found.length > 0) {
  console.error(`LS-EVT-1, start from an event, not a period (${LIST}):\n${found.join('\n')}`)
  process.exit(1)
}
console.log(
  `check-timers ok: ${seen.size} files with a periodic timer, each listed with its reason`,
)
