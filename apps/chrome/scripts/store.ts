/**
 * One version of the extension sent to the Chrome Web Store through its API (v2): the package
 * uploaded, then submitted for Google's review, after which the store publishes it by itself. A
 * version the store already has, published or in review, is left as it is, so a run may be repeated.
 *
 * CHROME_STORE_TOKEN is a short-lived access token of the service account the publisher let in
 * (`.github/workflows/chrome-release.yml`).
 * Usage: bun scripts/store.ts <zip> <version>
 */

/** The publisher and the extension in the store: addresses, not secrets. */
const ITEM =
  'publishers/759d5c34-c32a-404c-9716-5880bfdc7782/items/hpnkphckdijgfakclemldfecipodkole'

interface Revision {
  readonly state?: string
  readonly distributionChannels?: readonly { readonly crxVersion?: string }[]
}
interface Status {
  readonly publishedItemRevisionStatus?: Revision
  readonly submittedItemRevisionStatus?: Revision
  readonly lastAsyncUploadState?: string
}
interface Upload {
  readonly uploadState?: string
}

export interface Store {
  readonly origin: string
  readonly token: string
  /** Between two questions of an upload the store has not finished reading, in milliseconds. */
  readonly pauseMs: number
}

/** The states of a submission that is over without reaching anyone: the version is sent again. */
const ENDED = new Set(['REJECTED', 'CANCELLED'])

const holds = (revision: Revision | undefined, version: string): boolean =>
  revision?.distributionChannels?.some((channel) => channel.crxVersion === version) ?? false

async function ask<T>(store: Store, method: string, path: string, body?: BodyInit): Promise<T> {
  const answer = await fetch(`${store.origin}/${path}`, {
    method,
    headers: { authorization: `Bearer ${store.token}` },
    ...(body === undefined ? {} : { body }),
  })
  const text = await answer.text()
  if (!answer.ok) throw new Error(`the store answered ${answer.status} to ${path}: ${text}`)
  return JSON.parse(text) as T
}

const status = (store: Store): Promise<Status> => ask(store, 'GET', `v2/${ITEM}:fetchStatus`)

/** Waits until the store has read the package: at most sixty questions. */
async function uploaded(store: Store, first: string | undefined): Promise<void> {
  let state = first
  for (let tries = 0; state?.endsWith('IN_PROGRESS') === true && tries < 60; tries += 1) {
    await Bun.sleep(store.pauseMs)
    state = (await status(store)).lastAsyncUploadState
  }
  if (state !== 'SUCCEEDED') throw new Error(`the upload ended as ${state ?? 'nothing said'}`)
}

/** Sends the version, and says in a line what the store made of it. */
export async function send(store: Store, zip: Blob, version: string): Promise<string> {
  const now = await status(store)
  if (holds(now.publishedItemRevisionStatus, version)) return `${version} is published already`
  const sent = now.submittedItemRevisionStatus
  if (holds(sent, version) && !ENDED.has(sent?.state ?? '')) {
    return `${version} is with the store already: ${sent?.state ?? 'no state said'}`
  }
  const upload = await ask<Upload>(store, 'POST', `upload/v2/${ITEM}:upload`, zip)
  await uploaded(store, upload.uploadState)
  const published = await ask<{ readonly state?: string }>(store, 'POST', `v2/${ITEM}:publish`)
  return `${version} is submitted: ${published.state ?? 'no state said'}`
}

if (import.meta.main) {
  const [zip, version] = process.argv.slice(2)
  const token = process.env['CHROME_STORE_TOKEN']
  if (zip === undefined || version === undefined || token === undefined || token === '') {
    throw new Error('usage: CHROME_STORE_TOKEN=… bun scripts/store.ts <zip> <version>')
  }
  const store = { origin: 'https://chromewebstore.googleapis.com', token, pauseMs: 5000 }
  console.log(await send(store, Bun.file(zip), version))
}
