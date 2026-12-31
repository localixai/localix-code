// What the system shows over every app: the icons at the right end of the menu bar, whoever put them there, and what they have
// open, a menu, Control Centre or Notification Centre. Whose a thing is decides whether it is told of: those that have an
// icon there, and the two of the system. So the system's question about a permission or a password is never among it, being
// asked by neither, and a password manager is left out by its name.
import AppKit
import ApplicationServices

@available(macOS 13, *)
struct Bar: Sendable {
    /// One that may have an icon there.
    struct Owner: Sendable {
        let id: pid_t
        let name, bundle: String

        var isNotices: Bool { bundle == "com.apple.notificationcenterui" }
    }

    /// What floats over the bar's own height is as open as a menu: the open ones first, then the icons from the left.
    let items: [Item]
    /// Whose things are open.
    let open: [pid_t]

    @MainActor static func owners() -> [Owner] {
        NSWorkspace.shared.runningApplications.compactMap { app in
            let bundle = app.bundleIdentifier ?? ""
            // One with no face at all has no icon; this very one is what the agent works from.
            guard app.activationPolicy != .prohibited, app.processIdentifier != getpid(), !app.isTerminated,
                  !Field.secret(app) else { return nil }
            return Owner(id: app.processIdentifier, name: app.localizedName ?? "", bundle: bundle)
        }
    }

    /// An app that hangs would keep the others waiting: each has so long for its first answer, and all together so long.
    private static let patience: Float = 0.25
    private static let time = Duration.milliseconds(1200)

    /// `dock`: it is told of too, while it is out.
    init(_ owners: [Owner], dock: Bool = false, _ refs: inout Refs) {
        let (icons, floats) = (Self.icons(of: owners), Self.floats(Window.shown()))
        var (open, whose) = ([Item](), [pid_t]())
        for (at, owner) in owners.enumerated() where !icons[at].isEmpty || owner.isNotices {
            guard let frames = floats[owner.id] else { continue }
            var walk = Walk(refs, all: true, mute: false)
            let kids = Self.open(owner, icons[at], frames, &walk)
            refs = walk.refs
            guard !kids.isEmpty else { continue }
            open.append(Item(role: "group", name: owner.name, kids: kids))
            whose.append(owner.id)
        }
        let line = zip(owners, icons).flatMap { owner, icons in icons.map { (owner, $0) } }
            .sorted { ($0.1.frame?.minX ?? 0) < ($1.1.frame?.minX ?? 0) }
            .map { owner, icon in Self.item(icon, of: owner, &refs) }
        self.open = whose
        let out = dock ? Dock().flatMap { $0.isOut(on: Front.screens()) ? $0.item(&refs) : nil } : nil
        items = open + (out.map { [$0] } ?? []) + (line.isEmpty ? [] : [Item(role: "toolbar", name: "Menu bar", kids: line)])
    }

    /// The icons of each, asked side by side: most have none, and there are many to ask.
    private static func icons(of owners: [Owner]) -> [[Facts]] {
        let (told, limit) = (Told(owners.count), Limit(time, .max))
        DispatchQueue.concurrentPerform(iterations: owners.count) { at in
            guard !limit.over else { return }
            let app = Node(app: owners[at].id)
            AXUIElementSetMessagingTimeout(app.raw, patience)
            guard let bar = app.node(kAXExtrasMenuBarAttribute) else { return }
            // One with no name that is off is a place kept in the bar, and no icon.
            told.put(bar.nodes(kAXChildrenAttribute, most: 50).compactMap { Facts($0) }.filter { $0.enabled || !$0.name.isEmpty }, at)
        }
        return told.all
    }

    /// The clock of the menu bar.
    static func clock(of owners: [Owner]) -> Node? {
        icons(of: owners.filter { $0.bundle == "com.apple.controlcenter" }).joined()
            .first { $0.node.string(kAXIdentifierAttribute) == "com.apple.menuextra.clock" }?.node
    }

    /// What several threads put down, each in its own place.
    private final class Told: @unchecked Sendable {
        private let lock = NSLock()
        private var icons: [[Facts]]

        init(_ count: Int) { icons = Array(repeating: [], count: count) }

        func put(_ found: [Facts], _ at: Int) { lock.withLock { icons[at] = found } }
        var all: [[Facts]] { lock.withLock { icons } }
    }

    /// The layers of the bar itself, and of an icon in it.
    private static let bar: Set = [Int(CGWindowLevelForKey(.mainMenuWindow)), Int(CGWindowLevelForKey(.statusWindow))]

    /// Where each app has something over the windows.
    static func floats(_ windows: [Window]) -> [pid_t: [CGRect]] {
        Dictionary(grouping: windows.filter(isOver), by: \.owner).mapValues { $0.map(\.frame) }
    }

    static func isOver(_ window: Window) -> Bool { window.layer > 0 && !bar.contains(window.layer) && !window.isClear }

    /// The menus its icons have open, and its windows that float. A closed menu tells of its commands too, and stands nowhere.
    private static func open(_ owner: Owner, _ icons: [Facts], _ frames: [CGRect], _ walk: inout Walk) -> [Item] {
        let menus = icons.flatMap { $0.node.nodes(kAXChildrenAttribute, most: 5) }.filter { ($0.frame?.height ?? 0) > 1 }
        let windows = Node(app: owner.id).nodes(kAXWindowsAttribute, most: 20).filter { node in
            node.frame.map { frame in frames.contains { Window.near($0, frame) } } == true
        }
        let from = walk.items.count
        for node in menus + windows { walk.window(node, over: false) }
        return Array(walk.items[from...])
    }

    /// Many an icon has no name, and is known by its app.
    private static func item(_ icon: Facts, of owner: Owner, _ refs: inout Refs) -> Item {
        var item = Item(role: Item.icon, name: icon.name.isEmpty ? owner.name : icon.name, ref: refs.ref(for: icon.node))
        if !icon.enabled { item.states.append("disabled") }
        if icon.selected { item.states.append("selected") }
        // The clock says its time by this, and others how much there is left of something.
        item.value = icon.node.string(kAXValueAttribute)?.tidy
        return item
    }
}

@available(macOS 13, *)
extension Outline {
    /// Of what the system shows over every app.
    /// `dock`: the agent has asked for it; by its name an item is found whenever it is out.
    init(of owners: [Bar.Owner], _ ask: Ask, dock: Bool, _ refs: inout Refs) {
        if ask.named == nil { refs.begin() } else { refs.goOn() }
        let bar = Bar(owners, dock: dock || ask.named != nil, &refs)
        self.init(bar.items, title: "macOS", url: "app://system", names: ask.names, epoch: refs.epoch, isTree: ask.tree == true)
    }
}
