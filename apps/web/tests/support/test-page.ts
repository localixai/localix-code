/**
 * The page the link's and the rig's tests run on (`playwright.config.ts` serves it with `bun
 * tests/support/test-page.ts`): an empty document of its own origin on this computer, a secure
 * context with IndexedDB and WebCrypto, where a test puts the bundled entries (`relay.ts`).
 * Nothing of the app runs on it, so the keys and the log a test reads are the test's alone. The
 * rig lets this origin in (`startRig(TEST_PAGE)`).
 */
import { treePort } from '../../../../scripts/tree-port.ts'

/** The port the page is served on: the tree's own, so that no other tree's page is tested. */
export const TEST_PAGE_PORT = treePort('test-page')

/** The page's origin, as the rig's daemon is told to let it in. */
export const TEST_PAGE = `http://127.0.0.1:${TEST_PAGE_PORT}`

const DOCUMENT = '<!doctype html><meta charset="utf-8"><title>Localix Code tests</title>'

if (import.meta.main) {
  Bun.serve({
    hostname: '127.0.0.1',
    port: TEST_PAGE_PORT,
    fetch: () =>
      new Response(DOCUMENT, { headers: { 'content-type': 'text/html; charset=utf-8' } }),
  })
}
