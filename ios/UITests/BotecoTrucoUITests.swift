import XCTest

// Boteco Truco iOS: UI tests with screenshots, in name order.
//
// Environment (xcodebuild passes TEST_RUNNER_<NAME> to the runner as <NAME>; simulator processes can write host paths):
//   BT_SHOTS_DIR  host directory for PNG copies of every screenshot (portrait framebuffer; CI turns them upright).
//   BT_E2E_DIR    directory shared with ios/ci/guest.mjs, a Chromium player that joins the app's lobby. Unset: that
//                 part is skipped.

private let codePattern = "[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}"

private struct UITestFailure: LocalizedError, CustomStringConvertible {
    let description: String
    var errorDescription: String? { description }
}

final class BotecoTrucoUITests: XCTestCase {
    private var failShots = 0

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    // MARK: - Tests

    /// The launch splash, the title in English, and in Portuguese after the game's own language button.
    @MainActor
    func test1TitleAndLanguage() throws {
        let app = launch(reset: true, extraArguments: ["-BTHoldSplash"])
        let splash = app.descendants(matching: .any)["splash"]
        if poll(10, until: { splash.exists }) { shot("00-splash") }
        try waitForButton(app, "Play", timeout: 60)
        try require("the launch splash to fade out", 15) { !splash.exists }
        settle(1.5)
        shot("01-title-en")
        try waitForButton(app, "Português", timeout: 10).tap()
        try waitForButton(app, "Jogar", timeout: 30)
        settle(1.5)
        shot("01-title-pt")
        try waitForButton(app, "English", timeout: 10).tap()
        try waitForButton(app, "Play", timeout: 30)
    }

    /// A first match by touch: the first-table card, a whole hand, the standings, the next one; then left from the
    /// table menu and resumed after the app was closed for good.
    @MainActor
    func test2PlayLeaveAndResume() throws {
        var app = launch(reset: true)
        try waitForButton(app, "Play", timeout: 60).tap()
        let deal = try waitForButton(app, "Deal the cards", timeout: 20)
        settle(1)
        shot("02-first-table-card")
        deal.tap()
        try require("the first hand", 20) { holdsCards(app) && !deal.exists }
        let next = button(app, "Next hand"), advice = button(app, "Ask the waiter")
        // A card, as "7 of diamonds" or "3 of spades, manilha". The first tap lifts it, the second plays it.
        let card = firstCard(app)
        let accept = button(app, "Accept"), eleven = button(app, "Play (worth 3)")
        var moves = 0
        try require("the end of the first hand", 420) {
            if next.exists && next.isHittable {
                if moves > 0 { return true }
                // The others called truco and ran before my turn came: play on until I had one.
                next.tap(); settle(2); return false
            }
            for call in [accept, eleven] where call.exists && call.isEnabled && call.isHittable { call.tap(); moves += 1; return false }
            guard card.exists, card.isEnabled, card.isHittable, advice.exists, advice.isEnabled else { return false }
            if moves == 0 { advice.tap(); settle(0.7); shot("03-table-my-turn") }
            card.tap(); moves += 1
            return false
        }
        guard moves > 0 else { throw UITestFailure(description: "the hand ended without a move of mine") }
        print("note: the hand ended after \(moves) moves of mine")
        settle(1)
        shot("04-standings")
        next.tap()
        try require("the second hand", 30) { holdsCards(app) && !next.exists }
        settle(2)
        shot("05-second-hand")

        try require("the Table menu button", 10) { menuButton(app).exists }
        menuButton(app).tap()
        try require("the table menu", 10) { shows(app, "The table waits") }
        settle(1)
        shot("06-table-menu")
        try waitForButton(app, "Leave the table", timeout: 10).tap()
        let resume = button(app, containing: "Resume: ")
        try require("the resume button on the title", 20) { resume.exists }
        // WebKit writes localStorage from its own process a moment later.
        settle(3)
        app.terminate()
        app = launch(reset: false)
        let again = button(app, containing: "Resume: ")
        try require("the resume button after the app was closed", 60) { again.exists && again.isHittable }
        again.tap()
        try require("the same match back", 20) { holdsCards(app) && !again.exists }
        settle(1)
        shot("07-resumed")
    }

    /// A lobby on the real signalling server: name, room code, share sheet; a Chromium player (the engine the Android app
    /// runs on) joins by code and the match is dealt to both.
    @MainActor
    func test3Lobby() throws {
        let e2e = Self.dir("BT_E2E_DIR")
        let app = launch(reset: true)
        try waitForButton(app, "Create online table", timeout: 60).tap()
        var code = ""
        try require("a six-character room code (the lobby reached the signalling server)", 90) {
            code = roomCode(app) ?? ""
            return !code.isEmpty
        }
        print("app room \(code)")
        settle(1)
        shot("08-lobby")
        try waitForButton(app, "Share", timeout: 10).tap()
        try require("the share sheet", 20) { shareSheetUp(app) }
        _ = poll(30, until: { shows(app, "Invite to the table") })
        settle(1)
        shot("09-share-sheet")
        dismissShareSheet(app)
        try require("the share sheet to close", 10) { !shareSheetUp(app) }
        guard let dir = e2e else { throw XCTSkip("BT_E2E_DIR is not set: the browser guest was skipped") }
        Self.write(code, to: dir, "app-room.txt")
        try require("ChromeGuest in the app's lobby", 120) { shows(app, "ChromeGuest") }
        settle(1)
        shot("10-lobby-guest")
        try waitForButton(app, "Deal the cards", timeout: 10).tap()
        try require("the online table", 30) { holdsCards(app) }
        try require("the guest's word that it sits at the same table", 60) { Self.read(dir, "guest-dealt.txt") != nil }
        settle(1)
        shot("11-online-table")
    }

