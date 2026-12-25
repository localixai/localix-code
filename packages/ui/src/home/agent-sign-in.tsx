/**
 * One agent's sign-in, the only one there is, drawn the same wherever it is offered (the model
 * picker, under its row in the agents panel), from its stage (`sign-in-stage.ts`): its ways, each
 * a row to tap, those by a key behind one row when there are many, with why the last one failed; then the sign-in
 * under way, which can always be stopped (Cancel), its question (a page, a key), and the wait for
 * the browser with the page to open again. Every way posts `agent.signin`: one the agent does
 * itself is asked of it, and its own program (a terminal way) the daemon runs where the agent
 * runs, its screen drawn here (`sign-in-run.tsx`) on every host alike.
 */
import type { HarnessView, SignInKind, SignInMethod, SignInTerminal } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

import { useAgents } from '../agents-context.tsx'
import { Button } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import { feelTouch } from '../lib/feel.ts'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { SignInAsk, SignInLink } from './sign-in-ask.tsx'
import { RunDetails, SignInRunning, screenText, useFarMachine } from './sign-in-run.tsx'
import { SignInRow } from './sign-in-row.tsx'
import type { SignInStage } from './sign-in-stage.ts'
import { signInStage } from './sign-in-stage.ts'
import { CancelSignIn } from './sign-in-step.tsx'
import { plainRefusal } from './sign-in-words.ts'
import { SearchField } from '../controls/fields.tsx'

/** Past this many ways a filter stands above them. */
const MANY = 6

/** Whether a way starts here: the agent's own, and its program, which the daemon runs. */
const STARTS: { readonly [K in SignInKind]: boolean } = {
  agent: true,
  terminal: true,
  other: false,
}

/** Whether a way is the agent's program, run on a terminal here. */
const PROGRAM: { readonly [K in SignInKind]: boolean } = {
  agent: false,
  terminal: true,
  other: false,
}

/** Said when the host's sign-in program stopped short; its own lines are under Details. */
const STOPPED = 'The sign-in stopped before it finished. Try again.'

/** A program that did not end signed in, or could not start. */
const stoppedShort = (run: SignInTerminal): boolean =>
  run.state.at === 'failed' || (run.state.at === 'ended' && run.state.end.code !== 0)

/**
 * A program that ended, signed in or stopped short, is put away once nothing shows it (the picker
 * moves on to the models, or is closed after its failure was read): opened again, the sign-in
 * starts from its ways. Closing a place never stops a sign-in still under way, only Cancel does.
 */
function usePutAwayDone(run: SignInTerminal | null) {
  const host = useHost()
  const latest = useRef(run)
  latest.current = run
  useEffect(
    () => () => {
      const done = latest.current
      if (done && (done.state.at === 'ended' || done.state.at === 'failed'))
        host.post({ type: 'agent.signin.cancel', id: done.id })
    },
    [host],
  )
}

/** The agent's program the daemon runs, when this agent's is the one shown, for the place that
 *  shows it: put away with that place once it is done. */
function useOwnRun(harness: HarnessView): SignInTerminal | null {
  const shown = useAgents().agents.terminal
  const run = shown?.id === harness.id ? shown : null
  usePutAwayDone(run)
  return run
}

/** A way that asks for a key: most people sign in on a page, so it comes after the others. */
const byKey = (way: SignInMethod): boolean => /\bapi[- ]?key\b/iu.test(way.name)

/** The ways that start here, in the agent's order, those by a key last. */
export const waysOf = (harness: HarnessView): readonly SignInMethod[] => {
  const ways = harness.signIn.filter((way) => STARTS[way.kind])
  return [...ways.filter((way) => !byKey(way)), ...ways.filter(byKey)]
}

/** What `said` says past its first act: "Use Claude subscription" is "claude subscription". */
const saysOf = (said: string): string =>
  said
    .toLowerCase()
    .replace(/^(use|sign in with|log in with|with)\s+(your\s+)?/u, '')
    .replace(/[.\s]+$/u, '')

/** What a way is, in the agent's words, where they say more than its name; its own program says so
 *  where the agent does not. */
