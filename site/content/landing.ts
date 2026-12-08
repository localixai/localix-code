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
    tag: 'VS Code',
    title: 'The same chat in your editor',
    text: 'Localix Code is also an extension for VS Code, Cursor and Windsurf: the same chat, the same agents and the same sessions, over the same local daemon, beside your code. The agent reads what your editor knows (problems, definitions, references), a selection or a failed test goes to the chat in one click, and the sparkle in Source Control writes the commit message in your team’s style. It installs the daemon on its first run and does not need the app.',
    links: [{ href: `${GITHUB}#localix-code-for-vs-code`, label: 'The extension' }],
    media: shot('vscode'),
  },
  {
    tag: 'Chrome',
    title: 'The same chat beside any page',
    text: 'Localix Code for Chrome puts the chat in Chrome’s side panel. The page you are on, or what you selected, goes to the chat as context, and the agent can read the page, fill in a form, click, open a page beside yours and sort your tabs into groups when you ask. It is also the browser of the app’s agents: a page they open loads in your Chrome. Chrome starts the same local daemon for it, and each chat works in a folder of its own.',
    links: [{ href: `${DOCS}/chrome`, label: 'Localix Code for Chrome' }],
    media: shot('chrome'),
  },
  {
    tag: 'Phone',
    title: 'The same chats on your phone',
    text: 'Localix Code for Android is the same chat in your pocket. One tap sets up a server on the phone itself, with localixd and the agents you pick and nothing else to install. Start a chat, answer an agent’s question and follow its work wherever you are.',
    links: [{ href: `${DOCS}/phone`, label: 'Localix Code for Android' }],
    media: shot('phone'),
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
    lede: 'Work sessions across all your projects: a chat with Claude Code, Codex or any ACP agent, its terminals, files, pages and board, kept together and apart from the rest. Switch between them in a keystroke; each comes back as you left it.',
    under: 'Free and open source, MIT',
    links: [{ label: 'Get started', href: `${DOCS}/getting-started` }],
    tour: {
      label: 'The app’s window on a project, the extensions in VS Code and Chrome, and the phone, in nine stills',
      ...SHOT,
      scenes: [
        { label: 'Sessions', src: '/shots/window.jpg', alt: SHOTS.window },
        { label: 'Board', src: '/shots/board.jpg', alt: SHOTS.board },
        { label: 'Store', src: '/shots/store.jpg', alt: SHOTS.store },
        { label: 'Editor', src: '/shots/editor.jpg', alt: SHOTS.editor },
        { label: 'Git', src: '/shots/git.jpg', alt: SHOTS.git },
        { label: 'Chat', src: '/shots/chat.jpg', alt: SHOTS.chat },
        { label: 'VS Code', src: '/shots/vscode.jpg', alt: SHOTS.vscode },
        { label: 'Chrome', src: '/shots/chrome.jpg', alt: SHOTS.chrome },
        { label: 'Phone', src: '/shots/phone.jpg', alt: SHOTS.phone },
      ],
    },
  },
  loop: {
    title: 'Built for many tasks at once',
    aside: 'Eight things, in the window, the editor, the browser and on the phone',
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
