// Which app is meant by a name: what it is called for a person, its file's name or its bundle's id, in any case. One that runs is
// meant before one that is only installed, and a whole name before words of one. Nothing is started by a guess: one that does not
// run is meant by its whole name, or by the words it begins with where no other app begins so.
import AppKit

@available(macOS 13, *)
struct Named: Equatable, Sendable {
    /// Its bundle's.
    let id: String
    /// What a person knows it by, then its file's name.
    let names: [String]
    let place: URL?
    /// None, it does not run.
    var process: pid_t?

    private var name: String { names.first ?? id }

    /// The lab's own apps, by how their ids begin.
    static let ours = "ai.localix."

    /// Why it is not opened for an agent; none, it is.
    var refusal: Words? {
        if id.lowercased().hasPrefix(Self.ours) { return Words("\(name) is this very app: nothing is done in it from here") }
        if Field.secret(id) { return Words("closed: \(name) keeps the person's secrets, and is theirs alone") }
        return nil
    }

    /// The one app that is meant by `words`. `installed` is read only where none that runs has the very name.
    static func meant(by words: String, running: [Named], installed: () -> [Named]) throws(Words) -> Named {
        let said = plain(words)
        guard !said.isEmpty else { throw Words("an app is opened by its name") }
        let isIt = { (app: Named) in plain(app.id) == said || app.names.contains { plain($0) == said } }
        let begins = { (app: Named) in app.names.contains { parts(plain($0)).starts(with: parts(said)) } }
        let has = { (app: Named) in app.names.contains { " \(parts(plain($0)).joined(separator: " ")) ".contains(" \(parts(said).joined(separator: " ")) ") } }
        if let one = try only(running.filter(isIt)) { return one }
        let there = installed()
        if let one = try only(there.filter(isIt)) { return one }
        // The Dock is an app of the system's with no window, and no name of another's.
        if said == "dock" { throw Words("the Dock is no app to open: `hover system bottom` brings it, or `left` or `right` where it stands there") }
        for fitting in [running.filter(begins), there.filter(begins), running.filter(has)] {
            if let one = try only(fitting) { return one }
        }
        let near = near(said, among: running + there)
        let instead = near.isEmpty ? "" : "; the closest: \(near.joined(separator: ", ")): name one of them whole"
        throw Words("there is no app called \"\(words.tidy.first(60))\" on this Mac\(instead)")
    }

    /// The names that have the word in them, or are a letter or two from it.
    private static func near(_ said: String, among all: [Named]) -> [String] {
        var known = Set<String>()
        let close = all.filter { app in
            app.names.contains { name in
                let name = plain(name)
                return name.contains(said) || (said.count > 3 && (said.contains(name) || far(name, said) <= 2))
            }
        }
        return Array(close.map(\.name).filter { known.insert($0).inserted }.prefix(5))
    }

    /// How many letters are to be changed to make one of the other.
    private static func far(_ one: String, _ other: String) -> Int {
        let steps = Array(other).difference(from: Array(one))
        return max(steps.insertions.count, steps.removals.count)
    }

    /// The words of a name: a sign between two is none of them.
    private static func parts(_ name: String) -> [String] {
        name.split { !($0.isLetter || $0.isNumber) }.map(String.init)
    }

    private static func plain(_ name: String) -> String {
        let name = name.tidy.lowercased()
        return (name.hasSuffix(".app") ? String(name.dropLast(4)) : name).tidy
    }

    /// So many are named to choose from.
    private static let most = 20

    /// None of none; more than one are for the agent to choose from. Copies of one app are one.
    private static func only(_ all: [Named]) throws(Words) -> Named? {
        var known = Set<String>()
        let all = all.filter { known.insert($0.id.isEmpty ? $0.place?.path ?? "" : $0.id.lowercased()).inserted }
        guard all.count > 1 else { return all.first }
        let names = Set(all.map(\.name)).count == all.count ? all.map(\.name) : all.map { "\($0.name) (\($0.id))" }
        let more = all.count > most ? " and \(all.count - most) more" : ""
        throw Words("several apps are called so: \(names.prefix(most).joined(separator: ", "))\(more); name one of them whole")
    }
}

@available(macOS 13, *)
extension Named {
    init(_ app: NSRunningApplication) {
        let file = app.bundleURL?.deletingPathExtension().lastPathComponent
        self.init(id: app.bundleIdentifier ?? "", names: [app.localizedName, file].compactMap(\.self), place: app.bundleURL, process: app.processIdentifier)
    }

    private init(at place: URL) {
        let info = CFBundleCopyInfoDictionaryInDirectory(place as CFURL) as? [String: Any]
        let shown = FileManager.default.displayName(atPath: place.path)
        let names = [shown.hasSuffix(".app") ? String(shown.dropLast(4)) : shown, place.deletingPathExtension().lastPathComponent]
        self.init(id: info?[kCFBundleIdentifierKey as String] as? String ?? "", names: names, place: place)
    }

    /// The apps in the folders for them.
    static func installed() -> [Named] {
        let files = FileManager.default
        let own = files.homeDirectoryForCurrentUser.appendingPathComponent("Applications").path
        let folders = ["/Applications", own, "/System/Applications"].flatMap { [$0, "\($0)/Utilities"] }
        return folders.flatMap { folder in
            // One of them may not be there.
            let all = (try? files.contentsOfDirectory(atPath: folder)) ?? []
            return all.filter { $0.hasSuffix(".app") }.sorted().map { Named(at: URL(fileURLWithPath: folder).appendingPathComponent($0)) }
        }
    }
}
