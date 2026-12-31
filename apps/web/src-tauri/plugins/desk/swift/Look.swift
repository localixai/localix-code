// Where the person is in the app in front, as the page has it (`packages/ui/src/spot/spot.ts`): the control in focus and
// what it stands in, what is chosen there, the window. A control's part is put to its role by `src/ask.rs`.
import AppKit
import ApplicationServices
import Foundation

/// The answer to `look`.
@available(macOS 13, *)
struct Look: Encodable, Sendable {
    struct App: Encodable, Sendable {
        let id, name: String

        init(_ app: NSRunningApplication) { (id, name) = (app.bundleIdentifier ?? "", app.localizedName ?? "") }
    }

    struct Window: Encodable, Sendable {
        var title = ""
        var file, address: String?
    }

    struct Control: Encodable, Sendable {
        let role: String
        let subrole: String?
        let name: String
        let value: String?
        let can: [String]
    }

    struct Chosen: Encodable, Sendable {
        var text = ""
        var editable = false
        var files: [String] = []
        var rows = 0
    }

    struct Spot: Encodable, Sendable {
        let app: App
        var window = Window()
        var path: [Control] = []
        var chosen = Chosen()
        var fields = 0
    }

    struct Place: Encodable, Sendable {
        let x, y, width, height: Double

        init(_ frame: CGRect) { (x, y, width, height) = (frame.minX, frame.minY, frame.width, frame.height) }
    }

    /// The system's own name for the window: the same while that stands, whatever it shows.
    let window: String
    var spot: Spot
    /// What a change is made to.
    var text = ""
    var place: Place?
    /// The app has not told of itself yet, and is known by its name alone.
    var late: Bool?

    /// What is chosen, of an app that shows it by a copy alone. In a terminal, which is `mute`, it is read and never put right.
    mutating func chosen(_ text: String, mute: Bool) {
        (spot.chosen.text, spot.chosen.editable) = (text, !mute)
        if !mute { self.text = text }
    }

    /// Of an app that takes longer to tell of itself than a person waits for a window; `place`: where the system has it stand.
    static func early(at app: NSRunningApplication, _ place: CGRect?) -> Look {
        Look(window: "", spot: .init(app: .init(app)), place: place.map(Place.init), late: true)
    }
}

/// What is asked of the app for it, off the main thread.
@available(macOS 13, *)
struct Round: Sendable {
    /// The focus and what it stands in, outwards.
    private(set) var all: [Facts] = []
    private(set) var path: [Look.Control] = []
    private(set) var window = Look.Window()
    /// The page the focus is in, not one inside of it.
    private(set) var page: Node?
    private(set) var fields = 0
    /// Rows that are chosen, or what a list has of the kind.
    private(set) var rows: [Node] = []
    /// What is selected on a page or in a control, and where it stands.
    private(set) var selected = ""
    private(set) var frame: CGRect?

    var focus: Facts? { all.first }
    var isSecret: Bool { focus?.isSecret == true }

    /// `mute`: a terminal, of which no text is told but what the person has selected.
    init(_ focus: Node?, in root: Node?, mute: Bool) {
        climb(from: focus ?? root, mute: mute)
        look(at: root)
        guard focus != nil else { return }
        choose()
        frame = frame ?? place()
        count(in: root)
    }

    private mutating func climb(from: Node?, mute: Bool) {
        var limit = Limit(.seconds(1), 64)
        var next = from
        while let node = next, limit.spend(), let facts = Facts(node) {
            if facts.role == kAXApplicationRole { break }
            if facts.role == "AXWebArea" { page = node }
            all.append(facts)
            let name = all.count == 1 ? facts.label : facts.name
            // A group with no name is left out of the path later: what can be done with it is not worth asking.
            let nobody = all.count > 1 && facts.isPlain && name.isEmpty
            let can = nobody || limit.over ? [] : Self.can(node)
            let value = mute || nobody ? nil : facts.value?.first(Field.most)
            path.append(.init(role: facts.role, subrole: facts.subrole, name: name.first(400), value: value, can: can))
            if facts.role == kAXWindowRole { break }
            next = node.node(kAXParentAttribute)
        }
    }

    private static func can(_ node: Node) -> [String] {
        let actions = Set(node.actions)
        var can: [String] = []
        if writes(node) { can.append("write") }
        if actions.contains(kAXPressAction) { can.append("press") }
        if !actions.isDisjoint(with: [kAXIncrementAction, kAXDecrementAction]) { can.append("step") }
        if !actions.isDisjoint(with: [kAXShowMenuAction, kAXPickAction]) || node.settable(kAXSelectedRowsAttribute) { can.append("choose") }
        if node.settable(kAXExpandedAttribute) || node.settable(kAXDisclosingAttribute) { can.append("unfold") }
        return can
    }

    static func writes(_ node: Node) -> Bool { node.settable(kAXValueAttribute) || node.settable(kAXSelectedTextAttribute) }

