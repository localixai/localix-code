# Troubleshooting

Fixes for the problems people meet most: a machine that does not show, a connection that drops, an agent that will not sign in, versions that do not match and a phone install that stopped.

## A machine is missing

- On the same computer, check that localixd is installed: `localixd --version`. The Mac app installs it when it finds none, and Settings › Computers › this computer shows its state.
- In a browser, This Computer shows only when Localix Code on it is signed in to the same account. The page looks for it on `127.0.0.1:7787`; one that listens elsewhere is named with `?localixd=<port>`.
- A computer appears on another device once both are signed in to the same Localix Account, and opens once its Remote Access is on ([Connect another device](devices.md#remote-access)); `localixd remote status` says where it stands.
- After the update to Localix Code 0.14.0, a computer that was already linked keeps Remote Access on, and the account's devices reach it with no code. A computer still on an earlier version asks a browser for its six-digit code as before, until it is updated.

## The connection dropped

Work on the machine goes on while no device is connected, and a device catches up when it connects again. For the relay's link, `localixd link --status` says whether it is up and its last error. A machine in the trust log that is offline cannot be reached until its localixd runs again.

## An agent will not sign in

Sign the agent in from Settings › Agents, or from the model picker. A sign-in that opens a page opens it in your browser and comes back to the app. An agent that says Did not start could not be run by localixd: its row says why, and `localixd harnesses` lists the agents localixd found.

## Versions do not match

Each client needs a localixd at least as new as the one it was built for.

- The Mac app and VS Code update the copy they installed in `~/.localixd/bin`. A copy you installed another way is yours to update.
- When a newer localixd is ready but the old one is kept because it runs work, the Event Center says so, with a row to this computer's page in Settings › Computers, where Restart starts the new one. A restart ends the work the old one runs.
- Chrome's panel shows one screen with the command to paste when localixd is missing or too old.

## A phone install stopped

In the Android app, the page of the install says why it stopped. Check that the phone is online and has room, then go on from that page: a download that broke off starts from where it stopped. The gear beside This phone in the list of computers has Repair, which installs Linux and localixd again and keeps your files.

In Termux the install says the same in the terminal. Paste [the same line](phone.md#in-termux-instead) again: it keeps the Ubuntu and the projects already there.

If the phone was one of your computers and now shows as offline, Android has closed the app that runs it. Open Localix Code, or Termux, and localixd starts by itself. [Agents on the phone](phone.md#agents-on-the-phone) has two settings that help with long work. In Termux, `localixd remote status` says whether other devices reach the phone.

## The Mac asks for access to a folder

macOS asks once for each folder an app's programs reach, such as Documents or Desktop. The answer belongs to you. A build from source signed ad hoc is a new app to macOS each time, so it asks again after every build.
