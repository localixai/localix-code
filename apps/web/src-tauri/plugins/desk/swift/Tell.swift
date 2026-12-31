// Commands an app is given in its own words, without its window and without the person's keys: what it is asked is answered by the
// app itself, in one trip for as many things as are asked after. The system asks the person once for each app whether it may be.
import AppKit
import ApplicationServices

/// The question `terms`: the words of the app of that name.
struct TermsAsk: Decodable, Sendable {
    let app: String
    /// As a command's: one that tells its words itself is asked for them only where the person lets it be.
    var asks: Bool?
}

/// The question `runs`: whether the app of that id does, which a command would have it do.
struct RunsAsk: Decodable, Sendable { let app: String }
struct Runs: Encodable, Sendable { let runs: Bool }

/// The question `tell`: one command to the app of that id.
@available(macOS 13, *)
struct TellAsk: Decodable, Sendable {
    /// Its bundle's.
    let app: String
    /// Its eight letters.
    let command: String
    var direct: Worth?
    /// By their four.
    var fields: [String: Worth]?
    /// So many seconds it is waited for.
    var within: Double?
    /// The system may ask the person whether the app is to be told anything from here, which it does once for each. Without it the answer is
    /// `asks` where it would.
    var asks: Bool?

    /// Every file that is named in it; to open one by its path alone is to name it too.
    var files: [URL] {
        let all = [direct].compactMap(\.self) + (fields ?? [:]).values
        return all.flatMap { $0.files(texts: command == "aevtodoc") }
    }
}

/// The answer to `terms`.
@available(macOS 13, *)
struct Worded: Encodable, Sendable {
    let id, name: String
    let terms: Terms
}

@available(macOS 13, *)
enum Tell {
    /// Apps that have no window of their own to be opened by, and take commands.
    private static let system = ["Finder", "System Events", "Shortcuts Events", "Image Events"].map {
        URL(fileURLWithPath: "/System/Library/CoreServices/\($0).app")
    }
    /// What runs what it is told: a command of the shell is no command of an app.
    private static let runners: Set = ["com.apple.ScriptEditor2", "com.apple.Automator", "com.apple.ScriptEditor", "com.latenightsw.ScriptDebugger8"]
    private static let starting = Duration.seconds(10)
    /// So long an app is waited for that tells its words itself.
    private static let telling = Duration.seconds(8)

    /// The app that is meant, and its words.
    static func terms(_ ask: TermsAsk) async throws(Words) -> Worded {
        let running = await MainActor.run { NSWorkspace.shared.runningApplications.filter { !$0.isTerminated && $0.activationPolicy == .regular }.map(Named.init) }
        let named = try Named.meant(by: ask.app, running: running) { Named.installed() + system.map(Named.init) }
        if let why = named.refusal { throw why }
        let name = named.names.first ?? named.id
        if Field.terminal(named.id) || runners.contains(named.id) { throw Words("\(name) runs what it is told, and is told nothing from here: commands of the shell are run by your own tools") }
        guard let place = named.place else { throw Words("nobody knows where \(name) stands") }
        var terms = try Terms.of(place)
        if terms == nil, Terms.tellsAsItRuns(place) {
            try await allowed(try await started(named.id), asks: ask.asks == true)
            terms = try await told(by: place, name)
        }
        guard let terms else { throw Words("\(name) takes no commands: work in its window, open('\(name)')") }
        return Worded(id: named.id, name: name, terms: terms)
    }

    private static func told(by place: URL, _ name: String) async throws(Words) -> Terms? {
        do {
            let answer = try await within(telling) {
                await off { () -> Result<Terms?, Words> in
                    do throws(Words) { return .success(try Terms.told(by: place)) } catch { return .failure(error) }
                }
            }
            return try answer.get()
        } catch let why as Words { throw why } catch { throw Words("\(name) does not say what commands it takes: work in its window, open('\(name)')") }
    }

