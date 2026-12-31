// The text field of another app, through the Mac's accessibility: what stands in it, where on the
// screen, and a part of it selected. Each question waits for the app to answer, and where the app is this very one its page
// needs the main thread for that: a field is asked off it, by `off` or as an `Afar`.
import AppKit
import ApplicationServices

@available(macOS 13, *)
struct Field: Sendable {
    /// What is put right: this much of the field, by UTF-16 units, as the system counts.
    struct Part: Equatable {
        let text: String
        let range: NSRange
    }

    enum Refusal: Error {
        /// No text is seen here: no field, or the app does not say.
        case none
        /// The field has nothing in it yet.
        case empty
        /// Not a place for a text.
        case closed
        /// The app does not say what the person types in: it may have to be woken.
        case asleep
        /// The app does not answer at all: it hangs, or is busy with something else.
        case silent
        case secret
        /// Too long to take whole: the person selects a part.
        case long
    }

    /// The longest text taken, in UTF-16 units: past it the person selects a part.
    static let most = 4000

    /// Terminals. An agent works in one as in any app; the list only tells how its text is read, all of it
    /// one field, and that what the person puts in by a button is run by themself.
    private static let terminals: Set = [
        "com.apple.Terminal", "com.googlecode.iterm2", "com.mitchellh.ghostty", "net.kovidgoyal.kitty",
        "org.alacritty", "com.github.wez.wezterm", "dev.warp.Warp-Stable", "co.zeit.hyper", "com.raphaelamorim.rio", "org.tabby",
    ]

    /// Apps whose windows show secrets, each with its helpers, by how their names begin.
    private static let secrets = [
        "com.1password.", "com.agilebits.onepassword", "com.bitwarden.", "com.apple.passwords", "com.apple.keychainaccess",
        "com.dashlane.", "com.lastpass.", "org.keepassxc.", "org.keepassx.", "me.proton.pass", "in.sinew.enpass",
        "com.nordsec.nordpass", "com.markmcguill.strongbox", "com.keepersecurity.", "com.sibersystems.roboform", "app.padloc",
        "app.elpass.", "pw.buttercup.", "net.antelle.keeweb", "com.hicknhacksoftware.macpass", "io.ente.auth",
        "com.yubico.yubioath", "org.gpgtools.gpgkeychain",
    ]

    /// What the system asks the person with: for a password, a fingerprint, or whether an app may do what it has asked for. An agent would say yes to itself there.
    private static let askers: Set = [
        "com.apple.securityagent", "com.apple.localauthentication.uiagent", "com.apple.loginwindow",
        "com.apple.security.keychain-circle-notification", "com.apple.usernotificationcenter", "com.apple.coreservices.uiagent",
        "com.apple.universalaccessauthwarn", "com.apple.accessibility.universalaccessauthwarn",
    ]

    static func terminal(_ app: NSRunningApplication) -> Bool { terminal(app.bundleIdentifier ?? "") }
    static func terminal(_ id: String) -> Bool { terminals.contains(id) }
    static func secret(_ app: NSRunningApplication) -> Bool { secret(app.bundleIdentifier ?? "") }

    /// By the app's own name for the system: nothing of it is read or pressed.
    static func secret(_ id: String) -> Bool {
        let id = id.lowercased()
        return askers.contains(id) || secrets.contains(where: id.hasPrefix)
    }

    /// How long any app has to answer one question about its text, in seconds: the system's own patience is several
    /// times that.
    private static let patience: Float = 0.5

