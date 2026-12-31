// What an app opens, by where it is: a file by its path or a page by its address, in the app the person has for it, as a double
// click in the Finder would. A program is none of these, and nothing is started by its path; nor is anything put where it would start by itself.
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
            if url.pathExtension.lowercased() == "app" { return nil }
        } else if let page = URL(string: words), ["http", "https"].contains(page.scheme?.lowercased()), page.host != nil {
            url = page
        } else {
            return nil
        }
    }

    /// As a person calls it.
    var name: String { url.isFileURL ? url.lastPathComponent : url.host ?? "" }

    /// Files that do something as they are opened. A program's text is none of them: it is opened to be read.
    private static let doing: Set = [
        "app", "command", "tool", "terminal", "workflow", "action", "shortcut", "pkg", "mpkg", "mobileconfig", "prefpane", "inetloc", "fileloc", "jar", "saver",
        "osax",
    ]
    /// Apps that run what they open.
    private static let runners = ["org.python.pythonlauncher", "com.apple.installer"]

    /// Whether a file is a program, or starts one as it is opened: by its name, or by what it leads to.
    static func isProgram(_ file: URL) -> Bool {
        [file, file.resolvingSymlinksInPath()].contains { file in
            doing.contains(file.pathExtension.lowercased()) || UTType(filenameExtension: file.pathExtension)?.conforms(to: .application) == true
        }
    }

    /// Where a file begins by itself, at the next login or in the next terminal: what is put there is the person's to put.
    static func isBegun(_ path: String) -> Bool {
        let path = ((path as NSString).expandingTildeInPath as NSString).standardizingPath.lowercased()
        let home = NSHomeDirectory().lowercased() + "/."
        return path.range(of: #"(^|/)(launchagents|launchdaemons|startupitems)(/|$)"#, options: .regularExpression) != nil || path.hasPrefix(home)
    }

    /// The app that opens it, or why it is not opened.
    func opener() throws(Words) -> Named {
        if url.isFileURL, Self.isProgram(url) { throw Words("\"\(name.first(60))\" is a program, or starts one: nothing is started from here") }
        guard let place = NSWorkspace.shared.urlForApplication(toOpen: url) else {
            throw Words(url.isFileURL ? "there is no \"\(url.path.first(200))\", or no app that opens it" : "no app opens \(name)")
        }
        let app = Named(at: place)
        if let why = app.refusal { throw why }
        if Field.terminal(app.id) || Self.runners.contains(app.id.lowercased()) { throw Words("\"\(name.first(60))\" would be run by it, not opened: nothing is started from here") }
        return app
    }

    /// What a window has of it, as far as its app says.
    enum Shows: Equatable { case it, another, unknown }

    /// `before`: what page the window had as this one was asked for: one of the same site is no word that it has come.
    func shows(in window: Node, before: String?) -> Shows {
        guard url.isFileURL else { return Self.page(Round.page(in: window).flatMap(Round.address), is: url, before: before) }
        return Self.file(window.string(kAXDocumentAttribute).flatMap { URL(string: $0) }, title: window.string(kAXTitleAttribute) ?? "", is: url)
    }

    /// The file an app says its window is of is that one: another of the same name is another letter. Where it says nothing the title does.
    static func file(_ shown: URL?, title: String, is url: URL) -> Shows {
        guard let shown, shown.isFileURL else { return title.contains(url.lastPathComponent) ? .it : .unknown }
        return shown.resolvingSymlinksInPath().path == url.resolvingSymlinksInPath().path ? .it : .another
    }

    static func page(_ shown: String?, is url: URL, before: String?) -> Shows {
        guard let shown, let now = URL(string: shown) else { return .unknown }
        // Many a site of a bare name answers by the one with `www.`.
        let site = { (url: URL) in url.host.map { $0.hasPrefix("www.") ? String($0.dropFirst(4)) : $0 } ?? "" }
        let plain = { (url: URL) in "\(site(url))\(url.path.hasSuffix("/") ? String(url.path.dropLast()) : url.path)?\(url.query ?? "")" }
        if plain(now) == plain(url) { return .it }
        // The site may lead on to another page of its own.
        return site(now) == site(url) && shown != before ? .it : .another
    }
}
