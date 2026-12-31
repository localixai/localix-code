// The text in front of the person, or an empty place for one; and the picture of its window.
import AppKit

@available(macOS 13, *)
enum Source {
    case field(any Typed, Field.Part)
    /// What was selected in an app that tells nothing of its fields.
    case copied(String)
    /// Nothing is typed yet; no field where the app does not tell of it.
    case blank((any Typed)?)

    var text: String {
        switch self {
        case let .field(_, part): part.text
        case let .copied(text): text
        case .blank: ""
        }
    }

    var field: (any Typed)? {
        switch self {
        case let .field(field, _): field
        case .copied: nil
        case let .blank(field): field
        }
    }
}

@available(macOS 13, *)
@MainActor
struct Reading {
    let source: Source
    /// Where the text stands.
    let frame: CGRect?
    /// The window's picture, begun while an empty place was still being looked into.
    var picture: Task<Picture, Error>?

    /// Nobody waits for it any more, or the app is behind another by now, whose words nobody asked about.
    private static func over(_ app: NSRunningApplication) -> Bool { Task.isCancelled || !app.isActive }

    static func of(_ app: NSRunningApplication) async throws(Field.Refusal) -> Reading {
        var field: Field?
        let refusal: Field.Refusal
        do {
            let found = try await self.found(in: app)
            field = found
            return try await at(found)
        } catch {
            refusal = error
        }
        guard [.none, .asleep, .empty].contains(refusal) else { throw refusal }
        return try await copied(from: app, field, after: refusal)
    }

    /// What stands in the field, and is meant there. With `any`, a number alone is a text too.
    static func at(_ field: Field, any: Bool = false) async throws(Field.Refusal) -> Reading {
        let came = await off { () -> Result<(Field.Part, CGRect?), Field.Refusal> in
            do throws(Field.Refusal) {
                let part = try field.part(any: any)
                return .success((part, field.frame(of: part.range)))
            } catch { return .failure(error) }
        }
        let (part, frame) = try came.get()
        return Reading(source: .field(Afar(field: field), part), frame: frame)
    }

    /// What the app copies as it is asked to, where it told of no text; else the place for one, if there is any.
    static func copied(from app: NSRunningApplication, _ field: Field?, after refusal: Field.Refusal) async throws(Field.Refusal) -> Reading {
        let blank = refusal != .none
        guard !over(app) else { throw .none }
        // A reply is wanted where nothing is typed: its picture is on its way meanwhile, if the system lets it be taken.
        let (place, frame) = await off { (field?.place, field?.frame(of: NSRange())) }
        let picture = blank && Access.sees ? Self.picture(of: app, at: place) : nil
        // An app may say that a field is empty and still have something selected in it, but mostly it is
        // right, and the person waits.
        if let text = await Paste.shared.copied(within: refusal == .empty ? Paste.glance : Paste.copying), text.contains(where: \.isLetter) {
            guard text.utf16.count <= Field.most else { throw .long }
            return Reading(source: .copied(text), frame: frame)
        }
        guard blank else { throw refusal }
        return Reading(source: .blank(field.map(Afar.init)), frame: frame, picture: picture)
    }

    /// The window of `app` with `place` in it, which is outlined; else the one that stands at `window`.
    static func picture(of app: NSRunningApplication, at place: CGRect?, in window: CGRect? = nil) -> Task<Picture, Error> {
        let id = app.processIdentifier
        return Task {
            guard #available(macOS 14, *) else { throw Late() }
            return try await within(Shot.patience) { try await Shot.taken(of: id, field: place, window: window) }
        }
    }

    /// The desktop with what lies on it, on the screen with `place`.
    static func desktop(of app: NSRunningApplication, round place: CGRect?) -> Task<Picture, Error> {
        let id = app.processIdentifier
        return Task {
            guard #available(macOS 14, *) else { throw Late() }
            return try await within(Shot.patience) { try await Shot.desktop(of: id, round: place) }
        }
    }

    /// The field. A page just opened takes a moment to tell of it; an app that sleeps is woken, which
    /// Chrome needs two seconds for, once in its life.
    private static func found(in app: NSRunningApplication) async throws(Field.Refusal) -> Field {
        for wait in [Duration.milliseconds(200), .seconds(3)] {
            var refusal: Field.Refusal?
            var field: Field?
            _ = await Paste.until(within: wait) {
                do throws(Field.Refusal) { field = try await Field(of: app) } catch { refusal = error }
                return field != nil || ![.asleep, .silent].contains(refusal)
            }
            if let field { return field }
            if let refusal, ![.asleep, .silent].contains(refusal) { throw refusal }
            // It was asked twice and said nothing: to wake it would only take longer.
            if refusal == .silent { throw .silent }
            if Task.isCancelled { throw .none }
            await Field.wake(app.processIdentifier)
        }
        throw .asleep
    }
}
