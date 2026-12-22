/**
 * The connection, scripted from the protocol page: the greeting (the host's `connect`, checked as
 * the SDK checks it) and what follows it, a daemon of another protocol or of plain ACP, a refusal,
 * a missing daemon, a system it has no build for, restarts with their backoff, a retry, and every open
 * session resumed after its last cursor on a new process.
 */
import { LOCALIX_PROTOCOL, PeerError, RpcError } from '@localix-ai/localixd-sdk'
import { describe, expect, test } from 'bun:test'

import { Driver, SID } from './support/driver.ts'
import { ANSWER_CHUNK, initResult, LIST_RESULT, pageResult } from './support/fixtures.ts'

describe('connection', () => {
  test('init starts the daemon; spawned waits for the host to connect, sending nothing', () => {
    const driver = new Driver()
    expect(driver.effects.map((effect) => effect.kind)).toContain('spawn')
    driver.event({ kind: 'spawned' })
    expect(driver.sent()).toEqual([])
    expect(driver.view.connection.phase).toBe('starting')
  })

  test('a daemon that speaks plain ACP, without the extension, is one to update', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    const answer = { protocolVersion: 2, info: { name: 'an-agent', version: '9.9.9' } }
    driver.event({ kind: 'connected', answer })
    expect(driver.view.connection.problem).toMatchObject({
      title: 'localixd 9.9.9 is older than this client needs',
      actions: ['install', 'logs'],
    })
    expect(driver.sent()).toEqual([])
  })

  // A daemon newer than the SDK's contract can answer in a shape the SDK refuses: its version is
  // then not known, and the problem says so rather than naming a version "unknown".
  test('a greeting the SDK cannot read names no version', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    const answer = {
      protocolVersion: 2,
      info: { name: 'localixd', version: '9.9.9' },
      capabilities: { _meta: { 'ai.localix/protocol': LOCALIX_PROTOCOL } },
      _meta: { 'ai.localix/daemon': { version: 9 } },
    }
    driver.event({ kind: 'connected', answer })
    const problem = driver.view.connection.problem
    expect(problem?.title).toBe('This localixd is older than this client needs')
    expect(problem?.detail).toContain('this localixd speaks no protocol number')
    expect(problem?.title).not.toContain('unknown')
  })

  test('a refused initialize is a problem with a retry', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    const error = new RpcError(-32003, 'Not allowed', { reason: 'revoked' })
    driver.event({ kind: 'refused', failure: { kind: 'refused', error } })
    expect(driver.view.connection.problem).toMatchObject({
      title: 'localixd refused this client',
      actions: ['retry', 'logs'],
    })
  })

  test('no answer from a process that ended is left to its exit', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    driver.event({ kind: 'exited', code: 1, signal: null, stderr: 'boom' })
    const error = new PeerError('initialize', { kind: 'closed', reason: null })
    driver.event({ kind: 'refused', failure: { kind: 'peer', error } })
    expect(driver.view.connection.phase).toBe('stopped')
  })

  test('the greeting reads the daemon, then lists sessions and watches usage', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    const connection = driver.view.connection
    expect(connection.phase).toBe('ready')
    expect(connection.daemon).toEqual({ version: '0.1.0', protocol: LOCALIX_PROTOCOL })
    expect(connection.harnesses.map((harness) => [harness.id, harness.icon])).toEqual([
      ['claude-acp', '<svg/>'],
      ['codex-acp', null],
    ])
    expect(connection.denied).toEqual(['sessions.delete', 'terminals.shell'])
    expect(driver.last('session/list')?.params).toEqual({})
    expect(driver.count('_ai.localix/usage/list')).toBe(1)
    expect(driver.count('_ai.localix/usage/watch')).toBe(1)
    driver.answer('session/list', LIST_RESULT)
    expect(driver.view.sessions.map((row) => row.title)).toEqual(['list the files'])
    expect(driver.view.listing).toBe('complete')
  })

  test("Refresh reads every harness's usage again, its answer taken as a whole list", () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    driver.intent({ type: 'usage.refresh' })
    expect(driver.count('_ai.localix/usage/refresh')).toBe(1)
  })
})

