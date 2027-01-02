/**
 * The chat folded to an edge of the screen (`?shelf=<stage>&edge=<edge or notch>`, `shelf/shelf.tsx`), held at one stage, or, as `live`, as the pointer has it. With the chat beside it, it is the window's own (`?spot=<state>`). Under it a
 * screen of somebody's, light or dark, since it stands over whatever they are at; `&many` has more sessions than it shows, with names as long as they come, `&on=<number>` the card of that one, which looks out by itself where the
 * frame is not held, `&call=<phase|acted>` a call (`shelf-call.tsx`), `&only=<states>` those of its sessions that stand so, and `&none` no session.
 */
import { listState } from '@localix-code/fixtures'
import type { Edge, ShelfItem, Stage } from '@localix-code/ui/catalog'
import { edgeOf, Shelf, SHELF_PLACES } from '@localix-code/ui/catalog'
import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { useAsking } from './shelf-asks.ts'
import { useActedCall } from './shelf-call.tsx'

const STAGES: readonly Stage[] = ['rest', 'marks', 'card']
/** The notch of a laptop, drawn here as the screen has it there. */
export const NOTCH = { deep: 32, long: 185 } as const
const none = () => undefined

const SAYS = [
  ['works', 'Running the tests of the payment page'],
  ['asks', 'Push to main?'],
  ['said', 'The retry now backs off, and the test holds.'],
  ['rests', 'Renamed in 14 files.'],
] as const

function itemsOf(many: boolean): readonly ShelfItem[] {
  const { sessions, connection } = listState(Date.now())
  const rows = many
    ? [...sessions, ...sessions.map((row) => ({ ...row, id: `${row.id}-more` }))]
    : sessions
  return rows.slice(0, many ? 12 : 4).map((row, at) => {
    const [is, says] = SAYS[at % SAYS.length] ?? SAYS[0]
    const svg = connection.harnesses.find(({ id }) => id === row.harness?.id)?.icon ?? null
    const title = row.title ?? 'New Session'
    return {
      ...(is === 'asks' ? { answers: { yes: 'Allow', say: none } } : {}),
      ...(is === 'works' ? { stop: none, since: Date.now() - 14 * 60_000 } : {}),
      id: row.id,
      name: many ? `${title}, ${title}` : title,
      is,
      says,
      led: { of: row, svg },
    }
  })
}

/** What has come, a moment after the frame: the shelf looks out with it. */
function useNews(items: readonly ShelfItem[], on: string | null) {
  const [news, setNews] = useState<{ readonly id: string; readonly asks: boolean } | null>(null)
  useEffect(() => {
    const item = on === null ? undefined : items[Number(on)]
    if (item !== undefined) setNews({ id: item.id, asks: item.is === 'asks' })
  }, [items, on])
  return news
}

/** The whole of that edge, as the window over other apps has it: a question unfolds there. */
function roomOf(edge: Edge, notch: typeof NOTCH | null) {
  const isUpright = edge === 'left' || edge === 'right'
  const [deep, long] = isUpright ? [600, innerHeight] : [800, innerWidth]
  return { deep, long, middle: long / 2, notch }
}

function Frame({
  stage,
  query,
}: {
  readonly stage: Stage | undefined
  readonly query: URLSearchParams
}) {
  const [plain] = useState(() => (query.has('none') ? [] : itemsOf(query.has('many'))))
  const only = query.get('only')?.split(',')
  const all = useAsking(plain, query.get('asks'))
  const items = useMemo(
    () => (only === undefined ? all : all.filter(({ is }) => only.includes(is))),
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [all],
  )
  const place = SHELF_PLACES.find((each) => each === query.get('edge')) ?? 'right'
  const edge = edgeOf(place)
  const notch = place === 'notch' ? NOTCH : null
  const call = useActedCall(query.get('call'), query.has('asks') ? items[1] : items[2])
  const news = useNews(items, query.get('on'))
  return (
    <div className="catalog-screen" data-at={edge}>
      <Shelf
        items={items}
        edge={edge}
        pick={none}
        begin={none}
        call={call}
        news={news}
        {...(stage === undefined || notch !== null ? { room: roomOf(edge, notch) } : {})}
        {...(stage === undefined ? {} : { held: stage })}
      />
    </div>
  )
}

export function drawShelf(root: HTMLElement, name: string, query: URLSearchParams): void {
  createRoot(root).render(<Frame stage={STAGES.find((each) => each === name)} query={query} />)
}
