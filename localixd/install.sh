#!/bin/sh
# Installs localixd for this user on this computer (macOS or Linux, arm64 or x86_64, glibc or
# musl), with no sudo (docs/running.md, "Install"):
#
#   curl -fsSL https://dl.localix.ai/install.sh | sh
#   curl -fsSL https://dl.localix.ai/install.sh | sh -s -- --version=0.1.0
#   curl -fsSL https://dl.localix.ai/install.sh | sh -s -- --enroll-key=lxe_...
#
# A release is at https://dl.localix.ai/localixd/<version>/: one static executable per system,
# gzipped (`localixd-<version>-<os>-<arch>.gz`, the same file for glibc and musl), with
# `THIRD_PARTY_NOTICES.txt`. `SHA256SUMS` lists every file, signed as `SHA256SUMS.sig`. This script
# checks the signature against the release key below with `ssh-keygen -Y verify`, the executable
# against SHA256SUMS, and refuses on any mismatch. The executable goes to
# ~/.localixd/bin/localixd-<version> (the one in use before is kept, for a rollback, and no
# other), and ~/.local/bin/localixd links to it. Run again, it leaves the same file of the same
# version as it is (a running `localixd serve` follows its file and would retire if it were
# replaced), or installs a newer one beside it, which a running serve moves to.
#
# Then the computer is made ready in the same run, so a person pastes one line and nothing more:
# `localixd serve --detach` starts the daemon and returns once it answers (one already running is
# kept, not doubled; one that does not start is said with its log's last lines), and, unless it is
# signed in already, `localixd login` runs: with an enrolment key (--enroll-key= or
# LOCALIXD_ENROLL_KEY, made by Add Machine on a device of the account) it joins at once; on a
# desktop it opens the sign-in page in the browser; elsewhere it prints a code to type on any
# device. `login` then says that remote access is off and that `localixd remote on` turns it on
# (for a computer signed in already, `localixd remote status` says where it stands).
# --no-login (or LOCALIXD_NO_LOGIN=1) installs and stops there.
#
# LOCALIXD_VERSION (or --version=) picks a version, else `latest` names it; LOCALIXD_RELEASE_URL
# moves where releases are read from (an https:// or file:// address).
set -eu

# The release key's public half: the key in the release workflow's LOCALIXD_RELEASE_KEY secret.
# The release workflow refuses to sign with a key whose public half is not this one.
RELEASE_KEY="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK5CuI8tXq/x7kk80Jfo+zFAY5yprwcOv1uasCxYLHkt"
NAMESPACE="localixd-release"
RELEASES="https://dl.localix.ai/localixd"

say() { printf '%s\n' "$*" >&2; }
fail() {
  say "localixd: $*"
  exit 1
}

fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --proto '=https,file' --proto-redir '=https' -o "$2" "$1" ||
      fail "could not download $1"
  elif command -v wget >/dev/null 2>&1; then
    case "$1" in
      https://*) wget -q -O "$2" "$1" || fail "could not download $1" ;;
      *) fail "wget reads only https://; install curl to read $1" ;;
    esac
  else
    fail "curl or wget is needed to download"
  fi
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

# The SHA-256 a sums file gives a name, or nothing.
listed() { awk -v name="$2" 'NF == 2 && $2 == name { print $1 }' "$1"; }

# This system as a release names it: <os>-<arch>.
system() {
  case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) fail "$(uname -s) is not supported: macOS and Linux are" ;;
  esac
  case "$(uname -m)" in
    arm64 | aarch64) arch=arm64 ;;
    x86_64 | amd64) arch=x64 ;;
    *) fail "$(uname -m) is not supported: arm64 and x86_64 are" ;;
  esac
  # A shell under Rosetta says x86_64 on Apple silicon: take the native build.
  if [ "$os" = darwin ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then
    arch=arm64
  fi
  [ "$os-$arch" != darwin-x64 ] || fail "an Intel Mac is not supported: Macs with Apple silicon are"
  echo "$os-$arch"
}

version="${LOCALIXD_VERSION:-}"
enroll_key="${LOCALIXD_ENROLL_KEY:-}"
no_login="${LOCALIXD_NO_LOGIN:-}"
for arg in "$@"; do
  case "$arg" in
    --version=*) version="${arg#--version=}" ;;
    --enroll-key=*) enroll_key="${arg#--enroll-key=}" ;;
    --no-login) no_login=1 ;;
    -h | --help)
      say "usage: install.sh [--version=<version>] [--enroll-key=<key>] [--no-login]"
      exit 0
      ;;
    *) fail "unknown argument $arg" ;;
  esac
done

# Root installs for root, not for the person who typed sudo, so it is refused; except on Android,
# where a Linux distribution runs under proot as a root that is only the app's own user.
android() { [ -n "${ANDROID_ROOT:-}" ] || [ -e /system/build.prop ]; }
[ "$(id -u)" != 0 ] || android || fail "run this as yourself, not as root"
[ -n "${HOME:-}" ] || fail "HOME is not set"
command -v ssh-keygen >/dev/null 2>&1 || fail "ssh-keygen (OpenSSH) is needed to check the release"
command -v gzip >/dev/null 2>&1 || fail "gzip is needed to unpack the release"

releases="${LOCALIXD_RELEASE_URL:-$RELEASES}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT INT TERM

