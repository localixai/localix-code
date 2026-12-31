// A value as an app is told it in a command and answers one with, and the same as JSON, which the page has it by
// (`packages/hands/src/commands/wire.ts`). What JSON has no word for is an object of one key, which says what it is.
import AppKit

@available(macOS 13, *)
indirect enum Worth: Equatable, Sendable {
    case text(String), number(Double), flag(Bool), list([Worth])
    /// The app has no value there.
    case missing
    /// By the codes the app has for its fields, and by the names of one that has none.
    case record([String: Worth]), named([String: Worth])
    case type(String), choice(String), date(Double), file(String)
    /// A thing of the app's: what kind, by what it is told from the others (`form`, `key`), and in what it stands.
    case thing(want: String, form: String, key: Worth, from: Worth?)
    /// The first, the last, every one.
    case ordinal(String)
    case range(Worth, Worth)
    case test(is: String, Worth, Worth), tests(how: String, [Worth])
    /// The one a test is of; what a range is in.
    case it, whole
    /// Before or after a thing, or at an end of what stands in it.
    case place(String, of: Worth?)
    /// The sides of a frame, from the left and the top; a point.
    case numbers(String, [Double])
    /// So many bytes of a kind nobody reads here.
    case bytes(String, Int)

    /// The files in it. `texts`: a path that is written out is one too.
    func files(texts: Bool) -> [URL] {
        switch self {
        case let .file(path): [URL(fileURLWithPath: (path as NSString).expandingTildeInPath)]
        case let .text(path) where texts && (path.hasPrefix("/") || path.hasPrefix("~")): [URL(fileURLWithPath: (path as NSString).expandingTildeInPath)]
        case let .list(all): all.flatMap { $0.files(texts: texts) }
        case let .record(all), let .named(all): all.values.flatMap { $0.files(texts: texts) }
        default: []
        }
    }
}

@available(macOS 13, *)
extension Worth: Codable {
    private enum Key: String, CodingKey, CaseIterable {
        case type, choice, date, file, record, named, want, ordinal, range, test, tests, it, whole, place, frame, point, colour, bytes
        case form, key, from, how, of, size
    }

    init(from decoder: Decoder) throws {
        if let one = try? decoder.singleValueContainer() {
            if one.decodeNil() { self = .missing; return }
            if let flag = try? one.decode(Bool.self) { self = .flag(flag); return }
            if let number = try? one.decode(Double.self) { self = .number(number); return }
            if let text = try? one.decode(String.self) { self = .text(text); return }
            if let list = try? one.decode([Worth].self) { self = .list(list); return }
        }
        let all = try decoder.container(keyedBy: Key.self)
        func one<T: Decodable>(_ key: Key, _ of: T.Type = T.self) throws -> T { try all.decode(T.self, forKey: key) }
        switch all.allKeys.first(where: { ![.form, .key, .from, .how, .of, .size].contains($0) }) {
        case .type: self = .type(try one(.type))
        case .choice: self = .choice(try one(.choice))
        case .date: self = .date(try one(.date))
        case .file: self = .file(try one(.file))
        case .record: self = .record(try one(.record))
        case .named: self = .named(try one(.named))
        case .want: self = .thing(want: try one(.want), form: try one(.form), key: try one(.key), from: try all.decodeIfPresent(Worth.self, forKey: .from))
        case .ordinal: self = .ordinal(try one(.ordinal))
        case .range:
            let ends: [Worth] = try one(.range)
            guard ends.count == 2 else { throw DecodingError.dataCorruptedError(forKey: .range, in: all, debugDescription: "two ends") }
            self = .range(ends[0], ends[1])
        case .test:
            let sides: [Worth] = try one(.of)
            guard sides.count == 2 else { throw DecodingError.dataCorruptedError(forKey: .of, in: all, debugDescription: "two sides") }
            self = .test(is: try one(.test), sides[0], sides[1])
        case .tests: self = .tests(how: try one(.how), try one(.tests))
        case .it: self = .it
        case .whole: self = .whole
        case .place: self = .place(try one(.place), of: try all.decodeIfPresent(Worth.self, forKey: .of))
        case .frame: self = .numbers("frame", try one(.frame))
        case .point: self = .numbers("point", try one(.point))
        case .colour: self = .numbers("colour", try one(.colour))
        default: throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "no value"))
        }
    }

    func encode(to encoder: Encoder) throws {
        var one = encoder.singleValueContainer()
        switch self {
        case let .text(text): return try one.encode(text)
        case let .number(number): return try one.encode(number)
        case let .flag(flag): return try one.encode(flag)
        case let .list(all): return try one.encode(all)
        case .missing: return try one.encodeNil()
        default: break
        }
        var all = encoder.container(keyedBy: Key.self)
        switch self {
        case let .type(code): try all.encode(code, forKey: .type)
        case let .choice(code): try all.encode(code, forKey: .choice)
        case let .date(at): try all.encode(at, forKey: .date)
        case let .file(path): try all.encode(path, forKey: .file)
        case let .record(fields): try all.encode(fields, forKey: .record)
        case let .named(fields): try all.encode(fields, forKey: .named)
        case let .thing(want, form, key, from):
            try all.encode(want, forKey: .want)
            try all.encode(form, forKey: .form)
            try all.encode(key, forKey: .key)
            try all.encodeIfPresent(from, forKey: .from)
        case let .ordinal(which): try all.encode(which, forKey: .ordinal)
        case let .range(from, to): try all.encode([from, to], forKey: .range)
        case let .test(sign, left, right):
            try all.encode(sign, forKey: .test)
            try all.encode([left, right], forKey: .of)
        case let .tests(how, tests):
            try all.encode(how, forKey: .how)
            try all.encode(tests, forKey: .tests)
        case .it: try all.encode(true, forKey: .it)
        case .whole: try all.encode(true, forKey: .whole)
        case let .place(which, thing):
            try all.encode(which, forKey: .place)
            try all.encodeIfPresent(thing, forKey: .of)
        case let .numbers(what, numbers): try all.encode(numbers, forKey: Key(rawValue: what) ?? .frame)
        case let .bytes(kind, size):
            try all.encode(kind, forKey: .bytes)
            try all.encode(size, forKey: .size)
        case .text, .number, .flag, .list, .missing: break
        }
    }
}

/// Four letters, as the system has them in one number.
extension String {
    var code: FourCharCode { unicodeScalars.prefix(4).reduce(0) { $0 << 8 | FourCharCode($1.value & 0xFF) } }

    init(code: FourCharCode) {
        self = String(String.UnicodeScalarView([24, 16, 8, 0].compactMap { Unicode.Scalar(code >> $0 & 0xFF) }))
    }
}
