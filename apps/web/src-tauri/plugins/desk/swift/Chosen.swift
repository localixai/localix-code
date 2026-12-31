// What is chosen in the window that is worked in: a person who is asked about a command of what is chosen is told of what. It
// only reads, names nothing anew and takes no clipboard, and where it is not known in time there is nothing.
import ApplicationServices
import Foundation

/// The answer to `chosen`: the first of the names, and how many are chosen; and what tells these from as many others, for who has said yes to them.
@available(macOS 13, *)
struct Chosen: Encodable, Equatable, Sendable {
    var names: [String] = []
    var count = 0
    var mark = ""

    private static let told = 3
    /// So many of them are read for that, and the last.
    private static let known = 20
    /// Nobody waits longer to be asked.
    static let patience = Duration.milliseconds(300)
    private static let lists: Set = [kAXTableRole, kAXOutlineRole, kAXListRole, kAXGridRole, kAXBrowserRole, kAXLayoutAreaRole]
    private static let picked = [kAXSelectedRowsAttribute, kAXSelectedCellsAttribute, kAXSelectedChildrenAttribute]

    init(names: [String] = [], count: Int = 0) {
        // What has no name would make the rest look like all there is.
        (self.names, self.count) = (names.map { $0.tidy.first(200) }.filter { !$0.isEmpty }.prefix(Self.told).map { $0 }, count)
        mark = count == 0 ? "" : ([String(count)] + names).joined(separator: "\n")
    }

    /// Of what has the focus, else of what had it as the window was looked at: a menu that is open may have it.
    init(in app: pid_t, or focus: Node?, window: Node) {
        if let field = try? Field.focus(in: app), Self.isOver(field) {
            let all = Self.under(field, in: window)
            // Its name is in that field alone meanwhile.
            self.init(names: all.count == 1 ? [field.string(kAXValueAttribute) ?? ""] : [], count: all.count)
            return
        }
        let now = Self.nodes(in: app)
        let all = now.isEmpty ? focus.map { Self.nodes(round: $0) } ?? [] : now
        let read = all.count > Self.known ? all.prefix(Self.known) + all.suffix(1) : all[...]
        self.init(names: read.map(Self.name), count: all.count)
    }

    /// The things that are chosen where the keys go.
    static func nodes(in app: pid_t) -> [Node] { (try? Field.focus(in: app)).map { nodes(round: $0) } ?? [] }

    /// The nearest list round it that has something chosen. The text selected in a field is none of these.
    private static func nodes(round focus: Node) -> [Node] {
        for node in focus.upwards(most: 6) where node.string(kAXRoleAttribute).map(lists.contains) == true {
            let all = picked(in: node)
            if !all.isEmpty { return all }
        }
        return []
    }

    private static func picked(in list: Node) -> [Node] {
        for name in picked {
            let all = list.nodes(name)
            if !all.isEmpty { return all }
        }
        return []
    }

    /// The Finder has the field a name is being changed in over its list, and in no window.
    private static func isOver(_ field: Node) -> Bool {
        field.string(kAXRoleAttribute) == kAXTextFieldRole && !field.upwards().contains { $0.string(kAXRoleAttribute) == kAXWindowRole }
    }

    /// What is chosen in the list that such a field lies on.
    private static func under(_ field: Node, in window: Node) -> [Node] {
        guard let at = field.frame else { return [] }
        var (line, left) = ([window], 200)
        while !line.isEmpty, left > 0 {
            var next: [Node] = []
            for node in line.prefix(left) {
                left -= 1
                let role = node.string(kAXRoleAttribute) ?? ""
                if lists.contains(role) {
                    let all = picked(in: node)
                    if all.contains(where: { $0.frame?.intersects(at) == true }) { return all }
                }
                // The columns of a browser are lists in it; a row holds none.
                if ![kAXTableRole, kAXOutlineRole, kAXListRole, kAXGridRole].contains(role), !Kids.leaves.contains(role) {
                    next += node.nodes(kAXChildrenAttribute, most: 50)
                }
            }
            line = next
        }
        return []
    }

    /// A file by its name, anything else as a row is known: by its own name or its first words.
    private static func name(_ node: Node) -> String {
        if let file = Looking.file(of: node) { return URL(fileURLWithPath: file).lastPathComponent }
        var (line, left) = ([node], 12)
        while !line.isEmpty, left > 0 {
            for one in line.prefix(left) {
                left -= 1
                guard let facts = Facts(one) else { continue }
                let words = facts.role == kAXStaticTextRole || facts.isText ? facts.value ?? "" : facts.name
                if words.tidy.says { return words }
            }
            line = line.flatMap { $0.nodes(kAXChildrenAttribute, most: 4) }
        }
        return ""
    }
}

@available(macOS 13, *)
extension Front {
    /// It fails nobody: where the app does not say in time, nothing is known to be chosen.
    func chosen(_ seen: Seen) async -> Chosen {
        let (id, focus, root) = (seen.id, seen.focus, seen.root)
        return (try? await within(Chosen.patience) { Chosen(in: id, or: focus, window: root) }) ?? Chosen()
    }
}
