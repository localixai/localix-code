// A window's controls and words as an outline tells them, in the web's words for what they are, so that one that reads pages
// reads any app. What was walked is a tree of items; what is told of it is worked out here, and asks nobody.
import ApplicationServices

struct Item: Equatable, Sendable {
    /// None: it only stands round others.
    var role: String?
    var name = ""
    var value: String?
    var states: [String] = []
    var ref: String?
    /// It is scrolled away.
    var away = false
    /// It is in a question that lies over the window.
    var dialog = false
    /// That question says of itself that it keeps nobody from the rest.
    var isLoose = false
    /// It is a button as wide as a list, which leads on to what it names.
    var leads = false
    /// So many more stand in it than are told.
    var more = 0
    /// What its name is made of, where that is the words that stand in it.
    var parts: [String] = []
    var kids: [Item] = []

    /// What a person sets or presses, or picks of several.
    static let controls: Set = [
        "textbox", "searchbox", "combobox", "checkbox", "radio", "switch", "slider", "spinbutton", "button", "link", "tab",
        "menuitem", "option", "row", "cell", icon,
    ]
    /// One in the menu bar: a press on it shows what it has, and that is all.
    static let icon = "icon"
    /// They are known by what stands in them, where they have no name of their own.
    static let filled: Set = ["row", "cell", "option", "button", "link", "menuitem", "tab", "heading"]
    /// So many things in one that can be pressed are a page or a pane, and no button.
    private static let small = 12

    static func role(_ role: String, _ subrole: String?) -> String? { subrole.flatMap { subroles[$0] } ?? roles[role] }

    private static let subroles = [
        kAXSearchFieldSubrole: "searchbox", kAXSwitchSubrole: "switch", kAXToggleSubrole: "switch", "AXTabButton": "tab",
        "AXLandmarkForm": "form", "AXApplicationDialog": "dialog", "AXApplicationAlertDialog": "dialog",
        "AXApplicationAlert": "dialog",
    ]

    private static let roles = [
        kAXTextFieldRole: "textbox", kAXTextAreaRole: "textbox", "AXDateTimeArea": "textbox", "AXDateField": "textbox",
        "AXTimeField": "textbox", kAXComboBoxRole: "combobox", kAXPopUpButtonRole: "combobox", kAXCheckBoxRole: "checkbox",
        kAXRadioButtonRole: "radio", kAXSliderRole: "slider", kAXIncrementorRole: "spinbutton", kAXButtonRole: "button",
        kAXMenuButtonRole: "button", kAXDisclosureTriangleRole: "button", kAXColorWellRole: "button", "AXLink": "link",
        kAXMenuItemRole: "menuitem", kAXMenuBarItemRole: "menuitem", kAXRowRole: "row", kAXCellRole: "cell",
        kAXHeadingRole: "heading", kAXImageRole: "img", kAXListRole: "list", kAXBrowserRole: "list", kAXTableRole: "table",
        kAXGridRole: "table", kAXOutlineRole: "tree", kAXSheetRole: "dialog", kAXPopoverRole: "dialog",
        kAXToolbarRole: "toolbar", kAXRadioGroupRole: "group", kAXTabGroupRole: "group", kAXGroupRole: "group",
        kAXStaticTextRole: "text", kAXProgressIndicatorRole: "text", kAXLevelIndicatorRole: "text",
    ]

    /// The words in it, side by side.
    var words: String {
        var all = [name.isEmpty ? value ?? "" : name]
        if kids.isEmpty || !all[0].isEmpty { return all[0] }
        // A picture is told where there is nothing else: what a system's icon is of is no word of a row that has its own.
        all = kids.filter { $0.role != "img" }.map(\.words).filter { !$0.isEmpty }
        if all.isEmpty { all = kids.map(\.words).filter { !$0.isEmpty } }
        return all.joined(separator: role == "row" ? " | " : " ")
    }

    /// The items without the words that only say the window's `title` again; where they name what they stand in, a row
    /// that leads to the page now open, they stay.
    static func untitled(_ items: [Item], _ title: String) -> [Item] {
        items.filter { $0.role != "text" || $0.name != title }.map { item in
            guard item.role.map(filled.contains) != true else { return item }
            var item = item
            item.kids = untitled(item.kids, title)
            return item
        }
    }

