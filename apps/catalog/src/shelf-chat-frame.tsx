/**
 * The shelf with the chat that comes out of it (`?shelf=pours`), as the pointer has it: resting on a session's card has its chat pour out of that, and leaving takes it back; a press
 * keeps it. The chat is the small window's own over the catalogue's machine.
 */
import type { SpotPort, SpotTold } from '@localix-code/ui'
import { SpotTalk, UiScope } from '@localix-code/ui'
import type { Edge, OnCall, ShelfItem } from '@localix-code/ui/catalog'
import { Shelf, SpotOpen } from '@localix-code/ui/catalog'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'

import { machineOf } from './spot-machine.ts'
import { opened, STATES } from './spot-states.ts'

const none = () => undefined

/** The small window over a machine that has answered what was asked. */
function useTalk() {
  const made = useMemo(() => {
    const frame = STATES['whole'] ?? { label: '', told: null }
    const store = machineOf(frame)
    let tell: (told: SpotTold) => void = none
    const port: SpotPort = {
      hear: (heard) => ((tell = heard), none),
      size: none,
      open: none,
      leave: none,
      parts: none,
      drag: none,
      home: none,
      voices: none,
      warn: none,
    }
    const talk = new SpotTalk(store, port)
    return { store, port, talk, frame, tell: (told: SpotTold) => tell(told) }
  }, [])
  const { talk, frame, tell } = made
  useEffect(() => {
    tell(opened())
    const timer = setTimeout(() => {
      const { session } = talk.state()
      if (session === null) return
      const parts = [{ kind: 'text', text: frame.own ?? '' }] as const
      talk.post({ type: 'prompt', session, key: 'own' as never, parts })
    }, 50)
    return () => clearTimeout(timer)
  }, [talk, frame, tell])
  return made
}

export function PouringShelf(props: {
  readonly items: readonly ShelfItem[]
  readonly edge: Edge
  readonly call: OnCall | null
}) {
  const { items, edge, call } = props
  const { store, port, talk } = useTalk()
  const { view } = useSyncExternalStore(store.subscribe, store.snapshot)
  const state = useSyncExternalStore(talk.subscribe, talk.state)
  const [open, setOpen] = useState<{ readonly of: string; readonly kept: boolean } | null>(null)
  const isSide = edge === 'left' || edge === 'right'
  const [size, setSize] = useState({ width: innerWidth, height: innerHeight })
  useEffect(() => {
    const tell = () => setSize({ width: innerWidth, height: innerHeight })
    addEventListener('resize', tell)
    return () => removeEventListener('resize', tell)
  }, [])
  const long = isSide ? size.height : size.width
  const room = { deep: isSide ? 600 : 760, long, middle: long / 2 }
  const host = useMemo(() => ({ ...store.host, post: talk.post }), [store, talk])
  return (
    <UiScope state={view} host={host} place="sidebar" slots={{ pickerOverComposer: true }}>
      <Shelf
        items={items}
        call={call}
        edge={edge}
        room={room}
        pick={(of) => setOpen({ of, kept: true })}
        open={() => setOpen({ of: items[0]?.id ?? '', kept: true })}
        dwells={(of) => setOpen({ of, kept: open?.kept ?? false })}
        left={() => setOpen((was) => (was?.kept ? was : null))}
        chat={
          open === null
            ? null
            : {
                of: open.of,
                draws: (
                  <div
                    className="lx-spot"
                    onKeyDown={(event) => (event.key === 'Escape' ? setOpen(null) : undefined)}
                  >
                    <SpotOpen
                      state={state}
                      talk={talk}
                      port={port}
                      view={view}
                      over={null}
                      others={null}
                    />
                  </div>
                ),
              }
        }
      />
    </UiScope>
  )
}