    static func tell(_ ask: TellAsk) async throws(Words) -> Worth {
        guard ask.command.unicodeScalars.count == 8 else { throw Words("a command has eight letters") }
        for file in ask.files {
            // A document is opened by any app; a program by none, whatever it is called.
            if ask.command == "aevtodoc", Opens.isProgram(file) { throw Words("\"\(file.lastPathComponent.first(60))\" is a program, or starts one: nothing is started from here") }
            if Opens.isBegun(file.path) { throw Words("what stands in \"\(file.path.first(200))\" begins by itself: that is the person's to put there") }
        }
        if let why = Named(id: ask.app, names: [], place: nil).refusal { throw why }
        let app = try await started(ask.app)
        try await allowed(app, asks: ask.asks == true)
        // The person may have taken long over that, and stopped what the command is of: it is given once more by who still wants it.
        if ask.asks == true { return .missing }
        let answer = await off { () -> Result<Worth, Words> in
            do throws(Words) { return .success(try send(ask, to: app.processIdentifier)) } catch { return .failure(error) }
        }
        return try answer.get()
    }

    static func runs(_ ask: RunsAsk) -> Runs {
        Runs(runs: NSRunningApplication.runningApplications(withBundleIdentifier: ask.app).contains { !$0.isTerminated })
    }

    /// The app as it runs; one that does not is started where nobody sees it.
    private static func started(_ id: String) async throws(Words) -> NSRunningApplication {
        if let app = NSRunningApplication.runningApplications(withBundleIdentifier: id).first(where: { !$0.isTerminated }) { return app }
        guard let place = NSWorkspace.shared.urlForApplication(withBundleIdentifier: id) else { throw Words("the app is not on this Mac") }
        do {
            let app = try await within(starting) {
                let how = NSWorkspace.OpenConfiguration()
                (how.activates, how.hides, how.addsToRecentItems) = (false, true, false)
                return try await NSWorkspace.shared.openApplication(at: place, configuration: how)
            }
            _ = await Paste.until(within: starting) { app.isFinishedLaunching || app.isTerminated }
            return app
        } catch { throw Words("\(place.deletingPathExtension().lastPathComponent) did not start") }
    }

    /// Whether the person lets the app be told anything; where the system has not asked them yet it may, and is waited for.
    private static func allowed(_ app: NSRunningApplication, asks: Bool) async throws(Words) {
        let id = app.processIdentifier
        let said = await off { () -> OSStatus in
            let target = NSAppleEventDescriptor(processIdentifier: id)
            guard let to = target.aeDesc else { return OSStatus(procNotFound) }
            return AEDeterminePermissionToAutomateTarget(to, typeWildCard, typeWildCard, asks)
        }
        if said == OSStatus(errAEEventNotPermitted) { throw Words("denied") }
        if said == OSStatus(errAEEventWouldRequireUserConsent) { throw Words("asks") }
    }

    private static func send(_ ask: TellAsk, to app: pid_t) throws(Words) -> Worth {
        let (suite, name) = (String(ask.command.prefix(4)), String(ask.command.suffix(4)))
        let event = NSAppleEventDescriptor(
            eventClass: suite.code, eventID: name.code, targetDescriptor: NSAppleEventDescriptor(processIdentifier: app),
            returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID)
        )
        if let direct = ask.direct { event.setParam(direct.descriptor, forKeyword: keyDirectObject) }
        for (code, value) in ask.fields ?? [:] { event.setParam(value.descriptor, forKeyword: code.code) }
        let reply: NSAppleEventDescriptor
        do {
            reply = try event.sendEvent(options: [.waitForReply, .canInteract], timeout: ask.within ?? 60)
        } catch { throw Words("error \((error as NSError).code)") }
        if let number = reply.paramDescriptor(forKeyword: keyErrorNumber)?.int32Value, number != 0 {
            let said = reply.paramDescriptor(forKeyword: keyErrorString)?.stringValue ?? ""
            throw Words("error \(number)\(said.isEmpty ? "" : ": \(said.first(400))")")
        }
        return reply.paramDescriptor(forKeyword: keyDirectObject).map(Worth.init) ?? .missing
    }
}
