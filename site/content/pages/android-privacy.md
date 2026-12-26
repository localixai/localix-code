# Localix Code for Android: privacy policy

What the Android app Localix Code touches, and where it goes. In short: your agents work on the phone itself or on your own computers, your chats and files stay there, except what an agent sends to its own model provider, and Localix cannot read them. Last changed 2026-12-26.

## Your account

Agents on the phone itself need no Localix Account. You sign in with one to reach your computers from the phone, or the phone from your other devices. Our servers then hold:

- **your account**: your email address, and your name and picture where the service you signed in with (Google or GitHub) gave them;
- **your devices**: their names, public keys and versions, when each connects and from which network address.

What you write, what an agent answers, your files and your terminals pass through our relay sealed between the phone and your computer. The relay cannot read them and keeps none of them. [How the relay works](https://localix.ai/code/docs/relay) says what it can see.

Your sign-in is kept on the phone, sealed by a key of the Android Keystore that never leaves it. The app keeps its layout, drafts and settings in its own storage. Android copies none of it to a cloud or to another phone.

The app downloaded from us asks dl.localix.ai for updates when it opens, at most every six hours. The request says nothing about you or the phone.

## Errors

When the app itself fails, it sends a report to Sentry, a service we use to find faults: the error, where in our code it happened, and the versions of the app and the system. When a sign-in cannot go on, or a machine refuses a request, only its kind is sent. Email addresses, home folder names and tokens are cut from a report before it leaves the phone. It carries no name or account, nothing you typed, no chat and no file. Sentry sees the network address it comes from, as any site does.

There are no analytics and no advertising in the app. Nothing is sold.

## The agents you choose

Agents run on your computers, or on the phone in a small Linux inside the app's own storage. An agent you add on the phone is downloaded from where its maker publishes it. Its chats, its projects and its sign-in stay in that storage. The agent you choose, such as Claude Code or Codex, sends your messages and the files it reads to its own model provider, under your account with them. Their policies apply to what they receive.

## What the app may do on the phone

- **Notifications**: to say that an agent finished or asks you something. You can turn them off in Android's settings.
- **Run in the background**: to keep the link to your computer alive while an agent works, and to keep the server on the phone running until you stop it. A notification shows each.
- **Devices on your network**: to open a page that you ask for and that runs on one of them.
- **Install apps**: only in the app downloaded from us, to install its own update or an APK you open, each time with your consent. The app from Google Play does not have this right.

A file, a picture or a photo is read only when you attach it or share it to the app.

## Removing your data

- **On the phone**: uninstall the app. The Linux on the phone goes with it, your projects in it too. Files you saved to Downloads stay there.
- **Your account**: delete it at [id.localix.ai](https://id.localix.ai), under Security. You can also write to privacy@localix.ai.

## Contact

Localix Lab is responsible for the app. Write to privacy@localix.ai, or open [an issue on GitHub](https://github.com/localixai/localix-code/issues). The source of the app is in the same repository, under `apps/web`.
