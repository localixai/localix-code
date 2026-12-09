/**
 * localixd itself on its panel: at the top, its name and version, its state and uptime, and one
 * action, Restart (the daemon restarts itself, `daemon.restart`, where it can; else the host's own
 * restart, if it has one). What it says of itself (its folder, program, who updates it, where it
 * listens, its store, its link to Remote) waits one step away, on the About page.
 */
import type { MachineView, Phase, ViewState } from '@localix-code/contracts'

import { useDaemonActions } from '../abilities.tsx'
import { IconButton } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import { FactRow, Group, Page } from './daemon-rows.tsx'

/** How each phase reads under the daemon's name. */
const PHASE_WORDS: { readonly [P in Phase]: string } = {
  starting: 'Starting…',
  ready: 'Running',
  missing: 'Not installed',
  failed: 'Not running',
  stopped: 'Stopped',
}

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

export function Status({ state }: { readonly state: ViewState }) {
  const host = useHost()
  const offered = useDaemonActions()
  const { phase, daemon, problem } = state.connection
  const { machine } = state
  const version = machine?.version ?? daemon?.version
  const started = machine ? Date.parse(machine.startedAt) : Number.NaN
  const said = [
    version ? `localixd ${version}` : 'localixd',
    phase === 'ready' && !Number.isNaN(started)
      ? `up ${spanOf((Date.now() - started) / 1000)}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const restart = machine?.restartable
    ? () => host.post({ type: 'daemon.restart' })
    : offered.includes('retry')
      ? () => host.post({ type: 'daemon', action: 'retry' })
      : null
  return (
    <div className="lx-dstatus">
      <span className="lx-dstatus-text">
        <span className="lx-dstatus-name" role="status" data-phase={phase}>
          {PHASE_WORDS[phase]}
        </span>
        <span className="lx-dstatus-said">{problem ? problem.title : said}</span>
      </span>
      {restart ? (
        <IconButton icon="retry" size="sm" label="Restart localixd" onClick={restart} />
      ) : null}
    </div>
  )
}

export function AboutPage(props: { readonly machine: MachineView; readonly back: () => void }) {
  return (
    <Page title="About localixd" back={props.back}>
      <Group>
        {factsOf(props.machine).map(([name, value]) => (
          <FactRow key={name} name={name} value={value} />
        ))}
      </Group>
    </Page>
  )
}
