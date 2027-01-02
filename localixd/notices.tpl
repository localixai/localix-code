localixd is under the MIT License. The source of each version is at
https://github.com/localixai/localix-code, folder localixd, tag localixd-v<version>; its Cargo.lock
names the exact source of every crate below.

The executable holds the code of the crates below, each under its own licence, none of which asks
more of who passes it on than that its notice goes along. Each licence's text follows once, with
every crate that ships it under that text.
SQLite, compiled into the binary through libsqlite3-sys, is in the public domain.

To hear a voice it downloads files it does not hold, when a person adds a pack of languages, from
https://huggingface.co/TelegramMessenger/TinyASR: the packs and tinylid.bin, Apache-2.0,
trained on YODAS v3 (CC BY 3.0); and silero_vad.onnx, Silero VAD, MIT, Copyright (c) 2020-present
Silero Team (https://github.com/snakers4/silero-vad).
{{#each licenses}}

== {{{name}}} ({{{id}}})
{{#each used_by}}
- {{{crate.name}}} {{{crate.version}}}
{{/each}}

{{{text}}}
{{/each}}
