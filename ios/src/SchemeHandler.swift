import Foundation
import WebKit

/// Serves the bundled web UI as qb://app/...
final class SchemeHandler: NSObject, WKURLSchemeHandler {
    private static let types = [
        "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8",
        "mjs": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
        "json": "application/json", "webmanifest": "application/manifest+json", "svg": "image/svg+xml",
        "png": "image/png", "jpg": "image/jpeg", "webp": "image/webp", "ico": "image/x-icon",
        "woff": "font/woff", "woff2": "font/woff2", "pdf": "application/pdf",
        "txt": "text/plain; charset=utf-8", "mq5": "text/plain; charset=utf-8",
    ]

    /// A file inside the bundled web folder, or nil for anything that tries to leave it.
    static func bundled(_ path: String) -> URL? {
        let parts = path.split(separator: "/").map(String.init)
        if parts.isEmpty || parts.contains("..") || parts.contains(".") { return nil }
        guard var target = Bundle.main.resourceURL?.appendingPathComponent("web", isDirectory: true) else { return nil }
        parts.forEach { target.appendPathComponent($0) }
        return target
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else {
            task.didFailWithError(URLError(.badURL))
            return
        }
        let path = url.path.isEmpty || url.path == "/" ? "/index.html" : url.path
        let data = url.host == "app" ? SchemeHandler.bundled(path).flatMap { try? Data(contentsOf: $0) } : nil
        let ext = (path as NSString).pathExtension.lowercased()
        let headers = ["Content-Type": SchemeHandler.types[ext] ?? "application/octet-stream",
                       "Content-Length": String(data?.count ?? 0),
                       "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache"]
        guard let response = HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200,
                                             httpVersion: "HTTP/1.1", headerFields: headers) else {
            task.didFailWithError(URLError(.badServerResponse))
            return
        }
        task.didReceive(response)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}