export const aboutOf = (way: SignInMethod): string | null => {
  if (way.description === null)
    return PROGRAM[way.kind] ? 'Runs its own sign-in program here' : null
  return saysOf(way.description) === saysOf(nameOf(way)) ? null : way.description
}

/** How each way here starts, and which do. */
export function useWays(harness: HarnessView) {
  const host = useHost()
  const ways = waysOf(harness)
  const start = (way: SignInMethod) => {
    feelTouch('choice')
    host.post({ type: 'agent.signin', id: harness.id, method: way.id })
  }
  return { ways, start }
}

/** A way by what it is: a row under a sign-in's title says "ChatGPT", not "Sign in with ChatGPT". */
const nameOf = (way: SignInMethod): string => way.name.replace(/^(sign|log) in (with|to) /iu, '')

/** One way, a row to tap. */
function WayRow(props: {
  readonly way: SignInMethod
  readonly start: (way: SignInMethod) => void
}) {
  const { way, start } = props
  const name = nameOf(way)
  return (
    <SignInRow
      name={name}
      about={aboutOf(way)}
      label={`Sign in with ${name}`}
      glyph="chevron-right"
      run={() => start(way)}
    />
  )
}

/** The ways as a list: all of a few; of many, those by a key stand behind one row, as only a few
 *  people have one, and are then found by a search over them. */
function WayList({ harness }: { readonly harness: HarnessView }) {
  const { ways, start } = useWays(harness)
  const [keys, showKeys] = useState(false)
  const [filter, setFilter] = useState('')
  const words = filter.trim().toLowerCase()
  const others = ways.filter((way) => !byKey(way))
  // Folded only where that leaves something to choose from.
  const folds = ways.length > MANY && others.length > 0
  const shown = (folds && !keys ? others : ways).filter((way) =>
    `${way.name} ${way.description ?? ''}`.toLowerCase().includes(words),
  )
  return (
    <>
      {ways.length > MANY && (keys || !folds) ? (
        <SearchField
          query={filter}
          set={setFilter}
          label="Find a way to sign in"
          className="lx-signin-filter"
        />
      ) : null}
      <ul className="lx-signin-ways">
        {shown.map((way) => (
          <WayRow key={way.id} way={way} start={start} />
        ))}
        {folds && !keys ? (
          <SignInRow name="Use an API Key" glyph="chevron-down" run={() => showKeys(true)} />
        ) : null}
        {words !== '' && shown.length === 0 ? (
          <li className="lx-signin-lead">Nothing matches</li>
        ) : null}
      </ul>
    </>
  )
}

function Ways({
  harness,
  why,
  lead,
  lines = [],
}: Readonly<{
  harness: HarnessView
  why: string | null
  lead: string | null
  lines?: readonly string[]
}>) {
  const none = waysOf(harness).length === 0
  return (
    <div className="lx-signin">
      {lead ? <p className="lx-signin-lead">{lead}</p> : null}
      {why ? (
        <p className="lx-signin-why" role="alert">
          {why}
        </p>
      ) : null}
      <RunDetails lines={lines} />
      {none ? (
        <p className="lx-signin-lead">{`${harness.name} names no way to sign in here.`}</p>
      ) : (
        <WayList harness={harness} />
      )}
    </div>
  )
}

/**
 * Where a page the agent opened itself would be: the machine it runs on, named when that is not
 * this device (a phone reaching a Mac sees nothing open on its own screen).
 */
function StartingHint() {
  const machine = useFarMachine()
  const where = machine === null ? '' : ` on ${machine}`
  return (
    <span className="lx-signin-hint">{`If a page opened${where}, finish there and come back.`}</span>
  )
}

/** A line of what goes on, and Cancel at its end. */
function Under({ id, say }: Readonly<{ id: HarnessView['id']; say: ReactNode }>) {
  const host = useHost()
  return (
    <div className="lx-agents-ask lx-signin-step">
      <p className="lx-signin-lead" role="status">
        {say}
      </p>
      <CancelSignIn cancel={() => host.post({ type: 'agent.signin.cancel', id })} />
    </div>
  )
}

