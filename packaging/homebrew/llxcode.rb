# The cask for the rsaryev/homebrew-tap tap, as Casks/llxcode.rb there. A release fills in its
# version and the DMG's checksum (the line for Localix-Code-macos.dmg in SHA256SUMS):
#   sed "s/@VERSION@/0.1.6/; s/@SHA256@/<checksum>/" packaging/homebrew/llxcode.rb
# Then: brew install --cask rsaryev/tap/llxcode
cask "llxcode" do
  version "@VERSION@"
  sha256 "@SHA256@"

  url "https://github.com/localixai/localix-code/releases/download/v#{version}/Localix-Code-macos.dmg"
  name "Localix Code"
  desc "Terminal for you and your coding agents"
  homepage "https://github.com/localixai/localix-code"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on arch: :arm64
  depends_on macos: ">= :ventura"

  app "Localix Code.app"

  uninstall quit: "io.github.rsaryev.localix-code"

  zap trash: [
    "~/.config/llxcode",
    "~/.local/share/llxcode",
    "~/Library/Caches/io.github.rsaryev.localix-code",
    "~/Library/HTTPStorages/io.github.rsaryev.localix-code",
    "~/Library/Saved Application State/io.github.rsaryev.localix-code.savedState",
    "~/Library/WebKit/io.github.rsaryev.localix-code",
  ]
end
