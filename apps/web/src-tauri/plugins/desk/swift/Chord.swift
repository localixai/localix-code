// Keys by the names the agent's hands give them (`packages/hands/src/probe/keys.ts`): "Return", "ArrowUp", "Ctrl+A", "Meta+S",
// "a". Which key of the keyboard each is, and what is held with it.
import AppKit
import Carbon.HIToolbox
import CoreGraphics

struct Chord: Equatable, Sendable {
    let code: CGKeyCode
    let held: CGEventFlags
    /// The letter it types, whatever language the keyboard is in; none, where the keyboard is to say.
    let text: String?
    /// It is written into a field, where one has the caret.
    let types: Bool

    /// None, where there is no such key.
    init?(_ said: String) {
        // A lone space or plus is that key, and no word to be trimmed away.
        var parts = said.split(separator: "+", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }
        if said == " " { parts = [" "] }
        if parts.count > 1, parts.suffix(2) == ["", ""] { parts = parts.dropLast(2) + ["+"] }
        guard let key = parts.popLast(), !key.isEmpty else { return nil }
        var held: CGEventFlags = []
        for part in parts {
            guard let flag = Self.holds[part.lowercased()] else { return nil }
            held.insert(flag)
        }
        let isCommand = !held.isDisjoint(with: [.maskCommand, .maskControl])
        if let code = Self.named[key.lowercased()] {
            let isSpace = code == kVK_Space && !isCommand
            self.init(code, held, isSpace ? " " : nil, types: isSpace)
            return
        }
        guard key.count == 1 else { return nil }
        // A sign above another on its key is that key with Shift held, for a command: a letter is typed as it is.
        let below = isCommand ? Self.above[key] : nil
        if below != nil { held.insert(.maskShift) }
        let at = Self.letters.firstIndex(of: Character((below ?? key).lowercased()))
        let code = at.map { Self.codes[Self.letters.distance(from: Self.letters.startIndex, to: $0)] }
        // One there is no key for is typed all the same; a command needs its key.
        guard code != nil || !isCommand else { return nil }
        let isPlain = held.isDisjoint(with: [.maskAlternate, .maskShift]) || (held == .maskShift && Character(key).isLetter)
        let text = held.contains(.maskShift) ? key.uppercased() : key
        self.init(code ?? kVK_ANSI_A, held, isPlain && !isCommand ? text : nil, types: !isCommand)
    }

    /// It presses or changes what has the focus, a switch or a list to choose from.
    var sets: Bool { Self.setting.contains(Int(code)) && held.isDisjoint(with: [.maskCommand, .maskControl]) }
    private static let setting: Set = [
        kVK_Space, kVK_Return, kVK_ANSI_KeypadEnter, kVK_Delete, kVK_ForwardDelete, kVK_UpArrow, kVK_DownArrow, kVK_LeftArrow, kVK_RightArrow,
    ]

    private init(_ code: Int, _ held: CGEventFlags, _ text: String?, types: Bool) {
        (self.code, self.held, self.text, self.types) = (CGKeyCode(code), held, text, types)
    }

    private static let holds: [String: CGEventFlags] = [
        "ctrl": .maskControl, "control": .maskControl, "meta": .maskCommand, "cmd": .maskCommand, "command": .maskCommand,
        "alt": .maskAlternate, "option": .maskAlternate, "opt": .maskAlternate, "shift": .maskShift,
    ]

    private static let named = [
        "enter": kVK_Return, "return": kVK_Return, "tab": kVK_Tab, "escape": kVK_Escape, "esc": kVK_Escape, "space": kVK_Space,
        "spacebar": kVK_Space, " ": kVK_Space, "backspace": kVK_Delete, "delete": kVK_ForwardDelete, "del": kVK_ForwardDelete,
        "arrowup": kVK_UpArrow, "up": kVK_UpArrow, "arrowdown": kVK_DownArrow, "down": kVK_DownArrow,
        "arrowleft": kVK_LeftArrow, "left": kVK_LeftArrow, "arrowright": kVK_RightArrow, "right": kVK_RightArrow,
        "home": kVK_Home, "end": kVK_End, "pageup": kVK_PageUp, "pagedown": kVK_PageDown,
        "f1": kVK_F1, "f2": kVK_F2, "f3": kVK_F3, "f4": kVK_F4, "f5": kVK_F5, "f6": kVK_F6, "f7": kVK_F7, "f8": kVK_F8,
        "f9": kVK_F9, "f10": kVK_F10, "f11": kVK_F11, "f12": kVK_F12,
    ]

    private static let above = ["+": "=", "_": "-", "?": "/", "<": ",", ">": ".", "{": "[", "}": "]", "~": "`", "|": "\\"]

    private static let letters = "abcdefghijklmnopqrstuvwxyz0123456789-=[]\\;',./`"
    private static let codes = [
        kVK_ANSI_A, kVK_ANSI_B, kVK_ANSI_C, kVK_ANSI_D, kVK_ANSI_E, kVK_ANSI_F, kVK_ANSI_G, kVK_ANSI_H, kVK_ANSI_I, kVK_ANSI_J,
        kVK_ANSI_K, kVK_ANSI_L, kVK_ANSI_M, kVK_ANSI_N, kVK_ANSI_O, kVK_ANSI_P, kVK_ANSI_Q, kVK_ANSI_R, kVK_ANSI_S, kVK_ANSI_T,
        kVK_ANSI_U, kVK_ANSI_V, kVK_ANSI_W, kVK_ANSI_X, kVK_ANSI_Y, kVK_ANSI_Z, kVK_ANSI_0, kVK_ANSI_1, kVK_ANSI_2, kVK_ANSI_3,
        kVK_ANSI_4, kVK_ANSI_5, kVK_ANSI_6, kVK_ANSI_7, kVK_ANSI_8, kVK_ANSI_9, kVK_ANSI_Minus, kVK_ANSI_Equal,
        kVK_ANSI_LeftBracket, kVK_ANSI_RightBracket, kVK_ANSI_Backslash, kVK_ANSI_Semicolon, kVK_ANSI_Quote, kVK_ANSI_Comma,
        kVK_ANSI_Period, kVK_ANSI_Slash, kVK_ANSI_Grave,
    ]

    /// Pressed and let go, in that app alone.
    @available(macOS 13, *)
    func press(in app: pid_t) {
        // An open menu has all the keys, and may be of a program that draws a part of the app's window.
        let menu = Window.menus(of: app, among: Window.shown()).first?.owner
        let isPanel = menu == nil && NSWorkspace.shared.frontmostApplication?.processIdentifier == app && Panel.hasKeys(of: app)
        let source = CGEventSource(stateID: .privateState)
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down)
            event?.flags = held
            if let text { event?.keyboardSetUnicodeString(stringLength: text.utf16.count, unicodeString: Array(text.utf16)) }
            if isPanel { event?.post(tap: .cghidEventTap) } else { event?.postToPid(menu ?? app) }
        }
    }
}

/// The question `keys`.
@available(macOS 13, *)
struct KeysAsk: Decodable, Sendable {
    let keys: [String]
    var delay: Int?
    var place: Where?

    /// One call presses so many at most, and for so long.
    static let most = 500
    static let time = Duration.seconds(30)

    /// None is pressed where one has no such key.
    func chords() throws(Words) -> [Chord] {
        var all: [Chord] = []
        for key in keys.prefix(Self.most) {
            guard let chord = Chord(key) else { throw Words("there is no key \"\(key.first(40))\"") }
            all.append(chord)
        }
        return all
    }
}
