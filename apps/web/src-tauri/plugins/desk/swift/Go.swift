// An app opened by its name, or by what it is to open (`Opens.swift`), and its window taken as one that was looked at. With the
// person there it comes in front, as it would for them; while they are elsewhere it stays behind what they have, and what they
// have in front stays there.
import AppKit
import ApplicationServices

/// The question `go`. `quiet`: the person is elsewhere, and is not to notice.
struct GoAsk: Decodable, Sendable {
    /// Its name, or a file's path, or a page's address.
    let app: String
    let quiet: Bool
}

@available(macOS 13, *)
extension Front {
    /// So long an app may take to start and to show a window.
    private static let starting = Duration.seconds(10)
    /// So long what it is to open may take to show.
    private static let shows = Duration.seconds(3)

    /// The app that is meant, once it has a window that can be read, and that window.
    func opened(_ ask: GoAsk) async throws(Words) -> (app: NSRunningApplication, window: Node?) {
        let (before, touches, end) = (NSWorkspace.shared.frontmostApplication, Paste.touches(), ContinuousClock.now + Self.starting)
        let thing = Opens(ask.app)
        let was = thing?.url.isFileURL == false ? await off { before.flatMap { Self.window(of: $0.processIdentifier, inSight: false) }.flatMap(Round.page).flatMap(Round.address) } : nil
        let app = if let thing { try await opened(thing, ask.quiet) } else { try await named(ask.app, ask.quiet) }
        let (id, name) = (app.processIdentifier, Look.App(app).name)
        Self.brought[id] = .now
        _ = await Paste.until(within: ContinuousClock.now.duration(to: end)) { await off { Self.window(of: id, inSight: !ask.quiet) } != nil }
        // The hold it was opened for is given back.
        if Task.isCancelled { throw .closed }
        if ask.quiet {
            // Some put themselves in front as they start. After a key or a click it may be the person who went there.
            if let before, before != app, app.isActive, Paste.touches() == touches { try? await toFront(before, field: false, keys: false) }
        } else {
            try await comes(app, works: false)
        }
        if let thing { try await shown(thing, by: id, before: was, quiet: ask.quiet) }
        guard let window = await off({ Self.window(of: id, inSight: false) }) else { throw Words("\(name) runs, and shows no window that can be read: it may still be starting, or ask the person something first") }
        return (app, window)
    }

    /// Waits for its window, and has it be the first of its app's. A file that did not come is no reason to go on in another one: what is done next is meant for it.
    private func shown(_ thing: Opens, by app: pid_t, before: String?, quiet: Bool) async throws(Words) {
        let first: @Sendable () async -> Bool = {
            await off {
                let all = Self.windows(of: app)
                guard let window = all.first(where: { thing.shows(in: $0, before: before) == .it }) else { return false }
                // Before the person it comes over the others; behind them it is only the one that is worked in.
                if window != all.first { _ = quiet ? window.set(kAXMainAttribute, kCFBooleanTrue) : window.perform(kAXRaiseAction) }
                return true
            }
        }
        if await Paste.until(within: Self.shows, first) { return }
        guard thing.url.isFileURL, await off({ Self.window(of: app, inSight: false).map { thing.shows(in: $0, before: nil) } }) == .another else { return }
        throw Words("\"\(thing.name.first(60))\" was opened, and another file still stands in front in that app: open it once more, or look() at what it asks")
    }

    private func named(_ words: String, _ quiet: Bool) async throws(Words) -> NSRunningApplication {
        let running = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular && !$0.isTerminated }
        let named = try await Self.meant(by: words, running.map(Named.init))
        if let why = named.refusal { throw why }
        return try await started(named, running.first { $0.processIdentifier == named.process }, quiet)
    }

    private func opened(_ thing: Opens, _ quiet: Bool) async throws(Words) -> NSRunningApplication {
        let named = try thing.opener()
        guard let place = named.place else { throw .closed }
        return try await Self.app(named, quiet) { how in try await NSWorkspace.shared.open([thing.url], withApplicationAt: place, configuration: how) }
    }

    private static func meant(by words: String, _ running: [Named]) async throws(Words) -> Named {
        let found = await off { () -> Result<Named, Words> in
            do throws(Words) { return .success(try Named.meant(by: words, running: running) { Named.installed() }) } catch { return .failure(error) }
        }
        return try found.get()
    }

    /// The app as it runs. One with no window is opened anew, by which it shows one, as by a press of its icon in the Dock.
    private func started(_ named: Named, _ running: NSRunningApplication?, _ quiet: Bool) async throws(Words) -> NSRunningApplication {
        if let running {
            let id = running.processIdentifier
            if await off({ Self.window(of: id, inSight: !quiet) }) != nil { return running }
        }
        guard let place = named.place else { throw Words("\(named.names.first ?? named.id) has no window, and nobody knows where it stands") }
        return try await Self.app(named, quiet) { how in try await NSWorkspace.shared.openApplication(at: place, configuration: how) }
    }

    /// The app itself as it is answered, and not looked up by its number: the system may not know that one yet.
    private static func app(
        _ named: Named, _ quiet: Bool, _ opened: @escaping @Sendable (NSWorkspace.OpenConfiguration) async throws -> NSRunningApplication
    ) async throws(Words) -> NSRunningApplication {
        do {
            let app = try await within(starting) {
                let how = NSWorkspace.OpenConfiguration()
                (how.activates, how.addsToRecentItems) = (!quiet, false)
                return try await opened(how)
            }
            guard !app.isTerminated else { throw Words("it ended at once") }
            return app
        } catch {
            let why = error is Late ? "the system may be asking the person about it" : (error as? Words)?.said ?? error.localizedDescription
            throw Words("\(named.names.first ?? named.id) did not start: \(why)")
        }
    }

    /// A window of the app; `inSight`, one that is not put away in the Dock.
    private nonisolated static func window(of app: pid_t, inSight: Bool) -> Node? {
        windows(of: app).first { !(inSight && $0.flag(kAXMinimizedAttribute) == true) }
    }

    /// The one that has the keys first.
    private nonisolated static func windows(of app: pid_t) -> [Node] {
        let whole = Node(app: app)
        let first = [kAXFocusedWindowAttribute, kAXMainWindowAttribute].compactMap(whole.node)
        return (first + whole.nodes(kAXWindowsAttribute, most: 100)).filter { $0.string(kAXRoleAttribute) == kAXWindowRole }
    }

    /// The app comes in front, with the `keys` or without, or it is said why not. `works`: something is done there next.
    func comes(_ app: NSRunningApplication, keys: Bool = true, works: Bool = true) async throws(Words) {
        do throws(Untaken) { try await toFront(app, field: false, keys: keys, works: works) } catch {
            throw Words(error == .away ? "the app did not come to the front" : "the window over the app still has the keys")
        }
    }
}
