# Changelog

Every change a person who runs localixd would notice. The format is
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.23.1] - 2027-01-02

0.23.0 was tagged and never released: its Mac build did not say why it asks for the microphone.

### Added

- localixd can speak. A client has it say a text, by a woman's or a man's voice, and gets the sound back a
  sentence at a time (`_ai.localix/voice/say`). It is worked out on this machine, in some thirty languages:
  what it needs is one download of 398 MB from its makers, which localixd makes small on your machine and keeps
  as 70 MB, brought and removed when you choose (`voice/speech`). On a Mac the first word is ready in two to
  three tenths of a second: a long first sentence is begun before all of it is worked out, and what speaks stays in
  memory for a minute after the last text. No text leaves the machine for it or is kept.
- Where speaking stands also says what each model is, who made it, its licence and the page it comes from
  (`voice/read`), and which languages the machine speaks.
- In the silence after somebody has spoken localixd tells how likely they have finished (`done` of `voice/heard`), by
  the sound and the words. A client can then send at once what is finished and wait for who is thinking. It does so in
  English, Russian, Ukrainian, Spanish, Italian and Portuguese.
- A language and the voice that speaks, asked for together, come one after the other: the language first, a tenth of
  the download, so that you can speak while the rest is on its way.

### Changed

- localixd hears a voice with an engine of its own, the one it speaks with. On a Mac the words come with less
  than half the processor's work, and the last of them are there as you stop. As you speak they change less than
  half as often in Russian, Spanish and Swedish, and as often as before in English. The packs of languages are the
  same files. A single word such as "yes" is no longer missed after a silence.
- The localixd executable is under the MIT License again, as its code is: nothing in it is under the GPL. There is
  one build of localixd, and it hears: the feature `voice` is gone.

### Fixed

- On Linux with an x86-64 processor a text took many times as long to be spoken as it had to.
- Speaking for long without a pause no longer loses a word or writes it twice every twenty seconds, and a word of
  a tenth of a second is heard, whether you stop at once after it or wait.
- Whether you have finished is told of all your words. It could be told while the last of them were still to come,
  and a client that sends what is finished sent it without them.
- A pack or voice given up while it was made small could leave tens of megabytes in localixd's folder until the next start,
  and one that could not be put in its place, or whose install the daemon's end cut short, left them for good.
- A pack or voice whose file was cut short or changed on the disk stayed "ready" and never worked again. Each file is held
  to what was installed as it is read; one that is not so is shown as damaged, and asked for again it alone is downloaded.
- Removing a language while somebody speaks no longer ends what they are saying.
- A download that failed no longer leaves the signed address it was sent on to in the log.

## [0.22.0] - 2026-12-30

### Added

- You can speak in place of typing. A client sends the sound of its microphone, or, on this machine, asks
  for the machine's own, and gets the words back as they are said (`_ai.localix/voice/*`). localixd
  hears them itself, on this machine, with packs of languages: you choose which to add, they are
  downloaded then and checked, and can be removed. No sound and no word leaves the machine, is written to
  a file or to the log. Who may write to an agent may speak to one; adding and removing packs needs what
  updating localixd needs. On a Mac the system asks once whether localixd may use the microphone, and the
  first voice waits for your answer. The Mac's microphone opens only for a program on the Mac itself, never
  for one that connects over a network, whatever token it has.
- One short word, such as "yes" or "да", is heard as you fall silent, whichever of your languages it is in;
  the `phrases` a client starts a voice with help it to be told right. A word that was heard and then taken
  back is not in the final text, so it answers nothing for you. A microphone that waits in a quiet room takes
  little of the processor, and a cough before the word does not choose its language.
- An application with several windows can have one of them serve its tools to the chats the others start: they
  name the server with `"ai.localix/everyChat": false`.
- A chat can say which application it is at work in (`_ai.localix/session/app`): every device's list shows it
  (`ai.localix/app`), it is still there after a restart, and the application's picture is read with
  `_ai.localix/apps/icon`.
- An application can serve its tools to every chat on this machine with no chat of its own open
  (`_ai.localix/mcp/serve`), so a chat begun on a phone finds the tools of a window that shows its first page.
  `initialize` says `mcpServe: true` where the daemon takes it.
- `@localix-ai/localixd-sdk` has the types of all of it, and of the first notification a client sends the
  daemon.

### Changed