type Draw = {
  readonly [K in SignInStage['at']]: (
    harness: HarnessView,
    stage: Extract<SignInStage, { at: K }>,
  ) => ReactNode
}

/** The sign-in under way, at each stage; nothing before it starts or once it is done. */
const UNDER_WAY: Draw = {
  ways: () => null,
  // An agent may open its page itself (on the phone, its server opens the phone's browser) and
  // ask nothing: this stage cannot tell, so it says what holds either way.
  starting: (harness) => (
    <Under
      id={harness.id}
      say={
        <>
          <ShimmerText>Signing in…</ShimmerText>
          <StartingHint />
        </>
      }
    />
  ),
  asked: (harness, stage) => <SignInAsk id={harness.id} ask={stage.ask} />,
  waiting: (harness, stage) => (
    <SignInLink id={harness.id} url={stage.url} message={stage.message} opened />
  ),
  signed: () => null,
}

/** Why a program stopped short: it could not start, or ended before a sign-in was made. */
const whyStopped = (run: SignInTerminal): string =>
  run.state.at === 'failed' ? `The sign-in could not start: ${run.state.why}` : STOPPED

/** The sign-in under way for an agent, as its row in the agents panel shows it. */
export function SignInUnderWay({ harness }: { readonly harness: HarnessView }) {
  const stage = signInStage(useAgents().agents, harness.id)
  const run = useOwnRun(harness)
  if (run && stage.at !== 'signed') {
    if (stoppedShort(run)) return <Stopped run={run} />
    return <SignInRunning run={run} name={harness.name} />
  }
  const draw = UNDER_WAY[stage.at] as (harness: HarnessView, stage: SignInStage) => ReactNode
  return draw(harness, stage)
}

/** Under an agent's row, a program that stopped short: why, its lines, and the way back. */
function Stopped({ run }: Readonly<{ run: SignInTerminal }>) {
  const host = useHost()
  return (
    <div className="lx-agents-ask">
      <p className="lx-signin-why" role="alert">
        {whyStopped(run)}
      </p>
      <RunDetails lines={screenText(run)} />
      <div className="lx-agents-ask-actions">
        <Button look="quiet" onClick={() => host.post({ type: 'agent.signin.cancel', id: run.id })}>
          OK
        </Button>
      </div>
    </div>
  )
}

/**
 * One more provider for an agent that is signed in already (Localix CLI keeps a sign-in for each):
 * its ways again, the one under way as everywhere, and `done` once it is made.
 */
export function AgentMoreProviders(props: {
  readonly harness: HarnessView
  readonly done: () => void
}) {
  const { harness, done } = props
  const { agents } = useAgents()
  const { at } = signInStage(agents, harness.id)
  const before = useRef(at)
  const failed = agents.failed?.id === harness.id ? plainRefusal(agents.failed.message) : null
  useEffect(() => {
    const was = before.current
    before.current = at
    if (at === 'signed' && was !== 'signed' && failed === null) done()
  }, [at, failed, done])
  const lead = `${harness.name} keeps each provider’s sign-in. Their models stand side by side.`
  if (at === 'signed') return <Ways harness={harness} why={failed} lead={lead} />
  return <AgentSignIn harness={harness} lead={lead} />
}

/** All of an agent's sign-in, its ways first: the model picker's pane for an agent signed out. */
export function AgentSignIn({
  harness,
  lead,
}: {
  readonly harness: HarnessView
  readonly lead: string | null
}) {
  const stage = signInStage(useAgents().agents, harness.id)
  const run = useOwnRun(harness)
  if (run && stage.at !== 'signed') {
    if (stoppedShort(run))
      return <Ways harness={harness} why={whyStopped(run)} lead={lead} lines={screenText(run)} />
    return <SignInRunning run={run} name={harness.name} />
  }
  const ways: Draw['ways'] = (_, at) => <Ways harness={harness} why={at.why} lead={lead} />
  const draw = ({ ...UNDER_WAY, ways } as Draw)[stage.at] as (
    harness: HarnessView,
    stage: SignInStage,
  ) => ReactNode
  return draw(harness, stage)
}
