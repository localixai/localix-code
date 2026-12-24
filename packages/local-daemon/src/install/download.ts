/**
 * A release file downloaded as `install.sh`'s curl line does (`--proto =https --proto-redir
 * =https`): https only, redirects followed only to https (a few at most), a size cap read as the
 * bytes arrive, a deadline, and the person's cancel.
 */
import { describeError } from '@localix-code/runtime'

import type { Net } from '../ports.ts'
import { processNet } from '../ports.ts'
import { parseVersion, RELEASES } from './release.ts'
import { InstallError } from './run-install.ts'

const MAX_REDIRECTS = 5
const TIMEOUT_MS = 120_000

async function readCapped(
  response: Response,
  url: string,
  maxBytes: number,
  onFraction?: (fraction: number) => void,
): Promise<Uint8Array> {
  const length = Number(response.headers.get('content-length'))
  const reader = response.body?.getReader()
  if (reader === undefined) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    size += next.value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      throw new InstallError(`${url} is larger than ${Math.round(maxBytes / 1048576)} MiB`)
    }
    chunks.push(next.value)
    if (onFraction !== undefined && length > 0) onFraction(Math.min(1, size / length))
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out
}

export interface DownloadOptions {
  /** Aborted when the person stops the install. */
  readonly cancel: AbortSignal
  readonly onFraction?: ((fraction: number) => void) | undefined
  readonly net?: Net | undefined
}

export async function download(
  url: string,
  maxBytes: number,
  options: DownloadOptions,
): Promise<Uint8Array> {
  const { cancel, onFraction, net = processNet } = options
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(TIMEOUT_MS)])
  let at = url
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!at.startsWith('https://')) throw new InstallError(`${at} is not https: refused`)
    let response: Response
    try {
      response = await net(at, {
        redirect: 'manual',
        signal,
        headers: { 'User-Agent': 'localix.code' },
      })
    } catch (error) {
      if (cancel.aborted) throw new InstallError('cancelled: nothing was installed')
      throw new InstallError(`could not download ${at}: ${describeError(error)}`)
    }
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location !== null) {
      at = new URL(location, at).toString()
      continue
    }
    if (!response.ok) throw new InstallError(`could not download ${at}: ${response.status}`)
    return readCapped(response, at, maxBytes, onFraction)
  }
  throw new InstallError(`${url} redirects too many times`)
}

/** The latest release's version, or null when dl.localix.ai does not say. */
export async function latestRelease(net: Net = processNet): Promise<string | null> {
  const response = await net(`${RELEASES}/latest`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
    headers: {},
  })
  return response.ok ? parseVersion(await response.text()) : null
}
