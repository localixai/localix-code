// A date or a time set in a control: told to it, else typed into its parts, as a page's field for one has them, in whatever order
// the person's language puts them.
import ApplicationServices
import Foundation

@available(macOS 13, *)
extension Hand {
    /// So long the caret may take to come into a part, and a page that says nothing of it is given.
    private static let moves = Duration.milliseconds(300)

    func date(_ text: String, in node: Node, inPage: Bool) async throws(Words) -> String? {
        guard let want = Self.date(text.tidy) else { throw Words("it takes a date as 2026-12-31 or 2026-12-31T18:30, and a time as 18:30") }
        let took = await off { () -> Bool in
            guard node.set(kAXValueAttribute, want as CFDate), let now = node.value(kAXValueAttribute) as? Date else { return false }
            return abs(now.timeIntervalSince(want)) < 60
        }
        if took { return nil }
        let (parts, kind) = await off {
            let parts = Self.parts(of: node)
            return (parts, Parts(parts, of: node))
        }
        guard let kind else { throw Words("it does not take that date") }
        try await front()
        let orders = await off { Self.isDayFirst(parts) }.map { [$0] } ?? [Parts.isDayFirst, !Parts.isDayFirst]
        for isDayFirst in orders {
            let typed = kind.typed(want, isDayFirst: isDayFirst)
            for (part, letters) in zip(parts, typed) {
                let number = Double(letters)
                // One that stands there already would say so before it has heard a key.
                if let number, await off({ Self.number(in: part) == number }) { continue }
                guard await off({ part.set(kAXFocusedAttribute, kCFBooleanTrue) }) else { throw Words("the caret does not go into its parts") }
                // A page that was only just asked for the first time moves its caret later than it says so.
                _ = await Paste.until(within: Self.moves) { await off { Self.caret(in: part, of: app) } }
                for letter in letters { Chord(String(letter))?.press(in: app) }
                // The keys come after the word to go to the next part, unless they are waited for: it would hear the last of them.
                guard let number else {
                    try? await Task.sleep(for: .milliseconds(40))
                    continue
                }
                _ = await Paste.until(within: .milliseconds(400)) { await off { Self.number(in: part) == number } }
            }
            let stands: @Sendable () -> Bool = {
                if let now = node.value(kAXValueAttribute) as? Date { return kind.shown(now) == kind.shown(want) }
                // One browser tells of the parts alone.
                return zip(parts, typed).allSatisfy { part, letters in Double(letters).map { $0 == Self.number(in: part) } ?? true }
            }
            if await Paste.until(within: Self.soon, { await off(stands) }) { return nil }
            // A time has no other order.
            if !kind.hasDay { break }
        }
        let now = await off { node.value(kAXValueAttribute) as? Date }
        throw Words("it was typed, and the field shows \(now.map(kind.shown) ?? "nothing") instead")
    }

    static func number(in part: Node) -> Double? { (part.value(kAXValueAttribute) as? NSNumber)?.doubleValue }

    static func most(of part: Node) -> Double { (part.value(kAXMaxValueAttribute) as? NSNumber)?.doubleValue ?? 0 }

    /// By how high its parts go, where they say so: a month to 12, a day to 31.
    static func isDayFirst(_ parts: [Node]) -> Bool? {
        let most = parts.prefix(3).map(most)
        guard let month = most.firstIndex(of: 12), let day = most.firstIndex(of: 31) else { return nil }
        return day < month
    }

    /// The day, the month and the rest, from the left.
    static func parts(of field: Node) -> [Node] {
        var (line, limit) = ([field], Limit(.milliseconds(500), 100))
        while !line.isEmpty, limit.spend() {
            let kids = line.flatMap { $0.nodes(kAXChildrenAttribute, most: 20) }
            let parts = kids.filter { $0.string(kAXRoleAttribute) == kAXIncrementorRole }
            if !parts.isEmpty { return parts }
            line = kids
        }
        return []
    }

    static func date(_ text: String) -> Date? {
        let reads = Facts.clock
        for shape in ["yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd'T'HH:mm", "yyyy-MM-dd HH:mm", "yyyy-MM-dd", "HH:mm"] {
            reads.dateFormat = shape
            // A time by itself is one of the first day there is, as a page counts.
            if shape == "HH:mm" { reads.defaultDate = Date(timeIntervalSince1970: -Double(TimeZone.current.secondsFromGMT(for: .init(timeIntervalSince1970: 0)))) }
            if let date = reads.date(from: text) { return date }
        }
        return ISO8601DateFormatter().date(from: text)
    }
}

