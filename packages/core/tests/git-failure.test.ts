/**
 * The words of a failed Git operation, from what Git 2.50 prints, as the desktop words them: the
 * common cases get a title and a hint, anything else the operation's title and Git's last error
 * line; a refusal localixd named is worded by its kind.
 */
import { describe, expect, test } from 'bun:test'

import { failure, refused } from '../src/git/failure.ts'

describe('a failed Git operation is worded as the desktop words it', () => {
  test('nothing to commit', () => {
    const told = failure('Commit', 'On branch main\nnothing to commit, working tree clean\n')
    expect(told.title).toBe('Nothing to commit')
    expect(told.line).toBe('nothing to commit, working tree clean')
    expect(told.hint).toBe('Stage changes first.')
  })

  test('who the author is', () => {
    const said =
      'Author identity unknown\n\n*** Please tell me who you are.\n\nRun\n\n' +
      '  git config --global user.email "you@example.com"\n' +
      "fatal: unable to auto-detect email address (got 'me@mac.(none)')\n"
    const told = failure('Commit', said)
    expect(told.title).toBe('Commit failed')
    expect(told.line).toBe("fatal: unable to auto-detect email address (got 'me@mac.(none)')")
    expect(told.hint).toContain('user.email')
  })

  test('a hook that failed says its own words', () => {
    const said = 'Running lint...\nsrc/a.rs:3: unused variable\nlint failed\n'
    const told = failure('Commit', said)
    expect(told.title).toBe('A hook stopped the commit')
    expect(told.line).toBe('lint failed')
    expect(told.output).toBe(said.trimEnd())
  })

  test('a push rejected asks for a pull', () => {
    const said =
      'To github.com:me/x.git\n ! [rejected]        main -> main (fetch first)\n' +
      "error: failed to push some refs to 'github.com:me/x.git'\n"
    const told = failure('Push', said)
    expect(told.title).toBe('Push rejected')
    expect(told.line).toBe("error: failed to push some refs to 'github.com:me/x.git'")
    expect(told.hint).toBe('Pull first, then push.')
  })

  test('credentials keep the operation title; the output keeps its last 200 lines', () => {
    const told = failure(
      'Fetch',
      "fatal: could not read Username for 'https://github.com': terminal prompts disabled\n",
    )
    expect(told.title).toBe('Fetch failed')
    expect(told.hint).toBe('Git needs credentials. Run the command once in a terminal.')
    const long = Array.from({ length: 250 }, (_, at) => `line ${at}`).join('\n')
    expect(failure('Pull', long).output.split('\n')).toHaveLength(200)
  })

  test('a refusal is worded by its kind, unless Git said more', () => {
    expect(refused('Commit', { kind: 'nothing-staged', message: 'nothing staged' })).toEqual({
      title: 'Nothing to commit',
      line: 'nothing staged',
      output: '',
      hint: 'Stage changes first.',
    })
    expect(refused('Push', { kind: 'no-remote', message: 'no remote' }).hint).toBe(
      'Add a remote in a terminal first.',
    )
    const said = refused('Push', {
      kind: 'failed',
      message: 'push failed',
      output: ' ! [rejected] main -> main (non-fast-forward)\nerror: failed to push\n',
    })
    expect(said.title).toBe('Push rejected')
  })
})
