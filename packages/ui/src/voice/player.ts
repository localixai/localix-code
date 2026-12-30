/**
 * What the computer says, heard here: pieces of sound that come faster than they last, played one right after another. The page
 * plays them itself, so its own microphone knows what of a room's sound is them (`page-microphone.ts`).
 */

const RATE = 44_100
/** A piece that comes late begins this much after now, so its first sound is not cut. */
const LEAD_S = 0.03

export interface Player {
  readonly piece: (data: string) => void
  /** No more pieces come: `heard` once the last was heard. */
  readonly last: () => void
  readonly stop: () => void
}

/** 16-bit samples in base64 as the page plays them. */
export function samplesOf(data: string): Float32Array<ArrayBuffer> {
  const bytes = Uint8Array.from(atob(data), (sign) => sign.codePointAt(0) ?? 0)
  const view = new DataView(bytes.buffer)
  return Float32Array.from(
    { length: bytes.length >> 1 },
    (_, at) => view.getInt16(at * 2, true) / 32_768,
  )
}

export function openPlayer(heard: () => void): Player {
  const context = new AudioContext({ sampleRate: RATE })
  void context.resume()
  let end = 0
  let playing = 0
  let isLast = false
  let isOver = false
  const over = () => {
    if (isOver) return
    isOver = true
    void context.close()
  }
  const settle = () => {
    if (isOver || !isLast || playing > 0) return
    over()
    heard()
  }
  return {
    piece: (data) => {
      const samples = samplesOf(data)
      if (isOver || samples.length === 0) return
      const buffer = context.createBuffer(1, samples.length, RATE)
      buffer.copyToChannel(samples, 0)
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(context.destination)
      end = Math.max(end, context.currentTime + LEAD_S)
      source.start(end)
      end += buffer.duration
      playing += 1
      source.addEventListener('ended', () => {
        playing -= 1
        settle()
      })
    },
    last: () => {
      isLast = true
      settle()
    },
    stop: over,
  }
}
