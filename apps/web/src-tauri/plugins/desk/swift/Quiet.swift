// Hears an app for as long as its window is worked in: that it is done with what was asked of it (`Hush.swift`), and that
// something in it has changed. One listener a window, made once: what makes a noise by itself is known by then.
import AppKit
import ApplicationServices

@available(macOS 13, *)
@MainActor
final class Quiet {
    private nonisolated static let changes = [
        kAXFocusedUIElementChangedNotification, kAXFocusedWindowChangedNotification, kAXWindowCreatedNotification,
        kAXSheetCreatedNotification, kAXCreatedNotification, kAXUIElementDestroyedNotification, kAXValueChangedNotification,
        kAXTitleChangedNotification, kAXLayoutChangedNotification, kAXMenuOpenedNotification, kAXMenuClosedNotification,
        kAXRowCountChangedNotification, kAXSelectedRowsChangedNotification, kAXSelectedTextChangedNotification, "AXLoadComplete",
    ]

    /// Until when what was done is waited for before the next step.
    enum Until {
        /// All of it is there.
        case still
        /// The text is taken.
        case taken
        /// It came to something: what follows finds its control anew.
        case begun
        /// Nothing of it: the next field of a form is written, and all of them are looked at with the last.
        case written
    }

    /// The system's own name for one who listens, which any thread may use.
    private struct Ear: @unchecked Sendable { let raw: AXObserver }

    private let app: pid_t
    private var ear: Ear?
    private var hush: Hush
    private var windows: [CGWindowID: CGRect] = [:]
    /// The app is told what is listened to: some trips to it, once.
    private var ready: Task<Void, Never>?
    /// When the last thing was done.
    private var acted: ContinuousClock.Instant?
    /// When the last press that may lead to another page was done; none, that page has been read.
    private var led: ContinuousClock.Instant?
    /// That press was in a page.
    private var inPage = true
    /// When the last thing was done that the next step did not wait for all of; none, it has been waited for.
    private var owed: (since: ContinuousClock.Instant, after: Until)?
    /// How often it told of a change.
    private(set) var told = 0
    /// How often by the last answer about it: what has changed since nobody has read, however soon after it they ask for a change.
    private var answered = 0

    /// Listens to the app until `stop`.
    init(to app: pid_t) {
        self.app = app
        hush = Hush(isOfPrograms: NSRunningApplication(processIdentifier: app)?.bundleIdentifier == Front.settings)
        var made: AXObserver?
        let hears: AXObserverCallback = { _, element, change, to in
            guard let to else { return }
            let quiet = Unmanaged<Quiet>.fromOpaque(to).takeUnretainedValue()
            let source = Hush.Source(change: change as String, of: Int(bitPattern: CFHash(element)))
            // It is told where it was put to listen: on the main thread.
            MainActor.assumeIsolated { quiet.hears(source) }
        }
        guard AXObserverCreate(app, hears, &made) == .success, let made else { return }
        let ear = Ear(raw: made)
        self.ear = ear
        CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(made), .commonModes)
        let to = UInt(bitPattern: Unmanaged.passUnretained(self).toOpaque())
        ready = Task {
            await off {
                let whole = Node(app: app)
                for change in Self.changes {
                    let error = whole.there {
                        AXObserverAddNotification(ear.raw, whole.raw, change as CFString, UnsafeMutableRawPointer(bitPattern: to))
                    }
                    // One that hangs would be asked for each in turn.
                    if error == .cannotComplete { break }
                }
            }
        }
    }

    private func hears(_ source: Hush.Source) {
        told += 1
        hush.heard(source, .now)
    }

    /// Something is about to be done in the app.
    func begins() async {
        await ready?.value
        owed = nil
        windows = await seen()
        hush.begins(.now)
    }

    /// Until the app has reacted, and no longer than anybody waits; short of `still`, the rest of the wait is for who needs it.
    /// `shows`: what the control and its page say themselves, since not every app tells of it.
    func settled(_ until: Until = .still, shows: Pressed? = nil) async {
        let done = ContinuousClock.now
        acted = done
        owed = until == .still ? nil : (done, until)
        var shows = until == .begun ? shows : nil
        while done.duration(to: .now) < Hush.most, !Task.isCancelled {
            if let now = shows, await off({ now.shows }) {
                hush.changed(.now)
                shows = nil
            }
            guard isOver(until, done) else {
                try? await Task.sleep(for: .milliseconds(10))
                continue
            }
            // A sheet may have opened with no word of it.
            let now = await seen()
            if now == windows { break }
            windows = now
            hush.changed(.now)
        }
        if owed != nil { hush.isLeft(.now) }
    }

    private func isOver(_ until: Until, _ done: ContinuousClock.Instant) -> Bool {
        switch until {
        case .still: hush.isStill(.now, done: done)
        case .taken: hush.isStill(.now, done: done, writes: true)
        case .begun: hush.hasBegun(.now, done: done)
        case .written: true
        }
    }

    /// Until all is there of a press that the next step was not to wait for: before what is done where the keys, the selection or a
    /// list are by then. Any other time, at once; a text that was taken holds up nothing but a reader.
    func stills() async {
        guard let owed, owed.after == .begun else { return }
        self.owed = nil
        while owed.since.duration(to: .now) < Hush.most, !Task.isCancelled, !hush.isStill(.now, done: owed.since) {
            try? await Task.sleep(for: .milliseconds(10))
        }
        hush.ends()
    }

    /// Before all of it is read: a press that has just been done may still bring another page. Any other time, at once.
    func rested() async {
        let (led, owed) = (led, owed?.since)
        guard let from = [led, owed].compactMap(\.self).max() else { return }
        (self.led, self.owed) = (nil, nil)
        hush.goesOn()
        while from.duration(to: .now) < Hush.most, !Task.isCancelled,
            !((led.map { hush.isRested(.now, done: $0, inPage: inPage) } ?? true) && (owed.map { hush.isStill(.now, done: $0) } ?? true))
        {
            try? await Task.sleep(for: .milliseconds(10))
        }
        hush.ends()
    }

    /// The app has told of nothing that came of what was done last.
    var isIdle: Bool { hush.isIdle }

    /// It was pressed, and may go elsewhere by that. `inPage`: or nobody knows.
    func leads(inPage: Bool = true) { (led, self.inPage) = (acted, inPage) }

    /// What it tells from now on is of its own making; where not all was waited for it is still of that, until somebody has.
    func ends() { if owed == nil { hush.ends() } }

    /// Until something has changed since it had told so often, or for so long.
    func changes(since: Int, within: Duration) async {
        _ = await Paste.until(within: within) { told != since }
    }

    /// It was read as it stood when it had told `since` often; after an act, as it stands now.
    func answers(since: Int? = nil) { answered = since ?? told }

    /// Until something has changed since the last answer, or for so long: whether it has.
    func changes(within: Duration) async -> Bool {
        await changes(since: answered, within: within)
        defer { answered = told }
        return told != answered
    }

    /// Nothing is told of it after this, so it may go.
    func stop() {
        if let ear { CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(ear.raw), .commonModes) }
        ear = nil
    }

    /// The app's windows on the screen, and where each stands.
    private func seen() async -> [CGWindowID: CGRect] {
        let app = app
        return await off {
            let own = Window.shown().filter { $0.owner == app }
            return Dictionary(own.map { ($0.id, $0.frame) }, uniquingKeysWith: { one, _ in one })
        }
    }
}
