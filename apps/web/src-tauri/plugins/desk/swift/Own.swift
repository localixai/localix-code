// Localix Code's own pages in a browser. In one an agent would answer its own questions, and read what is said in the person's other chats: nothing is done there for it by any way, and
// nothing of it is told it.
import AppKit
import ApplicationServices

@available(macOS 13, *)
enum Own {
    static let words = Words("this page is Localix Code itself: nothing is read or done in it from here")
    private static let hosts: Set = ["code.localix.ai", "id.localix.ai"]

    static func has(_ address: String?) -> Bool {
        address.flatMap { URL(string: $0)?.host?.lowercased() }.map(hosts.contains) == true
    }

    /// Whether a control stands in one.
    static func isIn(_ node: Node) -> Bool {
        let isPage = { (node: Node) in node.string(kAXRoleAttribute) == "AXWebArea" }
        let page = isPage(node) ? node : node.upwards().first(where: isPage)
        return has(page.flatMap(Round.address))
    }

    /// Whether a window shows one: only a browser's does, and some browsers tell the address of the page as their window's own.
    static func isShown(in window: Node, of app: String?) -> Bool {
        guard isBrowser(app) else { return false }
        if let told = window.string(kAXDocumentAttribute), !told.isEmpty { return has(told) }
        return has(Round.page(in: window).flatMap(Round.address))
    }

    private static let page = URL(string: "https://localix.ai")
    private static let known = Known()

    /// The apps that open a page, asked of the system once in a while: the person may bring another.
    static func isBrowser(_ app: String?) -> Bool {
        guard let app else { return false }
        return known.has(app) {
            Set((page.map(NSWorkspace.shared.urlsForApplications(toOpen:)) ?? []).compactMap { Bundle(url: $0)?.bundleIdentifier?.lowercased() })
        }
    }

    private final class Known: @unchecked Sendable {
        private let lock = NSLock()
        private var (all, since) = (Set<String>(), ContinuousClock.Instant?.none)

        func has(_ app: String, _ read: () -> Set<String>) -> Bool {
            lock.withLock {
                if since.map({ $0.duration(to: .now) > .seconds(600) }) ?? true { (all, since) = (read(), .now) }
                return all.contains(app.lowercased())
            }
        }
    }
}
