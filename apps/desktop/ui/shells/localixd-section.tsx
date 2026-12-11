//! Settings' localixd: the copy the chats speak to and where it is from, the one the person chose
//! instead, and the agents it can run here. Its actions are the host's (`daemon` posts): choose a
//! program, go back to the one found, show it in the Finder, restart its shared daemon, read the
//! agents again. A secondary action is an icon alone, its words its tooltip.
import React from 'react'
import type { Daemon, Post } from './settings-types'

const glyphs: Record<'reveal' | 'restart' | 'reset', readonly string[]> = {
  reveal: ['M2.5 4.5h4l1.5 1.5h5.5v6.5h-11z'],
  restart: ['M13 8a5 5 0 1 1-1.5-3.6', 'M13 2.5v3h-3'],
  reset: ['M3.5 8a4.5 4.5 0 1 0 1.4-3.3', 'M3.5 3v2.2h2.2'],
}

function Icon({
  name,
  label,
  run,
  hidden,
}: {
  name: keyof typeof glyphs
  label: string
  run: () => void
  hidden: boolean | undefined
}) {
  return (
    <button
      type="button"
      className={`btn plain ico${hidden ? ' gone' : ''}`}
      aria-label={label}
      title={label}
      onClick={run}
      disabled={hidden}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        {glyphs[name].map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    </button>
  )
}

/** The first line: which localixd, and where it is from. */
export function daemonTitle(daemon: Daemon | null | undefined): string {
  if (!daemon?.from) return daemon?.reading ? 'Looking for localixd…' : 'localixd is not installed'
  return daemon.version ? `localixd ${daemon.version}` : 'localixd'
}

export function Localixd({ daemon, post }: { daemon: Daemon | null | undefined; post: Post }) {
  const ask = (what: string) => () => post({ daemon: what })
  const found = Boolean(daemon?.from)
  const agents = daemon?.agents
  return (
    <>
      <h2>localixd</h2>
      <div className="card" id="localixd">
        <div className="row">
          <div className="l">
            <b>{daemonTitle(daemon)}</b>
            {daemon?.from && (
              <small>
                {cap(daemon.from)}: <span className="path">{daemon.path}</span>
              </small>
            )}
            {!found && !daemon?.reading && <small>A chat installs it as it opens.</small>}
            {daemon?.failed && (
              <small className="failed" role="status">
                {daemon.failed}
              </small>
            )}
          </div>
          <Icon name="reveal" label="Show in Finder" run={ask('reveal')} hidden={!found} />
          <Icon
            name="restart"
            label="Restart localixd"
            run={ask('restart')}
            hidden={!found || daemon?.reading}
          />
        </div>
        <div className="row">
          <div className="l">
            <b>Program</b>
            <small>
              {daemon?.chosen ? (
                <span className="path">{daemon.chosen}</span>
              ) : (
                'Found on its own: on your PATH, in ~/.local/bin, or kept by Localix Code.'
              )}
            </small>
          </div>
          <Icon
            name="reset"
            label="Use the One Found"
            run={ask('automatic')}
            hidden={!daemon?.chosen}
          />
          <button type="button" className="btn" onClick={ask('choose')}>
            Choose…
          </button>
        </div>
        <div className="row">
          <div className="l">
            <b>Agents</b>
            <small role="status">
              {daemon?.reading
                ? 'Checking…'
                : daemon?.agents_failed ||
                  (agents && !agents.length
                    ? 'None yet: localixd sets up the ones on your PATH.'
                    : 'What chats can run on this machine.')}
            </small>
          </div>
          <Icon
            name="restart"
            label="Check Again"
            run={ask('agents')}
            hidden={!found || daemon?.reading}
          />
        </div>
        {(agents || []).map((agent) => (
          <div className="row sub" key={agent.id}>
            <div className="l">
              <b>{agent.name}</b>
              <small className={agent.ok ? undefined : 'off'}>{agent.says}</small>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

const cap = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)
