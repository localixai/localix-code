/**
 * The page's own files named by what they hold, for a page served through a cache: the script and
 * the stylesheet keep their fixed names (`index.js`, `index.css`: the phone's shell loads exactly
 * those), and the page asks for them with a query that is the digest of their bytes, so a release
 * is another address. A cache between the server and the person that keeps a script for hours
 * (the edge's browser lifetime replaces the server's `no-cache` for a `.js`) then cannot hand an
 * old script to a new page: a person who reloads has the release, not what they had four hours
 * ago. Pure: the build gives the page and its files' digests (`app/vite.config.ts`).
 */

/** The page with each of `files` asked by its digest: `./index.js` is `./index.js?v=<digest>`. */
export function stampedPage(html: string, files: Readonly<Record<string, string>>): string {
  let page = html
  for (const [name, digest] of Object.entries(files)) {
    const plain = `./${name}"`
    if (!page.includes(plain)) throw new Error(`the page does not name ./${name}`)
    page = page.replaceAll(plain, `./${name}?v=${digest}"`)
  }
  return page
}
