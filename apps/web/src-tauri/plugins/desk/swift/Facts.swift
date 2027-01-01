// What one control says of itself: its role, its name for a person, what is set in it. What a secret holds is not asked for.
import ApplicationServices
import Foundation

@available(macOS 13, *)
struct Facts: Sendable {
    let node: Node
    let role: String
    let subrole: String?
    let frame: CGRect?
    let enabled, focused, selected, expanded: Bool
    private let title, description, placeholder: String

    private static let asked = [
        kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXPlaceholderValueAttribute,
        kAXPositionAttribute, kAXSizeAttribute, kAXEnabledAttribute, kAXFocusedAttribute, kAXSelectedAttribute,
        kAXExpandedAttribute,
    ]

    /// All but its value, in one trip; none, where the app does not say what it is.
    init?(_ node: Node) {
        let told = node.many(Self.asked)
        guard let role = told[kAXRoleAttribute] as? String else { return nil }
        self.node = node
        self.role = role
        subrole = (told[kAXSubroleAttribute] as? String).flatMap { $0.isEmpty ? nil : $0 }
        title = (told[kAXTitleAttribute] as? String ?? "").tidy
        description = (told[kAXDescriptionAttribute] as? String ?? "").tidy
        placeholder = (told[kAXPlaceholderValueAttribute] as? String ?? "").tidy
        frame = Node.frame(told[kAXPositionAttribute], told[kAXSizeAttribute])
        enabled = told[kAXEnabledAttribute] as? Bool ?? true
        focused = told[kAXFocusedAttribute] as? Bool ?? false
        selected = told[kAXSelectedAttribute] as? Bool ?? false
        expanded = told[kAXExpandedAttribute] as? Bool ?? false
    }

    static let texts: Set = [kAXTextFieldRole, kAXTextAreaRole, kAXComboBoxRole]
    static let toggles: Set = [kAXCheckBoxRole, kAXRadioButtonRole]
    static let dates: Set = ["AXDateTimeArea", "AXDateField", "AXTimeField"]
    /// Of the rest, those with something set in them.
    private static let set: Set = [
        kAXPopUpButtonRole, kAXSliderRole, kAXIncrementorRole, kAXStaticTextRole, kAXLevelIndicatorRole,
        kAXProgressIndicatorRole,
    ]

    var isSecret: Bool { subrole == kAXSecureTextFieldSubrole }
    var isText: Bool { Self.texts.contains(role) }
    var isToggle: Bool { Self.toggles.contains(role) }

    /// It holds others, and is nothing by itself.
    var isPlain: Bool { [kAXGroupRole, kAXScrollAreaRole, kAXSplitGroupRole, kAXUnknownRole].contains(role) }

    /// A question that is to be answered before the rest of the window.
    var isDialog: Bool {
        role == kAXSheetRole || role == kAXPopoverRole
            || ["AXApplicationDialog", "AXApplicationAlertDialog", "AXApplicationAlert"].contains(subrole)
    }

    var isForm: Bool { subrole == "AXLandmarkForm" }

    /// What a person calls it, by its own words alone.
    var name: String { [title, description, placeholder].first { !$0.isEmpty } ?? "" }

    /// The same, asked of what stands beside or in one that has no name of its own.
    var label: String {
        // An option of a page's list says its words as what it holds.
        if role == kAXMenuItemRole, name.isEmpty { return (node.string(kAXValueAttribute) ?? "").tidy }
        guard title.isEmpty, description.isEmpty, isText || isToggle || Self.set.contains(role) || Self.dates.contains(role), role != kAXStaticTextRole,
              let beside = node.node(kAXTitleUIElementAttribute) else { return name }
        let words = beside.string(kAXValueAttribute) ?? beside.string(kAXTitleAttribute) ?? ""
        return words.tidy.isEmpty ? name : words.tidy
    }

    /// What is typed or set in it, in one more trip; none, where it holds nothing of the kind, or a secret.
    var value: String? {
        guard !isSecret, isText || isToggle || Self.set.contains(role) || Self.dates.contains(role) else { return nil }
        let told = node.value(kAXValueAttribute)
        if isToggle { return Self.state(of: told) }
        if let date = told as? Date { return shown(date) }
        // One browser goes on telling the day that stood there before; its parts tell the one that does.
        if Self.dates.contains(role), let now = Parts.told(by: Hand.parts(of: node), of: node) { return now }
        return Self.words(told) ?? (isText ? "" : nil)
    }

    /// No more of it than the field shows, where that can be told: a page has fields for a day alone and for a time alone.
    private func shown(_ date: Date) -> String {
        let parts = role == "AXDateTimeArea" ? Hand.parts(of: node) : []
        return Parts(parts, of: node)?.shown(date) ?? Self.clock.string(from: date)
    }

    /// A date as the person's own clock has it, which is how one is set too.
    static var clock: DateFormatter {
        let clock = DateFormatter()
        clock.locale = Locale(identifier: "en_US_POSIX")
        clock.dateFormat = "yyyy-MM-dd'T'HH:mm"
        return clock
    }

    /// A box that is ticked, by the words an act takes.
    static func state(of value: CFTypeRef?) -> String? {
        switch (value as? NSNumber)?.intValue {
        case 0: "false"
        case 1: "true"
        case .some: "mixed"
        case nil: nil
        }
    }

    static func words(_ value: CFTypeRef?) -> String? {
        if let text = value as? String { return text }
        if let text = value as? NSAttributedString { return text.string }
        return (value as? NSNumber).map { String(format: "%g", $0.doubleValue) }
    }
}

extension String {
    /// On one line, with no letters nobody sees.
    var tidy: String {
        let hidden: Set<Unicode.Scalar> = ["\u{200b}", "\u{200e}", "\u{200f}", "\u{feff}", "\u{2060}", "\u{fffc}"]
        return String(String.UnicodeScalarView(unicodeScalars.filter { !hidden.contains($0) }))
            .split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    /// On one line too, where the end of a line and a tab are told from a space: what was typed is read by it.
    var shown: String {
        split(omittingEmptySubsequences: false, whereSeparator: \.isNewline).map { line in
            line.split(separator: "\t", omittingEmptySubsequences: false).map { String($0).tidy }.joined(separator: "⇥")
        }.joined(separator: "⏎")
    }

    /// The first `most` UTF-16 units, and no half of a letter.
    func first(_ most: Int) -> String {
        guard utf16.count > most else { return self }
        guard most > 0 else { return "" }
        let end = String.Index(utf16Offset: most, in: self)
        return String(self[..<rangeOfComposedCharacterSequence(at: end).lowerBound])
    }

    /// The last `most` of them.
    func last(_ most: Int) -> String {
        let all = utf16.count
        guard all > most else { return self }
        guard most > 0 else { return "" }
        let from = String.Index(utf16Offset: all - most, in: self)
        let letter = rangeOfComposedCharacterSequence(at: from)
        return String(self[(letter.lowerBound == from ? from : letter.upperBound)...])
    }

    /// Something a person reads, and not a line or a dot alone.
    var says: Bool { contains { $0.isLetter || $0.isNumber } }
}
