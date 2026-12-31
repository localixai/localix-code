// The walk through a window that an outline is told of and words are looked for in: each control in its place, with what is
// in sight, what lies over the rest, and what a page calls it.
import ApplicationServices

@available(macOS 13, *)
struct Walk {
    private(set) var refs: Refs
    private(set) var items: [Item] = []
    private(set) var page: Node?
    /// What is scrolled away too.
    private let all: Bool
    private let mute: Bool
    private var limit = Limit(.milliseconds(2500), 6000)
    private var told = 0
    /// An app may name one element under several others: it is told where it was met first.
    private var met: Set<Node> = []
    /// So many controls are told of: a page that is read has room for no more, and one that is looked for may be the last.
    private let most: Int
    /// Words that are looked for: the walk is over once it has met them.
    private let wanted: Wanted?
    private(set) var found = false
    /// A list had more than it was asked for, which only a walk of `all` tells.
    private(set) var isCut = false
    /// The window has more than anybody goes through at once.
    var isOver: Bool { limit.over || told >= most }
    /// Names that are looked for: of a page that finds them itself only what they stand in is walked.
    private let names: [String]
    /// A page was walked so.
    private(set) var isShort = false

    init(_ refs: Refs, all: Bool, mute: Bool, most: Int = Element.most, wanted: Wanted? = nil, names: [String] = []) {
        (self.refs, self.all, self.mute, self.most, self.wanted, self.names) = (refs, all, mute, most, wanted, names)
    }

    /// All of a window, after one the app has opened over it, which is to be answered first.
    mutating func whole(_ root: Node, of app: Node) {
        if let over = app.node(kAXFocusedWindowAttribute), over != root, over.flag(kAXModalAttribute) == true { window(over, over: true) }
        // What a page has drawn over itself may stand at the end of all its elements.
        if let over = Drawn.over(in: root.owner) { items += item(over, Sight(clip: root.frame, dialog: false, inPage: true)).map { [$0] } ?? [] }
        window(root, over: false)
    }

    /// One control, with what stands in it.
    mutating func one(_ node: Node) -> Item? { item(node, Sight(clip: nil, dialog: false)) }

    /// What it is, in a page's words. What an app drew itself may say that it can be pressed, and no more.
    static func role(of facts: Facts) -> String? {
        let isDrawn = [kAXGroupRole, kAXUnknownRole, kAXImageRole].contains(facts.role)
        return isDrawn && facts.node.actions.contains(kAXPressAction) ? "button" : Item.role(facts.role, facts.subrole)
    }

    /// A push button is as large as its words; one that is a whole line of a list opens what the line is of.
    static func isLine(_ frame: CGRect) -> Bool { frame.width >= 300 && (32 ... 72).contains(frame.height) }

    private static let texts: Set = [kAXContentListSubrole, kAXDefinitionListSubrole, "AXDescriptionList"]

    /// The parts of a window's own frame: to close it is no use of it.
    private static let buttons: Set = [
        kAXCloseButtonSubrole, kAXMinimizeButtonSubrole, kAXZoomButtonSubrole, kAXFullScreenButtonSubrole,
    ]

    mutating func window(_ node: Node, over: Bool) {
        guard let facts = Facts(node) else { return }
        let isWindow = facts.role == kAXWindowRole
        let dialog = over || facts.isDialog || (isWindow && node.flag(kAXModalAttribute) == true)
        guard isWindow else { return items += item(node, Sight(clip: nil, dialog: dialog)).map { [$0] } ?? [] }
        var more = 0
        let kids = self.kids(of: facts, Sight(clip: facts.frame, dialog: dialog), &more)
        items += over ? [Item(role: "dialog", name: facts.name, dialog: true, kids: kids)] : kids
    }

    /// What is known of a place before what stands in it is looked at.
    private struct Sight {
        /// What of the screen it is seen through.
        var clip: CGRect?
        var dialog: Bool
        /// That dialog says it keeps nobody from the rest.
        var isLoose = false
        /// It stands in a page, and not in what a browser shows round one.
        var inPage = false
        /// It stands in a list to pick from: what says something there is one to pick, though it calls itself words.
        var isPicked = false
        /// Of a page that found the names itself: what they stand in. None, all of it is walked.
        var only: Set<Node>?
        var deep = 0

        func shows(_ frame: CGRect?) -> Bool {
            guard let clip, let frame else { return true }
            return frame.width > 0 && frame.height > 0 && frame.intersects(clip)
        }
    }

    /// `more`: so many of them are left out.
    private mutating func kids(of facts: Facts, _ sight: Sight, _ more: inout Int) -> [Item] {
        var (kids, left) = Kids.told(facts, all: all)
        if left > 0 { (isCut, more) = (true, left) }
        if let only = sight.only { kids = kids.filter(only.contains) }
        if facts.role == kAXMenuRole { kids = Self.shown(kids, at: \.frame) }
        // A sheet lies over the rest, and is told first.
        let sheets = facts.role == kAXWindowRole ? kids.filter { $0.string(kAXRoleAttribute) == kAXSheetRole } : []
        return (sheets + kids.filter { !sheets.contains($0) }).compactMap { item($0, sight) }
    }

