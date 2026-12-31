// What an app opens, by where it is: a file by its path or a page by its address, in the app the person has for it, as a double
// click in the Finder would. A program is none of these, and nothing is started by its path.
import AppKit
import ApplicationServices
import UniformTypeIdentifiers

@available(macOS 13, *)
struct Opens: Equatable, Sendable {
    let url: URL

    /// None, the words are an app's name.
    init?(_ words: String) {
        let words = words.trimmingCharacters(in: .whitespacesAndNewlines)
        if words.hasPrefix("/") || words.hasPrefix("~/") || words == "~" {
            url = URL(fileURLWithPath: (words as NSString).expandingTildeInPath)
            // An app by its place is opened as one by its name.
            if url.pathExtension == "app" { return nil }
        } else if let page = URL(string: words), ["http", "https"].contains(page.scheme?.lowercased()), page.host != nil {
            url = page
        } else {
            return nil
        }
    }

    /// As a person calls it.
    var name: String { url.isFileURL ? url.lastPathComponent : url.host ?? "" }

    /// The app that opens it, or why it is not opened.
    func opener() throws(Words) -> Named {
        guard let place = NSWorkspace.shared.urlForApplication(toOpen: url) else {
            throw Words(url.isFileURL ? "there is no \"\(url.path.first(200))\", or no app that opens it" : "no app opens \(name)")
        }
        let app = Named(at: place)
        if let why = app.refusal { throw why }
        if Field.terminal(app.id) { throw Words("\"\(name.first(60))\" would be run by it, not opened: nothing is started from here") }
        return app
    }

    /// Whether a window is of it, as far as its app says.
    func isIn(_ window: Node) -> Bool {
        if url.isFileURL {
            let shown = window.string(kAXDocumentAttribute).flatMap { URL(string: $0) }
            return shown?.resolvingSymlinksInPath().path == url.resolvingSymlinksInPath().path || window.string(kAXTitleAttribute)?.contains(name) == true
        }
        return Round.page(in: window).flatMap(Round.address).flatMap { URL(string: $0)?.host } == url.host
    }
}
