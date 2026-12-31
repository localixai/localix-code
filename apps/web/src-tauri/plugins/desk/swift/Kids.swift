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

    /// `cut`: there may be more in it, which only `all` tells.
    static func told(_ facts: Facts, all: Bool) -> (nodes: [Node], cut: Bool) {
        let node = facts.node
        switch facts.role {
        case kAXTableRole, kAXOutlineRole:
            let shown = all ? [] : node.nodes(kAXVisibleRowsAttribute, most: 200)
            let rows = shown.isEmpty ? node.nodes(kAXRowsAttribute, most: all ? 500 : 200) : shown
            let head = node.node(kAXHeaderAttribute).map { [$0] } ?? []
            return rows.isEmpty ? (node.nodes(kAXChildrenAttribute, most: 500), false) : (menu(over: node) + head + rows, !all)
        case kAXListRole, kAXGridRole:
            let shown = all ? [] : node.nodes(kAXVisibleChildrenAttribute, most: 200)
            return shown.isEmpty ? (node.nodes(kAXChildrenAttribute, most: 500), false) : (menu(over: node, but: shown) + shown, true)
        default:
            return (node.nodes(kAXChildrenAttribute), false)
        }
    }

    /// The menu that a right click has opened on a list: it is told after all of the list's rows, and is none of them.
    private static func menu(over list: Node, but told: [Node] = []) -> [Node] {
        guard Window.hasMenu(of: list.owner) else { return [] }
        return list.last(kAXChildrenAttribute, most: 3).filter { $0.string(kAXRoleAttribute) == kAXMenuRole && !told.contains($0) }
    }
}