- The file localixd keeps its list in, `daemon.db`, has format 18. An older one is brought up to it in place
  the first time this version starts, with a copy left beside it, and an older localixd does not open it
  after that ([the store's format](docs/running.md#the-stores-format)).
- Turning remote access on or off, and opening a device's screen by its address, are for a program on this
  machine alone, as the documents said: one that connects over a network with the owner's token is refused
  (`not-here`).
- The localixd executable is now under the GNU General Public License, version 3 or later, for it links
  the code that hears a voice. localixd's own code and the client SDKs stay under the MIT License, and
  `cargo build --release -p localixd --no-default-features` builds a daemon that links none of the GPL
  code and hears no voice. `localixd licenses` says so and prints every licence.

### Fixed

- The model, the reasoning level, the mode and every other option you choose in a chat stay as you chose them.
  They went back to the agent's defaults each time the agent opened the chat again, after its process
  had ended or localixd had started anew, and the level went whenever you picked another model. localixd
  now keeps what you chose with the chat and sets it again before the next prompt; a level the new
  model does not have comes back with a model that does. A mode in which the agent acts without asking stays
  in its chat in the same way, until you or the agent change it.
- A chat from before localixd kept what you choose opens at the reasoning level you chose last with that
  agent, in place of the agent's default, and keeps it as its own from then. Its mode, its model and its
  other options are not taken from another chat.
- A prompt sent while an agent's process ended under a change of model waits until its next process has the
  chat open. It went to that process first, which did not know the chat.

## [0.21.0] - 2026-12-28

### Added

- An application can ask an agent something of its own without making a chat of it: a system session
  (`ai.localix/kind`). No list shows it and no device is told of it, only the application that made it
  knows it, and it is deleted when that application is done or gone. Only programs on this machine can
  make one. `ask` of the TypeScript SDK and of the Rust one (its feature `ask`) puts such a question,
  with pictures where it has them, and has the agent only answer.
- An application's dialog with an agent can stay for the next time the application runs: a session of the
  kind `aside`. It is in no list and on no other device, as a system session is, and it is opened again
  after the application, or localixd, was closed, until it is deleted; there are 1000 at most. Its turn is
  stopped when the last application that watches it is gone, as nobody else would see what the agent asks.
  In the Rust SDK `Question::stays` begins one,
  `Talk::again` goes on with it and gives back what was said, and `forget` deletes it. The Rust SDK also
  tells how full a dialog is and how much of each agent's plan is used (`Told::Fills`, `plans`), and puts
  the agent in its calmest mode before every question of a dialog, whatever it did since the last. How
  long the agent thinks can be chosen, of what its model offers (`Talk::levels`, `Question::thinks`).
- Sessions are kept by product. An application says its own key as it connects (`ai.localix/product` in
  `initialize`): what it makes is its, and its list, what it is told of it and what it catches up on hold
  its own sessions, not another product's. It may ask to see the sessions nobody claimed too, those made
  before this version for one. An application that says no key sees every session, as before. localixd
  knows no product by name, and a key gives no right: a device reaches what its grant allows. `product` of
  the TypeScript SDK's `connect` says it, and `handshake::of_product` of the Rust one.
- What an Android phone, an iPhone or a Linux machine needs before one can be made on this computer is
  brought by itself, once you approve it: `screens/list` says what is missing and how much there is to
  download, `screens/setup` brings it, and its steps and bytes are told to every client as they go. An
  Android phone needs no Android Studio any more. What is wrong with the machines there are is said too,
  with what mends it (`screens/mend`). It needs the twin this version brings.

### Changed

- `daemon.db` is migrated to format 17 the first time this version opens it, with a copy of the old file
  beside it, as before each such change. An older localixd does not read the new format.

### Fixed

- On a Mac, when the browser extension was the first to start localixd, macOS took every program your
  agents built for a download and stopped it. localixd is now started by macOS itself then, and one
  already running that way comes back clean when it restarts or updates. macOS may ask you once whether
  localixd may read your Documents.
- A client that writes a long message, a picture for one, while localixd tells it something as long is no
  longer left waiting for good: `localixd acp` carries each way by itself, and the Rust SDK reads while it
  writes.
- An agent's models stayed old for days when it was signed out as localixd asked for them: that it did not
  answer was kept as if it had none to say. It is asked again as you open the model picker.
- A chat opened before an agent had new models (a subscription paid, a model released) did not offer them.
  Every open chat has the agent's models of now, and takes one.
- An agent that lists one model twice shows it once.
- An agent that was started again for your next message, in another mode or with another model than it had,
  was shown as it was before. Every device that has the chat open is told now, before the message goes.
- A chat of an agent that cannot delete its sessions (Localix CLI among them) could not be deleted: the
  agent's refusal was all you got. It is deleted from your list now; the agent may keep its own copy.

### Removed

- The tip page's address, from `localixd --help` and the README.

## [0.20.0] - 2026-12-25

### Added

- A chat's queue is on the machine. A message sent while the agent works waits in localixd and goes
  when the turn ends, with every window closed too, and every device shows the same queue. It
  survives a restart of localixd, which then waits for you before it sends the rest
  (`_ai.localix/queue/put`, `get`, `remove`, `now`, `resume`, told as `_ai.localix/queue/changed` and
  in the answer that opens a chat, `ai.localix/queue`). A stop or a failed turn makes the queue wait
  too. A message is never sent twice after a lost connection, and one that was on its way as localixd
  stopped is marked as possibly sent. A new chat whose first message waits is in the list after a
  restart. An update of localixd waits for the queues that go on. The words of a message leave
  `daemon.db` once it is sent or taken out. `session/prompt` works as before.
- The TypeScript SDK sends no message longer than localixd takes (32 MiB): the request fails alone, with
  the reason, where the connection was lost before.
- The TypeScript SDK's `connect` takes `ahead`: what a client asks there goes right behind
  `initialize`, and over the relay in the same first message, so a chat is read again a round trip
  sooner.
- The machine's virtual machines, emulators and simulators are listed, made, started,
  stopped and deleted (`_ai.localix/screens/list`, `create`, `start`, `stop`, `remove`, told as `screens/changed`), and their screens are seen
  and touched live: from elsewhere by a stream's `screen` channel
  ([docs/channels.md](docs/channels.md#screens)), on the machine itself at a one-use address of the
  loopback (`screens/open`). They are run by `twin`: the person's own when it is new enough, else a release
  localixd downloads the first time a client asks (`screens/install`). They need the right to a shell.
- A device reads a file as it goes: a film starts at once on a phone or in a browser and jumps to a
  place never read, its bytes beside the chat's messages and never in their way (the `files` service
  of a stream's channels, [docs/channels.md](docs/channels.md#files)). It reaches what
  `_ai.localix/files/read` does, under the same right.
- Pi (`pi-acp`) is an adapter localixd knows, as Claude Code's and Codex's are: it is installed for a
  `pi` found on PATH, and without one says that `pi` is what is missing.
- An agent offered first has its icon before it is added, so a person choosing one sees its mark.
- A client is told how much of an agent is downloaded as it is added, up to four times a second: a
  step of `_ai.localix/harnesses/preparing` has `received` and, once known, `size`, in bytes. So has
  an adapter the daemon installs on its own, and its Node.js.
- An agent from npm whose program is a package of its own for each platform (Codex, 148 MB) is
  counted too: localixd downloads that package itself, checks it against the SHA-512 npm resolved it
  to, and gives it to npm's cache, from where npm installs it. `localixd harness add` draws its bar.
  Where it cannot, npm downloads it as before, without a count.

### Changed

- The extension's protocol is 7. A client of 5 or 6 is served as before; the SDKs of this version
  ask an older localixd to be updated, as their clients keep no queue of their own.
- A client reading files of another machine through this one (`localixd acp --machine`, the socket's
  `/acp?machine=`) fills a long link: the other machine is let ahead by what the link holds in a
  round trip, up to 1 MiB while the reading lasts, where 256 KiB used under half of 20 Mbit/s at
  150 ms. A slow link keeps its short queue.
- `daemon.db` is format 14: an older file is migrated in place, with a copy kept beside it.
- The agents offered first are Localix CLI, Claude Code, Codex, OpenCode and Pi, then the others as
  before. Claude's agent and Pi are named as people know them (Claude Code, Pi), in the registry's list
  and once added; one added before keeps its name until its next version.

### Fixed

- A long chat no longer opens empty on a machine with many of them. Once the histories in memory
  filled their 256 MiB, the one being read for a client could be dropped halfway, and the client was
  given a chat with nothing in it. The other chats now make room for it. A page that is not the whole
  history says so in every case, and says that a turn runs when one does, so the rest is read once
  the turn ended.
- What a client writes in the `_meta` of a prompt for itself is told to no other client of the chat.
- Opening a chat on another device no longer stops the agent at work in it. An agent of ACP v1 gives
  a chat's history back only once its turn is over, and could lose the turn to being asked: the
  device now shows what the agent did since localixd last opened the chat there, and the whole
  history the next time the chat is opened after the turn.
- After an agent of ACP v1 was updated or ended, a chat still open could show your next message
  twice, and another device could show neither it nor its answer until the chat was opened again.
  The daemon's own message ids began anew with the agent's process, and are now given once.
- An update no longer ends the programs running in terminals. A daemon whose file was replaced waits
  for them as it waits for turns; an open shell counts too. A restart a person asks for does not wait.
- An update no longer leaves a computer that is reached from other devices without a daemon. One with
  remote access on, or started by `localixd serve --detach`, runs the new version itself.
- In Termux an install or update whose download fails says so and stops, where it said "Installed"
  and left the old version in place.
- In Termux a new session no longer empties the running daemon's log, `~/.localixd.log`; it is moved
  aside past 5 MB.
- `_ai.localix/git/apply` applies a block to its own file when the person's git leaves out the `a/`
  and `b/` prefixes (`diff.noprefix`).
- The Rust SDK: `Chat::question` forgets a question answered on another client, and a request let go
  while it is being written no longer breaks the connection's next message.

## [0.19.0] - 2026-12-24

### Added

- The install line works in Termux on Android, from an empty Termux to a running daemon with no
  question: it sets up an Ubuntu of its own with Git and Node.js, where the agents run, and a command
  `localixd` that reaches it. Before, it stopped for want of `ssh-keygen`.
- `install.sh --remote` turns remote access on, so one line installs localixd, signs the computer in
  and lets the account's other devices reach it.

## [0.18.0] - 2026-12-24

### Added

- `localixd browsers` lets in Localix Code for Chrome as the Chrome Web Store installs it, beside the
  one built from its repository.

### Removed

- A server named `window` is no longer every chat's by its name: an application says so
  (`ai.localix/everyChat`), as Localix Code does since 0.19.0. With an older one, a chat started on
  another device does not reach the window here.

### Fixed

- A page of this computer opened on another device could hang on its first request after a pause:
  the server had closed the idle connection, and the device was never told. It is told at once now.
- A port whose server listens on `::1` alone, as some development servers do, is reached too.
- The TypeScript SDK's `stdioTransport` closes in a window with Node beside it (an Electron app).
  Its deadline used the page's timer there and threw, so the process was not asked to stop.
- A chat whose agent gives it no title is listed by the first line of your first message. It stayed
  without one.

## [0.17.0] - 2026-12-23

### Added

- An application serves its tools to every chat of the machine, those started on another device
  included, by saying so where it names the server (`ai.localix/everyChat`), whatever the server is
  called. Until now only a server named `window` was.
- `localixd browsers --extension <id>` lets another extension start localixd. Those let in before stay.
- A client for applications in Rust, `localixd-sdk` (`sdk-rust/`): it finds localixd, starts it, and
  holds a conversation with an agent, with the types of ACP and of the `_ai.localix/*` extension
  written from the daemon's own schemas.

### Changed

- An agent that calls a tool of an application that is closed is told which one to open, by the
  name the application gave itself when it connected, and no longer that it is Localix Code.
- A terminal's programs read `TERM_PROGRAM=localixd` (it was `localix-code`): the terminal is
  localixd's, whichever application shows it. A setting of yours that looks for the old name needs
  the new one.
- A call to the machine's browser with no browser connected says so without naming one extension.

### Removed

- `localixd mcp` and the remote MCP server `code-mcp` with its address
  `https://mcp.localix.ai/computer`, for now. An agent works on another computer when you start its
  chat there. An MCP client set up with either no longer starts it: take it out of its settings.
  The MCP servers a client serves its own chats are not touched.

## [0.16.0] - 2026-12-23

### Added

- A client can take a chat's history light (`"light": true` in a page's, a tail's or
  `_ai.localix/session/history`'s bounds): each step without its pictures and long output, which
  are most of a long chat's weight and shown folded, marked `ai.localix/left` with the bytes left
  out. `_ai.localix/session/step` reads one step whole when a person opens it.

### Changed

- An enrolment key (`localixd devices enroll-key`) says which trust log it is of, and a computer
  joins with it no other log the relay may show, one without the key included. It is longer, 90 characters. A key made by an older
  localixd is refused: update the computer that makes the key and the one that joins, and make
  another. Once given a key, a computer asks to join by itself no more, also when the relay's log
  could not be read then: `localixd devices join` with no key has it ask, and so does signing out
  and in again with no key while `serve` runs. A computer that joined by a code prints its trust log's fingerprint, to
  compare with the one `localixd devices` shows on the device that approved it.
- By the log, `localixd login` with an enrolment key signs in only once `localixd serve` knows of the
  key. With no `serve` running it is refused before the sign-in and says to run
  `localixd serve --detach` first; it signed in and dropped the key. A text that is no key is
  refused before the sign-in too. By account, the default, nothing changes.
- A very long chat keeps every message. Past 16 MiB the daemon forgot a chat's oldest messages, or
  its whole history, though pictures and output of commands were most of it; it now gives those up
  first, from the oldest step on.
- A chat past that bound opens from memory as any other does. Its agent was asked to replay all of
  it at every opening, and gave no more than was held.
- A chat opened while its turn runs comes as a bounded page, however long the turn; it came with
  everything the turn had done so far.
- Whoever serves `code-mcp` sets `MCP_SERVER_KEY` and gives the device id it prints at its start to
  the relay (`devices` of `[relay.mcp]`): the relay lets only the servers named there open streams
  with the tokens of their MCP clients.
- Adding an agent by its command (`_ai.localix/harnesses/add` with `command`) needs `mcp.local`
  beside `daemon.update`, as it names a program for this machine to run. The `owner` and `full`
  profiles have both; a device given `daemon.update` alone adds the registry's agents as before and
  is refused a command (`-32003`, `mcp.local`), or asks for it where its grant says `ask`.

### Fixed

- Changes of files a client sends one after another without waiting (`write`, `mkdir`, `rename`,
  `copy`) are made in the order it sent them. Two renames in one folder could be made the other way
  round when the folder of the second was read first.
- A question a subagent asks names its chat (`ai.localix/chat` in its `_meta`), and a chat opened
  again says which subagents still work in it and what it keeps running. Once the chat's turn had
  ended nothing told a client of a subagent at work, so its question was refused unseen.
- A chat opened again shows its subagents with their steps, task and report. The daemon kept the
  steps alone, with nothing of whose they were.
- Older history says which of its steps are a subagent's (`ai.localix/session`). They read as the
  chat's own.
- A chat opened while its turn runs says that it runs, also when a subagent's state came last.
- When an agent's process ends, its subagents still at work are said to have ended with it.
- A chat whose oldest part was forgotten no longer says its history is complete.
- On macOS a folder has one name for the daemon however a client writes it: a path through
  `/System/Volumes/Data` is answered, and checked against a device's folders and the daemon's own,
  as the ordinary one. A folder the system gives no real path for is said to be missing.
- The daemon's own folder is out of reach of files calls in a folder above it too, for every
  client: opened on the home folder, `.localixd` keeps its name in the list, and nothing in it is
  read, changed, moved, copied or deleted, nor a folder that holds it. Where `.localixd`, or a
  folder above it, is a link to where the folder is kept, files and git calls leave that link as it
  is too. Change `access.toml` and its
  other files in an editor, or with the daemon's own commands.
- A repository that holds the daemon's folder keeps it hidden from git calls however the letters
  of its name are cased, and from the look for a new file a diff makes. On Linux a folder beside it
  whose name differs by case alone is hidden with it.
- A call a device may make in no folder is refused before the folder it names is looked at, and on
  Windows a device limited to folders is refused a network share none of them is on without the
  machine contacting it. Naming the daemon's own folder, such a device is told it may not do that
  (`-32003`), not that the folder is the daemon's.
- A files, git, terminal or session call works in the very folder the device was allowed in. A
  folder replaced by a link to another one while the call waits, for the owner's answer too, is
  refused (`-32602`, "the folder changed") and the call may be sent again.
- Changes a device has waiting go with its access. Revoked, or no longer allowed to write in that
  folder, a device has none of its writes, new folders, moves and copies that still wait there made,
  whatever they wait for, and one still connected is told so (`-32003`). A page closed right after a
  save still has it made.
- A files call works on the very path it checked. A folder replaced by a link in the middle of a
  read, a list, a write, a new folder, a move, a copy or a delete fails the call instead of being
  followed out of the root (macOS and Linux); a link that stays inside the root works as before.
- What is in a repository's `.git` is changed by git alone: a files call that would write there,
  make a folder there, or move or copy something there or to that name is refused as `outside`,
  the opened folder itself counted. So is one that would change a git folder of another name (a
  `.bare` beside a `.git` file) or make a folder one: any folder that holds `objects` and `refs`, or
  `HEAD` and `commondir`. Writes, new folders, moves and copies in one folder are made one at a
  time, so a save there waits for a long copy to end. Reading and deleting are as before, and a terminal or an editor
  on the machine is not concerned.
- Git calls and the file search start no file monitor a repository's config names (`core.fsmonitor`),
  so the status of a very large repository that has one takes longer. A bare repository opened as a
  folder is answered as a folder in no repository.
- A commit shown or attached to a chat holds its message and its changes under the opened folder
  alone, as the other git calls do, when that folder is a part of a larger repository. A hash that
  is not a commit's is refused.
- `session/cancel` stops a turn, or a subagent's work, only for a device with `sessions.cancel` in
  that session's folder and agent, as every other call does. From another device it does nothing,
  and the log says so; where a grant says `ask` for it, that counts as no.
- A device whose role changes to one that may not answer an agent's questions loses the cards open
  on it at once, and an answer it still sends is ignored. The question waits for a device that may;
  one asked for a sign-in the device had started is cancelled.
- The mode new chats start in, which every client of the machine shares (`chat.modes`), is changed
  only by a device that may configure sessions. A viewer's change is refused (`-32003`); every
  other setting is any device's to change, as before.
- A chat started from another device uses the window of the desktop app on this computer, and never
  one the browser extension's device says it serves: that device serves the window of its own chats
  alone.
- A new chat that names an agent by an id no agent can have is refused (`-32602`, "no such
  harness"); the default agent was started in its place, for a device not allowed it too.
- A device whose folders or agents are narrowed while it opens a chat outside them is refused the
  chat (`-32003`) and sent none of it; so is a new chat, a prompt or an option still waiting then,
  though the device was revoked or has left meanwhile. A prompt of a device that only left goes on.
  An agent's question is put only to a device whose folders and agents reach the chat, in a chat
  that moved to another agent too.
- A device that may no longer read a chat, or start one there, is asked nothing more for the tools
  it serves that chat (its window, its browser panel), and a call open on it then is taken back.
- `session/options` of a session there is answers only a device that may read that session, in the
  session's own folder and agent.
- A patch an agent sends over MCP (`apply_patch`) no longer loses a file it moves. When the new file
  could not be written (a folder that takes no file, a full disk, a dropped connection), the old one
  was already deleted; now each text is written to its new place first, and deletes come last. A file
  that takes another one's place is made whole beside it first, as `<name>.after-patch`; the old one
  is kept beside it as `<name>.before-patch` until the patch is done, and put back when its place
  could not be taken. A file someone changed while the patch was applied is not deleted.
- A patch that has begun to change files is finished though its call is cancelled or its client goes
  away: it was cut between two files. Where the client itself is killed, or the connection drops,
  while a file is changing places with another, both stay beside each other, and the next patch that
  does not find the file says which one is there.
- A call an agent makes over MCP to a computer that fell silent while its connection stayed open ends
  within three minutes with "the computer stopped answering", and the next call connects anew. It
  waited for ever, and so did every call after it.
- A patch does not say that nothing was changed when a slow disk may have made the change after all:
  it says that this is not known.
- A patch that stops half way names the files it had already changed and those it had not.
- A command that a signal killed (out of memory, a crash) is told to an agent over MCP as killed, by
  which signal, and no longer as `Exit code: 0`; `jobs wait` says `signalled`, and `jobs monitor`
  goes on checking instead of saying its check passed. In `bash`'s structured result `status` is
  `signalled` and `exit_code` is null.
- On a Windows computer reached over MCP, folders and files are found by the computer's own paths
  (`C:\work`, `src\a.rs`); choosing a folder by its path and applying a patch were refused.
- The terminal view of an MCP client shows a terminal whose program ended as ended after an agent
  reads it, not as live with a field that types into nothing.
- A file an agent moves over MCP (`apply_patch`) keeps who may read it and run it, on macOS and
  Linux: a moved script was no longer executable, and a private file could be read by everyone. It
  does where it takes another file's place, swaps names with one or goes into a folder of its own
  name too (`run.sh` to `run.sh/run.sh` was refused). Where the device may see the two folders but
  none that holds both, the moved file has the ordinary access, or that of the file it replaces, and
  the answer says so.
- `_ai.localix/files/write` and `files/copy` keep a file's group and what it may do: an edited file
  took the group of its folder, and a copy's access was cut by the daemon's umask. Where the system
  does not let the group be kept, the new one and everyone else may do only what both could.
- A failure of the machine reaches an agent over MCP in its own words ("Permission denied", "No space
  left on device"), where it was only `Internal error`; so does why a call's params were refused.
- The Git panel shows the lines of a new file as it does an edited one's, and a branch's total counts
  them. The first 200 new files are read, each of at most 1 MB and 16 MB in all, so a folder full
  of new files stays quick to show; a binary file has none.
- With more than 20,000 chats, the ones written in last are listed after the daemon starts again; the
  oldest were kept in the list and the newest left out.
- Pointed at, a link a program gave its text in a terminal is underlined on every row it wraps over.
- `localixd acp --machine` and `code-mcp` leave no stream open at the relay when the other computer
  does not answer or refuses; each one left counted toward the device's streams.
- A computer that waits to be let in by the account's devices (`admission = "log"`), and whose
  network drops, asks again once it is back however the connection ended. A code or an answer given
  meanwhile was not heard, and it waited until its request ran out.
- `session/options` for a new chat marks the modes in which an agent runs every tool without asking
  (`ai.localix/approvals`), as the chat's own options do, so a client can warn before the chat is
  made.
- The daemon and its commands run where a variable of the environment is not UTF-8, as `PWD` is in a
  folder of such a name on Linux. Every `localixd` command ended there with a panic. The part that
  is not text is passed over, and the log names the variable (`environment.not_text`).
- On Windows a chat continued in its agent's own terminal is read anew when it is opened again. The
  folder the agent keeps its sessions in was never found there, so the chat went on without what was
  said outside.
- Localix CLI is added at its release 0.14.1; `harness add localix-cli` and the clients' list gave
  0.9.0.
- `code-mcp` reads the issuer's signing keys again once those it holds are ten minutes old, so a
  key the issuer withdraws is refused soon after, whether or not the caller that had them read waits
  for the answer. While the issuer does not answer, the keys held stand until they are an hour old.
- An agent's program opened in a terminal is reached by the device that opened it only while its
  role lets it start that agent in that folder. Lowered or narrowed out of it, the device sees no
  more of the terminal and is refused typing into it (`-32003`); the program goes on for the
  person's other devices. An ended terminal, a shell's or a sign-in's included, is refused it the
  same way, and so is a `wait` the device still had open on any of them.
- A terminal whose device may no longer open it, by the time its folder has been looked at, is
  refused (`-32003`) and nothing is started.
- A device's shell, or any capability, put back to `ask` is asked about at the device's next use of
  it. After a "session" or "always" answer it was not until the device connected again.
- A question whether a device may do something is answered only by a device that manages devices as
  it answers. One lowered while the question was on its screen allows nothing there, and the call
  waits for another manager or its time to run out.
- A yes to a question about a device lets nothing through that the device's role has come to deny
  while the question was on the screen: the call is refused (`-32003`), after an "always" too.
- A device that may no longer manage this machine is sent no more lines of the daemon's log it had
  open.
- A program added by `localixd devices add Browser --token` is `browser-2`: `browser` is the
  browser extension on this machine, as `local` is the machine itself. One added so before keeps
  the name until it is revoked and added again.
- A pairing code gives its own profile and no other. A client that pairs with the key it had as a
  device of the account is refused, and pairs with a new key; Localix's own apps already do.
- Changes to this machine's devices made at the same moment, by a client and by `localixd devices`,
  are made one after the other and none is lost: a device revoked stays revoked. A change to a
  device's role asked by a device that was revoked meanwhile, or no longer manages devices, is
  refused (`-32602`).
- A pairing code a device made for another one pairs nobody once that device is revoked, or may
  manage devices no more: the new device is told there is no such code. Codes of
  `localixd devices add` are as before.
- A device that paired and has not started its session yet is let in by its role as it is when it
  starts: revoked meanwhile, it is closed as revoked. One that starts none within 30 seconds is
  closed. Localix's own apps start it at once.
- A device denied the shell, or lowered to a role without one, loses the ports of this machine it
  had open (a site seen on another device) at once, as it loses its shell.
- A device connected through the relay that stops reading is let go after a minute, or once 64 MiB
  wait for it, as a client on this machine already was, and resumes where it was as it comes back.
  The daemon kept everything for it, however much that came to.
- `/v1/local`, on the TCP port and on the network door, takes frames of at most 65 536 bytes, as the
  relay does; it took 32 MiB from a peer that had not proved who it is yet.
- Connections held open on a TCP port or the network door no longer keep the apps on this machine
  waiting for up to ten seconds as they connect: the socket has room of its own.
- A device given access until a day (`devices set --expires`) loses the connections it has open as
  that day ends in UTC. They went on until something else changed. Where the system cannot read the
  files at that moment, or as they change, they are read again, at least once a minute, until it
  can: a revoke written then reaches the connections open too.
- `localixd devices revoke` says of a device of your account that it can come back with a new key
  while it is signed in there, and that signing it out of the account is what keeps it out.
- A machine that says `split` goes on reading the account's trust log, so a device removed on another
  machine is let in no more there either, and `localixd devices remove` and `rename` work on it. The
  warning stays until `localixd devices trust-reset`, and until then no new device is approved there,
  one whose request was already shown included. A log that conflicts with the relay's still stops,
  and is found under a split too.
- A computer that admits by account (the default) and still kept the trust log of an earlier one lets
  that account's devices in no more once it is signed in to another account. Signed in to the same
  account again, it keeps them.
- Removing a device from the account's trust log cancels every enrolment key not used yet, so a
  removed device cannot come back with one. A computer about to join with such a key needs a new one
  (`localixd devices enroll-key`).
- A device removed from the account's trust log and let in again has the role it is given then, and
  none until one is: each computer takes the device's old line out of its `access.toml`. A device
  revoked on a computer stays revoked there.
- A computer answers at most eight requests to join the account in five minutes, until one of them is
  approved; a further one is told the account's devices are busy. This bounds how often anyone in the
  middle may try to meet the six-digit code.
- An agent of the daemon's own list (`localix-cli`) is found on PATH by its command's name alone only
  for the command that list names (`llx`). An entry of its id in the fetched registry that names
  another command is held to the same name rules as every other agent.
- A general program on PATH that runs what its arguments name (an interpreter, a shell, a package
  manager, a launcher) is never taken as an agent of the registry, whatever version its name
  carries, or what a compiler's says it builds for, and an agent found on PATH is not given the registry's variables that make a program load
  code (`NODE_OPTIONS`, `LD_*`, `PATH` and the like). The agents the registry lists today are found
  as before, and what you add yourself is as you give it. The list is
  `crates/registry/data/general.json` and cannot name every such program. On macOS and Windows
  nothing in the system's own folders (`/usr/bin`, `C:\Windows`) is taken as an agent, whatever its
  name.
- `localixd mcp` and `code-mcp` find the computer a call names in your account's list, never by the
  name a computer already connected gives itself. Two computers of one name are told apart by the
  device id, also when one of them is connected. A device id names that computer alone: while it is
  offline a call to it is refused, also when another computer gives that id as its own name.
- A project's instructions, as `workspace(action="use")` gives them, bring in with `@path` only files
  of that project: under the repository's root, or the opened folder where it is in no repository. A
  line that names a file elsewhere (`@~/AGENTS.md`, an absolute path, a link out) stays as written.
- `code-mcp` takes messages of at most 10 MiB from a computer, where it took 32 MiB; a larger one ends
  that connection. It and `localixd mcp` read an answer as the call that asked for it and no other
  way, drop one nobody waits for unread, and refuse one of more than 262 144 values, so the
  memory one answer takes is bounded. A self-hosted `code-mcp` needs memory for a few such messages
  at once.
- `code-mcp` checks a request's `Host`, `Origin` and token on its headers and reads the body only of a
  caller it lets in, within 30 seconds (`408` past that). It read up to 4 MiB of every request first.
- `code-mcp` starts for a public address only with `MCP_SERVER_KEY` set (64 hex characters, `openssl
  rand -hex 32`), and says so. Without it the server made a new key at every start, so a computer took
  it for a new device and a person's `localixd devices revoke` or narrower role for it was lost. Set
  the secret before updating. A computer sees the server once more as a new device after the first
  start with the key: revoke or narrow it again there if you had. On a loopback address the key stays
  optional.

## [0.15.0] - 2026-12-22

### Changed

- The daemon works far less for each update of a turn, and answers sooner while agents work. It
  writes an update once and sends every client that same text, puts what waits for a connection
  into one write, and speaks JSON-RPC to clients and agents itself, where each message went
  through a library's queues and copies before. Figures: `benches/results/`.
- The first words of an answer, and each word of a slow one, reach clients as the agent says
  them; every piece of text waited 12 ms before. Pieces that follow each other faster still go as
  one update.
- A chat the daemon remembers opens at once. Its agent's program stops ten minutes after nobody
  used it, and a chat opened after that waited seconds for the program to start and read the chat
  back. The daemon now shows it from memory, once the agent's file says nothing changed, and the
  program starts behind it; so does a chat opened again after its agent's program ended, or one
  past the eight kept open.
- Any other chat of Claude Code opens sooner too, the first after the daemon started included: its
  adapter reads a chat's history from disk, and the daemon shows it before it has the agent's
  program open the chat. Any agent whose adapter can read a chat so is asked the same way; one that
  starts its own program to read, as Codex's does, opens no sooner.
- A chat opened again is told its agent's options and commands once, in the answer that opens it.
  A page also held every list of them the agent had said since the chat's last turn, and a client
  that came back another way was sent them all.
- A turn's end is told at once however long the turn was: the daemon wrote the whole turn anew
  for its history before it said so.
- A request is answered beside a turn at full speed: what agents and terminals say comes to the
  daemon's core apart from clients' requests, which waited behind hundreds of their messages.
- A slow connection holds nobody else for any time. What it has not read waits for it alone, and
  it is closed (`client.too_slow`) once it took nothing for 10 seconds or is a minute behind;
  before, every client waited up to a second for one full connection, and up to eight for an
  agent's, and a phone on a slow network was closed within that second.
- A page of a chat's history reaches a client on the same Mac in one or two writes. A Unix socket
  holds 8 KiB there unless told otherwise, so a page took dozens, each waiting for the client to
  be scheduled and read; on the TCP port a message no longer waits for the one before it to be
  acknowledged.

### Fixed

- An agent that sends faster than the daemon works is held back to the daemon's speed. What it
  sent was read into memory without a bound.
- A request whose answer cannot be read (neither one result nor one error) fails at once; it
  waited until its deadline, and a prompt, which has none, for good.
- What an agent said last before it ended is no longer lost when the daemon was writing to it at
  that moment.
- A prompt reaches an ACP v1 agent that opens a session only by loading it (`loadSession` without
  `resume`) after its program was started again; it was refused.
- A line that is not JSON is answered with its first 200 characters, not with all of it, and a
  request with a wrong envelope is refused under its own id where that can be read.
- New models show up without restarting the daemon, for every agent. What an agent offers is
  asked again when a client opens its model picker (`_ai.localix/harnesses/refresh`) or shows a
  new chat, and after a sign-in; before, only another version of its adapter did it, so a new
  model, another account or an upgraded `claude` or `codex` stayed unseen. When the models
  changed, every client is told (`_ai.localix/harnesses/changed`).
- An older session or spare no longer brings an agent's old models back into the picker.
- An agent upgraded while it ran is replaced by its new build once no turn works in it; a spare
  session kept the old process for as long as the daemon ran.

### Removed

- The Intel macOS build (`darwin-x64`): a release is for Macs with Apple silicon, as the app is.
  On an Intel Mac `install.sh` says so, and npm has no `@localix-ai/localixd-darwin-x64` from this
  release on.

## [0.14.0] - 2026-12-21

### Added

- A session opens with its history in the answer: `session/resume` with `replayFrom`
  `_ai.localix/page` (`turns`, `bytes`, and `after` a cursor the client holds) is answered with
  `ai.localix/page`, the newest turns (a running turn's updates so far included) or what came
  after the cursor, and the cursor every live update follows. No history update and no
  `replay_complete` is sent, so a client draws a chat once, at its end, and nothing falls between
  the history and the live updates. `_ai.localix/tail` and `_ai.localix/after` stay as they were.

### Changed

- The session list is the sessions the daemon made for its clients: a session an agent has of its
  own (begun in a terminal, another editor or tool), or one kept before the daemon said where it
  came from, is never listed, and no harness's own list is read. The list answers whole at once
  (no `partial`, no `pending`), and an agent that is not signed in no longer holds it up.
  A chat nobody wrote in (opened and left, or refused by an agent that is not signed in)
  stays out of the list after a restart too, as it does while the daemon runs.
- A listed session keeps, across restarts, its own title (its agent's, else its first prompt's
  first line), when it was made and when its last message came (the store's format 13; an older
  file is migrated in place, a copy beside it). The list is ordered by when the person last wrote
  in a session, so a row moves only when a prompt is sent in it, never on an answer, a turn's end
  or a title; `ai.localix/times` on each entry says `promptedAt` and `createdAt`.

- No harness's sessions folder is followed any more. Once the daemon's own work in a session has
  been quiet for three seconds, it finds that session's file by the harness's id under
  `sessionsAt` and keeps its print; before an idle session is used again (opened by a client, or
  prompted), the file is printed again, and one changed outside closes the session in its harness
  and opens it again from the file, its history replayed. A prompt is no longer put to a harness
  that remembers a session its person has since gone on with in the agent's own CLI.
- `ai.localix/turn` no longer says `running` or `unknown` for a session run outside the daemon:
  its source `observation` is no longer sent.

### Removed

- The `turns` key of a harness definition, and the reading of session files' lines it drove: a
  `harnesses.toml` entry that still sets it is refused as one with an unknown key.

## [0.13.0] - 2026-12-20

### Added

- Channels inside every end-to-end stream (`docs/channels.md`, `localix-channels/1`): a stream
  carries many channels, each a conversation with one service of the machine, with credit
  counted in bytes per channel and an interactive channel's data sent before a bulk one's, in
  records of at most 64 KiB. ACP is the `acp` channel; a terminal's screen, a port on the
  machine's loopback and a file's bytes come next as services of their own. The crate
  `localixd-channels` holds it, sans-IO, with vectors the page is held to byte for byte. A device
  of the version before channels is closed `4426 update`.
- A terminal's frames reach a device on a `terminals` channel of their own, beside `acp`, so a
  key's echo no longer waits behind a long answer such as a session's history.
- A device sees a site the person runs on the machine: a `tcp` channel to a port on its loopback
  (`docs/channels.md`, "Ports"), for a device that may run a shell here, read from `access.toml`
  at each open. Bytes pass by credit both ways, a slow device holding back only its own port;
  `REJECT 403`, `400` or `502` says why a port was not opened.
- Remote Streamable HTTP MCP server (`code-mcp`, `localixd-mcp-server`) exposing `localixd`
  computers over HTTPS with Localix Account OAuth 2.1 (RFC 9728 Protected Resource Metadata,
  Bearer and DPoP) and end-to-end `Noise_IK` encryption through the relay.
- Compact 5-tool MCP catalog across both `code-mcp` and `localixd mcp`: `workspace` (`computers`,
  `projects`, `use`, `info`), `bash` (foreground and background commands with automatic background
  handoff on timeout and portable `anyOf` `outputSchema`), `apply_patch` (two-phase atomic
  multi-file `*** Begin Patch` … `*** End Patch` creates, edits, moves and deletes with fuzzy hunk
  matching and CAS locking), `jobs` (`list`, `read`, `wait`, `stop`, `monitor` backed statelessly by
  `localixd`), and — in `--tools full` / `tools = "full"` — interactive PTY `terminal` (`open`,
  `input`, `wait`, `read`, `list`, `close`) plus the app-only `terminal_snapshot` tool.
- MCP Resources (`resources/list`, `resources/templates/list`, `resources/read`) serving the
  `localix://file/{path}` workspace file template (enforced by `access.toml`) and, exclusively in
  `ToolSet::Full`, the `ui://localix/terminal` MCP App view (`io.modelcontextprotocol/ui`,
  `text/html;profile=mcp-app`) linked only to `terminal` (not `bash`).
- Actionable first-time computer setup and Remote Access recovery guidance in `code-mcp`
  instructions and empty/offline responses so any MCP client agent can walk new users through
  installing Localix Code or `localixd` and signing in.

### Changed

- Updated MCP `2026-07-28` compliance in `localixd-mcp` and `code-mcp`: SEP-2549 `ttlMs`/`cacheScope`
  hints on resource lists and reads, SEP-2164 `-32602` (`data.uri`) resource-not-found errors in
  modern mode (keeping `-32002` in legacy mode), RFC 9110 OWS trimming and `Mcp-Name` validation
  for `resources/read`, and loopback `Host` header validation in `code-mcp` against DNS rebinding.

### Fixed

- A client that sends many requests without waiting for the answers no longer stops the
  daemon: the store answers on a lane of its own that the shell always reads, so the shell, its
  mailbox and the store can no longer wait on one another (it stopped after about 1800 such
  requests). Typing and resizes sent to a terminal whose program is busy writing are kept in
  order and sent on, never dropped. A read or a git run whose task fails answers its request with
  the failure instead of leaving it waiting, and a folder that stops answering (a mount gone) is
  answered as missing within the read deadline. A client that is reading is no longer cut while a
  long reply is sent to it. Writing `access.log` no longer holds the daemon for up to half a
  second a line.
- A terminal whose program ended no longer holds one of the 16 places (`[terminals] open`): shells
  that were exited no longer stop a new one from opening. When a new terminal needs the place of an
  ended one, the oldest ended one is let go of and those who hear of it are told
  `_ai.localix/terminals/exited` with `closed: true`, so what the daemon keeps stays bounded.
- With as many terminals running as may run, `_ai.localix/terminals/open` is refused with its own
  code, `-32015` (`TerminalsFull`: `most` and a `reason` that says to close one), instead of
  `-32603` "Internal error".

## [0.12.0] - 2026-12-18

### Added

- `localixd mcp [--machine <machine>] [--project <project>] [--cwd <path>] [--local-only] [--tools <core|full>]`:
  a Model Context Protocol server over stdio (supporting both the stateless `2026-07-28` revision
  and legacy revisions back to `2024-11-05`) that exposes this computer and every other computer of
  the signed-in account end-to-end encrypted through `localixd serve` and the Localix relay. Keeps
  per-computer workspace context (`list_computers`, `list_projects`, `use_workspace` with a git
  summary, directory preview and hierarchical project instructions with `@path` imports,
  `search_files`, `list_directory`, `read_file`, `write_file`, `edit_file`, `shell` and
  `system_info`), plus persistent interactive terminals with `--tools full`, enforced by each
  machine's `access.toml`.

### Changed

- Optimized hot paths, startup latency, memory footprint, and SQLite hygiene across all layers:
  `localixd mcp` reuses cached remote connections before querying the relay, preserves initial
  workspace flags on transient startup errors, and uses LRU eviction; `daemon.log` appends run on a
  dedicated bounded writer thread (flushed before log reads and shutdown) with zero-allocation
  secret redaction; startup/refresh deduplicates `registry.cache.json` reads, `harness_environment`
  builds, executable checks, and no-op `warm` resolutions; harness spawns, PTY foreground `sysinfo`
  scans, and socket PID `fsync` run off the shell/async worker threads; core hot structures gain
  O(log N) deadline disarm, cached UTC sort keys, nested zero-alloc harness session indexes, zero
  redundant multi-MB prompt JSON clones, boxed `Wait` variants, fast-path non-mergeable updates,
  bounded empty stream tombstones, and zero-alloc v2 wire / bridge pass-through; VT/E2E/files/MCP
  bound find hits (with binary-searched viewport lookups), avoid retaining oversized deflate
  capacities, stream `git ls-files`, shell output windows, and `format_lines`, and eliminate
  unnecessary binary/tool-argument clones; and SQLite enforces WAL on disk with `temp_store=MEMORY`
  and a 64 MiB `journal_size_limit`, reads work snapshots in one deferred transaction, propagates
  `foreign_key_check` errors, and delivers store replies through a single FIFO forwarder task.

### Fixed

- Account sign-in and relay token refresh now read live UTC wall time on every tick instead of
  extrapolating from boot `wall_ms + Instant::elapsed()`, preventing `invalid_dpop_proof` failures
  and machines getting stuck offline after system sleep or hibernate; expired tokens refresh
  immediately when the wall clock advances past expiry, relay DPoP refusals are surfaced in
  `auth/status`, and failed sign-in reasons are logged to `daemon.log`.
- Hardened security, FFI soundness, OS/filesystem safety, and cryptographic hygiene across lower
  crates: archive member extraction now prevents case/trailing-dot alias traversal, exponential
  symlink DAG resolution, URL query/fragment misparsing, and Windows drive-letter escapes; regular
  file reads/copies use `O_NOFOLLOW | O_NONBLOCK` (and Windows reparse-point checks) to close
  symlink/FIFO TOCTOU; Windows process/console/ACL/batch helpers fix wait-handle UAF, reject
  newlines/NULs in `.cmd` interpreters, fail closed on job assignment/resume errors, and verify
  owner SID + ACE types; SVG sanitization rejects namespaced elements, SMIL `<set>`/`<animate>`,
  and adjacent `href` bypasses; HTTP downloads enforce total redirect deadlines, RFC 3986 relative
  URL resolution, and RAII cleanup that never removes pre-existing files; VT/terminal wrappers cap
  OSC 52 clipboard and Kitty image buffers, guard FFI slices/arithmetic, signal foreground PTY
  process groups, and disarm Windows jobs cleanly on release; and account/trust/link/config/wire
  layers zeroize OAuth/DPoP secrets on drop, bound RSA JWKS components and `aud` types, cap
  `decode_url` before allocating, reject non-finite `NonNegative` floats, enforce `MAX_STREAMS`
  and `Held` bounds, validate sync log IDs/sequences, and preserve `door` and `own` on config
  round-trips.
- Hardened core state-machine correctness, `S6` deadlines, and `D3` guarantees across `core` and
  `acp1`: access-gate session lookups now fail closed on store errors, never cache nonexistent
  session probes, evict deleted sessions, and cap cached places with an LRU; duplicate
  `idempotencyKey` prompt waiters settle cleanly on every pre-prompt lookup/open/delete/eviction
  failure; harnesses waiting on a stopping predecessor fail queued asks if their launch disappears;
  harness `initialize` (30 s) and non-turn requests (60 s; 10 min for interactive `auth/login`)
  have bounded `S6` deadlines and `session/list` pagination guards against cyclic or runaway
  cursors; v1 `session/close` and `session/delete` cancel pending v1 prompts; and edge races across
  crashed background work, open permissions, elicitation ownership, disconnected file/project
  watches, usage reset slots, and observed file caps are fixed.
- Eliminated runtime deadlocks, event-loop starvation, and broken harness backpressure across the
  ACP/transport/shell layers: `localixd mcp` stdio loop writes immediate errors without
  self-deadlocking on a full output queue, reaps panicking tool tasks via `JoinSet`, and drains
  on exit; ACP client/harness connections enforce RAII transport credits and wake stalled sinks
  immediately on `cut()` (preventing wedged harnesses from growing SDK queues unboundedly and
  fixing quiet-close self-deadlock); the core shell loop hoists one timer and delivers elapsed
  deadlines before `select!` without starvation; relayed WebSocket streams race outbound sends
  against `4403` revocation, decryption failures, shutdown orders, and timeouts; and shutdown
  cleanly drains adapter tasks, terminal groups, and tracked `/v1/local` streams.
- A daemon launched outside a shell (by a browser native messaging host, `launchd`, or an app
  opened from the Dock) now probes the user's interactive login shell once at start (bounded,
  with a plain login-shell fallback) to load both `PATH` (placed ahead of bare system folders) and
  missing environment variables, checks each configured harness's executable so a still-missing
  runtime surfaces explicitly as `missing` instead of silently hiding sessions, and skips usage
  polling for missing harnesses.
- `session/load` and `session/resume` now always answer every caller with harness errors (such as
  `-32002` session not found) even when raced with `session/close` or `session/delete`, enforce a
  30 s inactivity deadline (`OPEN_MS`, extended while replay updates arrive) on stalled harness
  opens, and cancel pending v1 reopen loads cleanly on withdrawal.
- Session listings now sort by parsed UTC timestamp across heterogeneous ISO-8601 precisions and
  offsets (leaving sessions without a timestamp last instead of stamping the current time), keep
  `updatedAt` unchanged on `_ai.localix/session/rename`, watch external session directories for
  built-in adapters (`sessionsAt` in `adapters.json`), and resolve last-activity timestamps from
  session JSONL tails via declarative `turns.activity` paths so non-activity file writes do not
  promote stale sessions.

## [0.11.3] - 2026-12-18

### Changed

- The deprecated Gemini CLI agent is ignored: it is left out of the registry, detection and the
  agents already added, by data (`ignored` in the built-in registry list). Antigravity ranks fourth
  and signs in in a terminal by a pasted code.
- Agents of ACP v1 are told every capability the daemon has (terminal sign-in, elicitation, plans,
  subagents, boolean options, notices, compaction) and its client info.

### Fixed

- An agent added from the registry is upgraded to the registry's version as harnesses warm and at
  `localixd harness add`, checked against its SHA-256 or SHA-512, keeping the previous build so a
  running session never loses it.

## [0.11.2] - 2026-12-17

### Security

- Rejected Windows drive-prefix path traversal in relative/entry paths and enforced containment and
  byte limits on Windows symlink copies with RAII cleanup of partial files.
- Bounded concurrent listener/MCP handshakes with semaphores, 10 s Slowloris timeouts, and accept
  error backoff.
- Hardened SSRF checks (`file://` fail-closed, HTTP-only scheme enforcement, RFC 8215 / 6to4 IPv6
  private ranges) and git commands (`--no-textconv`, `--end-of-options`, case-insensitive env
  filtering).
- Stored DPoP signing keys in zeroized `DeviceKey`, expanded log secret redaction (`dpop`, `psk`,
  `password`, `secret`), and used constant-time comparisons for ticket and device token verification.

### Fixed & Improved

- Eliminated shell/store/watch channel deadlocks, bounded slow harness writes, reaped finished
  `JoinSet` tasks, enforced `MAX_STREAMS` and handshake/close timeouts with priority revocation
  closes, and added SQLite `busy_timeout`, `foreign_keys`, and graceful store flush on shutdown.
- Optimized terminal frame serialization and scroll-move scratch reuse, bounded `vt` frame buffers
  and grapheme cluster handling, zero-alloc natural sorting, cached work transactions, and
  offloaded platform TLS verifier initialization off the async executor.

## [0.11.1] - 2026-12-17

### Fixed

- Remote terminals scroll and type without wasted redraws: `scroll_to` no longer marks a terminal
  for full redraw on no-op or clamped scrolls (including every keystroke at the bottom of the
  screen), input and viewing commands flush only frames that changed instead of marking the
  terminal dirty for every viewer, and moved-row matching runs in linear time without cloning kept
  rows.
- The MCP bridge keeps the local desktop app as the active `window` holder even when a remote
  browser or phone opens the same session, falls back cleanly to the previous live holder when a
  client disconnects, routes `window` calls for remotely started sessions to a connected local
  desktop host when available, and returns a clear window-specific message when no host is open.

## [0.11.0] - 2026-12-17

### Added

- Signed in is connected. A machine admits every device signed in to its own Localix Account
  (`[relay] admission = "account"` in `daemon.toml`, the default): no code, no approval, no trust
  log written or joined at the sign-in. The relay vouches for each end's account; the stream is
  still sealed end to end, to the machine's key the relay lists. A device it lets in this way is
  kept as `acct-<hex>` with the role `owner` and a terminal (or `[defaults] account_profile`), and
  is narrowed or revoked like any other device. `admission = "log"` keeps today's approvals by
  the account's device log; `devices approve`, `requests`, `enroll-key` and `join` say plainly that
  a machine admitting by account has nothing for them to do. Only a stream the relay marks a
  member's (`{"client":"member"}` before its first frame) lets a new device in: a guest with no
  token of the account (`/v1/reach`, `/v1/pair`) and every stream behind a relay that says
  nothing are refused an unknown key as before, so nobody who only knows a machine's device id
  gets in. A device let in so is let in again only on a member's stream while the machine admits
  by account: on any other stream, or by the log, its kept key is refused as an unknown one, so
  signing it out of the account shuts it out. Behind such a relay `link` reads `accountUnsupported` and `localixd remote status`
  says the relay does not connect devices by account yet.
- Remote access, a switch on the machine itself, off until turned on: `localixd remote on`,
  `off` and `status`, and `_ai.localix/remote/set` from a client on this machine (the socket, the
  embedded bridge; a device that came through the relay is refused `-32003`, reason `not-here`).
  Off, a signed-in machine
  holds no link, and the relay is told first (`PUT /v1/machines/self`), so the account's other
  devices still list it, as off. A sign-out takes its row away (`DELETE /v1/machines/self`).
- `_ai.localix/auth/status` and `_ai.localix/auth/changed` say `remote` (`on`, `off`) and `link`
  (`connected`, `connecting`, `offline`, `accountUnsupported`), told again at every change.
- The link's hello says `admission` and `platform` (`macos`, `linux`, `windows`, `android`).
- `localixd serve --detach` starts the daemon in the background as `acp` does and returns once it
  answers on its socket, saying so; with one running already it says which and starts none; one
  that does not start is said with the last lines of its log, exit 1. `install.sh` starts the
  daemon with it and says "running" only when it is.

### Changed

- Upgrading: a computer that was reachable stays reachable, and now admits by account. A machine
  signed in and linked under 0.10 starts this version with remote access on (`remote.json` is
  written once, and said in the log), so it does not drop out of reach before its app, which has
  the switch, is updated. Every device signed in to the account now reaches it; set
  `[relay] admission = "log"` in `daemon.toml` to keep the device log and its approvals. A new
  install, or a machine not signed in at that first start, starts with remote access off.
- `localixd login` ends with one line: whether the account's other devices reach the machine now,
  or that `localixd remote on` lets them. On a machine that admits by account it asks to join
  nothing; by the log it joins as before, then says the same line. `install.sh` says
  `localixd remote status` for a computer signed in already.

- `localixd devices approve <code>` lets the device do everything on this machine, a terminal
  included (the role `owner`, and `terminals.shell` named on the device's own line), where it gave
  `work`. Every device of an account is the person's own, let in by the code they read off it; a
  narrower role is `--profile work` or `--profile viewer`, none is `--no-role`, and neither names
  the terminal.
- `install.sh` run again for the version installed leaves its file and link as they are, so a
  running `serve`, which retires when its file is replaced, keeps running.
- `install.sh` ends, after the sign-in, by saying that remote access is off and that
  `localixd remote on` turns it on; it says nothing about approving devices.
- `_ai.localix/harnesses/refresh` reads the login shell's `PATH` again before it checks (at most
  3 seconds), so an agent installed since the daemon started, into a folder its `PATH` did not
  list, is found and can run, and that folder is followed for later installs.

### Fixed

- A terminal a client closes is told `exited` with `closed: true` and no code: a sign-in the
  person cancelled no longer reads as a program that failed ("Ended with code 129", the hang-up's
  echo). A program that ends of itself still says its code or signal.
- An agent added on a computer without its own program runs: `claude-acp` and `codex-acp` run the
  copy of their agent they carry, unbound, where `claude` or `codex` is not found, and are bound
  to the person's program once it is (`own` in `adapters.json` and in a harness definition).
  Their terminal and terminal sign-in run that copy. Where a harness is still `missing` (Android,
  which gets no copy), its definition names the agent's own install page for a client to link to.
- A token the relay refuses (a 401 at the link's dial or of its list or log, a `4401` close) is
  never sent again: the link waits for a fresh one, which the account asks for at once, and a
  refresh the account server refuses ends the sign-in as `needsLogin` (`refreshRefused`) and stops
  the link. Before, a machine asleep past its token's end dialled with the spent one every 30
  seconds for as long as it ran, saying nothing.
- A sign-in made while a `serve` starts reaches it: `localixd login` that found no `serve` signs in
  with a keeper of its own, and a `serve` that started meanwhile hears `account.json` change and
  takes the sign-in up, where it stayed signed out until it was restarted.
- A machine updated from 0.10, signed in with remote access off (the default), no longer shows
  as offline in the account's list: it tells the relay remote access is off once as `serve`
  starts and once at a sign-in, so its row reads off and the hint says how to turn it on.
- `localixd login` by the log no longer waits out its six minutes when the request to join ends
  before it asks where the machine stands (asked to join too often, say): what `serve` told
  while the command waited for an answer is kept for the wait after it (of the states told so,
  the last), so neither an ended request nor a state newer than the answer is lost.
- A frame from the relay that does not open always closes its stream `4400 e2e_failed`. On a
  busy machine it could close `1000` instead, as a plain goodbye: the core let the connection go
  in the same moment, and which of the two ended the stream was left to chance.

### Removed

- `localixd pair` and its QR code (`localix://pair`): no client reads it. A phone or a browser
  pairs by a code from `localixd devices add`, on the network door or through the relay as
  before.

## [0.10.0] - 2026-12-16

### Added

- Roles given from a client. `_ai.localix/trust/approve` takes `grant` (`profile`, `folders`,
  `harnesses`): the new device's role on this machine, written in the same act once it is in the
  log; the answer names the `device` that joined and, when the role could not be written,
  `grantError` (it joined all the same, with no role). `_ai.localix/devices/set` changes one
  device's `profile`, `shell` (`ask`, `allow`, `deny`), `folders`, `harnesses` and `name`; it never
  changes `local`, never leaves no device but `local` that manages devices, and changes the
  caller's own device out of managing devices only with `self: true`. A change holds on the
  device's open connections at once: a call it may no longer make is refused, a terminal it may
  no longer reach stops showing to it.
- The built-in profile `work`: sessions (read, prompt, approve, cancel, start, configure), the
  folder picker, files (read, write), git and usage, and nothing that administers the machine,
  signs an agent in, runs a local program or opens a shell unasked.
- `_ai.localix/devices/list` lists every device of the account's trust log, one with no role
  here with `profile: null`, and each row's `shell`, `folders`, `harnesses`, `manages` and `here`
  (the caller's own). `_ai.localix/devices/changed` tells the connections that manage devices
  that the list changed. `initialize` says `devices: { roles: true }` in `ai.localix/daemon` to a
  client of protocol 6.
- `localixd devices list` and `devices show` know the account's devices the file does not list.
- `localixd devices approve <code> --profile <name>` gives the new device its role on this machine
  in the same act, as `trust/approve`'s `grant` does.
- `_ai.localix/devices/set` takes `folders: null` and `harnesses: null`: the device reaches every
  folder or harness again (absent leaves them as they are, a list narrows to it).
- Signing a harness in from any device. A harness's definition may say how each terminal sign-in
  method ends (`signIn` in `harnesses.toml`: its `flow`, and variants, each a flow and literal
  arguments or variables, with the least version that takes it) and declare one the harness does
  not list. `harnesses/list` tells each method's `flow` and `flows`; `terminals/open` takes `flow`
  for a sign-in, and with none named runs `browser` for a client on this machine and `device`,
  else `paste`, for one elsewhere; its answer says the `flow` that runs. Built in: GitHub
  Copilot's `copilot-login` by `--device-code` or `--web-flow`, and Codex's `codex login`
  (declared `codex-login`) by `--device-auth`.
- `auth/status` to a v1 harness that does not say `auth.status` is answered `{"state":"unknown"}`
  by the daemon, where it was refused `-32601`.

### Changed

- `localixd devices approve <code>` gives the device that joins the role `work` on this machine
  when it names none, as the page's own dialog offers: a person who types the code the page shows
  lets it work. `--profile <name>` gives another, and `--no-role` none, which is what the bare
  command did. `_ai.localix/trust/approve` is as it was: a client names the grant or none.
- Enrolments follow the relay's kept requests. A machine asking to join says the identical
  request again once its link is back, and ends it only by `cancel user` (its person, or a
  sign-out), since a socket that goes no longer cancels it; it reads the relay's `held` (where
  the request stands and the milliseconds left) and takes that deadline. As an approver it
  answers a request by its `rid` once, however often the relay replays it, declines one it
  cannot take for itself (`busy`, `unavailable`) where it stayed silent, posts the add with the
  request's `rid` (`{"entry","rid"}`), and reads `400 {"error":"enrollment"}` and the
  `trust_conflict` end. `trust/request`'s `ended` gains `busy`, `unavailable`, `approverGone` and
  `trustConflict`; `trust/state` says `joinRetryAt` after a `limited` end.
- A device of the account's trust log has no role on a machine until the machine gives it one:
  `[defaults] account_profile` unset now means none, where it meant `owner`. Such a device
  connects, its grant says `noRole: true`, and every call that needs a capability is refused
  `-32003` with the new reason `no-role`. The first start of this version keeps the owner's grant
  for each device of the log `access.log` saw connect, writing its line once
  (`access.roles-migrated` marks it done).
- The person's shell (`terminals.shell`) is asked of a manager for every device with a role unless
  its lines allow or deny it; before, a listed device got no shell unless it was allowed.
- The last device a client may not revoke or change out of managing devices is the last one but
  `local` allowed `devices.manage`, where it was the last of the `owner` profile.
- Protocol 6 (`devices/list` rows may have `profile: null`); a client of 5 is still served, and is
  not sent a row with no role. Version 0.10.0.
- The SDK works with a daemon of protocol 6 alone (`OLDEST_DAEMON_PROTOCOL`): its clients rely on
  roles.

### Fixed

- A machine no longer lists its own device of the account among its devices
  (`_ai.localix/devices/list`, `localixd devices list`), where it showed with no role, "Not allowed
  yet": it never connects to itself, and `local` stands for the person at it. It gets no grant
  either.
- A revoke through `_ai.localix/devices/revoke` no longer closes the connections of the
  account's other devices. The grants it told the core held only the devices `access.toml`
  lists, so every device of the account's trust log the file does not list lost its connections
  with the revoked one; it now tells what the watch tells, the account's devices included.
- An approval that gives the new device a role (`devices approve --profile`, `trust/approve`'s
  `grant`) answers once the role holds on every connection. The grants were read when the log
  grew, before the role was written, and again only when the file watch saw `access.toml`: a
  work cursor taken between the two was lost (`work/since` answered `reset`).
- A machine asking to join its account no longer goes on showing a code that can never work.
  When the relay forgot its request and took it again as a new one, the machine kept the old
  code; it now ends the request as timed out, and `localixd devices join` asks again with a new
  code. The relay also gives the person the whole five minutes to type the code (it ended the
  request a minute after the other device accepted it) and tells the machine when an approval
  comes too late.

### Security

- A device removed from the account's trust log is let in nowhere, whatever line
  `access.toml` still has for it. Its grant came from that line, so a removed device given a role
  here kept its open sessions until the relay closed its sockets; the machine now cuts them itself.
- A harness's sign-in in a terminal is the connection's that opened it alone. Any device allowed
  `agents.login` could list, attach to, read and type into another's sign-in, its link and code
  included; now no other connection reaches it, and it ends when its connection goes, or when its
  device is refused `agents.login`. The log cuts out an OAuth return's `code=` and `state=` and a
  device flow's `device_code=` and `user_code=`.
- A device given `viewer` (by `devices/set`, `trust/approve`'s `grant` or the command line) has the
  shell denied and a remembered allow cleared, and a shell it opened is closed. A device never
  allows its own shell through `devices/set`: another device that manages devices does, or
  `local`; it may deny it.
- A device of the account revoked on a machine stays revoked. `localixd devices revoke` and
  `_ai.localix/devices/revoke` took its line out of `access.toml`, and a device of the trust log
  the file does not list gets the account's devices' profile (`owner` unless
  `[defaults] account_profile` says another), so its next connection had its rights back; one
  the file did not list could not be revoked at all. Its line now stays, `profile = "revoked"`
  with its name: it gets no grant, its key is refused as revoked, and `devices list` shows it
  `revoked`, until the machine's owner gives it a profile again (`devices set <id> --profile`, or
  `devices allow`, from what the account's devices get unlisted); an ask of it answered "always"
  after the revoke does not. `revoked` is no profile: no invite, `devices set` or
  `[profiles.revoked]` grants it (`docs/devices.md`).
- The address and code of a sign-in under way reach only a device allowed `account.manage`.
  `_ai.localix/auth/status` is free and `_ai.localix/auth/changed` goes to every client, and both
  carried the waiting attempt's `url` and `userCode`, with which any connected device could
  finish the sign-in first and sign the machine in to an account of its choosing. Any other
  device now reads `signingIn` with no `attempt`; who is signed in, the state and the rest are
  told as before (`docs/account.md`).

## [0.9.0] - 2026-12-15

### Added

- Each listed session says where it came from (`ai.localix/origin` on every `session/list` entry
  and the session of `_ai.localix/sessions/changed`): `made`, a client made it through this
  daemon; `found`, the daemon found it in its harness's own list (started elsewhere); `unknown`,
  kept before this release. It is decided when the daemon first gives the session its id and
  never changes: a found session resumed here stays found, and a made one stays made even when a
  list read named it before `session/new` was answered. The store keeps it (format 12, step 12:
  `sessions.origin`; an older `daemon.db` is migrated in place with its copy beside it, and its
  sessions read as `unknown`).

### Changed

- `localixd acp` replaces an older `serve` only when it is idle. Ending one ended its running
  turns and its terminals' programs without a word. `acp` now asks it first (`session/list`'s
  `ai.localix/turn`, `_ai.localix/terminals/list`, one 5-second deadline) and ends it only when
  no turn runs or waits and no terminal's program runs. A `serve` that holds work, or cannot say
  (before protocol 5, or no answer in time), is kept; the client reads its `initialize` answer
  with the new `ai.localix/outdated` (`serveVersion`, `acpVersion`, `idle`: `yes`, `no`,
  `unknown`) and can offer the person a restart (`docs/running.md`).
- Each `mcp/message` relayed for `_ai.localix/browser/call` names its caller in `_meta`
  (`ai.localix/caller`, the calling connection's number), so the machine's browser keeps each
  program's tabs apart: one caller no longer sees, reads or closes the tabs another opened. A new
  `_meta` key, so the version is 0.9.0 (D9); the protocol number stays 5
  (`docs/protocol.md`, "`_ai.localix/browser/serve` and `browser/call`").

### Fixed

- A chat with an agent that takes only `stdio` MCP servers (Localix CLI) starts again; such an
  agent is not given the window's tools. A client's own (`acp`) servers were given to every agent
  as `http` servers of the daemon's MCP bridge, and an agent that advertised no `http` MCP servers
  refused the whole `session/new` ("only stdio MCP servers are supported"). Such an agent is now
  given none of the bridge's servers, the rest of the list as it came, decided as each request
  goes to it, once its `initialize` answer is known, and logged as `mcp.not_given` at `debug`
  (`docs/protocol.md`, "MCP servers a client serves").
- An agent added by a command not found on the machine is told by the name the person gave it,
  in plain words: "<command> is not found on this machine, so <name> cannot start until it is
  installed" (it named the agent's id and said it "reads missing").
- A `session/resume` that names no `acp` server (a client reading a chat's transcript) no longer
  leaves the chat's own tools out when its harness opens the session for it: the harness is
  given the chat's `acp` servers as they were last given, and the client that declared them keeps
  serving them. Before, a read that reopened a chat gave its harness no `window` tool until the
  session was closed there again (`docs/protocol.md`, "MCP servers a client serves").
- `localixd acp` replaces a `serve` older than itself. A `serve` started from another file (an
  older install, an app's own copy) kept the folder after an update, and a client read an older
  daemon than it installed ("speaks no protocol number"). `acp` now holds the answer to the
  client's `initialize`; when it names a lower version, no version or a lower protocol and the
  `serve` is idle (above), `acp` ends it as `localixd stop` does (only the pid its claim wrote, only while it holds the
  socket), starts its own and sends it the same `initialize`, so the client reads the new answer
  alone. A newer `serve`, or one with no pid, is left alone; one replacement per run, logged as
  `serve.older`, `serve.replaced` or `serve.kept` (`docs/running.md`).
- `_ai.localix/harnesses/remove` of an agent the daemon was still learning (its process started
  only to learn what a new session offers, not answered yet) answers a list without it. The
  removal stops that process, and a process stopping no longer keeps a removed agent listed as
  `missing`. Before, it stayed in the list until the daemon restarted.
- A process started only to learn an agent is stopped when its learning ends even if it never
  answered `initialize` (its 120-second deadline passed while it started); before, the daemon's
  own `initialize` counted as a use of it and kept it running.
- The SDK's connections share one turn of the event loop when none is given. In a browser each
  connection made a `MessageChannel` of its own, whose listening port stayed alive as long as the
  page: one port kept for every connection a page opened and closed.

## [0.8.0] - 2026-12-15

### Added

- `install.sh` sets the computer up in the same run: it starts `localixd serve` in the background
  and signs in (the browser's page on a desktop, a code elsewhere, or at once with
  `--enroll-key=`/`LOCALIXD_ENROLL_KEY`); `--no-login` installs alone.
- `_ai.localix/machine/info` says `home`, the person's home folder, to a device that may read
  files there, so a client's folder picker starts there and never at the file system's root.
- `localixd pair`: a phone, or any device outside the account, pairs by one scan. The running
  `serve` holds a one-time invite (profile `full`, ten minutes) and the command draws its QR code
  in the terminal, with the code to type and the link the code holds: the code, the machine's
  Noise key, the network door's addresses, the relay and the machine's name (`docs/link.md`,
  "Pairing a phone").
- The network door, `[listen] door = "<host:port>"`: an address other machines reach that
  takes devices' own end-to-end streams alone (`/v1/local`, every other path `404`), with no
  token on it; each stream's handshake is its admission. `access.log` says `via door`.
- While it holds an invite, the machine says its nameplate on the link (`{"pairing": …}`, again
  when the link comes up) and withdraws it once a pairing takes it (`{"paired": …}`), so a relay
  can route a device with only the code to it (`docs/link.md`, "Pairing from anywhere").
- `_ai.localix/files/read` reads a slice of a file's bytes: with `bytes`, `offset` and `length`
  (1 to 4 MiB) answer that slice alone with the whole file's `size` and `modified`, so a video or a
  sound past 4 MiB is read a slice at a time. A slice answer has no `text` and no `hash` (`hash`
  is now absent there; a whole read still gives it), and the daemon reads only the slice.

- `_ai.localix/terminals/follow` and `unfollow`: a connection hears what every terminal it may
  reach says beyond its screen (title, folder, bell, notice, status, step, foreground, exit),
  attached to none and never a frame, so a window's Event Center and its notices hear a terminal
  that is not on screen. A `commandEnded` step says how long the command ran (`ranMs`).
- `_ai.localix/files/copy` (`files.write`): a file with its bytes and access, a folder with what
  it holds, a link as a link, inside the root and never over something that exists (`exists`)
  nor a folder into itself (`outside`); what a page drags with ⌥ held. The entry is looked at
  whole first: a named pipe, socket or device in it is refused (`not-a-file`), and so is one past
  64 folders deep, 10 000 entries or 1 GiB, before anything is written (S6).
- A page reaches this machine with no relay between (`docs/link.md`, "The same stream on this
  machine"): `GET /v1/local` on a loopback TCP port takes the stream a relay would carry, under
  the relay's subprotocol, with no ticket or token; its `IK` handshake is the whole admission, so
  a page that meant another machine is closed `4400 key_mismatch` and goes through the relay, and
  a key that is no device here `4403 unknown_key`. With no `[listen] tcp`, `serve` listens on
  `127.0.0.1:7787` for this path alone while the relay is on (`[listen] local = false` turns it
  off). `access.log` says such a device came `via local`.
- Where a turn stands, said with how it is known (`ai.localix/turn`): the turn's id, `unknown`
  when the harness lost sight of its work, what a waiting turn waits for (`waitingFor`), why the
  last turn ended (`stopReason`), who says so (`source`: the harness, the daemon, or what was seen
  outside) and whether that is `authoritative` or `inferred`. `_ai.localix/sessions/since` gives
  every turn ended after the cursor (`ended`), not only each session's last state, so a client
  away through two turns learns of both.
- A browser reaches the relay as a device of the account (`docs/link.md`, "A browser"): the
  client `localix-web` may read the machines and the trust log and ask `POST /v1/ticket` for a
  ticket, one socket's, 30 seconds, kept by its hash, tied to its purpose, machine and origin,
  taken once; with it the page opens `/v1/connect/<device>` or enrols on `/v1/enroll`, which
  carries its own enrolment's steps in turn and nothing else. Membership is read after the
  key's proof. The test relay serves it, with its negative cases; the relay's own admission of
  `localixd` is unchanged. An enrolment's 60-second step wait holds only the steps taken without
  a person (`rev` after `acc`, the entry after `done`); a person viewing the requests or typing
  the code has the whole five minutes.
- `initialize` says which machine a client speaks to (`ai.localix/daemon.machine`): its device
  id, the same on the machine and through the relay and across restarts, so a project is named
  across machines by `(machine, projectId)`. Absent while the machine has no device key.
- A turn run outside the daemon, in the agent's own CLI, is seen in its session files by the
  marks its harness's definition gives (`turns` in `harnesses.toml` and the adapter list):
  `running` from the line that begins it to the line that ends it, with its id and why it ended,
  `source: observation`, `confidence: inferred`, and given by `sessions/since` once. The adapter
  list gives marks for the two agents it knows.

- Using the computer from a turn, the daemon's half (`_ai.localix/computer/status`, `begin`,
  `end`, `computer/changed`): one permit for one tool call of a running turn to use one approved
  app, off by default. It needs the new `computer.use` (and `computer.locked` for the locked mode),
  which no built-in grant allows, the owner's and `local`'s included; the machine's own component,
  which this build does not have yet, so the state is `unavailable`; and an agreed computer
  protocol. A permit lives in memory, lasts at most 60 s and ends with its turn, its caller, a
  narrowed grant, a stop or a person's touch, which pauses everything until the machine is
  unlocked by hand. There is no unlock call. A grant from an older daemon without the two new
  capabilities reads them as `deny`.
- The person's work: tasks kept for every client of the machine, each in a project with an id
  of its own (`projectId`, apart from the recent list) and with or without a chat
  (`_ai.localix/work/list`, `get`, `create`, `update`, and `work/changed` to each client that may
  read the project). A change carries an `operationId`, so one sent again is done once and
  answered as the first time, and the revision it read, so a stale one is refused with `-32013`
  and the task as it is now. Changes are written one at a time and no client reads or hears one
  before the store kept it. A client that comes back asks `_ai.localix/work/since` with the
  cursor a list or a `work/changed` gave it and is given each task it missed, as it is now, or a
  reset after a restart, lost history or new grants. A task's chat is checked against the
  session's folder and harness, and shown only to a device that may list that harness; an update
  gives a task a chat (`sessionId`) or takes it off (`detachChat`). `_ai.localix/work/delete`
  deletes a task at its revision (`sessions.delete`), once per operation, its chat and files left
  as they are: told as `work/deleted`, and given by `work/since` in `deleted`. A task links to a
  file under its root, a branch of a repository there (`repoPath`) or a terminal opened there
  (`resources`, at most 32, added and taken off by `work/update`'s `addResources` and
  `removeResources`): a reference only, shown to a device that may read files (`files.read`) or
  reach a shell (`terminals.shell`) there, and kept when another device changes the task.
  `_ai.localix/work/export` gives a project's tasks, or one, whole for a client to save, in pages
  of one state of the work (`reset` when it changed after the first).
  `daemon.db` goes to format 11 (the board: a task's column, place, note, worker, block, result
  and steps, a project's limit); before it, format 10 (a table of links) and format 9 (three
  tables: project ids, tasks and the receipts of a day's changes); an older file is migrated in
  place with a copy kept, its tasks put in `backlog` in the order they were made.
- One board of the work for every client, kept by the daemon: a task has a `column` (`backlog`,
  `todo`, `doing`, `review`, `done`, `discarded`; a new one in `backlog` unless `work/create`
  names another) and an `order` the daemon gives (`work/update`'s `column` and `before`; a move
  takes the middle of the gap and changes no other task while there is room, a column numbered
  again otherwise, each task moved told), a `note`, the `worker` that holds it, why it is
  `blocked`, the `result` handed in, a `comment`, and its last 50 `steps` (who, from which
  device, to which column, what was said). `work/create`, `update` and `delete` take an `actor`
  (a person, the agent or a named worker): a worker changes only its own task or one nobody holds,
  only a person moves a task into `done`, and the agent or a worker is refused past the project's
  limit in `doing`. `_ai.localix/work/limit` sets that limit (1 to 9, 1 until set), `work/list`
  answers it, `work/projectChanged` tells it and `work/since` gives it in `projects`.
- The browser's page at the end of a sign-in is a page of its own: the lab's bird, a heading
  (signed in, declined, did not finish, no longer waiting) and one line of what to do now, on the
  lab's dark page. It is HTML whole in itself, loads nothing and runs no script
  (`default-src 'none'`); it was one line of plain text.
- The account names the person's login (`preferred_username`) and picture: the picture is
  fetched once a run over HTTPS from the address the issuer's profile gives, kept in `account.json`
  only when it is a PNG, JPEG, GIF or WebP of at most 256 KiB, and told to clients as a `data:`
  URL, so no client loads an address on the web. A later profile with the address fetched last
  fetches nothing; a fetch that fails leaves the picture kept.
- The daemon holds the machine's sign-in to a Localix Account (`docs/account.md`):
  `localixd login` in a browser here (a loopback redirect with PKCE), `localixd login --code`
  with a code typed on any device (the device grant, the issuer holding each ask until the person
  approves, never asked on a period), `localixd account` and `localixd logout` (the sign-in
  revoked at the issuer, and forgotten here when it cannot be reached). Clients take part through
  `_ai.localix/auth/status`, `begin`, `cancel`, `signOut` and `_ai.localix/auth/changed`; the
  last three methods need the new capability `account.manage`, which only the `owner` profile
  allows. The account and its refresh token are kept in `account.json` (0600), renewed before the
  access token ends; the issuer is `https://platform.localix.ai` unless `daemon.toml` names
  another (`[account] issuer`). The account's email and name are read at the issuer's UserInfo
  endpoint after the sign-in and after each renewal, its `sub` held to the ID token's; a profile
  that cannot be read keeps the sign-in and shows as the status's `problem`.
- A machine signed in links to the Localix relay (`docs/link.md`, protocol `localix-relay/1`)
  while `serve` runs, and closes the link at a sign-out; `[relay] url` and `enabled` in
  `daemon.toml` name another relay or turn it off. Every connection to the relay carries an access
  token of the sign-in whose audience is the relay (asked by a refresh that names it as its
  `resource`, held in memory) and the machine's proof of its new Ed25519 key, `device.key`,
  signed over the relay's challenge; the machine says its name, host name, version and Noise key
  in its hello. `localixd identity` shows the device id beside the key's fingerprint.
- The account's devices are an append-only trust log the devices sign and the relay only stores
  (`docs/trust.md`, `localix-trust/1`): the first machine to sign in writes its genesis, every
  other asks to join at `localixd login`, shows a six-digit code (`localix-sas/1`, its keys
  committed before the approving side's are known) and is let in when that code is typed on a
  device of the log (`localixd devices requests`, `devices approve <code>`, `devices deny`); a
  machine with no screen joins with a key made on one, used once (`devices enroll-key`, `login
  --enroll-key` or `LOCALIXD_ENROLL_KEY`); a relay that cannot be read is said at `login`, the
  sign-in kept, and `devices join` asks later. `devices remove` and `devices rename` change the log,
  and a removed machine's connections close on every machine at once. The log is kept in
  `trust/log.json` (0600) and only its continuation is taken: a relay that serves it shorter or
  another way stops it as a conflict, and two machines shown two logs find it when they meet
  (`split`); `devices trust-reset` settles either. `localixd devices` shows it with its
  fingerprint. `localixd machines [--json]` lists the machines of the log online, and
  `localixd acp --machine <device>` (the socket's `/acp?machine=<device>`) speaks ACP to one, end
  to end encrypted to the Noise key the log holds; a machine of the log is granted the profile
  `[defaults] account_profile` names in `access.toml`, `owner` unless it names another. Clients
  take part through `_ai.localix/machines/list` and `_ai.localix/trust/*` with the notifications
  `trust/changed` and `trust/request`; changes need `devices.manage`. The link renews its token
  on the relay (`{"auth"}`) and is down with its reason at `4401`, `4410` and `1013`.
- A terminal frame's style says the palette entry its ground was chosen by (`bgIndex`), as it
  does for the text's and the underline's, so a client draws colours 0 to 15 behind text in its
  own theme rather than the daemon's.
- `_ai.localix/files/read` takes `bytes`: the answer then carries the file's bytes as `data`
  (base64) whatever they are, up to 4 MiB, so a client attaches an image through the daemon and
  never reads the disk itself.
- `_ai.localix/git/status` gives the remote's fetch address as `remoteUrl`, any user name and
  password in it left out; `git/patch` and `git/log` take `base`, a branch: the head's commits
  since it, as one patch and as a page, what a chat attaches of a branch.
- Projects, one list for every client of the machine: `_ai.localix/projects/list`, `open`,
  `close`, `pin`, `forget`, and `_ai.localix/projects/changed` to each client at a change. A
  folder opened is recorded by its project's root, the repository above it or the folder itself;
  the pinned come first in the order pinned, the rest by when last opened (at most 100, 32 of them
  pinned), each device seeing only the roots it may read. The list is kept in `daemon.db`, whose
  format is now 8 (an older file is migrated in place, a copy kept beside it).
- A project a client holds open is kept warm: its files are watched and its search listing read
  as it opens and kept, so `files/search` there answers at once and lists it again only after a
  change under it. It cools when no client holds it; the home is never warm.
- The browser's chats' folder is not one of the person's projects: opened, it is answered and
  nothing is recorded, so it never shows in the list the other clients read.
- `files/delete` with `trash: true` moves the entry to the person's trash, where they can put it
  back: Finder's on macOS, the freedesktop.org trash on Linux, the Recycle Bin on Windows (on a
  drive without one the delete is refused and the entry left in place).
- `files/list` says what a link leads to (`target`, so a tree opens a link to a folder as a
  folder) and, when a folder holds more than it lists, how many more (`more`).
- `files/rename` never writes over an entry: the move is one step of the system's that refuses a
  name taken, so a file made under the new name a moment before the move is kept and the move
  refused as `exists`.

- Git for a whole client: `git/apply` stages, unstages or reverts one change block, refused as
  `stale` when the file moved on; `git/uncommit`, `git/branch`, `git/init`, `git/fetch`,
  `git/pull` and `git/push` (none asks a question; a remote that wants an unsaved password fails
  in two minutes); `git/patch` and `git/show` for what a chat attaches; `git/repositories`, the
  repositories under a folder. `status` can count each file's lines (`counts`) and list what git
  ignores (`ignored`), and says the operation in progress, the remote a push goes to and its default branch; `diff` can show
  the whole file (`whole`) and a staged rename (`from`); `stage`, `unstage` and `discard` take
  `all`; `discard` can move untracked files to the trash (`trash`); `commit` can `amend` and stage
  every tracked file first (`all`). A refusal that is git's own failure carries the end of what
  git said (`output`).
- Terminals for agents and for a client that restarts: a `shell` source with a `command` runs
  that line as the system's plain shell does, and a `shell` terminal can be given its whole
  environment, `env` (at most 1024 variables, 1 MiB in all), the terminal's own variables on top.
  Every terminal's program now gets them: `COLORTERM`, `CLICOLOR`, `TERM_PROGRAM` and its version
  besides `TERM`, without `NO_COLOR`, `FORCE_COLOR` and `CLICOLOR_FORCE`, and on macOS a UTF-8
  `LANG` when none is set. `open` takes `restore`, text drawn faint before the program writes;
  `resize` takes a cell's size in pixels (`cellWidth`, `cellHeight`), which the program is told.
  `_ai.localix/terminals/clear` empties a terminal's history; `_ai.localix/terminals/secret` says
  when its program reads a line it does not show, and `list` says it too; `ofProcess` finds the
  terminal a process runs in. `wait` takes `settled`: it ends when the program is done with what
  it was given, and says why (`until`, with `tookMs` for a command that finished).

### Changed

- The person signs in to Localix ID: the issuer is `https://id.localix.ai` unless `daemon.toml`
  names another, and the relay's address is `https://code.localix.ai/relay` (`[relay] url`), Localix Code's.
  `platform.localix.ai` is served no more.
- The Localix Account sign-in proves a key of the daemon's own on every request that makes or
  uses its grant (DPoP, RFC 9449): the device authorization, every token request and UserInfo
  carry a fresh proof, the access token goes to UserInfo as `Authorization: DPoP`, and the tokens
  the issuer answers are bound to the key. The key is Ed25519, made at each sign-in and kept in
  `account.json` (now version 2, `dpopKey`) with the refresh token, so the grant stays bound
  across restarts. An `account.json` of version 1 is refused: sign in again. A refused proof ends
  a sign-in at once with the issuer's reason (`invalid_dpop_proof`).
- The link's conformance and the browser's rig (`web-rig`) run against Localix Code's own relay
  (`../server`), served in the test's process with its trust logs in memory, instead of a relay
  written for the tests; what a case observes or breaks (dials, frames, silence, a restart, a
  lying log) goes through a front before it. The test relay is gone.
- A device of the account asks the machine's owner for a shell instead of being refused: an
  unlisted account device's grant puts `terminals.shell` on its `ask` list, so the app on the
  machine shows the person a question (`_ai.localix/access/ask`).
- An ask answered "always" is kept: the daemon writes the capability onto the device's `allow`
  list in `access.toml` (as `localixd devices allow` does), so the device is not asked again. It
  held for that connection alone before.

- A session written outside the daemon is no longer shown `idle` three seconds after its last
  write: silence ends no turn. With no marks from its harness it shows `unknown`.
- A client that stops reading no longer grows the daemon's memory. At most 32 messages wait
  between a client's connection and its transport, then 256 in its outbox; past that a message
  waits at most 250 ms for room, and a client whose transport took nothing in that time is closed
  (`client.too_slow` in the log); one still reading slowly waits again. Clients that stop
  together share one wait, so the others are held 250 ms once, not once for each. Before,
  everything sent to such a client stayed in memory for as long as its connection was open
  (16.6 MB for 1,000 settings changes in `benches/results/2026-12-12-slow-client.md`). Its turns go
  on, and it resumes from its cursors.
- A revoked device's connection is cut at once: what waited for it is dropped, never written
  after the revocation. Before, it was written in full ahead of the `4403` close.
- Session list catch-up scans only the changes missed by a returning client. Live updates
  skip serialization when no eligible client listens and avoid copying device grants.
- Git calls cover the folder they name and what is under it. A folder inside a repository sees
  only its own changes, by paths from the folder, where before `status` listed the whole
  repository by paths from its top and a `diff` of one of them missed.
- `git/branches` lists the newest branches first.
- `localixd login` says until when it waits as this machine's clock shows it (`Waiting until
  14:05…`), in UTC only when the system names no zone.
- `localixd devices add` says to type its code on the other device, a browser, a phone or another
  machine of yours.
- `git/status` asks git in parts that wait on none of the others (the files, their counts, what
  git ignores, the operation under way, the remote) and runs them side by side, so it takes as
  long as its slowest part: about half the time of a plain status, and less than half of one with
  counts and ignored files.
- On macOS git runs as the developer tools' own git where the `PATH` finds only the system's
  `/usr/bin/git`, a launcher that looks it up again on every run: each git call is about 5 ms
  shorter (`git/log` about a third of its time before), and so is a file search in a repository.
- `git/status` no longer lists a repository inside the folder as an untracked change of it;
  `git/repositories` lists it.
- The registry's agents come in the order to offer them: Localix CLI, Claude Code and Codex first,
  then the best known (GitHub Copilot, Gemini CLI, Cursor, OpenCode, Qwen Code, Cline, Goose,
  Kimi Code, Kilo, Grok), then the rest as the registry lists them. Every client shows one order.
- `docs/protocol.md` says how long a work change's receipt is kept: a device's last 256 changes
  at most, so the oldest can go before its day is out and an operation sent again after it went
  is done anew. A client that lost an answer reads the work again (`work/since`) before it sends
  the change again. The daemon's behaviour is unchanged.
- The relay moved to `https://platform.localix.ai/relay`, the default of `[relay] url`. A relay's
  address may now carry a path: its endpoints are under it (`…/relay/v1/link`), and it is what
  the relay's access token is asked for (`resource`) and what a device's proof is bound to.

### Removed

- The link to a service the person named: `localixd link <code> --service <url>`,
  `LOCALIXD_SERVICE`, `localixd unlink`, the pairing request `POST /daemon/pair`, the
  `localix-machine` report and the files `link.token` and `link.invite`. A `[link]` table in
  `daemon.toml` is refused; the relay links a signed-in machine instead (above).

### Fixed

- `devices allow|ask|deny|set` take a device of the account's trust log that `access.toml` does
  not list yet (a browser signed in to the account): it starts from what it may already do, the
  account's devices' profile and its name in the log. Before, the command said "no device" for
  the very id a refused client showed.

- A session only opened (resumed or loaded) keeps its place in the sessions list: its moment
  moves when a turn begins or ends. Opening one no longer lifts it to the top of every client's
  list: neither the idle state a load reports nor the title the agent says again as the session
  opens counts as a change, and a new title from the agent is told without moving the session.
- A device revoked by `localixd devices revoke` could still open a new stream (through the relay
  or on `/v1/local`) for a moment after the command returned, until the daemon's watch saw the
  change: each stream's handshake now reads access's files anew, so the next connection is
  refused at once (S1).

- The file watch on macOS never looks inside another app's container (`~/Library/Containers`,
  `~/Library/Group Containers`) below a watched root, so a folder like the home folder opened as a
  project no longer makes the system ask whether the app may access data from other apps.
- A client connection the daemon closes while it still owes answers (its own shutdown, a
  revoked device) no longer answers them with `-32603 Internal error` ("request handler dropped
  its responder"): they are let go after the connection ends, so the client sees the connection
  close and a request in flight fails with it.
- The trial session a harness makes in the folder its options are learned in no longer shows up
  in a client's session list now and then, depending on timing: that folder is the daemon's own.
- A harness's first session list is no longer lost when it comes while the daemon stops that
  harness's process after learning its options (or at its idle moment). The list used to fail
  with "localixd is stopping" and show 2 of 100 sessions; it now waits for that process to end
  and starts a new one. Only a daemon that is really ending still refuses so.
- A device narrowed out of a session (its folder or its agent taken out of its grant) no longer
  gets that session's updates and questions: it leaves the sessions its new grant does not cover,
  and their questions are taken back from it. Before, a client already watching kept getting
  them until it left.
- `git/repositories` on the person's home, or a folder that holds it, no longer looks for `.git`
  in every folder below it: the home itself is looked at alone, as a file search lists it. On
  macOS the walk made the system ask for the person's photos, music and other apps' data.
- Plan usage after the person signs a harness in with another account. A word that names every
  window the account has (Claude Code's `unifiedWindows`) is now the harness's whole figure: a
  window it leaves out is dropped, where before the first account's used-up 5-hour window stayed
  beside the new account's weekly one, was shown as the fullest, kept across restarts and, past
  its reset, marked the figure stale for good.
- A harness signed in or out through the daemon (`auth/login`, `auth/logout` answered without an
  error) forgets its plan figure, here and in what is kept for the next start, and watchers are
  told: the old account's numbers are no longer shown under the new one until it says its own.

## [0.7.0] - 2026-12-09

### Added

- A newer localixd serves the clients it has not dropped: a connection speaks the client's own
  protocol number while it is from `OLDEST_CLIENT_PROTOCOL` (5) to the daemon's, and the SDK works
  with a daemon from `OLDEST_DAEMON_PROTOCOL` to its own. Only outside that window is either side
  behind, and the answer's number says which (`docs/protocol.md`, "The extension").
- `scripts/version-check`, part of `scripts/check`: when the contract (the protocol number, its
  schema or ACP's) differs from the last release, the version must be above it, so two contracts
  never share a version and a client can install the daemon of its SDK's version.

- Localix Code for Chrome starts localixd itself, with no port or token: `localixd browsers`
  lets each Chromium browser here run it as a native messaging host (through the one `serve`),
  and `install.sh` runs it. The browser is the device `browser`, a narrower `local` asked for on
  the socket (`?device=browser`): while `access.toml` does not list it, it reaches only its chats'
  folder `~/.localix/chrome`, a folder for each chat, and no shell, git, folder browsing, sign-in,
  local MCP server, update or device management.
- A client may serve an MCP server itself and give it to a chat (ACP's `acp` MCP servers,
  `session.mcp.acp`): the agent is given it as a loopback `http` server of the daemon, whose calls
  go to the client that last declared it as `mcp/message`, and the client's answer comes back. It
  needs no `mcp.local`. While no client serves it (the chat's browser panel closed), a tool call
  reads that the panel is closed and the agent's turn goes on; a client that does not answer in
  120 seconds fails the call (`docs/protocol.md`, "MCP servers a client serves").
- The machine's browser: Localix Code for Chrome serves its MCP server to the whole machine
  (`_ai.localix/browser/serve`, only the device `browser`; the last to say so serves it until it
  closes, then the one before it that is still connected), and a program of the person's here drives it with one MCP request at a time
  (`_ai.localix/browser/call`, only the device `local`: no phone or page, whatever its grant). A
  call reaches the extension as the same `mcp/message` a chat's bridge sends, within the same 120
  seconds and bound; its MCP result is the answer, and an error comes back with its code and
  message. With no browser connected (Chrome closed, or the extension not installed) a call is
  refused at once with `-32012`, `data` `{ "reason": "no_browser" }`. `initialize` says
  `browser: true` in `ai.localix/daemon`; the SDK has both methods (`docs/protocol.md`).
- localixd builds on Windows (from source; no release yet), and its daemon starts, answers ACP and
  opens sessions there: its folder is `%LOCALAPPDATA%\localixd`, owned by an access list that
  names only its owner, the socket is a named pipe no other user or machine may open, a harness's
  processes are a job object that ends with the daemon, a terminal is a pseudo console, and the
  shell is PowerShell. A folder crosses the wire as the system writes it: `C:\…` with an
  upper-case drive and backslashes, or `\\server\share\…`, never the verbatim `\\?\` form, and
  is compared without regard to case (`docs/running.md`). The machine's facts (its name, Windows'
  version, processors and memory) are read from Windows itself, so the link starts with the
  machine's own name; an agent from the registry installs under the daemon's folder there too.
  Agents installed with npm are found on Windows' `PATH` by the names a program has there
  (`PATHEXT`: `claude.cmd`, `codex.cmd`): npm's own `.cmd` shim is run as the Node.js script it
  names, with no command interpreter between, and any other batch file through `cmd.exe` with
  every argument quoted and escaped for it, so an argument is never a command. The harness list
  names such an agent as on Unix, without the extension it runs by (`claude`, not `claude.cmd`),
  and a terminal does not send the title a console gives itself (its program's path, after
  `Administrator: ` when elevated): a client hears a program's own title alone, as on Unix.

### Security

- serde_json 1.0.157, past RUSTSEC-2026-0649 and RUSTSEC-2026-0650 (a raw value read from a map
  unchecked; a crafted input past the nesting limit).

### Changed

- The person at this machine (`local`, the daemon's 0600 socket) may open a shell in a terminal
  while `access.toml` does not list it, as their own app on the same machine expects; a
  `localixd devices` change to an unlisted `local` lists it as the owner with `terminals.shell`
  allowed. Every other device, and the `owner` profile, still needs it named.
- A daemon whose `PATH` holds only the system's folders (started by the system, or by an app
  opened from the Dock) reads the login shell's `PATH` once as it starts, as a detached `serve`
  does, so a `shell` terminal and the harnesses find the person's commands; one with no `SHELL`
  runs the shell a new account gets (`/bin/zsh` on macOS, `/bin/sh` elsewhere) and not `/bin/sh`
  (`docs/running.md`).
- The docs say protocol 5, the number the daemon speaks; they said 6.
- The store's format is 7: `daemon.db` has a table `favorites` for the starred models (format 6)
  and a table `prefs` for the person's settings (format 7). A `daemon.db` of format 5, written by
  localixd 0.1.0 to 0.6.1, or of format 6, is migrated in place on the first
  start, with every session id, title and harness fact kept; a copy of it as it was is kept
  beside it first, `daemon.db.bak-v5-<unix time>` (0600, never deleted by the daemon), and the
  log names it (`store.migrated`, at `warn`). Each step of a migration is all or nothing, and a
  copy that cannot be made stops it with the file untouched. A file written by a newer localixd
  is refused untouched with a message to update localixd (`docs/running.md`, "The store's
  format").
- A new chat from Localix Code starts at once from its second one: a spare session is made with the
  MCP servers the harness's last chat was made with (or, before one, the last chat of any harness),
  not with none, so a client that gives its window's or editor's tools to every chat takes it, also
  in a harness the person moves to. Claude Agent's `session/new` with one MCP
  server went from 1.1-2.0 s to a few milliseconds.
- The source moved into the Localix Code repository, in its folder `localixd/`
  (github.com/localixai/localix-code/tree/main/localixd); `localixai/localixd` is archived. Releases
  are tagged `localixd-v<version>` there and still go to dl.localix.ai, so `install.sh`, npm and
  updates are unchanged. A release up to 0.6.1 is verified against `localixai/localixd`, a later
  one against `localixai/localix-code`.
- The site localixd.localix.ai is gone: the docs are Markdown in `docs/`, read on GitHub
  (github.com/localixai/localix-code/tree/main/localixd/docs), and the old addresses redirect
  there. Every example in them is still checked by the tests.

### Added

- What a terminal's program says beyond its screen reaches every connection that views it, each
  as a notification of its own (`docs/terminals.md`, "What a program says"):
  `_ai.localix/terminals/title` (OSC 0 and 2), `folder` (OSC 7), `bell`, `notice` (a desktop
  note, OSC 9 and 777), `status` (the program's status records, OSC 7501: state, what a blocked
  one needs, progress, its app, title and message; at work is over at the next prompt, done is
  read once the person types or focuses) and `step` (a shell's `prompt`, `commandStarted`,
  `commandEnded` with its `exit`, OSC 133). `clipboard` (OSC 52) goes to the one view whose last
  `focus` was on, and nowhere without one. Every string is plain and bounded (1024 characters,
  256 things per read, 64 status records). `terminals/list` gives each terminal's `title`,
  `folder` and `status`. The SDK has them typed.
- A terminal's selection can be a block: `select` with `action: "block"` starts one at a cell
  (Option and Command held), and `extend` keeps a selection's kind, so a drag after it takes the
  columns between the corners in every row; `copy` answers those columns, a line per row.
- A frame says where its connection's find is (`found`: the current match and how many), on every
  frame while there is one, so the count follows the output without a client asking.
- `linkAt` answers the `stretches` of the rows shown a link covers with its `uri`, so a client
  underlines the whole link.
- Each terminal says which process is in front of it, read from the system a moment after its
  output: `_ai.localix/terminals/foreground` with its `pid`, `argv` and `cwd` to every connection
  that views it, and `foreground` in `list` (`docs/terminals.md`, "The process in front").
- A client reads a terminal without attaching (`docs/terminals.md`, "Reading without viewing"):
  `_ai.localix/terminals/text` (the screen, or the last rows of its history, at most 1 MiB),
  `snapshot` (the whole screen as one full frame) and `wait` (for a text on the screen, the
  shell's next prompt, the end of its next command with its exit status, or the program's end with
  its exit code, at most ten minutes; at most 64 on a terminal at once). Each needs what attaching
  needs, and none moves a viewer's place, selection or find.
- `daemon.toml` sets how many terminals may be open at once and how much history each keeps:
  `[terminals]` `open` (1 to 256, 16 by default), `history_lines` (100 to 1,000,000, 10,000) and
  `history_mib` (1 to 1024, 16), read at the daemon's start (`docs/running.md`).
- A `shell` terminal of zsh or bash marks its prompts, commands, exit statuses and folder by
  itself: the daemon starts it with a start file of its own folder (`shell/`, 0700, files 0600)
  that reads the person's own first, and writes nothing into their home. Other shells start as
  they are.
- A terminal's frame loses nothing a client draws with (`docs/terminals.md`, "Frames"): each row
  has an `id` it keeps while it is the same row, also as it scrolls into the history, and says
  whether it is `wrapped` and which columns are `selected`; a span says when it is one cell of
  several code points (`cluster`); a style says the palette entry of its colours (`fgIndex`,
  `underlineColorIndex`); `colors` carries the whole 256-colour `palette`; the cursor says when it
  stands on a wide character's second column (`wideTail`); the frame says when the program reads
  the mouse (`mouseTaken`), a search's `matches` and `current` one, and how an ended terminal's
  program ended (`ended`, on a full frame). A line's `id` is required, so a client of the SDK
  reads it.
- Each connection viewing a terminal has its own view of it: its place in the history, its
  selection and its find, so one device reading back or selecting moves nothing on another's
  screen. `_ai.localix/terminals/scrollTo` shows a row of the history first (pinned to it as
  output goes on) or the screen again; `select` starts, extends or clears a selection or selects
  a word, a line or everything at a cell; `copy` answers the selected text; `find` looks for a
  text (case folded unless asked) and steps through the matches, which come in that
  connection's frames; `linkAt` answers what a cell links to (OSC 8, or an address or path written
  there). Each needs what attaching needs (`docs/terminals.md`).
- `_ai.localix/terminals/input` takes the mouse (`mouse`: press, release and move of a button at a
  cell, with modifiers), the wheel (`wheel`) and focus (`focus`), encoded as the program asked for
  them, and `optionMeta` on a key for an Option key that is Meta. A frame follows input, a scroll
  and a resize at once, and the program's first output after input (its echo) is drawn without
  waiting for the 16 ms that gather a burst of output.

- The models a person starred are kept by the daemon, one list for every client of the machine:
  `_ai.localix/models/favorites` (the values in the order starred), `_ai.localix/models/favorite`
  (`{ value, on }`: star or unstar, answers the list after it; at most 200, a star past that is
  refused with `-32602`) and `_ai.localix/models/favorites_changed` (the whole list, sent to every
  client that speaks the extension after a change, the one that made it too). Any device may read
  and change it. The SDK has the two methods and the notification typed.
- The person's settings are kept by the daemon, one map of keys to JSON values for every client
  of the machine: `_ai.localix/prefs/get` (every key with its value), `_ai.localix/prefs/set`
  (`{ key, value }`: sets a key, `null` removes it, answers the map after it) and
  `_ai.localix/prefs/changed` (the whole map, sent to every client that speaks the extension after
  a change, the one that made it too). The daemon never reads a value; a key of one product has
  its name as the first segment (`desktop.theme`), a shared one is plain (`chat.enter-sends`). A
  key is dotted segments of `a-z`, `0-9` and `-`, at most 64 bytes; at most 256 keys, each value at
  most 16 KiB of JSON; a bad key, a value past its bound or a new key past the map's is refused
  with `-32602` and nothing kept. Any device may read and change it. The SDK has the two methods
  and the notification typed.
- The daemon about itself, for the machine's owner (`devices.manage`, refused with `-32003` to any
  other device): `_ai.localix/daemon/info` (its version, protocol, pid, start and uptime, program
  and where it came from, home, socket, TCP address, log file, store path, format and bytes, the
  link's state, and whether it can restart itself); `_ai.localix/daemon/restart` (only `serve`
  restarts itself, on Unix in place by running its own program again with the same arguments and
  the same pid; it stops taking prompts, refused with `-32600`, waits up to 30 seconds for the
  turns that run, then goes; elsewhere refused with `-32600` and its reason);
  `_ai.localix/daemon/logs` (the last lines of its log, at most 2000, with the older file when the
  newer has too few, by least level) and `_ai.localix/daemon/logs/follow` with the
  `_ai.localix/daemon/log` notification (each line as it is written, already redacted (S7), pushed
  by the log itself and never read on a period; lines a slow client misses are counted, never
  waited for). The SDK has the four methods and the notification typed.

- `ai.localix/provider` on each model of a harness that groups its own models by provider
  (Localix CLI): the group's id and name and the model's own name, so a client can group the
  daemon's model picker by provider. The name keeps the group in front as before.

- Spare sessions: a new chat starts at once. When a client shows a new chat (`session/options`
  for a new session), the harness it would start in makes a session in that folder ahead of time;
  the client's `session/new` there with no MCP servers takes it with no wait on the agent, and the
  next spare is made. One per harness, never listed; it keeps its harness running.
- What each harness offers is learned in an empty folder of the daemon's (`localixd/learn` in the
  person's cache folder), no longer in their home: an agent looking through its folder read the
  whole home, and the system asked for photos and music on the app's behalf.
- A harness that does not offer `session/options` is learned before any session by a trial
  `session/new` in that folder, closed once answered, so every model menu lists its models
  from the first chat. Launches an earlier daemon kept as offering no options are tried again.

- Terminals (`_ai.localix/terminals/open`, `list`, `attach`, `detach`, `input`, `resize`,
  `scroll`, `close`; notifications `frame` and `exited`): a program the daemon runs in a
  pseudo-terminal of its own, which a client opens and any device that may reach it attaches to,
  types into, scrolls, resizes and closes. It keeps running when every client leaves; the daemon
  keeps its screen and history, so a client attaching later is sent the screen as it is. Three sources: a harness's
  own interactive command (a new `terminal` key of its definition, and an ACP adapter's agent
  command from the registry list; `harnesses/list` says `"terminal": true`), the program of a
  terminal sign-in method (`agents.login`), and the person's shell. At most 16 at once. A
  terminal's program gets `Ctrl-C` and `Ctrl-\` even when the daemon was started with them ignored
  (by `nohup` or a service manager).
- The capability `terminals.shell`, which a shell terminal needs. No profile allows it, the
  owner's neither: `access.toml` allows it by name. Grants now name it (`"terminals.shell":
  "deny"` in every built-in profile), and `localixd devices show` lists it.
- A compatibility test for every value a newer daemon may add: each string enum and tagged union
  a client receives must have the `other` fallback (or a reason, in the schema, to stay closed),
  and a daemon answer carrying `"future-value"` in each of them is read by the Rust types and by
  the SDK's generated decoders. A shape both sent and received cannot hold an enum, so what a
  client sends stays closed.
- A client can cancel a sign-in: `$/cancel_request` naming its own `auth/login` (or any other
  sign-in call passed to a harness) sends the harness `$/cancel_request` for it, answers the call
  `-32800` at once, and drops whatever the harness answers later.
- A harness can withdraw a question of its own: its `$/cancel_request` for a permission, form or
  link (a sign-in's link when the sign-in is cancelled) reaches every client it was put to as
  `$/cancel_request` under that client's id of the question; the harness is answered `-32800`
  and a client's late answer is dropped.

### Changed

- File search (`@` in a chat) no longer walks below the person's home when a chat's folder is
  the home or a folder that holds it: it lists that folder's own files and says the list was
  cut. A home is no project, and walking it made the system ask for the person's photos, music
  and other apps' data. A project anywhere inside the home is searched whole as before. The
  home is the one the system names (`std::env::home_dir`), read once at start.

- Terminals show a screen the daemon keeps (protocol 5, as below). A client is sent
  `_ai.localix/terminals/frame` instead of `terminals/output`: rows of styled text (spans, a
  table of styles, colours as `#rrggbb`), the cursor, where the rows are in the history and
  whether a full-screen program's screen is up; the whole screen after `open` or `attach`, then
  only the rows that changed. `terminals/input` takes `events` (`text`, `paste`, and `key` by its
  W3C `code` with its `text` and `mods`), which the daemon encodes as the program asked, instead of
  base64 bytes. `attach` takes no `cursor` and answers `{}`; a listed terminal has no `cursor`.
  The new `terminals/scroll` moves the rows shown through the kept history. A `terminal` sign-in
  method no longer carries the program's `command`, `args` and `env`: a client runs it by opening
  `terminals/open` with source `signIn`, from this machine or over the link, with no `cwd`
  needed: it runs in its harness's home. In the SDK and in
  Rust, `TerminalSignIn`, `TerminalVariable` and `TerminalsOutputNotification` are gone.
- The extension's protocol is 5. Every string enum and tagged union a client receives is open,
  in ACP's own form: a harness state, a capability, a decision, a file, match or git state, a
  usage state, a refusal's reason, a sessions change's op, a gap's reason, a turn's state, a
  terminal's source. A value a client does not know is read and kept, and handled as the schema
  says, so a new value no longer breaks a released client (SDK 0.6.1 refused the whole
  `initialize` answer for `terminals.shell`). What a client sends stays closed: an unknown value
  in request params is `-32602`, the reason naming the field. A client of protocol 4 is told to
  update. In the SDK these fields widen to `… | string` and a listed terminal's source is
  `TerminalEntrySource`; in Rust they are `Open<T>` (`OpenKind<T>` for the source).

### Fixed

- Security: an agent's build from the registry could write outside its folder on Windows, where
  the system's `tar` wrote a file through a link the archive held before the unpacked tree was
  checked. The daemon now reads and unpacks a build's archive itself (tar, gzip, bzip2, zip):
  every member's name, kind and link target is checked from the archive's listing before any is
  written, a hard link, a device, an absolute or `..` name, a link leading out (through the
  archive's other links too) and a member under a link are refused, and nothing is written
  through a link, on every system. A zip build installs where there is no `unzip` (Windows).
- `_ai.localix/terminals/scroll` moved the view the wrong way: a negative `by` went toward newer
  rows, not older ones as the docs say. It now goes toward older ones, and moves only the view of
  the connection that asked; a connection that does not view the terminal is refused (`-32602`).
- A daemon updated in place fetches the registry again at its first check instead of keeping the
  one an older daemon kept for up to an hour, so its built-in agents (an icon added to one, a new
  one) show at once. An agent added before the registry had an icon for it takes the icon at the
  next fetch.
- A sign-in method whose `_meta["terminal-auth"]` names the harness's own login program (GitHub
  Copilot's `copilot login`) is listed to clients as a terminal method again; the boundary used to
  cut that key before the daemon read it.
- A harness that says protocol 2 at `initialize` but answers in protocol 1's form (Antigravity)
  starts instead of failing to initialize.
- Harnesses see `BROWSER`, so a sign-in that opens a browser page (Codex, Factory Droid, Localix
  CLI) opens the one the machine names.
- An npm harness's `optionalDependencies` are installed with it, so a package that ships its
  program per platform that way (Factory Droid) gets the one for the machine.
- A client's `$/cancel_request` was ignored, so a browser sign-in it gave up on held its Sign In
  until the harness's own deadline (ten minutes in Localix CLI). A client that disconnects in the
  middle of a sign-in now cancels it at the harness too, instead of leaving the harness waiting.
- A program whose output went past its limit (an archive's listing, a harness's usage answer) is
  stopped while its output is still open, so it reads as stopped; it used to find its output
  closed first, end by itself, and read as having ended well.
- The harness list names a missing harness's command by its name alone on Windows too, never the
  folders of its path (which name the person's home).

## [0.6.1] - 2026-12-05

### Fixed

- A harness that lists its sign-in methods without a `type` (each written as ACP's first version
  wrote an agent method) can be signed in: such a method is read as the agent kind, its `id` as
  its `methodId`, where before every one was left out and clients were told it names no way to
  sign in.

## [0.6.0] - 2026-12-05

### Added

- `_ai.localix/files/write` writes any file, not only text: its params take `data`, the file's
  bytes in base64 (standard alphabet, padded), in place of `text`. Exactly one of the two is
  given; both, neither or `data` that is not base64 is refused with `-32602` saying why. `data`
  is at most 32 MiB of base64, a file of 24 MiB, what a client's 32 MiB message can carry.
  Everything else is as for text: `base` and `-32010`, the atomic replace, `files.write`, and the
  answer's `hash` is the one `files/read` gives. A phone can now attach a PDF, an archive or a
  large image by writing it onto the machine and giving the agent its path. The SDK's
  `FilesWriteParams` is `text` or `data`.

- `serve` flags for where it listens, each over its key in `daemon.toml`'s `[listen]`, which goes
  over the default: `--listen <host:port>` (over `tcp`), `--allow <list>` (over the new `allow`:
  addresses and blocks such as `192.168.1.0/24`, comma separated), `--origin <list>` (added to
  `allowed_origins`) and `--insecure` (over the new `insecure`). A TCP connection from an address
  the allow list does not name is closed before its request is read, and said in the log with its
  address; this machine is always let in. The start's log line `tcp.listening` says what is
  listened on and where each value came from (flag, `daemon.toml`, default).

- Every agent signs in by ACP's own means, the same from any client. The daemon tells each harness
  at `initialize` that its client runs terminal sign-ins (`auth.terminal`, and v1's marker beside
  it for a v1 harness), so an agent that signs in in a terminal (Claude Code's adapter) lists its
  methods; each `terminal` method in `_ai.localix/harnesses/list` carries `terminal`, what to run
  on the daemon's machine (`command`, `args`, `env`: the harness's program, the method's
  arguments, the variables its definition sets), told only to a device with `agents.login` on
  that harness. A harness's `elicitation/create` tied to a request (`requestId`) rather than a
  session, such as a link to open and a code to type during `auth/login`, now goes to the one
  client the request was made for, under that client's own id of its call, and the answer comes
  back; its `elicitation/complete` goes to that client too. Before, it was refused with `-32602`,
  so an agent with no browser could not hand a person its sign-in link.

### Changed

- `[listen] tcp` takes any IP address (`0.0.0.0`, `[::]`, a LAN address) or `localhost`; a host
  name to resolve is refused, and so is a `127.` text that is no address (`127.999.0.1`). A port
  other machines reach is refused at start (protected mode) unless both an allow list and
  `--insecure` or `insecure = true` are given, and the refusal says which to add: a device's token
  crosses such a port in plain `ws://` until the password login that encrypts the connection
  comes. A loopback port works as before.

## [0.5.1] - 2026-12-05

### Added

- Android, in Termux or in a Linux distribution under proot. `npm i -g localixd` installs there
  and runs the Linux executable (the Linux platform packages list `android` in `os`, and the
  launcher takes Node's `android` for Linux). `install.sh` installs as root there, where proot's
  root is only the app's own user; elsewhere it still refuses root.

- Localix CLI (`localix-cli`, the command `llx`) in the registry the daemon reads, until the ACP
  registry lists it: `localixd harness add localix-cli` and `_ai.localix/harnesses/add` install
  its release build checked against its SHA-256, as for any registry agent, and an `llx` already
  on PATH is found as it (its short name is taken for the daemon's own entries alone). The
  registry's own entry replaces it once the registry has one.

### Changed

- An adapter runs the agent the person installed and signed in to, on every system: `claude-acp`
  is given `CLAUDE_CODE_EXECUTABLE` (the path of `claude` on PATH) and `codex-acp` `CODEX_PATH`
  (of `codex`), unless the person's `harnesses.toml` binds its own. Before, each ran its own copy
  of the agent, which npm does not install on Android, so there Claude's adapter answered every
  new session `-32603 Internal error`. Without the agent on PATH the adapter now reads `missing`.

### Fixed

- `localixd harness remove <id>` takes out an agent a client added by its command: the whole entry
  of `harnesses.toml`, with the person's comments and other entries kept, as `harnesses/remove`
  does (one path for both). Before, it answered "was not added" for such an agent and left the
  file as it was; an `extends` or `disabled` entry is refused as it is over ACP.

## [0.5.0] - 2026-12-04

### Added

- A client adds any ACP agent by its command, even one the registry does not list:
  `_ai.localix/harnesses/add` takes an optional `command` (`name`, `argv`, `env`), with `id` the
  new harness's. The daemon writes it into `harnesses.toml` as a whole entry, after the person's
  other entries and with every comment kept, its command as the one it `requires`, so one not on
  PATH reads `missing` (and `notes` says so). An id another source or entry gives is refused
  (`-32602`); `force` replaces only a whole entry of `harnesses.toml`. `harnesses/remove` takes
  such an entry out of the file again; an `extends` or `disabled` entry is refused.
- `removable` in a harness's detail (`harnesses/list`, `refresh`, `changed`, the answers of
  `add` and `remove`): `true` for one `harnesses/remove` takes away (added from the registry, or
  a whole entry of `harnesses.toml`), absent otherwise.

## [0.4.0] - 2026-12-04

### Added

- Usage out of the box: the adapters of Claude Code and Codex have their `limits` built in
  (`crates/registry/data/adapters.json`), and Claude Code's adapter its `subagents`, given to the
  installed or found harness of that id when its definition has none; `harnesses.toml` still
  changes or replaces them.
- `limits` reads a word that holds many windows keyed by name: `each` (a path to that object)
  instead of `window`. Current Claude Code sends each window's percent only inside
  `unifiedWindows`, which the one-window form never read, so its Usage stayed empty.
- `limits.ask`: a harness's own program asked over stdio for its usage (a literal argv, JSON-RPC
  calls as data, the last answer's `result` read by the same paths), for an adapter that passes
  no figures on. Codex is asked with `codex app-server`'s `account/rateLimits/read`. A program
  runs only on `usage/refresh`, or on `usage/list` and `usage/watch` when the figure is missing,
  past a reset or older than five minutes, one at a time per harness, with the base environment,
  in its own process group, bounded and within 20 seconds; watchers hear the answer.
- Each harness's last plan windows are kept in `daemon.db` and listed at once after a restart,
  with their age (`checkedAt`, `ageMs`), `stale` past a reset.

## [0.3.0] - 2026-12-03

### Added

- Clients manage the harnesses: `_ai.localix/harnesses/available` lists the ACP registry's
  agents with how each would be installed here and whether it is added, `harnesses/add` installs
  one as `localixd harness add` does (its step told to every client as `harnesses/preparing`,
  kind `install`) and `harnesses/remove` takes one away; each needs `daemon.update`, and one
  change runs at a time between the checks. A harness a client removed leaves the list once none
  of its processes runs; one gone by itself still reads `missing`.
- A harness signs in through the daemon: its `authMethods` from its own `initialize` are in its
  detail, and ACP's `auth/login`, `auth/logout`, `auth/status` and `providers/*` are passed to the
  harness a client names in `_meta["ai.localix/harness"]` (else the default), with `agents.login`
  on that harness; its `auth/status_update` reaches every client whose device may sign it in. The
  daemon reads no credential and keeps nothing of what crosses.
- `localixd harness add` shows what it is doing in a terminal: each step with a spinner while it
  runs and the time it took once done, and a download's bar with its size and speed. Installing
  an adapter's npm dependencies can take half a minute; it no longer looks like a hang. Nothing
  is drawn when stderr is not a terminal, and `NO_COLOR` turns the colours off.

### Fixed

- An agent found already installed gets its icon. The icons of found agents were never fetched,
  so only one added with `localixd harness add` had one; now the icons still missing are fetched
  after each fetch of the registry and kept with it, and clients get them with the harness list.

## [0.2.1] - 2026-12-02

### Added

- `--help` ends with a line about who makes it and where to buy us a coffee.

### Fixed

- A question a subagent asked in its own session (permission to run a command, a form) was
  answered as cancelled at once, so the subagent's tool failed whenever the agent asks first. It
  now goes to the watchers of the session that started the subagent, under the subagent's
  session id, and waits for their answer.
- A subagent started by a subagent was not followed: its updates reached nobody.
- A `session_message` between a session and its subagent (the subagent's task and its report)
  named the session by the agent's own id, which no client knows; it now names it by the
  session id the client was given.

## [0.2.0] - 2026-12-01

### Added

- `@localix-ai/localixd-sdk` (`sdk/`), the daemon's client for TypeScript, at the daemon's
  version. Its types, method tables and decoders are generated from the two schemas the daemon is
  held to, ACP v2's and `ai.localix.schema.json`, so a client keeps no copy of the contract, and
  every message that arrives is checked against them before code sees it. `connect` sends
  `initialize` with the extension advertised and checks the answer: `localix` holds the
  `_ai.localix/*` methods, or is `null` for an ACP agent without the extension, and a daemon on
  another extension number is refused with both numbers named (`ConnectError`). `readMeta` reads
  an `ai.localix/*` key by the type that carries it, and `isKnown<Name>` narrows an open union to
  the variants the SDK knows. What the daemon sends reaches code in the order it was sent, so a
  `session/new` answer is handled before that session's first update. The core does no I/O and
  takes the host's transport, which it never closes; `checkInitialize` is the handshake's check
  on its own. For Node there are two transports: `localixd acp` on stdio (stopped in steps with
  `close({ killAfterMs })`, or left running with `detach()`) and the `serve` socket. It is on npm
  from this version, published with each release at the daemon's version.
- A subagent's own work reaches the clients. When an agent starts a subagent in a session of its
  own (`subagent_update`), the daemon follows that session and passes its updates (its tool
  calls, its text, its messages) to everyone watching the session that started it, under the
  subagent's session id, so a client can show each step as it happens. The subagent's turn never
  ends the parent's, and its model and options stay out of the parent's picker. At most 1024
  subagents are followed at once. A client watching that session can stop a subagent's work
  with `session/cancel` on the subagent's session id, when the subagent offers `cancel`; the
  session that started it goes on.
- A v1 client can show a command's output. One that puts `"ai.localix/terminals": {}` in its
  `clientCapabilities._meta` keeps a tool call's `terminal` item and gets each `terminal_update`
  and `terminal_output_chunk` unchanged as the notification `_ai.localix/session/terminal`
  (`sessionId`, `update`, the update's `_meta`). v1 has no update kind for them, so a client
  without the marker gets neither, as before.
- A v1 client can show what still runs in a session after its turn. One that puts
  `"ai.localix/state": {}` in its `clientCapabilities._meta` gets each `state_update` of the
  session, and of a subagent's own session when it took `subagents`, as the notification
  `_ai.localix/session/state` (`sessionId`, `state`, `stopReason`, `background` with its items
  as the agent sent them: a background command, a watcher or workflow, a subagent; the update's
  `_meta`). Its prompt is answered at `idle` as before, and a client without the marker hears
  nothing more than before.

### Changed

- `ai.localix.schema.json` has the form of ACP's own schema, so a generator reads both files the
  same way. `x-methods` lists each method under the side that handles it (`agent`: what a client
  calls; `client`: what the daemon sends), each method's shapes name it back (`x-side`,
  `x-method`), and each `_meta` key lists the types that carry it (`in` in `x-meta`). The session
  of `_ai.localix/sessions/changed` is a named shape, `SessionEntry`. Nothing on the wire changed.
- A new session enters the session list at its first turn, not when it is made. Until then it is
  not in `session/list`, not told in `_ai.localix/sessions/changed` and not given by
  `_ai.localix/sessions/since`; the client that made it uses it as before. When its first turn
  begins, every client that may list it hears `created`. A session made and left with no prompt
  (a chat tab opened and closed) no longer fills the list with empty, untitled chats, and one
  deleted before any turn is never told.
- Every folder the daemon follows (its own, each `PATH` folder, each harness's sessions, each
  root a client watches) is watched by one machine watcher, one `FSEvents` stream on macOS,
  where it was one watcher and one thread each, and each of those threads woke twice a second.
  At rest on macOS the daemon now spends 20 ms of CPU a minute in the bench, within its budget of
  60 (`benches/results/2026-12-01T1525-localixd.md`), where it was over it. A folder under one
  already watched is covered by it, so the machine never holds two watches of one tree. When
  events come faster than the daemon takes them, each listener is told everything may have
  changed, as the system says it when its own queue fills.

### Security

- snow 0.10.3 for the end-to-end link's Noise handshakes (RUSTSEC-2026-0626: a handshake's error
  rollback left its cipher state changed, so tampered input could end the handshake and, in a
  protocol that retried, disclose a sealed public key). The link's own cryptography moves to the
  RustCrypto line snow 0.10.3 links (aes-gcm 0.11, sha2 0.11, hkdf and pbkdf2 0.13,
  curve25519-dalek 5), so the daemon still holds one copy of each; the recorded Noise and frame
  vectors are unchanged byte for byte.

### Fixed

- Text of two sessions sent within the same moment is no longer merged into one update.
- A daemon at rest stays at rest when a folder of its `PATH` does not exist (macOS's own `PATH`
  names some). Each attempt to follow such a folder again used to check every harness anew, at
  1, 2, 4 seconds and on up to every minute, with a `_ai.localix/harnesses/preparing` report to
  every client each time; now the folder is checked once when it is found missing and again
  when it appears.

## [0.1.2] - 2026-11-30

### Added

- Every agent's models are in the model select from the first chat. After each check of the
  harnesses the daemon starts each agent it has not learned at its version, two at a time, and
  asks it once, in the person's home, what a new session would offer (`session/options`: models,
  modes, reasoning, switches and slash commands), keeping the answer with that version in
  `daemon.db`; a process started only for this is stopped as soon as it answers. A session with no
  turn yet hears its select again (`config_option_update`) as each answer comes. An agent without
  `session.options` is learned at its first session, as before, and is not started again for this
  until its version or command changes. `daemon.toml`'s `[harnesses] learn = false` turns it off.
- The daemon makes the agents ready by itself. Each check of the harnesses installs the ACP
  adapter of each agent on PATH that has none yet (`claude-acp` for `claude`, `codex-acp` for
  `codex`, `amp-acp` for `amp`) with `npm install -g` at the registry's version, and upgrades one
  whose npm package is behind it; into `~/.localixd/npm` when npm's global folder cannot be
  written. Without npm it downloads the newest long-term-support Node.js, checked against its
  `SHASUMS256.txt`, into `~/.localixd/node`. `[harnesses] adapters = false` in `daemon.toml`
  turns this off.
- `_ai.localix/harnesses/preparing` tells clients each step of that as it moves (the registry's
  first fetch, Node.js, each adapter: waiting, running, done or failed with why), and
  `harnesses/list` answers where it stands as `preparing`, so a client can show its progress.
- An agent installed while a client listens is found without a refresh: the daemon follows the
  folders of its PATH as it does the install folders, and checks the machine when the first
  client starts listening.

### Fixed

- A fresh `~/.localixd` found no agent at all, not even one on PATH, until something asked for
  the registry: a check of the harnesses now fetches the registry when none is kept, and when the
  kept one is over an hour old, never on a timer.
- Detection looks in the daemon's folder too, but for the builds `harness add` unpacked
  (`~/.localixd/agents`).
- A harness whose command prints no version lost the version its `initialize` said, and was told
  changed, at every check of the machine; it keeps it while it is started the same way.
- A check of the harnesses runs a command's version probe again only when its file changed.

### Changed

- The documentation is on the site, https://localixd.localix.ai/docs, with a menu and search;
  its pages moved from `docs/` to `site/content/docs/` and every example in them is still checked
  against the schemas. `docs/development.md` stays in the repository.

## [0.1.1] - 2026-11-30

### Added

- One shared daemon per folder. `localixd acp` starts `localixd serve` in the background when
  none runs (detached from the editor, its log in `~/.localixd/daemon.log`) and bridges to it, so
  every editor window and script shares the same sessions and agent processes, and closing a
  window no longer ends a turn running in it. When it cannot start one within 20 seconds it
  serves on its own as before, and says why in its log. Two `acp` started at once start one
  `serve`.
- `localixd stop` ends the folder's `serve`; with none running it says so and exits 0.
- A `serve` started by `acp` adds the login shell's `PATH` folders to its own, so it finds the
  agents' commands when an editor started from the Dock has a short `PATH`.
- A `serve` whose program is replaced (`install.sh`, npm) retires once no turn is in flight, and
  the next `acp` starts the new version.
- `acp` exits 0 when the `serve` it bridged to ended on purpose (an update, `localixd stop`) and
  1 when it failed or was killed, so a client knows whether to start it again at once.
- `session/options` for a new chat starts its agent's process when none runs, after answering, so
  the `session/new` that follows does not wait for the agent to start. Asked of an agent already
  running, it keeps that process ten more idle minutes.
- `[harnesses] idle_minutes` in `daemon.toml` (1 to 10080, default 10): how long an agent's
  process nobody uses keeps running before it is stopped. `serve` refuses a broken `daemon.toml`
  as before; `acp --embedded`, and `acp` serving on its own when `serve` cannot start, now read
  the file too, and on one they cannot read they log a warning (`daemon_toml.ignored`, naming the
  file and the error) and go on with the defaults.

### Changed

- A `localixd serve` started while one runs says `localixd: already running on <socket> (pid
  <n>)` and exits 0 instead of failing; a `serve` says `localixd: serving on <socket> (pid <n>)`
  on stdout once it listens. The `serve` that holds the folder writes its pid to `daemon.pid`
  (0600).

- `session/options` answers `availableCommands` before any session exists, so a client can offer
  a harness's slash commands in a new chat. The daemon learns them from what each harness offers
  in its sessions, per folder with the harness's latest for a folder it has not seen, and keeps
  them with the harness's options across restarts. Before, only a harness that answers
  `session/options` itself gave them.

- localixd on npm: `npx localixd` runs it and `npm i -g localixd` installs it. The package
  `localixd` is a Node launcher, and the platform packages `@localix-ai/localixd-<os>-<arch>`
  hold each release's signed executable for macOS and Linux on arm64 and x64. No install script
  runs.

## [0.1.0] - 2026-11-29

The first release. localixd runs on a person's machine and puts their coding agents behind one
ACP endpoint, for an editor on the same machine or, through a service they link it to, a phone or
a browser anywhere.

### Added

- `localixd serve` runs the daemon in the foreground on a Unix socket and, when `daemon.toml`
  opens one, a loopback TCP port, both ACP over WebSocket. `localixd acp` speaks ACP on stdin and
  stdout: through a running `serve`, so an editor and a script share its sessions, or on its own
  with `--embedded` or when no `serve` runs.
- ACP v2 and v1, one version per connection, toward clients and harnesses alike. A client asking
  for 1 is answered 1, one asking for 2 or more is answered 2, and one asking for 0 is refused
  with `-32022`. The daemon asks each harness for 2 and drives one that answers 1 through a
  translator. What v1 cannot carry is answered `-32601` or `-32602`, or left out and logged
  (`docs/versions.md`).
- Harnesses are the person's own; the daemon has none built in. `localixd harness add <id>` adds
  any agent of the ACP registry (Claude Code is `claude-acp`, Codex `codex-acp`), a registry agent
  already on PATH is found with no download, and any other ACP agent is an entry of
  `harnesses.toml`, which can also change (`extends`) or hide (`disabled`) a harness the person
  has. `harness available`, `harness check`, `harness remove` and `harnesses` go with it. A
  harness starts when a session needs it, is restarted after a crash and is stopped when idle.
- Sessions of every harness, each under one id of the daemon's. `session/list` answers from the
  daemon's memory, newest first, and names the harnesses still being read as pending; a client
  follows changes with `_ai.localix/sessions/changed` and catches up after a reconnect with
  `_ai.localix/sessions/since`. `session/resume` replays the whole history, the newest turns, or
  what came after a cursor. `_ai.localix/session/rename` keeps the person's title over the
  harness's. `session/options` says what a new session would start with.
- One model select that groups every harness's models. Until a session's first turn, choosing a
  model of another harness moves the session there under the same id, so a plain ACP client picks
  a harness by its model. A value the select does not offer is refused with `-32602` and the
  values it does offer.
- A turn ends only by `session/cancel`; a client going away never cancels one. Permission
  questions, forms and links (`elicitation/create`) go to every watcher of the session whose
  device may answer, the first answer wins, and a question asked while nobody watches waits for
  the next watcher. `tool_call/cancel` and `terminal/cancel` reach the harness. A prompt sent
  again with the same `idempotencyKey` is answered as the first was.
- A session with no turn yet survives a new daemon. Agents keep a session only once it has a
  message, so the daemon makes it again in the same harness and folder, with its options, under
  the same id.
- The `_ai.localix/*` extension: the machine's files and git, each harness's plan usage, machine
  facts and devices, as methods any client may call. It is advertised as `ai.localix/protocol` in
  every `initialize` answer, and its notifications go only to clients that advertise it in turn.
  Usage is the harness's own word: a plan window's percent and reset moment, read from the `_meta`
  it sends at the places its definition's `limits` name.
- `localixd link <code> --service <url>`, `link --status`, `unlink` and `identity`: an outbound
  link to a service the person names, which relays each browser's stream to the daemon. A running
  `serve` takes a new link up with no restart, and the machine needs no open port for it.
- `localixd devices` pairs a browser by a code or gives a program a token for the loopback port,
  and lists, changes and revokes devices. `access.toml` holds each device's grant, and
  `access.log` its connections, refusals, pairings and revokes.
- `install.sh` installs a release from https://dl.localix.ai for one user, with no sudo. A release
  has one executable per system, for arm64 and x86_64: on macOS signed with a Developer ID and
  notarized, on Linux linked statically, so one file runs on glibc and musl. The same files are
  attached to the GitHub release. `localixd licenses` prints the licences of the code the
  executable links.
- `docs/`: running the daemon, harnesses, devices, the client protocol, ACP versions, the link
  protocol for a relay service and a quick start; `llms.txt` holds the same for an agent in one
  file. Every JSON and TOML example in them is checked against its schema or the code that reads
  it.
- MIT licence.

### Security

- Access is checked per device on every call. Each connection names a device by its credential
  (the Unix socket and stdio are `local`), every request is checked against that device's grant in
  `access.toml`, read anew each time, and a refusal is `-32003` with its reason. A device revoked
  or narrowed out loses its connections at once. Naming a stdio MCP server, or one at a loopback
  or private address, needs `mcp.local`.
- Browser streams are encrypted end to end: Noise XXpsk3 to pair under the code's key, Noise IK
  for each later stream, then sealed AES-256-GCM frames. The relay carries frames it cannot open.
  TLS trusts only the system's certificate store.
- `harness add` runs nothing it has not checked: a registry build against its SHA-256, an npm
  package against npm's SHA-512 integrity, run with the person's own `node`, and its dependencies
  installed by the person's `npm` with no install script. Nothing runs through `npx` or `uvx`, and
  an agent offered only as a Python package is refused.
- A harness gets only what it is given: literal arguments with no shell, the base environment and
  the names its definition passes, and no file system or terminal of a client. Each runs in a
  process group of its own and is stopped as a group with everything it started.
- Sessions stay with the agents. The daemon stores no conversation, only its id map, the titles
  people gave and each harness's last options.
- The daemon's folder is 0700, and its store, socket, keys, tokens and logs are 0600. A folder
  another user owns is refused, one `serve` holds a folder, and no session, files call or git call
  may use it.
- The log holds ids, names and numbers, never a prompt or a reply, and a field named like a secret
  is written `[redacted]`. Usage is read without touching a harness's credentials, keychain or
  provider endpoint.
- Every message, session stream and archive to unpack is bounded, and so is every wait on a
  harness but a turn.
- A harness icon is kept only as a standalone SVG with no script, style or outside link.
- `install.sh` checks `SHA256SUMS.sig` against the release key it holds (`ssh-keygen -Y verify`)
  and the executable against `SHA256SUMS`, and installs nothing on a mismatch.