    /// A command that shows only while Option is held stands in the very place of the one it is instead of, after it.
    static func shown<T>(_ all: [T], at frame: (T) -> CGRect?) -> [T] {
        var last: CGRect?
        return all.filter { one in
            let now = frame(one)
            defer { last = now }
            return now == nil || now?.isEmpty == true || now != last
        }
    }

    private mutating func item(_ node: Node, _ sight: Sight) -> Item? {
        guard !found, sight.deep < 80, told < most, limit.spend(), met.insert(node).inserted, let facts = Facts(node), !Kids.frame.contains(facts.role),
              !Self.buttons.contains(facts.subrole ?? "") else { return nil }
        // A menu in an open one tells of its commands before it is opened, and stands nowhere.
        if facts.role == kAXMenuRole, let frame = facts.frame, frame.height <= 1 { return nil }
        var sight = sight
        sight.deep += 1
        sight.inPage = sight.inPage || facts.role == "AXWebArea"
        if !sight.dialog, covers(facts, inPage: sight.inPage) {
            (sight.dialog, sight.isLoose) = (true, sight.inPage && facts.node.flag(kAXModalAttribute) != true)
        }
        // It lies over what it stands in, and is not cut by that.
        if sight.inPage, facts.isDialog || facts.role == kAXMenuRole { sight.clip = page?.frame ?? sight.clip }
        var item = Item(role: sight.isPicked && facts.role == kAXStaticTextRole ? "option" : Self.role(of: facts), name: facts.label)
        item.leads = facts.role == kAXButtonRole && facts.frame.map(Self.isLine) == true
        (item.away, item.dialog, item.isLoose) = (!sight.shows(facts.frame), sight.dialog, sight.isLoose)
        if facts.role == "AXWebArea" {
            if page == nil { page = node }
            if !names.isEmpty, let ways = Called.ways(to: names, in: node) { (sight.only, isShort) = (ways, true) }
        } else if item.role.map(Item.filled.contains) == true {
            // It is called by all the words in it.
            sight.only = nil
        }
        fill(&item, facts)
        if let wanted { found = wanted.isSaid(by: item) || (facts.role == "AXWebArea" && Self.says(wanted, page: node)) }
        if item.role != nil, item.role != "group" || !item.name.isEmpty {
            told += 1
            item.ref = refs.ref(for: node)
        }
        if facts.role == kAXScrollAreaRole, let frame = facts.frame { sight.clip = sight.clip?.intersection(frame) ?? frame }
        // A list of a page's text says so itself. One to pick from may have its lines in groups.
        sight.isPicked = facts.role == kAXListRole ? !Self.texts.contains(facts.subrole ?? "") : sight.isPicked && facts.role == kAXGroupRole
        item.kids = under(facts, sight, &item.more)
        return item
    }

    /// All of a page's words come in one trip.
    private static func says(_ wanted: Wanted, page: Node) -> Bool { Marks(page).map { wanted.isIn($0.text($0.all)) } == true }

    /// It is a question to be answered before the rest. A browser's bar over a page calls itself one too, and says that it
    /// keeps nobody from the page; a page's own often says so and lies over all of it.
    private func covers(_ facts: Facts, inPage: Bool) -> Bool {
        facts.isDialog && (inPage || facts.node.flag(kAXModalAttribute) != false)
    }

    private func fill(_ item: inout Item, _ facts: Facts) {
        let value = facts.value
        if facts.isToggle {
            if value == "true" { item.states.append(item.role == "tab" ? "selected" : "checked") }
            if value == "mixed" { item.states.append("mixed") }
        } else if facts.role == kAXStaticTextRole {
            // Words are what they say, whatever they are called.
            if let value, value.says { item.name = value }
        } else if item.role == "text" {
            item.name = [item.name, value ?? ""].filter { !$0.isEmpty }.joined(separator: " ")
        } else if !(mute && facts.isText) {
            item.value = value
        }
        if !facts.enabled { item.states.append("disabled") }
        if facts.focused { item.states.append("focused") }
        if facts.selected, !item.states.contains("selected") { item.states.append("selected") }
        if facts.expanded { item.states.append("expanded") }
    }

    private mutating func under(_ facts: Facts, _ sight: Sight, _ more: inout Int) -> [Item] {
        // The list of one that is open; a closed one may tell of its list too, which stands nowhere.
        if facts.role == kAXPopUpButtonRole || facts.role == kAXMenuButtonRole || facts.role == kAXComboBoxRole {
            let open = facts.node.nodes(kAXChildrenAttribute, most: 5).compactMap { Facts($0) }.filter {
                [kAXMenuRole, kAXListRole, kAXScrollAreaRole].contains($0.role) && ($0.frame?.height ?? 0) > 1
            }
            return open.compactMap { item($0.node, Sight(clip: nil, dialog: sight.dialog, deep: sight.deep)) }
        }
        // A button with no name of its own has it in the words inside.
        if Kids.leaves.contains(facts.role), !(facts.role == kAXButtonRole && facts.name.isEmpty) { return [] }
        return kids(of: facts, sight, &more)
    }
}
