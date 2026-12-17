/**
 * localixd itself on its panel: at the top, its name and version, its state and uptime, and one
 * action, Restart (the daemon restarts itself, `daemon.restart`, where it can; else the host's own
 * restart, if it has one). What it says of itself (its folder, program, who updates it, where it
 * listens, its store, its link to Remote) is `factsOf`'s, read on About This Computer.
 */
import type { MachineView, ViewState } from '@localix-code/contracts'

import { useDaemonActions } from '../abilities.tsx'
import { IconButton } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import { useListedWait } from './machine-wait.tsx'
import { machineSaid } from './machine-words.ts'

/** A span of seconds as it reads: `40 s`, `12 min`, `3 h`, `2 d`. */
export function spanOf(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.floor(seconds))} s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h`
  return `${Math.floor(seconds / 86_400)} d`
}

/** A size as it reads: `512 B`, `4 KB`, `12.3 MB`. */
export function sizeOf(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** The link's states in words; one the daemon names that is not here is shown as it came. */
const LINK_WORDS: Readonly<Record<string, string>> = {
  off: 'Not linked',
  up: 'Linked',
  down: 'Linking again',
}

/** The About page's facts, each a name and its value; what the daemon did not say is left out. */
export function factsOf(machine: MachineView): ReadonlyArray<readonly [string, string]> {
  const listens = [machine.socket, machine.tcp].filter((at): at is string => at !== null)
  const said = machine.link ? (LINK_WORDS[machine.link.state] ?? machine.link.state) : 'Not linked'
  const remote =
    machine.link?.url && said !== LINK_WORDS['off'] ? `${said}, ${machine.link.url}` : said
  const facts: Array<readonly [string, string]> = [
    ['Version', machine.version],
    ['Protocol', String(machine.protocol)],
    ['Updates', machine.program.place === 'own' ? 'By itself' : 'By its installer'],
    ['Remote', remote],
    ['Folder', machine.folder],
    ['Program', machine.program.path],
    ['Listens on', listens.join(', ')],
    ['Store', `Format ${machine.store.format}, ${sizeOf(machine.store.bytes)}`],
    ['Process', String(machine.pid)],
  ]
  return facts.filter(([, value]) => value !== '' && value !== '0')
}

/** How long the engine is up while the link is ready; its version is under Advanced alone
 *  (About This Computer), never on the state's line (TERM-150). */
function upLine(state: ViewState): string {
  const { machine } = state
  const started = machine ? Date.parse(machine.startedAt) : Number.NaN
  if (state.connection.phase !== 'ready' || Number.isNaN(started)) return ''
  return `Up ${spanOf((Date.now() - started) / 1000)}`
}

export function Status(props: {
  readonly state: ViewState
  /** The machine is reached from afar (the relay, its address), not a localixd of this computer. */
  readonly far?: boolean
  /** The machine's state as its host knows it, said in place of the link's (a server of this
   *  phone runs or not by its shell's word); the link's own trouble is then the line under it. */
  readonly word?: string
}) {
  const { state } = props
  const host = useHost()
  const offered = useDaemonActions()
  const { phase, problem } = state.connection
  const { machine } = state
  const said = upLine(state)
  // The computer's state as the window says it, where the host's list says it cannot answer:
  // the page, its row and the window read one state (TERM-150).
  const away = useListedWait()
  const words =
    away === null
      ? machineSaid(state, props.far === true)
      : { name: away.title, said: away.hint, waits: true }
  // One glyph, named for what it does: localixd restarted where it can be, else the link tried
  // again. Nothing while the machine waits on another device: no press here moves that.
  const again = machine?.restartable
    ? { label: 'Restart', run: () => host.post({ type: 'daemon.restart' }) }
    : offered.includes('retry') && !words.waits
      ? { label: 'Try Again', run: () => host.post({ type: 'daemon', action: 'retry' }) }
      : null
  return (
    <div className="lx-dstatus">
      <span className="lx-dstatus-text">
        <span
          className="lx-dstatus-name"
          role="status"
          data-phase={props.word === undefined && away === null ? phase : undefined}
        >
          {props.word ?? words.name}
        </span>
        <span className="lx-dstatus-said">{words.said ?? (problem ? problem.title : said)}</span>
      </span>
      {again ? <IconButton icon="retry" size="sm" label={again.label} onClick={again.run} /> : null}
    </div>
  )
}
