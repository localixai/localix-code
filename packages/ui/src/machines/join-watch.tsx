/**
 * Add Another Computer as a flow (`StepFlow`, TERM-123), where a machine of the account is in use
 * and the window hears its account: the line to run (with the key the machine made), then each
 * thing heard of the new computer (`join-flow.ts`): its request let in by its code right here (the
 * screen's own ask held meanwhile, `join-hold.ts`), its place in the account, and, where the
 * window lists the account's machines, the list read again as it joins and it online in it. The
 * end names it and opens it. Signed out nothing can join, so the line is shown out of reach with
 * the account's own Sign In… under it (`NeedsAccount`), and the flow goes on once signed in. Before
 * localixd has said anything of the account the plain line stands, with no word of a sign-in.
 * Mounted while the dialog is open: each opening starts afresh, with the devices the account had
 * then.
 */
import type { LocalixAccountView } from '@localix-code/contracts'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import { Button } from '../controls/button.tsx'
import { CodeCells } from '../controls/code-cells.tsx'
import { flowFace, StepFlow, type FlowEnd } from '../controls/step-flow.tsx'
import { JoinLine } from '../first-run/computer-setup.tsx'
import { accountRead } from '../home/account-foot.tsx'
import type { AccountNeed } from '../home/needs-account.tsx'
import { ACCOUNT_NEED, NeedsAccount } from '../home/needs-account.tsx'
import { beginSignIn, useSignInPage } from '../home/sign-in-page.ts'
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

/** Where the account stands for the flow; null while localixd has said nothing of it. */
const needOf = (account: LocalixAccountView): AccountNeed | null =>
  accountRead(account) ? ACCOUNT_NEED[account.state] : null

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

/** The devices the account had as the flow opened: the first list read signed in, should none be
 *  yet. */
function useBefore(account: LocalixAccountView): ReadonlySet<string> {
  const before = useRef<ReadonlySet<string> | null>(null)
  const signed = needOf(account) === 'in'
  if (before.current === null && signed && account.devices.length > 0)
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

const saidOf = (seen: JoinSeen, need: AccountNeed | null) => ({
  waiting: need === 'in' ? 'Waiting for the other computer' : 'It joins your Localix Account',
  running: seen.device === null ? 'It asks to join your account' : 'Joined, coming online',
  done: 'It is in your account',
  stopped: 'Stopped',
})

/** The line to run, with the key the machine makes once it is in the account. */
function Line({
  account,
  post,
  enrollKey,
}: Pick<JoinWatchProps, 'account' | 'post' | 'enrollKey'>) {
  const need = needOf(account)
  // A sign-in begun here opens its page here.
  useSignInPage(account.attempt?.url ?? null)
  if (need === null) return <JoinLine />
  return (
    <NeedsAccount
      account={need}
      why="Sign in to your Localix Account to add another computer."
      signIn={() => beginSignIn({ post }, 'browser')}
    >
      <JoinLine {...(need === 'in' && enrollKey ? { enrollKey } : {})} />
    </NeedsAccount>
  )
}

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
      said={saidOf(seen, needOf(account))}
      steps={steps}
      began={began}
      {...(ended === undefined ? {} : { ended })}
      first={<Line {...props} />}
      {...(now === undefined ? {} : { now })}
      {...(acts === undefined ? {} : { acts })}
      leave={{ words: 'Close', press: close }}
      end={endOf(seen, machines, close)}
    />
  )
}
