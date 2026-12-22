/**
 * Add Another Computer as a flow (`StepFlow`, TERM-123), where a machine of the account is in use
 * and the window hears its account: the line to run (with the key the machine made), then each
 * thing heard of the new computer (`join-flow.ts`): its request let in by its code right here (the
 * screen's own ask held meanwhile, `join-hold.ts`), its place in the account, and, where the
 * window lists the account's machines, the list read again as it joins and it online in it. The
 * end names it and opens it. Mounted while the dialog is open: each opening starts afresh, with
 * the devices the account had then.
 */
import type { LocalixAccountView } from '@localix-code/contracts'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import { Button } from '../controls/button.tsx'
import { CodeCells } from '../controls/code-cells.tsx'
import { flowFace, StepFlow, type FlowEnd } from '../controls/step-flow.tsx'
import { JoinLine } from '../first-run/computer-setup.tsx'
import { useHoldJoins } from '../home/join-hold.ts'
import type { UiHost } from '../host.tsx'
import { joinSeen, joinSteps, type JoinSeen } from './join-flow.ts'
import { systemOf } from './machine-facts.ts'
import type { MachinesSlot } from './machine-list.ts'

export interface JoinWatchProps {
  readonly account: LocalixAccountView
  /** Answers the new computer through the machine in use. */
  readonly post: UiHost['post']
  readonly machines?: MachinesSlot
  readonly enrollKey?: () => Promise<string>
  readonly close: () => void
}

/** The code a request is let in with, as typed: afresh for each request. */
function useCode(rid: string | null) {
  const [typed, setTyped] = useState({ rid, code: '' })
  const code = typed.rid === rid ? typed.code : ''
  return { code, set: (next: string) => setTyped({ rid, code: next }) }
}

/** The new device's code, typed into cells in the middle; Return lets it in once whole. */
function CodeAsk(props: {
  readonly name: string
  readonly code: string
  readonly set: (code: string) => void
  readonly allow: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus({ preventScroll: true }), [])
  return (
    <div
      className="lx-flow-act"
      onKeyDown={(event) => {
        if (event.key === 'Enter') props.allow()
      }}
    >
      <CodeCells
        length={6}
        value={props.code}
        set={props.set}
        label={`Code on ${props.name}`}
        inputRef={input}
      />
    </div>
  )
}

/** The account's machines read again as the new computer joins; again on the person's word
 *  should it not be on its link yet. Whether a read is under way, and how to ask one. */
function useOnlineRead(seen: JoinSeen, refresh: (() => Promise<void>) | undefined) {
  const [reading, setReading] = useState(false)
  const [read, setRead] = useState(false)
  const asked = useRef<string | null>(null)
  const again = useCallback(() => {
    if (refresh === undefined) return
    setReading(true)
    const done = () => {
      setReading(false)
      setRead(true)
    }
    refresh().then(done, done)
  }, [refresh])
  const id = seen.device?.id ?? null
  useEffect(() => {
    if (id === null || seen.online || asked.current === id) return
    asked.current = id
    again()
  }, [id, seen.online, again])
  return { reading, read, again }
}

/** The devices the account had as the flow opened: the first list read, should none be yet. */
function useBefore(account: LocalixAccountView): ReadonlySet<string> {
  const before = useRef<ReadonlySet<string> | null>(null)
  if (before.current === null && account.devices.length > 0)
    before.current = new Set(account.devices.map((device) => device.id))
  return before.current ?? new Set(account.devices.map((device) => device.id))
}

function useEnded(done: boolean): number | undefined {
  const [ended, setEnded] = useState<number>()
  useEffect(() => {
    if (done && ended === undefined) setEnded(Date.now())
  }, [done, ended])
  return ended
}

/** What the flow asks now and its answers: the code the new computer asks with (Deny, Let In),
 *  or a second look for it online should the first read not list it (Close, Check Again). */
function askOf(
  seen: JoinSeen,
  online: ReturnType<typeof useOnlineRead>,
  code: ReturnType<typeof useCode>,
  answer: { readonly post: UiHost['post']; readonly close: () => void },
): { readonly now?: ReactNode; readonly acts?: ReactNode } {
  const { request, device } = seen
  if (request?.ready === true) {
    const { rid } = request
    const whole = code.code.length === 6
    const allow = () => {
      if (whole)
        answer.post({ type: 'device.approve', rid, code: code.code, role: null, shell: null })
    }
    return {
      now: <CodeAsk key={rid} name={request.name} code={code.code} set={code.set} allow={allow} />,
      acts: (
        <>
          <Button onClick={() => answer.post({ type: 'device.deny', rid })}>Deny</Button>
          <Button look="ink" disabled={!whole} onClick={allow}>
            Let In
          </Button>
        </>
      ),
    }
  }
  if (device === null || seen.online || !online.read || online.reading) return {}
  return {
    now: (
      <div className="lx-flow-act">
        <p className="lx-quiet">Not on its link yet. It shows here once its localixd is running.</p>
      </div>
    ),
    acts: (
      <>
        <Button onClick={answer.close}>Close</Button>
        <Button look="ink" onClick={online.again}>
          Check Again
        </Button>
      </>
    ),
  }
}

/** The end: the computer named, its system and localixd, and the way to open it. */
function endOf(seen: JoinSeen, machines: MachinesSlot | undefined, close: () => void): FlowEnd {
  const { device } = seen
  const entry = machines?.list.find((machine) => machine.id === device?.id)
  const name = device?.name ?? 'The computer'
  const open = () => {
    if (device !== null && machines !== undefined) machines.pick(device.id)
    close()
  }
  return {
    title: `${name} joined`,
    said: [
      device ? systemOf(device.platform) : null,
      entry?.version ? `localixd ${entry.version}` : null,
    ]
      .filter(Boolean)
      .join(' · '),
    go: machines === undefined ? 'Done' : `Open ${name}`,
    seconds: 5,
    press: open,
  }
}

const saidOf = (seen: JoinSeen) => ({
  waiting: 'Waiting for the other computer',
  running: seen.device === null ? 'It asks to join your account' : 'Joined, coming online',
  done: 'It is in your account',
  stopped: 'Stopped',
})

export function JoinWatch(props: JoinWatchProps) {
  const { account, machines, close } = props
  const [began] = useState(() => Date.now())
  const before = useBefore(account)
  useHoldJoins(true)
  const seen = joinSeen(account, before, machines?.list ?? [])
  const steps = joinSteps(seen, machines !== undefined)
  const online = useOnlineRead(seen, machines?.refresh)
  const ended = useEnded(flowFace(steps) === 'done')
  const code = useCode(seen.request?.rid ?? null)
  const { now, acts } = askOf(seen, online, code, { post: props.post, close })
  return (
    <StepFlow
      title="Add Another Computer"
      glyph="computer"
      said={saidOf(seen)}
      steps={steps}
      began={began}
      {...(ended === undefined ? {} : { ended })}
      first={<JoinLine {...(props.enrollKey ? { enrollKey: props.enrollKey } : {})} />}
      {...(now === undefined ? {} : { now })}
      {...(acts === undefined ? {} : { acts })}
      leave={{ words: 'Close', press: close }}
      end={endOf(seen, machines, close)}
    />
  )
}
