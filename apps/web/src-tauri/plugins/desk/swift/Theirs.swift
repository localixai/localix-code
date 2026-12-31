// What of System Settings is the person's alone to set: what an app may do, who signs in, what begins by itself. Such a page is opened and read as any other, and its rows lead
// on; its switches, and the buttons beside its lists, are not pressed: an agent would let itself in where the person was asked.
import ApplicationServices
import Foundation

@available(macOS 13, *)
enum Theirs {
    static let words = Words("this page of System Settings says what apps may do, or what begins by itself: that is the person's to set. It is open before them: tell them what to switch")

    /// Its pages, by what the sidebar calls them for the system, in whatever language the person reads.
    private static let pages = ["PrivacySecurity", "Users-Groups", "Touch-ID", "Passwords", "Profiles"]
    /// What stands on the page of what begins by itself, which is a page of General's.
    private static let begun = "background-"
    private static let general = "GeneralSettings"
    private static let pressed: Set = [kAXCheckBoxRole, kAXRadioButtonRole, kAXPopUpButtonRole, kAXMenuButtonRole, kAXButtonRole]
    /// So much of its pane a row that leads on is wide; a switch and the buttons under a list are not.
    private static let wide = 0.6

    /// Whether a press on `node` sets something there.
    static func isSet(_ node: Node, in window: Node) -> Bool {
        guard let role = node.string(kAXRoleAttribute), pressed.contains(role), !leads(node, role) else { return false }
        return isOpen(in: window)
    }

    /// Whether such a page is the one that is open: there the keys that press what has the focus are not pressed either.
    static func isOpen(in window: Node) -> Bool {
        guard let page = page(in: window) else { return false }
        if pages.contains(where: page.contains) { return true }
        return page.contains(general) && has(begun, in: window)
    }

    private static func leads(_ node: Node, _ role: String) -> Bool {
        guard role == kAXButtonRole, let own = node.frame else { return false }
        let pane = node.upwards().first { $0.string(kAXRoleAttribute) == kAXScrollAreaRole }?.frame
        // One of the toolbar's goes back.
        return pane.map { own.width >= $0.width * wide } ?? true
    }

    /// What the row that is chosen in the sidebar is called for the system.
    private static func page(in window: Node) -> String? {
        let sidebar = first(in: window, most: 60) { $0.string(kAXRoleAttribute) == kAXOutlineRole }
        guard let row = sidebar?.nodes(kAXSelectedRowsAttribute, most: 1).first else { return nil }
        return first(in: row, most: 20) { $0.string(kAXIdentifierAttribute)?.contains(".") == true }?.string(kAXIdentifierAttribute)
    }

    private static func has(_ name: String, in window: Node) -> Bool {
        first(in: window, most: 600) { $0.string(kAXIdentifierAttribute)?.hasPrefix(name) == true } != nil
    }

    /// The nearest to `root` that is so.
    private static func first(in root: Node, most: Int, _ isIt: (Node) -> Bool) -> Node? {
        var (line, limit) = ([root], Limit(.milliseconds(400), most))
        while !line.isEmpty {
            var next: [Node] = []
            for node in line where limit.spend() {
                if isIt(node) { return node }
                next += node.nodes(kAXChildrenAttribute, most: 100)
            }
            if limit.over { return nil }
            line = next
        }
        return nil
    }
}
