/**
 * The page's microphone: mono sound at the 16 kHz the computer hears, a piece at a time in base64,
 * and how loud each piece is. Open only while a voice is heard; closing it puts the system's own
 * sign of recording out at once.
 */
import { mayHear } from './microphone-leave.ts'
import { NoSound, runs } from './page-sound.ts'

export interface PageMicrophone {
  readonly close: () => void
}

/** Why it did not open. `broken`: the browser gave the microphone, and its sound could not be had. */
export type MicrophoneRefusal = 'microphone-refused' | 'no-microphone' | 'broken'

const RATE = 16_000
/** 64 ms a piece: often enough for a wave that follows the voice. */
const PIECE = 1024

/** The loudness of `sound`, 0 to 1 over the 50 dB a voice moves in. */
export function loudness(sound: Float32Array): number {
  let sum = 0
  for (const sample of sound) sum += sample * sample
  const mean = sum / Math.max(1, sound.length)
  return Math.min(1, Math.max(0, (10 * Math.log10(Math.max(mean, 1e-10)) + 60) / 50))
}

/** `sound` as 16-bit little-endian samples in base64. */
export function encoded(sound: Float32Array): string {
  const view = new DataView(new ArrayBuffer(sound.length * 2))
  sound.forEach((sample, at) => {
    view.setInt16(at * 2, Math.round(Math.min(1, Math.max(-1, sample)) * 32_767), true)
  })
  let bytes = ''
  for (let at = 0; at < view.byteLength; at += 1) bytes += String.fromCodePoint(view.getUint8(at))
  return btoa(bytes)
}

/** So long a page's sound is waited for: opened with no press of the person's, it may be held back for good. */
const RUNS_MS = 1000

const WHY: Readonly<Record<string, MicrophoneRefusal>> = {
  NotFoundError: 'no-microphone',
  OverconstrainedError: 'no-microphone',
  NotReadableError: 'no-microphone',
  NoSoundError: 'broken',
}

/** What a refusal of the browser's means to a person, by its name alone: not every engine's error for a
 *  computer with no microphone is a `DOMException`. */
export const refusalOf = (error: unknown): MicrophoneRefusal =>
  (typeof error === 'object' && error !== null && 'name' in error
    ? WHY[String(error.name)]
    : undefined) ?? 'microphone-refused'

/** Has `context` tell each piece of `stream`; the call it returns ends that. */
function joined(
  context: AudioContext,
  stream: MediaStream,
  heard: (data: string, level: number) => void,
): () => void {
  const source = context.createMediaStreamSource(stream)
  // The older node, on purpose: its successor loads a script by address, which the extensions' and
  // the apps' own content rules refuse from a bundle.
  const pieces = context.createScriptProcessor(PIECE, 1, 1)
  pieces.addEventListener('audioprocess', ({ inputBuffer }) => {
    const sound = inputBuffer.getChannelData(0)
    heard(encoded(sound), loudness(sound))
  })
  source.connect(pieces)
  // It runs only while it leads somewhere; it writes nothing there, so nothing is played.
  pieces.connect(context.destination)
  return () => {
    source.disconnect()
    pieces.disconnect()
  }
}

export async function openMicrophone(
  heard: (data: string, level: number) => void,
): Promise<PageMicrophone> {
  // A Mac app's engine never answers the page where the system keeps the microphone from the app, so the app asks first.
  if (!(await mayHear())) throw new DOMException('the system keeps it', 'NotAllowedError')
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  })
  // From here on the system shows that it records: whatever fails, every part of it is shut.
  const parts: (() => void)[] = [
    () => {
      for (const track of stream.getTracks()) track.stop()
    },
  ]
  const close = (): void => {
    for (const part of parts) part()
  }
  try {
    const context = new AudioContext({ sampleRate: RATE })
    parts.push(() => void context.close())
    parts.push(joined(context, stream, heard))
    await runs(context, RUNS_MS)
    return { close }
  } catch (error) {
    close()
    throw error instanceof NoSound ? error : new NoSound('its sound was refused', { cause: error })
  }
}
