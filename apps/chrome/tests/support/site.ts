/**
 * The hard pages (`tests/site/`), served at two hosts of this computer: `127.0.0.1`, and
 * `localhost`, which Chrome holds for another site, as an embedded form or a consent wall is.
 */
import { join, resolve } from 'node:path'

const PAGES = resolve(import.meta.dirname, '../site')

export function serveSite(): { readonly at: (page: string) => string; readonly stop: () => void } {
  const server = Bun.serve({
    port: 0,
    hostname: '0.0.0.0',
    async fetch(request) {
      const url = new URL(request.url)
      if (url.pathname === '/slow') {
        await Bun.sleep(Number(url.searchParams.get('ms') ?? 0))
        return new Response('ok')
      }
      if (url.pathname === '/report.csv')
        return new Response('a,b\n1,2\n', { headers: { 'content-type': 'text/csv' } })
      const file = Bun.file(join(PAGES, url.pathname))
      return (await file.exists())
        ? new Response(file, { headers: { 'cache-control': 'no-store' } })
        : new Response('none', { status: 404 })
    },
  })
  return {
    at: (page) => `http://127.0.0.1:${server.port}/${page}`,
    stop: () => void server.stop(true),
  }
}
