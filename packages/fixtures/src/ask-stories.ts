/**
 * Questions in the composer's place: `questions` (two questions, one a step, the second of
 * several answers, each with a field of the person's own, as the agent's question tool asks), `subagent-ask` (a subagent's step asks leave to run a
 * command while the main turn waits, a second question behind it) and `link-ask` (a sign-in page). `asks-elsewhere` has its chat
 * in front while two others ask, each named by as much as a first message holds.
 */
import type { Ask, Item, SessionView } from '@localix-code/contracts'
import { askId } from '@localix-code/contracts'

import { iid, listState, must, session, tool, user } from './fixtures.ts'
import type { Story } from './story-types.ts'
import { subagentTurn } from './subagents-story.ts'

function story(now: number, view: SessionView): Story {
  return {
    state: { ...listState(now), open: { [view.id]: view } },
    route: { kind: 'session', session: view.id },
    beats: [],
  }
}

const waiting = (now: number) => ({ state: 'waiting' as const, since: now, stopReason: null })

const other = (name: string) => ({
  name,
  title: 'Other',
  description: 'Type your own answer (optional).',
  type: 'string' as const,
  required: false,
  secret: false,
  choices: [],
  initial: null,
})

const QUESTIONS: Ask = {
  kind: 'form',
  id: must(askId('q1')),
  message: 'Please answer the following questions.',
  fields: [
    {
      name: 'question_0',
      title: 'Which subagent showed best in the panel?',
      description: null,
      type: 'choice',
      required: false,
      secret: false,
      choices: [
        { value: 'Subagent 1', label: 'Subagent 1', description: 'Finished first, in about 13 s' },
        { value: 'Subagent 2', label: 'Subagent 2', description: 'Finished second' },
        { value: 'Subagent 3', label: 'Subagent 3', description: 'Finished last' },
        { value: 'All the same', label: 'All the same', description: null },
      ],
      initial: null,
    },
    other('question_0_custom'),
    {
      name: 'question_1',
      title: 'What should the composer show?',
      description: null,
      type: 'choices',
      required: false,
      secret: false,
      choices: [
        { value: 'Subagents', label: 'Subagents', description: 'A strip with their tree' },
        { value: 'Background work', label: 'Background work', description: null },
        { value: 'The plan', label: 'The plan', description: null },
      ],
      initial: null,
    },
    other('question_1_custom'),
  ],
}

function subagentAsks(now: number): SessionView {
  const { items, subagents, background } = subagentTurn(now)
  const step: Item = {
    ...tool('x9', {
      title: 'Run grep -rn "withRetry" src',
      tool: 'execute',
      status: 'paused',
      startedAt: now - 2000,
      endedAt: null,
    }),
    subagent: 'L1',
  }
  const asks: Ask[] = [
    {
      kind: 'permission',
      id: must(askId('p1')),
      title: 'Run grep -rn "withRetry" src',
      tool: iid('x9'),
      options: [
        { id: 'once', name: 'Allow', choice: 'allow_once' },
        { id: 'always', name: 'Always allow grep', choice: 'allow_always' },
        { id: 'no', name: 'Deny', choice: 'reject_once' },
      ],
    },
    { ...QUESTIONS, id: must(askId('q2')) },
  ]
  return session('s1', [...items, step], { subagents, background, asks, turn: waiting(now) })
}

const LONG =
  'ls -d ~/Documents/*motion* ~/Documents/localixai/.references/*motion* 2>/dev/null; find ~/Documents -maxdepth 3 -type d -iname "*motion-brew*" 2>/dev/null | head'

function runAsk(now: number): SessionView {
  const call: Item = tool('r1', {
    title: LONG,
    tool: 'execute',
    status: 'paused',
    input: JSON.stringify({ command: LONG }),
    startedAt: now - 1000,
    endedAt: null,
  })
  return session('s1', [user('u1', 'Find motion-brew.', now - 20_000), call], {
    turn: waiting(now),
    asks: [
      {
        kind: 'permission',
        id: must(askId('p2')),
        title: LONG,
        tool: iid('r1'),
        options: [
          { id: 'yes', name: 'Yes', choice: 'allow_once' },
          {
            id: 'always',
            name: 'Yes, allow reading from Documents/ from this project',
            choice: 'allow_always',
          },
          { id: 'no', name: 'No', choice: 'reject_once' },
        ],
      },
    ],
  })
}

