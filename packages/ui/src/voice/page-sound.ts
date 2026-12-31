/**
 * Whether a page's sound goes, heard or played: a browser holds it back until the person has pressed something there, and the system
 * may take it away in the middle.
 */

/** There is a sound, and nothing of it would be heard. */
export class NoSound extends Error {
  override readonly name = 'NoSoundError'
}

const GOES: { readonly [S in AudioContextState]: boolean } = {
  running: true,
  suspended: false,
  interrupted: false,
  closed: false,
}

/** Lets the sound of `context` go on where the page holds it back; refused, it may be held back for good. */
export async function runs(context: AudioContext, withinMs: number): Promise<void> {
  if (GOES[context.state]) return
  const { promise, resolve } = Promise.withResolvers<undefined>()
  const late = setTimeout(resolve, withinMs)
  await Promise.race([context.resume(), promise])
  clearTimeout(late)
  if (!GOES[context.state]) throw new NoSound('the page may not be heard yet')
}