    private var count: Int { kids.reduce(1) { $0 + $1.count } }

    /// The tree as it is told: a row is called by its words, which are not told again under it; words that stand together
    /// are one line; what says nothing is gone. `most`: so long a row may be called.
    func told(_ most: Int = 300) -> Item? {
        var item = self
        if role == "button", count > Self.small { (item.role, item.ref) = ("group", nil) }
        item.kids = Self.together(kids.compactMap { $0.told(most) })
        if let role = item.role, Self.filled.contains(role), item.name.isEmpty {
            item.parts = Array(kids.flatMap(\.apart).prefix(12))
            item.name = item.words.first(most)
            if !item.name.isEmpty { item.kids = item.kids.flatMap(\.unsaid) }
        }
        // A heading, or a link in one, says the same as the words it holds.
        if !item.name.isEmpty { item.kids.removeAll { $0.role == "text" && item.name.contains($0.words) } }
        switch item.role {
        case nil: return item.kids.isEmpty ? nil : item
        case "text", "heading", "img": return item.words.says || !item.kids.isEmpty ? item : nil
        case "group" where item.name.isEmpty:
            (item.role, item.ref) = (nil, nil)
            return item.kids.isEmpty ? nil : item
        case let role? where Self.controls.contains(role):
            // A row or a cell that says nothing is of no use to anybody, nor is the line between two commands of a menu.
            return item.name.isEmpty && item.kids.isEmpty && ["row", "cell", "option", "menuitem"].contains(role) ? nil : item
        default: return item.kids.isEmpty && item.name.isEmpty ? nil : item
        }
    }

    /// The words in it that stand apart from one another.
    private var apart: [String] {
        let own = (name.isEmpty ? value ?? "" : name).tidy
        return own.isEmpty ? kids.flatMap(\.apart) : role == "img" ? [] : [own.first(100)]
    }

    /// What its row's words did not tell: the controls in it.
    private var unsaid: [Item] {
        guard let role, Self.controls.contains(role), role != "cell" else { return kids.flatMap(\.unsaid) }
        return [self]
    }

    private static func together(_ items: [Item]) -> [Item] {
        var all: [Item] = []
        for item in items {
            if item.role == "text", let last = all.last, last.role == "text", last.away == item.away,
               last.words.utf16.count + item.words.utf16.count < 1500 {
                all[all.count - 1] = Item(role: "text", name: last.words + " " + item.words, away: last.away, dialog: last.dialog)
            } else {
                all.append(item)
            }
        }
        return all
    }
}

/// As a program is given it: what it has and no more, by names as short as a window is large.
extension Item: Encodable {
    private enum Key: String, CodingKey { case role = "r", name = "n", value = "v", states = "s", ref = "e", away = "a", dialog = "d", loose = "l", kids = "k" }

    func encode(to encoder: Encoder) throws {
        var all = encoder.container(keyedBy: Key.self)
        try all.encodeIfPresent(role, forKey: .role)
        if !name.isEmpty { try all.encode(name, forKey: .name) }
        if let value, !value.isEmpty { try all.encode(value.first(20000), forKey: .value) }
        if !states.isEmpty { try all.encode(states, forKey: .states) }
        try all.encodeIfPresent(ref, forKey: .ref)
        if away { try all.encode(true, forKey: .away) }
        if dialog { try all.encode(true, forKey: .dialog) }
        if dialog, isLoose { try all.encode(true, forKey: .loose) }
        if !kids.isEmpty { try all.encode(kids, forKey: .kids) }
    }
}

/// A control as a name or a ref finds it.
struct Element: Encodable, Equatable, Sendable {
    let ref: String
    var role, name: String
    var dialog: Bool?
    /// That dialog lies over the rest and leaves it in reach.
    var loose: Bool?
    var away: Bool?
    /// It is a line that leads on, and does nothing by itself.
    var leads: Bool?
    /// It is no control, and other things stand in it.
    var holds: Bool?
    /// What its name is made of, where it is of several words that stand apart.
    var parts: [String]?
    /// Where several have the name, or it has none: the words of its row, or those before it.
    var of: String?
    /// What stands in a field that has no name to go by: a file's name is one, on a Mac.
    var says: String?