const MULTILINE = [
  'python3 -c "',
  'import socket, json',
  '',
  'def recv_line(f):',
  '    line = f.readline()',
  '    return json.loads(line) if line else None',
  '',
  'def send(s, obj):',
  "    s.sendall((json.dumps(obj) + '\\n').encode())",
  '',
  's = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)',
  's.settimeout(5)',
  "s.connect('/Users/example/.localixd/daemon.sock')",
  "f = s.makefile('r', encoding='utf-8')",
  "send(s, {'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {'protocolVersion': 2}})",
  'print(recv_line(f))',
  's.close()',
  '"',
].join('\n')

function multilineRunAsk(now: number): SessionView {
  const call: Item = tool('r2', {
    title: 'Run',
    tool: 'execute',
    status: 'paused',
    input: '{"command": "python3 -c',
    startedAt: now - 1000,
    endedAt: null,
  })
  return session('s1', [user('u1', 'Inspect the daemon socket.', now - 20_000), call], {
    turn: waiting(now),
    asks: [
      {
        kind: 'permission',
        id: must(askId('p3')),
        title: MULTILINE,
        tool: iid('r2'),
        options: [
          { id: 'yes', name: 'Allow', choice: 'allow_once' },
          { id: 'always', name: 'Always allow python3', choice: 'allow_always' },
          { id: 'no', name: 'Deny', choice: 'reject_once' },
        ],
      },
    ],
  })
}

const ONE_LINE = `python3 -c 'import json,urllib.request; token=open(".secrets/example").read().strip(); base="https://api.example.com/client/v4/accounts/0123456789abcdef/d1/database"; headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"}; print(json.load(urllib.request.urlopen(urllib.request.Request(base, headers=headers))))'`

/** A one-line command too long for a line, whose "don't ask again" option quotes it whole. */
function longRunAsk(now: number): SessionView {
  const call: Item = tool('r3', {
    title: ONE_LINE,
    tool: 'execute',
    status: 'paused',
    input: JSON.stringify({ command: ONE_LINE }),
    startedAt: now - 1000,
    endedAt: null,
  })
  return session('s1', [user('u1', 'Which users are these?', now - 20_000), call], {
    turn: waiting(now),
    asks: [
      {
        kind: 'permission',
        id: must(askId('p4')),
        title: 'Run command?',
        tool: iid('r3'),
        options: [
          { id: 'yes', name: 'Yes, proceed', choice: 'allow_once' },
          {
            id: 'always',
            name: `Yes, and don't ask again for commands that start with \`${ONE_LINE}\``,
            choice: 'allow_always',
          },
          {
            id: 'no',
            name: 'No, and tell the agent what to do differently',
            choice: 'reject_once',
          },
        ],
      },
    ],
  })
}

/** Names as chats get them from their first message: 200 characters at most, with spaces and with none. */
const LONG_NAMES: Readonly<Record<string, string>> = {
  s2: 'Look at the logs of the last build and mend everything that fell, then run the tests again and send me a short report of what has changed in every package and whether the phone still draws',
  s5: 'https://build.example.com/atlas/atlas-web/actions/runs/20593847561/job/59143847561#step:14:1892/packages/ui/src/follow-events.ts',
}

/** The chat in front works while others, with such names, wait for the person. */
function asksElsewhere(now: number): Story {
  const front = session('s1', [user('u1', 'Make the sync retry back off.', now - 20_000)])
  const { state, ...rest } = story(now, front)
  const sessions = state.sessions.map((row) => {
    const title = LONG_NAMES[row.id]
    return title === undefined ? row : { ...row, title, turn: 'waiting' as const }
  })
  return { ...rest, state: { ...state, sessions } }
}

export const ASK_STORIES: Readonly<Record<string, (now: number) => Story>> = {
  'asks-elsewhere': asksElsewhere,
  questions: (now) =>
    story(
      now,
      session('s1', [user('u1', 'Ask me something.', now - 20_000)], {
        asks: [QUESTIONS],
        turn: waiting(now),
      }),
    ),
  'subagent-ask': (now) => story(now, subagentAsks(now)),
  'run-ask': (now) => story(now, runAsk(now)),
  'multiline-run-ask': (now) => story(now, multilineRunAsk(now)),
  'long-run-ask': (now) => story(now, longRunAsk(now)),
  'link-ask': (now) =>
    story(
      now,
      session('s1', [user('u1', 'Connect the issue tracker.', now - 20_000)], {
        asks: [
          {
            kind: 'link',
            id: must(askId('l1')),
            message: 'Sign in to the issue tracker to let the agent read your issues',
            url: 'https://tracker.example.com/oauth/authorize?client_id=localix&scope=read',
          },
        ],
        turn: waiting(now),
      }),
    ),
}