describe('a greeting that does not go through', () => {
  test('a daemon of another protocol is a problem that names its own protocol', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult(LOCALIX_PROTOCOL + 1))
    expect(driver.view.connection.phase).toBe('failed')
    expect(driver.view.connection.problem?.detail).toContain(
      `built for protocol ${LOCALIX_PROTOCOL}`,
    )
    expect(driver.view.connection.problem).toMatchObject({
      title: 'localixd 0.1.0 needs a newer client',
      actions: ['update-extension', 'show-extension', 'logs'],
    })
    expect(driver.count('session/list')).toBe(0)
  })

  test('an older daemon is offered an install', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult(3))
    expect(driver.view.connection.problem).toMatchObject({
      title: 'localixd 0.1.0 is older than this client needs',
      actions: ['install', 'logs'],
    })
  })

  test('a missing daemon offers install, install in a terminal, and retry', () => {
    const driver = new Driver()
    driver.event({ kind: 'missing', searched: ['/usr/local/bin'] })
    expect(driver.view.connection.phase).toBe('missing')
    expect(driver.view.connection.problem?.actions).toEqual([
      'install',
      'install-terminal',
      'retry',
    ])
  })

  // A system localixd has no build for yet is a state of its own, not a failure: one calm page
  // that says where it runs and where to read more, with no retry, no restart and no timer.
  test('a system without a build says where localixd runs, calmly and once', () => {
    const driver = new Driver()
    const effects = driver.event({
      kind: 'unsupported',
      system: 'win32-arm64',
      systems: ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64'],
    })
    const connection = driver.view.connection
    expect(connection.phase).toBe('missing')
    expect(connection.problem).toEqual({
      title: 'localixd does not run on Windows yet',
      detail:
        'The chat runs your coding agent through localixd, the Localix daemon. It is published for macOS (arm64, x64) and Linux (arm64, x64), not yet for Windows (arm64).',
      actions: [],
      link: { label: 'About localixd', url: 'https://localixd.localix.ai/' },
      settled: true,
    })
    expect(effects).toContainEqual({ kind: 'timer', at: null })
    expect(effects.map((effect) => effect.kind)).not.toContain('spawn')
    const status = effects.find((effect) => effect.kind === 'status')
    expect(status).toMatchObject({ status: { phase: 'missing', settled: true } })
  })

  test('a system name it does not know is shown as the release names it', () => {
    const driver = new Driver()
    driver.event({ kind: 'unsupported', system: 'freebsd-x64', systems: ['linux-x64'] })
    expect(driver.view.connection.problem).toMatchObject({
      title: 'localixd does not run on freebsd yet',
      detail: expect.stringContaining('published for Linux (x64), not yet for freebsd (x64)'),
    })
  })

  // The chat is embedded under other products' names, and the folders searched
  // are a dozen system paths a person who never installed localixd has no use for: the problem
  // says what to do, the log keeps where it looked.
  test('a missing daemon is explained without a product name or the folders searched', () => {
    const driver = new Driver()
    const effects = driver.event({ kind: 'missing', searched: ['/usr/local/bin/localixd'] })
    const detail = driver.view.connection.problem?.detail ?? ''
    expect(detail).toContain('localixd')
    expect(detail).not.toContain('Localix Code')
    expect(detail).not.toContain('/usr/local/bin')
    const logged = effects.filter((effect) => effect.kind === 'log').map((effect) => effect.text)
    expect(logged.join('\n')).toContain('/usr/local/bin/localixd')
  })
})