    /// Holds for the whole program.
    static func bePatient() { AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), patience) }

    /// The letters of that title, to tell one conversation from another: a number of unread messages comes and goes.
    static func letters(of title: String) -> String { title.filter(\.isLetter) }

    /// The title of the app's window in front.
    static func title(of app: NSRunningApplication) -> String {
        Node(app: app.processIdentifier).node(kAXFocusedWindowAttribute)?.string(kAXTitleAttribute) ?? ""
    }

    let node: Node
    let app: NSRunningApplication

    /// The person's caret is in this field, and not in another of the app.
    var focused: Bool { Node(app: app.processIdentifier).focus().node == node }

    /// What has the focus in the app, whatever it is.
    static func focus(in app: pid_t) throws(Refusal) -> Node {
        let from = ContinuousClock.now
        let (found, error) = Node(app: app).focus()
        if let found { return found }
        // One that knows nothing of such questions says the same at once.
        throw error == .cannotComplete && from.duration(to: .now) > .seconds(Double(patience)) / 2 ? .silent : .asleep
    }

    /// The field the person types in now.
    init(of app: NSRunningApplication) async throws(Refusal) {
        if Self.secret(app) { throw .closed }
        let id = app.processIdentifier
        let found = await off { () -> Result<Facts?, Refusal> in
            do throws(Refusal) { return .success(Facts(try Self.focus(in: id))) } catch { return .failure(error) }
        }
        try self.init(found.get(), of: app)
    }

    /// What says so of itself as a field; not every one is. By what was asked before.
    init(_ facts: Facts?, of app: NSRunningApplication) throws(Refusal) {
        guard let facts else { throw .none }
        if facts.isSecret { throw .secret }
        guard facts.isText else { throw .none }
        (node, self.app) = (facts.node, app)
    }

    /// An app built on Chromium tells of its fields only once asked to: Electron's by a name of its
    /// own, Chrome by the one VoiceOver uses. It stays awake until it quits. One that is busy keeps each of
    /// these waiting, which the main thread is not to.
    static func wake(_ id: pid_t) async {
        await off {
            let whole = AXUIElementCreateApplication(id)
            if AXUIElementSetAttributeValue(whole, "AXManualAccessibility" as CFString, kCFBooleanTrue) != .success {
                AXUIElementSetAttributeValue(whole, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
            }
            // Asked what it is right after, it tells of its page at once; else only two seconds later.
            _ = Node(app: id).string(kAXRoleAttribute)
        }
    }

    var text: String { node.value(kAXValueAttribute) as? String ?? "" }
    var selectedText: String { node.value(kAXSelectedTextAttribute) as? String ?? "" }

    /// Nothing is typed in it: no letter, or only what the app shows in an empty one.
    var blank: Bool {
        let all = text
        return !all.contains { $0.isLetter || $0.isNumber } || all == node.value(kAXPlaceholderValueAttribute) as? String
    }

    var selected: NSRange? { Self.selected(in: node) }

    static func selected(in node: Node) -> NSRange? {
        guard let value = node.value(kAXSelectedTextRangeAttribute), CFGetTypeID(value) == AXValueGetTypeID()
        else { return nil }
        var range = CFRange()
        guard AXValueGetValue(value as! AXValue, .cfRange, &range) else { return nil }
        return Self.range(range)
    }

    /// A range as an app gives it; one that says there is none ends a program that cuts a text by it.
    static func range(_ range: CFRange) -> NSRange? {
        range.location >= 0 && range.length >= 0 ? NSRange(location: range.location, length: range.length) : nil
    }

    /// What is meant of a text: what is selected in it, else all of it, else the paragraph of the caret.
    static func meant(of all: NSString, _ selected: NSRange?) -> NSRange {
        if let selected, selected.length > 0 { return selected }
        if all.length <= most { return NSRange(location: 0, length: all.length) }
        return all.paragraphRange(for: NSRange(location: min(selected?.location ?? 0, all.length), length: 0))
    }

    /// What to put right. With no letter in it there is nothing to, but for one who has a use for a number, `any`.
    func part(any: Bool = false) throws(Refusal) -> Part {
        let all = text as NSString
        if blank { throw .empty }
        let whole = Self.meant(of: all, selected)
        guard whole.length <= Self.most else { throw .long }
        guard NSMaxRange(whole) <= all.length else { throw .none }
        let range = Self.worded(whole, in: all)
        let part = all.substring(with: range)
        guard any || part.contains(where: \.isLetter) else { throw .none }
        return Part(text: part, range: range)
    }

    /// `range` without the ends of lines it ends with. A page tells of one after the last line that nobody typed, and it
    /// cannot be selected.
    static func worded(_ range: NSRange, in text: NSString) -> NSRange {
        var length = range.length
        while length > 0, let last = Unicode.Scalar(text.character(at: range.location + length - 1)),
              CharacterSet.newlines.contains(last) { length -= 1 }
        return NSRange(location: range.location, length: length)
    }

    /// The letters of `range` all look alike, or the app has no word for how they look.
    func even(_ range: NSRange) -> Bool {
        let (told, error) = told(kAXAttributedStringForRangeParameterizedAttribute, of: range)
        // An app that knows and fails has a look it cannot hand over: TextEdit and a link.
        guard let text = told as? NSAttributedString else { return error != .failure }
        // What the app marks by itself is no look of the text.
        let marks: Set = ["AXMisspelled", "AXMarkedMisspelled", "AXAutocorrected", "AXDidSpellCheck"]
        var looks: Set<NSDictionary> = []
        text.enumerateAttributes(in: NSRange(location: 0, length: text.length)) { all, _, _ in
            looks.insert(all.filter { !marks.contains($0.key.rawValue) } as NSDictionary)
        }
        return looks.count < 2
    }

    /// Selects `range` in the app.
    func select(_ range: NSRange) {
        var range = CFRange(location: range.location, length: range.length)
        guard let value = AXValueCreate(.cfRange, &range) else { return }
        node.set(kAXSelectedTextRangeAttribute, value)
    }

    /// Where the text stands, from the top left of the main screen; the field where that is not told.
    func frame(of range: NSRange) -> CGRect? {
        Node.rect(told(kAXBoundsForRangeParameterizedAttribute, of: range).value) ?? place
    }

    /// Where the field itself stands.
    var place: CGRect? { node.frame }

    private func told(_ name: String, of range: NSRange) -> (value: CFTypeRef?, error: AXError) {
        var range = CFRange(location: range.location, length: range.length)
        guard let asked = AXValueCreate(.cfRange, &range) else { return (nil, .illegalArgument) }
        return node.told(name, for: asked)
    }
}
