/**
 * Bodies deflated and inflated by the platform's compression streams, which every page has, secure
 * or not: one place for each cryptography the link runs on.
 */
import { CryptoError } from '../crypto/port.ts'
import { joined, plain } from '../protocol/bytes.ts'

async function piped(data: Uint8Array, stream: CompressionStream | DecompressionStream) {
  return new Blob([plain(data)]).stream().pipeThrough(stream).getReader()
}

export async function inflateRaw(data: Uint8Array, limit: number): Promise<Uint8Array> {
  const reader = await piped(data, new DecompressionStream('deflate-raw'))
  const parts: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > limit) {
        await reader.cancel()
        throw new CryptoError('too_large', 'a body inflates past the limit')
      }
      parts.push(value)
    }
  } catch (error) {
    if (error instanceof CryptoError) throw error
    throw new CryptoError('inflate', String(error))
  }
  return joined(parts)
}

export async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const reader = await piped(data, new CompressionStream('deflate-raw'))
  const parts: Uint8Array[] = []
  for (let next = await reader.read(); !next.done; next = await reader.read())
    parts.push(next.value)
  return joined(parts)
}