describe('restarts', () => {
  test('an unexpected end restarts after 1, 2, 4, 8, 16 s by one timer each, then fails', () => {
    const driver = new Driver().ready()
    const waits: (number | null)[] = []
    for (let round = 0; round < 6; round += 1) {
      const effects = driver.event({ kind: 'exited', code: 1, signal: null, stderr: 'boom' })
      const timer = effects.find((effect) => effect.kind === 'timer')
      waits.push(
        timer && 'at' in timer && timer.at !== null ? (timer.at - driver.now) / 1000 : null,
      )
      const spawn = driver.event({ kind: 'due' }).some((effect) => effect.kind === 'spawn')
      expect(spawn).toBe(round < 5)
      if (round < 5) driver.event({ kind: 'spawned' })
    }
    expect(waits).toEqual([1, 2, 4, 8, 16, null])
    expect(driver.view.connection.phase).toBe('failed')
    expect(driver.view.connection.problem?.detail).toBe('boom')
    expect(driver.view.connection.problem?.actions).toContain('retry')
  })

  test('a device given its role while it was away is let in by the next greeting', () => {
    const driver = new Driver()
    const without = initResult()
    const { access } = without['_meta']['ai.localix/daemon']
    Object.assign(access, { noRole: true })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', without)
    expect(driver.view.connection.noRole).toBe(true)
    driver.event({ kind: 'exited', code: 0, signal: null, stderr: '' })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    expect(driver.view.connection.noRole).toBeUndefined()
    expect(driver.replayed().connection.noRole).toBeUndefined()
  })

  test('a new process resumes every open session after its last cursor', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    driver.answer('session/resume', pageResult([ANSWER_CHUNK]))
    driver.event({ kind: 'exited', code: null, signal: 'SIGKILL', stderr: '' })
    expect(driver.view.open[SID]?.open).toBe('opening')
    driver.event({ kind: 'due' })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    expect(driver.last('session/list')?.params).toEqual({})
    expect(driver.last('session/resume')?.params?.['replayFrom']).toEqual({
      type: '_ai.localix/page',
      turns: 6,
      bytes: 384 * 1024,
      light: true,
      after: 'Kq3vX9mT2bLw:9',
    })
  })

  test('a clean end after the greeting is a handover: spawn at once, no backoff, no problem', () => {
    const driver = new Driver().ready()
    const effects = driver.event({ kind: 'exited', code: 0, signal: null, stderr: '' })
    expect(effects.map((effect) => effect.kind)).toContain('spawn')
    expect(effects.some((effect) => effect.kind === 'timer' && effect.at !== null)).toBe(false)
    expect(driver.view.connection).toMatchObject({ phase: 'starting', problem: null })
  })

  test('a clean end before any greeting is a failure: it backs off and cannot loop', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    const effects = driver.event({ kind: 'exited', code: 0, signal: null, stderr: '' })
    expect(effects.map((effect) => effect.kind)).not.toContain('spawn')
    expect(driver.view.connection.phase).toBe('stopped')
  })

  test('retry with a running daemon replaces it: kill, then spawn when it ends', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult(3))
    expect(
      driver.intent({ type: 'daemon', action: 'retry' }).map((effect) => effect.kind),
    ).toContain('kill')
    const after = driver.event({ kind: 'exited', code: 0, signal: null, stderr: '' })
    expect(after.map((effect) => effect.kind)).toContain('spawn')
    expect(driver.view.connection.phase).toBe('starting')
  })
})

describe('an older daemon with no newer release', () => {
  // The host found that the latest release is no newer than the daemon that is too old: an
  // install would bring the same one back, so the problem says why and offers no install.
  test('an older daemon that is already the latest release offers no install', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult(3))
    driver.event({ kind: 'newest' })
    expect(driver.view.connection.problem).toEqual({
      title: 'localixd 0.1.0 is older than this client needs',
      detail:
        "No localixd release speaks this client's protocol yet. Update localixd when one is out, or install the matching version by hand.",
      actions: ['logs'],
    })
  })

  // A host whose localixd comes with the app (a phone's server) says what is to be done in its
  // own words: the general advice to install one by hand does not hold there.
  test('a host that says its own way on has its words in place of the advice', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult(3))
    driver.event({ kind: 'newest', said: 'The app brings a newer one with its next update.' })
    expect(driver.view.connection.problem).toEqual({
      title: 'localixd 0.1.0 is older than this client needs',
      detail: 'The app brings a newer one with its next update.',
      actions: ['logs'],
    })
  })

  test('the latest release told while localixd is ready changes nothing', () => {
    const driver = new Driver()
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult(LOCALIX_PROTOCOL))
    const before = driver.view.connection
    driver.event({ kind: 'newest' })
    expect(driver.view.connection).toEqual(before)
  })
})
