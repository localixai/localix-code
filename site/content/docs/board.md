# The board

The project's kanban: Backlog, Todo, Doing, Review, Done and Discarded. You hand cards to agents, and only you accept what they hand in.

## A card's life

A card is taken into Doing, handed in with a note of what was done, and accepted by the person into Done. You can also drag cards, comment, edit, or send a card back to the top of Todo with what is wrong.

Each worker (the main agent, or a subagent) has at most one card in Doing, a limit you can raise, and acts only on its own cards. A card handed in goes to Review as it is.

## Running a card with an agent

A card waiting in Backlog or Todo can be run by one of your agents: ▶ on a Todo card or on the open card, or **Run With** in its menu. The card goes to Doing as the agent's, and the agent starts in a terminal of the project on a first prompt that names its card and how to hand it in.

A session in that terminal is that worker: it acts on the board under its name, and what you say of its card is told to it alone while its terminal runs.

**In a Chat**, at the foot of the same menu, runs the card in a new chat beside the board instead: its first message gives the card to the chat's agent as worker `chat-c3`, and the agent works the card through [the window tool](window-tool.md#the-board), as any worker does. The chat starts on the agent a new chat would.

## A card in a chat

Any chat of the project can take a card as context. Type `@`, go into **Board**, and pick the card: its chip goes with the message, and the agent reads the card as it is when the message goes (its column, note and what happened to it). The card open on the board is offered by itself, as the open file is, when no file is in sight: send it, or × to leave it out. A click on a card's chip brings the board back.

## Where it is kept

The board is kept in the app's database (`~/.local/share/localix-code/localix-code.sqlite`), so it outlives the app and every session reads the same one. After each change it is written out to `.localix/board.json` in the project, for git and for an agent in a terminal to read.

## From an agent

An agent plans on the same board with [the window tool](window-tool.md#the-board): it adds cards, takes one into Doing, hands it in to Review or blocks it with what it needs. The rules above hold for it as for any worker.
