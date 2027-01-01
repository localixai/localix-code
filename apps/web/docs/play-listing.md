# Google Play listing

The draft of the listing and of the answers the Play Console asks for. Every claim in it is held to
what the app does today; when a permission or a behaviour changes, this page changes in the same
commit.

## App name (30 characters at most)

Localix Code

## Short description (80 characters at most)

Your coding agents on your phone: Claude Code, Codex or any ACP agent.

## Full description (4,000 characters at most)

The field is plain text, so it is written here as it is pasted.

```text
Localix Code runs coding agents, such as Claude Code and Codex, on your phone, or continues their work on your own computers. Chats, files, changes and terminals are laid out for one hand.

ON THE PHONE ITSELF
• Choose an agent, sign in to it, and write the first message. No computer and no root.
• The app has a small Linux of its own: Ubuntu with Git and Node.js, and a real terminal.
• The agent goes on with the screen off. A notification shows it and has Stop.

WITH YOUR COMPUTERS
• Start a task, or go on with one you started at your desk.
• Answer the agent's questions, and allow or refuse what it asks to do, also from the notification.
• Read the changed files as a diff and commit them.
• Open terminals on the computer.
• See a page that runs on your computer's localhost, tap an element and write what to change.

YOUR COMPUTERS
• All the computers of your account are in one list: a Mac, a Linux machine, a server.
• What passes between the phone and a computer is encrypted end to end. Our relay cannot read it.
• Remote Access is a switch on the computer, and you can turn it off there at any time.

WHAT YOU NEED
• For agents on the phone: free space, about 360 MB for Linux and more for each agent (about 500 MB for Claude Code).
• For your computers: a free Localix Account, and Localix Code on a Mac or the one-line install on Linux.
• An account with the agent you use, such as Claude Code or Codex. Your messages and the files the agent reads go to its provider, under your account with them.

Free and open source: https://github.com/localixai/localix-code

Localix Code is made by Localix Lab. It is not made or endorsed by the makers of the agents it runs.
```

## Category, tags and contact

- App, Tools. Tag: Developer tools.
- Website `https://localix.ai/code`, email `privacy@localix.ai`.
- Privacy policy `https://localix.ai/code/android-privacy` (`site/content/pages/android-privacy.md`).
  It must be on the site before the first upload.

## Pictures

In the workspace, not in this repository: `brand/phone-film/out/play` holds seven screenshots
(1080×1920), the feature graphic (1024×500) and the icon (512×512). The ones that show the install on
the phone are of a server the app no longer has: they are to be taken again before an upload.

## App access

The app opens on its sign-in, so the reviewer needs an account made for them, with a computer on it:
a Localix Account of the lab's own, signed in on a machine that stays on for the review, with a
sample project and an agent signed in. The name and password go into the console and nowhere else.
This is still to be made.

```text
1. Open the app and sign in with the account given below.
2. Choose the computer in the list. A sample project opens.
3. Write a message to the agent, read its answer, and open the changed file from it.
4. Swipe right for the drawer: Files, Git, Terminals and Settings.
```

## Permissions declarations

### Foreground service, special use

The console asks what the service does, why no other type fits, and for a video of it.

A person starts an agent's work on their own computer and leaves the app. Without the service Android
freezes the app within seconds, the encrypted link to the computer drops, and the agent's question,
which waits for the person's answer, is not heard. The service runs only while an agent works, and
ends with its turn. No other type covers it: nothing is played, located, called or synced, and
`dataSync` is limited in time. A notification stands while it runs, with the chat's name and how far
the work has come.

The video: a message sent, the app left, the notification, the agent's question answered from it.

A second service of the same type runs the server a person set up on the phone, with their agents in
it. Without it Android stops the agent in the middle of its work once the app is left. The person
starts it, its notification stands while it runs, and Stop there ends it.

The video: an agent at work on the phone, the app left, the notification, Stop.

### Not asked for

`REQUEST_INSTALL_PACKAGES` is not in this build (`scripts/android-sign.sh` refuses a bundle that has
it): the app from Google Play is updated by Google Play alone.

## Data safety

Collected and sent off the phone:

| Type                                   | When                            | Purpose                               | Optional |
| -------------------------------------- | ------------------------------- | ------------------------------------- | -------- |
| Email address, name                    | signing in to a Localix Account | account management                    | no       |
| User ids (the account's, the device's) | signing in                      | account management, app functionality | no       |
| Crash logs, diagnostics                | the app fails                   | app functionality                     | no       |

- Chats, files and photos: sent end to end encrypted to the person's own computer, which Google's
  form does not count as collected, and to the agent's provider at the person's own request.
- Shared with third parties: no. Sentry handles the error reports for us as a service provider.
- Encrypted in transit: yes.
- Deleting data: yes, the account at `https://id.localix.ai`, under Security.
- No advertising id, no analytics, no ads.

## Content rating, audience and the rest

- Rating questionnaire: a utility; no violence, sex, gambling or drugs. It opens web pages the person
  asks for, and an agent's answers are made by a model.
- AI-generated content: yes, from the agent the person chose and signed in to. The console asks for a
  way to report an answer: the listing's contact and the repository's issues. A button inside the app
  is not there; the policy may ask for one.
- Audience: 18 and over. Not for children. No ads. Not a news, health, finance or government app.

## Store release

1. The app is made in the console with the lab's own signing key (Play App Signing, "use my own key",
   by Google's `pepk` tool), never with a key Google makes: an app from the site and one from the
   store then update each other.
2. The bundle is `Localix-Code-play.aab`, the artifact `google-play` of a run of `release.yml`.
3. A personal developer account made after 13 November 2023 first runs a closed test: 12 testers for
   14 days in a row.
