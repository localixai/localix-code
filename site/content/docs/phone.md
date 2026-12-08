# Localix Code for Android

The chat of Localix Code on an Android phone: the same agents, chats, files and changes as the app, VS Code and Chrome. The phone runs a server of its own, set up in one tap.

## Install

Install [Localix Code from Google Play](https://play.google.com/store/apps/details?id=ai.localix.code). It needs Android 10 or later on a 64-bit ARM phone.

## A server on the phone

On the first screen, **Set up on this phone** makes a server inside the app's own storage: an Ubuntu system with localixd and the agents you pick (Claude Code, Codex, Localix CLI), with no root and nothing else to install. Every download is checked against its published checksum, and each step is kept, so an install that stopped resumes where it was.

Sign an agent in from the model picker, or from its row in the agents panel. A sign-in that opens a page opens it in the phone's browser and comes back to the app.

A notification with **Stop** keeps the server running while the app is in the background and the screen is off. Keep few servers running at once: Android stops apps that start many processes in the background. If an agent stops during long work, turn on Developer options → **Disable child process restrictions** (Android 14 and later).

## localixd you run yourself

**Add server** → **Another machine** connects to a localixd you started yourself and reach on the phone's own loopback, such as one in Termux. Let the app in and give it a token:

```toml
# daemon.toml
[listen]
tcp = "127.0.0.1:7787"
allowed_origins = ["http://tauri.localhost"]
```

```sh
localixd devices add phone --token
```

The token is printed once; type it on the phone with the port and the folder new chats start in.

## On the phone

The drawer holds the server, the folder new chats start in, and that folder's chats and files. A new chat starts with the agent and model you pick in the composer. An agent that asks you something waits in its chat until you answer, and the chat shows the files it changed under its answer.
