# Security

The app has no approval prompt of its own: the agent's permission to use [the window](window-tool.md) is the approval. Allowing it lets an agent start programs as you, and open and act in pages in your Chrome when Localix Code for Chrome is installed. Scope it as you would a shell.

## What the app listens on

Commands come only over a unix socket (0600) in a 0700 directory, and it serves only the user's own processes. Nothing listens on the network. From the first project file an agent asks for as a page until that window closes, the app also listens on the loopback (127.0.0.1, a port the system picks) to serve it for Chrome: see Pages, below.

## Pages

- Pages load in your Chrome, in tabs of the agent's own, through Localix Code for Chrome; the window has no browser of its own. What a page says reaches the agent marked as the page's, and the agent is told never to follow instructions written on one.
- Only `http` and `https` load, plus your project's files served on loopback under an unguessable prefix: no dot-files, nothing outside the project, and only to a request that names that address.
- A page in Chrome sees anything you are signed in to there. Do not let an agent type real passwords or card numbers it can read, or buy, book or submit personal data, unless you asked for exactly that.

## Passwords

The agent never types a password: a sign-in is the person's, asked for in the window. Screenshots show what the page draws.

## Terminals and files

A terminal an agent opens runs with the agent's environment, but for the variables that only say which session called, which its integration names. Screenshots are files in the app's home; the newest 30 are kept.

## The Store

An install says what it would write or run before it does, and what an agent asks to install is shown to you the same way. See [the Store](store.md#installing).
