# Troubleshooting

Fixes for the problems people meet most: a machine that does not show, a connection that drops, an agent that will not sign in, versions that do not match and a phone install that stopped.

## A machine is missing

- On the same computer, check that localixd is installed: `localixd --version`. The Mac app installs it when it finds none, and Settings › localixd shows its state.
- In a browser, This Computer shows only when its localixd is signed in to the same account (`localixd login`) and the browser was approved. The page looks for it on `127.0.0.1:7787`; one that listens elsewhere is named with `?localixd=<port>`.
- A machine on another device appears once it is signed in to the same Localix Account and approved ([Connect another device](devices.md#approve-a-device)). `localixd devices` shows whether it is in the trust log.
- After the update to Localix Code 0.13.0, a browser that was already in your account signs in and asks to join once more, with a new code. Approve it as you did the first time.

## The connection dropped

Work on the machine goes on while no device is connected, and a device catches up when it connects again. For the relay's link, `localixd link --status` says whether it is up and its last error. A machine in the trust log that is offline cannot be reached until its localixd runs again.

## An agent will not sign in

Sign the agent in from Settings › Agents, or from the model picker. A sign-in that opens a page opens it in your browser and comes back to the app. An agent that says Did not start could not be run by localixd: its row says why, and `localixd harnesses` lists the agents localixd found.

## Versions do not match

Each client needs a localixd at least as new as the one it was built for.

- The Mac app and VS Code update the copy they installed in `~/.localixd/bin`. A copy you installed another way is yours to update.
- When a newer localixd is ready but the old one is kept because it runs work, the Event Center says so, with a row to Settings › localixd, where Restart localixd starts the new one. A restart ends the work the old one runs.
- Chrome's panel shows one screen with the command to paste when localixd is missing or too old.

## A phone install stopped

The install shows each step, with Retry where it stopped, and a second run resumes where the first stopped. If the server still fails, Manage Machine… › Repair runs every step again and keeps your files. A step that needs the network stops when the phone is offline, so check the connection first.

## The Mac asks for access to a folder

macOS asks once for each folder an app's programs reach, such as Documents or Desktop. The answer belongs to you. A build from source signed ad hoc is a new app to macOS each time, so it asks again after every build.
