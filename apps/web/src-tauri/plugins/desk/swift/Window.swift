// The windows on the screen as the system lists them, the one in front first: whose each is, on which layer, and where.
import CoreGraphics
import Foundation

struct Window: Equatable, Sendable {
    let id: CGWindowID
    let owner: pid_t
    /// The windows of apps are on 0; what floats over them all is above.
    let layer: Int
    let frame: CGRect
    /// Nothing of it is seen.
    var isClear = false

    static func shown() -> [Window] {
        let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
        return (all as? [[CFString: Any]] ?? []).compactMap(Window.init)
    }

    /// One window, as two tell where it stands.
    static func near(_ one: CGRect, _ other: CGRect) -> Bool {
        abs(one.midX - other.midX) < 4 && abs(one.midY - other.midY) < 4
    }

    /// Two of one app may have one middle.
    static func same(_ one: CGRect, _ other: CGRect) -> Bool { near(one, other) && abs(one.width - other.width) < 8 }

    /// Where that one stands now, the desktop's too; none, where it is not on the screen.
    static func frame(of id: CGWindowID) -> CGRect? {
        let told = CGWindowListCopyWindowInfo(.optionIncludingWindow, id) as? [[CFString: Any]]
        return told?.first { $0[kCGWindowIsOnscreen] as? Bool == true }.flatMap(Window.init)?.frame
    }

    /// The window of that app that is in front of its others, as the system has it: the app itself is not asked.
    static func front(of app: pid_t, among all: [Window] = shown()) -> CGRect? {
        all.first { $0.owner == app && $0.layer == 0 && !$0.isClear }?.frame
    }

    /// The app has a menu open.
    static func hasMenu(of app: pid_t) -> Bool { !menuIds(of: app).isEmpty }

    /// The menus it has open, each by its own number: one that was shut is seen until it has faded.
    static func menuIds(of app: pid_t) -> Set<CGWindowID> { Set(menus(of: app, among: shown()).map(\.id)) }

    /// Who knows what of an app stands at a place: the app itself, or whose the menu over it is.
    static func teller(of app: pid_t, at point: CGPoint) -> pid_t {
        menus(of: app, among: shown()).first { $0.frame.contains(point) }?.owner ?? app
    }

    /// The menus an app has open. A part of its window may be drawn by a program of its own, whose the menu is then: one with no
    /// window beside it.
    static func menus(of app: pid_t, among all: [Window]) -> [Window] {
        let menus = all.filter { $0.layer == Int(CGWindowLevelForKey(.popUpMenuWindow)) && !$0.isClear }
        if menus.isEmpty { return [] }
        let windows = all.filter { $0.layer == 0 }
        return menus.filter { menu in
            menu.owner == app || menu.owner != getpid() && !windows.contains { $0.owner == menu.owner }
                && windows.contains { $0.owner == app && $0.frame.intersects(menu.frame) }
        }
    }
}

private extension Window {
    init?(_ info: [CFString: Any]) {
        guard let id = info[kCGWindowNumber] as? CGWindowID, let owner = info[kCGWindowOwnerPID] as? pid_t,
              let bounds = info[kCGWindowBounds] as? NSDictionary, let frame = CGRect(dictionaryRepresentation: bounds) else { return nil }
        let isClear = (info[kCGWindowAlpha] as? Double ?? 1) <= 0
        self.init(id: id, owner: owner, layer: info[kCGWindowLayer] as? Int ?? 0, frame: frame, isClear: isClear)
    }
}
