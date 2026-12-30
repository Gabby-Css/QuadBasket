import Foundation
import Security

/// The two things the page cannot do itself for a broker account: call Exness, and keep its key safe.
enum Broker {
    /// A redirect would carry the signed headers to another server.
    private final class NoRedirect: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    private static let session = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)

    // Public token data for the research tools. Read only: GET, no key, nothing about the user is sent.
    private static let publicHosts: Set<String> = ["api.geckoterminal.com", "api.dexscreener.com", "api.rugcheck.xyz", "lite-api.jup.ag"]

    private static func allowed(_ url: URL, _ method: String) -> Bool {
        guard url.scheme == "https", url.user == nil, url.port == nil || url.port == 443,
              let host = url.host?.lowercased() else { return false }
        if host.hasSuffix(".exness.com") || host.hasSuffix(".exness-api.com") { return ["GET", "POST", "PATCH", "DELETE"].contains(method) }
        return publicHosts.contains(host) && method == "GET"
    }

    /// Answers on the main thread.
    static func http(_ message: [String: Any], done: @escaping ([String: Any]) -> Void) {
        let id = message["id"] ?? 0
        let answer: ([String: Any]) -> Void = { extra in
            var event: [String: Any] = ["type": "http", "id": id]
            event.merge(extra) { _, new in new }
            DispatchQueue.main.async { done(event) }
        }
        let method = message["method"] as? String ?? ""
        guard let url = URL(string: message["url"] as? String ?? ""), allowed(url, method) else {
            answer(["error": "refused"])
            return
        }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.httpMethod = method
        for (name, value) in message["headers"] as? [String: String] ?? [:]
        where name.hasPrefix("EXN-") || name == "Content-Type" {
            request.setValue(value, forHTTPHeaderField: name)
        }
        if let body = message["body"] as? String { request.httpBody = Data(body.utf8) }
        session.dataTask(with: request) { data, response, error in
            guard let response = response as? HTTPURLResponse else {
                answer(["error": error?.localizedDescription ?? "no answer"])
                return
            }
            answer(["status": response.statusCode, "body": String(decoding: data ?? Data(), as: UTF8.self)])
        }.resume()
    }

    private static var item: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "com.gabbycss.quadbasket.broker",
         kSecAttrAccount as String: "key"]
    }

    /// The key lives in the Keychain, on this device only.
    static func secret(_ message: [String: Any]) -> [String: Any] {
        var answer: [String: Any] = ["type": "secret", "id": message["id"] ?? 0, "ok": false]
        switch message["op"] as? String {
        case "set":
            guard let value = message["value"] as? String else { break }
            SecItemDelete(item as CFDictionary)
            var add = item
            add[kSecValueData as String] = Data(value.utf8)
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            answer["ok"] = SecItemAdd(add as CFDictionary, nil) == errSecSuccess
        case "get":
            var query = item
            query[kSecReturnData as String] = true
            var out: CFTypeRef?
            let status = SecItemCopyMatching(query as CFDictionary, &out)
            if status == errSecSuccess, let data = out as? Data {
                answer["value"] = String(decoding: data, as: UTF8.self)
                answer["ok"] = true
            } else if status == errSecItemNotFound {
                answer["ok"] = true // nothing stored
            }
        case "clear":
            let status = SecItemDelete(item as CFDictionary)
            answer["ok"] = status == errSecSuccess || status == errSecItemNotFound
        default:
            break
        }
        return answer
    }
}
