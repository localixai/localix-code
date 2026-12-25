/**
 * The browser's own player of a film or a sound (TERM-174), one element for as long as its file is
 * shown. It tells the film how it stands at its own events, so no more is read than it needs. Where
 * the way to the film failed under it (a connection cut, a page asleep), the film is opened anew and
 * the same element goes on at the same place, once it is looked at; failing again before a frame is
 * shown, or on bytes it was given, it says that it cannot be played.
 *
 * Its own menu offers no download and no other screen: both would ask the film's address from
 * outside this page, where nothing answers. The file's own Download is the view's.
 */
import { useEffect, useRef } from 'react'

import type { Playing } from '../lib/media-stream.ts'
import type { MediaKind } from './media.ts'
import type { Player as PlayerWords } from './media-source.ts'

/** From just past its start: a phone's player then draws the first frame, not a black field. */
const START = 0.001
/** How often it is opened anew with no frame shown between. */
const TRIES = 1

const TELLS = [
  'canplay',
  'pause',
  'play',
  'playing',
  'progress',
  'seeked',
  'seeking',
  'stalled',
  'suspend',
  'timeupdate',
  'waiting',
] as const

/** An element's `readyState` from which it can go on playing (`HAVE_FUTURE_DATA`). */
const FUTURE_DATA = 3

/** The error of an element whose bytes stopped coming, not of what they are. */
const NETWORK = 2

/** How far on `media` says it has the file, without a gap. */
function aheadOf({ buffered, currentTime }: HTMLMediaElement): number {
  for (let at = 0; at < buffered.length; at += 1) {
    if (buffered.start(at) > currentTime + 0.1) continue
    if (buffered.end(at) >= currentTime) return buffered.end(at) - currentTime
  }
  return 0
}

function playingOf(media: HTMLMediaElement, played: boolean): Playing {
  const { currentTime: at, duration, seeking: seeks, readyState } = media
  return {
    at,
    of: Number.isFinite(duration) ? duration : 0,
    ahead: aheadOf(media),
    waits: seeks || readyState < FUTURE_DATA,
    played,
    seeks,
  }
}

/** Runs `then` once the page is looked at, now if it is; returns how to wait no more. */
function onceSeen(then: () => void): () => void {
  if (document.visibilityState === 'visible') {
    then()
    return () => undefined
  }
  const seen = () => {
    if (document.visibilityState !== 'visible') return
    document.removeEventListener('visibilitychange', seen)
    then()
  }
  document.addEventListener('visibilitychange', seen)
  return () => document.removeEventListener('visibilitychange', seen)
}

const addressOf = ({ url, at }: { readonly url: string; readonly at: number }): string =>
  `${url}#t=${String(at)}`

export function Player(props: {
  readonly kind: Exclude<MediaKind, 'picture'>
  readonly url: string
  readonly name: string
  readonly player: PlayerWords | null
  readonly failed: () => void
  readonly again: () => void
}) {
  const { kind, url, name } = props
  const element = useRef<HTMLMediaElement | null>(null)
  const now = useRef(props)
  now.current = props
  /** Where the next address goes on from, and whether it plays there: after a failure alone. */
  const resume = useRef<{ readonly at: number; readonly plays: boolean } | null>(null)
  const start = useRef({ url: '', at: START })
  if (start.current.url !== url) start.current = { url, at: resume.current?.at ?? START }
  useEffect(() => {
    const media = element.current
    if (media === null) return undefined
    // The effect run again on the same element (a strict render): what its end took is put back.
    if (!media.hasAttribute('src')) media.src = addressOf(start.current)
    let [played, tries] = [false, 0]
    let waits = () => undefined as void
    const tell = () => {
      played ||= !media.paused
      now.current.player?.told(playingOf(media, played))
    }
    const shown = () => {
      tries = 0
      const plays = resume.current?.plays === true
      resume.current = null
      // Refused where the person has yet to press Play here: its button is there for them.
      if (plays) void media.play().catch(() => undefined)
    }
    const failed = () => {
      const { player, failed: cannot, again } = now.current
      const cut = media.error?.code === NETWORK || player?.given() === false
      if (player === null || !cut || tries >= TRIES) return cannot()
      tries += 1
      const at = media.currentTime > 0 ? media.currentTime : (resume.current?.at ?? START)
      resume.current = { at, plays: resume.current?.plays ?? (played && !media.ended) }
      waits = onceSeen(again)
      return undefined
    }
    for (const kindOf of TELLS) media.addEventListener(kindOf, tell)
    media.addEventListener('loadeddata', shown)
    media.addEventListener('error', failed)
    // Safari's own way to another screen, which has no property of its own.
    media.setAttribute('x-webkit-airplay', 'deny')
    return () => {
      waits()
      for (const kindOf of TELLS) media.removeEventListener(kindOf, tell)
      media.removeEventListener('loadeddata', shown)
      media.removeEventListener('error', failed)
      // An element let go of may go on asking for its file until it is collected.
      media.removeAttribute('src')
      media.load()
    }
  }, [kind])
  const same = {
    src: addressOf(start.current),
    controls: true,
    controlsList: 'nodownload noremoteplayback',
    disableRemotePlayback: true,
    'aria-label': name,
    // A film's own controls keep their drags: a phone's sheet does not move under them.
    'data-vaul-no-drag': '',
  }
  return kind === 'video' ? (
    <video
      ref={(at) => void (element.current = at)}
      className="lx-media-video"
      playsInline
      {...same}
    />
  ) : (
    <audio ref={(at) => void (element.current = at)} className="lx-media-sound" {...same} />
  )
}