    /// The join screen with the keyboard up, then the app's own links: a good code opens the join screen with it, a bad
    /// one says so.
    @MainActor
    func test4JoinAndLinks() throws {
        let app = launch(reset: true)
        try waitForButton(app, "Join a table", timeout: 60).tap()
        let field = field(app, placeholder: "K7MP2Q")
        try require("the room code field", 20) { field.exists }
        enter("K7MP2Q", into: field, app: app, submit: false, typingShot: "12-join-keyboard")
        guard #available(iOS 16.4, *) else { throw XCTSkip("XCUIApplication.open(_:) needs iOS 16.4") }
        app.open(URL(string: "botecotruco://join?room=ABCDEF")!)
        try require("the join screen for ABCDEF", 30) {
            app.textFields.allElementsBoundByIndex.contains { ($0.value as? String) == "ABCDEF" }
        }
        app.open(URL(string: "botecotruco://join?room=BAD")!)
        try require("the malformed-invite message", 30) { app.alerts.firstMatch.exists }
        settle(1)
        shot("13-bad-invite")
        app.alerts.firstMatch.buttons.firstMatch.tap()
    }

    /// -BTFailStart (test hook): every start-page load fails; the app says so with a Retry button.
    @MainActor
    func test5StartPageFails() throws {
        let app = launch(reset: false, extraArguments: ["-BTFailStart"])
        try require("the \"did not load\" message with Retry", 40) { app.alerts.firstMatch.buttons["Retry"].exists }
    }

    // MARK: - App

    @MainActor
    private func launch(reset: Bool, extraArguments: [String] = []) -> XCUIApplication {
        XCUIDevice.shared.orientation = .landscapeLeft
        let app = XCUIApplication()
        app.launchArguments = (reset ? ["-BTResetData"] : []) + extraArguments
        _ = addUIInterruptionMonitor(withDescription: "system permission alert") { alert in
            for label in ["Allow", "Allow While Using App"] {
                let b = alert.buttons[label]
                if b.exists { b.tap(); return true }
            }
            return false
        }
        app.launch()
        XCUIDevice.shared.orientation = .landscapeLeft
        return app
    }

    // MARK: - Queries (web content: labels are the visible text; CSS may upper-case it, so compare case-insensitively)

    @MainActor
    private func button(_ app: XCUIApplication, _ label: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label ==[c] %@", label)).firstMatch
    }

    /// The three lines in the HUD's corner. A button with aria-haspopup reaches the tests as another type than a plain one.
    @MainActor
    private func menuButton(_ app: XCUIApplication) -> XCUIElement { element(app, "Table menu") }

    /// Any element with this label: WebKit gives toggles (aria-pressed) another type than plain buttons.
    @MainActor
    private func element(_ app: XCUIApplication, _ label: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@", label)).firstMatch
    }

    @MainActor
    private func button(_ app: XCUIApplication, containing text: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch
    }

    @MainActor
    private func staticText(_ app: XCUIApplication, containing text: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch
    }

    /// The scoreboard is one picture to VoiceOver, so a dealt hand is known by its cards.
    @MainActor
    private func firstCard(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label MATCHES %@", "^(10|[2-9]|Ace|A|Jack|J|Queen|Q|King|K) of (spades|hearts|diamonds|clubs).*")).firstMatch
    }

    @MainActor
    private func holdsCards(_ app: XCUIApplication) -> Bool { firstCard(app).exists }

    @MainActor
    private func shows(_ app: XCUIApplication, _ text: String) -> Bool {
        staticText(app, containing: text).exists
            || app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch.exists
    }

    @MainActor
    private func field(_ app: XCUIApplication, placeholder: String) -> XCUIElement {
        app.textFields.matching(NSPredicate(format: "placeholderValue == %@ OR label == %@", placeholder, placeholder)).firstMatch
    }

    @MainActor
    private func fieldText(_ field: XCUIElement) -> String {
        let value = (field.value as? String) ?? ""
        return value == (field.placeholderValue ?? "") ? "" : value
    }

    /// The lobby's room code, the six-character text of #lobby-code.
    @MainActor
    private func roomCode(_ app: XCUIApplication) -> String? {
        let code = app.staticTexts.matching(NSPredicate(format: "label MATCHES %@", codePattern)).firstMatch
        return code.exists ? code.label : nil
    }

    @MainActor
    @discardableResult
    private func waitForButton(_ app: XCUIApplication, _ label: String, timeout: TimeInterval) throws -> XCUIElement {
        let b = button(app, label)
        try require("the \(label) button", timeout) { b.exists && b.isEnabled }
        return b
    }

