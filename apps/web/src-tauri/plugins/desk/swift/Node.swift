// An element of another app, as the Mac's accessibility knows it: what it says of itself and what it lets be done. Each
// question is a trip to that app, which may take its time: a walk of many is made off the main thread, by any other.
import ApplicationServices
import Foundation

/// The system's own name for an element: it never changes, and any thread may ask by it.
@available(macOS 13, *)
struct Node: Hashable, @unchecked Sendable {
    let raw: AXUIElement

    init(_ raw: AXUIElement) { self.raw = raw }
    init(app: pid_t) { raw = AXUIElementCreateApplication(app) }

    /// None, where the value is no element.
    init?(_ value: CFTypeRef?) {
        guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
        raw = value as! AXUIElement
    }

    static func == (one: Node, other: Node) -> Bool { CFEqual(one.raw, other.raw) }
    func hash(into hasher: inout Hasher) { hasher.combine(CFHash(raw)) }

    /// Asks where the element may be asked: anywhere, but for the controls of this very app. The system asks those on the
    /// thread it is asked on, and they are the main one's: another would break them. The main thread waits for no other
    /// here, so it can be waited for.
    func there<T>(_ ask: () -> T) -> T {
        guard !Thread.isMainThread, isOurs, DispatchQueue.main.sync(execute: { !isOfAPage }) else { return ask() }
        return DispatchQueue.main.sync(execute: ask)
    }

    private var isOurs: Bool { owner == getpid() }

    /// The process it is of; 0, where nobody says.
    var owner: pid_t {
        var owner: pid_t = 0
        return AXUIElementGetPid(raw, &owner) == .success ? owner : 0
    }

    /// What stands on a page of ours says so by a name no other control has, set or not; a menu has none, and says no
    /// more. Its page needs the main thread for some answers, and would keep it waiting for itself; for this one it does not.
    private var isOfAPage: Bool {
        switch told("AXDOMIdentifier").error {
        case .attributeUnsupported: false
        case .noValue: string(kAXRoleAttribute)?.hasPrefix("AXMenu") != true
        default: true
        }
    }

    /// What has the focus in an app. Asked where one stands though the app be this one, since its page may have to answer.
    func focus() -> (node: Node?, error: AXError) {
        var out: CFTypeRef?
        let error = AXUIElementCopyAttributeValue(raw, kAXFocusedUIElementAttribute as CFString, &out)
        return (error == .success ? Node(out) : nil, error)
    }

    // What it says

    func told(_ name: String) -> (value: CFTypeRef?, error: AXError) {
        var out: CFTypeRef?
        let error = there { AXUIElementCopyAttributeValue(raw, name as CFString, &out) }
        return (error == .success ? out : nil, error)
    }

    func value(_ name: String) -> CFTypeRef? { told(name).value }

    /// An answer that depends on what it is asked with: a range, a marker, an element.
    func told(_ name: String, for asked: CFTypeRef) -> (value: CFTypeRef?, error: AXError) {
        var out: CFTypeRef?
        let error = there { AXUIElementCopyParameterizedAttributeValue(raw, name as CFString, asked, &out) }
        return (error == .success ? out : nil, error)
    }

    func value(_ name: String, for asked: CFTypeRef) -> CFTypeRef? { told(name, for: asked).value }

    func string(_ name: String) -> String? { value(name) as? String }
    func flag(_ name: String) -> Bool? { value(name) as? Bool }
    func node(_ name: String) -> Node? { Node(value(name)) }

    /// The first `most` of a list: an app may have a hundred thousand rows.
    func nodes(_ name: String, most: Int = 1000) -> [Node] {
        var out: CFArray?
        guard there({ AXUIElementCopyAttributeValues(raw, name as CFString, 0, most, &out) }) == .success else { return [] }
        return (out as? [AnyObject] ?? []).compactMap { Node($0) }
    }

    /// How many there are in a list; 0, it is none.
    func count(_ name: String) -> Int {
        var count = CFIndex(0)
        return there({ AXUIElementGetAttributeValueCount(raw, name as CFString, &count) }) == .success ? count : 0
    }

    /// The last `most` of a list.
    func last(_ name: String, most: Int) -> [Node] {
        let count = count(name)
        var out: CFArray?
        guard count > 0 else { return [] }
        let from = max(0, count - most)
        guard there({ AXUIElementCopyAttributeValues(raw, name as CFString, from, most, &out) }) == .success else { return [] }
        return (out as? [AnyObject] ?? []).compactMap { Node($0) }
    }

