import Foundation

/// Reads a room code from the app's own link, botecotruco://join?room=CODE. A port of the Android app's Invite.java.
enum Invite {
    enum Link: Equatable {
        /// An invite whose room code is missing or malformed.
        case malformed
        /// A valid room code, normalised.
        case room(String)
    }

    /// The format src/net.js newRoomCode() produces: six characters, no 0/O or 1/I/L.
    private static let alphabet = Set("ABCDEFGHJKMNPQRSTUVWXYZ23456789")

    static func parse(_ url: URL) -> Link {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme?.lowercased() == "botecotruco", parts.host?.lowercased() == "join"
        else { return .malformed }
        return normalize(parts.queryItems?.first(where: { $0.name == "room" })?.value)
    }

    static func normalize(_ room: String?) -> Link {
        let code = (room ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard code.count == 6, code.allSatisfy(alphabet.contains) else { return .malformed }
        return .room(code)
    }
}
