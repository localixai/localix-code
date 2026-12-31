// The leaves the system gives: to read and put a text in other apps, to see their windows, and to hear the microphone.
import AppKit
import ApplicationServices
import AVFoundation

/// Whether the app may hear the microphone.
struct Hears: Encodable, Sendable { let hears: Bool }

enum Access {
    static var reads: Bool { AXIsProcessTrusted() }

    /// A picture of one window can be taken since macOS 14.
    static var sees: Bool {
        guard #available(macOS 14, *) else { return false }
        return CGPreflightScreenCaptureAccess()
    }

    /// The system asks, and shows its page itself where the person has said no before.
    static func askToRead() {
        _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary)
    }

    /// The system asks once; after that it says no more than no, and its page is shown instead.
    @MainActor static func askToSee() {
        guard #available(macOS 14, *) else { return }
        let asked = UserDefaults.standard.bool(forKey: "askedToSeeWindows")
        UserDefaults.standard.set(true, forKey: "askedToSeeWindows")
        guard !CGRequestScreenCaptureAccess(), asked else { return }
        show("Privacy_ScreenCapture")
    }

    /// The system asks the person the first time, and this waits for their word. The page that records is told of it before it
    /// asks for itself: where they have said no, the engine leaves its question without any answer.
    static func hears() async -> Hears { Hears(hears: await AVCaptureDevice.requestAccess(for: .audio)) }

    /// The system's own page of one leave.
    @MainActor static func show(_ page: String) {
        let page = "x-apple.systempreferences:com.apple.preference.security?\(page)"
        if let page = URL(string: page) { NSWorkspace.shared.open(page) }
    }
}