    private mutating func look(at root: Node?) {
        guard let root else { return }
        window.title = root.string(kAXTitleAttribute) ?? ""
        let shows = root.string(kAXDocumentAttribute).flatMap(URL.init(string:))
        if let shows, shows.isFileURL { window.file = shows.path }
        page = page ?? Self.page(in: root)
        window.address = page.flatMap(Self.address) ?? shows.flatMap(Self.address)
    }

    static func address(of page: Node) -> String? { (page.value(kAXURLAttribute) as? URL).flatMap(address) }

    /// Localix Code's own pages: in one an agent would answer its own questions.
    private static let ours: Set = ["code.localix.ai", "id.localix.ai"]

    /// Whether a control stands in one of them.
    static func isOurs(_ node: Node) -> Bool {
        let isPage = { (node: Node) in node.string(kAXRoleAttribute) == "AXWebArea" }
        let page = isPage(node) ? node : node.upwards().first(where: isPage)
        return page.flatMap(address).flatMap { URL(string: $0)?.host?.lowercased() }.map(ours.contains) == true
    }

    /// A page of an app's own making has an address that is nobody's.
    private static func address(_ url: URL) -> String? {
        ["http", "https"].contains(url.scheme?.lowercased()) ? url.absoluteString : nil
    }

    /// No page stands in these, and they are long.
    private static let pageless = lists.union(Kids.leaves).union(Kids.frame).union([kAXToolbarRole, kAXMenuRole, kAXTabGroupRole])

    /// The page a window shows: the nearest to it.
    static func page(in root: Node) -> Node? {
        var limit = Limit(.milliseconds(150), 300)
        var line = [root]
        while !line.isEmpty, !limit.over {
            var next: [Node] = []
            for node in line where limit.spend() {
                guard let role = node.string(kAXRoleAttribute), !pageless.contains(role) else { continue }
                if role == "AXWebArea" { return node }
                next += node.nodes(kAXChildrenAttribute, most: 50)
            }
            line = next
        }
        return nil
    }

    private static let lists: Set = [kAXTableRole, kAXOutlineRole, kAXListRole, kAXGridRole, kAXBrowserRole]

    private mutating func choose() {
        guard let focus, !focus.isSecret else { return }
        // A field says itself what is selected in it (`Field`).
        if focus.isText { return }
        selected = focus.node.string(kAXSelectedTextAttribute) ?? ""
        if selected.isEmpty, let page = nearest, let marks = Marks(page), let range = marks.selected {
            selected = marks.text(range)
            if !selected.isEmpty { frame = marks.frame(range) }
        }
        guard selected.isEmpty, let list = all.prefix(6).first(where: { Self.lists.contains($0.role) }) else { return }
        for name in [kAXSelectedRowsAttribute, kAXSelectedCellsAttribute, kAXSelectedChildrenAttribute] where rows.isEmpty {
            rows = list.node.nodes(name, most: 1000)
        }
        if let row = rows.first { frame = row.frame }
    }

    /// The page or the frame of one the focus is in.
    var nearest: Node? { all.first { $0.role == "AXWebArea" }?.node }

    /// Where the focus stands; none for what is as large as the window.
    private func place() -> CGRect? {
        guard let focus, ![kAXWindowRole, "AXWebArea", kAXScrollAreaRole, kAXSplitGroupRole].contains(focus.role) else { return nil }
        return focus.frame
    }

    /// So many are a form for sure.
    private static let enough = 50

    /// None, where it is no page, or one that does not search.
    private static func told(by page: Node, form: Bool) -> Int? {
        let asked: [String: Any] = [
            "AXSearchKey": ["AXTextFieldSearchKey"] + (form ? ["AXCheckBoxSearchKey", "AXRadioGroupSearchKey"] : []),
            "AXDirection": "AXDirectionNext", "AXResultsLimit": enough,
        ]
        return page.value("AXUIElementCountForSearchPredicate", for: asked as CFDictionary) as? Int
    }

    /// The fields of the form the focus is in, else those that are typed in, on its page or in its window.
    private mutating func count(in root: Node?) {
        let form = all.first { $0.isForm || $0.isDialog }?.node
        guard let whole = form ?? page ?? root else { return }
        // A page counts them itself, in one trip; a form may have more kinds of them than it knows by name.
        if let told = Self.told(by: whole, form: form != nil), form == nil || told > 1 { return fields = min(told, Self.enough) }
        var roles = Facts.texts.union(Facts.dates)
        if form != nil { roles.formUnion([kAXPopUpButtonRole, kAXCheckBoxRole, kAXRadioGroupRole, kAXSliderRole]) }
        var limit = Limit(.milliseconds(60), 1500)
        var next = [whole]
        var at = 0
        while at < next.count, fields < Self.enough, limit.spend() {
            let node = next[at]
            at += 1
            let told = node.many([kAXRoleAttribute, kAXChildrenAttribute])
            guard let role = told[kAXRoleAttribute] as? String else { continue }
            if roles.contains(role) { fields += 1 } else {
                // A list is long, and what is in its rows is much the same.
                let most = Self.lists.contains(role) ? 20 : 500
                next += (told[kAXChildrenAttribute] as? [AnyObject] ?? []).prefix(most).compactMap { Node($0) }
            }
        }
    }
}
