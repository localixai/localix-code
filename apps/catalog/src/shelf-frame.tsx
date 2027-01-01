/**
 * The chat folded to an edge of the screen (`?shelf=<stage>&edge=<edge>`, `shelf/shelf.tsx`), held at one stage, or, as `live`, as the pointer has it. Under it a
 * screen of somebody's, light or dark, since it stands over whatever they are at; `&many` has more sessions than it shows, with names as long as they come.
 */
import { listState } from '@localix-code/fixtures'
import type { Edge, ShelfItem, Stage } from '@localix-code/ui/catalog'
import { Shelf } from '@localix-code/ui/catalog'
import { createRoot } from 'react-dom/client'

const STAGES: readonly Stage[] = ['rest', 'marks', 'lines']
const EDGES: readonly Edge[] = ['right', 'left', 'top', 'bottom']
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
      id: row.id,
      name: many ? `${title}, ${title}` : title,
      is,
      says,
      led: { of: row, svg, picture: null },
    }
  })
}

export function drawShelf(root: HTMLElement, name: string, query: URLSearchParams): void {
  const stage = STAGES.find((each) => each === name)
  const edge = EDGES.find((each) => each === query.get('edge')) ?? 'right'
  createRoot(root).render(
    <div className="catalog-screen" data-at={edge}>
      <Shelf
        items={itemsOf(query.has('many'))}
        edge={edge}
        pick={none}
        open={none}
        {...(stage === undefined ? {} : { held: stage })}
      />
    </div>,
  )
}
