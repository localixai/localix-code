import type { DocsConfig } from '@/shared/config';

// The docs' table of contents. Every markdown file under content/docs is a page listed here, in
// a group, or is named under `unlisted` with why: a file in neither fails the build.
const docs: DocsConfig = {
  index: {
    title: 'Localix Code docs',
    description:
      'How to install Localix Code, connect your coding agents and work in it: sessions, web pages in Chrome, the board, the Store, and what agents do there.',
  },
  groups: [
    {
      title: 'Start',
      blurb: 'From nothing to an agent working in a project.',
      pages: ['getting-started', 'agents'],
    },
    {
      title: 'In the window',
      blurb: 'What a project has open, and how each part behaves.',
      pages: ['terminals', 'browser', 'board', 'store', 'files', 'projects', 'shortcuts'],
    },
    {
      title: 'Chrome',
      blurb: 'The same chat beside the page you are on, and the browser your agents use.',
      pages: ['chrome'],
    },
    {
      title: 'Phone',
      blurb: 'The same chats on Android, with a server on the phone itself.',
      pages: ['phone'],
    },
    {
      title: 'For agents',
      blurb: 'What your agents can do in the window, and how they reach it.',
      pages: ['window-tool'],
    },
    {
      title: 'Reference',
      blurb: 'The switches, and what the app does and does not allow.',
      pages: ['configuration', 'security'],
    },
  ],
  unlisted: {},
};

export default docs;
