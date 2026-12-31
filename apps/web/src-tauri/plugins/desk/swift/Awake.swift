// What has the focus in an app, one that has to be woken first among them: an app built on Chromium tells of its controls
// only once it is asked to, and draws up what it tells for a moment after.
import AppKit
import ApplicationServices

@available(macOS 13, *)
@MainActor
enum Awake {
    /// Those that were woken by us: one is waited for once in its life.
    private static var woken: Set<pid_t> = []
    /// Those that answer at once and tell of nothing, as they were asked last.
    private static var mute: Set<pid_t> = []

    /// Any app answers by then, if it has anything in focus.
    private static let moment = Duration.milliseconds(200)
    /// Chrome needs two seconds, once.
    private static let waking = Duration.seconds(3)

    /// None, where the app has nothing in focus, or does not tell. Throws `.silent` alone.
    static func focus(in app: NSRunningApplication) async throws(Field.Refusal) -> Node? {
        let id = app.processIdentifier
        let first = try await focus(in: id, within: moment)
        let sleeps = sleeps(app)
        if let first {
            if await !off({ hollow(first, page: !sleeps) }) {
                // The field for the address tells of itself while the page under it sleeps still.
                if sleeps {
                    await Field.wake(id)
                    woken.insert(id)
                }
                return first
            }
            // A page of any app is drawn up as it is first asked about.
            if !sleeps {
                _ = await Paste.until(within: moment * 2) { await !off { hollow(first, page: true) } }
                return first
            }
        }
        if Task.isCancelled { return nil }
        await Field.wake(id)
        guard sleeps else { return try await focus(in: id, within: moment) }
        woken.insert(id)
        var found = first
        _ = await Paste.until(within: waking) {
            let now = await off { () -> Node? in
                guard let node = try? Field.focus(in: id) else { return nil }
                return hollow(node, page: false) ? nil : node
            }
            found = now ?? found
            return now != nil
        }
        return found
    }

    /// It was never asked, and tells of its controls only a moment after it is.
    static func sleeps(_ app: NSRunningApplication) -> Bool { !woken.contains(app.processIdentifier) && built(app) }

    /// It has said by now that it tells of nothing, and waking it will not change that: what is chosen there is known only by a copy.
    static func isMute(_ app: NSRunningApplication) -> Bool { mute.contains(app.processIdentifier) && !built(app) }

    private static func focus(in id: pid_t, within time: Duration) async throws(Field.Refusal) -> Node? {
        var last: Result<Node, Field.Refusal> = .failure(.asleep)
        mute.remove(id)
        _ = await Paste.until(within: time) {
            last = await off { () -> Result<Node, Field.Refusal> in
                do throws(Field.Refusal) { return .success(try Field.focus(in: id)) } catch { return .failure(error) }
            }
            if case .failure(.asleep) = last { mute.insert(id) } else { mute.remove(id) }
            return (try? last.get()) != nil
        }
        switch last {
        case let .success(node): return node
        case .failure(.silent): throw .silent
        case .failure: return nil
        }
    }

    /// The window, or a page with nothing in it: what one that sleeps has in focus. `page`: that alone.
    private nonisolated static func hollow(_ node: Node, page: Bool) -> Bool {
        guard let role = node.string(kAXRoleAttribute) else { return !page }
        return (role == kAXWindowRole && !page) || (role == "AXWebArea" && node.nodes(kAXChildrenAttribute, most: 1).isEmpty)
    }

    /// Built on Chromium, which names its framework after the app.
    private static func built(_ app: NSRunningApplication) -> Bool {
        guard let inside = app.bundleURL?.appendingPathComponent("Contents/Frameworks").path,
              let all = try? FileManager.default.contentsOfDirectory(atPath: inside) else { return false }
        return all.contains { $0.hasSuffix(" Framework.framework") }
    }
}
