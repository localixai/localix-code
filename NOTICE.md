# Third-party notices

## File pictures

The pictures of files and folders the ui draws (`packages/ui/src/files/file-icon-data.ts`, from
the `@iconify-icons/vscode-icons` package) are from the MIT-licensed
[vscode-icons](https://github.com/vscode-icons/vscode-icons) set. Where a picture is a
product's mark, it identifies that product; ownership of the mark remains with its owner.

MIT License

Copyright (c) 2016 Roberto Huertas

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Linux on a phone

The Android app ships [proot](https://github.com/termux/proot) (GPL-2.0), libtalloc (LGPL-3.0) and
libandroid-shmem (BSD-3-Clause) as Termux builds them, each at the version and checksum
`apps/web/scripts/android-proot.sh` names, and runs proot as a program of its own. The system
it sets up on a phone (downloaded from dl.localix.ai, or inside the app from Google Play) holds Ubuntu's
packages and Node.js, whose licences are in its `/usr/share/doc` and beside Node.js.

## The editor

The ui's editor (`packages/ui/src/editor/`) is built from the MIT-licensed
[CodeMirror](https://codemirror.net) packages (`@codemirror/*`) and the
[Lezer](https://lezer.codemirror.net) parsers (`@lezer/*`), at the versions
`packages/ui/package.json` pins, and bundled into each page that draws the ui.

Copyright (C) 2018-2021 by Marijn Haverbeke <marijn@haverbeke.berlin> and others

Licensed under the MIT License, whose text is above.