/// What the parts of a field for a date are, told by how far they go, where they say so: no day or minute goes as far as a year. Else by how many there
/// are and how wide: a year is as wide as two of the others, though not of the letters that stand there before any number does.
@available(macOS 13, *)
struct Parts: Equatable {
    /// Where the year stands among the three of a day; none, there is a time alone.
    let year: Int?
    /// How many tell the time after them.
    let time: Int

    var hasDay: Bool { year != nil }

    /// The days of a year, past which only the years go; and where one only says that it has no end.
    private static let years = 367.0 ... 1_000_000

    init?(_ parts: [Node], of field: Node) {
        self.init(widths: parts.map { $0.frame?.width ?? 0 }, most: parts.map(Hand.most), isDate: field.string(kAXRoleAttribute) == "AXDateField")
    }

    /// `isDate`: the field says that it is of a day, which a page that has only just begun to be asked does before its parts say anything.
    init?(widths: [CGFloat], most: [Double] = [], isDate: Bool = false) {
        guard widths.count > 1 else { return nil }
        let day = widths.prefix(3)
        let wide = most.prefix(3).firstIndex(where: Self.years.contains)
            ?? (day.count == 3 ? day.indices.first { at in day.indices.allSatisfy { $0 == at || day[at] > day[$0] * (isDate ? 1 : 1.5) } } : nil)
        (year, time) = (wide, widths.count - (wide == nil ? 0 : 3))
        guard time == 0 || time > 1 else { return nil }
    }

    /// In the person's language the day comes before the month.
    static var isDayFirst: Bool {
        let shape = DateFormatter.dateFormat(fromTemplate: "yMd", options: 0, locale: .current) ?? "dMy"
        return (shape.firstIndex(of: "d") ?? shape.startIndex) < (shape.firstIndex(of: "M") ?? shape.endIndex)
    }

    /// What is typed into each.
    func typed(_ date: Date, isDayFirst: Bool) -> [String] {
        let all = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
        let two = { (part: Int?) in String(format: "%02d", part ?? 0) }
        var out: [String] = []
        if let year {
            out = isDayFirst ? [two(all.day), two(all.month)] : [two(all.month), two(all.day)]
            out.insert(String(format: "%04d", all.year ?? 0), at: year)
        }
        guard time > 0 else { return out }
        // Past the seconds, or with no room for them, the last says which half of the day it is.
        let (hour, isHalved) = (all.hour ?? 0, time > 2)
        out += [two(isHalved ? (hour + 11) % 12 + 1 : hour), two(all.minute)]
        if time > 3 { out.append(two(all.second)) }
        if isHalved { out.append(hour < 12 ? "a" : "p") }
        return out
    }

    /// What the parts of a field say together, as it is written into one; none, where one of them is empty.
    static func told(by parts: [Node], of field: Node) -> String? {
        let isSet = { (part: Node) in (Hand.number(in: part) ?? 0) > 0 || (part.string(kAXValueDescriptionAttribute) ?? "").count > 1 }
        guard let kind = Parts(parts, of: field), parts.allSatisfy(isSet) else { return nil }
        return kind.told(parts.map { Int(Hand.number(in: $0) ?? 0) }, isDayFirst: Hand.isDayFirst(parts) ?? isDayFirst)
    }

    /// The same of their numbers, in the order the parts stand in.
    func told(_ numbers: [Int], isDayFirst: Bool) -> String? {
        guard numbers.count == time + (hasDay ? 3 : 0) else { return nil }
        var (day, clock) = (String?.none, String?.none)
        if let year {
            let others = numbers.prefix(3).indices.filter { $0 != year }.map { numbers[$0] }
            day = String(format: "%04d-%02d-%02d", numbers[year], others[isDayFirst ? 1 : 0], others[isDayFirst ? 0 : 1])
        }
        if time > 0 {
            let all = numbers.suffix(time).map(\.self)
            // The last says which half of the day it is, the second one by 2.
            clock = String(format: "%02d:%02d", time > 2 ? all[0] % 12 + (all[time - 1] == 2 ? 12 : 0) : all[0], all[1])
        }
        return [day, clock].compactMap(\.self).joined(separator: "T")
    }

    /// As much of a date as there are parts for.
    func shown(_ date: Date) -> String {
        let clock = Facts.clock
        // A page tells a day as its midnight by the clock of today, an hour off in the other half of the year.
        let date = time == 0 ? date.addingTimeInterval(7200) : date
        clock.dateFormat = [year == nil ? nil : "yyyy-MM-dd", time == 0 ? nil : "HH:mm"].compactMap { $0 }.joined(separator: "'T'")
        return clock.string(from: date)
    }
}
