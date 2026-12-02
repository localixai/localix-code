/**
 * LS-EVID-2, LS-EVID-8, LS-REPO-3: a test's kind is in its name and it lives in its workspace's
 * `tests/` folder. Allowed names: `x.test.ts` (unit), `x.property.test.ts`,
 * `x.integration.test.ts`, `x.e2e.test.ts`; helpers go in `tests/support/`. No focused or
 * switched-off test (`.only`, `.skip`, `.todo`).
 */
import { repoFiles } from './files.ts'

const TEST = /\.(?:test|spec)\.tsx?$/
const PLACE = /^(?:packages|apps)\/[^/]+\/tests\//
const NAME = /^[a-z0-9-]+(?:\.(?:property|integration|e2e))?\.test\.tsx?$/
const SWITCHED = /\b(?:test|it|describe)\.(?:only|skip|todo)\s*\(|\bx(?:it|describe)\s*\(/

const files = repoFiles()
const found: string[] = []
for (const file of files) {
  const inTests = PLACE.test(file)
  if (TEST.test(file)) {
    const name = file.split('/').pop() ?? file
    if (!inTests) found.push(`${file}: a test outside its workspace's tests/ folder`)
    if (!NAME.test(name))
      found.push(`${file}: not a known test kind (x[.property|.integration|.e2e].test.ts)`)
    if (SWITCHED.test(await Bun.file(file).text()))
      found.push(`${file}: a focused or switched-off test`)
  } else if (inTests && /\.tsx?$/.test(file) && !/\/tests\/support\//.test(file)) {
    found.push(`${file}: a helper outside tests/support/`)
  }
}

if (found.length > 0) {
  console.error(`check-test-layout:\n${found.join('\n')}`)
  process.exit(1)
}
const count = files.filter((file) => TEST.test(file)).length
console.log(`check-test-layout ok: ${count} test files, each named for its kind and in tests/`)
