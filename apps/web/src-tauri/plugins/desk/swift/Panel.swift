// The panel an app asks with where a file goes, or which one is meant. It stands in the app's window and is drawn by another
// program of the system's, so keys that are sent to the app never come to it: they are pressed as on the keyboard. Its field
// for a name takes a whole path too, whose folder is gone to first by the panel's own sheet for that, as a person would.
import AppKit
import ApplicationServices

@available(macOS 13, *)
enum Panel {
    private static let sheet = "GoToWindow"
    private static let all: Set = ["save-panel", "open-panel", sheet]

    private static func isIn(_ names: Set<String>, _ node: Node) -> Bool {
        node.upwards().contains { $0.string(kAXIdentifierAttribute).map(names.contains) == true }
    }

    /// Whether what is typed in the app goes to such a panel now.
    static func hasKeys(of app: pid_t) -> Bool {
        (try? Field.focus(in: app)).map { isIn(all, $0) } == true
    }

    /// Whether the field is the one for the name of a file that is saved.
    static func isName(_ node: Node) -> Bool {
        node.string(kAXIdentifierAttribute) == "saveAsNameTextField" && isIn(all, node)
    }

    /// The field that a folder is told to; none, the panel does not ask for one.
    static func folder(in app: pid_t) -> Node? {
        guard let focus = try? Field.focus(in: app), isIn([sheet], focus), Facts(focus)?.isText == true else { return nil }
        return focus
    }
}

@available(macOS 13, *)
extension Hand {
    private static let comes = Duration.milliseconds(1500)

    /// Goes in the panel to the folder of `path`, and answers with the name that is left of it.
    func enter(_ path: String) async throws(Words) -> String {
        guard path.hasPrefix("/") || path.hasPrefix("~"), let cut = path.lastIndex(of: "/") else {
            throw Words("a file's name has no \"/\", and a whole path begins with \"/\" or \"~/\"")
        }
        if Opens.isBegun(path) { throw Words("what stands in \"\(path[...cut].description.first(200))\" begins by itself: that is the person's to put there") }
        let (folder, name, app) = (String(path[...cut]), String(path[path.index(after: cut)...]), app)
        try await front()
        Chord("Meta+Shift+G")?.press(in: app)
        guard await Paste.until(within: Self.comes, { await off { Panel.folder(in: app) } != nil }), let field = await off({ Panel.folder(in: app) }) else {
            throw Words("the panel did not ask for a folder: choose it there")
        }
        try await paste(folder, over: field)
        Chord("Return")?.press(in: app)
        guard await Paste.until(within: Self.comes, { await off { Panel.folder(in: app) } == nil }) else {
            Chord("Escape")?.press(in: app)
            throw Words("the panel did not go to \"\(folder.first(200))\": there may be no such folder")
        }
        return name
    }
}
