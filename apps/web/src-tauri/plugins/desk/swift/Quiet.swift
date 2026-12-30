// Hears an app for as long as its window is worked in: that it is done with what was asked of it (`Hush.swift`), and that
// something in it has changed. One listener a window, made once: what makes a noise by itself is known by then.
import ApplicationServices
import Foundation

@available(macOS 13, *)
@MainActor
final class Quiet {
    private nonisolated static let changes = [
        kAXFocusedUIElementChangedNotification, kAXFocusedWindowChangedNotification, kAXWindowCreatedNotification,
        kAXSheetCreatedNotification, kAXCreatedNotification, kAXUIElementDestroyedNotification, kAXValueChangedNotification,
        kAXTitleChangedNotification, kAXLayoutChangedNotification, kAXMenuOpenedNotification, kAXMenuClosedNotification,
        kAXRowCountChangedNotification, kAXSelectedRowsChangedNotification, "AXLoadComplete",
    ]

    /// The system's own name for one who listens, which any thread may use.
    private struct Ear: @unchecked Sendable { let raw: AXObserver }

    private let app: pid_t
    private var ear: Ear?
    private var hush = Hush()
    private var windows: [CGWindowID: CGRect] = [:]
    /// The app is told what is listened to: some trips to it, once.
    private var ready: Task<Void, Never>?
    /// When the last thing was done.
    private var acted: ContinuousClock.Instant?
    /// When the last press that may lead to another page was done; none, that page has been read.
    private var led: ContinuousClock.Instant?
    /// When text was put in last; none, what came of it has been waited for.
    private var wrote: ContinuousClock.Instant?
    /// How often it told of a change.
    private(set) var told = 0

    /// Listens to the app until `stop`.
    init(to app: pid_t) {
        self.app = app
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
        wrote = nil
        windows = await seen()
        hush.begins(.now)
    }

    /// Until the app has reacted and is still, and no longer than anybody waits. `writes`: text alone was put in, and the rest of
    /// the wait is for who reads.
    func settled(writes: Bool = false) async {
        let done = ContinuousClock.now
        acted = done
        wrote = writes ? done : nil
        while done.duration(to: .now) < Hush.most, !Task.isCancelled {
            guard hush.isStill(.now, done: done, writes: writes) else {
                try? await Task.sleep(for: .milliseconds(10))
                continue
            }
            // A sheet may have opened with no word of it.
            let now = await seen()
            if now == windows { break }
            windows = now
            hush.changed(.now)
        }
    }

    /// Before all of it is read: a press that has just been done may still bring another page. Any other time, at once.
    func rested() async {
        let (led, wrote) = (led, wrote)
        guard let from = [led, wrote].compactMap(\.self).max() else { return }
        (self.led, self.wrote) = (nil, nil)
        hush.goesOn()
        while from.duration(to: .now) < Hush.most, !Task.isCancelled,
            !((led.map { hush.isRested(.now, done: $0) } ?? true) && (wrote.map { hush.isStill(.now, done: $0) } ?? true))
        {
            try? await Task.sleep(for: .milliseconds(10))
        }
        hush.ends()
    }

    /// It was pressed, and may go elsewhere by that.
    func leads() { led = acted }

    /// What it tells from now on is of its own making; after a text it is still of that, until who reads has waited for it.
    func ends() { if wrote == nil { hush.ends() } }

    /// Until something has changed since it had told so often, or for so long.
    func changes(since: Int, within: Duration) async {
        _ = await Paste.until(within: within) { told != since }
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