    /// Many answers in one trip; what it does not know is not there.
    func many(_ names: [String]) -> [String: CFTypeRef] {
        var out: CFArray?
        guard there({ AXUIElementCopyMultipleAttributeValues(raw, names as CFArray, [], &out) }) == .success,
              let all = out as? [AnyObject], all.count == names.count else { return [:] }
        var told: [String: CFTypeRef] = [:]
        for (name, value) in zip(names, all) where !Self.missing(value) { told[name] = value }
        return told
    }

    private static func missing(_ value: AnyObject) -> Bool {
        value is NSNull || (CFGetTypeID(value) == AXValueGetTypeID() && AXValueGetType(value as! AXValue) == .axError)
    }

    var frame: CGRect? {
        let told = many([kAXPositionAttribute, kAXSizeAttribute])
        return Self.frame(told[kAXPositionAttribute], told[kAXSizeAttribute])
    }

    /// A place as an app tells it, in points from the top left of the main screen; none, where a number of it is none.
    static func frame(_ at: CFTypeRef?, _ of: CFTypeRef?) -> CGRect? {
        var (origin, size) = (CGPoint.zero, CGSize.zero)
        guard let at, CFGetTypeID(at) == AXValueGetTypeID(), AXValueGetValue(at as! AXValue, .cgPoint, &origin),
              let of, CFGetTypeID(of) == AXValueGetTypeID(), AXValueGetValue(of as! AXValue, .cgSize, &size)
        else { return nil }
        return [origin.x, origin.y, size.width, size.height].allSatisfy(\.isFinite) ? CGRect(origin: origin, size: size) : nil
    }

    static func rect(_ value: CFTypeRef?) -> CGRect? {
        var frame = CGRect.zero
        guard let value, CFGetTypeID(value) == AXValueGetTypeID(), AXValueGetValue(value as! AXValue, .cgRect, &frame),
              frame.height > 0, [frame.minX, frame.minY, frame.width, frame.height].allSatisfy(\.isFinite) else { return nil }
        return frame
    }

    /// It is there no more. An app that is busy says nothing, which is another thing.
    var gone: Bool { told(kAXRoleAttribute).error == .invalidUIElement }

    /// It and what it stands in, outwards, to its window.
    func upwards(most: Int = 64) -> [Node] {
        var (all, next) = ([Node](), Optional(self))
        while let node = next, all.count < most {
            all.append(node)
            if node.string(kAXRoleAttribute) == kAXWindowRole { break }
            next = node.node(kAXParentAttribute)
        }
        return all
    }

    /// `other` is this one, or stands in it.
    func holds(_ other: Node) -> Bool {
        var (next, left) = (Optional(other), 64)
        while let node = next, left > 0 {
            if node == self { return true }
            (next, left) = (node.node(kAXParentAttribute), left - 1)
        }
        return false
    }

    // What it lets be done

    func settable(_ name: String) -> Bool {
        var can: DarwinBoolean = false
        return there { AXUIElementIsAttributeSettable(raw, name as CFString, &can) } == .success && can.boolValue
    }

    var actions: [String] {
        var names: CFArray?
        return there { AXUIElementCopyActionNames(raw, &names) } == .success ? names as? [String] ?? [] : []
    }

    @discardableResult
    func set(_ name: String, _ value: CFTypeRef) -> Bool {
        there { AXUIElementSetAttributeValue(raw, name as CFString, value) } == .success
    }

    /// The app has heard it. One that shows a menu or a question answers only once that is closed, so no answer in time is
    /// no refusal.
    func perform(_ action: String) -> Bool {
        [.success, .cannotComplete].contains(there { AXUIElementPerformAction(raw, action as CFString) })
    }
}

/// How long a walk may take, and how many elements it may ask.
@available(macOS 13, *)
struct Limit {
    private let end: ContinuousClock.Instant
    private var left: Int

    init(_ time: Duration, _ most: Int) { (end, left) = (.now + time, most) }

    var over: Bool { left <= 0 || .now >= end }

    /// One more is asked; false, when there is to be no more.
    mutating func spend() -> Bool {
        guard !over else { return false }
        left -= 1
        return true
    }
}

/// Asks off the main thread: an app that is slow holds up nobody, and where it is this very one, its page needs that thread
/// to answer.
@available(macOS 13, *)
func off<T: Sendable>(_ ask: @escaping @Sendable () -> T) async -> T {
    await Task.detached(priority: .userInitiated) { ask() }.value
}
