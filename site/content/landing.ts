import type { Block, Card, LandingContent, Media } from '@/shared/config';

// The landing's words. The design is the template's; this file is the site's. The stills are
// the app's own window; what a terminal shows here was printed by the app, from real calls.
const DOCS = '/docs';
const GITHUB = 'https://github.com/localixai/localix-code';

const terminal = (blocks: Block[], label: string): Media => ({ kind: 'terminal', blocks, label });
/** The window's stills, all of one size: what each shows, in words. */
const SHOT = { width: 1720, height: 1134 };
const SHOTS = {
  window:
    'A work session on a shop’s project: the project’s files on the left, cart.ts open in the centre beside the other sources, and on the right the session’s chat, where Claude Code searched, read three files, edited two and ran the tests',
  board: 'The project’s board: cards in Todo, one an agent is doing, one handed in for review',
  store: 'The Store: plugins, skills and MCP servers for coding agents, in one list with a search field',
  editor: 'A file of the project in the editor, more open in tabs beside it, with the work sessions in the side',
  git: 'Git in the side: the branch, the commit message, and the staged and changed files as a tree, each with its counts and status',
  chat: 'The chat beside the project’s files: Claude Code looked at how the cart adds up, edited two files and ran the tests, with the two changed files and their lines under its answer and the branch and changes over the composer',
  chrome:
    'Localix Code in Chrome’s side panel beside a booking form: the agent filled in the form, picked the destination from its list, submitted it, and reports the confirmation the page shows',
  phone:
    'Localix Code for Android on two phones: the chats of a folder on the phone’s own server, and a new chat with the agent picked in the composer',
  vscode: 'The same chat in VS Code: the explorer on the left, cart.ts with the agent’s edit in the centre, and the Localix Code chat in the Secondary Side Bar after it edited two files and ran the tests',
};
const shot = (name: keyof typeof SHOTS): Media => ({ kind: 'image', src: `/shots/${name}.jpg`, alt: SHOTS[name], ...SHOT });

const CARDS: Card[] = [
  {
    tag: 'Sessions',
    title: 'One work session per task, as many as you run',
    text: 'Each session is a chat with an agent beside its terminals, the files and pages it opens and its cards on the board, and what it opens stays in it. Claude Code, Codex, OpenCode or any ACP agent talks in the chat; any command-line agent runs in a terminal as its maker ships it. Switch sessions and projects in a keystroke: each comes back as you left it.',
    links: [{ href: `${DOCS}/terminals`, label: 'Terminals and sessions' }],
    media: shot('window'),
  },
  {
    tag: 'Board',
    title: 'Work handed out card by card',
    text: 'The project’s kanban, kept in the project as `.localix/board.json` for git. Hand a card to an agent and it starts in a terminal of the project; what it hands in comes back to Review, and only you accept.',
    links: [{ href: `${DOCS}/board`, label: 'The board' }],
    media: shot('board'),
  },
  {
    tag: 'Store',
    title: 'One Store for every agent',
    text: 'Plugins, skills and MCP servers in one searchable list, installed into Claude Code, Codex, Gemini CLI, GitHub Copilot or OpenCode. Before anything is written or run you are shown exactly what it would do.',
    links: [{ href: `${DOCS}/store`, label: 'The Store' }],
    media: shot('store'),
  },
  {
    tag: 'Projects',
    title: 'A project is a folder, and it opens as you left it',
    text: 'Its sessions, tabs, history and board are its own, even after a restart. The project’s tree is live as an agent changes it, and a file opens in an editor tab beside the terminal.',
    links: [
      { href: `${DOCS}/projects`, label: 'Projects' },
      { href: `${DOCS}/files`, label: 'Files and the editor' },
    ],
    media: shot('editor'),
  },
  {
    tag: 'Native',
    title: 'No model, no account, no network port',
    text: 'One small Rust program with the system’s own WebView, no Electron. The agents are the ones you already run; the app takes commands only on a socket of your own user, and serves a project’s page to your Chrome on the loopback.',
    links: [{ href: `${DOCS}/security`, label: 'Security' }],
    media: terminal(
      [
        {
          grid: [
            [['hi', 'The app'], ['dim', 'about 6 MB on macOS, signed and notarized']],
            [['hi', 'Models'], ['dim', 'none inside: it calls no model and knows no agent']],
            [['hi', 'Account'], ['dim', 'none: nothing to sign in to']],
            [['hi', 'Network'], ['dim', 'a unix socket, mode 0600; the loopback for your own pages']],
            [['hi', 'License'], ['dim', 'MIT']],
          ],
        },
      ],
      'What the app is made of: about 6 megabytes, no model, no account, nothing listening on the network, MIT-licensed',
    ),
  },
];

const landing: LandingContent = {
  hero: {
    title: { rest: 'The native workspace for many coding agents at once' },
    lede: 'A session per task for Claude Code, Codex or any ACP agent: the chat beside its terminals, files and Git. In the app, in VS Code, in Chrome and on Android.',
    under: 'Free and open source, MIT',
    links: [{ label: 'Get started', href: `${DOCS}/getting-started` }],
    tour: {
      label: 'The app’s window in three stills: a work session, the board and Git',
      ...SHOT,
      scenes: [
        { label: 'Sessions', src: '/shots/window.jpg', alt: SHOTS.window },
        { label: 'Board', src: '/shots/board.jpg', alt: SHOTS.board },
        { label: 'Git', src: '/shots/git.jpg', alt: SHOTS.git },
      ],
    },
  },
  places: {
    title: 'Wherever you work',
    aside: 'One chat, four places, one daemon underneath',
    items: [
      { name: 'The app', text: 'Every project and its sessions in one native window, on macOS and Linux.', label: 'Download', href: '#start', image: { src: '/shots/window.jpg', alt: SHOTS.window, ...SHOT } },
      { name: 'VS Code', text: 'The same chat beside your code, in VS Code, Cursor and Windsurf.', label: 'The extension', href: `${GITHUB}#localix-code-for-vs-code`, image: { src: '/shots/vscode.jpg', alt: SHOTS.vscode, ...SHOT } },
      { name: 'Chrome', text: 'Beside any page in the side panel: it reads, fills in and clicks.', label: 'Localix Code for Chrome', href: `${DOCS}/chrome`, image: { src: '/shots/chrome.jpg', alt: SHOTS.chrome, ...SHOT } },
      { name: 'Android', text: 'Your chats on the phone, with a server on the phone itself.', label: 'Localix Code for Android', href: `${DOCS}/phone`, image: { src: '/shots/phone.jpg', alt: SHOTS.phone, ...SHOT } },
    ],
  },
  loop: {
    title: 'Built for many tasks at once',
    aside: 'Five things the window does',
    cards: CARDS,
  },
  docs: { title: 'Documentation' },
  closing: {
    title: 'Start in three steps',
    aside: 'Free · MIT license',
    steps: [
      { title: 'Install', text: `The download, or [one line in a terminal](${DOCS}/getting-started). The app is all there is: it holds the window, and your agents find it in its terminals.` },
      { title: 'Open a project', text: 'Open Folder… (⌘O) in the window: the project opens as you left it.' },
      { title: 'Start a work session', text: 'A chat with an agent you have installed, or your shell: it starts in a work session of the project, already connected to the window.' },
    ],
    links: [
      { label: 'Get started', href: `${DOCS}/getting-started` },
      { label: 'Source on GitHub', href: GITHUB },
    ],
  },
};

export default landing;
