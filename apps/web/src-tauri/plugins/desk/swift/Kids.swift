// What stands in an element, as far as a person would look: of a list as long as an address book, what is shown of it.
import ApplicationServices

@available(macOS 13, *)
enum Kids {
    /// They stand by themselves, whatever an app has inside of them.
    static let leaves: Set = [
        kAXButtonRole, kAXCheckBoxRole, kAXRadioButtonRole, kAXStaticTextRole, kAXSliderRole, kAXIncrementorRole,
        kAXTextFieldRole, kAXTextAreaRole, kAXComboBoxRole, kAXMenuButtonRole, kAXColorWellRole, kAXProgressIndicatorRole,
        kAXLevelIndicatorRole, kAXDisclosureTriangleRole, "AXDateTimeArea",
    ]

    /// They belong to the window and not to what it shows.
    static let frame: Set = [
        kAXScrollBarRole, kAXSplitterRole, kAXGrowAreaRole, kAXRulerRole, kAXRulerMarkerRole, kAXHelpTagRole, kAXMatteRole,
        kAXColumnRole, kAXValueIndicatorRole, kAXHandleRole,
    ]

    /// `all`: what is scrolled away too.
    static func of(_ facts: Facts, all: Bool) -> [Node] { told(facts, all: all).nodes }

    /// So many rows of one list are gone through at most.
    private static let most = 1000

    /// `more`: so many of them there are beside, which `all` tells as far as anybody goes through a list.
    static func told(_ facts: Facts, all: Bool) -> (nodes: [Node], more: Int) {
        let node = facts.node
        switch facts.role {
        case kAXTableRole, kAXOutlineRole:
            let shown = all ? [] : node.nodes(kAXVisibleRowsAttribute, most: 200)
            let rows = shown.isEmpty ? node.nodes(kAXRowsAttribute, most: all ? most : 200) : shown
            let head = node.node(kAXHeaderAttribute).map { [$0] } ?? []
            if rows.isEmpty { return children(of: node, most: 500) }
            return (menu(over: node) + head + rows, max(0, node.count(kAXRowsAttribute) - rows.count))
        case kAXListRole, kAXGridRole:
            let shown = all ? [] : node.nodes(kAXVisibleChildrenAttribute, most: 200)
            let kids = shown.isEmpty ? node.nodes(kAXChildrenAttribute, most: most) : menu(over: node, but: shown) + shown
            return (kids, max(0, node.count(kAXChildrenAttribute) - kids.count))
        default:
            return children(of: node, most: most)
        }
    }

    private static func children(of node: Node, most: Int) -> (nodes: [Node], more: Int) {
        let kids = node.nodes(kAXChildrenAttribute, most: most)
        return (kids, kids.count < most ? 0 : max(0, node.count(kAXChildrenAttribute) - kids.count))
    }

    /// The menu that a right click has opened on a list: it is told after all of the list's rows, and is none of them.
    private static func menu(over list: Node, but told: [Node] = []) -> [Node] {
        guard Window.hasMenu(of: list.owner) else { return [] }
        return list.last(kAXChildrenAttribute, most: 3).filter { $0.string(kAXRoleAttribute) == kAXMenuRole && !told.contains($0) }
    }
}