    // MARK: - Typing

    /// Replaces a web text field's text by touch and the keyboard; `submit` ends with Return (the page's Enter).
    /// `typingShot` names a screenshot taken with the text typed and the field still focused (keyboard-safe layout).
    @MainActor
    private func enter(_ text: String, into field: XCUIElement, app: XCUIApplication, submit: Bool, typingShot: String? = nil) {
        let existing = fieldText(field)
        // Tap near the right edge so the caret lands after any existing text.
        field.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap()
        if !poll(5, until: { app.keyboards.count > 0 }) {
            field.tap()
            _ = poll(5, until: { app.keyboards.count > 0 })
        }
        let deletes = String(repeating: XCUIKeyboardKey.delete.rawValue, count: existing.count)
        app.typeText(deletes + text)
        if let typingShot = typingShot {
            settle(1)
            print("keyboards on screen while typing: \(app.keyboards.count)")
            shot(typingShot)
        }
        if submit { app.typeText("\n") }
    }

    /// Closes the software keyboard: the form bar's Done, else a tap on the screen's heading (blurs the field). The
    /// heading is matched whole so the tap never lands on a button whose text merely contains it.
    @MainActor
    private func dismissKeyboard(_ app: XCUIApplication, tapping heading: String) {
        guard app.keyboards.count > 0 else { return }
        let done = button(app, "Done")
        if done.exists && done.isHittable { done.tap() }
        if poll(3, until: { app.keyboards.count == 0 }) { return }
        let text = app.staticTexts.matching(NSPredicate(format: "label ==[c] %@", heading)).firstMatch
        if text.exists && text.isHittable { text.tap() }
        _ = poll(3, until: { app.keyboards.count == 0 })
    }

    // MARK: - Share sheet

    @MainActor
    private func shareSheetUp(_ app: XCUIApplication) -> Bool {
        app.otherElements["ActivityListView"].exists
            || app.navigationBars["UIActivityContentView"].exists
            || button(app, "Close").exists
    }

    @MainActor
    private func dismissShareSheet(_ app: XCUIApplication) {
        for label in ["Close", "Cancel"] {
            let b = button(app, label)
            if b.exists && b.isHittable { b.tap(); break }
        }
        if poll(5, until: { !shareSheetUp(app) }) { return }
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.03)).tap()
        if poll(5, until: { !shareSheetUp(app) }) { return }
        app.swipeDown()
        if poll(5, until: { !shareSheetUp(app) }) { return }
        // On its side the phone shows the sheet in full height, with room beside it only.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.03, dy: 0.5)).tap()
        _ = poll(5, until: { !shareSheetUp(app) })
    }

    // MARK: - Waiting and screenshots

    @MainActor
    @discardableResult
    private func poll(_ timeout: TimeInterval, every interval: TimeInterval = 0.5, until condition: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(timeout)
        while true {
            if condition() { return true }
            if Date() >= end { return false }
            RunLoop.current.run(until: Date().addingTimeInterval(interval))
        }
    }

    @MainActor
    private func settle(_ seconds: TimeInterval) {
        RunLoop.current.run(until: Date().addingTimeInterval(seconds))
    }

    /// Waits for `condition`; on timeout takes a FAIL screenshot and throws a failure naming `what`.
    @MainActor
    private func require(_ what: String, _ timeout: TimeInterval, _ condition: () -> Bool) throws {
        if poll(timeout, until: condition) { return }
        failShots += 1
        shot("FAIL-\(testName)-\(failShots)")
        throw UITestFailure(description: "timed out after \(Int(timeout)) s waiting for \(what)")
    }

    /// The method name, e.g. "test3LobbyCreated" from "-[BotecoTrucoUITests test3LobbyCreated]".
    private var testName: String {
        let words = name.split(separator: " ")
        return String((words.last ?? Substring(name)).filter { $0.isLetter || $0.isNumber })
    }

    /// Screenshot of the whole screen (share sheets and alerts included): an attachment kept in the result bundle,
    /// and a PNG in BT_SHOTS_DIR.
    @MainActor
    private func shot(_ name: String) {
        let screenshot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        guard let dir = BotecoTrucoUITests.dir("BT_SHOTS_DIR") else { return }
        do {
            try screenshot.pngRepresentation.write(to: dir.appendingPathComponent("\(name).png"))
        } catch {
            print("could not write \(name).png: \(error)")
        }
    }

    // MARK: - Host files

    private static func dir(_ key: String) -> URL? {
        guard let path = ProcessInfo.processInfo.environment[key], !path.isEmpty else { return nil }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private static func write(_ text: String, to dir: URL, _ name: String) {
        do {
            try (text + "\n").write(to: dir.appendingPathComponent(name), atomically: true, encoding: .utf8)
            print("wrote \(name): \(text)")
        } catch {
            print("could not write \(name): \(error)")
        }
    }

    private static func read(_ dir: URL, _ name: String) -> String? {
        guard let text = try? String(contentsOf: dir.appendingPathComponent(name), encoding: .utf8) else { return nil }
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