if [ -z "$version" ]; then
  fetch "$releases/latest" "$work/latest"
  version="$(head -n 1 "$work/latest" | tr -d '[:space:]')"
fi
# A version is three numbers: nothing else becomes part of a path.
case "$version" in
  '' | *[!0-9.]* | .* | *. | *..*) fail "$version is not a version" ;;
esac
[ "$(printf '%s' "$version" | tr -cd . | wc -c | tr -d ' ')" = 2 ] || fail "$version is not a version"
base="$releases/$version"
file="localixd-$version-$(system).gz"

fetch "$base/SHA256SUMS" "$work/SHA256SUMS"
fetch "$base/SHA256SUMS.sig" "$work/SHA256SUMS.sig"
printf '%s namespaces="%s" %s\n' "$NAMESPACE" "$NAMESPACE" "$RELEASE_KEY" >"$work/signers"
ssh-keygen -Y verify -f "$work/signers" -I "$NAMESPACE" -n "$NAMESPACE" \
  -s "$work/SHA256SUMS.sig" <"$work/SHA256SUMS" >/dev/null 2>&1 ||
  fail "the release's signature is not the release key's: nothing was installed"
expected="$(listed "$work/SHA256SUMS" "$file")"
[ -n "$expected" ] || fail "localixd $version has no build for $(system): nothing was installed"
fetch "$base/$file" "$work/$file"
[ "$(sha256 "$work/$file")" = "$expected" ] ||
  fail "$file is not the file that was signed: nothing was installed"
gzip -dc "$work/$file" >"$work/localixd" || fail "could not unpack $file"
chmod 755 "$work/localixd"
[ "$(LOCALIXD_HOME="$work/home" "$work/localixd" --version 2>/dev/null)" = "$version" ] ||
  fail "localixd $version does not run here: nothing was installed"

home="$HOME/.localixd"
bins="$home/bin"
mkdir -p "$bins"
chmod 700 "$home"
link="$HOME/.local/bin/localixd"
previous="$(readlink "$link" 2>/dev/null || true)"

# The same file installed already stays as it is: a `localixd serve` follows the file it started
# from and retires when it is replaced, so a repeat of the install line would end it. Another file
# is moved into place whole, so a running daemon keeps the file it started from until then.
if [ -f "$bins/localixd-$version" ] &&
  [ "$(sha256 "$bins/localixd-$version")" = "$(sha256 "$work/localixd")" ]; then
  say "localixd $version is installed already: its file is left as it is"
else
  mv -f "$work/localixd" "$bins/.localixd-$version.$$"
  mv -f "$bins/.localixd-$version.$$" "$bins/localixd-$version"
fi
for old in "$bins"/localixd-*; do
  [ -e "$old" ] || continue
  case "$old" in "$bins/localixd-$version" | "$previous") ;; *) rm -f "$old" ;; esac
done

mkdir -p "${link%/*}"
if [ "$previous" != "$bins/localixd-$version" ]; then
  ln -sfn "$bins/localixd-$version" "$link.new"
  mv -f "$link.new" "$link"
fi
say "Installed localixd $version: $link -> $bins/localixd-$version"
# Localix Code for Chrome starts localixd itself in each Chromium browser this writes a file for.
"$link" browsers >&2 || say "Localix Code for Chrome: run localixd browsers to let a browser start it"
case ":$PATH:" in
  *":${link%/*}:"*) ;;
  *) say "Add ${link%/*} to your PATH to run localixd by name" ;;
esac

# A desktop has a browser for the sign-in page; elsewhere a code is typed on another device.
desktop() { [ "$(uname -s)" = Darwin ] || [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; }

# Opens the first sign-in address `login` prints in this desktop's browser, passing every line on.
open_address() {
  opened=''
  while IFS= read -r line; do
    printf '%s\n' "$line" >&2
    case "$line" in
      *"://"*/oauth/authorize*)
        [ -n "$opened" ] && continue
        opened=1
        address=$(printf '%s\n' "$line" | sed 's/^[[:space:]]*//')
        if command -v open >/dev/null 2>&1; then open "$address" 2>/dev/null || true
        elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$address" >/dev/null 2>&1 || true
        fi
        ;;
    esac
  done
}

if [ -n "$no_login" ]; then
  say ""
  say "Next: localixd login, then localixd serve (keep it running, for example in tmux)."
  exit 0
fi

# Running from now on: `serve --detach` returns once the daemon answers (a serve already running
# is kept, not started twice), or says why it did not start with its log's last lines. The
# sign-in goes on either way: a serve started later takes it up. Only with an enrolment key, on a
# computer that admits by the log, `login` refuses with no serve, and says to start one.
if "$link" serve --detach >/dev/null; then
  say "localixd serve is running in the background."
else
  say "localixd serve is not running: localixd serve --detach starts it."
fi

# Remote access is a switch on this computer, off until its person turns it on: `login` ends
# by saying where it stands, and so does this for a computer signed in already.
if "$link" account 2>/dev/null | grep -q '^Signed in as'; then
  say "$("$link" account 2>/dev/null)"
  "$link" remote status >&2 || true
  exit 0
fi
say "Signing this computer in to your Localix Account..."
if [ -n "$enroll_key" ]; then
  # The key goes by the environment, never on a command line another user could list.
  LOCALIXD_ENROLL_KEY="$enroll_key" "$link" login >&2
elif desktop; then
  "$link" login 2>&1 | open_address
else
  "$link" login --code >&2
fi