    /// So many of them are told.
    static let most = 1500

    /// What is set, whose words stand before it.
    private static let set: Set = ["switch", "checkbox", "combobox", "slider", "spinbutton", "textbox"]
    private static let fields: Set = ["textbox", "searchbox", "combobox", "spinbutton"]

    static func all(of items: [Item]) -> [Element] {
        var all: [(element: Element, row: String)] = []
        func gather(_ items: [Item], row: String) {
            var before = ""
            for item in items {
                let isSet = item.role.map(set.contains) == true
                let by = row.isEmpty && isSet && item.name.isEmpty ? before : row
                if let element = Element(item), item.role.map(Item.controls.contains) == true { all.append((element, by)) }
                gather(item.kids, row: item.role == "row" ? item.name : row)
                before = item.role == "text" ? item.words : ""
            }
        }
        gather(items, row: "")
        let count = Dictionary(grouping: all, by: \.element.name).mapValues(\.count)
        return all.map { one in
            var element = one.element
            if element.name.isEmpty || count[element.name, default: 0] > 1, !one.row.isEmpty, one.row != element.name { element.of = one.row.first(80) }
            return element
        }
    }

    /// Where there are more than are told, those that have a name that is looked for come first, each still in its order.
    static func first(_ all: [Element], by names: [String]) -> [Element] {
        let names = names.filter { !$0.tidy.isEmpty }
        guard !names.isEmpty, all.count > most else { return all }
        let has = { (one: Element) in names.contains { one.has($0) } }
        return all.filter(has) + all.filter { !has($0) }
    }

    /// Its name, or what it says, has that in it.
    func has(_ name: String) -> Bool { "\(self.name)\n\(says ?? "")".lowercased().contains(name.tidy.lowercased()) }

    /// What is no control but says `name`, and nothing more: the innermost of each. `among`: other words too, if they are few
    /// enough to be a line. Of the tree as it was walked.
    static func saying(_ name: String, among: Bool = false, in items: [Item]) -> [Element] {
        let wanted = name.tidy.lowercased()
        guard !wanted.isEmpty else { return [] }
        return items.flatMap { item in
            let inside = saying(name, among: among, in: item.kids)
            guard inside.isEmpty, let role = item.role, !Item.controls.contains(role) else { return inside }
            let words = item.words.tidy.lowercased()
            guard words == wanted || (among && words.utf16.count <= 200 && words.contains(wanted)),
                  var element = Element(item) else { return inside }
            (element.role, element.name) = ("text", item.words.tidy)
            if !item.kids.isEmpty { element.holds = true }
            return [element]
        }
    }

    /// What is called that and nothing more, a control or words alone; else a line that says it among others.
    static func called(_ name: String, in walked: [Item]) -> [Element] {
        let called = all(of: walked.compactMap { $0.told() }).filter { $0.isCalled(name) } + saying(name, in: walked)
        return called.isEmpty ? saying(name, among: true, in: walked) : called
    }

    init?(_ item: Item) {
        guard let ref = item.ref, let role = item.role else { return nil }
        (self.ref, self.role, name) = (ref, role, item.name)
        (dialog, loose, away) = (item.dialog ? true : nil, item.dialog && item.isLoose ? true : nil, item.away ? true : nil)
        leads = item.leads ? true : nil
        parts = item.parts.count > 1 ? item.parts : nil
        guard item.name.isEmpty, Self.fields.contains(role), let value = item.value?.tidy, !value.isEmpty else { return }
        says = value.first(80)
    }

    /// `name` is all it is called: by its name, by the first cell of a row, or by what it says.
    func isCalled(_ name: String) -> Bool {
        let wanted = name.tidy.lowercased()
        let names = [self.name, self.name.components(separatedBy: " | ")[0], says ?? ""]
        return !wanted.isEmpty && names.contains { $0.tidy.lowercased() == wanted }
    }
}
