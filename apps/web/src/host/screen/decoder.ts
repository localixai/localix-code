/**
 * A device's pictures decoded (TERM-183) by the browser's own video decoder, asked for the least
 * delay: each is painted as it comes out and let go of at once, since a decoder holds only a few.
 */
import type { MakeDecoder } from '@localix-code/runtime'

import type { Painter } from './painter.ts'

/** Whether a decoder can still be closed: one that failed closed itself. */
const OPEN: { readonly [S in CodecState]: boolean } = {
  unconfigured: true,
  configured: true,
  closed: false,
}

export const decoderOn =
  (painter: Pick<Painter, 'paint'>): MakeDecoder =>
  (config, told) => {
    const decoder = new VideoDecoder({
      output: (frame) => {
        const number = frame.timestamp
        painter.paint(frame)
        frame.close()
        told.drawn(number)
      },
      error: () => told.lost(),
    })
    decoder.configure({
      codec: config.codec,
      codedWidth: config.width,
      codedHeight: config.height,
      description: config.description,
      optimizeForLatency: true,
    })
    return {
      decode: ({ whole, number, data }) => {
        // A picture's number stands for its moment: the decoder only hands it back.
        const chunk = { type: whole ? 'key' : 'delta', timestamp: number, data } as const
        try {
          decoder.decode(new EncodedVideoChunk(chunk))
        } catch {
          told.lost()
        }
      },
      close: () => {
        if (OPEN[decoder.state]) decoder.close()
      },
    }
  }
