#!/bin/bash
# Run in the twin by e2e-twin.sh: the demo repository, localixd's home with the stand-in agent,
# VS Code's settings and this tree's extension installed, under the folder given.
#   e2e-guest.sh DIR
# DIR holds what e2e-twin.sh put there: localixd, localix-code.vsix, project/, agent/, shot.png.
set -euo pipefail
W=${1:?the folder e2e-twin.sh filled}
demo=$W/acme-shop
code="/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"
chmod +x "$W/localixd"
rm -rf "${W:?}/acme-shop" "${W:?}/home" "${W:?}/user" "${W:?}/ext"
cp -R "$W/project" "$demo"
g() { git -C "$demo" -c user.name=Ada -c user.email=ada@example.com "$@"; }
g init -q -b main
g add -A
g commit -q -m "A shop front with a cart"
echo "// the shop's prices" >>"$demo/src/cart.ts"
g commit -qam "Note the prices"
# The remote's address carries a password: the extension must never show or send it.
g remote add origin "https://ada:s3cret-token@git.example.com/acme/shop.git"
g update-ref refs/remotes/origin/main main
g symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main
g checkout -q -b feature/promo
echo "export const PROMO = 'SAVE10'" >"$demo/src/promo.ts"
g add -A
g commit -qm "Add the promo code"
# Changes: one staged, one in the work tree, two new files (one an image to attach).
echo "Promo codes: SAVE10." >>"$demo/README.md"
g add README.md
echo "/* promo banner */" >>"$demo/styles.css"
echo "draft" >"$demo/notes.md"
cp "$W/shot.png" "$demo/shot.png"
"$W/agent/home.sh" "$W/home" >/dev/null
mkdir -p "$W/user/User"
cat >"$W/user/User/settings.json" <<JSON
{
  "security.workspace.trust.enabled": false,
  "workbench.startupEditor": "none",
  "workbench.welcomePage.walkthroughs.openOnInstall": false,
  "chat.disableAIFeatures": true,
  "telemetry.telemetryLevel": "off",
  "update.mode": "none",
  "extensions.autoCheckUpdates": false,
  "extensions.autoUpdate": false,
  "workbench.tips.enabled": false,
  "workbench.colorTheme": "Default Dark Modern",
  "window.restoreWindows": "none",
  "localix.daemonPath": "$W/localixd"
}
JSON
"$code" --user-data-dir "$W/user" --extensions-dir "$W/ext" \
  --install-extension "$W/localix-code.vsix" --force >/dev/null 2>&1
