/**
 * Add Another Computer as a window has it where a machine of the account is in use: the product's
 * own dialog (`AddMachine` hearing the account), the account told here as localixd would tell it.
 * `?dialog=add-watch` (with the key the machine made) and `?dialog=add-code` (none, so the new
 * computer asks with a code) start from nothing heard, a bar of the events over the dialog to
 * move it on; `&heard=<what>` draws one state alone, for the geometry checks. A state alone is
 * reached as a window reaches it: the flow opens on the account as it was (nothing heard), then
 * hears the state, so the computer that joined is one it did not have; joined, the account's
 * machines are still being read, so it stands on its way online.
 */
import { HEARD, JOIN_ACCOUNTS, JOIN_HERE, JOIN_LISTS, type Heard } from '@localix-code/fixtures'
import type { UiHost } from '@localix-code/ui'
import { AddMachine, Button, HostProvider } from '@localix-code/ui'
import { useEffect, useState } from 'react'

/** The events a button stands for; the code's only without a key. */
const EVENTS: readonly { readonly words: string; readonly to: Heard; readonly keyless?: true }[] = [
  { words: 'It asks to join', to: 'waits', keyless: true },
  { words: 'It shows its code', to: 'asks', keyless: true },
  { words: 'It joined', to: 'joined' },
  { words: 'It is online', to: 'online' },
]

const heardOf = (said: string | null): Heard | null => HEARD.find((one) => one === said) ?? null

export function JoinStory(props: { readonly keyless: boolean }) {
  const fixed = heardOf(new URLSearchParams(location.search).get('heard'))
  const [heard, setHeard] = useState<Heard>('nothing')
  const [run, setRun] = useState(0)
  useEffect(() => {
    if (fixed !== null) setHeard(fixed)
  }, [fixed])
  const again = () => {
    setHeard('nothing')
    setRun(run + 1)
  }
  // Letting it in by its code is what the person does here: the account then lists it; turned
  // away, it starts over.
  const answers: Partial<Record<Parameters<UiHost['post']>[0]['type'], () => void>> = {
    'device.approve': () => setHeard('joined'),
    'device.deny': again,
  }
  const host = {
    post: (intent: Parameters<UiHost['post']>[0]) => answers[intent.type]?.(),
  } as unknown as UiHost
  return (
    <HostProvider value={host}>
      <AddMachine
        key={run}
        open
        close={fixed === null ? again : () => undefined}
        heard={{ account: JOIN_ACCOUNTS[heard], post: host.post }}
        {...(props.keyless ? {} : { enrollKey: () => Promise.resolve('lxe_7Qm2Xb4kPz') })}
        machines={{
          list: JOIN_LISTS[heard],
          current: JOIN_HERE.id,
          pick: fixed === null ? again : () => undefined,
          // Played by its events, a read ends at once; a state alone keeps reading, as a list
          // read over the relay is while the new computer comes online.
          refresh: () => (fixed === null ? Promise.resolve() : new Promise<void>(() => undefined)),
        }}
      />
      {fixed === null ? (
        <div className="catalog-events">
          {EVENTS.filter((event) => props.keyless || event.keyless === undefined).map((event) => (
            <Button key={event.to} small onClick={() => setHeard(event.to)}>
              {event.words}
            </Button>
          ))}
          <Button small onClick={again}>
            Again
          </Button>
        </div>
      ) : null}
    </HostProvider>
  )
}
