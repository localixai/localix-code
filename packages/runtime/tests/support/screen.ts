/**
 * A device's side of its screen, for tests: the messages it sends, written out by the contract and
 * not by the code under test.
 */
const letters = new TextEncoder()

const framed = (type: number, body: Uint8Array): Uint8Array => {
  const bytes = new Uint8Array(5 + body.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 1 + body.length)
  view.setUint8(4, type)
  bytes.set(body, 5)
  return bytes
}

export const message = (type: number, body: unknown): Uint8Array =>
  framed(type, letters.encode(JSON.stringify(body)))

export const config = (over: object = {}) => ({
  codec: 'avc1.64002a',
  width: 804,
  height: 1740,
  screen: { width: 1206, height: 2622, scale: 3 },
  os: 'ios',
  name: 'phone',
  description: btoa(String.fromCharCode(1, 100, 0, 42)),
  ...over,
})

export function picture(
  type: 2 | 3,
  number: number,
  made = 0,
  data: readonly number[] = [1],
): Uint8Array {
  const body = new Uint8Array(12 + data.length)
  const view = new DataView(body.buffer)
  view.setUint32(0, number)
  view.setFloat64(4, made)
  body.set(data, 12)
  return framed(type, body)
}

/** What a viewer sent, as the device reads it: each message's type and body. */
export function heardOf(sent: readonly Uint8Array[]): readonly (readonly [number, unknown])[] {
  return sent.map((bytes) => {
    const body = new TextDecoder().decode(bytes.subarray(5))
    return [bytes[4] ?? 0, body === '' ? null : JSON.parse(body)] as const
  })
}
