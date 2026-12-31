// A value to and from what the system carries between apps. Text, numbers and lists are what they are; a thing of the app's
// is told by what it stands in, out to the app itself.
import AppKit
import ApplicationServices

@available(macOS 13, *)
extension Worth {
    private typealias Told = NSAppleEventDescriptor

    /// As an app is told it.
    var descriptor: NSAppleEventDescriptor {
        switch self {
        case let .text(text): return Told(string: text)
        case let .number(number): return Int32(exactly: number).map(Told.init(int32:)) ?? Told(double: number)
        case let .flag(flag): return Told(boolean: flag)
        case .missing: return Told(typeCode: "msng".code)
        case let .type(code): return Told(typeCode: code.code)
        case let .choice(code): return Told(enumCode: code.code)
        case let .date(at): return Told(date: Date(timeIntervalSince1970: at))
        case let .file(path): return Told(fileURL: URL(fileURLWithPath: (path as NSString).expandingTildeInPath))
        case let .list(all): return Self.list(all)
        case let .record(fields): return Self.record(fields.mapValues(\.descriptor))
        case let .named(fields):
            let all = Told.list()
            for (name, value) in fields {
                all.insert(Told(string: name), at: 0)
                all.insert(value.descriptor, at: 0)
            }
            return Self.record(["usrf": all])
        case let .thing(want, form, key, from):
            let all = ["want": Told(typeCode: want.code), "form": Told(enumCode: form.code), "seld": key.descriptor, "from": from?.descriptor ?? .null()]
            return Self.record(all, as: "obj ")
        case let .ordinal(which): return Self.raw("abso", which)
        case let .range(from, to): return Self.record(["star": from.descriptor, "stop": to.descriptor], as: "rang")
        case let .test(sign, left, right):
            return Self.record(["relo": Told(enumCode: sign.code), "obj1": left.descriptor, "obj2": right.descriptor], as: "cmpd")
        case let .tests(how, tests): return Self.record(["logc": Told(enumCode: how.code), "term": Self.list(tests)], as: "logi")
        case .it: return Told(descriptorType: "exmn".code, data: nil) ?? .null()
        case .whole: return Told(descriptorType: "ccnt".code, data: nil) ?? .null()
        case let .place(which, thing):
            return Self.record(["kobj": thing?.descriptor ?? .null(), "kpos": Told(enumCode: which.code)], as: "insl")
        case let .numbers(what, all):
            guard what == "frame", all.count == 4 else { return Self.list(all.map(Worth.number)) }
            // The system has its sides from the top, each in two bytes.
            let sides = [all[1], all[0], all[3], all[2]].map(Self.side)
            return sides.withUnsafeBytes { Told(descriptorType: "qdrt".code, data: Data($0)) } ?? .null()
        case .bytes: return .null()
        }
    }

    /// What is farther than two bytes go is as far as they do, and what is no number is nought: a number of a program's may be any.
    static func side(_ number: Double) -> Int16 {
        number.isNaN ? 0 : Int16(max(Double(Int16.min), min(Double(Int16.max), number.rounded())))
    }

    private static func list(_ all: [Worth]) -> NSAppleEventDescriptor {
        let list = Told.list()
        for one in all { list.insert(one.descriptor, at: 0) }
        return list
    }

    private static func record(_ fields: [String: NSAppleEventDescriptor], as type: String? = nil) -> NSAppleEventDescriptor {
        let record = Told.record()
        for (code, value) in fields { record.setDescriptor(value, forKeyword: code.code) }
        return type.flatMap { record.coerce(toDescriptorType: $0.code) } ?? record
    }

    private static func raw(_ type: String, _ code: String) -> NSAppleEventDescriptor {
        var code = code.code
        return Told(descriptorType: type.code, bytes: &code, length: MemoryLayout<FourCharCode>.size) ?? .null()
    }

    private static let texts: Set = ["utxt", "TEXT", "utf8", "ut16", "itxt", "cstr"]
    private static let numbers: Set = ["long", "shor", "comp", "magn", "ucom", "ushr", "doub", "sing", "exte", "ldbl", "fixd"]

    /// What an app has answered.
    init(_ told: NSAppleEventDescriptor) {
        let type = String(code: told.descriptorType)
        switch type {
        case _ where Self.texts.contains(type): self = .text(told.stringValue ?? "")
        case _ where Self.numbers.contains(type): self = .number(told.doubleValue)
        case "bool", "true", "fals": self = .flag(told.booleanValue)
        case "null": self = .missing
        case "type": self = told.typeCodeValue == "msng".code ? .missing : .type(String(code: told.typeCodeValue))
        case "enum": self = .choice(String(code: told.enumCodeValue))
        case "ldt ": self = told.dateValue.map { .date($0.timeIntervalSince1970) } ?? .missing
        case "furl", "bmrk", "alis", "fss ": self = Self.file(told)
        case "list": self = .list((0 ..< told.numberOfItems).compactMap { told.atIndex($0 + 1).map(Worth.init) })
        case "reco": self = Self.record(told)
        case "obj ": self = Self.thing(told)
        case "abso": self = .ordinal(String(code: told.data.reduce(0) { $0 << 8 | FourCharCode($1) }.byteSwapped))
        case "qdrt": self = Self.frame(told.data)
        default: self = told.coerce(toDescriptorType: "utxt".code)?.stringValue.map(Worth.text) ?? .bytes(type, told.data.count)
        }
    }

    private static func file(_ told: NSAppleEventDescriptor) -> Worth {
        (told.fileURLValue ?? told.coerce(toDescriptorType: "furl".code)?.fileURLValue).map { .file($0.path) } ?? .missing
    }

    private static func fields(_ told: NSAppleEventDescriptor) -> [String: NSAppleEventDescriptor] {
        (0 ..< max(0, told.numberOfItems)).reduce(into: [:]) { all, at in
            all[String(code: told.keywordForDescriptor(at: at + 1))] = told.atIndex(at + 1)
        }
    }

    private static func record(_ told: NSAppleEventDescriptor) -> Worth {
        var all = fields(told)
        guard let own = all.removeValue(forKey: "usrf") else { return .record(all.mapValues(Worth.init)) }
        let named = stride(from: 1, to: own.numberOfItems, by: 2).compactMap { at in
            own.atIndex(at)?.stringValue.flatMap { name in own.atIndex(at + 1).map { (name, Worth($0)) } }
        }
        return .named(Dictionary(named, uniquingKeysWith: { one, _ in one }).merging(all.mapValues(Worth.init)) { one, _ in one })
    }

    private static func thing(_ told: NSAppleEventDescriptor) -> Worth {
        guard let all = told.coerce(toDescriptorType: "reco".code).map(fields), let want = all["want"], let form = all["form"], let key = all["seld"] else {
            return .bytes("obj ", told.data.count)
        }
        let from = all["from"].map(Worth.init)
        return .thing(want: String(code: want.typeCodeValue), form: String(code: form.enumCodeValue), key: Worth(key), from: from == .missing ? nil : from)
    }

    private static func frame(_ data: Data) -> Worth {
        let sides = data.withUnsafeBytes { Array($0.bindMemory(to: Int16.self)).map(Double.init) }
        return sides.count == 4 ? .numbers("frame", [sides[1], sides[0], sides[3], sides[2]]) : .bytes("qdrt", data.count)
    }
}
