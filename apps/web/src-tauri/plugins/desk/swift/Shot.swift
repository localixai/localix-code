// A picture of the one window the person types in, for the model to read what is said there: taken
// into memory alone, no wider than a model looks at, with the field outlined so that it is known.
import AppKit
import ScreenCaptureKit

@available(macOS 14, *)
enum Shot {
    enum Refusal: Error {
        /// The system does not let the app see other windows.
        case leave
        /// There is no window to see.
        case none
    }

    /// The system takes it in a moment, or does not at all.
    static let patience = Duration.seconds(10)

    /// The longest side, in pixels: models make a larger one smaller.
    private static let most = CGFloat(1568)

    /// The window of `app` with the field at `field` in it, from the top left of the main screen, else the one at `window`;
    /// its first one where neither is told.
    static func taken(of app: pid_t, field: CGRect?, window: CGRect? = nil) async throws -> Picture {
        guard CGPreflightScreenCaptureAccess() else { throw Refusal.leave }
        guard let running = NSRunningApplication(processIdentifier: app), !Field.secret(running) else { throw Refusal.none }
        let all = Window.shown()
        let own = all.filter { $0.owner == app }
        guard let one = Self.window(among: own, field: field, window: window) else { throw Refusal.none }
        let menus = Window.menus(of: app, among: all)
        return try await menus.isEmpty ? taken(of: one, field: field) : taken(of: one, under: menus)
    }

    /// That window, whatever lies over it.
    static func taken(of one: Window, field: CGRect? = nil) async throws -> Picture {
        guard CGPreflightScreenCaptureAccess() else { throw Refusal.leave }
        let id = one.id
        let seen = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        guard let shown = seen.windows.first(where: { $0.windowID == id }) else { throw Refusal.none }
        return try await taken(SCContentFilter(desktopIndependentWindow: shown), of: one, field: field)
    }

    /// The window with the menus that are open over it, which are windows of their own and may hang out of it.
    private static func taken(of one: Window, under menus: [Window]) async throws -> Picture {
        let seen = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        let area = menus.reduce(one.frame) { $0.union($1.frame) }
        let parts = Set(menus.map(\.id) + [one.id])
        // One that stands on two screens is taken alone.
        guard let screen = seen.displays.first(where: { $0.frame.contains(area) }) else { return try await taken(of: one) }
        let filter = SCContentFilter(display: screen, including: seen.windows.filter { parts.contains($0.windowID) })
        return try await taken(filter, of: one, field: nil, area: area, from: area.offsetBy(dx: -screen.frame.minX, dy: -screen.frame.minY))
    }

    /// The desktop as a person sees it once all windows are away: what lies on it and the picture behind, and of no app's window
    /// a thing. `place`: where on it they were.
    static func desktop(of finder: pid_t, round place: CGRect?) async throws -> Picture {
        guard CGPreflightScreenCaptureAccess() else { throw Refusal.leave }
        let seen = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        let all = seen.windows.map { Window(id: $0.windowID, owner: $0.owningApplication?.processID ?? 0, layer: $0.windowLayer, frame: $0.frame) }
        guard let icons = icons(of: finder, among: all, round: place),
              let screen = seen.displays.first(where: { $0.frame == icons.frame }) else { throw Refusal.none }
        let parts = Set(behind(icons, among: all).map(\.id) + [icons.id])
        let filter = SCContentFilter(display: screen, including: seen.windows.filter { parts.contains($0.windowID) })
        return try await taken(filter, of: icons, field: nil)
    }

    /// The Finder's own window on that layer, one a screen: with `place` in it, else on the main one.
    static func icons(of finder: pid_t, among all: [Window], round place: CGRect?) -> Window? {
        let own = all.filter { $0.owner == finder && $0.layer == Int(CGWindowLevelForKey(.desktopIconWindow)) }
        let there = place.flatMap { place in own.first { $0.frame.contains(CGPoint(x: place.midX, y: place.midY)) } }
        return there ?? own.first { $0.frame.origin == .zero } ?? own.first
    }

    /// The picture behind them.
    static func behind(_ icons: Window, among all: [Window]) -> [Window] {
        all.filter { $0.layer <= Int(CGWindowLevelForKey(.desktopWindow)) && $0.frame.intersects(icons.frame) }
    }

    private static func taken(_ filter: SCContentFilter, of one: Window, field: CGRect?, area: CGRect? = nil, from part: CGRect? = nil) async throws -> Picture {
        let frame = area ?? one.frame
        let scale = min(2, most / max(frame.width, frame.height))
        let shape = SCStreamConfiguration()
        shape.width = Int(frame.width * scale)
        shape.height = Int(frame.height * scale)
        (shape.ignoreShadowsSingleWindow, shape.ignoreShadowsDisplay) = (true, true)
        if let part { shape.sourceRect = part }
        // Windows that hang on this one stand out of its frame, as the toolbar of a browser in full screen does. Drawn with it
        // they shrink the picture until all is in, and every place in it stands elsewhere.
        if #available(macOS 14.2, *) { shape.includeChildWindows = false }
        shape.showsCursor = false
        let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: shape)
        let place = field.map { $0.offsetBy(dx: -frame.minX, dy: -frame.minY).scaled(by: scale) }
        guard let data = jpeg(image, marked: place) else { throw Refusal.none }
        return Picture(data: data, shown: Shown(window: one.id, frame: one.frame, width: image.width, height: image.height, area: area))
    }

    /// Of an app's windows, the front one first: the very one that is meant, else the one with that place in it.
    static func window(among own: [Window], field: CGRect?, window: CGRect?) -> Window? {
        let own = own.filter { $0.frame.width > 100 && $0.frame.height > 60 }
        if field == nil, let window, let one = own.first(where: { Window.same($0.frame, window) }) { return one }
        let there = (field ?? window).flatMap { place in own.first { $0.frame.contains(CGPoint(x: place.midX, y: place.midY)) } }
        return there ?? own.first
    }

    private static func jpeg(_ image: CGImage, marked place: CGRect?) -> Data? {
        let whole = CGRect(x: 0, y: 0, width: image.width, height: image.height)
        guard let board = CGContext(
            data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
        ) else { return nil }
        board.draw(image, in: whole)
        if let place {
            board.setStrokeColor(CGColor(srgbRed: 1, green: 0, blue: 1, alpha: 1))
            board.setLineWidth(3)
            // A picture is drawn from its bottom left.
            board.stroke(CGRect(x: place.minX, y: whole.height - place.maxY, width: place.width, height: place.height))
        }
        return board.makeImage().flatMap {
            NSBitmapImageRep(cgImage: $0).representation(using: .jpeg, properties: [.compressionFactor: 0.7])
        }
    }
}

private extension CGRect {
    func scaled(by scale: CGFloat) -> CGRect {
        CGRect(x: minX * scale, y: minY * scale, width: width * scale, height: height * scale)
    }
}
