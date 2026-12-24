/**
 * What an install leaves ready, run by `bun install` at the root: the git hooks, where the tree is
 * a checkout (an archive of it has none to set), and localixd's SDK built, which the packages take
 * from its folder.
 */
import { $ } from 'bun'

const checkout = await $`git rev-parse --git-dir`.quiet().nothrow()
if (checkout.exitCode === 0) await $`lefthook install`
await $`bun run --cwd localixd/sdk build`
